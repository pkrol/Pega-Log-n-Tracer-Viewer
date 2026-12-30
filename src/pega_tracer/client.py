"""Direct HTTP polling client for the Pega Tracer event queue."""
import time
import urllib.request

from .parser import parse_events


class TracerClient:
    def __init__(self, base_url, conn_id, node_id, cookie, session_type="STANDARD", max_events=200):
        # base_url example: https://host/prweb/app/myapp/
        self.base = base_url.rstrip("/") + "/"
        self.conn, self.node, self.cookie = conn_id, node_id, cookie
        self.session_type, self.max_events = session_type, max_events
        self.seen = set()

    def _url(self):
        return (self.base + "?pzDebugRequest=Trace&pzMaxEvents=%d&pzCommandSession="
                "&pzDebugConnection=%s&pzXmlOnly=true&pzNodeID=%s&pySessionType=%s"
                % (self.max_events, self.conn, self.node, self.session_type))

    def fetch_xml(self):
        req = urllib.request.Request(self._url(), headers={"Cookie": self.cookie})
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = resp.read().decode("utf-8", "replace")
        if "<html" in body[:500].lower():
            raise PermissionError("Session expired or not logged in (got HTML, not trace XML).")
        return body

    def poll(self, raw_sink=None):
        """One poll. Returns new events (deduplicated by requestor, sequence, type)."""
        xml = self.fetch_xml()
        if raw_sink:
            raw_sink.write(xml + "\n")
        new = []
        for ev in parse_events(xml):
            key = (ev["requestor"], ev["seq"], ev["type"])
            if key not in self.seen:
                self.seen.add(key)
                new.append(ev)
        return new

    def stream(self, interval=1.0, duration=None, raw_sink=None):
        end = time.time() + duration if duration else None
        while end is None or time.time() < end:
            for ev in self.poll(raw_sink):
                yield ev
            time.sleep(interval)
