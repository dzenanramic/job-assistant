"""A job ad from its address (MOB-003): the SSRF defences, extraction, the route.

No network: names resolve from a table and the sockets are fakes that hand back
canned HTTP replies.
"""

import io
import json
import logging
import socket
import threading
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from job_assistant.api.v1.job_url import get_job_url_service
from job_assistant.clients import page_fetcher
from job_assistant.clients.page_fetcher import UrlError, fetch_page
from job_assistant.logs import JsonFormatter
from job_assistant.main import create_app
from job_assistant.services import url_job
from job_assistant.services.job_page import extract_job
from job_assistant.services.url_job import JobUrlService, PageCache

URL = "/api/v1/analyze-url"
PUBLIC = "93.184.215.14"
AD = (
    "We are looking for a backend developer who has worked with Python and FastAPI "
    "in production. You will design APIs, review code and keep the service running. "
    "PostgreSQL is required, Kubernetes is a plus. We offer remote work and a team "
    "that writes tests."
)


def reply(body="", status=200, content_type="text/html; charset=utf-8", **headers):
    body = body.encode() if isinstance(body, str) else body
    lines = [f"HTTP/1.1 {status} X"]
    if content_type:
        lines.append(f"Content-Type: {content_type}")
    lines += [f"{name.replace('_', '-')}: {value}" for name, value in headers.items()]
    return "\r\n".join([*lines, "", ""]).encode() + body


def redirect(location, status=302):
    return reply(status=status, Location=location)


NO_ROBOTS = reply(status=404)


class FakeSocket:
    def __init__(self, net, address, port):
        self.net, self.address, self.port = net, address, port
        self.sent = b""

    def sendall(self, data):
        self.sent += bytes(data)

    def makefile(self, *args, **kwargs):
        head = self.sent.decode()
        path = head.split()[1]
        host = head.split("Host: ")[1].split("\r\n")[0]
        self.net.requests.append((host, path, self.address, self.port))
        self.net.heads.append(head)
        default = NO_ROBOTS if path == "/robots.txt" else reply(status=500)
        return io.BytesIO(self.net.pages.get(host + path, default))

    def dup(self):
        return self

    def shutdown(self, how):
        pass

    def close(self):
        pass


class Net:
    def __init__(self):
        self.names = {"jobs.test": [PUBLIC]}
        self.pages = {}
        self.lookups, self.requests, self.heads, self.server_names = [], [], [], []

    def getaddrinfo(self, host, port, *args, **kwargs):
        self.lookups.append(host)
        addresses = self.names.get(host)
        if addresses is None:
            # IP literals resolve to themselves, as the real function does
            try:
                socket.inet_pton(socket.AF_INET6 if ":" in host else 2, host)
            except OSError:
                raise socket.gaierror("unknown") from None
            addresses = [host]
        return [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", (a, port)) for a in addresses
        ]

    def open_socket(self, address, port, timeout):
        return FakeSocket(self, address, port)

    def wrap_socket(self, sock, server_hostname):
        self.server_names.append(server_hostname)
        return sock


@pytest.fixture
def net(monkeypatch):
    net = Net()
    monkeypatch.setattr(socket, "getaddrinfo", net.getaddrinfo)
    monkeypatch.setattr(page_fetcher, "_open_socket", net.open_socket)
    monkeypatch.setattr(page_fetcher, "_tls_context", lambda: net)
    return net


def refused(url, code="URL_NOT_ALLOWED"):
    with pytest.raises(UrlError) as caught:
        fetch_page(url)
    assert caught.value.code == code, caught.value.message
    return caught.value


# --- what is refused before anything is sent ---


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/",
        "http://127.8.9.1/",
        "http://10.0.0.5/",
        "http://172.16.0.1/",
        "http://172.31.255.255/",
        "http://192.168.1.1/",
        "http://169.254.169.254/latest/meta-data/",
        "http://100.100.100.200/",
        "http://168.63.129.16/",
        "http://0.0.0.0/",
        "http://224.0.0.1/",
        "http://255.255.255.255/",
        "http://[::1]/",
        "http://[::]/",
        "http://[fc00::1]/",
        "http://[fd00:ec2::254]/",
        "http://[fe80::1]/",
        "http://[::ffff:127.0.0.1]/",
        "http://[::ffff:169.254.169.254]/",
        "http://[64:ff9b::a9fe:a9fe]/",
        "http://[2002:7f00:1::]/",
        "http://[2001:0:4136:e378::1]/",
    ],
)
def test_private_and_reserved_addresses_are_refused(net, url):
    refused(url)

    assert not net.requests


