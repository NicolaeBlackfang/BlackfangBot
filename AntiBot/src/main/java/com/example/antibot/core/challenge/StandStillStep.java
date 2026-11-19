package com.example.antibot.core.challenge;

import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.phys.Vec3;

/**
 * Step 1: the player must not move for a configurable number of seconds.
 *
 * <p>Movement packets are allowed through so vanilla updates the authoritative
 * server-side position. We compare that position with the one recorded at step
 * start; client claims are never trusted.</p>
 */
public final class StandStillStep implements ChallengeStep {
	/** Ignore tiny jitter from the client, but punish any real walk. */
	private static final double MOVE_EPSILON = 0.15D;

	@Override
	public String id() {
		return "STAND_STILL";
	}

	@Override
	public String instruction(ChallengeContext context) {
		return "Stand still for " + (context.targetDurationMillis() / 1000L) + " seconds";
	}

	@Override
	public void start(ServerPlayer player, ChallengeContext context) {
		context.startPosition(player.position());
	}

	@Override
	public StepResult tick(ServerPlayer player, ChallengeContext context) {
		Vec3 start = context.startPosition();

		if (start != null && player.position().distanceTo(start) > MOVE_EPSILON) {
			return StepResult.FAILED;
		}

		long elapsed = System.currentTimeMillis() - context.stepStartedAt();
		return elapsed >= context.targetDurationMillis() ? StepResult.COMPLETE : StepResult.PENDING;
	}
}
