"""The checks made in code on the requirements the model assessed."""

import re

from ..schemas.schemas import Requirement

# Quotes are meant to be short. The extension can keep them on disk with a saved
# job, so a model that quotes whole sections of the CV is cut off.
MAX_EVIDENCE_CHARS = 200

WEIGHTS = {"must_have": 3, "nice_to_have": 1}
# in halves of a requirement, so that the score is computed with integers only
CREDIT = {"met": 2, "partial": 1, "missing": 0}


def verified_quote(quote: str, cv: str) -> str | None:
    """`quote` with its whitespace collapsed, if the CV contains it, else None.

    Only differences in whitespace are ignored. The quote may not begin or end in
    the middle of a word, so "Java" is not found in "JavaScript".
    """
    quote = " ".join(quote.split())
    if len(quote) < 2 or not re.search(r"\w", quote):
        return None
    start = r"(?<!\w)" if re.match(r"\w", quote[0]) else ""
    end = r"(?!\w)" if re.match(r"\w", quote[-1]) else ""
    if not re.search(start + re.escape(quote) + end, " ".join(cv.split())):
        return None
    if len(quote) > MAX_EVIDENCE_CHARS:
        quote = quote[: MAX_EVIDENCE_CHARS + 1].rsplit(" ", 1)[0]
    return quote[:MAX_EVIDENCE_CHARS]


def check_evidence(requirements: list[Requirement], cv: str) -> list[Requirement]:
    """Remove quotes that are not in the CV; "met" needs a quote that is."""
    checked = []
    for requirement in requirements:
        evidence = None
        if requirement.status != "missing" and requirement.evidence:
            evidence = verified_quote(requirement.evidence, cv)
        status = requirement.status
        if status == "met" and evidence is None:
            status = "partial"
        checked.append(
            requirement.model_copy(update={"status": status, "evidence": evidence})
        )
    return checked


def score_requirements(requirements: list[Requirement]) -> int:
    """0 to 100, from the importances and statuses alone.

    score = 100 * sum(weight * credit) / sum(weight), rounded half up, where the
    weight is 3 for a must-have and 1 for a nice-to-have, and the credit is 1 for
    met, 0.5 for partial and 0 for missing.
    """
    total = 2 * sum(WEIGHTS[r.importance] for r in requirements)
    if not total:
        return 0
    earned = sum(WEIGHTS[r.importance] * CREDIT[r.status] for r in requirements)
    return (200 * earned + total) // (2 * total)
