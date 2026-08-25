# Changelog

## 0.1.0 - 2026-08-25

- Add a managed, loopback-only TurboAgent process for DeepSeek Harness.
- Register Flash and Pro verified routes through the built-in `llm-pi-ai` adapter.
- Route candidates only through the model selected by the Harness session.
- Support independent, hot-reloaded candidate counts from 1 through 16.
- Preserve OpenAI-compatible streaming and tool-call responses.
- Resolve `DEEPSEEK_API_KEY` through the Harness credential service without writing it to configuration.
- Add Windows parent-process supervision and automatic cleanup.
