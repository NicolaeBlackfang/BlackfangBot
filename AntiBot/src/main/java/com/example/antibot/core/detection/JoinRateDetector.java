package com.example.antibot.core.detection;

import java.util.List;

/** Flags an IP whose join count in the sliding window exceeds the limit. */
public final class JoinRateDetector {
	private JoinRateDetector() {
	}

	public static DetectionResult evaluate(List<Long> joinTimesMillis, int maxJoins,
			long windowMillis, long nowMillis) {
		if (maxJoins <= 0 || windowMillis <= 0) {
			return DetectionResult.CLEAN;
		}

		int count = 0;
		for (long time : joinTimesMillis) {
			if (time >= nowMillis - windowMillis && time <= nowMillis) {
				count++;
			}
		}

		if (count <= maxJoins) {
			return DetectionResult.CLEAN;
		}

		int score = count - maxJoins;
		String reason = "join rate " + count + " in " + (windowMillis / 1000L)
				+ "s (limit " + maxJoins + ")";
		return new DetectionResult("JOIN_RATE", score, reason);
	}
}
