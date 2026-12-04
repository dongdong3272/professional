"""CLI: `python -m recommender build` or `python -m recommender explain <post>`."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import yaml

from .corpus import load_posts
from .embed import Embedder
from .rank import build_scorers, recommend, score_candidates

PACKAGE_DIR = Path(__file__).resolve().parent
SITE_ROOT = PACKAGE_DIR.parent
OUTPUT_PATH = SITE_ROOT / "_data" / "related.json"
CACHE_PATH = PACKAGE_DIR / "cache" / "embeddings.json"


def load_config(path: Path) -> dict:
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


def load_vectors(posts, config):
    if not config["weights"].get("semantic"):
        return None
    embedder = Embedder(config["model"], CACHE_PATH, int(config.get("words_per_chunk", 300)))
    vectors = embedder.embed_posts(posts)
    print(f"embeddings: {embedder.computed} computed, {len(posts) - embedder.computed} cached", file=sys.stderr)
    return vectors


def cmd_build(args, config):
    posts = load_posts(SITE_ROOT)
    vectors = load_vectors(posts, config)
    results = recommend(posts, config, vectors)
    data = {
        path: [
            {
                "path": c.post.path,
                "score": round(c.score, 4),
                "reasons": {k: round(v, 4) for k, v in c.reasons.items()},
            }
            for c in candidates
        ]
        for path, candidates in sorted(results.items())
    }
    OUTPUT_PATH.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {len(data)} posts to {OUTPUT_PATH.relative_to(SITE_ROOT).as_posix()}", file=sys.stderr)


def cmd_explain(args, config):
    posts = load_posts(SITE_ROOT)
    matches = [p for p in posts if args.post == p.path or args.post.lower() in p.path.lower()]
    if len(matches) != 1:
        names = "\n  ".join(p.path for p in matches) or "(none)"
        sys.exit(f"'{args.post}' must match exactly one post; matched:\n  {names}")
    target = matches[0]

    vectors = load_vectors(posts, config)
    scorers = build_scorers(posts, config, vectors)
    candidates = score_candidates(target, posts, config, scorers)

    print(f"\n{target.title}\n  topics={target.topics} tags={target.tags}\n")
    names = list(scorers)
    print(f"{'#':>2}  {'score':>6}  tier  " + "  ".join(f"{n[:8]:>8}" for n in names) + "  title")
    for i, c in enumerate(candidates[: args.top], 1):
        marker = "*" if c.pinned else " "
        cols = "  ".join(f"{c.reasons[n]:8.3f}" for n in names)
        print(f"{i:>2}{marker} {c.score:6.3f}  {c.tier:>4}  {cols}  {c.post.title}  {c.post.topics}")


def main(argv=None):
    parser = argparse.ArgumentParser(prog="python -m recommender")
    parser.add_argument("--config", type=Path, default=PACKAGE_DIR / "config.yml")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("build", help="write _data/related.json")
    explain = sub.add_parser("explain", help="show the ranked candidates and per-scorer breakdown for one post")
    explain.add_argument("post", help="post path or a unique fragment of its filename")
    explain.add_argument("--top", type=int, default=10)
    args = parser.parse_args(argv)

    config = load_config(args.config)
    {"build": cmd_build, "explain": cmd_explain}[args.command](args, config)


if __name__ == "__main__":
    main()
