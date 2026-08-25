import tempfile
from pathlib import Path
import unittest

from configure_candidates import update_config


SAMPLE = """backend:
  models:
    - name: deepseek/deepseek-v4-flash
      num_candidates: 3
      thinking: high
    - name: deepseek/deepseek-v4-pro
      num_candidates: 3
      thinking: high
"""


class ConfigureCandidatesTest(unittest.TestCase):
    def test_updates_each_model_independently(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "turbo-agent.yaml"
            path.write_text(SAMPLE, encoding="utf-8")
            update_config(path, {"flash": 5, "pro": 4})
            updated = path.read_text(encoding="utf-8")
            self.assertIn("num_candidates: 5", updated)
            self.assertIn("num_candidates: 4", updated)

    def test_accepts_official_three_and_five_tiers(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "turbo-agent.yaml"
            path.write_text(SAMPLE, encoding="utf-8")
            result = update_config(path, {"flash": 3, "pro": 5})
            self.assertEqual(result, {"flash": 3, "pro": 5})

    def test_updates_reasoning_for_both_models(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "turbo-agent.yaml"
            path.write_text(SAMPLE, encoding="utf-8")
            result = update_config(path, {}, "off")
            updated = path.read_text(encoding="utf-8")
            self.assertEqual(result, {"reasoning": "off"})
            self.assertEqual(updated.count("thinking: none"), 2)

    def test_supports_low_high_and_max_reasoning(self):
        for effort in ("low", "high", "max"):
            with self.subTest(effort=effort), tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "turbo-agent.yaml"
                path.write_text(SAMPLE, encoding="utf-8")
                update_config(path, {}, effort)
                self.assertEqual(
                    path.read_text(encoding="utf-8").count(f"thinking: {effort}"),
                    2,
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
