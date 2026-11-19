package com.example.antibot.events;

import com.example.antibot.AntiBotMod;
import com.example.antibot.core.PlayerFreezer;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.fabric.api.event.player.AttackEntityCallback;
import net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents;
import net.fabricmc.fabric.api.event.player.UseBlockCallback;
import net.fabricmc.fabric.api.event.player.UseItemCallback;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.entity.player.Player;

/** Cancels world interactions for challenged players and drives the tick. */
public final class ActionListener {
	private static long detectionTickCounter;

	private ActionListener() {
	}

	public static void register() {
		PlayerBlockBreakEvents.BEFORE.register((level, player, pos, state, blockEntity) ->
				!isFrozen(player));

		UseBlockCallback.EVENT.register((player, level, hand, hitResult) ->
				isFrozen(player) ? InteractionResult.FAIL : InteractionResult.PASS);

		// 26.1 signature: (Player, Level, InteractionHand) - no ItemStack param.
		UseItemCallback.EVENT.register((player, level, hand) ->
				isFrozen(player) ? InteractionResult.FAIL : InteractionResult.PASS);

		AttackEntityCallback.EVENT.register((player, level, hand, entity, hitResult) ->
				isFrozen(player) ? InteractionResult.FAIL : InteractionResult.PASS);

		ServerTickEvents.START_SERVER_TICK.register(server -> {
			AntiBotMod mod = AntiBotMod.instance();

			if (mod == null) {
				return;
			}

			if (mod.challenges() != null) {
				mod.challenges().tick();
			}

			if (mod.detections() != null && mod.config() != null) {
				detectionTickCounter++;
				if (detectionTickCounter >= Math.max(1, mod.config().detectionScanIntervalTicks)) {
					detectionTickCounter = 0;
					mod.detections().scanNoActivity();
				}
			}

			mod.bans().purgeExpired();
		});

		ServerLifecycleEvents.SERVER_STARTING.register(server -> {
			AntiBotMod.setServer(server);
			detectionTickCounter = 0;
		});
		ServerLifecycleEvents.SERVER_STOPPING.register(server -> AntiBotMod.saveStores());
	}

	private static boolean isFrozen(Player player) {
		return player != null && PlayerFreezer.isFrozen(player.getUUID());
	}
}
