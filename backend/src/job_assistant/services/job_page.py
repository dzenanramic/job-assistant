"""Finds the job ad in a page's HTML (MOB-003).

In order: schema.org JobPosting as JSON-LD, the same as microdata, then the main
content with navigation, footers and cookie banners removed. The HTML is only ever
read as data: nothing in it is run or fetched.
"""

import html
import json
import re
from dataclasses import dataclass
from html.parser import HTMLParser

MAX_META_CHARS = 500  # as JobMetadata
MAX_DEPTH = 200  # deeper elements are attached to the 200th

# Where the boards the extension supports put the ad, by host: the class of its
# element, and whether that element's section heading belongs to it. Read before
# the general rules, which on dzobs.com find only the title (the ad arrives in a
# hidden element that the page's script moves into place) and on helloworld.rs
# also take the company's reviews.
_SITE_CONTAINERS = {
    "dzobs.com": ("rich-content", True),
    "helloworld.rs": ("__job-content", False),
}

_VOID = frozenset(
    "area base br col embed hr img input link meta source track wbr".split()
)
_BLOCKS = frozenset(
    "address article blockquote br dd div dl dt h1 h2 h3 h4 h5 h6 hr li main ol p "
    "pre section table td th tr ul".split()
)
_NEVER_TEXT = frozenset(
    "script style noscript template svg iframe canvas select option button".split()
)
_CHROME = frozenset("nav header footer aside dialog menu".split())
_CHROME_ROLES = frozenset(
    "navigation banner contentinfo complementary dialog alertdialog search".split()
)
_CHROME_NAMES = re.compile(
    r"cookie|consent|gdpr|onetrust|cookiebot|newsletter|breadcrumb|sidebar|"
    r"(related|similar|recommended)[-_]?(job|post|ad)|share[-_]?(button|bar|link)|"
    r"\bmodal\b|\bpopup\b",
    re.I,
)
# classes such as "has-sidebar" on these say nothing about their own content
_NEVER_BY_NAME = frozenset(("#root", "html", "body", "main", "article"))


class Node:
    __slots__ = ("tag", "attrs", "children", "parent")

    def __init__(self, tag, attrs=(), parent=None):
        self.tag = tag
        self.attrs = {name: value or "" for name, value in attrs}
        self.children = []  # Node or str
        self.parent = parent


class _TreeBuilder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root")
        self._open = [self.root]

    def handle_starttag(self, tag, attrs):
        parent = self._open[-1]
        node = Node(tag, attrs, parent)
        parent.children.append(node)
        if tag not in _VOID and len(self._open) < MAX_DEPTH:
            self._open.append(node)

    def handle_startendtag(self, tag, attrs):
        parent = self._open[-1]
        parent.children.append(Node(tag, attrs, parent))

    def handle_endtag(self, tag):
        for index in range(len(self._open) - 1, 0, -1):
            if self._open[index].tag == tag:
                del self._open[index:]
                return

    def handle_data(self, data):
        self._open[-1].children.append(data)


def parse(markup: str) -> Node:
    builder = _TreeBuilder()
    # close() is left out on purpose: all it adds is an unterminated last piece,
    # which older Pythons can take quadratic time over
    builder.feed(markup)
    return builder.root


def _elements(root: Node):
    """Every element below and including `root`, in document order."""
    stack = [root]
    while stack:
        node = stack.pop()
        yield node
        stack.extend(c for c in reversed(node.children) if isinstance(c, Node))


def _is_chrome(node: Node) -> bool:
    attrs = node.attrs
    if (
        "hidden" in attrs
        or attrs.get("aria-hidden") == "true"
        or re.search(r"display\s*:\s*none", attrs.get("style", ""))
    ):
        return True
    if node.tag in _NEVER_BY_NAME:
        return False
    return (
        node.tag in _CHROME
        or attrs.get("role") in _CHROME_ROLES
        or bool(_CHROME_NAMES.search(f"{attrs.get('id')} {attrs.get('class')}"))
    )


def _tidy(text: str) -> str:
    text = re.sub(r"[^\S\n]+", " ", text)
    return re.sub(r" ?\n[ \n]*", "\n", text).strip()


def text_of(node: Node, strip_chrome: bool = False) -> str:
    parts = []
    stack = [node]
    while stack:
        item = stack.pop()
        if isinstance(item, str):
            # line breaks in the source are only spacing
            parts.append(re.sub(r"\s+", " ", item))
        elif item.tag not in _NEVER_TEXT and not (strip_chrome and _is_chrome(item)):
            if item.tag in _BLOCKS:
                parts.append("\n")
                stack.append("\x00")  # the closing break, after the children
            stack.extend(reversed(item.children))
    return _tidy("".join("\n" if part == "\x00" else part for part in parts))


