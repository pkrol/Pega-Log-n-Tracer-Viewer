"""Secret masking shared by pega_tracer, pega_logs and pega_clipboard. Mirror of mcp-server/lib/mask.mjs (keep both equal).

Defaults + the settings file ~/.pega-diag/config.json (PEGA_DIAG_CONFIG = other path) + env (added to the file):
  mask.keys   / PEGA_DIAG_MASK        regex on property / key names
  mask.pages  / PEGA_DIAG_MASK_PAGES  regex on page names: every value of such a page is masked
  mask.values / PEGA_DIAG_MASK_VALUES regex on values / text: each match becomes *** (e.g. IBAN, e-mail)
  noUnmask    / PEGA_DIAG_NO_UNMASK=1 ignore every unmask request
"""
import json
import os
import re

STARS = "***"
DEFAULT_KEY = re.compile(r"(passw|pwd|secret|credential|apikey|api_key|privatekey|authorization|cookie|token$)", re.I)
DEFAULT_PAGES = re.compile(r"^(AccessTokenPage|D_pzSSOAttributes)$")
DEFAULT_VALUES = [
    re.compile(r"\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*", re.I),  # JWT
    re.compile(r"(?<=\bBearer )[A-Za-z0-9._~+/=-]+", re.I),
    re.compile(r"(?<=\bBasic )[A-Za-z0-9+/=]{8,}", re.I),
]
KV = re.compile(r"([A-Za-z_][A-Za-z0-9_.-]*)([\"']?[ \t]*[:=][ \t]*[\"']?)([^\s\"',;&<>]+)")
XML_EL = re.compile(r"<([A-Za-z_][A-Za-z0-9_.-]*)>([^<]+)</\1>")


def config_path(env=None):
    env = os.environ if env is None else env
    return env.get("PEGA_DIAG_CONFIG") or os.path.join(os.path.expanduser("~"), ".pega-diag", "config.json")


def load_config(env=None):
    """{} if the file does not exist; raises on invalid JSON, so a broken mask list is never ignored silently."""
    f = config_path(env)
    try:
        with open(f, encoding="utf-8-sig") as fh:
            txt = fh.read()
    except OSError:
        return {}
    try:
        return json.loads(txt)
    except ValueError as e:
        raise SystemExit("pega-diag settings file %s is not valid JSON: %s" % (f, e))


def _join(env_val, lst):
    items = [env_val] + (lst if isinstance(lst, list) else [])
    return "|".join("(?:%s)" % s for s in items if isinstance(s, str) and s)


def _leaf(name):
    return re.sub(r"\(\d+\)$", "", str(name).rsplit(".", 1)[-1])


class Masker:
    def __init__(self, env=None):
        env = os.environ if env is None else env
        rx = lambda s: re.compile(s, re.I) if s else None
        cfg = load_config(env)
        mk = cfg.get("mask") or {}
        self.extra_key = rx(_join(env.get("PEGA_DIAG_MASK", ""), mk.get("keys")))
        self.extra_pages = rx(_join(env.get("PEGA_DIAG_MASK_PAGES", ""), mk.get("pages")))
        v = rx(_join(env.get("PEGA_DIAG_MASK_VALUES", ""), mk.get("values")))
        self.values = DEFAULT_VALUES + ([v] if v else [])
        self.no_unmask = env.get("PEGA_DIAG_NO_UNMASK") == "1" or cfg.get("noUnmask") is True

    def allow_unmask(self, unmask):
        return bool(unmask) and not self.no_unmask

    def is_key(self, name):
        n = _leaf(name)
        return bool(DEFAULT_KEY.search(n) or (self.extra_key and self.extra_key.search(n)))

    def is_page(self, name):
        name = name or ""
        return bool(DEFAULT_PAGES.search(name) or (self.extra_pages and self.extra_pages.search(name)))

    def value(self, v):
        if not v:
            return v
        for r in self.values:
            v = r.sub(STARS, v)
        return v

    def prop(self, page_name, path, v):
        if not v:
            return v
        if self.is_page(page_name) or self.is_key(path):
            return STARS
        return self.value(v)

    def text(self, s):
        if not s:
            return s
        s = self.value(s)
        s = XML_EL.sub(lambda m: "<%s>%s</%s>" % (m.group(1), STARS, m.group(1)) if self.is_key(m.group(1)) else m.group(0), s)
        return KV.sub(lambda m: m.group(1) + m.group(2) + STARS if self.is_key(m.group(1)) and m.group(3) != STARS else m.group(0), s)

    def page(self, page_name, obj):
        if not isinstance(obj, dict):
            return obj
        return {k: self.prop(page_name, k, v) if isinstance(v, str) else v for k, v in obj.items()}
