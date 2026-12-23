"""Layered TTL/LRU cache supporting optional Redis with safe in-memory fallback.

Never raises on cache failures — cache outages degrade cleanly to cache misses.
"""

from __future__ import annotations

from collections import OrderedDict
import json
import logging
import threading
import time
from typing import Any, Optional

from ..config import CACHE_MAX_ITEMS, CACHE_TTL_SECONDS, REDIS_URL

logger = logging.getLogger("medstash.cache")


class InMemoryLRUTTLCache:
    """Thread-safe bounded LRU cache with per-key TTL expiration."""

    def __init__(self, max_items: int = CACHE_MAX_ITEMS) -> None:
        self._max_items = max(1, max_items)
        self._store: OrderedDict[str, tuple[float, Any]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: str) -> Optional[Any]:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            expires_at, value = entry
            if expires_at <= now:
                self._store.pop(key, None)
                return None
            self._store.move_to_end(key)
            return value

    def set(self, key: str, value: Any, ttl_seconds: int = CACHE_TTL_SECONDS) -> None:
        if ttl_seconds <= 0:
            return
        expires_at = time.monotonic() + ttl_seconds
        with self._lock:
            if key in self._store:
                self._store.move_to_end(key)
            self._store[key] = (expires_at, value)
            while len(self._store) > self._max_items:
                self._store.popitem(last=False)

    def delete(self, key: str) -> None:
        with self._lock:
            self._store.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()

    def size(self) -> int:
        now = time.monotonic()
        with self._lock:
            expired = [k for k, (exp, _) in self._store.items() if exp <= now]
            for k in expired:
                self._store.pop(k, None)
            return len(self._store)


class LayeredCache:
    """Uses Redis if REDIS_URL is configured and `redis` package is available; else LRU memory cache."""

    def __init__(
        self,
        redis_url: Optional[str] = REDIS_URL,
        max_items: int = CACHE_MAX_ITEMS,
    ) -> None:
        self._memory = InMemoryLRUTTLCache(max_items=max_items)
        self._redis: Any = None
        self._redis_disabled_until: float = 0.0
        self._redis_lock = threading.Lock()

        if redis_url:
            try:
                import redis  # type: ignore[import-not-found]

                self._redis = redis.Redis.from_url(
                    redis_url,
                    socket_timeout=1.0,
                    socket_connect_timeout=1.0,
                    decode_responses=True,
                )
            except Exception as exc:
                logger.warning("Redis client unavailable (%s); falling back to in-memory LRU cache.", type(exc).__name__)
                self._redis = None

    @property
    def backend_name(self) -> str:
        if self._redis is not None and time.monotonic() >= self._redis_disabled_until:
            return "redis"
        return "memory"

    def _redis_ready(self) -> bool:
        return self._redis is not None and time.monotonic() >= self._redis_disabled_until

    def _trip_redis_backoff(self, exc: Exception) -> None:
        with self._redis_lock:
            self._redis_disabled_until = time.monotonic() + 30.0
        logger.warning("Redis cache operation failed (%s); using in-memory fallback for 30s.", type(exc).__name__)

    def get(self, key: str) -> Optional[Any]:
        if self._redis_ready():
            try:
                raw = self._redis.get(key)
                if raw is not None:
                    return json.loads(raw)
            except Exception as exc:
                self._trip_redis_backoff(exc)
        return self._memory.get(key)

    def set(self, key: str, value: Any, ttl_seconds: int = CACHE_TTL_SECONDS) -> None:
        if ttl_seconds <= 0:
            return
        self._memory.set(key, value, ttl_seconds=ttl_seconds)
        if self._redis_ready():
            try:
                serialized = json.dumps(value)
                self._redis.setex(key, ttl_seconds, serialized)
            except Exception as exc:
                self._trip_redis_backoff(exc)

    def delete(self, key: str) -> None:
        self._memory.delete(key)
        if self._redis_ready():
            try:
                self._redis.delete(key)
            except Exception as exc:
                self._trip_redis_backoff(exc)

    def clear_memory(self) -> None:
        self._memory.clear()

    def close(self) -> None:
        if self._redis is not None:
            try:
                close_fn = getattr(self._redis, "close", None)
                if callable(close_fn):
                    close_fn()
            except Exception:
                pass
            self._redis = None
        self._memory.clear()


cache = LayeredCache()
