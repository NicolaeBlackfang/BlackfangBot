package com.example.antibot.config;

/** Central place for every default value written to config/antibot.json. */
public final class ConfigDefaults {
	public static final boolean ENABLED = true;
	public static final int MAX_JOINS_PER_IP_PER_MINUTE = 3;
	public static final int MAX_PENDING_VERIFICATIONS = 5;
	public static final int VERIFICATION_STEP_TIMEOUT_SECONDS = 30;
	public static final int STAND_STILL_SECONDS = 5;
	public static final int WALK_DISTANCE_BLOCKS = 4;
	public static final int SNEAK_TOGGLE_COUNT = 3;
	public static final int MAX_FAILED_ATTEMPTS = 3;
	public static final int TEMP_BAN_MINUTES = 10;

	/**
	 * Allow-list regex: a name is accepted only when it fully matches.
	 * Minecraft names are 3-16 characters; this permits letters, digits and
	 * underscores in that range.
	 */
	public static final String NAME_FILTER_REGEX = "^[A-Za-z0-9_]{3,16}$";

	public static final boolean WHITELIST_ENABLED = true;
	public static final boolean LOG_BLOCKED_JOINS = true;

	/** Privacy switch: when false, IPs are replaced with &lt;hidden&gt; in logs. */
	public static final boolean LOG_IP_ADDRESSES = true;

	// Additive score-based detection settings. Existing keys above keep their
	// meanings; these are written on first run/reload with safe defaults.
	public static final int JOIN_WINDOW_SECONDS = 60;
	public static final int NAME_PATTERN_THRESHOLD = 3;
	public static final int NO_ACTIVITY_TIMEOUT_SECONDS = 45;
	public static final int FAST_RECONNECT_THRESHOLD = 3;
	public static final int FAST_RECONNECT_WINDOW_SECONDS = 60;
	public static final boolean DETECTION_LOG_ONLY = true;
	public static final int DETECTION_KICK_SCORE = 3;
	public static final int DETECTION_BAN_SCORE = 5;
	public static final boolean DETECTION_WHITELIST_BYPASS = true;
	public static final int DETECTION_SCAN_INTERVAL_TICKS = 20;

	private ConfigDefaults() {
	}
}
