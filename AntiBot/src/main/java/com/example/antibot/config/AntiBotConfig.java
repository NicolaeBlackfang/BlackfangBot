package com.example.antibot.config;

import com.example.antibot.util.JsonFiles;
import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.fabricmc.loader.api.FabricLoader;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/**
 * Config stored at config/antibot.json. Defaults are written on first run and
 * every value is validated on load; an invalid value is replaced by its default
 * with a warning instead of crashing the server.
 */
public final class AntiBotConfig {
	private static final Logger LOGGER = LoggerFactory.getLogger("AntiBot");
	private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
	private static AntiBotConfig instance;

	public boolean enabled = ConfigDefaults.ENABLED;
	public int maxJoinsPerIpPerMinute = ConfigDefaults.MAX_JOINS_PER_IP_PER_MINUTE;
	public int maxPendingVerifications = ConfigDefaults.MAX_PENDING_VERIFICATIONS;
	public int verificationStepTimeoutSeconds = ConfigDefaults.VERIFICATION_STEP_TIMEOUT_SECONDS;
	public int standStillSeconds = ConfigDefaults.STAND_STILL_SECONDS;
	public int walkDistanceBlocks = ConfigDefaults.WALK_DISTANCE_BLOCKS;
	public int sneakToggleCount = ConfigDefaults.SNEAK_TOGGLE_COUNT;
	public int maxFailedAttempts = ConfigDefaults.MAX_FAILED_ATTEMPTS;
	public int tempBanMinutes = ConfigDefaults.TEMP_BAN_MINUTES;
	public String nameFilterRegex = ConfigDefaults.NAME_FILTER_REGEX;
	public boolean whitelistEnabled = ConfigDefaults.WHITELIST_ENABLED;
	public boolean logBlockedJoins = ConfigDefaults.LOG_BLOCKED_JOINS;
	public boolean logIpAddresses = ConfigDefaults.LOG_IP_ADDRESSES;

	// Additive heuristic-detection settings. All are safe by default: log only,
	// whitelist bypass on, and thresholds above normal player behavior.
	public int joinWindowSeconds = ConfigDefaults.JOIN_WINDOW_SECONDS;
	public int namePatternThreshold = ConfigDefaults.NAME_PATTERN_THRESHOLD;
	public int noActivityTimeoutSeconds = ConfigDefaults.NO_ACTIVITY_TIMEOUT_SECONDS;
	public int fastReconnectThreshold = ConfigDefaults.FAST_RECONNECT_THRESHOLD;
	public int fastReconnectWindowSeconds = ConfigDefaults.FAST_RECONNECT_WINDOW_SECONDS;
	public boolean detectionLogOnly = ConfigDefaults.DETECTION_LOG_ONLY;
	public int detectionKickScore = ConfigDefaults.DETECTION_KICK_SCORE;
	public int detectionBanScore = ConfigDefaults.DETECTION_BAN_SCORE;
	public boolean detectionWhitelistBypass = ConfigDefaults.DETECTION_WHITELIST_BYPASS;
	public int detectionScanIntervalTicks = ConfigDefaults.DETECTION_SCAN_INTERVAL_TICKS;

	private transient Pattern nameFilterPattern;
	private transient Path path;

	public static AntiBotConfig load() {
		Path file = FabricLoader.getInstance().getConfigDir().resolve("antibot.json");
		AntiBotConfig config;

		if (Files.exists(file)) {
			try (Reader reader = Files.newBufferedReader(file, StandardCharsets.UTF_8)) {
				AntiBotConfig parsed = GSON.fromJson(reader, AntiBotConfig.class);
				config = parsed == null ? new AntiBotConfig() : parsed;
			} catch (Exception e) {
				LOGGER.warn("[AntiBot] Could not read config/antibot.json; using defaults", e);
				config = new AntiBotConfig();
			}
		} else {
			config = new AntiBotConfig();
		}

		config.path = file;
		boolean changed = config.validate();

		if (!Files.exists(file) || changed) {
			config.save();
		}

		instance = config;
		return config;
	}

