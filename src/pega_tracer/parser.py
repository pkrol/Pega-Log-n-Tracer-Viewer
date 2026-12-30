"""Parse Pega Tracer XML (pzDebugRequest=Trace&pzXmlOnly=true) into flat dicts."""
import re
import xml.etree.ElementTree as ET

FIELDS = (
    ("seq", "Sequence"), ("thread", "ThreadName"), ("requestor", "RequestorID"),
    ("type", "EventType"), ("activity", "ActivityName"), ("step", "StepNumber"),
    ("method", "StepMethod"), ("status", "mStepStatus"), ("info", "mStepStatusInfo"),
    ("elapsed", "Elapsed"), ("page", "PrimaryPageName"), ("when", "WhenStatus"),
    ("messages", "PrimaryPageMessages"),
)


def _flat(el, pre="", out=None, max_len=400):
    """Flatten <pagedata> into {"a.b": "value"}; long values are cut."""
    out = {} if out is None else out
    if el is None:
        return out
    for c in el:
        k = pre + "." + c.tag if pre else c.tag
        if len(c):
            _flat(c, k, out, max_len)
        else:
            v = c.text or ""
            out[k] = v[:max_len] + "...(%d)" % len(v) if len(v) > max_len else v
    return out


def parse_events(xml_text):
    """Return a list of event dicts. Returns [] for empty or invalid input.
    Reads the live Trace response (<TraceEventHeader>) and the classic Tracer "Save" file
    (<tracelog><TraceEvent>, which also carries the parameter and primary pages)."""
    xml_text = xml_text.lstrip("\ufeff").strip()
    if not xml_text.startswith("<"):
        return []
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    events = []
    for el in root.iter():
        if el.tag not in ("TraceEventHeader", "TraceEvent"):
            continue
        ev = {}
        for key, tag in FIELDS:
            child = el.find(tag)
            ev[key] = (child.text or "").strip() if child is not None else ""
        ev["rule"] = el.get("keyname", "")
        ev["ruleset"] = el.get("rsname", "")
        if not ev["info"] and el.find("DBTSQL") is not None:
            ev["info"] = (el.findtext("DBTSQL") or "").strip()
        if el.tag == "TraceEvent":
            ev["status"] = ev["status"] or el.get("stepStatus", "")
            ev["params"] = _flat(el.find("ParameterPageContent/pagedata"))
            ev["primary"] = _flat(el.find("PrimaryPageContent/pagedata"))
            # Without the stack trace and pages, so --text searches the event, not Java frames.
            ev["raw"] = " ".join([ET.tostring(c, encoding="unicode") for c in el
                                  if c.tag not in ("JavaStackTrace",)] + [str(v) for v in el.attrib.values()])
        else:
            ev["raw"] = ET.tostring(el, encoding="unicode")
        for k in ("seq", "elapsed"):
            ev[k] = int(ev[k]) if ev[k].lstrip("-").isdigit() else None
        events.append(ev)
    events.sort(key=lambda e: e["seq"] or 0)
    return events


def load_rows(rows):
    """Convert compact rows from browser/remote-tracer.js (PT.poll) into event dicts."""
    events = []
    for r in rows:
        ev = {key: "" for key, _ in FIELDS}
        ev.update(seq=r.get("seq"), type=r.get("type", ""), rule=r.get("rule", ""),
                  ruleset=r.get("rs", ""), step=r.get("step", ""), method=r.get("method", ""),
                  status=r.get("status", ""), info=r.get("info", ""), page=r.get("page", ""),
                  thread=r.get("thread", ""))
        ms = str(r.get("ms", ""))
        ev["elapsed"] = int(ms) if ms.lstrip("-").isdigit() else None
        ev["raw"] = " ".join(str(v) for v in r.values())
        ev["params"] = r.get("params")
        ev["primary"] = r.get("primary")
        events.append(ev)
    return events


BOILERPLATE = {"pxObjClass", "pyDefinitionKey", "pyClassName", "pyPageName", "pyRuleSet", "pyPageStructure"}


def fmt_params(ev, prev=None, full=False, prop=None):
    """Param page lines of one event; by default only keys that changed since the previous event.
    prop: compiled regex on 'Param.<key>' / 'Primary.<key>' / value - selects keys from both pages."""
    if prop:
        out = []
        for src, page in (("Param", ev.get("params") or {}), ("Primary", ev.get("primary") or {})):
            for k, v in page.items():
                if prop.search("%s.%s" % (src, k)) or prop.search(str(v)):
                    out.append("    %s.%s = %s" % (src, k, v))
        return out
    params = ev.get("params")
    if not params:
        return []
    prev = prev or {}
    out = []
    for k, v in params.items():
        if k in BOILERPLATE and not full:
            continue
        if full or prev.get(k) != v:
            out.append("    Param.%s = %s" % (k, v))
    return out


class Filter:
    def __init__(self, types=None, rule=None, text=None, status=None,
                 min_ms=None, requestor=None, hide_noise=True):
        rx = lambda s: re.compile(s, re.I) if s else None
        self.types, self.rule, self.text = rx(types), rx(rule), rx(text)
        self.status = {s.strip().upper() for s in status.split(",")} if status else None
        self.min_ms, self.requestor = min_ms, requestor
        self.noise = re.compile(r"^(Tracer|TraceApp)$") if hide_noise else None

    def match(self, ev):
        if self.noise and self.noise.match(ev["thread"]):
            return False
        if self.requestor and ev["requestor"] != self.requestor:
            return False
        if self.types and not self.types.search(ev["type"]):
            return False
        if self.rule and not self.rule.search(ev["rule"] + " " + ev["activity"]):
            return False
        if self.status and ev["status"].upper() not in self.status:
            return False
        if self.min_ms is not None and (ev["elapsed"] or 0) < self.min_ms:
            return False
        if self.text and not self.text.search(ev["raw"]):
            return False
        return True


def fmt_line(ev):
    parts = [str(ev["seq"]), ev["type"], ev["rule"] or ev["activity"]]
    if ev["step"]:
        parts.append("step " + ev["step"])
    if ev["method"]:
        parts.append(ev["method"])
    if ev["status"] and ev["status"].upper() != "GOOD":
        parts.append("[%s %s]" % (ev["status"], ev["info"][:120]))
    if ev["elapsed"] is not None:
        parts.append("%d ms" % ev["elapsed"])
    return " | ".join(p for p in parts if p)


def summarize(events, top=10):
    """Markdown summary: slowest steps, failures, connector calls, data page loads."""
    ends = [e for e in events if e["elapsed"] is not None]
    slow = sorted(ends, key=lambda e: -e["elapsed"])[:top]
    bad = [e for e in events if e["status"] and e["status"].upper() != "GOOD"]
    conn = [e for e in events if re.search(r"connect|service", e["type"], re.I)]
    dps = [e for e in events if e["type"] == "Data Pages"]
    counts = {}
    for e in events:
        counts[e["type"]] = counts.get(e["type"], 0) + 1
    out = ["# Trace summary", "", "Events: %d" % len(events), ""]
    out.append("Types: " + ", ".join("%s=%d" % kv for kv in sorted(counts.items(), key=lambda x: -x[1])))
    sections = (("Slowest steps", slow), ("Failed / warning steps", bad[:top]),
                ("Connector / service calls", conn[:top]), ("Data Page events", dps[:top]))
    for title, items in sections:
        out += ["", "## %s (%d)" % (title, len(items))]
        out += ["- " + fmt_line(e) for e in items] or ["- none"]
    return "\n".join(out)
