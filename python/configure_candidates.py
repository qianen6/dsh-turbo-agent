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

    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temp_name = tempfile.mkstemp(
        prefix=f".{path.name}.", suffix=".tmp", dir=path.parent
    )
    try:
        with os.fdopen(handle, "w", encoding="utf-8", newline="\n") as temp:
            temp.write("\n".join(output) + "\n")
        os.replace(temp_name, path)
    except Exception:
        try:
            os.unlink(temp_name)
        except OSError:
            pass
        raise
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
    parser.add_argument("--reasoning", choices=tuple(REASONING_TO_YAML))
    args = parser.parse_args()
    requested = {
        label: value
        for label, value in (("flash", args.flash), ("pro", args.pro))
        if value is not None
    }
    if not requested and args.reasoning is None:
        parser.error("provide --flash, --pro, --reasoning, or a combination")
    updated = update_config(args.config.resolve(), requested, args.reasoning)
    print(
        "updated "
        + ", ".join(f"{label}={value}" for label, value in sorted(updated.items()))
    )


if __name__ == "__main__":
    main()
