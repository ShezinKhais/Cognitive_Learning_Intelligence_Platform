#!/usr/bin/env python3
"""Flag wording that makes report text read as AI-generated.

The idea follows the anti-AI-writing checks in WillzWayn/Wayn-Skills
(my-academic-writing). This is an independent implementation for the C.L.I.P.
report, with an extended phrase list.

Usage:
    python3 check_ai_tells.py section.md            # report findings
    python3 check_ai_tells.py section.md --only error
    python3 check_ai_tells.py - < section.md        # read stdin
    python3 check_ai_tells.py section.md --strict   # exit 1 on any error

It matches words and phrases only. It does not call a model or the network.
A hit is a candidate to review, not proof: the same word can be fine in context.
"""

import argparse
import re
import sys

# (rule id, severity, pattern, advice)
RULES = [
    ("AI_VOCAB", "error",
     r"\b(delv(e|es|ed|ing)|foster(s|ed|ing)?|garner(s|ed|ing)?|tapestry|"
     r"underscor(e|es|ed|ing)|interplay|intricate(ly)?|pivotal|vibrant|renowned|"
     r"showcas(e|es|ed|ing)|holistic(ally)?|synerg(y|ies|istic)|leverag(e|es|ed|ing)|"
     r"robust(ly|ness)?|seamless(ly)?|landscape|realm|paradigm shift|game[- ]changer|"
     r"embark(s|ed|ing)?|navigat(e|es|ing) the|meticulous(ly)?|commendable|"
     r"unwavering|bespoke|empower(s|ed|ing)?|unleash(es|ed|ing)?|unlock(s|ed|ing)? the)\b",
     "Overused AI word. Use a plain, specific word instead."),
    ("SIGNIFICANCE", "error",
     r"\b(crucial(ly)?|vital(ly)?|testament to|plays? a (key|crucial|vital|pivotal|significant) role|"
     r"of paramount importance|cornerstone)\b",
     "Says something is important instead of showing why. State the consequence."),
    ("SERVES_AS", "error",
     r"\b(serves?|served|serving|stands?|stood) as\b",
     "Copula avoidance. Write 'is' or the direct verb."),
    ("FILLER", "error",
     r"\b(it is (important|worth|interesting) (to note|noting|mentioning) that|"
     r"it (should|must) be noted that|it goes without saying|needless to say|"
     r"due to the fact that|in order to|it is well known that|at the end of the day|"
     r"in today'?s (fast[- ]paced|digital|modern) (world|era|age)|"
     r"in the (ever[- ]evolving|rapidly evolving) (world|field|landscape))\b",
     "Filler. Cut it or say it directly ('to' instead of 'in order to')."),
    ("GENERIC_ENDING", "error",
     r"\b(the future (looks|is) (bright|promising)|exciting times|"
     r"opens? (up )?(new )?(doors|avenues|horizons|possibilities)|"
     r"paves? the way|much remains to be (done|explored)|"
     r"the possibilities are endless)\b",
     "Generic upbeat ending. Finish with a specific result or limitation."),
    ("PROMO_ADJ", "warning",
     r"\b(groundbreaking|cutting[- ]edge|state[- ]of[- ]the[- ]art|revolutionary|"
     r"unprecedented|remarkable|extraordinary|fascinating|innovative|"
     r"world[- ]class|powerful|comprehensive)\b",
     "Promotional adjective. Keep it only if a sentence proves it."),
    ("CONNECTOR", "warning",
     r"(^|[.!?]\s+)(Additionally|Moreover|Furthermore|In conclusion|Overall|"
     r"Ultimately|Notably|Importantly|In essence|In summary)\b,?",
     "Stock AI connector at the start of a sentence. Use 'Also', 'So', or restructure."),
    ("ING_TAIL", "warning",
     r",\s*(highlighting|underscoring|emphasi[sz]ing|showcasing|demonstrating|"
     r"reflecting|ensuring|reinforcing)\b",
     "'-ing' tail that comments on the sentence. Give the concrete point instead."),
    ("NEG_PARALLEL", "warning",
     r"\b(not only\b.{0,80}\bbut also|(it'?s|this is) not just about\b|"
     r"not (just|merely) [^.]{0,40}, but)\b",
     "Negative parallelism ('not only... but also'). State the point directly."),
    ("HEDGE", "warning",
     r"\b(could potentially|may possibly|might potentially|"
     r"seems? to (suggest|indicate|imply)|arguably)\b",
     "Stacked hedging. One qualifier is enough."),
    ("WIDE_RANGE", "warning",
     r"\b(a (wide|broad|diverse) (range|array|variety|spectrum) of|"
     r"various (aspects|facets)|myriad)\b",
     "Vague range. Name the actual items."),
    ("FIRST_PERSON", "warning",
     r"\b(I|I'm|I've|we|We|our|Our|us)\b",
     "First person. The report uses third person (except the 8.2 tutorial)."),
    ("EM_DASH", "warning", r"—",
     "Em dash. Prefer a comma, semicolon or full stop."),
]

COMPILED = [(rid, sev, re.compile(p, re.IGNORECASE if rid not in ("FIRST_PERSON", "CONNECTOR") else re.MULTILINE), msg)
            for rid, sev, p, msg in RULES]

ORDER = {"error": 0, "warning": 1, "info": 2}


def scan(text):
    findings = []
    for n, line in enumerate(text.splitlines(), 1):
        if line.lstrip().startswith(("```", "|---")):
            continue
        for rid, sev, rx, msg in COMPILED:
            for m in rx.finditer(line):
                findings.append((sev, rid, n, m.group(0).strip(), msg))

    words = max(1, len(text.split()))
    dashes = text.count("—")
    pages = max(1, round(words / 500))
    if dashes > 2 * pages:
        findings.append(("error", "EM_DASH_DENSITY", 0, f"{dashes} em dashes / ~{pages} page(s)",
                         "Too many em dashes for the length. Replace most of them."))

    # Long sentences hurt readability more than any single word.
    for s in re.split(r"(?<=[.!?])\s+", re.sub(r"\s+", " ", text)):
        wc = len(s.split())
        if wc > 35 and "|" not in s:
            findings.append(("warning", "LONG_SENTENCE", 0, s[:70] + "...",
                             f"Sentence has {wc} words. Split it (aim for 15-25)."))
    return findings


def main():
    ap = argparse.ArgumentParser(description="Flag AI-sounding wording in report text.")
    ap.add_argument("file", nargs="?", default="-")
    ap.add_argument("--only", choices=["error", "warning"])
    ap.add_argument("--strict", action="store_true", help="exit 1 if any error is found")
    a = ap.parse_args()

    text = sys.stdin.read() if a.file == "-" else open(a.file, encoding="utf-8").read()
    found = scan(text)
    if a.only:
        found = [f for f in found if f[0] == a.only]
    found.sort(key=lambda f: (ORDER[f[0]], f[2]))

    errors = sum(f[0] == "error" for f in found)
    warns = sum(f[0] == "warning" for f in found)
    print(f"{len(text.split())} words: {errors} error(s), {warns} warning(s)")
    for sev, rid, line, excerpt, msg in found:
        where = f"line {line}" if line else "document"
        print(f"  {sev.upper():7} [{rid}] {where}: \"{excerpt}\"  {msg}")
    print("PASS" if not errors else "FAIL: fix the errors above")
    return 1 if (a.strict and errors) else 0


if __name__ == "__main__":
    sys.exit(main())
