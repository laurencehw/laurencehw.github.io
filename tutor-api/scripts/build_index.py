#!/usr/bin/env python3
"""Build the tutor's search index for one book from its GitBook source.

    python3 scripts/build_index.py --book public-econ --repo ../../public-econ

Reads <repo>/<gitbook root>/SUMMARY.md, follows it to each chapter, splits the
chapters at their ## and ### headings into passages of at most ~450 words, and
writes index/<book>.json. Each passage carries the live GitBook link to its
section, so the tutor can send students to the exact place in the book.

Link rules (checked on the live site, December 2026):
- page path = slug of the SUMMARY "## " group / stems of parent pages / file stem
- anchor = the heading's explicit <a id="..."> if it has one, else the heading
  slugged GitBook's way (lowercase, dashes to spaces, keep letters, digits,
  "_", ".", "-", collapse spaces and hyphens to one "-").

Rebuild after any chapter edit or renumbering; the index is a snapshot.
"""
import argparse
import json
import re
from pathlib import Path

BOOKS = {
    # book id: (title, GitBook space URL, gitbook root inside the repo)
    "public-econ": (
        "Public Economics",
        "https://laurence-wilse-samson.gitbook.io/textbooks/public-economcis",
        "gitbook",
    ),
}

# Front and back matter that would only add noise to retrieval.
SKIP_STEMS = {"bibliography", "subject_index", "edition_status", "reading_guide", "core_course", "readme"}
# End-of-chapter sections the tutor should not quote at length.
SKIP_SECTIONS = re.compile(r"^(further reading|key concepts|readings?|references)\b", re.I)
MAX_WORDS = 450


def slug(text):
    s = text.lower().replace("—", " ").replace("–", " ")
    s = re.sub(r"[^\w\s.\-]", "", s)
    s = re.sub(r"[\s\-]+", "-", s)
    return s.strip("-")


def parse_summary(root):
    """Yield (title, relpath, url_path) in reading order."""
    group = ""
    stack = []  # (indent, stem)
    for line in (root / "SUMMARY.md").read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            group = slug(line[3:].strip())
            stack = []
            continue
        m = re.match(r"^(\s*)\* \[(.+?)\]\((.+?\.md)\)", line)
        if not m:
            continue
        indent, title, rel = len(m.group(1)), m.group(2), m.group(3)
        title = re.sub(r"^[^\w(]+", "", title).strip()  # drop leading emoji
        stem = Path(rel).stem.lower()
        while stack and stack[-1][0] >= indent:
            stack.pop()
        parts = [group] + [s for _, s in stack] + [stem]
        stack.append((indent, stem))
        yield title, rel, "/".join(p for p in parts if p)


def clean(md):
    md = re.sub(r"<!--.*?-->", "", md, flags=re.S)
    md = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", md)            # images (captions stay)
    md = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", md)       # links -> text
    md = re.sub(r"</?(a|span|div|sup|sub|br|figure|figcaption|img)[^>]*>", "", md)
    md = re.sub(r"\{%.*?%\}", "", md)                      # GitBook blocks
    md = re.sub(r"^\s*---\s*$", "", md, flags=re.M)
    md = re.sub(r"\n{3,}", "\n\n", md)
    return md.strip()


def split_words(paras, limit):
    out, cur, n = [], [], 0
    for p in paras:
        w = len(p.split())
        if cur and n + w > limit:
            out.append("\n\n".join(cur))
            cur, n = [], 0
        cur.append(p)
        n += w
    if cur:
        out.append("\n\n".join(cur))
    return out


def chunk_page(text, title, url):
    """Split one page into passages at ## / ### headings."""
    passages = []
    h2 = h3 = None
    anchor = ""
    buf = []
    skipping = False

    def flush():
        body = clean("\n".join(buf))
        if body and not skipping and len(body.split()) >= 25:
            where = " › ".join(x for x in (h2, h3) if x)
            paras = [p for p in body.split("\n\n") if p.strip()]
            for i, piece in enumerate(split_words(paras, MAX_WORDS)):
                passages.append({
                    "chapter": title,
                    "section": where or "Opening",
                    "url": url + (f"#{anchor}" if anchor else ""),
                    "text": piece,
                })

    for line in text.splitlines():
        m = re.match(r"^(#{1,3})\s+(.*)$", line)
        if m:
            flush()
            buf = []
            level, raw = len(m.group(1)), m.group(2)
            ida = re.search(r'<a id="([^"]+)"', raw)
            head = re.sub(r"<[^>]+>", "", raw).strip().strip("*").strip()
            if level == 1:
                continue
            if level == 2:
                h2, h3 = head, None
                skipping = bool(SKIP_SECTIONS.match(head))
            else:
                h3 = head
            anchor = ida.group(1) if ida else slug(head)
            continue
        buf.append(line)
    flush()
    return passages


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book", required=True, choices=sorted(BOOKS))
    ap.add_argument("--repo", required=True, help="path to a clone of the book's repo")
    ap.add_argument("--out", default=None)
    a = ap.parse_args()
    title, base, gb = BOOKS[a.book]
    root = Path(a.repo) / gb
    chapters, passages = [], []
    for ch_title, rel, path in parse_summary(root):
        if Path(rel).stem.lower() in SKIP_STEMS:
            continue
        f = root / rel
        if not f.exists():
            continue
        url = f"{base}/{path}"
        chapters.append({"id": Path(rel).stem, "title": ch_title, "url": url})
        for p in chunk_page(f.read_text(encoding="utf-8"), ch_title, url):
            p["ch"] = Path(rel).stem
            passages.append(p)
    out = Path(a.out or Path(__file__).resolve().parent.parent / "index" / f"{a.book}.json")
    out.write_text(json.dumps({"book": a.book, "title": title, "url": base,
                               "chapters": chapters, "passages": passages},
                              ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    words = sum(len(p["text"].split()) for p in passages)
    print(f"wrote {out}: {len(chapters)} pages, {len(passages)} passages, {words:,} words")


if __name__ == "__main__":
    main()
