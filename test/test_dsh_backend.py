import asyncio
import io
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from dsh_backend import (
    DshBackend,
    DshVerifier,
    VISION_VERIFIER_MODEL,
    extract_verifier_images,
    selected_model_entries,
)
import supervised_turbo


MODELS = [
    {
        "name": "deepseek/deepseek-v4-flash",
        "api_key": "hidden",
        "num_candidates": 3,
        "max_tokens": 64,
    },
    {
        "name": "deepseek/deepseek-v4-pro",
        "api_key": "hidden",
        "num_candidates": 2,
        "max_tokens": 128,
    },
    {
        "name": "deepseek/deepseek-v4-flash-vision-exp",
        "api_key": "hidden",
        "num_candidates": 4,
        "max_tokens": 64,
    },
]


class ManagedStdioTest(unittest.TestCase):
    def test_reconfigures_gbk_streams_for_unicode_model_logs(self):
        raw = io.BytesIO()
        stream = io.TextIOWrapper(raw, encoding="gbk", errors="strict")
        supervised_turbo._configure_stdio_utf8((stream,))
        stream.write("你好 👋")
        stream.flush()

        self.assertEqual(stream.encoding.lower().replace("-", ""), "utf8")
        self.assertEqual(stream.errors, "backslashreplace")
        self.assertIn("👋".encode("utf-8"), raw.getvalue())


class SelectedModelEntriesTest(unittest.TestCase):
    def test_flash_only_expands_flash(self):
        entries = selected_model_entries(MODELS, "deepseek/deepseek-v4-flash")
        self.assertEqual(len(entries), 3)
        self.assertEqual({entry["name"] for entry in entries}, {"deepseek/deepseek-v4-flash"})

    def test_pro_only_expands_pro(self):
        entries = selected_model_entries(MODELS, "deepseek/deepseek-v4-pro")
        self.assertEqual(len(entries), 2)
        self.assertEqual({entry["name"] for entry in entries}, {"deepseek/deepseek-v4-pro"})

    def test_unknown_model_fails_loud(self):
        with self.assertRaisesRegex(ValueError, "unknown TurboAgent model"):
            selected_model_entries(MODELS, "missing")

    def test_rejects_more_than_sixteen_candidates(self):
        models = [{"name": "model", "num_candidates": 17}]
        with self.assertRaisesRegex(ValueError, "between 1 and 16"):
            selected_model_entries(models, "model")

    def test_vision_only_expands_vision(self):
        entries = selected_model_entries(
            MODELS, "deepseek/deepseek-v4-flash-vision-exp"
        )
        self.assertEqual(len(entries), 4)
        self.assertEqual(
            {entry["name"] for entry in entries},
            {"deepseek/deepseek-v4-flash-vision-exp"},
        )


class ImageExtractionTest(unittest.TestCase):
    def test_extracts_nested_openai_and_anthropic_images(self):
        messages = [
            {
                "role": "user",
                "content": [
                    {
                        "type": "image_url",
                        "image_url": {"url": "data:image/png;base64,aW1hZ2U="},
                    },
                    {
                        "type": "tool_result",
                        "content": [
                            {
                                "type": "image",
                                "source": {"type": "base64", "data": "dG9vbA=="},
                            }
                        ],
                    },
                ],
            }
        ]
        self.assertEqual(extract_verifier_images(messages), [b"image", b"tool"])


