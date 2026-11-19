package com.example.antibot.core.detection;

import org.junit.jupiter.api.Test;

import java.util.List;

import static com.example.antibot.core.detection.DetectionTestSupport.settings;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class NameSequenceDetectorTest {
	@Test
	void thresholdBoundary_twoRepeatsClean_threeRepeatsFlagged() {
		int threshold = settings().namePatternThreshold();

		assertFalse(NameSequenceDetector.evaluate(List.of("Clone", "Clone"), threshold).flagged());

		DetectionResult result = NameSequenceDetector.evaluate(
				List.of("Clone", "Clone", "Clone"), threshold);
		assertTrue(result.flagged());
		assertEquals("NAME_REPEAT", result.detector());
		assertEquals(1, result.score());
		assertTrue(result.reason().contains("threshold 3"));
	}

	@Test
	void sequentialNamesAreFlagged() {
		DetectionResult result = NameSequenceDetector.evaluate(
				List.of("Bot1", "Bot2", "Bot3"), settings().namePatternThreshold());

		assertTrue(result.flagged());
		assertEquals("NAME_SEQUENCE", result.detector());
		assertTrue(result.reason().toLowerCase().contains("bot1"));
		assertTrue(result.reason().toLowerCase().contains("bot3"));
	}

	@Test
	void falsePositive_distinctHumanNamesAreNotFlagged() {
		List<String> humans = List.of("Alex", "Builder_42", "CreeperFan", "Notch", "Steve");

		assertFalse(NameSequenceDetector.evaluate(humans, settings().namePatternThreshold()).flagged());
	}

	@Test
	void numberedNamesWithGapsDoNotFormASequence() {
		List<String> gaps = List.of("Bot1", "Bot3", "Bot7");

		assertFalse(NameSequenceDetector.evaluate(gaps, settings().namePatternThreshold()).flagged());
	}
}
