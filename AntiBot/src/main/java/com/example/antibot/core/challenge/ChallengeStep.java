package com.example.antibot.core.challenge;

import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.player.Input;

/**
 * One action the player must perform. Implementations are stateless singletons;
 * all per-player state lives in {@link ChallengeContext}, so new steps can be
 * added or reordered without touching the manager.
 */
public interface ChallengeStep {
	/** Stable id used in logs, {@code /antibot list} and future config. */
	String id();

	/** Short action-bar instruction, e.g. "Walk 4 blocks". */
	String instruction(ChallengeContext context);

	/** Called once when this step becomes active. */
	void start(ServerPlayer player, ChallengeContext context);

	/** Called every server tick while this step is active. */
	StepResult tick(ServerPlayer player, ChallengeContext context);

	/**
	 * Called when a {@code ServerboundPlayerInputPacket} arrives. Used by the
	 * SNEAK step; ignored by the others.
	 */
	default void onInput(ServerPlayer player, Input input, ChallengeContext context) {
	}

	/**
	 * Whether raw movement packets may be processed while this step is active.
	 * STAND_STILL and WALK_DISTANCE need this so the server-side position can be
	 * observed; SNEAK freezes movement.
	 */
	default boolean allowsMovement() {
		return true;
	}

	/** Whether input packets may be processed while this step is active. */
	default boolean allowsInput() {
		return true;
	}
}
