package com.example.antibot.core.detection;

import org.junit.jupiter.api.Test;

import java.util.List;

import static com.example.antibot.core.detection.DetectionTestSupport.NOW;
import static com.example.antibot.core.detection.DetectionTestSupport.settings;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FastReconnectDetectorTest {
	@Test
	void thresholdBoundary_twoClean_threeFlagged() {
		DetectionSettings config = settings();
		List<Long> two = List.of(NOW - 4_000L, NOW);
		List<Long> three = List.of(NOW - 8_000L, NOW - 4_000L, NOW);

		assertFalse(FastReconnectDetector.evaluate(two, config.fastReconnectThreshold(),
				config.fastReconnectWindowMillis(), NOW).flagged());

		DetectionResult result = FastReconnectDetector.evaluate(three,
				config.fastReconnectThreshold(), config.fastReconnectWindowMillis(), NOW);
		assertTrue(result.flagged());
		assertEquals("FAST_RECONNECT", result.detector());
		assertEquals(1, result.score());
	}

	@Test
	void falsePositive_normalReconnectPatternIsNotFlagged() {
		DetectionSettings config = settings();
		List<Long> human = List.of(NOW - 300_000L, NOW - 180_000L, NOW - 60_001L);

		assertFalse(FastReconnectDetector.evaluate(human, config.fastReconnectThreshold(),
				config.fastReconnectWindowMillis(), NOW).flagged());
	}

	@Test
	void reconnectsOutsideWindowAreIgnored() {
		DetectionSettings config = settings();
		List<Long> spread = List.of(NOW - 200_000L, NOW - 150_000L, NOW - 100_000L);

		assertFalse(FastReconnectDetector.evaluate(spread, config.fastReconnectThreshold(),
				config.fastReconnectWindowMillis(), NOW).flagged());
	}

	@Test
	void disabledDetectorAlwaysClean() {
		assertFalse(FastReconnectDetector.evaluate(List.of(NOW, NOW, NOW), 0, 60_000L, NOW).flagged());
	}
}