class RoutedGatherTest(unittest.IsolatedAsyncioTestCase):
    async def test_selected_model_and_explicit_request_limits_win(self):
        backend = DshBackend.__new__(DshBackend)
        backend.config = SimpleNamespace(models=MODELS)
        completion = AsyncMock(return_value={"choices": [{"message": {"content": "ok"}}]})
        with patch("dsh_backend.llm_completion", completion):
            results = await backend._gather_completions(
                {
                    "model": "deepseek/deepseek-v4-flash",
                    "messages": [],
                    "max_tokens": 9,
                    "stream": True,
                    "stream_options": {"include_usage": True},
                }
            )
        self.assertEqual(len(results), 3)
        self.assertEqual(completion.await_count, 3)
        for call in completion.await_args_list:
            self.assertEqual(call.kwargs["model"], "deepseek/deepseek-v4-flash")
            self.assertEqual(call.kwargs["max_tokens"], 9)
            self.assertNotIn("stream", call.kwargs)
            self.assertNotIn("stream_options", call.kwargs)

    async def test_vision_bypasses_litellm_to_preserve_image_blocks(self):
        backend = DshBackend.__new__(DshBackend)
        backend.config = SimpleNamespace(models=MODELS)
        direct = AsyncMock(
            return_value={"choices": [{"message": {"content": "red"}}]}
        )
        with (
            patch("dsh_backend.deepseek_direct_completion", direct),
            patch("dsh_backend.llm_completion", AsyncMock()) as litellm,
        ):
            results = await backend._gather_completions(
                {
                    "model": "deepseek/deepseek-v4-flash-vision-exp",
                    "messages": [
                        {
                            "role": "user",
                            "content": [
                                {"type": "image_url", "image_url": {"url": "data:image/png;base64,aW1hZ2U="}}
                            ],
                        }
                    ],
                }
            )
        self.assertEqual(len(results), 4)
        self.assertEqual(direct.await_count, 4)
        litellm.assert_not_awaited()
        self.assertEqual(
            direct.await_args.kwargs["messages"][0]["content"][0]["type"],
            "image_url",
        )

    async def test_pick_best_passes_images_to_vision_verifier_and_logs_it(self):
        backend = DshBackend.__new__(DshBackend)
        selection = SimpleNamespace(
            best_index=1,
            scores=[0.2, 0.9],
            comparisons=[],
        )
        select_best = AsyncMock(return_value=selection)
        backend.verifier = SimpleNamespace(
            select_best=select_best,
            model_id="deepseek-v4-flash",
        )
        responses = [
            ({"choices": [{"message": {"content": "first"}}]}, "vision"),
            ({"choices": [{"message": {"content": "second"}}]}, "vision"),
        ]
        messages = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "read this"},
                    {
                        "type": "image_url",
                        "image_url": {"url": "data:image/png;base64,aW1hZ2U="},
                    },
                ],
            }
        ]
        request_log = {}
        response, model = await backend._pick_best(
            responses, messages, request_log
        )
        self.assertEqual(response["choices"][0]["message"]["content"], "second")
        self.assertEqual(model, "vision")
        self.assertEqual(select_best.await_args.kwargs["images"], [b"image"])
        self.assertEqual(request_log["verifier"]["inputImages"], 1)
        self.assertEqual(request_log["verifier"]["model"], VISION_VERIFIER_MODEL)


class DshVerifierTest(unittest.TestCase):
    def test_image_scoring_selects_the_vision_verifier_model(self):
        verifier = DshVerifier.__new__(DshVerifier)
        verifier.method = SimpleNamespace(
            note="judge",
            n_verifications=1,
            pivots=2,
            seed=0,
        )
        verifier.criteria = [{"id": "task", "name": "Task", "description": "ok"}]
        verifier.model_id = "deepseek-v4-flash"
        verifier._client_built = True
        verifier._client = object()
        selected = SimpleNamespace(index=0, scores=[0.8, 0.2], n_comparisons=1)
        with patch("dsh_backend.llm_verifier.select", return_value=selected) as call:
            result, scores = verifier._run_select_with_images(
                "task", ["a", "b"], [b"image"]
            )
        self.assertIs(result, selected)
        self.assertEqual(scores, {})
        self.assertEqual(call.call_args.kwargs["model"], VISION_VERIFIER_MODEL)
        self.assertEqual(call.call_args.kwargs["images"], [b"image"])
        self.assertEqual(call.call_args.kwargs["on_error"], "raise")

    def test_vision_does_not_short_circuit_on_identical_candidates(self):
        verifier = DshVerifier.__new__(DshVerifier)
        verifier.cfg = SimpleNamespace(majority_voting=True)
        verifier.method = SimpleNamespace(
            note="judge",
            n_verifications=1,
            pivots=1,
            seed=0,
        )
        verifier.criteria = [{"id": "task", "name": "Task", "description": "ok"}]
        verifier.model_id = "deepseek-v4-flash"
        verifier._client_built = True
        verifier._client = object()
        selected = SimpleNamespace(index=0, scores=[0.6, 0.4], n_comparisons=1)
        with (
            patch("dsh_backend.llm_verifier.select", return_value=selected) as call,
            patch.object(verifier, "_build_comparisons", return_value=[]),
        ):
            result = asyncio.run(
                verifier.select_best("task", ["same", "same"], images=[b"image"])
            )
        self.assertEqual(result.best_index, 0)
        call.assert_called_once()


if __name__ == "__main__":
    unittest.main()
