package com.example.antibot;

import com.example.antibot.commands.AntiBotCommands;
import com.example.antibot.config.AntiBotConfig;
import com.example.antibot.core.ConnectionTracker;
import com.example.antibot.core.JoinRateLimiter;
import com.example.antibot.core.PlayerFreezer;
import com.example.antibot.core.challenge.ChallengeManager;
import com.example.antibot.core.detection.DetectionService;
import com.example.antibot.core.detection.DetectionTracker;
import com.example.antibot.data.BanStore;
import com.example.antibot.data.WhitelistStore;
import com.example.antibot.events.ActionListener;
import com.example.antibot.events.ChatListener;
import com.example.antibot.events.JoinListener;
import com.example.antibot.util.AntiBotLogger;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.server.MinecraftServer;

import java.nio.file.Path;

/** Server-side entry point: builds the stores, wires events, saves on shutdown. */
public final class AntiBotMod implements ModInitializer {
	private static AntiBotMod instance;
	private static volatile MinecraftServer server;

	private AntiBotConfig config;
	private WhitelistStore whitelist;
	private BanStore bans;
	private JoinRateLimiter rateLimiter;
	private ConnectionTracker tracker;
	private PlayerFreezer freezer;
	private ChallengeManager challenges;
	private DetectionTracker detectionTracker;
	private DetectionService detections;

	@Override
	public void onInitialize() {
		instance = this;

		config = AntiBotConfig.load();
		Path configDir = FabricLoader.getInstance().getConfigDir();

		whitelist = new WhitelistStore(configDir);
		bans = new BanStore(configDir);
		rateLimiter = new JoinRateLimiter();
		tracker = new ConnectionTracker();
		freezer = new PlayerFreezer();
		challenges = new ChallengeManager(config, whitelist, bans, tracker);
		detectionTracker = new DetectionTracker();
		detections = new DetectionService(config, whitelist, bans, detectionTracker);

		JoinListener.register();
		ChatListener.register();
		ActionListener.register();
		AntiBotCommands.register();

		AntiBotLogger.info("[AntiBot] Loaded for Minecraft 26.1.2 (offline-mode action challenge active).");
	}

	public static AntiBotMod instance() {
		return instance;
	}

	public static void setServer(MinecraftServer value) {
		server = value;
	}

	public static MinecraftServer server() {
		return server;
	}

	/** Flush all JSON stores on clean shutdown. */
	public static void saveStores() {
		if (instance == null) {
			return;
		}

		instance.config.save();
		instance.whitelist.save();
		instance.bans.save();
		AntiBotLogger.info("[AntiBot] Stores saved on shutdown.");
	}

	// Static accessors keep mixins and listeners short.
	public static AntiBotConfig config() {
		return instance == null ? AntiBotConfig.get() : instance.config;
	}

	public static WhitelistStore whitelist() {
		return instance == null ? null : instance.whitelist;
	}

	public static BanStore bans() {
		return instance == null ? null : instance.bans;
	}

	public static JoinRateLimiter rateLimiter() {
		return instance == null ? null : instance.rateLimiter;
	}

	public static ConnectionTracker tracker() {
		return instance == null ? null : instance.tracker;
	}

	public static PlayerFreezer freezer() {
		return instance == null ? null : instance.freezer;
	}

	public static ChallengeManager challenges() {
		return instance == null ? null : instance.challenges;
	}

	public static DetectionService detections() {
		return instance == null ? null : instance.detections;
	}

	public static DetectionTracker detectionTracker() {
		return instance == null ? null : instance.detectionTracker;
	}
}
