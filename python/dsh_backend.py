"""TurboAgent compatibility layer that honors the model selected by DSH."""

from __future__ import annotations

import asyncio

from fastapi import FastAPI

from turbo_agent.proxy.backend import Backend
from turbo_agent.proxy.proxy import ProxyServer
from turbo_agent.utils import Config, create_logger, llm_completion
from turbo_agent.visualizer import register_visualizer_routes


logger = create_logger("dsh-backend")
MAX_CANDIDATES = 16


def selected_model_entries(models: list[dict], requested_model: str) -> list[dict]:
    """Expand only the requested configured model into its candidate entries."""
    selected = [model for model in models if model.get("name") == requested_model]
    if not selected:
        available = ", ".join(str(model.get("name")) for model in models)
        raise ValueError(
            f'unknown TurboAgent model "{requested_model}"; available: {available}'
        )
    entries: list[dict] = []
    for model in selected:
        count = int(model.get("num_candidates", 1))
        if count <= 0 or count > MAX_CANDIDATES:
            raise ValueError(
                f'num_candidates for "{requested_model}" must be between '
                f"1 and {MAX_CANDIDATES}"
            )
        entry = {
            "name": model["name"],
            "api_key": model.get("api_key", ""),
            **Backend._parse_model_params(model),
        }
        entries.extend(dict(entry) for _ in range(count))
    return entries


class DshBackend(Backend):
    """Backend variant whose candidate pool follows the request's model id."""

    def _build_openai_params(self, openai_body: dict) -> dict:
        params = super()._build_openai_params(openai_body)
        requested = openai_body.get("model")
        if requested:
            selected_model_entries(self.config.models, requested)
            params["model"] = requested
        return params

    def _build_anthropic_params(self, anthropic_body: dict) -> dict:
        params = super()._build_anthropic_params(anthropic_body)
        requested = anthropic_body.get("model")
        if requested:
            selected_model_entries(self.config.models, requested)
            params["model"] = requested
        return params

    async def _gather_completions(self, params_base: dict):
        requested = params_base.get("model") or self.model_name
        entries = selected_model_entries(self.config.models, requested)
        logger.info(
            f"DSH route model={requested} candidates={len(entries)}"
        )

        async def call_model(entry: dict):
            name = entry["name"]
            api_key = entry.get("api_key", "")
            model_params = {
                key: value
                for key, value in entry.items()
                if key not in ("name", "api_key")
            }
            # Model YAML supplies defaults; an explicit Harness request wins.
            params = {
                **model_params,
                **params_base,
                "model": name,
                "api_key": api_key,
            }
            params.pop("stream", None)
            response = await llm_completion(**params)
            return response, name

        results = await asyncio.gather(
            *(call_model(entry) for entry in entries),
            return_exceptions=True,
        )
        successes = []
        errors = []
        for result in results:
            if isinstance(result, Exception):
                logger.error(
                    f"CONCURRENT REQUEST FAILED: {type(result).__name__}: {result}"
                )
                errors.append(result)
            else:
                successes.append(result)
        if not successes:
            first = errors[0]
            raise RuntimeError(
                f"All {len(errors)} concurrent requests failed. "
                f"First error: {type(first).__name__}: {first}"
            ) from first
        return successes


class DshProxyServer(ProxyServer):
    """ProxyServer wired to the request-routed DSH backend."""

    def __init__(self, config: Config | None = None):
        self.config = config or Config()
        self._backend = DshBackend(self.config)
        self.app = FastAPI()
        register_visualizer_routes(self.app, self.config.log_dir)
        self._register_routes()
