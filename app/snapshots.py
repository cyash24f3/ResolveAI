"""Short-lived, server-side SQLite snapshots on a dedicated persistent Redis service."""

import hashlib
import hmac
import secrets
import time
import zlib
from contextlib import closing, contextmanager
from urllib.parse import urlsplit

from fastapi import HTTPException

from .database import connect

PREFIX = "resolveai:{guests}:v1:"
MAX_DB = 1024 * 1024
MAX_VALUE = 256 * 1024

# One atomic publish even when two application containers overlap during rollout.
# The authenticated snapshot prefix is also its compare-and-swap version.
PUBLISH = """
local old = redis.call('GET', KEYS[1])
if ARGV[1] == '' then
    if old then return 0 end
    redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', ARGV[2])
    if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[4]) then return -1 end
    redis.call('ZADD', KEYS[2], ARGV[3], KEYS[1])
    redis.call('EXPIRE', KEYS[2], 3660)
elseif not old or string.sub(old, 1, 32) ~= ARGV[1] then
    return 0
end
redis.call('SET', KEYS[1], ARGV[5], 'EXAT', ARGV[3])
return 1
"""


def configure(url, capacity):
    if url is None:
        return None
    from redis import Redis
    from redis.backoff import NoBackoff
    from redis.retry import Retry

    address = urlsplit(url)
    if (
        address.scheme != "rediss"
        or not address.hostname
        or not address.password
        or address.query
        or address.fragment
        or address.path not in ("", "/", "/0")
    ):
        raise RuntimeError("A dedicated TLS Redis URL is required")
    client = Redis.from_url(
        url,
        ssl_cert_reqs="required",
        ssl_check_hostname=True,
        socket_connect_timeout=3,
        socket_timeout=4,
        max_connections=24,
        retry=Retry(NoBackoff(), 0),
    )
    return Snapshots(client, capacity)


def encode(token, db):
    data = db.serialize()
    compressed = zlib.compress(data, 3)
    if len(data) > MAX_DB or len(compressed) + 32 > MAX_VALUE:
        raise HTTPException(507, "Guest storage limit reached.")
    return hmac.digest(token.encode(), compressed, "sha256") + compressed


def decode(token, blob):
    signature = hmac.digest(token.encode(), blob[32:], "sha256")
    if len(blob) > MAX_VALUE or not hmac.compare_digest(signature, blob[:32]):
        raise HTTPException(503, "Guest data unavailable.")
    stream = zlib.decompressobj()
    data = stream.decompress(blob[32:], MAX_DB + 1)
    if not stream.eof or len(data) > MAX_DB or stream.unused_data:
        raise HTTPException(503, "Guest data unavailable.")
    return data


class Snapshots:
    def __init__(self, client, capacity):
        self.client = client
        self.capacity = capacity

    def check(self):
        # Refuse a rollout when the endpoint can read but cannot commit our writes.
        name = PREFIX + "probe:" + secrets.token_hex(16)
        now = int(time.time())
        sample = secrets.token_bytes(48)
        result = self.client.eval(PUBLISH, 2, name, name + ":leases", b"", now, now + 60, 1, sample)
        if result != 1 or self.client.get(name) != sample:
            raise RuntimeError("Guest storage verification failed")
        self.client.delete(name, name + ":leases")

    def exists(self, key):
        return bool(self.client.exists(PREFIX + key))

    @contextmanager
    def database(self, token, probe, create):
        key = PREFIX + hashlib.sha256(token.encode()).hexdigest()
        expires = int(token[:10])
        with closing(connect(":memory:")) as db:
            if create:
                with closing(connect(probe)) as seed:
                    seed.backup(db)
                previous = b""
            else:
                blob = self.client.get(key)
                if blob is None:
                    raise HTTPException(401, "Guest session expired. Reload to start again.")
                db.deserialize(decode(token, blob))
                previous = blob[:32]
            yield db
            if not db.total_changes and not create:
                return
            now = int(time.time())
            if expires <= now:
                raise HTTPException(401, "Guest session expired. Reload to start again.")
            result = self.client.eval(
                PUBLISH,
                2,
                key,
                PREFIX + "leases",
                previous,
                now,
                expires,
                self.capacity,
                encode(token, db),
            )
            if result == -1:
                raise HTTPException(503, "Guest capacity reached. Try again later.")
            if result != 1:
                raise HTTPException(409, "Guest data changed. Reload the inbox.")