@pytest.mark.parametrize(
    "addresses",
    [["127.0.0.1"], [PUBLIC, "10.0.0.1"], ["::1"], ["169.254.169.254"], []],
)
def test_every_address_of_a_name_must_be_public(net, addresses):
    net.names["sneaky.test"] = addresses

    refused("https://sneaky.test/ad")
    assert not net.requests


@pytest.mark.parametrize(
    "url",
    [
        "file:///etc/passwd",
        "ftp://jobs.test/ad",
        "gopher://jobs.test/_x",
        "jobs.test/ad",
        "http://",
        "https://user:secret@jobs.test/ad",
        "https://jobs.test@127.0.0.1/",
        "https://jobs.test:8443/ad",
        "https://jobs.test:99999/ad",
        "http://jobs.test:6379/",
        "https://jobs.test\\@127.0.0.1/",
        "https://jobs.test/a b",
        "https://jobs.test/a\r\nHost: evil",
        "http://[fe80::1%25eth0]/",
        "https://unknown.test/ad",
    ],
)
def test_other_addresses_are_refused(net, url):
    refused(url)

    assert not net.requests


# --- pinning and redirects ---


def test_the_socket_goes_to_the_checked_address_and_tls_checks_the_name(net):
    net.pages["jobs.test/ad?id=1"] = reply("<p>hi</p>")

    page = fetch_page("https://jobs.test/ad?id=1")

    assert page.html == "<p>hi</p>"
    assert net.requests == [
        ("jobs.test", "/robots.txt", PUBLIC, 443),
        ("jobs.test", "/ad?id=1", PUBLIC, 443),
    ]
    assert net.server_names == ["jobs.test", "jobs.test"]
    head = net.heads[-1]
    assert f"User-Agent: {page_fetcher.PRODUCT}/" in head
    assert "Mozilla" not in head and "Cookie" not in head


def test_a_name_that_changes_its_address_is_not_followed_there(net, monkeypatch):
    """DNS rebinding: whatever a later lookup says was checked on its own."""
    answers = iter([[PUBLIC], ["127.0.0.1"]])

    def rebinding(host, port, *args, **kwargs):
        return [(socket.AF_INET, 1, 6, "", (a, port)) for a in next(answers)]

    monkeypatch.setattr(socket, "getaddrinfo", rebinding)
    refused("http://jobs.test/ad")

    assert [r[2] for r in net.requests] == [PUBLIC]


def test_the_socket_takes_a_number_and_looks_nothing_up(monkeypatch):
    sock = Mock()
    monkeypatch.setattr(socket, "socket", Mock(return_value=sock))

    assert page_fetcher._open_socket(PUBLIC, 443, 5) is sock
    sock.connect.assert_called_once_with((PUBLIC, 443))
    sock.connect.side_effect = OSError("refused")
    with pytest.raises(OSError):
        page_fetcher._open_socket("2606:4700::1", 443, 5)
    sock.close.assert_called_once()


@pytest.mark.parametrize(
    "location",
    [
        "http://169.254.169.254/latest/meta-data/",
        "https://127.0.0.1/admin",
        "https://[::1]/",
        "https://internal.test/",
        "file:///etc/passwd",
        "https://jobs.test:9200/",
    ],
)
def test_a_redirect_to_a_private_address_is_refused(net, location):
    net.names["internal.test"] = ["10.1.2.3"]
    net.pages["jobs.test/ad"] = redirect(location)

    refused("https://jobs.test/ad")
    assert {r[2] for r in net.requests} == {PUBLIC}


def test_a_redirect_of_robots_txt_is_checked_too(net):
    net.pages["jobs.test/robots.txt"] = redirect("http://169.254.169.254/")

    refused("http://jobs.test/ad")
    assert [r[1] for r in net.requests] == ["/robots.txt"]


