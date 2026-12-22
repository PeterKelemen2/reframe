"""List the checkable facts that a rewrite removed from, or added to, Markdown pages.

Each page is compared with its version at ``--base`` (default ``HEAD``: uncommitted work). A fact
is a heading, a link target, bold text (a control's name), inline code, a quoted message or a
number. One that still occurs anywhere on the page is not lost, in whatever form.

Exit status: 0 when no heading is lost, 1 when one is (links may point to it), 2 on a git error.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

KINDS = {
    "headings": re.compile(r"^#+ (.+)$", re.MULTILINE),
    "links": re.compile(r"\]\(([^)]+)\)"),
    "bold": re.compile(r"\*\*(.+?)\*\*"),
    "code": re.compile(r"`([^`]+)`"),
    "quotes": re.compile(r'"([^"]+)"'),
    "numbers": re.compile(r"(?<![\w.])\d+(?:[.,:\u00d7]\d+)*"),
}


def git(*args: str) -> str:
    return subprocess.run(["git", *args], capture_output=True, encoding="utf-8", check=True).stdout


def normalise(text: str) -> str:
    """``text`` with each line wrap as one space, so that a new wrap is no difference."""
    return re.sub(r"[ \t]*\n[ \t]*(?=\S)", " ", text)


def facts(page: str) -> dict[str, list[str]]:
    """The facts of each kind, in page order, without repeats."""
    # List markers are not numbers of the text, and code fences are not inline code.
    prose = re.sub(r"^\s*(?:\d+\. |```.*$)", "", page, flags=re.MULTILINE)
    flat = normalise(prose)
    # A quote mark in inline code opens no quoted message.
    texts = {"headings": prose, "quotes": KINDS["code"].sub("", flat)}
    return {
        kind: list(dict.fromkeys(pattern.findall(texts.get(kind, flat))))
        for kind, pattern in KINDS.items()
    }


def missing(kind: str, found: list[str], other: str, other_found: list[str]) -> list[str]:
    """The items of ``found`` that the ``other`` page does not have."""
    if kind in ("headings", "links", "numbers"):
        return [item for item in found if item not in other_found]
    return [item for item in found if item not in other]


def main() -> int:
    parser = argparse.ArgumentParser(description="List the facts that a page lost or gained.")
    parser.add_argument("--base", default="HEAD", help="git revision to compare with (HEAD)")
    parser.add_argument("paths", nargs="+", type=Path, help="Markdown pages")
    args = parser.parse_args()
    heading_lost = False
    for path in args.paths:
        new = path.read_text(encoding="utf-8")
        try:
            root = git("rev-parse", "--show-toplevel").strip()
            old = git("show", f"{args.base}:{path.resolve().relative_to(root).as_posix()}")
        except subprocess.CalledProcessError as error:
            print(error.stderr.strip(), file=sys.stderr)
            return 2
        before, after = len(old.split()), len(new.split())
        print(f"{path}: {before} → {after} words ({(after - before) / before:+.0%})")
        old_facts, new_facts = facts(old), facts(new)
        for kind in KINDS:
            lost = missing(kind, old_facts[kind], normalise(new), new_facts[kind])
            added = missing(kind, new_facts[kind], normalise(old), old_facts[kind])
            heading_lost |= kind == "headings" and bool(lost)
            for sign, items in (("-", lost), ("+", added)):
                if items:
                    print(f"  {sign} {kind}: {' | '.join(items)}")
    return 1 if heading_lost else 0


if __name__ == "__main__":
    sys.exit(main())
