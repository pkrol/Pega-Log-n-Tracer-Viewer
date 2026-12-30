"""Fetch the Tracer poll URL through a logged-in Edge/Chrome tab over CDP.

Start the browser with: msedge --remote-debugging-port=9222 --user-data-dir=<dir>
Log in to the lab in that browser. No cookie leaves the browser.
"""
import json
import re
import urllib.request

import websocket  # pip install websocket-client

from .client import TracerClient


def list_tabs(port=9222):
    with urllib.request.urlopen("http://127.0.0.1:%d/json" % port, timeout=5) as r:
        return [t for t in json.load(r) if t.get("type") == "page"]


def discover_ids(tabs):
    """Find ConnectionID and NodeID in tab URLs (Tracer / Run popups carry them)."""
    for t in tabs:
        c = re.search(r"ConnectionID(?:=|%3D)([A-Z0-9]+)", t["url"])
        n = re.search(r"NodeID(?:=|%3D)([0-9a-f]{32})", t["url"])
        if c and n:
            return c.group(1), n.group(1)
    return None, None


class CdpTracerClient(TracerClient):
    def __init__(self, base_url, conn_id=None, node_id=None, port=9222, **kw):
        tabs = list_tabs(port)
        host = re.sub(r"^https?://([^/]+).*", r"\1", base_url)
        pages = [t for t in tabs if host in t["url"]]
        if not pages:
            raise ConnectionError("No open tab for %s. Log in to the lab in the debug browser." % host)
        if not (conn_id and node_id):
            conn_id, node_id = discover_ids(pages)
        if not (conn_id and node_id):
            raise ConnectionError("Cannot find ConnectionID/NodeID in tab URLs. Pass --conn and --node.")
        super().__init__(base_url, conn_id, node_id, cookie="", **kw)
        self.ws = websocket.create_connection(pages[0]["webSocketDebuggerUrl"], timeout=30, suppress_origin=True)
        self._id = 0

    def fetch_xml(self):
        self._id += 1
        expr = "fetch(%s,{credentials:'include'}).then(r=>r.text())" % json.dumps(self._url())
        self.ws.send(json.dumps({"id": self._id, "method": "Runtime.evaluate",
                                 "params": {"expression": expr, "awaitPromise": True, "returnByValue": True}}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == self._id:
                break
        res = msg.get("result", {})
        if "exceptionDetails" in res:
            raise ConnectionError("CDP fetch failed: %s" % res["exceptionDetails"].get("text"))
        body = res["result"].get("value", "")
        if "<html" in body[:500].lower():
            raise PermissionError("Session expired or not logged in (got HTML, not trace XML).")
        return body