def test_https_is_not_downgraded(net):
    net.pages["jobs.test/ad"] = redirect("http://jobs.test/ad")

    refused("https://jobs.test/ad")


def test_a_public_redirect_is_followed_and_reported(net):
    net.pages["jobs.test/old"] = redirect("/new", 301)
    net.pages["jobs.test/new"] = reply("moved")

    assert fetch_page("https://jobs.test/old").url == "https://jobs.test/new"


def test_redirects_are_limited(net):
    net.pages["jobs.test/loop"] = redirect("/loop")

    refused("https://jobs.test/loop", "URL_FETCH_FAILED")
    hops = [r for r in net.requests if r[1] == "/loop"]
    assert len(hops) == page_fetcher.MAX_REDIRECTS + 1


# --- limits and content ---


@pytest.mark.parametrize(
    "response, code",
    [
        (reply("{}", content_type="application/json"), "URL_UNSUPPORTED_CONTENT"),
        (reply("%PDF", content_type="application/pdf"), "URL_UNSUPPORTED_CONTENT"),
        (reply("text", content_type=None), "URL_UNSUPPORTED_CONTENT"),
        (reply(b"\x1f\x8b", Content_Encoding="gzip"), "URL_UNSUPPORTED_CONTENT"),
        (reply("x" * (page_fetcher.MAX_PAGE_BYTES + 1)), "URL_TOO_LARGE"),
        (reply(status=404), "URL_FETCH_FAILED"),
        (reply(status=500), "URL_FETCH_FAILED"),
        (b"not http", "URL_FETCH_FAILED"),
        (reply(status=401), "URL_SITE_REFUSED"),
        (reply(status=403), "URL_SITE_REFUSED"),
        (reply(status=429), "URL_SITE_REFUSED"),
        (reply(status=999), "URL_SITE_REFUSED"),
        (redirect("/login?next=ad"), "URL_SITE_REFUSED"),
    ],
)
def test_replies_that_are_not_used(net, response, code):
    net.pages["jobs.test/ad"] = response
    net.pages["jobs.test/login?next=ad"] = reply("Sign in")

    refused("https://jobs.test/ad", code)


def test_the_charset_of_the_page_is_used(net):
    text = "Tražimo programera. Uslovi: čćžšđ."
    body = f'<meta charset="windows-1250"><p>{text}</p>'.encode("cp1250")
    net.pages["jobs.test/ad"] = reply(body, content_type="text/html")

    assert text in fetch_page("https://jobs.test/ad").html


def test_the_time_for_everything_is_limited(net, monkeypatch):
    now = [0.0]
    monkeypatch.setattr(page_fetcher.time, "monotonic", lambda: now[0])

    def slow(address, port, timeout):
        assert timeout <= page_fetcher.TOTAL_SECONDS
        now[0] += page_fetcher.TOTAL_SECONDS
        return net.open_socket(address, port, timeout)

    monkeypatch.setattr(page_fetcher, "_open_socket", slow)

    refused("https://jobs.test/ad", "URL_FETCH_FAILED")


def test_a_slow_name_lookup_is_given_up(monkeypatch):
    release = threading.Event()
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **kw: release.wait())

    try:
        with pytest.raises(UrlError) as caught:
            page_fetcher.resolve("slow.test", 443, 0.01)
        assert caught.value.code == "URL_FETCH_FAILED"
    finally:
        release.set()


def test_the_deadline_shuts_the_socket_down():
    connection = page_fetcher._PinnedConnection(
        page_fetcher.parse_target("http://jobs.test/"), PUBLIC, 1
    )
    connection.abort()  # not connected: nothing to do
    connection.handle = Mock()
    connection.abort()

    connection.handle.shutdown.assert_called_once_with(socket.SHUT_RDWR)


def test_only_a_few_pages_are_fetched_at_once(net, monkeypatch):
    monkeypatch.setattr(page_fetcher, "_slots", threading.BoundedSemaphore(1))
    page_fetcher._slots.acquire()

    refused("https://jobs.test/ad", "URL_FETCH_BUSY")


# --- sites that refuse ---


