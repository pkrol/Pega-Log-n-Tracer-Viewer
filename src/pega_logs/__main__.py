"""CLI: py -m pega_logs --log tmp/log-pega.json [filters]. Input = JSON saved from browser/pega-logs.js (LV.get)."""
import argparse
import glob
import json
import os
import re
import sys
from datetime import datetime, timedelta

from pega_mask import Masker

from .parser import by_report, count_table, fmt, match, parse, summarize

STATE_NAME = ".pega_logs_state.json"  # kept next to the first --log file, never inside the skill


def since_value(s):
    """'15m', '2h' (relative to now, local time of the log) or 'HH:MM' (today) or a full timestamp."""
    if not s:
        return None
    m = re.fullmatch(r"(\d+)([mh])", s)
    if m:
        delta = timedelta(minutes=int(m.group(1))) if m.group(2) == "m" else timedelta(hours=int(m.group(1)))
        return (datetime.utcnow() - delta).strftime("%Y-%m-%d %H:%M:%S")
    if re.fullmatch(r"\d\d:\d\d(:\d\d)?", s):
        return datetime.utcnow().strftime("%Y-%m-%d ") + s
    return s


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(prog="pega_logs", description="Filter and analyse PegaRULES logs fetched by browser/pega-logs.js")
    ap.add_argument("--log", required=True, help="JSON from LV.get (or a raw .log/.txt file); glob or comma list allowed")
    ap.add_argument("--level", help="Regex, e.g. 'ERROR|WARN'")
    ap.add_argument("--cat", help="Regex on the logger category, e.g. 'Connect|Rest'")
    ap.add_argument("--text", help="Regex in message + stack trace")
    ap.add_argument("--user", help="Regex on the operator / context")
    ap.add_argument("--requestor", help="Requestor ID")
    ap.add_argument("--app", help="Regex on the application, e.g. MyApp")
    ap.add_argument("--since", help="'15m', '2h', 'HH:MM' or a timestamp (server time = GMT on Pega Cloud)")
    ap.add_argument("--until", help="Same formats as --since")
    ap.add_argument("--new", action="store_true", help="Only entries newer than the previous --new call (per log type)")
    ap.add_argument("--by", help="Overview per FIELD (app, cat, user, thread): entries, share, ERROR, WARN, top problems")
    ap.add_argument("--per", type=int, default=3, help="Top problems per --by row")
    ap.add_argument("--count", help="Aggregate: FIELD or FIELD:REGEX. Fields: level, cat, user, app, thread, sig, root")
    ap.add_argument("--rows", type=int, default=0, help="Also print the last N matching entries")
    ap.add_argument("--stack", type=int, default=0, help="Stack trace lines per printed entry")
    ap.add_argument("--top", type=int, default=20)
    ap.add_argument("--format", choices=("md", "json"), default="md")
    ap.add_argument("--unmask", action="store_true", help="Show secrets in messages and stack traces (default: ***)")
    a = ap.parse_args(argv)

    entries, ltype, first = [], "file", None
    for pat in a.log.split(","):
        for fn in sorted(glob.glob(pat.strip())) or [pat.strip()]:
            first = first or fn
            with open(fn, encoding="utf-8", errors="replace") as f:
                raw = f.read()
            if fn.endswith(".json"):
                d = json.loads(raw)
                ltype, raw = d.get("type", ltype), d.get("text", "")
            entries += parse(raw)
    entries.sort(key=lambda e: e["ts"])
    mk = Masker()
    if not mk.allow_unmask(a.unmask):
        for e in entries:
            e["msg"] = mk.text(e["msg"])
            e["extra"] = [mk.text(x) for x in e["extra"]]

    rx = lambda s: re.compile(s, re.I) if s else None
    flt = dict(level=rx(a.level), cat=rx(a.cat), text=rx(a.text), user=rx(a.user), app=rx(a.app),
               requestor=a.requestor, since=since_value(a.since), until=since_value(a.until))
    STATE = os.path.join(os.path.dirname(os.path.abspath(first or ".")), STATE_NAME)
    state = {}
    if a.new:
        try:
            with open(STATE, encoding="utf-8") as f:
                state = json.load(f)
        except (OSError, ValueError):
            state = {}
        last = state.get(ltype)
        if last and (not flt["since"] or last > flt["since"]):
            flt["since"] = last + "\x00"  # strictly newer
    hits = [e for e in entries if match(e, flt)]
    if a.new and entries:
        state[ltype] = entries[-1]["ts"]
        os.makedirs(os.path.dirname(STATE), exist_ok=True)
        with open(STATE, "w", encoding="utf-8") as f:
            json.dump(state, f)

    if a.format == "json":
        print(json.dumps(hits[-(a.rows or len(hits)):], indent=1, ensure_ascii=False))
        return 0
    if a.by:
        print(by_report(hits, a.by, a.top, a.per))
    elif a.count:
        print(count_table(hits, a.count, a.top))
    else:
        print(summarize(hits, a.top))
    if a.rows:
        print()
        for e in hits[-a.rows:]:
            print(fmt(e, a.stack))
    return 0


if __name__ == "__main__":
    sys.exit(main())
