"""Local substitute for both Apps Script endpoints. Never forwards traffic."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import json
import sys

out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)

class Receiver(BaseHTTPRequestHandler):
    def reply(self, code=200):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"status":"ok","sessions":[]}')

    def do_GET(self):
        self.reply()

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == '/workouts':
            failure = (out / "outage").exists()
            with (out / "requests.jsonl").open("a") as f:
                print(json.dumps({"failed": failure, "payload": body}), file=f)
            self.reply(503 if failure else 200)
        elif self.path == '/logs':
            self.reply()
        else:
            self.reply(404)

HTTPServer(('127.0.0.1', 18512), Receiver).serve_forever()
