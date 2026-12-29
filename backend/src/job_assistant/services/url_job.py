"""A job ad from its address: fetch, extract, check with the injection guard."""

import logging
import threading
import time
from collections import OrderedDict
from urllib.parse import urldefrag, urlsplit

from ..budget import budget
from ..clients.page_fetcher import UrlError
from ..config import get_limit_settings
from ..errors import PromptInjectionError
from ..logs import elapsed_ms
from ..schemas.job_url import JobUrlResponse
from .job_page import extract_job

logger = logging.getLogger(__name__)

MIN_JOB_CHARS = 200  # as in the extension: less is not an ad
CACHE_SECONDS = 10 * 60
CACHE_ENTRIES = 100


def clock() -> float:
    return time.monotonic()


class PageCache:
    """Checked results by address, in memory and for a short time."""

    def __init__(self):
        self._entries = OrderedDict()
        self._lock = threading.Lock()

    def get(self, url: str) -> JobUrlResponse | None:
        with self._lock:
            entry = self._entries.get(url)
            if entry is None or clock() - entry[0] >= CACHE_SECONDS:
                return None
            return entry[1]

    def put(self, url: str, value: JobUrlResponse) -> None:
        with self._lock:
            self._entries.pop(url, None)
            self._entries[url] = (clock(), value)
            while len(self._entries) > CACHE_ENTRIES:
                self._entries.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


page_cache = PageCache()


class JobUrlService:
    def __init__(self, guard, fetcher, cache=page_cache):
        self._guard = guard
        self._fetcher = fetcher
        self._cache = cache

    def read(self, url: str) -> JobUrlResponse:
        start = time.perf_counter()
        url = urldefrag(url.strip()).url
        cached = self._cache.get(url)
        if cached is not None:
            return cached
        # before fetching: without budget the text could not be checked
        budget.check()
        page = self._fetcher(url)
        job = extract_job(page.html, MIN_JOB_CHARS, urlsplit(page.url).hostname or "")
        length = len(job.description)
        if length < MIN_JOB_CHARS:
            raise UrlError(
                422,
                "URL_NO_JOB_TEXT",
                "No job ad was found on this page. It may need JavaScript or a "
                "sign-in. Paste the ad's text instead.",
            )
        if length > get_limit_settings().max_field_chars:
            raise UrlError(
                422,
                "URL_TOO_LARGE",
                "The page has too much text for one job ad. Paste the ad's text "
                "instead.",
            )
        # everything that goes back to the client is the page author's text
        checked = [job.title, job.company, job.location, job.description]
        # True means an injection; a guard that raises ends the request here
        if self._guard("\n".join(filter(None, checked))):
            raise PromptInjectionError()
        response = JobUrlResponse(
            url=page.url,
            title=job.title,
            company=job.company,
            location=job.location,
            text=job.description,
            source="job_posting" if job.structured else "page_content",
        )
        self._cache.put(url, response)
        logger.info(
            "job page read",
            extra={
                "job_chars": length,
                "latency_ms": elapsed_ms(start),
                "outcome": response.source,
            },
        )
        return response
