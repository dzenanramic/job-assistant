"""The checks made in code on the job's conditions the model read from the ad.

A fact is kept only with a quote that is in the ad. For a salary, the amounts must
be in that quote, and the currency, period and gross or net basis are kept only if
the quote names them: the client does not compare a salary without all of them.
"""

import re

from ..schemas.schemas import JobFacts, SalaryFact
from .requirements import verified_quote

_CURRENCIES = {
    "EUR": r"€|\beur|\beuro",
    "USD": r"\$|\busd\b|\bdollar",
    "GBP": r"£|\bgbp\b|\bpound",
    "CHF": r"\bchf\b",
    "BAM": r"\bkm\b|\bbam\b",
    "RSD": r"\brsd\b|\bdin\b|\bdinar",
}
_PERIODS = {
    "hour": r"\bhour|\bhr\b|/\s*h\b|\bsat(u|i)?\b|\bsatnic|\bstund",
    "month": r"month|/\s*mo\b|\bp\.?\s?m\.|mjese|mese[cč]|monat",
    "year": r"year|annual|annum|\bp\.\s?a\.|godi[sš]|jahr|jährlich",
}
_BASES = {"gross": r"gross|bruto|brutto", "net": r"\bnet\b|\bneto|\bnetto"}

_AMOUNT = re.compile(r"\d{1,3}(?:[.,  ]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d+)?")


def _mentions(pattern: str, quote: str) -> bool:
    return re.search(pattern, quote, re.IGNORECASE) is not None


def _amounts(quote: str) -> set[float]:
    """The numbers in `quote`; "3.000", "3,000" and "3 000" are three thousand."""
    found = set()
    for text in _AMOUNT.findall(quote):
        grouped = re.fullmatch(r"(\d{1,3}(?:[.,\s]\d{3})+)(?:[.,](\d{1,2}))?", text)
        if grouped:
            whole = re.sub(r"\D", "", grouped[1])
            found.add(float(f"{whole}.{grouped[2] or 0}"))
        else:
            found.add(float(text.replace(",", ".")))
    # "3-4k" means thousands for both numbers
    if _mentions(r"\d\s?k\b", quote):
        found |= {number * 1000 for number in found if number < 1000}
    return found


def _checked_salary(salary: SalaryFact, quote: str) -> SalaryFact | None:
    amounts = _amounts(quote)
    low = salary.min if salary.min in amounts else None
    high = salary.max if salary.max in amounts else None
    if low is None and high is None:
        return None
    # a bound that is not in the quote makes the other one unreliable as a range
    if (salary.min is not None and low is None) or (
        salary.max is not None and high is None
    ):
        return None
    if low is not None and high is not None and low > high:
        return None
    currency = (salary.currency or "").strip().upper()
    if not re.fullmatch(r"[A-Z]{3}", currency) or not _mentions(
        _CURRENCIES.get(currency, rf"\b{currency}\b"), quote
    ):
        currency = None
    period = salary.period
    if period and not _mentions(_PERIODS[period], quote):
        period = None
    named = [basis for basis, pattern in _BASES.items() if _mentions(pattern, quote)]
    basis = salary.basis if named == [salary.basis] else None
    return SalaryFact(
        min=low,
        max=high,
        currency=currency,
        period=period,
        basis=basis,
        quote=quote,
    )


def check_facts(facts: JobFacts, ad: str) -> JobFacts:
    """Drop every fact the ad does not back with a quote; it is then "not stated"."""

    def quoted(fact):
        quote = verified_quote(fact.quote, ad) if fact else None
        return fact.model_copy(update={"quote": quote}) if quote else None

    def with_values(fact):
        fact = quoted(fact)
        if not fact or not fact.values:
            return None
        return fact.model_copy(update={"values": list(dict.fromkeys(fact.values))})

    locations = []
    for location in map(quoted, facts.locations):
        if location is None:
            continue
        name = " ".join(location.name.split())[:100]
        if not name or name.casefold() not in location.quote.casefold():
            continue
        aliases = [alias.strip()[:100] for alias in location.aliases if alias.strip()]
        locations.append(location.model_copy(update={"name": name, "aliases": aliases}))

    languages = {}
    for language in map(quoted, facts.languages):
        if language is None:
            continue
        code = language.code.strip().lower()
        if re.fullmatch(r"[a-z]{2}", code):
            languages.setdefault(code, language.model_copy(update={"code": code}))

    salary = None
    if facts.salary:
        quote = verified_quote(facts.salary.quote, ad)
        salary = _checked_salary(facts.salary, quote) if quote else None

    return JobFacts(
        work_model=with_values(facts.work_model),
        locations=locations,
        salary=salary,
        seniority=with_values(facts.seniority),
        contract=with_values(facts.contract),
        languages=list(languages.values()),
    )
