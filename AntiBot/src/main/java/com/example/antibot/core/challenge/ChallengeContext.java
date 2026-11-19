package com.example.antibot.core.challenge;

import com.example.antibot.config.AntiBotConfig;
import net.minecraft.world.phys.Vec3;

import java.util.Locale;
import java.util.UUID;

/**
 * Mutable state for one player's current challenge step.
 *
 * <p>All parameters are snapshotted from the config when a step starts. A
 * {@code /antibot reload} therefore cannot change the rules of a step that is
 * already running (the player keeps the values they were given), which keeps
 * in-flight challenges safe.</p>
 */
public final class ChallengeContext {
	private final UUID uuid;
	private final String name;
	private final String ip;

	private long stepStartedAt;
	private long stepTimeoutMillis;
	private Vec3 startPosition;
	private long targetDurationMillis;
	private double targetBlocks;
	private int targetToggles;
	private int toggles;
	private boolean shiftDown;
	private long lastReminder;

	public ChallengeContext(UUID uuid, String name, String ip) {
		this.uuid = uuid;
		this.name = name;
		this.ip = ip;
	}

	/** Snapshot every configurable value; called at the start of each step. */
	public void snapshot(AntiBotConfig config) {
		this.stepStartedAt = System.currentTimeMillis();
		this.stepTimeoutMillis = config.verificationStepTimeoutSeconds * 1000L;
		this.targetDurationMillis = config.standStillSeconds * 1000L;
		this.targetBlocks = config.walkDistanceBlocks;
		this.targetToggles = config.sneakToggleCount;
		this.startPosition = null;
		this.toggles = 0;
		this.shiftDown = false;
		this.lastReminder = 0L;
	}

	public UUID uuid() {
		return uuid;
	}

	public String name() {
		return name;
	}

	/** Lower-cased name, used as the per-name failure key. */
	public String nameKey() {
		return name == null ? "" : name.toLowerCase(Locale.ROOT);
	}

	public String ip() {
		return ip;
	}

	public long stepStartedAt() {
		return stepStartedAt;
	}

	public long stepTimeoutMillis() {
		return stepTimeoutMillis;
	}

	public Vec3 startPosition() {
		return startPosition;
	}

	public void startPosition(Vec3 value) {
		this.startPosition = value;
	}

	public long targetDurationMillis() {
		return targetDurationMillis;
	}

	public double targetBlocks() {
		return targetBlocks;
	}

	public int targetToggles() {
		return targetToggles;
	}

	public int toggles() {
		return toggles;
	}

	public void incrementToggles() {
		this.toggles++;
	}

	public boolean shiftDown() {
		return shiftDown;
	}

	public void shiftDown(boolean value) {
		this.shiftDown = value;
	}

	public long lastReminder() {
		return lastReminder;
	}

	public void lastReminder(long value) {
		this.lastReminder = value;
	}
}
