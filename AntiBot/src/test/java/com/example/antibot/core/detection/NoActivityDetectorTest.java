package com.example.antibot.core.detection;

import org.junit.jupiter.api.Test;

import static com.example.antibot.core.detection.DetectionTestSupport.NOW;
import static com.example.antibot.core.detection.DetectionTestSupport.settings;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class NoActivityDetectorTest {
	@Test
	void thresholdBoundary_justBeforeClean_exactlyAtTimeoutFlagged() {
		long timeout = settings().noActivityTimeoutMillis();

		assertFalse(NoActivityDetector.evaluate(NOW, NOW, timeout, NOW + timeout - 1).flagged());

		DetectionResult result = NoActivityDetector.evaluate(NOW, NOW, timeout, NOW + timeout);
		assertTrue(result.flagged());
		assertEquals("NO_ACTIVITY", result.detector());
		assertEquals(1, result.score());
	}

	@Test
	void falsePositive_playerWhoMovedOrChattedIsNotFlagged() {
		long timeout = settings().noActivityTimeoutMillis();
		long lastActivity = NOW + 10_000L;

		assertFalse(NoActivityDetector.evaluate(NOW, lastActivity, timeout, NOW + timeout).flagged());
	}

	@Test
	void scoreRisesWithLongerSilence() {
		long timeout = settings().noActivityTimeoutMillis();

		DetectionResult first = NoActivityDetector.evaluate(NOW, NOW, timeout, NOW + timeout);
		DetectionResult third = NoActivityDetector.evaluate(NOW, NOW, timeout, NOW + timeout * 3);

		assertTrue(third.score() > first.score());
		assertTrue(third.reason().contains("no chat or movement"));
	}

	@Test
	void disabledDetectorAlwaysClean() {
		assertFalse(NoActivityDetector.evaluate(NOW, NOW, 0L, NOW + 999_999L).flagged());
	}
}
