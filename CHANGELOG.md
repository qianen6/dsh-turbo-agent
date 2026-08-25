# Changelog

## 0.3.0 - 2026-08-25

- Keep only the three official DeepSeek models visible in the model picker.
- Route Flash, Pro, and Vision through one hidden adapter when `TurboAgent 模式` is selected.
- Add image-aware Best-of-N: every Vision candidate and the multimodal verifier receive the request images.
- Always run the image-aware tournament for Vision, even when candidates are textually identical.
- Add an independently configurable Vision candidate count from 1 through 16.
- Migrate existing v0.2 runtime YAML by adding the Vision route without overwriting user settings.
- Fail the verified request instead of silently selecting candidate zero when multimodal verification fails.
- Make the JavaScript test command work consistently on Windows shells.

## 0.2.0 - 2026-08-25

- Add a selectable `TurboAgent 模式` Agent preset based on the official Standard preset.
- Route only agents using that preset through the TurboAgent provider.
- Add a native Harness settings page for Flash/Pro candidate counts and reasoning effort.
- Support `off`, `low`, `high`, and `max` reasoning with automatic proxy hot reload.
- Add a same-origin, size-bounded settings API for the browser page.

## 0.1.0 - 2026-08-25

- Add a managed, loopback-only TurboAgent process for DeepSeek Harness.
- Register Flash and Pro verified routes through the built-in `llm-pi-ai` adapter.
- Route candidates only through the model selected by the Harness session.
- Support independent, hot-reloaded candidate counts from 1 through 16.
- Preserve OpenAI-compatible streaming and tool-call responses.
- Resolve `DEEPSEEK_API_KEY` through the Harness credential service without writing it to configuration.
- Add Windows parent-process supervision and automatic cleanup.
