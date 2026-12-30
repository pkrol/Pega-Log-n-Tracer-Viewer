import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
# Tests never read the real settings file of the user.
os.environ["PEGA_DIAG_CONFIG"] = str(ROOT / "test" / "fixtures" / "no-such-config.json")

from pega_clipboard.parser import find, flatten  # noqa: E402

# Synthetic dump in the CB.dump format (no lab or client data).
def dump(status="Open", extra=False):
    pages = [
        {"name": "D_AcmeCustomer", "page": "D_AcmeCustomer_pa123pz", "cls": "Acme-Data-Customer", "group": "dp", "level": "requestor",
         "params": 'D_AcmeCustomer[ID:"C-1"]', "bytes": 200,
         "data": {"pxObjClass": "Acme-Data-Customer", "ID": "C-1", "Name": "Synthetic Ltd", "Orders": [{"No": "O-1"}, {"No": "MOCK500"}]}},
        {"name": "pyWorkPage", "page": "pyWorkPage", "cls": "Acme-Work-Claim", "group": "user", "bytes": 120,
         "data": {"pxObjClass": "Acme-Work-Claim", "pyStatusWork": status, "Customer": {"ID": "C-1"}}},
        {"name": "AccessTokenPage", "page": "AccessTokenPage", "cls": "Data-Admin-Security-OAuth2-AccessToken", "group": "user",
         "data": {"pyAccessToken": "abc", "pxObjClass": "Data-Admin-Security-OAuth2-AccessToken"}},
        {"name": "Cfg", "page": "Cfg", "cls": "Acme-Cfg", "group": "user", "data": {"ClientSecret": "s3cr3t", "Url": "https://x"}},
    ]
    if extra:
        pages.append({"name": "NewPage", "page": "NewPage", "cls": "Acme-Tmp", "group": "user", "data": {"A": "1"}})
    return {"requestor": "HSYNTHETIC", "thread": "STANDARD", "ms": 10, "pages": pages}


def run(*args):
    return subprocess.run([sys.executable, "-m", "pega_clipboard", *args], cwd=ROOT / "src", capture_output=True, text=True, check=True).stdout


class Clipboard(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.a = pathlib.Path(self.tmp.name, "a.json")
        self.b = pathlib.Path(self.tmp.name, "b.json")
        self.a.write_text(json.dumps(dump()), encoding="utf-8")
        self.b.write_text(json.dumps(dump("Resolved-Completed", extra=True)), encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def test_flatten_lists_are_one_based(self):
        self.assertIn(("Orders(2).No", "MOCK500"), list(flatten(dump()["pages"][0]["data"])))

    def test_find_value_shows_dp_with_params(self):
        out = run("--dump", str(self.a), "--find", "MOCK500")
        self.assertIn('D_AcmeCustomer[ID:"C-1"] [dp/requestor] .Orders(2).No = MOCK500', out)

    def test_secrets_masked_unless_unmask(self):
        out = run("--dump", str(self.a), "--page", "Cfg|AccessTokenPage")
        self.assertIn(".ClientSecret = ***", out)
        self.assertIn(".pyAccessToken = ***", out)
        self.assertNotIn("s3cr3t", out)
        self.assertIn(".ClientSecret = s3cr3t", run("--dump", str(self.a), "--page", "Cfg", "--unmask"))

    def test_diff_pages_and_values(self):
        out = run("--dump", str(self.b), "--diff", str(self.a))
        self.assertIn("+1 pages, -0 pages, 1 values changed", out)
        self.assertIn("+ PAGE NewPage", out)
        self.assertIn("~ pyWorkPage .pyStatusWork: Open -> Resolved-Completed", out)

    def test_find_on_value_does_not_match_secret(self):
        pages = [dict(p, label=p["name"]) for p in dump()["pages"]]
        self.assertEqual(find(pages, value=re.compile("s3cr3t")), [])

    def test_where_filter(self):
        out = run("--dump", str(self.a), "--where", "dp/", "--pages")
        self.assertIn("D_AcmeCustomer", out)
        self.assertNotIn("pyWorkPage", out)


if __name__ == "__main__":
    unittest.main()
