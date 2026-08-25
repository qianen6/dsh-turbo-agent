"""TurboAgent compatibility layer that honors the model selected by DSH."""

from __future__ import annotations

import asyncio
import base64
import binascii
import json
import os
import tempfile

from fastapi import FastAPI
import llm_verifier

from turbo_agent.proxy.backend import Backend
from turbo_agent.proxy.proxy import ProxyServer
from turbo_agent.utils import Config, create_logger, llm_completion
from turbo_agent.verifier.verifier import SelectionResult, Verifier
from turbo_agent.visualizer import register_visualizer_routes


logger = create_logger("dsh-backend")
MAX_CANDIDATES = 16
VISION_VERIFIER_MODEL = "deepseek-v4-flash-vision-exp"
VISION_WIRE_MODEL = "deepseek/deepseek-v4-flash-vision-exp"


async def deepseek_direct_completion(**params) -> dict:
    """Call DeepSeek directly so LiteLLM cannot flatten multimodal content."""
    from openai import AsyncOpenAI

    api_key = params.get("api_key")
    if not isinstance(api_key, str) or not api_key:
        raise ValueError("Vision completion requires a DeepSeek API key")
    model = str(params.get("model", "")).removeprefix("deepseek/")
    base_url = (
        os.environ.get("DEEPSEEK_BASE_URL")
        or os.environ.get("DEEPSEEK_API_BASE")
        or "https://api.deepseek.com"
    ).rstrip("/")
    allowed = {
        "messages",
        "max_tokens",
        "max_completion_tokens",
        "temperature",
        "top_p",
        "stop",
        "tools",
        "tool_choice",
        "response_format",
        "seed",
        "presence_penalty",
        "frequency_penalty",
        "logit_bias",
    }
    request = {
        key: value
        for key, value in params.items()
        if key in allowed and value is not None
    }
    effort = params.get("reasoning_effort")
    if effort is not None:
        effort = str(effort)
        request["extra_body"] = {
            "thinking": {
                "type": "disabled"
                if effort in {"off", "none", "disabled"}
                else "enabled"
            },
            **(
                {}
                if effort in {"off", "none", "disabled"}
                else {"reasoning_effort": effort}
            ),
        }

    client = AsyncOpenAI(api_key=api_key, base_url=base_url, timeout=600.0)
    try:
        response = await client.chat.completions.create(model=model, **request)
        return response.model_dump()
    finally:
        await client.close()


def extract_verifier_images(messages: list[dict]) -> list[bytes | str]:
    """Materialize OpenAI/Anthropic image blocks for llm-verifier."""
    images: list[bytes | str] = []

    def add_url(value: object) -> None:
        if not isinstance(value, str):
            return
        if value.startswith(("http://", "https://")):
            images.append(value)
            return
        if not value.startswith("data:image/"):
            return
        header, separator, payload = value.partition(",")
        if not separator or ";base64" not in header.lower():
            raise ValueError("image data URL must use base64 encoding")
        try:
            images.append(base64.b64decode(payload, validate=True))
        except (binascii.Error, ValueError) as error:
            raise ValueError("image data URL contains invalid base64") from error

    def visit(value: object) -> None:
        if isinstance(value, list):
            for item in value:
                visit(item)
            return
        if not isinstance(value, dict):
            return

        block_type = value.get("type")
        if block_type == "image_url":
            image_url = value.get("image_url")
            add_url(image_url.get("url") if isinstance(image_url, dict) else image_url)
            return
        if block_type == "image":
            source = value.get("source")
            if isinstance(source, dict) and source.get("type") == "base64":
                payload = source.get("data")
                if not isinstance(payload, str):
                    raise ValueError("Anthropic image block is missing base64 data")
                try:
                    images.append(base64.b64decode(payload, validate=True))
                except (binascii.Error, ValueError) as error:
                    raise ValueError("Anthropic image block contains invalid base64") from error
                return
        for child in value.values():
            visit(child)

    visit(messages)
    return images


