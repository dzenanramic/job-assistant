"""Fetches one web page from an address a user typed (MOB-003).

That is server-side request forgery by design, so this module is the defence:

- http and https on their default ports only, without credentials in the address;
- the name is resolved here, every address it has must be public, and the socket
  is connected to one of those addresses. Nothing resolves the name a second time,
  so changing DNS in between (rebinding) gains nothing;
- redirects are followed by hand and each hop is checked the same way;
- one deadline for everything, a size cap, HTML only, no compression.

It does not pretend to be a browser and sends no cookies. Sites that refuse
automated access, by their terms, robots.txt or their answer, are left alone.

The address is never logged: it can carry tokens.
"""

import http.client
import ipaddress
import re
import socket
import ssl
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as LookupTimeout
from dataclasses import dataclass
from urllib.parse import quote, urljoin, urlsplit

from .. import __version__
from ..errors import AppError

TOTAL_SECONDS = 10
MAX_PAGE_BYTES = 2 * 1024 * 1024
MAX_ROBOTS_BYTES = 512 * 1024
MAX_REDIRECTS = 3
MAX_CONCURRENT = 4

PRODUCT = "JobAssistant"
USER_AGENT = f"{PRODUCT}/{__version__} (fetches one job ad at a user's request)"

# Their terms forbid automated access. Matched against any label of the host name,
# which also covers country domains.
_REFUSING_SITES = {"linkedin", "indeed", "glassdoor"}
_REFUSING_HOSTS = {"lnkd.in"}
# the answers of a site that does not want this request
_REFUSAL_STATUSES = {401, 403, 407, 429, 451, 999}
_REDIRECT_STATUSES = {301, 302, 303, 307, 308}

# Listed here as well as relying on `is_global`, whose ranges differ between
# Python patch releases.
_BLOCKED_V4 = tuple(
    ipaddress.ip_network(network)
    for network in (
        "0.0.0.0/8",
        "10.0.0.0/8",
        "100.64.0.0/10",
        "127.0.0.0/8",
        "169.254.0.0/16",
        "172.16.0.0/12",
        "192.0.0.0/24",
        "192.0.2.0/24",
        "192.88.99.0/24",
        "192.168.0.0/16",
        "198.18.0.0/15",
        "198.51.100.0/24",
        "203.0.113.0/24",
        "224.0.0.0/4",
        "240.0.0.0/4",
        # Azure's platform address: public by its number, internal by its use
        "168.63.129.16/32",
    )
)
# IPv6 is the other way round: only global unicast, less the parts of it that are
# special or carry an IPv4 address inside (Teredo, 6to4).
_GLOBAL_V6 = ipaddress.ip_network("2000::/3")
_BLOCKED_V6 = tuple(
    ipaddress.ip_network(network)
    for network in ("2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20")
)


class UrlError(AppError):
    """A page that was not fetched or not used. The messages are fixed text."""

    def __init__(self, status_code, code, message):
        super().__init__(message)
        self.status_code, self.code, self.message = status_code, code, message


def not_allowed() -> UrlError:
    # one message for every reason, so that it tells nothing about internal names
    return UrlError(
        422,
        "URL_NOT_ALLOWED",
        "This address cannot be fetched. Use the http or https address of a public "
        "job ad, or paste the ad's text.",
    )


def site_refuses() -> UrlError:
    return UrlError(
        422,
        "URL_SITE_REFUSED",
        "This site does not allow automated access. Copy the job ad's text and "
        "paste it instead.",
    )


def fetch_failed() -> UrlError:
    return UrlError(
        502,
        "URL_FETCH_FAILED",
        "The page could not be fetched. Check the address, or paste the ad's text.",
    )


@dataclass(frozen=True)
class Page:
    url: str  # after redirects
    html: str


@dataclass(frozen=True)
class _Target:
    scheme: str
    host: str
    port: int
    path: str  # with the query

    @property
    def url(self) -> str:
        host = f"[{self.host}]" if ":" in self.host else self.host
        return f"{self.scheme}://{host}{self.path}"


@dataclass(frozen=True)
class _Reply:
    status: int
    headers: http.client.HTTPMessage
    body: bytes


def parse_target(url: str) -> _Target:
    # backslashes and control characters are read differently by different parsers
    if any(char <= " " or char in "\\\x7f" for char in url):
        raise not_allowed()
    try:
        parts = urlsplit(url)
        port = parts.port
        host = (parts.hostname or "").rstrip(".")
        if ":" not in host:
            host = host.encode("idna").decode("ascii").lower()
    except ValueError:  # includes UnicodeError
        raise not_allowed() from None
    default = {"http": 80, "https": 443}.get(parts.scheme)
    if default is None or not host or "%" in host or "@" in parts.netloc:
        raise not_allowed()
    if port not in (None, default):
        raise not_allowed()
    path = quote(parts.path or "/", safe="/%:@!$&'()*+,;=-._~")
    if parts.query:
        path += "?" + quote(parts.query, safe="/%:@!$&'()*+,;=-._~?[]")
    return _Target(parts.scheme, host, default, path)


