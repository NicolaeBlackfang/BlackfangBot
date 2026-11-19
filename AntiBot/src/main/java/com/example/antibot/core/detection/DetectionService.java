package com.example.antibot.core.detection;

import com.example.antibot.AntiBotMod;
import com.example.antibot.config.AntiBotConfig;
import com.example.antibot.data.BanStore;
import com.example.antibot.data.WhitelistStore;
import com.example.antibot.util.AntiBotLogger;
import com.example.antibot.util.IpUtil;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;

import java.util.List;

/**
 * Server-side adapter around the pure detectors. Default mode is LOG ONLY:
 * nothing is kicked or banned until an admin explicitly disables that mode.
 */
public final class DetectionService {
	@FunctionalInterface
	public interface DisconnectAction {
		void disconnect(String message);
	}

	private final AntiBotConfig config;
	private final WhitelistStore whitelist;
	private final BanStore bans;
	private final DetectionTracker observations;

	public DetectionService(AntiBotConfig config, WhitelistStore whitelist, BanStore bans,
			DetectionTracker observations) {
		this.config = config;
		this.whitelist = whitelist;
		this.bans = bans;
		this.observations = observations;
	}

	public DetectionSettings settings() {
		return new DetectionSettings(
				config.maxJoinsPerIpPerMinute,
				config.joinWindowMillis(),
				config.namePatternThreshold,
				config.noActivityTimeoutSeconds * 1000L,
				config.fastReconnectThreshold,
				config.fastReconnectWindowSeconds * 1000L,
				config.detectionLogOnly,
				config.detectionKickScore,
				config.detectionBanScore,
				config.tempBanMinutes,
				config.detectionWhitelistBypass);
	}

	public DetectionResult evaluateJoin(String name, String ip) {
		if (config == null || !config.enabled) {
			return DetectionResult.CLEAN;
		}

		DetectionSettings settings = settings();
		if (bypassed(name, settings)) {
			return DetectionResult.CLEAN;
		}

		observations.noteJoin(name, ip, settings);
		return observations.evaluateJoin(name, ip, settings);
	}

	public void handle(String event, DetectionResult result, String name, String ip,
			DisconnectAction action) {
		if (!result.flagged()) {
			return;
		}

		DetectionSettings settings = settings();
		AntiBotLogger.security(event + "/" + result.detector(), name, ip);
		AntiBotLogger.info("[AntiBot] Detection score={} | reason={}", result.score(), result.reason());

		if (bypassed(name, settings) || settings.logOnly()) {
			return;
		}

		if (result.score() >= settings.kickScore() && action != null) {
			action.disconnect("§c[AntiBot] Flagged by heuristic: " + result.reason());
			AntiBotLogger.security("DETECTION_KICK", name, ip);
			if (AntiBotMod.tracker() != null) {
				AntiBotMod.tracker().blockedJoins().incrementAndGet();
			}
		}

		if (result.score() >= settings.banScore() && bans != null) {
			bans.ban(name, settings.tempBanMinutes());
			if (ip != null && !IpUtil.UNKNOWN.equals(ip)) {
				bans.banIp(ip, settings.tempBanMinutes());
			}
			AntiBotLogger.security("DETECTION_BAN", name, ip);
		}
	}

	public void noteChat(String name) {
		observations.noteChat(name);
	}

	public void noteMovement(String name) {
		observations.noteMovement(name);
	}

	public void noteDisconnect(String name, String ip) {
		observations.noteDisconnect(name, ip);
	}

	/** Called periodically from the server tick; finds silent connections. */
	public void scanNoActivity() {
		if (config == null || !config.enabled) {
			return;
		}

		DetectionSettings settings = settings();
		for (DetectionTracker.FlaggedSample flagged : observations.scanNoActivity(settings)) {
			DetectionTracker.SampleView sample = flagged.sample();
			ServerPlayer player = findPlayer(sample.name());
			String event = "NO_ACTIVITY/" + flagged.result().detector();
			handle(event, flagged.result(), sample.name(), sample.ip(), message -> {
				if (player != null) {
					player.connection.disconnect(Component.literal(message));
				}
				observations.clearSample(sample.name());
			});
			observations.clearSample(sample.name());
		}
	}

	private boolean bypassed(String name, DetectionSettings settings) {
		return settings.whitelistBypass()
				&& whitelist != null
				&& whitelist.isWhitelisted(name);
	}

	private static ServerPlayer findPlayer(String name) {
		if (AntiBotMod.server() == null || name == null) {
			return null;
		}

		List<ServerPlayer> players = AntiBotMod.server().getPlayerList().getPlayers();
		for (ServerPlayer player : players) {
			if (player.getGameProfile().name().equalsIgnoreCase(name)) {
				return player;
			}
		}
		return null;
	}
}
