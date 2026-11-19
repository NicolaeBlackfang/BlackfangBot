package com.example.antibot.core.challenge;

import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.phys.Vec3;

/**
 * Step 2: the player must move a configurable distance away from the position
 * where this step started. Measured from the server-side position only.
 */
public final class WalkDistanceStep implements ChallengeStep {
	@Override
	public String id() {
		return "WALK_DISTANCE";
	}

	@Override
	public String instruction(ChallengeContext context) {
		return "Walk " + (int) context.targetBlocks() + " blocks";
	}

	@Override
	public void start(ServerPlayer player, ChallengeContext context) {
		context.startPosition(player.position());
	}

	@Override
	public StepResult tick(ServerPlayer player, ChallengeContext context) {
		Vec3 start = context.startPosition();

		if (start == null) {
			return StepResult.PENDING;
		}

		return player.position().distanceTo(start) >= context.targetBlocks()
				? StepResult.COMPLETE
				: StepResult.PENDING;
	}
}
