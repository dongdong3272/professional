"""Pairwise relatedness signals. Each scorer returns a value in [0, 1].

A scorer is registered in `SCORERS` under the name used for its weight in
`config.yml`, so adding a signal means adding a class here and a weight there.
"""

from __future__ import annotations

import math
from collections import Counter
from itertools import combinations

import numpy as np

from .corpus import Post


class Scorer:
    name = ""

    def __init__(self, config: dict):
        self.config = config

    def prepare(self, posts: list[Post], vectors: dict[str, np.ndarray] | None) -> None:
        pass

    def score(self, a: Post, b: Post) -> float:
        raise NotImplementedError


class TopicScorer(Scorer):
    """Soft Jaccard over `topics`: exact match = 1, same related-topic group = partial credit."""

    name = "topic"

    def prepare(self, posts, vectors):
        self.related_credit = float(self.config.get("related_topic_credit", 0.5))
        self.groups = [set(g) for g in self.config.get("related_topics", [])]

    def _match(self, topic: str, others: list[str]) -> float:
        if topic in others:
            return 1.0
        if any(topic in g and any(o in g for o in others) for g in self.groups):
            return self.related_credit
        return 0.0

    def score(self, a, b):
        if not a.topics or not b.topics:
            return 0.0
        total = sum(self._match(t, b.topics) for t in a.topics) + sum(self._match(t, a.topics) for t in b.topics)
        return total / (len(a.topics) + len(b.topics))


class TagScorer(Scorer):
    """IDF-weighted Jaccard over alias-normalized `tags`, so generic tags like `ai` count for little."""

    name = "tag"

    def prepare(self, posts, vectors):
        aliases = self.config.get("tag_aliases", {})
        self.tags = {p.path: {aliases.get(t, t) for t in p.tags} for p in posts}
        df = Counter(t for tags in self.tags.values() for t in tags)
        n = len(posts)
        self.idf = {t: math.log((n + 1) / (c + 1)) + 1.0 for t, c in df.items()}

    def score(self, a, b):
        ta, tb = self.tags[a.path], self.tags[b.path]
        union = ta | tb
        if not union:
            return 0.0
        return sum(self.idf[t] for t in ta & tb) / sum(self.idf[t] for t in union)


class SemanticScorer(Scorer):
    """Cosine similarity of post embeddings, min-max rescaled against this corpus's distribution."""

    name = "semantic"

    def prepare(self, posts, vectors):
        if vectors is None:
            raise ValueError("semantic scorer needs embeddings")
        self.vectors = vectors
        sims = [float(vectors[a.path] @ vectors[b.path]) for a, b in combinations(posts, 2)]
        self.floor = float(np.percentile(sims, self.config.get("semantic_floor_percentile", 10))) if sims else 0.0
        self.ceil = max(sims) if sims else 1.0

    def cosine(self, a: Post, b: Post) -> float:
        return float(self.vectors[a.path] @ self.vectors[b.path])

    def score(self, a, b):
        span = self.ceil - self.floor
        if span <= 0:
            return 0.0
        return min(1.0, max(0.0, (self.cosine(a, b) - self.floor) / span))


class RecencyScorer(Scorer):
    """Exponential decay on the gap between publish dates; a tie-breaker, not a relevance signal."""

    name = "recency"

    def prepare(self, posts, vectors):
        self.half_life = float(self.config.get("recency_half_life_days", 365))

    def score(self, a, b):
        gap = abs((a.date - b.date).days)
        return 0.5 ** (gap / self.half_life)


SCORERS: dict[str, type[Scorer]] = {cls.name: cls for cls in (TopicScorer, TagScorer, SemanticScorer, RecencyScorer)}
