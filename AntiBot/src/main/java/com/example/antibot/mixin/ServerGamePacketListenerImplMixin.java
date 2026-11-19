package com.example.antibot.mixin;

import com.example.antibot.AntiBotMod;
import com.example.antibot.core.PlayerFreezer;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.game.ServerboundChatCommandPacket;
import net.minecraft.network.protocol.game.ServerboundMovePlayerPacket;
import net.minecraft.network.protocol.game.ServerboundMoveVehiclePacket;
import net.minecraft.network.protocol.game.ServerboundPlayerInputPacket;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Packet-level control for players in the action challenge. Fabric events
 * cover chat and world interactions, but movement and raw command packets need
 * a mixin. Movement/input are allowed only when the current step needs them;
 * commands are always blocked for a challenged player.
 */
@Mixin(ServerGamePacketListenerImpl.class)
public class ServerGamePacketListenerImplMixin {
	private static final ConcurrentMap<UUID, Long> COMMAND_WARNING_COOLDOWN = new ConcurrentHashMap<>();

	private ServerPlayer antibot$player() {
		return ((ServerGamePacketListenerImpl) (Object) this).player;
	}

	private void antibot$noteActivity(ServerPlayer player) {
		if (player != null && AntiBotMod.detections() != null) {
			AntiBotMod.detections().noteMovement(player.getGameProfile().name());
		}
	}

	@Inject(method = "handleMovePlayer", at = @At("HEAD"), cancellable = true)
	private void antibot$controlMovement(ServerboundMovePlayerPacket packet, CallbackInfo ci) {
		ServerPlayer player = antibot$player();

		if (player == null) {
			return;
		}

		antibot$noteActivity(player);
		UUID uuid = player.getUUID();

		if (PlayerFreezer.isFrozen(uuid) && !PlayerFreezer.allowsMovement(uuid)) {
			ci.cancel();
		}
	}

	@Inject(method = "handleMoveVehicle", at = @At("HEAD"), cancellable = true)
	private void antibot$controlVehicleMovement(ServerboundMoveVehiclePacket packet, CallbackInfo ci) {
		ServerPlayer player = antibot$player();

		if (player == null) {
			return;
		}

		antibot$noteActivity(player);
		UUID uuid = player.getUUID();

		if (PlayerFreezer.isFrozen(uuid) && !PlayerFreezer.allowsMovement(uuid)) {
			ci.cancel();
		}
	}

	@Inject(method = "handlePlayerInput", at = @At("HEAD"), cancellable = true)
	private void antibot$controlInput(ServerboundPlayerInputPacket packet, CallbackInfo ci) {
		ServerPlayer player = antibot$player();

		if (player == null) {
			return;
		}

		antibot$noteActivity(player);
		UUID uuid = player.getUUID();

		if (!PlayerFreezer.isFrozen(uuid)) {
			return;
		}

		// Observe the raw server-side input before deciding whether vanilla may
		// process it. This is how the SNEAK step counts key presses in 26.1.2.
		if (AntiBotMod.challenges() != null) {
			AntiBotMod.challenges().onInput(player, packet.input());
		}

		if (!PlayerFreezer.allowsInput(uuid)) {
			ci.cancel();
		}
	}

	@Inject(method = "handleChatCommand", at = @At("HEAD"), cancellable = true)
	private void antibot$blockCommands(ServerboundChatCommandPacket packet, CallbackInfo ci) {
		ServerPlayer player = antibot$player();

		if (player == null || !PlayerFreezer.isFrozen(player.getUUID())) {
			return;
		}

		// No exceptions: a challenged player may use NO commands.
		// Throttle the reminder so command-spamming bots cannot flood chat.
		long now = System.currentTimeMillis();
		long last = COMMAND_WARNING_COOLDOWN.getOrDefault(player.getUUID(), 0L);

		if (now - last > 3000L) {
			COMMAND_WARNING_COOLDOWN.put(player.getUUID(), now);
			player.sendSystemMessage(Component.literal(
					"§c[AntiBot] Finish the action challenge before using commands."));
		}

		ci.cancel();
	}
}
