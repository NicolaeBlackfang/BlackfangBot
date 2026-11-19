package com.example.antibot.core.detection;

/** Immutable snapshot of the heuristic settings, safe to pass to pure logic. */
public record DetectionSettings(
		int joinRateMax,
		long joinWindowMillis,
		int namePatternThreshold,
		long noActivityTimeoutMillis,
		int fastReconnectThreshold,
		long fastReconnectWindowMillis,
		boolean logOnly,
		int kickScore,
		int banScore,
		int tempBanMinutes,
		boolean whitelistBypass) {
}
