"""Combine scorer outputs into a ranked related-posts list per post."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .corpus import Post
from .scorers import SCORERS, Scorer


@dataclass
class Candidate:
    post: Post
    score: float
    tier: int
    reasons: dict[str, float] = field(default_factory=dict)
    pinned: bool = False


def build_scorers(posts: list[Post], config: dict, vectors: dict[str, np.ndarray] | None) -> dict[str, Scorer]:
    scorers = {}
    for name, weight in config["weights"].items():
        if not weight:
            continue
        if name not in SCORERS:
            raise ValueError(f"unknown scorer in weights: {name!r} (known: {', '.join(SCORERS)})")
        scorer = SCORERS[name](config)
        scorer.prepare(posts, vectors)
        scorers[name] = scorer
    return scorers


def _resolve(ref: str, posts_by_path: dict[str, Post]) -> str | None:
    if ref in posts_by_path:
        return ref
    matches = [p for p in posts_by_path if p.endswith(ref) or ref in p]
    return matches[0] if len(matches) == 1 else None


def score_candidates(target: Post, posts: list[Post], config: dict, scorers: dict[str, Scorer]) -> list[Candidate]:
    weights = config["weights"]
    total_weight = sum(weights[name] for name in scorers) or 1.0
    posts_by_path = {p.path: p for p in posts}
    override = config.get("overrides", {}).get(_resolve_key(target, config) or "", {})
    pinned = [r for r in (_resolve(x, posts_by_path) for x in override.get("pin", [])) if r]
    excluded = {r for r in (_resolve(x, posts_by_path) for x in override.get("exclude", [])) if r}

    candidates = []
    for other in posts:
        if other.path == target.path or other.path in excluded:
            continue
        reasons = {name: scorer.score(target, other) for name, scorer in scorers.items()}
        score = sum(weights[name] * value for name, value in reasons.items()) / total_weight
        shares_topic = bool(set(target.topics) & set(other.topics))
        tier = 1 if config.get("tier_by_shared_topic", True) and shares_topic else 0
        candidates.append(Candidate(other, score, tier, reasons, pinned=other.path in pinned))

    candidates.sort(key=lambda c: (c.tier, c.score), reverse=True)
    pinned_order = {path: i for i, path in enumerate(pinned)}
    head = sorted((c for c in candidates if c.pinned), key=lambda c: pinned_order[c.post.path])
    return head + [c for c in candidates if not c.pinned]


def _resolve_key(target: Post, config: dict) -> str | None:
    for key in config.get("overrides", {}):
        if key == target.path or target.path.endswith(key) or key in target.path:
            return key
    return None


def select(candidates: list[Candidate], top_k: int, config: dict, scorers: dict[str, Scorer]) -> list[Candidate]:
    """Take the top_k; with MMR enabled, penalize candidates semantically close to ones already picked."""
    mmr = config.get("mmr", {})
    semantic = scorers.get("semantic")
    if not mmr.get("enabled") or semantic is None:
        return candidates[:top_k]

    lam = float(mmr.get("lambda", 0.75))
    chosen = [c for c in candidates if c.pinned][:top_k]
    pool = [c for c in candidates if not c.pinned]
    while pool and len(chosen) < top_k:
        best_tier = max(c.tier for c in pool)

        def mmr_value(c: Candidate) -> float:
            redundancy = max((semantic.score(c.post, s.post) for s in chosen), default=0.0)
            return lam * c.score - (1 - lam) * redundancy

        pick = max((c for c in pool if c.tier == best_tier), key=mmr_value)
        chosen.append(pick)
        pool.remove(pick)
    return chosen


def recommend(posts: list[Post], config: dict, vectors: dict[str, np.ndarray] | None) -> dict[str, list[Candidate]]:
    scorers = build_scorers(posts, config, vectors)
    top_k = int(config.get("top_k", 3))
    return {
        post.path: select(score_candidates(post, posts, config, scorers), top_k, config, scorers)
        for post in posts
    }
