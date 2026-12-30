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

from pega_mask import Masker  # noqa: E402

FIX = ROOT / "test" / "fixtures"
SECRETS = ("synthPass1", "synth-secret-2", "synth-key-3", "synth-token-4", "synth-bearer-5", "synth-token-6", "synth-scope-7", "eyJhbGci")


def run(mod, *args, env=None):
    e = dict(os.environ, PYTHONIOENCODING="utf-8", **(env or {}))
    return subprocess.run([sys.executable, "-m", mod, *args], cwd=ROOT / "src", capture_output=True, text=True,
                          encoding="utf-8", check=True, env=e).stdout


class Masking(unittest.TestCase):
    def assertNoSecret(self, out):
        for s in SECRETS:
            self.assertNotIn(s, out)

    def test_text_patterns(self):
        m = Masker({})
        self.assertEqual(m.text("Authorization: Bearer abc.def password=x1 <ClientSecret>y</ClientSecret> \"apiKey\":\"z\" Mode=ok"),
                         "Authorization: *** *** password=*** <ClientSecret>***</ClientSecret> \"apiKey\":\"***\" Mode=ok")

    def test_logs_masked_unless_unmask(self):
        out = run("pega_logs", "--log", str(FIX / "secrets.log"), "--rows", "5", "--stack", "3")
        self.assertNoSecret(out)
        self.assertIn("<Name>visible-name</Name>", out)
        self.assertIn("password=synthPass1", run("pega_logs", "--log", str(FIX / "secrets.log"), "--rows", "5", "--unmask"))

    def test_trace_values_masked(self):
        out = run("pega_tracer", "--rows", str(FIX / "trace-secrets.json"), "--format", "json")
        self.assertNoSecret(out)
        ev = json.loads(out)
        self.assertEqual(ev[0]["params"]["Mode"], "visible-mode")
        self.assertEqual(ev[1]["primary"]["Scope"], "***")  # secret page AccessTokenPage

    def test_env_lists_and_no_unmask(self):
        env = {"PEGA_DIAG_MASK_VALUES": r"[A-Z]{2}\d{20}", "PEGA_DIAG_MASK": "^user$", "PEGA_DIAG_NO_UNMASK": "1"}
        out = run("pega_logs", "--log", str(FIX / "secrets.log"), "--rows", "5", "--unmask", env=env)
        self.assertNoSecret(out)
        self.assertIn("iban=***", out)
        self.assertIn('"user":"***"', out)
        self.assertNoSecret(run("pega_tracer", "--rows", str(FIX / "trace-secrets.json"), "--prop", ".", "--unmask", env=env))

    def test_settings_file_custom_names(self):
        env = {"PEGA_DIAG_CONFIG": str(FIX / "custom-config.json")}
        out = run("pega_logs", "--log", str(FIX / "custom-names.log"), "--rows", "5", "--stack", "5", "--unmask", env=env)
        out += run("pega_tracer", "--rows", str(FIX / "trace-custom.json"), "--prop", ".", "--unmask", env=env)
        for s in ("custom-pw-", "custom-key-", "custom-name-", "DE00123456780000000001"):
            self.assertNotIn(s, out)
        self.assertIn("UserPW=*** Kennwort: *** mode=visible-mode", out)
        self.assertIn("Param.Branch = visible-branch", out)


if __name__ == "__main__":
    unittest.main()