def refuses_automation(host: str) -> bool:
    return host in _REFUSING_HOSTS or not _REFUSING_SITES.isdisjoint(host.split("."))


def is_public_address(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if ip.version == 4:
        return ip.is_global and not any(ip in network for network in _BLOCKED_V4)
    return ip in _GLOBAL_V6 and not any(ip in network for network in _BLOCKED_V6)


# a separate pool because getaddrinfo takes no timeout
_resolver = ThreadPoolExecutor(max_workers=MAX_CONCURRENT, thread_name_prefix="dns")


def resolve(host: str, port: int, seconds: float) -> list[str]:
    """The addresses of `host`. Refused if any one of them is not public."""
    lookup = _resolver.submit(socket.getaddrinfo, host, port, type=socket.SOCK_STREAM)
    try:
        found = lookup.result(timeout=seconds)
    except LookupTimeout:
        raise fetch_failed() from None
    except (OSError, UnicodeError):
        raise not_allowed() from None
    addresses = list(dict.fromkeys(entry[4][0] for entry in found))
    if not addresses or not all(is_public_address(address) for address in addresses):
        raise not_allowed()
    return addresses


def _open_socket(address: str, port: int, timeout: float) -> socket.socket:
    """Connect to a numeric address; no name is looked up here."""
    family = socket.AF_INET6 if ":" in address else socket.AF_INET
    sock = socket.socket(family, socket.SOCK_STREAM)
    try:
        sock.settimeout(timeout)
        sock.connect((address, port))
    except BaseException:
        sock.close()
        raise
    return sock


def _tls_context() -> ssl.SSLContext:
    return ssl.create_default_context()


class _PinnedConnection(http.client.HTTPConnection):
    """Connects to the checked address, while Host and TLS still use the name."""

    def __init__(self, target: _Target, address: str, timeout: float):
        if target.scheme == "https":
            self.default_port = 443  # so that Host carries no port
        super().__init__(target.host, target.port, timeout=timeout)
        self._address = address
        self._tls = target.scheme == "https"
        self.handle = None  # a second handle on the socket, for the deadline

    def connect(self):
        self.sock = _open_socket(self._address, self.port, self.timeout)
        self.handle = self.sock.dup()
        if self._tls:
            self.sock = _tls_context().wrap_socket(self.sock, server_hostname=self.host)

    def abort(self):
        if self.handle is not None:
            try:
                self.handle.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass  # already closed

    def close(self):
        super().close()
        if self.handle is not None:
            self.handle.close()


def _seconds_left(deadline: float) -> float:
    left = deadline - time.monotonic()
    if left <= 0:
        raise fetch_failed()
    return left


def _exchange(target, address, deadline, max_bytes) -> _Reply:
    """One request and its reply, reading at most max_bytes + 1 of the body."""
    connection = _PinnedConnection(target, address, _seconds_left(deadline))
    # a socket timeout restarts with every byte, so a slow reply is cut off too
    timer = threading.Timer(_seconds_left(deadline), connection.abort)
    timer.daemon = True
    timer.start()
    try:
        connection.request(
            "GET",
            target.path,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "text/html, application/xhtml+xml, text/plain;q=0.5",
                "Accept-Encoding": "identity",
                "Connection": "close",
            },
        )
        response = connection.getresponse()
        body = bytearray()
        while response.status == 200 and len(body) <= max_bytes:
            chunk = response.read1(64 * 1024)
            if not chunk:
                break
            body += chunk
        _seconds_left(deadline)  # an aborted read looks like the end of the body
        return _Reply(response.status, response.headers, bytes(body))
    finally:
        timer.cancel()
        connection.close()


def _request(target, deadline, max_bytes) -> _Reply:
    addresses = resolve(target.host, target.port, _seconds_left(deadline))
    for address in addresses:
        try:
            return _exchange(target, address, deadline, max_bytes)
        except (OSError, http.client.HTTPException, ValueError):
            continue  # the next address, all of which passed the check
    raise fetch_failed()


def _follow(url, deadline, max_bytes, check_hop) -> tuple[_Target, _Reply]:
    target = parse_target(url)
    for _ in range(MAX_REDIRECTS + 1):
        check_hop(target)
        reply = _request(target, deadline, max_bytes)
        if reply.status not in _REDIRECT_STATUSES:
            return target, reply
        location = reply.headers.get("Location")
        if not location:
            break
        try:
            following = parse_target(urljoin(target.url, location))
        except ValueError:
            raise not_allowed() from None
        if target.scheme == "https" and following.scheme != "https":
            raise not_allowed()
        target = following
    raise fetch_failed()


