"""Load `_posts/*.md` into `Post` records with cleaned text for embedding."""

from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass, field
from pathlib import Path

import yaml

FRONT_MATTER_RE = re.compile(r"\A---\s*\n(.*?)\n---\s*\n", re.DOTALL)
CODE_FENCE_RE = re.compile(r"^(```|~~~).*?^\1[^\n]*$", re.DOTALL | re.MULTILINE)
LIQUID_RE = re.compile(r"\{%.*?%\}|\{\{.*?\}\}", re.DOTALL)
HTML_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
HTML_TAG_RE = re.compile(r"<[^>]+>")
IMAGE_RE = re.compile(r"!\[[^\]]*\]\([^)]*\)(\{[^}]*\})?")
LINK_RE = re.compile(r"\[([^\]]*)\]\([^)]*\)")
KRAMDOWN_ATTR_RE = re.compile(r"\{:[^}]*\}")
INLINE_CODE_RE = re.compile(r"`([^`]*)`")
MATH_RE = re.compile(r"\$\$.*?\$\$", re.DOTALL)
HEADING_RE = re.compile(r"^(#{1,3})\s+(.+?)\s*#*\s*$", re.MULTILINE)
EMPHASIS_RE = re.compile(r"[*_]{1,3}([^*_\n]+)[*_]{1,3}")
WHITESPACE_RE = re.compile(r"[ \t]+")


@dataclass
class Post:
    path: str
    title: str
    date: dt.date
    topics: list[str] = field(default_factory=list)
    tags: list[str] = field(default_factory=list)
    teaser: str | None = None
    excerpt: str = ""
    headings: list[str] = field(default_factory=list)
    body: str = ""

    @property
    def embedding_text(self) -> str:
        parts = [self.title, self.excerpt, " . ".join(self.headings), self.body]
        return "\n\n".join(p for p in parts if p)


def _as_list(value) -> list[str]:
    if not value:
        return []
    if isinstance(value, str):
        value = value.split()
    return [str(v).strip().lower() for v in value if v is not None and str(v).strip()]


def _as_date(value, path: Path) -> dt.date:
    if isinstance(value, dt.datetime):
        return value.date()
    if isinstance(value, dt.date):
        return value
    if isinstance(value, str):
        try:
            return dt.date.fromisoformat(value.strip()[:10])
        except ValueError:
            pass
    return dt.date.fromisoformat(path.name[:10])


def clean_markdown(text: str) -> str:
    text = CODE_FENCE_RE.sub(" ", text)
    text = MATH_RE.sub(" ", text)
    text = HTML_COMMENT_RE.sub(" ", text)
    text = LIQUID_RE.sub(" ", text)
    text = IMAGE_RE.sub(" ", text)
    text = LINK_RE.sub(r"\1", text)
    text = KRAMDOWN_ATTR_RE.sub(" ", text)
    text = HTML_TAG_RE.sub(" ", text)
    text = INLINE_CODE_RE.sub(r"\1", text)
    text = EMPHASIS_RE.sub(r"\1", text)
    lines = []
    for line in text.splitlines():
        line = line.strip().lstrip("#>").strip()
        line = re.sub(r"^([-*+]|\d+\.)\s+", "", line)
        if not line or set(line) <= set("-|:= "):
            continue
        lines.append(WHITESPACE_RE.sub(" ", line))
    return "\n".join(lines)


def load_post(path: Path, root: Path) -> Post | None:
    raw = path.read_text(encoding="utf-8")
    match = FRONT_MATTER_RE.match(raw)
    if not match:
        return None
    meta = yaml.safe_load(match.group(1)) or {}
    if meta.get("published") is False:
        return None
    content = raw[match.end():]

    headings = [clean_markdown(h) for _, h in HEADING_RE.findall(CODE_FENCE_RE.sub(" ", content))]
    body = clean_markdown(content)
    excerpt = next((p for p in body.split("\n") if len(p) >= 40), "")
    header = meta.get("header") or {}

    return Post(
        path=path.relative_to(root).as_posix(),
        title=str(meta.get("title") or path.stem).strip(),
        date=_as_date(meta.get("date"), path),
        topics=_as_list(meta.get("topics")),
        tags=_as_list(meta.get("tags")),
        teaser=header.get("teaser"),
        excerpt=excerpt,
        headings=[h for h in headings if h],
        body=body,
    )


def load_posts(root: Path) -> list[Post]:
    posts = []
    for path in sorted((root / "_posts").glob("*.md")):
        post = load_post(path, root)
        if post:
            posts.append(post)
    return posts
