"""CLI: python -m pega_tracer --base URL --conn ID --node ID  (cookie in env PEGA_COOKIE)."""
import argparse
import json
import os
import sys

from .client import TracerClient
from pega_mask import Masker

from .parser import Filter, fmt_line, fmt_params, load_rows, parse_events, summarize


def count_table(events, spec):
    import re
    from collections import defaultdict
    field, _, rx = spec.partition(":")
    rx = re.compile(rx, re.I) if rx else None
    agg = defaultdict(list)
    for ev in events:
        val = str(ev.get(field) or "")
        if rx:
            m = rx.search(val)
            if not m:
                continue
            val = m.group(1) if m.groups() else m.group(0)
        agg[val or "(empty)"].append(ev.get("elapsed") or 0)
    out = ["| %s | count | total ms | avg ms | max ms |" % field, "|---|---:|---:|---:|---:|"]
    for k, v in sorted(agg.items(), key=lambda kv: (-len(kv[1]), -sum(kv[1]))):
        out.append("| %s | %d | %d | %.1f | %d |" % (k, len(v), sum(v), sum(v) / len(v), max(v)))
    out.append("| **total** | %d | %d | | |" % (sum(len(v) for v in agg.values()), sum(sum(v) for v in agg.values())))
    return "\n".join(out)


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(prog="pega_tracer", description="Read the Pega Tracer stream, print only matching events.")
    ap.add_argument("--base", help="https://<lab>/prweb/app/<app>/")
    ap.add_argument("--conn", help="Tracer connection ID (requestor ID of the Dev Studio session)")
    ap.add_argument("--node", help="Node ID")
    ap.add_argument("--file", help="Parse a saved trace XML file instead of connecting")
    ap.add_argument("--cdp", type=int, help="Edge/Chrome remote debugging port (e.g. 9222). Uses the logged-in tab, no cookie needed")
    ap.add_argument("--rows", help="JSON file(s) from browser/remote-tracer.js: one file, a glob (tmp/chunk-*.json) or a comma list; merged by seq")
    ap.add_argument("--type", help="Regex on event type (e.g. 'Data Transform|Activity')")
    ap.add_argument("--rule", help="Regex on rule key / activity name")
    ap.add_argument("--text", help="Phrase or regex searched in the whole event XML")
    ap.add_argument("--status", help="Comma list, e.g. FAIL,WARN")
    ap.add_argument("--min-ms", type=int, help="Minimum elapsed ms")
    ap.add_argument("--requestor", help="Only events of this requestor ID")
    ap.add_argument("--show-noise", action="store_true", help="Include events of the Tracer's own thread")
    ap.add_argument("--duration", type=float, help="Stop after N seconds (default: until Ctrl+C)")
    ap.add_argument("--interval", type=float, default=1.0)
    ap.add_argument("--format", choices=("md", "json", "lines"), default="lines")
    ap.add_argument("--raw", help="Append raw XML to this file (use tmp/, git-ignored)")
    ap.add_argument("--no-summary", action="store_true")
    ap.add_argument("--prop", help="Regex on Param.<key> / Primary.<key> / value; prints matching page values per event")
    ap.add_argument("--params", choices=("changed", "full"), help="With --rows from PT.poll(id,{details:true}): print the param page per event")
    ap.add_argument("--unmask", action="store_true", help="Show secrets in page values and step info (default: ***)")
    ap.add_argument("--count", help="Aggregate: FIELD or FIELD:REGEX (group 1 = key). Fields: type, rule, method, activity, ruleset, step, page, status. E.g. method:^(\\S+)  or  rule")
    a = ap.parse_args(argv)

    flt = Filter(a.type, a.rule, a.text, a.status, a.min_ms, a.requestor, not a.show_noise)
    mk = Masker()
    unmask = mk.allow_unmask(a.unmask)

    def masked(evs):
        for ev in evs:
            if not unmask:
                for k in ("info", "messages", "raw"):
                    ev[k] = mk.text(ev.get(k) or "")
                if "params" in ev:
                    ev["params"] = mk.page("", ev["params"])
                    ev["primary"] = mk.page(ev.get("page") or "", ev.get("primary"))
            yield ev
    events = []

    import re
    prop_rx = re.compile(a.prop, re.I) if a.prop else None
    last_params = {}

    def emit(ev):
        events.append(ev)
        if a.format == "lines" and not a.count:
            print(fmt_line(ev), flush=True)
            if a.prop:
                for line in fmt_params(ev, prop=prop_rx):
                    print(line)
            elif a.params and ev.get("params"):
                for line in fmt_params(ev, last_params, a.params == "full"):
                    print(line)
                last_params.clear()
                last_params.update(ev["params"])

    if a.rows:
        import glob
        rows, seen = [], set()
        for pat in a.rows.split(","):
            for fn in sorted(glob.glob(pat.strip())) or [pat.strip()]:
                with open(fn, encoding="utf-8") as f:
                    for r in json.load(f):
                        if r.get("seq") not in seen:
                            seen.add(r.get("seq"))
                            rows.append(r)
        rows.sort(key=lambda r: r.get("seq") or 0)
        for ev in masked(load_rows(rows)):
            if flt.match(ev):
                emit(ev)
    elif a.file:
        with open(a.file, encoding="utf-8") as f:
            for ev in masked(parse_events(f.read())):
                if flt.match(ev):
                    emit(ev)
    else:
        if a.cdp:
            from .cdp import CdpTracerClient
            try:
                client = CdpTracerClient(a.base, a.conn, a.node, port=a.cdp)
            except (ConnectionError, OSError) as e:
                print("ERROR: %s" % e, file=sys.stderr)
                return 2
        else:
            cookie = os.environ.get("PEGA_COOKIE")
            if not (a.base and a.conn and a.node and cookie):
                ap.error("live mode needs --cdp PORT, or --base, --conn, --node and env PEGA_COOKIE")
            client = TracerClient(a.base, a.conn, a.node, cookie)
        sink = open(a.raw, "a", encoding="utf-8") if a.raw else None
        try:
            for ev in client.stream(a.interval, a.duration, sink):
                if flt.match(ev):
                    emit(ev)
        except KeyboardInterrupt:
            pass
        except PermissionError as e:
            print("ERROR: %s" % e, file=sys.stderr)
            return 2

    if a.count:
        print(count_table(events, a.count))
        return 0
    if a.format == "json":
        print(json.dumps([{k: v for k, v in e.items() if k != "raw"} for e in events], indent=1))
    elif not a.no_summary:
        print("\n" + summarize(events))
    return 0


if __name__ == "__main__":
    sys.exit(main())
