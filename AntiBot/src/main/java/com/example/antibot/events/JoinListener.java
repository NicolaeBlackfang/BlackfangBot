package com.example.antibot.events;

import com.example.antibot.AntiBotMod;
import com.example.antibot.config.AntiBotConfig;
import com.example.antibot.core.NameFilter;
import com.example.antibot.util.AntiBotLogger;
import com.example.antibot.util.IpUtil;
import net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;

/** JOIN/DISCONNECT handling. Pre-login checks live in the mixin package. */
public final class JoinListener {
	private JoinListener() {
	}

	public static void register() {
		ServerPlayConnectionEvents.JOIN.register((listener, sender, server) ->
				onJoin(listener.player));

		ServerPlayConnectionEvents.DISCONNECT.register((listener, server) -> {
			if (listener.player != null && AntiBotMod.detections() != null) {
				AntiBotMod.detections().noteDisconnect(
						listener.player.getGameProfile().name(), IpUtil.from(listener.player.connection));
			}
			if (AntiBotMod.challenges() != null) {
				AntiBotMod.challenges().onDisconnect(listener.player);
			}
		});
	}

	private static void onJoin(ServerPlayer player) {
		if (player == null) {
			return;
		}

		if (AntiBotMod.instance() == null) {
			return;
		}

		String name = player.getGameProfile().name();
		String ip = IpUtil.from(player.connection);
		AntiBotConfig config = AntiBotMod.config();

		if (!config.enabled) {
			AntiBotMod.tracker().verify(player.getUUID());
			return;
		}

		// Re-check bans here in case an admin banned the player during login.
		if (AntiBotMod.bans().isBanned(ip, name)) {
			AntiBotMod.tracker().blockedJoins().incrementAndGet();
			AntiBotLogger.security("BANNED_JOIN_REJECTED", name, ip);
			player.connection.disconnect(Component.literal("§c[AntiBot] You are banned from this server."));
			return;
		}

		if (!NameFilter.allowed(name)) {
			AntiBotMod.tracker().blockedJoins().incrementAndGet();
			AntiBotLogger.security("NAME_FILTER_REJECTED", name, ip);
			player.connection.disconnect(Component.literal("§c[AntiBot] Your player name is not allowed."));
			return;
		}

		// Join rate limiting is intentionally done once, pre-login, in
		// ServerLoginPacketListenerImplMixin. Doing it here too would consume
		// two tokens per real join.
		if (AntiBotMod.detections() != null) {
			AntiBotMod.detections().noteMovement(name);
		}

		if (AntiBotMod.challenges() != null) {
			AntiBotMod.challenges().start(player, ip);
		}
	}
}
