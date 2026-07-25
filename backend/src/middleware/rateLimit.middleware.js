/**
 * Rate limiter in-memory nhẹ — dùng cho login/setup-admin để chống brute force.
 * Không cần thêm dependency. Không phù hợp cho cụm nhiều instance,
 * nhưng project này single-node nên vừa đủ.
 */

const buckets = new Map(); // key -> { count, resetAt }

function rateLimit({ windowMs = 60_000, max = 10, keyGenerator, message } = {}) {
  const msg = message || 'Bạn thao tác quá nhanh, thử lại sau ít phút.';
  const getKey = keyGenerator || ((req) => `${req.ip}:${req.originalUrl}`);

  return function (req, res, next) {
    const key = getKey(req);
    const now = Date.now();
    const b = buckets.get(key);

    if (!b || b.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (b.count >= max) {
      const retryAfter = Math.ceil((b.resetAt - now) / 1000);
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ error: msg, retryAfter });
    }

    b.count += 1;
    next();
  };
}

// Dọn buckets định kỳ để không rò rỉ bộ nhớ.
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
}, 5 * 60_000).unref();

module.exports = { rateLimit };