@pytest.mark.parametrize(
    "url",
    [
        "https://www.linkedin.com/jobs/view/123/",
        "https://ba.linkedin.com./jobs/view/123/",
        "https://lnkd.in/abc",
        "https://www.indeed.co.uk/viewjob?jk=1",
        "https://www.glassdoor.com/job-listing/x",
    ],
)
def test_sites_that_forbid_automated_access_are_never_asked(net, url):
    error = refused(url, "URL_SITE_REFUSED")

    assert "paste" in error.message
    assert not net.lookups and not net.requests


def test_a_redirect_to_such_a_site_stops(net):
    net.pages["jobs.test/ad"] = redirect("https://www.linkedin.com/jobs/view/1/")

    refused("https://jobs.test/ad", "URL_SITE_REFUSED")
    assert "www.linkedin.com" not in net.lookups


@pytest.mark.parametrize(
    "response",
    [
        reply("User-agent: *\nDisallow: /", content_type="text/plain"),
        reply(status=403),
        reply(status=500),
    ],
)
def test_robots_txt_is_respected(net, response):
    net.pages["jobs.test/robots.txt"] = response

    refused("https://jobs.test/ad", "URL_SITE_REFUSED")
    assert [r[1] for r in net.requests] == ["/robots.txt"]


@pytest.mark.parametrize(
    "robots, path, allowed",
    [
        ("", "/ad", True),
        ("User-agent: *\nDisallow:", "/ad", True),
        ("User-agent: *\nDisallow: /private/ # c", "/private/1", False),
        ("User-agent: *\nDisallow: /private/", "/ad", True),
        ("User-agent: *\nDisallow: /\nAllow: /posao/", "/posao/1", True),
        ("User-agent: *\nDisallow: /*?ref=", "/ad?ref=x", False),
        ("User-agent: *\nDisallow: /*.php$", "/a.php", False),
        ("User-agent: *\nDisallow: /*.php$", "/a.php5", True),
        ("User-agent: *\nDisallow: /a$", "/a", False),
        ("User-agent: *\nDisallow: /a*b*c", "/a-b-c", False),
        ("User-agent: *\nDisallow: /a*b*c", "/a-c", True),
        (
            "User-agent: JobAssistant\nDisallow: /\n\nUser-agent: *\nDisallow:",
            "/",
            False,
        ),
        ("User-agent: other\nUser-agent: *\nDisallow: /", "/ad", False),
        ("User-agent: other\nDisallow: /", "/ad", True),
    ],
)
def test_robots_rules(robots, path, allowed):
    assert page_fetcher.robots_allows(robots, path) is allowed


# --- extraction ---

CHROME = (
    "<nav><a href='/'>Home</a> NAVIGATION</nav><header>SITE HEADER</header>"
    "<div id='cookie-banner'>We use COOKIES <button>Accept</button></div>"
    "<div class='related-jobs'>RELATED</div><footer>FOOTER</footer>"
    "<script>var SCRIPT = 1</script><div style='display: none'>HIDDEN</div>"
)
NOISE = ("NAVIGATION", "HEADER", "COOKIES", "RELATED", "FOOTER", "SCRIPT", "HIDDEN")


def page(body, head=""):
    return f"<html><head>{head}</head><body class='has-sidebar'>{body}</body></html>"


def json_ld(data):
    return f'<script type="application/ld+json">{json.dumps(data)}</script>'


POSTING = {
    "@type": "JobPosting",
    "title": "Backend &amp; API developer",
    "description": f"&lt;p&gt;{AD}&lt;/p&gt;&lt;ul&gt;&lt;li&gt;SQL&lt;/li&gt;&lt;/ul&gt;",
    "hiringOrganization": {"@type": "Organization", "name": "Acme"},
    "jobLocation": [{"address": {"addressLocality": "Sarajevo"}}],
    "skills": ["Docker", "Linux"],
}


def test_job_data_in_json_ld_comes_first():
    data = {"@graph": [{"@type": "WebSite"}, POSTING]}

    job = extract_job(page(f"{CHROME}<main>other</main>", json_ld(data)), 200)

    assert job.structured
    assert job.title == "Backend & API developer"
    assert (job.company, job.location) == ("Acme", "Sarajevo")
    assert job.description == f"{AD}\nSQL\n\nSkills:\nDocker\nLinux"


