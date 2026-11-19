package com.example.antibot.core.challenge;

/** Outcome of one tick of a {@link ChallengeStep}. */
public enum StepResult {
	/** Still waiting for the player to perform the action. */
	PENDING,
	/** The action was completed; advance to the next step. */
	COMPLETE,
	/** The player did something wrong; fail the whole attempt. */
	FAILED
}
