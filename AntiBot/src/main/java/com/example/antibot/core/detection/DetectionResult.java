package com.example.antibot.core.detection;

/**
 * Outcome of one heuristic detector. Every detector returns both a numeric
 * score and a human-readable reason; a bare yes/no is deliberately avoided so
 * admins can see why a player was flagged.
 */
public record DetectionResult(String detector, int score, String reason) {
	public static final DetectionResult CLEAN = new DetectionResult("none", 0, "no signal");

	public boolean flagged() {
		return score > 0;
	}

	@Override
	public String toString() {
		return detector + "(score=" + score + ", reason=" + reason + ")";
	}
}
