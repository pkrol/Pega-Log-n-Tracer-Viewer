import json
import os
import pathlib
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
# Tests never read the real settings file of the user.
os.environ["PEGA_DIAG_CONFIG"] = str(ROOT / "test" / "fixtures" / "no-such-config.json")

from pega_tracer.parser import parse_events  # noqa: E402

XML = ROOT / "test" / "fixtures" / "classic-trace.xml"


class ClassicTracerXml(unittest.TestCase):
    def setUp(self):
        self.rows = parse_events(XML.read_text(encoding="utf-8"))

    def test_events_sorted_with_status_and_ruleset(self):
        self.assertEqual([r["seq"] for r in self.rows], [1, 2, 3, 4])
        self.assertEqual(self.rows[2]["status"], "FAIL")
        self.assertEqual(self.rows[2]["info"], "Synthetic failure for tests")
        self.assertEqual({r["ruleset"] for r in self.rows}, {"AcmeClaims"})

    def test_parameter_and_primary_page(self):
        self.assertEqual(self.rows[0]["params"], {"ClaimID": "C-1001"})
        self.assertEqual(self.rows[2]["primary"].get("Status"), "Open")

    def test_cli_status_filter(self):
        out = subprocess.run([sys.executable, "-m", "pega_tracer", "--file", str(XML), "--status", "FAIL",
                              "--format", "json", "--no-summary"], cwd=ROOT / "src", capture_output=True, text=True, check=True)
        self.assertEqual(sorted(r["seq"] for r in json.loads(out.stdout)), [3, 4])


if __name__ == "__main__":
    unittest.main()
