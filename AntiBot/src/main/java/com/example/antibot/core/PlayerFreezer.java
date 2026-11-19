package com.example.antibot.core;

import net.minecraft.server.level.ServerPlayer;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Tracks which players are inside the action challenge and which packets they
 * may send. World interactions, chat and commands are always blocked by the
 * listeners for these UUIDs; only movement/input is selectively allowed.
 *
 * <p>State is static so packet handlers and Fabric event listeners can query it
 * cheaply. The old tick-based position reset is gone: SNEAK freezes movement by
 * cancelling packets, while STAND_STILL and WALK_DISTANCE let vanilla update
 * the server-side position so the steps can measure it.</p>
 */
public final class PlayerFreezer {
	private record Frozen(boolean movement, boolean input) {
	}

	private static final ConcurrentMap<UUID, Frozen> FROZEN = new ConcurrentHashMap<>();

	/** Mark (or update) a player as in a challenge with the given allowances. */
	public static void freeze(ServerPlayer player, boolean allowMovement, boolean allowInput) {
		if (player == null) {
			return;
		}

		FROZEN.put(player.getUUID(), new Frozen(allowMovement, allowInput));
	}

	public static void unfreeze(ServerPlayer player) {
		if (player != null) {
			unfreeze(player.getUUID());
		}
	}

	public static void unfreeze(UUID uuid) {
		if (uuid != null) {
			FROZEN.remove(uuid);
		}
	}

	public static boolean isFrozen(UUID uuid) {
		return uuid != null && FROZEN.containsKey(uuid);
	}

	public static boolean isFrozen(ServerPlayer player) {
		return player != null && isFrozen(player.getUUID());
	}

	/** True while the current step permits movement packets. */
	public static boolean allowsMovement(UUID uuid) {
		Frozen state = uuid == null ? null : FROZEN.get(uuid);
		return state != null && state.movement();
	}

	/** True while the current step permits input packets (sneak keys). */
	public static boolean allowsInput(UUID uuid) {
		Frozen state = uuid == null ? null : FROZEN.get(uuid);
		return state != null && state.input();
	}

	public static int count() {
		return FROZEN.size();
	}
}