class DshVerifier(Verifier):
    """TurboAgent verifier that forwards request images to a vision judge."""

    async def select_best(
        self,
        history: str,
        actions: list[str],
        images: list[bytes | str] | None = None,
    ) -> SelectionResult:
        n = len(actions)
        if n == 0:
            return SelectionResult(0, [], [])
        if n == 1:
            return SelectionResult(0, [1.0], [])

        if not images:
            majority = self._try_majority_voting(actions)
            if majority is not None:
                return majority

        result, pair_scores = await asyncio.to_thread(
            self._run_select_with_images,
            history,
            actions,
            images or [],
        )
        comparisons = self._build_comparisons(history, actions, pair_scores)
        logger.info(
            f"PPT: N={n} comparisons={result.n_comparisons} "
            f"images={len(images or [])} "
            f"scores=[{', '.join(f'{score:.3f}' for score in result.scores)}] "
            f"best={result.index}"
        )
        return SelectionResult(result.index, result.scores, comparisons)

    def _run_select_with_images(
        self,
        history: str,
        actions: list[str],
        images: list[bytes | str],
    ):
        method = self.method
        verifier_model = VISION_VERIFIER_MODEL if images else self.model_id
        with tempfile.TemporaryDirectory() as directory:
            cache = os.path.join(directory, "scores.json")
            result = llm_verifier.select(
                history,
                actions,
                criteria=self.criteria,
                images=images or None,
                ground_truth_note=method.note,
                n_evaluations=method.n_verifications,
                pivots=method.pivots,
                seed=method.seed,
                model=verifier_model,
                client=self.client,
                cache=cache,
                progress=False,
                on_error="raise",
            )
            pair_scores = {}
            if os.path.exists(cache):
                with open(cache, encoding="utf-8") as handle:
                    pair_scores = json.load(handle)
        return result, pair_scores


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

    def __init__(self, config: Config):
        super().__init__(config)
        if self.verifier is not None:
            self.verifier = DshVerifier(config.verifier_config)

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
            params.pop("stream_options", None)
            response = (
                await deepseek_direct_completion(**params)
                if name == VISION_WIRE_MODEL
                else await llm_completion(**params)
            )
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

    async def _pick_best(self, responses, messages, req_log=None):
        if len(responses) == 1 or not self.verifier:
            return responses[0]

        history = Backend.format_history(messages)
        valid_responses = []
        for response, model_name in responses:
            if response.get("choices"):
                valid_responses.append((response, model_name))
            else:
                logger.warn(
                    f"RESPONSE model={model_name} returned empty choices, skipping"
                )
        if not valid_responses:
            raise RuntimeError("all candidate responses had empty choices")
        if len(valid_responses) == 1:
            return valid_responses[0]

        actions = [Backend.format_action(response) for response, _ in valid_responses]
        for (_, model_name), action in zip(valid_responses, actions):
            logger.info(f"RESPONSE model={model_name} text='{action[:50]}'")

        images = extract_verifier_images(messages)
        result = await self.verifier.select_best(history, actions, images=images)
        best_index = result.best_index
        verifier_scores = [
            {
                "index": index,
                "model": valid_responses[index][1],
                "score": result.scores[index] if index < len(result.scores) else 0.0,
                "details": {
                    "score": result.scores[index] if index < len(result.scores) else 0.0,
                    "criterionScores": [],
                },
            }
            for index in range(len(valid_responses))
        ]
        for score in verifier_scores:
            logger.info(
                f"VERIFY model={score['model']} score={score['score']:.3f}"
            )

        best_response, best_model = valid_responses[best_index]
        best_score = (
            result.scores[best_index] if best_index < len(result.scores) else 0.0
        )
        logger.info(f"BEST model={best_model} score={best_score:.3f}")
        if req_log is not None:
            req_log["verifier"] = {
                "enabled": True,
                "imageAware": bool(images),
                "inputImages": len(images),
                "model": VISION_VERIFIER_MODEL if images else self.verifier.model_id,
                "scores": verifier_scores,
                "comparisons": [comparison.to_dict() for comparison in result.comparisons],
                "bestIndex": best_index,
                "bestModel": best_model,
                "bestScore": best_score,
            }
        return best_response, best_model


class DshProxyServer(ProxyServer):
    """ProxyServer wired to the request-routed DSH backend."""

    def __init__(self, config: Config | None = None):
        self.config = config or Config()
        self._backend = DshBackend(self.config)
        self.app = FastAPI()
        register_visualizer_routes(self.app, self.config.log_dir)
        self._register_routes()
