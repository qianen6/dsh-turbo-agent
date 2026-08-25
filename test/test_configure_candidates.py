import tempfile
from pathlib import Path
import unittest

from configure_candidates import ensure_current_schema, update_config


SAMPLE = """backend:
  models:
    - name: deepseek/deepseek-v4-flash
      num_candidates: 3
      thinking: high
    - name: deepseek/deepseek-v4-pro
      num_candidates: 3
      thinking: high
    - name: deepseek/deepseek-v4-flash-vision-exp
      num_candidates: 3
      thinking: high
"""

LEGACY_SAMPLE = """backend:
  models:
    - name: deepseek/deepseek-v4-flash
      num_candidates: 5
      thinking: low
    - name: deepseek/deepseek-v4-pro
      num_candidates: 3
      thinking: low

verifier:
  model:
    name: deepseek/deepseek-v4-flash
"""


class ConfigureCandidatesTest(unittest.TestCase):
    def test_migrates_legacy_runtime_config_once(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "turbo-agent.yaml"
            path.write_text(LEGACY_SAMPLE, encoding="utf-8")
            self.assertTrue(ensure_current_schema(path))
            self.assertFalse(ensure_current_schema(path))
            updated = path.read_text(encoding="utf-8")
            self.assertEqual(
                updated.count("deepseek/deepseek-v4-flash-vision-exp"), 1
            )
            self.assertIn("num_candidates: 5", updated)
            self.assertIn("thinking: low", updated)

    def test_updates_each_model_independently(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "turbo-agent.yaml"
            path.write_text(SAMPLE, encoding="utf-8")
            update_config(path, {"flash": 5, "pro": 4, "vision": 2})
            updated = path.read_text(encoding="utf-8")
            self.assertIn("num_candidates: 5", updated)
            self.assertIn("num_candidates: 4", updated)
            self.assertIn("num_candidates: 2", updated)

    def test_accepts_official_three_and_five_tiers(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "turbo-agent.yaml"
            path.write_text(SAMPLE, encoding="utf-8")
            result = update_config(path, {"flash": 3, "pro": 5, "vision": 3})
            self.assertEqual(result, {"flash": 3, "pro": 5, "vision": 3})

    def test_updates_reasoning_for_both_models(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "turbo-agent.yaml"
            path.write_text(SAMPLE, encoding="utf-8")
            result = update_config(path, {}, "off")
            updated = path.read_text(encoding="utf-8")
            self.assertEqual(result, {"reasoning": "off"})
            self.assertEqual(updated.count("thinking: none"), 3)

    def test_supports_low_high_and_max_reasoning(self):
        for effort in ("low", "high", "max"):
            with self.subTest(effort=effort), tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "turbo-agent.yaml"
                path.write_text(SAMPLE, encoding="utf-8")
                update_config(path, {}, effort)
                self.assertEqual(
                    path.read_text(encoding="utf-8").count(f"thinking: {effort}"),
                    3,
                )

    def test_rejects_out_of_range_values_without_modifying_file(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "turbo-agent.yaml"
            path.write_text(SAMPLE, encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "between 1 and 16"):
                update_config(path, {"flash": 17})
            self.assertEqual(path.read_text(encoding="utf-8"), SAMPLE)


if __name__ == "__main__":
    unittest.main()
