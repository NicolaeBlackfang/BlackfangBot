package com.example.antibot.mixin;

import com.example.antibot.AntiBotMod;
import com.example.antibot.config.AntiBotConfig;
import com.example.antibot.core.NameFilter;
import com.example.antibot.core.detection.DetectionResult;
import com.example.antibot.util.AntiBotLogger;
import com.example.antibot.util.IpUtil;
import net.minecraft.network.Connection;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.login.ServerboundHelloPacket;
import net.minecraft.server.network.ServerLoginPacketListenerImpl;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Pre-login rejection. We inject into the LOGIN-state Hello handler instead of
 * ServerPlayConnectionEvents.JOIN because JOIN fires only after the server has
 * already allocated a player entity and completed the login handshake. At
 * Hello we still have the name and the IP, so bots can be dropped before any
 * world/player work happens. This is the requirement's "mixin on the login
 * handler" approach.
 */
@Mixin(ServerLoginPacketListenerImpl.class)
public class ServerLoginPacketListenerImplMixin {
	@Inject(method = "handleHello", at = @At("HEAD"), cancellable = true)
	private void antibot$rejectEarly(ServerboundHelloPacket packet, CallbackInfo ci) {
		AntiBotMod mod = AntiBotMod.instance();

		if (mod == null) {
			return;
		}

		AntiBotConfig config = mod.config();

		if (!config.enabled) {
			return;
		}

		String name = packet.name();
		Connection connection = ((ServerLoginPacketListenerImplAccessor) (Object) this).antibot$getConnection();
		String ip = IpUtil.from(connection);
		ServerLoginPacketListenerImpl self = (ServerLoginPacketListenerImpl) (Object) this;

		if (mod.bans().isBanned(ip, name)) {
			mod.tracker().blockedJoins().incrementAndGet();
			AntiBotLogger.security("PRELOGIN_BAN_REJECTED", name, ip);
			self.disconnect(Component.literal("§c[AntiBot] You are banned from this server."));
			ci.cancel();
			return;
		}

		if (!NameFilter.allowed(name)) {
			mod.tracker().blockedJoins().incrementAndGet();
			AntiBotLogger.security("PRELOGIN_NAME_REJECTED", name, ip);
			self.disconnect(Component.literal("§c[AntiBot] Your player name is not allowed."));
			ci.cancel();
			return;
		}

		// Exactly one token is consumed here per connection. JOIN does not
		// re-check the limiter, otherwise every real join would count twice.
		if (!mod.rateLimiter().allow(ip, config.maxJoinsPerIpPerMinute, config.joinWindowMillis())) {
			mod.tracker().blockedJoins().incrementAndGet();

			if (config.logBlockedJoins) {
				AntiBotLogger.security("RATE_LIMIT_REJECTED", name, ip);
			}

			self.disconnect(Component.literal("§c[AntiBot] Too many connections. Try again shortly."));
			ci.cancel();
			return;
		}

		// Score-based heuristics are additive. Existing hard checks above still
		// run first and keep their exact behavior; this layer only logs by
		// default and may disconnect/ban only when explicitly configured.
		if (mod.detections() != null) {
			DetectionResult result = mod.detections().evaluateJoin(name, ip);
			mod.detections().handle("DETECTION", result, name, ip, message -> {
				self.disconnect(Component.literal(message));
				ci.cancel();
			});
		}
	}
}
