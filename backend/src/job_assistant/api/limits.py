"""Rejects oversized request bodies before they are parsed."""

from .errors import error_response


class BodySizeLimitMiddleware:
    """Reads at most `max_bytes`, then hands the buffered body to the app.

    The bytes are counted as they arrive, because Content-Length can be absent
    (chunked requests).
    """

    def __init__(self, app, max_bytes: int, path_limits: dict | None = None):
        self.app = app
        self.max_bytes = max_bytes
        self.path_limits = path_limits or {}  # exact path -> its own limit

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        max_bytes = self.path_limits.get(scope["path"], self.max_bytes)
        length = dict(scope["headers"]).get(b"content-length", b"")
        if length.isdigit() and int(length) > max_bytes:
            return await self._reject(scope, receive, send, max_bytes)

        body = bytearray()
        more_body = True
        while more_body:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body += message.get("body", b"")
            if len(body) > max_bytes:
                return await self._reject(scope, receive, send, max_bytes)
            more_body = message.get("more_body", False)

        pending = [{"type": "http.request", "body": bytes(body), "more_body": False}]

        async def replay():
            return pending.pop() if pending else await receive()

        await self.app(scope, replay, send)

    async def _reject(self, scope, receive, send, max_bytes):
        response = error_response(
            413,
            "PAYLOAD_TOO_LARGE",
            f"The request body is too large: the limit is {max_bytes:,} bytes.",
        )
        await response(scope, receive, send)