def _rule_matches(pattern: str, path: str) -> bool:
    """robots.txt patterns: `*` is any text, a final `$` anchors the end.

    Matched piece by piece, not with a regex, which a hostile file could make slow.
    """
    anchored = pattern.endswith("$")
    pieces = pattern.removesuffix("$").split("*")
    if not path.startswith(pieces[0]):
        return False
    position = len(pieces[0])
    if len(pieces) == 1:
        return not anchored or position == len(path)
    for piece in pieces[1:-1]:
        found = path.find(piece, position)
        if found < 0:
            return False
        position = found + len(piece)
    if anchored:
        return path.endswith(pieces[-1]) and len(path) - len(pieces[-1]) >= position
    return path.find(pieces[-1], position) >= 0


def robots_allows(robots: str, path: str) -> bool:
    """RFC 9309: our own group, else `*`; the longest rule wins, Allow on a tie."""
    groups: dict[str, list[tuple[str, bool]]] = {}
    agents, in_rules = [], False
    for line in robots.splitlines():
        key, colon, value = line.partition("#")[0].partition(":")
        key, value = key.strip().lower(), value.strip()
        if not colon:
            continue
        if key == "user-agent":
            if in_rules:
                agents, in_rules = [], False
            agents.append(value.lower())
            groups.setdefault(value.lower(), [])
        elif key in ("allow", "disallow"):
            in_rules = True
            if value:
                for agent in agents:
                    groups[agent].append((value, key == "allow"))
    rules = groups.get(PRODUCT.lower(), groups.get("*", []))
    matching = [(len(p), allow) for p, allow in rules if _rule_matches(p, path)]
    return max(matching, default=(0, True))[1]


def _refuse_site(target: _Target) -> None:
    if refuses_automation(target.host):
        raise site_refuses()


def _check_robots(target: _Target, deadline: float) -> None:
    address = _Target(target.scheme, target.host, target.port, "/robots.txt")
    _, reply = _follow(address.url, deadline, MAX_ROBOTS_BYTES, _refuse_site)
    if reply.status == 200:
        text = reply.body[:MAX_ROBOTS_BYTES].decode("utf-8", errors="replace")
        if not robots_allows(text, target.path):
            raise site_refuses()
    # without a readable robots.txt: a missing file allows, anything else does not
    elif reply.status in _REFUSAL_STATUSES or not 400 <= reply.status < 500:
        raise site_refuses()


def _decode(body: bytes, headers: http.client.HTTPMessage) -> str:
    charset = headers.get_content_charset()
    if not charset:
        declared = re.search(rb"<meta[^>]{0,200}charset=[\"']?([\w-]+)", body[:4096])
        charset = declared[1].decode("ascii") if declared else "utf-8"
    try:
        return body.decode(charset, errors="replace")
    except (LookupError, ValueError):
        return body.decode("utf-8", errors="replace")


_slots = threading.BoundedSemaphore(MAX_CONCURRENT)


def fetch_page(url: str) -> Page:
    """The HTML at `url`, or a UrlError."""
    if not _slots.acquire(blocking=False):
        raise UrlError(
            503, "URL_FETCH_BUSY", "Too many pages are being fetched. Please try again."
        )
    try:
        deadline = time.monotonic() + TOTAL_SECONDS

        def check_hop(target):
            _refuse_site(target)
            _check_robots(target, deadline)

        target, reply = _follow(url, deadline, MAX_PAGE_BYTES, check_hop)
    finally:
        _slots.release()

    if reply.status in _REFUSAL_STATUSES:
        raise site_refuses()
    # a redirect to a sign-in page means the ad is not public
    if re.search(r"/(log-?in|sign-?in|authwall|checkpoint)\b", target.path, re.I):
        raise site_refuses()
    if reply.status != 200:
        raise fetch_failed()
    media_type = reply.headers.get_content_type()
    encoding = reply.headers.get("Content-Encoding", "identity").strip().lower()
    if (
        "Content-Type" not in reply.headers
        or media_type not in ("text/html", "application/xhtml+xml")
        or encoding != "identity"
    ):
        raise UrlError(
            422,
            "URL_UNSUPPORTED_CONTENT",
            "The address does not lead to a web page that can be read. "
            "Paste the ad's text instead.",
        )
    if len(reply.body) > MAX_PAGE_BYTES:
        raise UrlError(
            422,
            "URL_TOO_LARGE",
            "The page is too large to read. Paste the ad's text instead.",
        )
    return Page(target.url, _decode(reply.body, reply.headers))
