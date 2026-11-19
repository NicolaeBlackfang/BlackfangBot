package com.example.antibot.core.detection;

import java.time.Clock;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * In-memory observation window for the heuristic detectors. It deliberately
 * uses only clocks and strings so the detectors can be unit tested without a
 * Minecraft server.
 */
public final class DetectionTracker {
	private static final int RECENT_NAME_LIMIT = 32;

	private final Clock clock;
	private final Map<String, ArrayDeque<Long>> joinsByIp = new ConcurrentHashMap<>();
	private final Map<String, ArrayDeque<Long>> reconnectsByIp = new ConcurrentHashMap<>();
	private final Map<String, Long> lastDisconnectByIp = new ConcurrentHashMap<>();
	private final Map<String, ConnectionSample> samples = new ConcurrentHashMap<>();
	private final List<String> recentNames = Collections.synchronizedList(new ArrayList<>());

	public DetectionTracker() {
		this(Clock.systemUTC());
	}

	public DetectionTracker(Clock clock) {
		this.clock = clock;
	}

	public void noteJoin(String name, String ip, DetectionSettings settings) {
		long now = clock.millis();
		String key = key(name);

		if (ip != null && !ip.isBlank()) {
			append(joinsByIp.computeIfAbsent(ip, ignored -> new ArrayDeque<>()), now);

			Long left = lastDisconnectByIp.remove(ip);
			if (left != null && now - left <= settings.fastReconnectWindowMillis()) {
				append(reconnectsByIp.computeIfAbsent(ip, ignored -> new ArrayDeque<>()), now);
			}
		}

		samples.put(key, new ConnectionSample(name == null ? "-" : name, ip, now));
		synchronized (recentNames) {
			recentNames.add(name == null ? "-" : name);
			while (recentNames.size() > RECENT_NAME_LIMIT) {
				recentNames.remove(0);
			}
		}

		prune(now, settings);
	}

	public void noteDisconnect(String name, String ip) {
		if (ip != null && !ip.isBlank()) {
			lastDisconnectByIp.put(ip, clock.millis());
		}
		samples.remove(key(name));
	}

	public void noteChat(String name) {
		activity(key(name));
	}

	public void noteMovement(String name) {
		activity(key(name));
	}

	public DetectionResult evaluateJoin(String name, String ip, DetectionSettings settings) {
		long now = clock.millis();
		List<DetectionResult> flagged = new ArrayList<>();

		flagged.add(JoinRateDetector.evaluate(snapshot(joinsByIp.get(ip)),
				settings.joinRateMax(), settings.joinWindowMillis(), now));
		flagged.add(NameSequenceDetector.evaluate(
				NameSequenceDetector.last(new ArrayList<>(recentNames), RECENT_NAME_LIMIT),
				settings.namePatternThreshold()));
		flagged.add(FastReconnectDetector.evaluate(snapshot(reconnectsByIp.get(ip)),
				settings.fastReconnectThreshold(), settings.fastReconnectWindowMillis(), now));

		return combine(flagged);
	}

	public List<FlaggedSample> scanNoActivity(DetectionSettings settings) {
		long now = clock.millis();
		List<FlaggedSample> flagged = new ArrayList<>();

		for (ConnectionSample sample : samples.values()) {
			DetectionResult result = NoActivityDetector.evaluate(sample.joinedAt,
					sample.lastActivity.get(), settings.noActivityTimeoutMillis(), now);
			if (result.flagged()) {
				flagged.add(new FlaggedSample(
						new SampleView(sample.name, sample.ip), result));
			}
		}

		return flagged;
	}

	/** Removes the sample for a player so a handled flag is not repeated. */
	public void clearSample(String name) {
		samples.remove(key(name));
	}

	public int trackedConnections() {
		return samples.size();
	}

	private void activity(String key) {
		ConnectionSample sample = samples.get(key);
		if (sample != null) {
			sample.lastActivity.set(clock.millis());
		}
	}

	private static void append(ArrayDeque<Long> queue, long time) {
		synchronized (queue) {
			queue.addLast(time);
		}
	}

	private static List<Long> snapshot(ArrayDeque<Long> queue) {
		if (queue == null) {
			return List.of();
		}
		synchronized (queue) {
			return new ArrayList<>(queue);
		}
	}

	private void prune(long now, DetectionSettings settings) {
		long sampleRetention = Math.max(settings.joinWindowMillis() * 2L,
				Math.max(settings.fastReconnectWindowMillis() * 2L,
						settings.noActivityTimeoutMillis() * 6L));
		for (Map.Entry<String, ArrayDeque<Long>> entry : joinsByIp.entrySet()) {
			pruneQueue(entry.getValue(), now, settings.joinWindowMillis() * 2L);
		}
		for (Map.Entry<String, ArrayDeque<Long>> entry : reconnectsByIp.entrySet()) {
			pruneQueue(entry.getValue(), now, settings.fastReconnectWindowMillis() * 2L);
		}
		samples.entrySet().removeIf(entry -> now - entry.getValue().joinedAt > sampleRetention);
	}

	private static void pruneQueue(ArrayDeque<Long> queue, long now, long window) {
		synchronized (queue) {
			while (!queue.isEmpty() && queue.peekFirst() < now - window) {
				queue.removeFirst();
			}
		}
	}

	private static DetectionResult combine(List<DetectionResult> results) {
		List<DetectionResult> flagged = new ArrayList<>();
		for (DetectionResult result : results) {
			if (result.flagged()) {
				flagged.add(result);
			}
		}

		if (flagged.isEmpty()) {
			return DetectionResult.CLEAN;
		}
		if (flagged.size() == 1) {
			return flagged.get(0);
		}

		int score = 0;
		StringBuilder reason = new StringBuilder();
		for (DetectionResult result : flagged) {
			score += result.score();
			if (reason.length() > 0) {
				reason.append("; ");
			}
			reason.append(result.detector()).append(": ").append(result.reason());
		}
		return new DetectionResult("MULTI", score, reason.toString());
	}

	private static String key(String name) {
		return name == null ? "" : name.toLowerCase(Locale.ROOT);
	}

	private static final class ConnectionSample {
		private final String name;
		private final String ip;
		private final long joinedAt;
		private final AtomicLong lastActivity;

		private ConnectionSample(String name, String ip, long joinedAt) {
			this.name = name;
			this.ip = ip;
			this.joinedAt = joinedAt;
			this.lastActivity = new AtomicLong(joinedAt);
		}
	}

	/** Returns a mutable copy used by the server adapter for no-activity scans. */
	public List<SampleView> samples() {
		List<SampleView> out = new LinkedList<>();
		for (ConnectionSample sample : samples.values()) {
			out.add(new SampleView(sample.name, sample.ip));
		}
		return out;
	}

	/** Read-only view of a tracked connection. */
	public record SampleView(String name, String ip) {
	}

	/** A flagged connection paired with the detector result that flagged it. */
	public record FlaggedSample(SampleView sample, DetectionResult result) {
	}
}
