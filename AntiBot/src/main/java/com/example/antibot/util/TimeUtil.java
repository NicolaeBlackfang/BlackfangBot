package com.example.antibot.util;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

/** Time helpers used by logging and expiry checks. */
public final class TimeUtil {
	private static final DateTimeFormatter FORMATTER =
			DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss").withZone(ZoneId.systemDefault());

	private TimeUtil() {
	}

	public static long now() {
		return System.currentTimeMillis();
	}

	public static String format(long epochMillis) {
		if (epochMillis <= 0) {
			return "never";
		}

		return FORMATTER.format(Instant.ofEpochMilli(epochMillis));
	}

	public static String remaining(long epochMillis) {
		long seconds = Math.max(0, (epochMillis - now()) / 1000L);
		return seconds + "s";
	}
}