def _main_text(root: Node) -> str:
    """The text of the page's main content, without the site around it."""
    marked = [
        text_of(node, strip_chrome=True)
        for node in _elements(root)
        if node.tag in ("main", "article") or node.attrs.get("role") == "main"
    ]
    longest = max(marked, key=len, default="")
    if longest:
        return longest

    # No landmark: walk down from the body while one child holds most of the text
    # that is not a link.
    weights = {}
    for node in reversed(list(_elements(root))):
        if node.tag in _NEVER_TEXT or node.tag == "a" or _is_chrome(node):
            weights[node] = 0
        else:
            weights[node] = sum(
                weights[child] if isinstance(child, Node) else len(child.strip())
                for child in node.children
            )
    node = next((n for n in _elements(root) if n.tag == "body"), root)
    while True:
        best = max(
            (c for c in node.children if isinstance(c, Node)),
            key=weights.__getitem__,
            default=None,
        )
        if best is None or best.tag in ("p", "li") or not weights[node]:
            break
        if weights[best] < 0.7 * weights[node]:
            break
        node = best
    return text_of(node, strip_chrome=True)


@dataclass(frozen=True)
class JobListing:
    description: str
    title: str | None = None
    company: str | None = None
    location: str | None = None
    structured: bool = False  # taken from the page's own job data


def _meta(value) -> str | None:
    if not isinstance(value, str):
        return None
    return " ".join(html.unescape(value).split())[:MAX_META_CHARS] or None


def _fragment(value) -> str:
    """A JSON-LD text value, which is often HTML, sometimes escaped, as plain text."""
    if isinstance(value, list):
        return "\n".join(filter(None, map(_fragment, value)))
    if not isinstance(value, str):
        return ""
    if "<" not in value:
        value = html.unescape(value)
    return text_of(parse(value + " "))


def _first(value):
    return value[0] if isinstance(value, list) and value else value


def _field(value, key):
    value = _first(value)
    return value.get(key) if isinstance(value, dict) else value


def _postings(data):
    stack = [data]
    while stack:
        item = stack.pop()
        if isinstance(item, list):
            stack.extend(reversed(item))
        elif isinstance(item, dict):
            types = item.get("@type")
            if "JobPosting" in (types if isinstance(types, list) else [types]):
                yield item
            else:
                stack.extend(reversed(list(item.values())))


def _from_json_ld(root: Node) -> JobListing | None:
    found = []
    for node in _elements(root):
        if node.tag != "script" or "ld+json" not in node.attrs.get("type", ""):
            continue
        try:
            data = json.loads(
                "".join(c for c in node.children if isinstance(c, str)), strict=False
            )
        except (ValueError, RecursionError):
            continue
        found.extend(_postings(data))

    listings = {}
    for posting in found:
        parts = [_fragment(posting.get("description"))]
        for key in ("responsibilities", "qualifications", "skills"):
            extra = _fragment(posting.get(key))
            if extra and extra not in parts[0]:
                parts.append(f"{key.title()}:\n{extra}")
        description = "\n\n".join(filter(None, parts))
        if description:
            address = _field(posting.get("jobLocation"), "address")
            listings[description] = JobListing(
                description,
                title=_meta(posting.get("title")),
                company=_meta(_field(posting.get("hiringOrganization"), "name")),
                location=_meta(_field(address, "addressLocality")),
                structured=True,
            )
    # several different postings make a list of jobs, not one ad
    return next(iter(listings.values())) if len(listings) == 1 else None


def _prop(scope: Node, name: str) -> Node | None:
    return next(
        (n for n in _elements(scope) if name in n.attrs.get("itemprop", "").split()),
        None,
    )


def _prop_text(scope: Node, name: str) -> str | None:
    node = _prop(scope, name)
    if node is None:
        return None
    inner = _prop(node, "name")
    node = inner or node
    return _meta(node.attrs.get("content") or text_of(node))


def _from_microdata(root: Node) -> JobListing | None:
    scopes = [n for n in _elements(root) if "JobPosting" in n.attrs.get("itemtype", "")]
    if len(scopes) != 1:
        return None
    node = _prop(scopes[0], "description")
    description = text_of(node, strip_chrome=True) if node is not None else ""
    if not description:
        return None
    return JobListing(
        description,
        title=_prop_text(scopes[0], "title"),
        company=_prop_text(scopes[0], "hiringOrganization"),
        location=_prop_text(scopes[0], "addressLocality"),
        structured=True,
    )


def _from_site(root: Node, host: str) -> str:
    rule = _SITE_CONTAINERS.get(host.removeprefix("www."))
    if rule is None:
        return ""
    name, with_heading = rule
    found = [n for n in _elements(root) if name in n.attrs.get("class", "").split()]
    if with_heading:
        found = [n.parent for n in found]
    return "\n\n".join(
        text_of(node, strip_chrome=True) for node in dict.fromkeys(found)
    )


def extract_job(markup: str, min_chars: int, host: str = "") -> JobListing:
    """The ad in `markup`. Its description may be short or empty if there is none."""
    root = parse(markup)
    for source in (_from_json_ld, _from_microdata):
        listing = source(root)
        if listing and len(listing.description) >= min_chars:
            return listing
    heading = next((n for n in _elements(root) if n.tag == "h1"), None)
    in_container = _from_site(root, host)
    return JobListing(
        in_container if len(in_container) >= min_chars else _main_text(root),
        title=_meta(text_of(heading)) if heading is not None else None,
    )
