"""Post embeddings via a local sentence-transformers model, cached by content hash."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np

from .corpus import Post


def _chunks(text: str, words_per_chunk: int) -> list[str]:
    words = text.split()
    if not words:
        return [""]
    return [" ".join(words[i:i + words_per_chunk]) for i in range(0, len(words), words_per_chunk)]


def _cache_key(model_name: str, words_per_chunk: int, text: str) -> str:
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    return f"{model_name}:{words_per_chunk}:{digest}"


class Embedder:
    def __init__(self, model_name: str, cache_path: Path, words_per_chunk: int = 300):
        self.model_name = model_name
        self.cache_path = cache_path
        self.words_per_chunk = words_per_chunk
        self._model = None
        self.computed = 0
        self._cache: dict[str, list[float]] = {}
        if cache_path.exists():
            self._cache = json.loads(cache_path.read_text(encoding="utf-8"))

    def _load_model(self):
        if self._model is None:
            from sentence_transformers import SentenceTransformer

            self._model = SentenceTransformer(self.model_name)
        return self._model

    def _embed_text(self, text: str) -> np.ndarray:
        model = self._load_model()
        chunk_vectors = model.encode(
            _chunks(text, self.words_per_chunk),
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        vector = np.asarray(chunk_vectors).mean(axis=0)
        return vector / (np.linalg.norm(vector) or 1.0)

    def embed_posts(self, posts: list[Post]) -> dict[str, np.ndarray]:
        """Return {post.path: unit vector}; rewrites the cache to hold only current posts."""
        fresh_cache: dict[str, list[float]] = {}
        vectors: dict[str, np.ndarray] = {}
        computed = 0
        for post in posts:
            key = _cache_key(self.model_name, self.words_per_chunk, post.embedding_text)
            if key in self._cache:
                vector = np.asarray(self._cache[key], dtype=np.float32)
            else:
                vector = self._embed_text(post.embedding_text).astype(np.float32)
                computed += 1
            fresh_cache[key] = [round(float(x), 6) for x in vector]
            vectors[post.path] = vector

        self._cache = fresh_cache
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        self.cache_path.write_text(json.dumps(fresh_cache), encoding="utf-8")
        self.computed = computed
        return vectors
