package com.example.antibot.core.detection;

import org.junit.jupiter.api.Test;

import java.util.List;

import static com.example.antibot.core.detection.DetectionTestSupport.NOW;
import static com.example.antibot.core.detection.DetectionTestSupport.settings;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JoinRateDetectorTest {
	@Test
	void thresholdBoundary_atLimitIsClean_oneOverIsFlagged() {
		DetectionSettings config = settings();
		List<Long> atLimit = List.of(NOW - 3_000L, NOW - 2_000L, NOW - 1_000L);
		List<Long> overLimit = List.of(NOW - 3_000L, NOW - 2_000L, NOW - 1_000L, NOW);

		assertFalse(JoinRateDetector.evaluate(atLimit, config.joinRateMax(),
				config.joinWindowMillis(), NOW).flagged());

		DetectionResult result = JoinRateDetector.evaluate(overLimit, config.joinRateMax(),
				config.joinWindowMillis(), NOW);
		assertTrue(result.flagged());
		assertEquals("JOIN_RATE", result.detector());
		assertEquals(1, result.score());
		assertTrue(result.reason().contains("limit 3"));
	}

	@Test
	void falsePositive_normalPlayerJoinsAreNotFlagged() {
		DetectionSettings config = settings();
		List<Long> human = List.of(NOW - 120_000L, NOW - 90_000L, NOW - 60_001L);

		assertFalse(JoinRateDetector.evaluate(human, config.joinRateMax(),
				config.joinWindowMillis(), NOW).flagged());
	}

	@Test
	void joinsOutsideWindowAreIgnored() {
		DetectionSettings config = settings();
		List<Long> oldJoins = List.of(NOW - 120_000L, NOW - 119_000L, NOW - 118_000L, NOW - 117_000L);

		assertFalse(JoinRateDetector.evaluate(oldJoins, config.joinRateMax(),
				config.joinWindowMillis(), NOW).flagged());
	}

	@Test
	void disabledDetectorAlwaysClean() {
		assertFalse(JoinRateDetector.evaluate(List.of(NOW, NOW, NOW), 0, 60_000L, NOW).flagged());
	}
}
