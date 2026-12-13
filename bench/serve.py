"""One server, many benchmark worlds. Each run gets its own fresh world at a random path.

  POST /__new?task=<id>     (this laptop only) create a world -> {"key": "w-ab12..."}
  GET  /<key>/__grade       (this laptop only) the benchmark's own grade
  ANY  /<key>/s/<site>/...  the fake websites; the only thing reachable through the public tunnel

Scenario files are used unmodified. Agents can never see the grade or reset a world.
"""
import json
import os
import re
import secrets
import sys
from pathlib import Path
from urllib.parse import parse_qs

BENCH = Path(os.environ.get("BENCH_DIR", "D:/Projects/Hackathons/bench"))
sys.path.insert(0, str(BENCH / "traceroot-harbor/examples/bayline-pay-rent"))
from hosted_world_proxy import HostedWorldProxy  # noqa: E402

KEY = re.compile(r"^/(w-[a-f0-9]{16})(/.*)?$")


class Worlds:
    def __init__(self):
        self.worlds = {}

    async def _send(self, send, status, payload):
        body = json.dumps(payload).encode()
        await send({"type": "http.response.start", "status": status, "headers": [(b"content-type", b"application/json")]})
        await send({"type": "http.response.body", "body": body})

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        public = b"cf-ray" in headers or b"cf-connecting-ip" in headers
        path = scope.get("path", "/")

        if path == "/__new" and scope["method"] == "POST" and not public:
            task = parse_qs(scope.get("query_string", b"").decode()).get("task", [""])[0]
            try:
                key = "w-" + secrets.token_hex(8)
                self.worlds[key] = HostedWorldProxy(BENCH / "personal-agent-bench", task)
            except SystemExit as e:
                return await self._send(send, 400, {"error": str(e)})
            return await self._send(send, 200, {"key": key, "task": task})
        if path == "/__health" and not public:
            return await self._send(send, 200, {"ok": True, "worlds": len(self.worlds)})

        m = KEY.match(path)
        world = self.worlds.get(m.group(1)) if m else None
        inner = (m.group(2) or "/") if m else "/"
        if world is None or (public and (not inner.startswith("/s/") or inner.startswith("/s/mcp"))):
            return await self._send(send, 404, {"error": "not found"})

        prefix = "/" + m.group(1)
        # Tell the benchmark's proxy its public address, so links between sites stay inside this world.
        proto = "https" if public else "http"
        world.fixed_public_base = f"{proto}://{headers.get(b'host', b'').decode()}{prefix}"
        raw = scope.get("raw_path") or path.encode()
        new_scope = {**scope, "path": inner, "raw_path": raw[len(prefix):] or b"/"}

        start = {}
        chunks = []

        async def capture(msg):
            if msg["type"] == "http.response.start":
                start.update(msg)
            else:
                chunks.append(msg.get("body", b""))

        await world(new_scope, receive, capture)
        body = b"".join(chunks)
        out = []
        html = False
        for k, v in start.get("headers", []):
            kl = k.lower()
            if kl == b"content-length":
                continue
            if kl == b"location" and v.startswith(b"/s/"):
                v = prefix.encode() + v
            if kl == b"content-type" and b"text/html" in v:
                html = True
            out.append((k, v))
        if html:
            body = re.sub(rb"""(\b(?:href|action|src)=["'])/s/""", rb"\1" + prefix.encode() + rb"/s/", body, flags=re.I)
        out.append((b"content-length", str(len(body)).encode()))
        await send({"type": "http.response.start", "status": start.get("status", 200), "headers": out})
        await send({"type": "http.response.body", "body": body})


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(Worlds(), host="127.0.0.1", port=int(sys.argv[1]) if len(sys.argv) > 1 else 8788, log_level="warning")
