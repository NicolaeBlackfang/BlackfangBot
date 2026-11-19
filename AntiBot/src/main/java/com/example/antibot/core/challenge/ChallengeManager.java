package com.example.antibot.core.challenge;

import com.example.antibot.AntiBotMod;
import com.example.antibot.config.AntiBotConfig;
import com.example.antibot.core.ConnectionTracker;
import com.example.antibot.core.PlayerFreezer;
import com.example.antibot.data.BanStore;
import com.example.antibot.data.WhitelistStore;
import com.example.antibot.util.AntiBotLogger;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.player.Input;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Runs the physical ActionChallenge. No typed answers exist anywhere in this
 * class: a player can only pass by moving or sneaking on the server.
 *
 * <p>Replaces the old VerificationManager (code/math generator + answer
 * checker). Steps are an ordered list of {@link ChallengeStep} instances so
 * they can be added or reordered later.</p>
 */
public final class ChallengeManager {
	/** Default sequence. Future config may map ids to this list. */
	private static final List<ChallengeStep> STEPS = List.of(
			new StandStillStep(),
			new WalkDistanceStep(),
			new SneakStep());

	private static final class Session {
		final UUID uuid;
		final String name;
		final String ip;
		final ChallengeContext context;
		volatile int stepIndex;

		Session(UUID uuid, String name, String ip) {
			this.uuid = uuid;
			this.name = name;
			this.ip = ip;
			this.context = new ChallengeContext(uuid, name, ip);
		}
	}

	private final AntiBotConfig config;
	private final WhitelistStore whitelist;
	private final BanStore bans;
	private final ConnectionTracker tracker;

	private final ConcurrentMap<UUID, Session> sessions = new ConcurrentHashMap<>();
	private final ConcurrentMap<String, AtomicInteger> failuresByIp = new ConcurrentHashMap<>();
	private final ConcurrentMap<String, AtomicInteger> failuresByName = new ConcurrentHashMap<>();

	public ChallengeManager(AntiBotConfig config, WhitelistStore whitelist,
			BanStore bans, ConnectionTracker tracker) {
		this.config = config;
		this.whitelist = whitelist;
		this.bans = bans;
		this.tracker = tracker;
	}

	/** Start a challenge (or let a whitelisted/disabled-mode player straight in). */
	public void start(ServerPlayer player, String ip) {
		if (player == null) {
			return;
		}

		UUID uuid = player.getUUID();
		String name = player.getGameProfile().name();

		if (!config.enabled || (config.whitelistEnabled && whitelist.isWhitelisted(name))) {
			tracker.verify(uuid);
			return;
		}

		if (sessions.size() >= config.maxPendingVerifications) {
			tracker.blockedJoins().incrementAndGet();
			AntiBotLogger.security("PENDING_CAP_REJECTED", name, ip);
			disconnect(player, "§c[AntiBot] Too many pending verifications. Try again shortly.");
			return;
		}

		Session session = new Session(uuid, name, ip);
		sessions.put(uuid, session);
		tracker.begin(uuid);
		enterStep(session, player, 0);
		player.sendSystemMessage(Component.literal(
				"§6[AntiBot] §fComplete the action challenge. Chat and commands are disabled."));
	}

	private void enterStep(Session session, ServerPlayer player, int index) {
		session.stepIndex = index;
		ChallengeStep step = STEPS.get(index);

		// Snapshot config now: /antibot reload during a challenge is safe.
		session.context.snapshot(config);
		step.start(player, session.context);
		PlayerFreezer.freeze(player, step.allowsMovement(), step.allowsInput());
		showStep(player, step, session.context);
		AntiBotLogger.info("[AntiBot] Step {} for {} ({})", step.id(), session.name,
				AntiBotLogger.ip(session.ip));
	}

	private void showStep(ServerPlayer player, ChallengeStep step, ChallengeContext context) {
		if (player == null) {
			return;
		}

		// sendSystemMessage(Component, true) is the current action-bar API.
		player.sendSystemMessage(
				Component.literal("§e[AntiBot] " + step.instruction(context)), true);
	}

