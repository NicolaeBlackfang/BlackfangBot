package com.example.antibot.core;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicLong;

/** Tracks verification state per connection plus global security counters. */
public final class ConnectionTracker {
	public enum State {
		PENDING, VERIFIED, FAILED
	}

	private final ConcurrentMap<UUID, State> sessions = new ConcurrentHashMap<>();
	private final AtomicLong blockedJoins = new AtomicLong();
	private final AtomicLong failedChallenges = new AtomicLong();
	private final AtomicLong bansIssued = new AtomicLong();
	private final AtomicLong timeouts = new AtomicLong();

	public void begin(UUID uuid) {
		if (uuid != null) {
			sessions.put(uuid, State.PENDING);
		}
	}

	public void verify(UUID uuid) {
		if (uuid != null) {
			sessions.put(uuid, State.VERIFIED);
		}
	}

	public void fail(UUID uuid) {
		if (uuid != null) {
			sessions.put(uuid, State.FAILED);
		}
	}

	public void remove(UUID uuid) {
		if (uuid != null) {
			sessions.remove(uuid);
		}
	}

	public State state(UUID uuid) {
		return uuid == null ? null : sessions.get(uuid);
	}

	public boolean isPending(UUID uuid) {
		return state(uuid) == State.PENDING;
	}

	public boolean isVerified(UUID uuid) {
		return state(uuid) == State.VERIFIED;
	}

	public int pendingCount() {
		return (int) sessions.values().stream().filter(s -> s == State.PENDING).count();
	}

	public int sessionCount() {
		return sessions.size();
	}

	public AtomicLong blockedJoins() {
		return blockedJoins;
	}

	public AtomicLong failedChallenges() {
		return failedChallenges;
	}

	public AtomicLong bansIssued() {
		return bansIssued;
	}

	public AtomicLong timeouts() {
		return timeouts;
	}
}
