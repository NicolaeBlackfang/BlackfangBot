package com.example.antibot.core.detection;

import java.util.List;

/** Flags repeated reconnects from the same IP inside a short window. */
public final class FastReconnectDetector {
	private FastReconnectDetector() {
	}

	public static DetectionResult evaluate(List<Long> reconnectTimesMillis, int threshold,
			long windowMillis, long nowMillis) {
		if (threshold <= 0 || windowMillis <= 0) {
			return DetectionResult.CLEAN;
		}

		int count = 0;
		for (long time : reconnectTimesMillis) {
			if (time >= nowMillis - windowMillis && time <= nowMillis) {
				count++;
			}
		}

		if (count < threshold) {
			return DetectionResult.CLEAN;
		}

		int score = count - threshold + 1;
		String reason = "fast reconnects " + count + " in " + (windowMillis / 1000L)
				+ "s (threshold " + threshold + ")";
		return new DetectionResult("FAST_RECONNECT", score, reason);
	}
}
