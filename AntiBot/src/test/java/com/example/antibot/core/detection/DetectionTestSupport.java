package com.example.antibot.core.detection;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;

/** Shared fixtures for detector unit tests. */
final class DetectionTestSupport {
	static final long NOW = 1_700_000_000_000L;

	private DetectionTestSupport() {
	}

	static DetectionSettings settings() {
		return settings(3, 60_000L, 3, 45_000L, 3, 60_000L);
	}

	static DetectionSettings settings(int joinMax, long joinWindow, int nameThreshold,
			long noActivityTimeout, int reconnectThreshold, long reconnectWindow) {
		return new DetectionSettings(joinMax, joinWindow, nameThreshold, noActivityTimeout,
				reconnectThreshold, reconnectWindow, true, 3, 5, 10, true);
	}

	/** Clock whose time can be advanced deterministically by tests. */
	static final class MutableClock extends Clock {
		private Instant instant;

		MutableClock(long millis) {
			this.instant = Instant.ofEpochMilli(millis);
		}

		void advance(long millis) {
			instant = instant.plusMillis(millis);
		}

		@Override
		public ZoneId getZone() {
			return ZoneId.of("UTC");
		}

		@Override
		public Clock withZone(ZoneId zone) {
			return this;
		}

		@Override
		public Instant instant() {
			return instant;
		}

		@Override
		public long millis() {
			return instant.toEpochMilli();
		}
	}

	static Duration seconds(long value) {
		return Duration.ofSeconds(value);
	}
}
