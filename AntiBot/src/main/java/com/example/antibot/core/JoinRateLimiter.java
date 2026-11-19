package com.example.antibot.core;

import java.util.ArrayDeque;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicLong;

/** Sliding-window join limiter, keyed by client IP. Thread-safe. */
public final class JoinRateLimiter {
	private final ConcurrentMap<String, ArrayDeque<Long>> byIp = new ConcurrentHashMap<>();
	private final AtomicLong blocked = new AtomicLong();

	/**
	 * @return true when the join is allowed, false when the IP is over quota.
	 *         Called once per connection from the pre-login mixin (not again at
	 *         JOIN) so a single join consumes exactly one token.
	 */
	public boolean allow(String ip, int maxPerWindow, long windowMillis) {
		if (ip == null || ip.isBlank()) {
			return true; // never lock everyone out because of an unknown address
		}

		long now = System.currentTimeMillis();
		ArrayDeque<Long> timestamps = byIp.computeIfAbsent(ip, key -> new ArrayDeque<>());

		// Synchronise on the per-IP queue: joins from different IPs never block
		// each other, while bursts from one IP are serialised.
		synchronized (timestamps) {
			while (!timestamps.isEmpty() && now - timestamps.peekFirst() > windowMillis) {
				timestamps.pollFirst();
			}

			if (timestamps.size() >= maxPerWindow) {
				blocked.incrementAndGet();
				return false;
			}

			timestamps.addLast(now);
			return true;
		}
	}

	public long blockedCount() {
		return blocked.get();
	}

	public int trackedIps() {
		return byIp.size();
	}

	public void clear() {
		byIp.clear();
	}
}
