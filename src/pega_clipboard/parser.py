"""Clipboard dumps from browser/pega-clipboard.js (CB.dump / CB.page): flatten, search, diff, mask secrets."""
import json
import re

MAX_VALUE = 400
SECRET_KEY = re.compile(r"(?i)(passw|pwd|secret|credential|apikey|api_key|privatekey|authorization|cookie|token$)")
SECRET_PAGES = re.compile(r"^(AccessTokenPage|D_pzSSOAttributes)$")
NOISE_PAGE = re.compile(r"^D_ThreadList$")
NOISE_PATH = re.compile(r"^pxClientExchange$")


def load(path):
    """Dump (CB.dump), single page (CB.page) or a list of them -> (meta, pages). Each page gets a 'label'."""
    with open(path, encoding="utf-8") as f:
        d = json.load(f)
    items = d if isinstance(d, list) else [d]
    pages, meta = [], {}
    for it in items:
        if "pages" in it:
            meta = {k: v for k, v in it.items() if k != "pages"}
            pages += it["pages"]
        elif "data" in it or "error" in it:
            meta = {k: it.get(k) for k in ("requestor", "thread", "node", "at", "ms")}
            data = it.get("data")
            pages.append({"name": it.get("asked") or it.get("name"), "page": it.get("name"), "data": data, "error": it.get("error"),
                          "bytes": it.get("bytes"), "cls": (data or {}).get("pxObjClass", "")})
    for p in pages:
        p["label"] = p.get("params") or p.get("name") or p.get("page") or "?"
    return meta, pages


def flatten(obj, prefix=""):
    """Yield (path, value) for scalars. Lists: key(1), key(2) ... (1-based like Pega)."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from flatten(v, f"{prefix}.{k}" if prefix else k)
    elif isinstance(obj, list):
        if not obj:
            yield prefix, "[]"
        for i, v in enumerate(obj, 1):
            yield from flatten(v, f"{prefix}({i})")
    else:
        yield prefix, "" if obj is None else str(obj)


def mask(page, path, value):
    if not value:
        return value
    if SECRET_PAGES.match(page.get("name") or "") or SECRET_KEY.search(re.sub(r"\(\d+\)$", "", path.rsplit(".", 1)[-1])):
        return "***"
    return value


def lines(page, unmask=False):
    for path, v in flatten(page.get("data") or {}):
        yield path, (v if unmask else mask(page, path, v))


def cut(v):
    v = "" if v is None else v.replace("\n", "\\n")
    return v if len(v) <= MAX_VALUE else v[:MAX_VALUE] + f"… ({len(v)} chars)"


def where(p):
    return (p.get("group") or "") + ("/" + p["level"] if p.get("level") else "")


def find(pages, prop=None, value=None, text=None, unmask=False):
    """Hits: (page, path, value). prop = regex on the path, value = regex on the value, text = path or value."""
    out = []
    for p in pages:
        if text and not prop and not value and (text.search(p["label"]) or text.search(p.get("cls") or "")):
            out.append((p, "(page)", p.get("cls") or ""))
        for path, v in lines(p, unmask):
            if prop and not prop.search(path):
                continue
            if value and not value.search(v):
                continue
            if text and not (text.search(path) or text.search(v)):
                continue
            out.append((p, path, v))
    return out


def _index(pages, unmask=False):
    return {(p.get("page") or p["label"]): (p, dict(lines(p, unmask))) for p in pages if not p.get("error") and not NOISE_PAGE.match(p.get("name") or "")}


def diff(old_pages, new_pages, unmask=False, ignore=None):
    """-> dict(added=[page], removed=[page], changed=[(page, path, old, new)]). ignore = regex on paths to skip.
    Always skipped (noise from every request / from the tool itself): page D_ThreadList, path pxClientExchange."""
    a, b = _index(old_pages, unmask), _index(new_pages, unmask)
    res = {"added": [b[k][0] for k in b if k not in a], "removed": [a[k][0] for k in a if k not in b], "changed": []}
    for k in b:
        if k not in a:
            continue
        x, y = a[k][1], b[k][1]
        for path in sorted(set(x) | set(y)):
            if NOISE_PATH.match(path) or (ignore and ignore.search(path)):
                continue
            if x.get(path) != y.get(path):
                res["changed"].append((b[k][0], path, x.get(path), y.get(path)))
    return res


def summary(meta, pages):
    groups = {}
    for p in pages:
        g = where(p) or "?"
        n, b = groups.get(g, (0, 0))
        groups[g] = (n + 1, b + (p.get("bytes") or 0))
    out = [f"Requestor {meta.get('requestor', '?')} | thread {meta.get('thread', '?')} | {len(pages)} pages | "
           f"{sum(p.get('bytes') or 0 for p in pages)} bytes | {meta.get('ms', '?')} ms | {meta.get('at', '')}", "",
           "| Group | Pages | Bytes |", "|---|---|---|"]
    for g, (n, b) in sorted(groups.items()):
        out.append(f"| {g} | {n} | {b} |")
    errs = [p for p in pages if p.get("error")]
    if errs:
        out += ["", f"Not readable: {len(errs)} - " + ", ".join(f"{p['label']} ({p['error'][:60]})" for p in errs[:10])]
    return "\n".join(out)


def page_table(pages):
    out = ["| Page | Class | Where | Props | Bytes |", "|---|---|---|---|---|"]
    for p in pages:
        n = sum(1 for _ in flatten(p["data"])) if p.get("data") else 0
        out.append(f"| {p['label']} | {p.get('cls') or ''} | {where(p)} | {n} | {p.get('bytes') or ''} |")
    return "\n".join(out)