	/** Reload from disk into this instance so active holders stay valid. */
	public void reload() {
		AntiBotConfig fresh = load();
		copyFrom(fresh);
		instance = this;
	}

	private void copyFrom(AntiBotConfig other) {
		this.enabled = other.enabled;
		this.maxJoinsPerIpPerMinute = other.maxJoinsPerIpPerMinute;
		this.maxPendingVerifications = other.maxPendingVerifications;
		this.verificationStepTimeoutSeconds = other.verificationStepTimeoutSeconds;
		this.standStillSeconds = other.standStillSeconds;
		this.walkDistanceBlocks = other.walkDistanceBlocks;
		this.sneakToggleCount = other.sneakToggleCount;
		this.maxFailedAttempts = other.maxFailedAttempts;
		this.tempBanMinutes = other.tempBanMinutes;
		this.nameFilterRegex = other.nameFilterRegex;
		this.nameFilterPattern = other.nameFilterPattern;
		this.whitelistEnabled = other.whitelistEnabled;
		this.logBlockedJoins = other.logBlockedJoins;
		this.logIpAddresses = other.logIpAddresses;
		this.joinWindowSeconds = other.joinWindowSeconds;
		this.namePatternThreshold = other.namePatternThreshold;
		this.noActivityTimeoutSeconds = other.noActivityTimeoutSeconds;
		this.fastReconnectThreshold = other.fastReconnectThreshold;
		this.fastReconnectWindowSeconds = other.fastReconnectWindowSeconds;
		this.detectionLogOnly = other.detectionLogOnly;
		this.detectionKickScore = other.detectionKickScore;
		this.detectionBanScore = other.detectionBanScore;
		this.detectionWhitelistBypass = other.detectionWhitelistBypass;
		this.detectionScanIntervalTicks = other.detectionScanIntervalTicks;
		this.path = other.path;
	}

