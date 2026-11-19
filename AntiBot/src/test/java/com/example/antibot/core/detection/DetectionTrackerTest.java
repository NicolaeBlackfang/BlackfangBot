package com.example.antibot.core.detection;

import org.junit.jupiter.api.Test;

import java.util.List;

import static com.example.antibot.core.detection.DetectionTestSupport.NOW;
import static com.example.antibot.core.detection.DetectionTestSupport.MutableClock;
import static com.example.antibot.core.detection.DetectionTestSupport.settings;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DetectionTrackerTest {
	@Test
	void repeatedJoinsFromOneIpProduceJoinRateScore() {
		MutableClock clock = new MutableClock(NOW);
		DetectionTracker tracker = new DetectionTracker(clock);
		DetectionSettings config = settings();

		tracker.noteJoin("Alice", "192.0.2.1", config);
		tracker.noteJoin("Bob", "192.0.2.1", config);
		tracker.noteJoin("Carol", "192.0.2.1", config);

		assertFalse(tracker.evaluateJoin("Dave", "192.0.2.1", config).flagged());

		tracker.noteJoin("Dave", "192.0.2.1", config);
		DetectionResult result = tracker.evaluateJoin("Eve", "192.0.2.1", config);

		assertTrue(result.flagged());
		assertEquals("JOIN_RATE", result.detector());
		assertEquals(1, result.score());
	}

	@Test
	void noActivityScanPairsSampleWithItsResult() {
		MutableClock clock = new MutableClock(NOW);
		DetectionTracker tracker = new DetectionTracker(clock);
		DetectionSettings config = settings();

		tracker.noteJoin("SilentPlayer", "192.0.2.2", config);
		clock.advance(config.noActivityTimeoutMillis());

		List<DetectionTracker.FlaggedSample> flagged = tracker.scanNoActivity(config);
		assertEquals(1, flagged.size());
		assertEquals("SilentPlayer", flagged.get(0).sample().name());
		assertEquals("NO_ACTIVITY", flagged.get(0).result().detector());
	}

	@Test
	void activityClearsNoActivityFlag() {
		MutableClock clock = new MutableClock(NOW);
		DetectionTracker tracker = new DetectionTracker(clock);
		DetectionSettings config = settings();

		tracker.noteJoin("ActivePlayer", "192.0.2.3", config);
		clock.advance(config.noActivityTimeoutMillis() + 1);
		tracker.noteMovement("ActivePlayer");
		clock.advance(config.noActivityTimeoutMillis());

		assertTrue(tracker.scanNoActivity(config).isEmpty());
	}

	@Test
	void disconnectThenFastReconnectsAreTracked() {
		MutableClock clock = new MutableClock(NOW);
		DetectionTracker tracker = new DetectionTracker(clock);
		DetectionSettings config = settings();

		tracker.noteJoin("Bot", "192.0.2.4", config);
		tracker.noteDisconnect("Bot", "192.0.2.4");
		tracker.noteJoin("Bot", "192.0.2.4", config);
		clock.advance(1_000L);
		tracker.noteJoin("Bot", "192.0.2.4", config);
		clock.advance(1_000L);
		tracker.noteJoin("Bot", "192.0.2.4", config);

		DetectionResult result = tracker.evaluateJoin("Bot", "192.0.2.4", config);
		assertTrue(result.flagged());
		assertTrue(result.reason().contains("FAST_RECONNECT") || "MULTI".equals(result.detector()));
	}
}
