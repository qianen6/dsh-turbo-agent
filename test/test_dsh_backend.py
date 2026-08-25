import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from dsh_backend import DshBackend, selected_model_entries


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
]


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
                }
            )
        self.assertEqual(len(results), 3)
        self.assertEqual(completion.await_count, 3)
        for call in completion.await_args_list:
            self.assertEqual(call.kwargs["model"], "deepseek/deepseek-v4-flash")
            self.assertEqual(call.kwargs["max_tokens"], 9)


if __name__ == "__main__":
    unittest.main()