	/** @return true when at least one value was corrected. */
	private boolean validate() {
		boolean changed = false;

		int joins = checkInt("maxJoinsPerIpPerMinute", maxJoinsPerIpPerMinute, 1,
				ConfigDefaults.MAX_JOINS_PER_IP_PER_MINUTE);
		if (joins != maxJoinsPerIpPerMinute) {
			maxJoinsPerIpPerMinute = joins;
			changed = true;
		}

		int pending = checkInt("maxPendingVerifications", maxPendingVerifications, 1,
				ConfigDefaults.MAX_PENDING_VERIFICATIONS);
		if (pending != maxPendingVerifications) {
			maxPendingVerifications = pending;
			changed = true;
		}

		int timeout = checkInt("verificationStepTimeoutSeconds", verificationStepTimeoutSeconds, 1,
				ConfigDefaults.VERIFICATION_STEP_TIMEOUT_SECONDS);
		if (timeout != verificationStepTimeoutSeconds) {
			verificationStepTimeoutSeconds = timeout;
			changed = true;
		}

		int stand = checkInt("standStillSeconds", standStillSeconds, 1,
				ConfigDefaults.STAND_STILL_SECONDS);
		if (stand != standStillSeconds) {
			standStillSeconds = stand;
			changed = true;
		}

		int walk = checkInt("walkDistanceBlocks", walkDistanceBlocks, 1,
				ConfigDefaults.WALK_DISTANCE_BLOCKS);
		if (walk != walkDistanceBlocks) {
			walkDistanceBlocks = walk;
			changed = true;
		}

		int sneak = checkInt("sneakToggleCount", sneakToggleCount, 1,
				ConfigDefaults.SNEAK_TOGGLE_COUNT);
		if (sneak != sneakToggleCount) {
			sneakToggleCount = sneak;
			changed = true;
		}

		int failures = checkInt("maxFailedAttempts", maxFailedAttempts, 1,
				ConfigDefaults.MAX_FAILED_ATTEMPTS);
		if (failures != maxFailedAttempts) {
			maxFailedAttempts = failures;
			changed = true;
		}

		int banMinutes = checkInt("tempBanMinutes", tempBanMinutes, 1,
				ConfigDefaults.TEMP_BAN_MINUTES);
		if (banMinutes != tempBanMinutes) {
			tempBanMinutes = banMinutes;
			changed = true;
		}

		if (nameFilterRegex == null || nameFilterRegex.isBlank()) {
			LOGGER.warn("[AntiBot] Invalid nameFilterRegex (blank); using default");
			nameFilterRegex = ConfigDefaults.NAME_FILTER_REGEX;
			changed = true;
		}

		try {
			nameFilterPattern = Pattern.compile(nameFilterRegex);
		} catch (PatternSyntaxException e) {
			LOGGER.warn("[AntiBot] Invalid nameFilterRegex '{}'; using default", nameFilterRegex);
			nameFilterRegex = ConfigDefaults.NAME_FILTER_REGEX;
			nameFilterPattern = Pattern.compile(ConfigDefaults.NAME_FILTER_REGEX);
			changed = true;
		}

		int window = checkInt("joinWindowSeconds", joinWindowSeconds, 1,
				ConfigDefaults.JOIN_WINDOW_SECONDS);
		if (window != joinWindowSeconds) {
			joinWindowSeconds = window;
			changed = true;
		}

		int nameThreshold = checkInt("namePatternThreshold", namePatternThreshold, 2,
				ConfigDefaults.NAME_PATTERN_THRESHOLD);
		if (nameThreshold != namePatternThreshold) {
			namePatternThreshold = nameThreshold;
			changed = true;
		}

		int activity = checkInt("noActivityTimeoutSeconds", noActivityTimeoutSeconds, 5,
				ConfigDefaults.NO_ACTIVITY_TIMEOUT_SECONDS);
		if (activity != noActivityTimeoutSeconds) {
			noActivityTimeoutSeconds = activity;
			changed = true;
		}

		int reconnectThreshold = checkInt("fastReconnectThreshold", fastReconnectThreshold, 2,
				ConfigDefaults.FAST_RECONNECT_THRESHOLD);
		if (reconnectThreshold != fastReconnectThreshold) {
			fastReconnectThreshold = reconnectThreshold;
			changed = true;
		}

		int reconnectWindow = checkInt("fastReconnectWindowSeconds", fastReconnectWindowSeconds, 1,
				ConfigDefaults.FAST_RECONNECT_WINDOW_SECONDS);
		if (reconnectWindow != fastReconnectWindowSeconds) {
			fastReconnectWindowSeconds = reconnectWindow;
			changed = true;
		}

		int kickScore = checkInt("detectionKickScore", detectionKickScore, 1,
				ConfigDefaults.DETECTION_KICK_SCORE);
		if (kickScore != detectionKickScore) {
			detectionKickScore = kickScore;
			changed = true;
		}

		int banScore = checkInt("detectionBanScore", detectionBanScore, 1,
				ConfigDefaults.DETECTION_BAN_SCORE);
		if (banScore != detectionBanScore) {
			detectionBanScore = banScore;
			changed = true;
		}

		int scanTicks = checkInt("detectionScanIntervalTicks", detectionScanIntervalTicks, 1,
				ConfigDefaults.DETECTION_SCAN_INTERVAL_TICKS);
		if (scanTicks != detectionScanIntervalTicks) {
			detectionScanIntervalTicks = scanTicks;
			changed = true;
		}

		return changed;
	}

	private static int checkInt(String key, int value, int min, int fallback) {
		if (value < min) {
			LOGGER.warn("[AntiBot] Invalid config key {} = {}; using default {}", key, value, fallback);
			return fallback;
		}

		return value;
	}

	public void save() {
		if (path == null) {
			return;
		}

		try {
			JsonFiles.write(path, this, GSON);
		} catch (IOException e) {
			LOGGER.error("[AntiBot] Could not save config", e);
		}
	}

	public static AntiBotConfig get() {
		return instance == null ? load() : instance;
	}

	public Pattern nameFilterPattern() {
		return nameFilterPattern;
	}

	/**
	 * Sliding window used by the legacy pre-login limiter. The default remains
	 * 60 seconds, but the window is now configurable via joinWindowSeconds.
	 */
	public long joinWindowMillis() {
		return joinWindowSeconds * 1000L;
	}
}
