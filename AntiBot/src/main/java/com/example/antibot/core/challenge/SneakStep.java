package com.example.antibot.core.challenge;

import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.player.Input;

/**
 * Step 3: the player must press sneak a configurable number of times.
 *
 * <p>26.1.2 API used: {@code ServerGamePacketListenerImpl.handlePlayerInput}
 * receives {@link ServerboundPlayerInputPacket} (a record whose {@code input()}
 * is {@link Input}); {@code Input.shift()} is the sneak key state. Vanilla then
 * stores it on the server via {@code ServerPlayer.setLastClientInput(...)} and
 * {@code ServerPlayer.setShiftKeyDown(...)}. The old
 * {@code ServerboundPlayerCommandPacket.Action.PRESS_SHIFT_KEY} no longer
 * exists in 26.1.2, so we do not use it.</p>
 */
public final class SneakStep implements ChallengeStep {
	@Override
	public String id() {
		return "SNEAK";
	}

	@Override
	public String instruction(ChallengeContext context) {
		return "Sneak " + context.targetToggles() + " times";
	}

	@Override
	public void start(ServerPlayer player, ChallengeContext context) {
		// snapshot() already reset the toggle counter; seed the key state from
		// the server so a key held before this step does not count as a press.
		context.shiftDown(player.isShiftKeyDown());
	}

	@Override
	public StepResult tick(ServerPlayer player, ChallengeContext context) {
		return context.toggles() >= context.targetToggles()
				? StepResult.COMPLETE
				: StepResult.PENDING;
	}

	@Override
	public void onInput(ServerPlayer player, Input input, ChallengeContext context) {
		// A "toggle" is a fresh press of sneak: false -> true.
		if (input != null && input.shift() && !context.shiftDown()) {
			context.incrementToggles();
		}

		if (input != null) {
			context.shiftDown(input.shift());
		}
	}

	@Override
	public boolean allowsMovement() {
		// No walking is needed for this step; keep the player in place.
		return false;
	}
}
