import http.server as h

X = (b'<?xml version="1.0" ?><pagedata queueType="header"><TraceEventHeader keyname="Dx Rule">'
     b'<Sequence>7</Sequence><ThreadName>STANDARD</ThreadName><RequestorID>R1</RequestorID>'
     b'<EventType>Activity End</EventType><mStepStatus>FAIL</mStepStatus>'
     b'<mStepStatusInfo>boom</mStepStatusInfo><Elapsed>99</Elapsed></TraceEventHeader></pagedata>')


class H(h.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/xml")
        self.end_headers()
        self.wfile.write(X)

    def log_message(self, *a):
        pass


h.HTTPServer(("127.0.0.1", 8770), H).serve_forever()
