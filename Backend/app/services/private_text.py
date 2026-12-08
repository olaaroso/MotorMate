"""Shared check for personal details that should not appear in public text."""
import re

# These detect common accidental disclosures, not every possible form of PII.
PRIVATE_TEXT_PATTERNS = (
    re.compile(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}"),
    re.compile(r"(?<!\d)(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}(?!\d)"),
    re.compile(r"\b(?=[A-HJ-NPR-Z0-9]{17}\b)(?=[A-HJ-NPR-Z0-9]*\d)[A-HJ-NPR-Z0-9]{17}\b", re.I),
)


def contains_private_text(value: str) -> bool:
    return any(pattern.search(value) for pattern in PRIVATE_TEXT_PATTERNS)
