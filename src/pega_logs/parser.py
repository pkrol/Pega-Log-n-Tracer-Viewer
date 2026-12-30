"""Parse PegaRULES log text (Log4j2 Pega layout) into entries and analyse them."""
import re
from collections import defaultdict

HEAD = re.compile(
    r"^(?P<ts>\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,\d{3}) \[(?P<thread>[^\]]*)\] \[(?P<tab>[^\]]*)\] \[(?P<ui>[^\]]*)\] "
    r"\[(?P<app>[^\]]*)\] \((?P<cat>[^)]*)\) (?P<level>[A-Z]+)\s+(?P<rest>.*)$")
REQ = re.compile(r"\b[A-Z0-9]{34}\b")
EXC = re.compile(r"^(?:Caused by: )?([\w$.]+(?:Exception|Error|Throwable))(?::\s*(.*))?")


def parse(text):
    entries, cur = [], None
    for line in text.replace("\r", "").split("\n"):
        m = HEAD.match(line)
        if m:
            d = {k: v.strip() for k, v in m.groupdict().items()}
            ctx, sep, msg = d.pop("rest").partition(" - ")
            if not sep:
                ctx, msg = "", ctx
            d["ctx"], d["msg"] = ctx.strip(), msg.strip()
            r = REQ.findall(ctx)
            d["requestor"] = r[-1] if r else ""
            tail = ctx.split()
            d["user"] = tail[-1] if tail and not REQ.fullmatch(tail[-1]) and "|" not in tail[-1] else ""
            d["extra"] = []
            cur = d
            entries.append(d)
        elif cur is not None and line.strip():
            cur["extra"].append(line.rstrip())
    return entries


def root_cause(e):
    """Last 'Caused by' (or the first exception line) of the stack trace."""
    found = None
    for line in e["extra"]:
        m = EXC.match(line.strip())
        if m:
            found = m.group(1) + (": " + m.group(2)[:160] if m.group(2) else "")
    return found or ""


def signature(e):
    """Message with variable parts (ids, numbers, quoted values) masked - groups equal errors."""
    s = e["msg"][:300]
    s = REQ.sub("<REQ>", s)
    s = re.sub(r"\b[0-9a-fA-F]{16,}\b", "<HEX>", s)
    s = re.sub(r"'[^']{0,80}'|\"[^\"]{0,80}\"", "'<V>'", s)
    s = re.sub(r"\d+", "#", s)
    return "%s | %s | %s" % (e["level"], e["cat"], s)


def match(e, f):
    if f.get("level") and not f["level"].search(e["level"]):
        return False
    if f.get("cat") and not f["cat"].search(e["cat"]):
        return False
    if f.get("user") and not f["user"].search(e["user"] + " " + e["ctx"]):
        return False
    if f.get("requestor") and f["requestor"] not in e["ctx"]:
        return False
    if f.get("app") and not f["app"].search(e["app"]):
        return False
    if f.get("since") and e["ts"] < f["since"]:
        return False
    if f.get("until") and e["ts"] > f["until"]:
        return False
    if f.get("text") and not f["text"].search(e["msg"] + "\n" + "\n".join(e["extra"])):
        return False
    return True


def fmt(e, stack=0):
    s = "%s %-5s (%s) %s%s" % (e["ts"][11:], e["level"], e["cat"], (e["user"] + " ") if e["user"] else "", e["msg"][:300])
    rc = root_cause(e)
    if rc:
        s += "\n    root: " + rc
    if stack:
        s += "".join("\n    " + x[:200] for x in e["extra"][:stack])
    return s


def summarize(entries, top=20):
    if not entries:
        return "No matching entries."
    lv = defaultdict(int)
    for e in entries:
        lv[e["level"]] += 1
    out = ["%d entries, %s .. %s | %s" % (len(entries), entries[0]["ts"], entries[-1]["ts"],
                                         ", ".join("%s %d" % kv for kv in sorted(lv.items(), key=lambda kv: -kv[1])))]
    groups = defaultdict(list)
    for e in entries:
        if e["level"] in ("ERROR", "FATAL", "WARN", "ALERT"):
            groups[signature(e)].append(e)
    if groups:
        out += ["", "| # | count | first | last | level | category | message (masked) | root cause |",
                "|---|---:|---|---|---|---|---|---|"]
        for i, (sig, es) in enumerate(sorted(groups.items(), key=lambda kv: -len(kv[1]))[:top], 1):
            lvl, cat, msg = sig.split(" | ", 2)
            out.append("| %d | %d | %s | %s | %s | %s | %s | %s |" % (
                i, len(es), es[0]["ts"][11:19], es[-1]["ts"][11:19], lvl, cat, msg[:140].replace("|", "/"),
                root_cause(es[-1])[:120].replace("|", "/")))
        if len(groups) > top:
            out.append("... %d more error/warn groups" % (len(groups) - top))
    return "\n".join(out)


def count_table(entries, spec, top=0):
    """FIELD or FIELD:REGEX (group 1 = key). Extra fields: sig (masked message), root (root cause)."""
    field, _, rx = spec.partition(":")
    rx = re.compile(rx, re.I) if rx else None
    agg = defaultdict(int)
    for e in entries:
        val = signature(e) if field == "sig" else root_cause(e) if field == "root" else str(e.get(field, ""))
        if rx:
            m = rx.search(val)
            if not m:
                continue
            val = m.group(1) if m.groups() else m.group(0)
        agg[val or "(empty)"] += 1
    out = ["| %s | count |" % field, "|---|---:|"]
    rows = sorted(agg.items(), key=lambda kv: -kv[1])
    out += ["| %s | %d |" % (k[:160].replace("|", "/"), v) for k, v in (rows[:top] if top else rows)]
    if top and len(rows) > top:
        out.append("... %d more" % (len(rows) - top))
    return "\n".join(out)

def by_report(entries, field="app", top=20, per=3):
    """Who writes the most to the log and what its main problems are. One row per FIELD value (app, cat, user...)."""
    if not entries:
        return "No matching entries."
    groups = defaultdict(list)
    for e in entries:
        groups[e.get(field) or "(none)"].append(e)
    total = len(entries)
    out = ["%d entries, %s .. %s, %d x %s" % (total, entries[0]["ts"], entries[-1]["ts"], len(groups), field), "",
           "| %s | entries | share | ERROR | WARN | top problems (count x masked message) |" % field,
           "|---|---:|---:|---:|---:|---|"]
    rows = sorted(groups.items(), key=lambda kv: -len(kv[1]))
    for key, es in rows[:top]:
        lv = defaultdict(int)
        sig = defaultdict(int)
        for e in es:
            lv[e["level"]] += 1
            if e["level"] in ("ERROR", "FATAL", "WARN", "ALERT"):
                rc = root_cause(e)
                sig[signature(e).split(" | ", 1)[1] + (" -> " + rc[:70] if rc else "")] += 1
        probs = "<br>".join("%d x %s" % (n, s[:180].replace("|", "/"))
                            for s, n in sorted(sig.items(), key=lambda kv: -kv[1])[:per])
        out.append("| %s | %d | %.0f%% | %d | %d | %s |" % (key[:40].replace("|", "/"), len(es), 100.0 * len(es) / total,
                                                         lv["ERROR"] + lv["FATAL"], lv["WARN"], probs or "-"))
    if len(rows) > top:
        out.append("... %d more" % (len(rows) - top))
    return "\n".join(out)