@pytest.mark.parametrize(
    "head",
    [
        "<script type='application/ld+json'>{broken</script>",
        json_ld([POSTING, {**POSTING, "description": AD * 2}]),  # a list of jobs
        json_ld({"@type": "JobPosting", "description": "Short."}),
    ],
)
def test_unusable_job_data_falls_back_to_the_page(head):
    job = extract_job(page(f"<main><h1>Developer</h1><p>{AD}</p></main>", head), 200)

    assert not job.structured
    assert job.title == "Developer"
    assert job.description == f"Developer\n{AD}"


def test_microdata():
    body = (
        f"{CHROME}<div itemscope itemtype='https://schema.org/JobPosting'>"
        "<h2 itemprop='title'>Developer</h2>"
        "<div itemprop='hiringOrganization'><span itemprop='name'>Acme</span></div>"
        f"<div itemprop='description'><p>{AD}</p></div></div>"
    )

    job = extract_job(page(body), 200)

    assert (job.title, job.company, job.description) == ("Developer", "Acme", AD)
    assert job.structured


@pytest.mark.parametrize(
    "body",
    [
        f"<main>{CHROME}<p>{AD}</p></main>",
        f"{CHROME}<article><p>{AD}</p></article>",
        # no landmark at all
        f"{CHROME}<div><div><a href='/x'>{'Other jobs ' * 9}</a></div>"
        f"<div><p>{AD[:120]}</p><p>{AD[120:]}</p></div></div>",
    ],
)
def test_navigation_footers_and_cookie_banners_are_stripped(body):
    text = extract_job(page(body), 200).description

    assert "Python and FastAPI" in text and "writes tests" in text
    for word in (*NOISE, "Other jobs"):
        assert word not in text


def test_broken_and_deeply_nested_html_is_read():
    markup = "<div>" * 5000 + f"<p>{AD}" + "</span></div><br/><img src=x><!-- "

    assert AD in extract_job(markup, 200).description


def test_dzobs_sections_are_read_from_the_streamed_hidden_element():
    sections = "".join(
        f"<div><h2>{title}</h2><div class='rich-content'><p>{text}</p></div></div>"
        for title, text in (("O kompaniji", AD[:120]), ("Opis posla", AD[120:]))
    )
    body = f"<main><h1>Developer</h1></main><div hidden id='S:2'>{sections}</div>"

    job = extract_job(page(f"{CHROME}{body}"), 200, "dzobs.com")

    assert job.title == "Developer"
    assert job.description.startswith(f"O kompaniji\n{AD[:120].strip()}")
    assert "Opis posla" in job.description and "writes tests" in job.description


def test_helloworld_reviews_are_left_out():
    body = (
        f"<main><div class='__job-content'><p>{AD}</p></div>"
        "<div>REVIEWS of the company</div></main>"
    )

    assert extract_job(page(body), 200, "www.helloworld.rs").description == AD
    # another site's page with the same class is read by the general rules
    assert "REVIEWS" in extract_job(page(body), 200, "jobs.test").description


# --- the service and the route ---

GOOD = reply(page(f"{CHROME}<main><h1>Developer</h1><p>{AD}</p></main>"))


@pytest.fixture
def guard():
    return Mock(return_value=False)


@pytest.fixture
def client(net, guard):
    app = create_app()
    service = JobUrlService(guard, fetch_page, PageCache())
    app.dependency_overrides[get_job_url_service] = lambda: service
    net.pages["jobs.test/ad"] = GOOD
    return TestClient(app)


def post(client, url="https://jobs.test/ad"):
    return client.post(URL, json={"url": url})


def assert_error(response, status, code):
    assert response.status_code == status, response.text
    assert response.json()["error"]["code"] == code


def test_the_ad_is_returned_and_has_passed_the_guard(client, guard):
    response = post(client)

    assert response.status_code == 200, response.text
    assert response.json() == {
        "url": "https://jobs.test/ad",
        "title": "Developer",
        "company": None,
        "location": None,
        "text": f"Developer\n{AD}",
        "source": "page_content",
    }
    guard.assert_called_once_with(f"Developer\nDeveloper\n{AD}")