	/** Called once per server tick from ActionListener. */
	public void tick() {
		MinecraftServer server = AntiBotMod.server();

		if (server == null || sessions.isEmpty()) {
			return;
		}

		for (Session session : sessions.values()) {
			ServerPlayer player = server.getPlayerList().getPlayer(session.uuid);

			if (player == null || player.isRemoved()) {
				// Safety net: DISCONNECT normally handles this first.
				fail(session, "disconnect");
				continue;
			}

			ChallengeStep step = STEPS.get(session.stepIndex);
			ChallengeContext context = session.context;
			long elapsed = System.currentTimeMillis() - context.stepStartedAt();

			if (elapsed >= context.stepTimeoutMillis()) {
				fail(session, "step timeout");
				disconnect(player, "§c[AntiBot] Verification timed out.");
				continue;
			}

			StepResult result = step.tick(player, context);

			if (result == StepResult.FAILED) {
				fail(session, "movement during STAND_STILL");
				disconnect(player, "§c[AntiBot] Verification failed: you moved while standing still.");
			} else if (result == StepResult.COMPLETE) {
				if (session.stepIndex + 1 >= STEPS.size()) {
					complete(session, player);
				} else {
					enterStep(session, player, session.stepIndex + 1);
				}
			} else {
				long now = System.currentTimeMillis();

				if (now - context.lastReminder() > 5000L) {
					context.lastReminder(now);
					showStep(player, step, context);
				}
			}
		}
	}

	/** Route a player-input packet to the active step (sneak counting). */
	public void onInput(ServerPlayer player, Input input) {
		if (player == null) {
			return;
		}

		Session session = sessions.get(player.getUUID());

		if (session != null) {
			STEPS.get(session.stepIndex).onInput(player, input, session.context);
		}
	}

	/** Record a disconnect during a challenge as a failed attempt. */
	public void onDisconnect(ServerPlayer player) {
		if (player == null) {
			return;
		}

		Session session = sessions.get(player.getUUID());

		if (session != null) {
			fail(session, "disconnect");
		}
	}

	private void complete(Session session, ServerPlayer player) {
		if (!sessions.remove(session.uuid, session)) {
			return;
		}

		PlayerFreezer.unfreeze(session.uuid);
		tracker.verify(session.uuid);

		if (config.whitelistEnabled) {
			whitelist.add(session.name, session.ip);
		}

		AntiBotLogger.security("CHALLENGE_COMPLETED", session.name, session.ip);
		player.sendSystemMessage(Component.literal("§a[AntiBot] Verification complete. Welcome!"));
	}

	/** Count one failure per IP and per name, then ban when either limit is hit. */
	private void fail(Session session, String reason) {
		if (!sessions.remove(session.uuid, session)) {
			return;
		}

		PlayerFreezer.unfreeze(session.uuid);
		tracker.fail(session.uuid);
		tracker.failedChallenges().incrementAndGet();

		if ("step timeout".equals(reason)) {
			tracker.timeouts().incrementAndGet();
		}

		AntiBotLogger.info("[AntiBot] Challenge failed: {} ({}) | reason={}",
				session.name, AntiBotLogger.ip(session.ip), reason);

		AtomicInteger ipFailures = failuresByIp.computeIfAbsent(session.ip,
				key -> new AtomicInteger());
		AtomicInteger nameFailures = failuresByName.computeIfAbsent(session.context.nameKey(),
				key -> new AtomicInteger());
		int ipCount = ipFailures.incrementAndGet();
		int nameCount = nameFailures.incrementAndGet();

		if (ipCount >= config.maxFailedAttempts) {
			bans.banIp(session.ip, config.tempBanMinutes);
			tracker.bansIssued().incrementAndGet();
			AntiBotLogger.security("AUTO_BAN_IP", session.name, session.ip);
		}

		if (nameCount >= config.maxFailedAttempts) {
			bans.ban(session.name, config.tempBanMinutes);
			tracker.bansIssued().incrementAndGet();
			AntiBotLogger.security("AUTO_BAN_NAME", session.name, session.ip);
		}
	}

	private static void disconnect(ServerPlayer player, String message) {
		if (player == null || player.connection == null) {
			return;
		}

		try {
			player.connection.disconnect(Component.literal(message));
		} catch (RuntimeException e) {
			AntiBotLogger.warn("[AntiBot] Could not disconnect player cleanly: {}", e.toString());
		}
	}

	public int pendingCount() {
		return sessions.size();
	}

	/** One line per pending player, including the current step. */
	public List<String> pendingSummaries() {
		List<String> out = new ArrayList<>();
		long now = System.currentTimeMillis();

		for (Session session : sessions.values()) {
			ChallengeStep step = STEPS.get(session.stepIndex);
			ChallengeContext context = session.context;
			long remaining = Math.max(0L,
					context.stepTimeoutMillis() - (now - context.stepStartedAt())) / 1000L;
			out.add(session.name + " / ip=" + AntiBotLogger.ip(session.ip)
					+ " / step=" + step.id() + " / " + remaining + "s left");
		}

		return out;
	}

	/** Clears in-memory failure counters (used on full config reload if needed). */
	public void clearFailureCounts() {
		failuresByIp.clear();
		failuresByName.clear();
	}
}
