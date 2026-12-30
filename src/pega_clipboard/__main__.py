"""CLI: py -m pega_clipboard --dump tmp/clip.json [--find REGEX | --page REGEX | --pages [REGEX] | --diff OLD.json]

Input = JSON from browser/pega-clipboard.js: CB.dump(...) or CB.page(...) (or a list of them).
Secrets are masked by default (keys like password / token / secret, pages AccessTokenPage, D_pzSSOAttributes).
"""
import argparse
import json
import re
import sys

from pega_mask import Masker

from . import parser
from .parser import cut, diff, find, lines, load, page_table, summary, where


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(prog="pega_clipboard", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dump", required=True, help="JSON from CB.dump / CB.page")
    ap.add_argument("--where", help="Regex on group/level: user, dp/thread, dp/requestor, dp/node, system")
    ap.add_argument("--pages", nargs="?", const="", help="List pages (optional regex on name / params / class)")
    ap.add_argument("--page", help="Show all values of the pages whose name / params / internal name match this regex")
    ap.add_argument("--find", help="Regex on property path OR value, over all pages (also page names)")
    ap.add_argument("--prop", help="Regex on the property path only, e.g. 'pxResults\\(\\d+\\)\\.ID$'")
    ap.add_argument("--value", help="Regex on the value only")
    ap.add_argument("--diff", help="Older dump: show pages added / removed and values changed (old -> new)")
    ap.add_argument("--ignore", help="With --diff: regex on paths to skip, e.g. 'pzLoadTime|pxQueryTimeStamp'")
    ap.add_argument("--unmask", action="store_true", help="Show secret values (default: ***)")
    ap.add_argument("--max", type=int, default=200, help="Max output lines (default 200)")
    ap.add_argument("--format", choices=("md", "json"), default="md")
    a = ap.parse_args(argv)
    parser.M = Masker()
    a.unmask = parser.M.allow_unmask(a.unmask)
    rx = lambda s: re.compile(s, re.I) if s else None

    meta, pages = load(a.dump)
    if a.where:
        w = rx(a.where)
        pages = [p for p in pages if w.search(where(p))]
    out = []

    def emit(s):
        out.append(s)

    if a.diff:
        _, old = load(a.diff)
        if a.where:
            old = [p for p in old if rx(a.where).search(where(p))]
        d = diff(old, pages, a.unmask, rx(a.ignore))
        if a.format == "json":
            print(json.dumps({"added": [p["label"] for p in d["added"]], "removed": [p["label"] for p in d["removed"]],
                              "changed": [{"page": p["label"], "path": k, "old": o, "new": n} for p, k, o, n in d["changed"]]}, indent=1, ensure_ascii=False))
            return 0
        emit(f"Diff: +{len(d['added'])} pages, -{len(d['removed'])} pages, {len(d['changed'])} values changed")
        for p in d["added"]:
            emit(f"+ PAGE {p['label']} ({p.get('cls') or ''}, {where(p)})")
        for p in d["removed"]:
            emit(f"- PAGE {p['label']} ({p.get('cls') or ''}, {where(p)})")
        for p, k, o, n in d["changed"]:
            emit(f"~ {p['label']} .{k}: {cut(o) if o is not None else '(none)'} -> {cut(n) if n is not None else '(none)'}")
    elif a.find or a.prop or a.value:
        hits = find(pages, rx(a.prop), rx(a.value), rx(a.find), a.unmask)
        if a.format == "json":
            print(json.dumps([{"page": p["label"], "where": where(p), "path": k, "value": v} for p, k, v in hits[:a.max]], indent=1, ensure_ascii=False))
            return 0
        emit(f"{len(hits)} hits in {len({id(p) for p, _, _ in hits})} pages (of {len(pages)})")
        for p, k, v in hits:
            emit(f"{p['label']} [{where(p)}] .{k} = {cut(v)}" if k != "(page)" else f"{p['label']} [{where(p)}] (page, class {v})")
    elif a.page:
        r = rx(a.page)
        sel = [p for p in pages if r.search(p["label"]) or r.search(p.get("page") or "")]
        if a.format == "json":
            print(json.dumps([{"page": p["label"], "where": where(p), "data": dict(lines(p, a.unmask))} for p in sel], indent=1, ensure_ascii=False))
            return 0
        emit(f"{len(sel)} pages match")
        for p in sel:
            emit(f"## {p['label']} ({p.get('cls') or ''}, {where(p)}, page {p.get('page') or p['label']})")
            if p.get("error"):
                emit("  " + p["error"])
            for k, v in lines(p, a.unmask):
                emit(f"  .{k} = {cut(v)}")
    elif a.pages is not None:
        r = rx(a.pages)
        sel = [p for p in pages if not r or r.search(" ".join(filter(None, [p["label"], p.get("cls"), p.get("page")])))]
        emit(page_table(sel))
    else:
        emit(summary(meta, pages))
        emit("")
        emit("Next: --pages [REGEX], --page REGEX, --find REGEX, --prop / --value REGEX, --diff OLD.json")

    if len(out) > a.max:
        out = out[:a.max] + [f"… {len(out) - a.max} more lines (narrow the query or use --max)"]
    print("\n".join(out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
