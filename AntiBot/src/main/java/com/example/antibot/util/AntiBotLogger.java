package com.example.antibot.util;

import com.example.antibot.config.AntiBotConfig;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** Thin SLF4J wrapper that can hide IPs when logIpAddresses=false. */
public final class AntiBotLogger {
	private static final Logger LOG = LoggerFactory.getLogger("AntiBot");

	private AntiBotLogger() {
	}

	public static void info(String message, Object... args) {
		LOG.info(message, args);
	}

	public static void warn(String message, Object... args) {
		LOG.warn(message, args);
	}

	public static void error(String message, Throwable throwable) {
		LOG.error(message, throwable);
	}

	public static String ip(String ip) {
		return AntiBotConfig.get().logIpAddresses ? ip : "<hidden>";
	}

	/** Logs a security event with timestamp, player name and optional IP. */
	public static void security(String event, String name, String ip) {
		LOG.info("[{}] {} | player={} | ip={}", TimeUtil.format(TimeUtil.now()), event,
				name == null ? "-" : name, ip(ip));
	}
}
