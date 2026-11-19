package com.example.antibot.core.detection;

/** Flags a connection that has sent neither chat nor movement for too long. */
public final class NoActivityDetector {
	private NoActivityDetector() {
	}

	public static DetectionResult evaluate(long joinTimeMillis, long lastActivityMillis,
			long timeoutMillis, long nowMillis) {
		if (timeoutMillis <= 0 || nowMillis - joinTimeMillis < timeoutMillis) {
			return DetectionResult.CLEAN;
		}

		// A real player sends at least one movement or chat packet soon after
		// joining. If the last observed activity is still the join itself, the
		// connection is considered silent.
		if (lastActivityMillis > joinTimeMillis) {
			return DetectionResult.CLEAN;
		}

		int score = Math.max(1, (int) ((nowMillis - joinTimeMillis) / timeoutMillis));
		String reason = "no chat or movement for " + ((nowMillis - joinTimeMillis) / 1000L)
				+ "s since join (threshold " + (timeoutMillis / 1000L) + "s)";
		return new DetectionResult("NO_ACTIVITY", score, reason);
	}
}