def test_a_second_request_is_served_from_memory(client, net, guard, monkeypatch):
    now = [0.0]
    monkeypatch.setattr(url_job, "clock", lambda: now[0])
    post(client)
    asked = len(net.requests)

    assert post(client, "https://jobs.test/ad#top").status_code == 200
    assert len(net.requests) == asked and guard.call_count == 1

    now[0] = url_job.CACHE_SECONDS
    post(client)
    assert len(net.requests) == 2 * asked and guard.call_count == 2


def test_the_cache_is_bounded(monkeypatch):
    monkeypatch.setattr(url_job, "CACHE_ENTRIES", 2)
    cache = PageCache()
    for key in "abc":
        cache.put(key, key)

    assert cache.get("a") is None and cache.get("c") == "c"
    cache.clear()
    assert cache.get("c") is None


def test_an_injection_is_rejected_and_not_cached(client, guard):
    guard.return_value = True

    for _ in range(2):
        assert_error(post(client), 400, "PROMPT_INJECTION")
    assert guard.call_count == 2


def test_a_guard_failure_returns_no_text(client, guard):
    guard.side_effect = RuntimeError("down")

    response = post(client)

    assert_error(response, 500, "INTERNAL_ERROR")
    assert "Python" not in response.text


@pytest.mark.parametrize(
    "body, code",
    [
        ("<div id=root></div><script>app()</script>", "URL_NO_JOB_TEXT"),
        (f"<main>{'word ' * 13000}</main>", "URL_TOO_LARGE"),
    ],
)
def test_a_page_without_a_usable_ad(client, net, guard, body, code):
    net.pages["jobs.test/ad"] = reply(page(body))

    assert_error(post(client), 422, code)
    guard.assert_not_called()


@pytest.mark.parametrize(
    "url", ["http://localhost/", "http://169.254.169.254/latest/meta-data/"]
)
def test_ssrf_through_the_api(client, net, guard, url):
    net.names["localhost"] = ["127.0.0.1"]

    assert_error(post(client, url), 422, "URL_NOT_ALLOWED")
    assert not net.requests
    guard.assert_not_called()


def test_spent_budget_fetches_nothing(client, net, monkeypatch):
    monkeypatch.setenv("DAILY_TOKEN_BUDGET", "0")

    assert_error(post(client), 503, "DAILY_BUDGET_REACHED")
    assert not net.lookups


@pytest.mark.parametrize(
    "kwargs",
    [
        {"json": {}},
        {"json": {"url": "https://jobs.test/" + "a" * 2000}},
        {"json": {"url": "https://jobs.test/ad", "headers": {}}},
        # what another web page could send without a preflight
        {"content": '{"url": "https://jobs.test/ad"}'},
        {
            "content": '{"url": "https://jobs.test/ad"}',
            "headers": {"Content-Type": "text/plain"},
        },
    ],
)
def test_invalid_requests(client, net, kwargs):
    assert_error(client.post(URL, **kwargs), 422, "INVALID_REQUEST")
    assert not net.requests


def test_the_route_is_rate_limited(net, monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "1")
    app = create_app()
    app.dependency_overrides[get_job_url_service] = lambda: JobUrlService(
        Mock(return_value=False), fetch_page, PageCache()
    )
    net.pages["jobs.test/ad"] = GOOD
    client = TestClient(app)

    assert post(client).status_code == 200
    assert_error(post(client), 429, "RATE_LIMITED")


def test_neither_the_address_nor_the_text_is_logged(client, net, caplog):
    net.pages["jobs.test/ad?token=SECRET"] = GOOD
    formatter = JsonFormatter()

    with caplog.at_level(logging.DEBUG, logger="job_assistant"):
        post(client, "https://jobs.test/ad?token=SECRET")
        post(client, "http://127.0.0.1/SECRET")

    lines = "\n".join(formatter.format(record) for record in caplog.records)
    assert "job page read" in lines
    for secret in ("SECRET", "jobs.test", "FastAPI"):
        assert secret not in "\n".join(
            line for line in lines.splitlines() if '"job_assistant' in line
        )
