"""Atomically update per-model TurboAgent candidate counts without touching keys."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import re
import tempfile


MODEL_BY_OPTION = {
    "flash": "deepseek/deepseek-v4-flash",
    "pro": "deepseek/deepseek-v4-pro",
    "vision": "deepseek/deepseek-v4-flash-vision-exp",
}
MAX_CANDIDATES = 16
MODEL_LINE = re.compile(r"^(?P<indent>\s*)-\s+name:\s*(?P<name>\S+)\s*$")
CANDIDATE_LINE = re.compile(
    r"^(?P<indent>\s*)num_candidates:\s*\d+\s*(?P<comment>#.*)?$"
)
THINKING_LINE = re.compile(
    r"^(?P<indent>\s*)thinking:\s*\S+\s*(?P<comment>#.*)?$"
)
REASONING_TO_YAML = {
    "off": "none",
    "low": "low",
    "high": "high",
    "max": "max",
}


def _atomic_write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temp_name = tempfile.mkstemp(
        prefix=f".{path.name}.", suffix=".tmp", dir=path.parent
    )
    try:
        with os.fdopen(handle, "w", encoding="utf-8", newline="\n") as temp:
            temp.write(text)
        os.replace(temp_name, path)
    except Exception:
        try:
            os.unlink(temp_name)
        except OSError:
            pass
        raise


def ensure_current_schema(path: Path) -> bool:
    """Add the Vision route to an existing v0.2 runtime config once."""
    text = path.read_text(encoding="utf-8")
    vision_model = MODEL_BY_OPTION["vision"]
    if re.search(rf"^\s*-\s+name:\s*{re.escape(vision_model)}\s*$", text, re.M):
        return False

    flash_model = MODEL_BY_OPTION["flash"]
    current_model = None
    flash_candidates = 3
    flash_thinking = "high"
    for line in text.splitlines():
        model_match = MODEL_LINE.match(line)
        if model_match:
            current_model = model_match.group("name")
            continue
        if current_model != flash_model:
            continue
        candidate_match = re.match(r"^\s*num_candidates:\s*(\d+)", line)
        if candidate_match:
            flash_candidates = int(candidate_match.group(1))
        thinking_match = re.match(r"^\s*thinking:\s*(\S+)", line)
        if thinking_match:
            flash_thinking = thinking_match.group(1)

    verifier = re.search(r"^verifier:\s*$", text, re.M)
    if verifier is None:
        raise ValueError("runtime config is missing the verifier section")
    block = (
        "    - name: deepseek/deepseek-v4-flash-vision-exp\n"
        "      api_key: $DEEPSEEK_API_KEY\n"
        "      # Images are forwarded to every candidate and verifier.\n"
        f"      num_candidates: {flash_candidates}\n"
        "      temperature: 1\n"
        f"      thinking: {flash_thinking}\n"
        "      max_tokens: 65536\n\n"
    )
    updated = text[: verifier.start()] + block + text[verifier.start() :]
    _atomic_write(path, updated)
    return True


def update_config(
    path: Path,
    requested: dict[str, int],
    reasoning: str | None = None,
) -> dict[str, int | str]:
    for label, value in requested.items():
        if value < 1 or value > MAX_CANDIDATES:
            raise ValueError(
                f"{label} candidates must be between 1 and {MAX_CANDIDATES}"
            )

    lines = path.read_text(encoding="utf-8").splitlines()
    current_model = None
    updated: dict[str, int | str] = {}
    reasoning_models: set[str] = set()
    output: list[str] = []
    targets = {MODEL_BY_OPTION[label]: (label, value) for label, value in requested.items()}

    for line in lines:
        model_match = MODEL_LINE.match(line)
        if model_match:
            current_model = model_match.group("name")
            output.append(line)
            continue
        candidate_match = CANDIDATE_LINE.match(line)
        if candidate_match and current_model in targets:
            label, value = targets[current_model]
            comment = candidate_match.group("comment") or ""
            suffix = f" {comment}" if comment else ""
            output.append(
                f"{candidate_match.group('indent')}num_candidates: {value}{suffix}"
            )
            updated[label] = value
            continue
        thinking_match = THINKING_LINE.match(line)
        if thinking_match and current_model in MODEL_BY_OPTION.values() and reasoning is not None:
            if reasoning not in REASONING_TO_YAML:
                raise ValueError("reasoning must be one of: off, low, high, max")
            comment = thinking_match.group("comment") or ""
            suffix = f" {comment}" if comment else ""
            output.append(
                f"{thinking_match.group('indent')}thinking: "
                f"{REASONING_TO_YAML[reasoning]}{suffix}"
            )
            reasoning_models.add(current_model)
            continue
        output.append(line)

    missing = sorted(set(requested) - set(updated))
    if missing:
        raise ValueError(f"model entries missing num_candidates: {', '.join(missing)}")
    if reasoning is not None:
        missing_reasoning = sorted(set(MODEL_BY_OPTION.values()) - reasoning_models)
        if missing_reasoning:
            raise ValueError(
                "model entries missing thinking: " + ", ".join(missing_reasoning)
            )
        updated["reasoning"] = reasoning

    _atomic_write(path, "\n".join(output) + "\n")
    return updated


def main() -> None:
    parser = argparse.ArgumentParser(
        description=(
            "Set TurboAgent candidate counts. Official benchmark tiers are 3 and 5; "
            "the plugin accepts any integer from 1 through 16."
        )
    )
    parser.add_argument("--config", required=True, type=Path)
    parser.add_argument("--flash", type=int)
    parser.add_argument("--pro", type=int)
    parser.add_argument("--vision", type=int)
    parser.add_argument("--reasoning", choices=tuple(REASONING_TO_YAML))
    parser.add_argument("--ensure-current-schema", action="store_true")
    args = parser.parse_args()
    requested = {
        label: value
        for label, value in (
            ("flash", args.flash),
            ("pro", args.pro),
            ("vision", args.vision),
        )
        if value is not None
    }
    if not requested and args.reasoning is None and not args.ensure_current_schema:
        parser.error(
            "provide --flash, --pro, --vision, --reasoning, or a combination"
        )
    path = args.config.resolve()
    migrated = ensure_current_schema(path) if args.ensure_current_schema else False
    updated = (
        update_config(path, requested, args.reasoning)
        if requested or args.reasoning is not None
        else {}
    )
    if migrated:
        updated["schema"] = "vision-added"
    print(
        "updated "
        + ", ".join(f"{label}={value}" for label, value in sorted(updated.items()))
    )


if __name__ == "__main__":
    main()
