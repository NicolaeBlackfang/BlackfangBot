package com.example.antibot.commands;

import com.example.antibot.AntiBotMod;
import com.example.antibot.config.AntiBotConfig;
import com.example.antibot.util.AntiBotLogger;
import com.mojang.brigadier.arguments.IntegerArgumentType;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.brigadier.builder.LiteralArgumentBuilder;
import com.mojang.brigadier.context.CommandContext;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import net.minecraft.server.permissions.LevelBasedPermissionSet;
import net.minecraft.server.permissions.PermissionLevel;
import net.minecraft.server.permissions.PermissionSet;

import java.util.List;

/** /antibot status|reload|whitelist|unwhitelist|ban|unban|list */
public final class AntiBotCommands {
	private AntiBotCommands() {
	}

	public static void register() {
		CommandRegistrationCallback.EVENT.register((dispatcher, buildContext, selection) -> {
			LiteralArgumentBuilder<CommandSourceStack> root = Commands.literal("antibot")
					.requires(AntiBotCommands::isAdmin);

			root.then(Commands.literal("status").executes(context -> {
				AntiBotConfig config = AntiBotMod.config();
				CommandSourceStack source = context.getSource();

				msg(source, "§6[AntiBot] §fStatus");
				msg(source, "Enabled: " + config.enabled
						+ " | Action challenge | Whitelist: " + config.whitelistEnabled);
				msg(source, "Pending verifications: " + AntiBotMod.challenges().pendingCount()
						+ " | Frozen players: " + AntiBotMod.freezer().count());
				msg(source, "Blocked joins: " + AntiBotMod.tracker().blockedJoins().get()
						+ " | Rate-limited IPs: " + AntiBotMod.rateLimiter().blockedCount()
						+ " | Failed challenges: " + AntiBotMod.tracker().failedChallenges().get());
				msg(source, "Bans issued: " + AntiBotMod.tracker().bansIssued().get()
						+ " | Timeouts: " + AntiBotMod.tracker().timeouts().get()
						+ " | Active bans: " + AntiBotMod.bans().size()
						+ " | Whitelisted: " + AntiBotMod.whitelist().size());
				return 1;
			}));

			root.then(Commands.literal("reload").executes(context -> {
				AntiBotMod.config().reload();
				msg(context.getSource(), "§a[AntiBot] Config reloaded (active steps keep their settings).");
				AntiBotLogger.info("[AntiBot] Config reloaded by {}", context.getSource().getTextName());
				return 1;
			}));

			root.then(Commands.literal("whitelist")
					.then(Commands.argument("player", StringArgumentType.string())
							.executes(context -> {
								String player = StringArgumentType.getString(context, "player");
								AntiBotMod.whitelist().add(player, "manual");
								AntiBotLogger.security("WHITELIST_ADD", player, "-");
								msg(context.getSource(), "§a[AntiBot] Whitelisted " + player + ".");
								return 1;
							})));

			root.then(Commands.literal("unwhitelist")
					.then(Commands.argument("player", StringArgumentType.string())
							.executes(context -> {
								String player = StringArgumentType.getString(context, "player");
								boolean removed = AntiBotMod.whitelist().remove(player);
								AntiBotLogger.security("WHITELIST_REMOVE", player, "-");
								msg(context.getSource(), (removed ? "§a" : "§c") + "[AntiBot] "
										+ (removed ? "Removed " : "Not found: ") + player + ".");
								return removed ? 1 : 0;
							})));

			root.then(Commands.literal("ban")
					.then(Commands.argument("target", StringArgumentType.string())
							.executes(context -> ban(context, 0))
							.then(Commands.argument("minutes", IntegerArgumentType.integer(1, 10080))
									.executes(context -> ban(context,
											IntegerArgumentType.getInteger(context, "minutes"))))));

			root.then(Commands.literal("unban")
					.then(Commands.argument("target", StringArgumentType.string())
							.executes(context -> {
								String target = StringArgumentType.getString(context, "target");
								boolean removed = AntiBotMod.bans().unban(target);
								AntiBotLogger.security("UNBAN", target, "-");
								msg(context.getSource(), (removed ? "§a" : "§c") + "[AntiBot] "
										+ (removed ? "Unbanned " : "Not found: ") + target + ".");
								return removed ? 1 : 0;
							})));

			root.then(Commands.literal("list").executes(context -> {
				List<String> pending = AntiBotMod.challenges().pendingSummaries();
				msg(context.getSource(), "§6[AntiBot] §fPending verifications: " + pending.size());

				for (String line : pending) {
					msg(context.getSource(), " - " + line);
				}

				return 1;
			}));

			dispatcher.register(root);
		});
	}

	private static int ban(CommandContext<CommandSourceStack> context, int minutes) {
		String target = StringArgumentType.getString(context, "target");
		AntiBotMod.bans().ban(target, minutes);
		AntiBotMod.tracker().bansIssued().incrementAndGet();
		AntiBotLogger.security("BAN_" + (minutes == 0 ? "permanent" : minutes + "m"), target, "-");
		msg(context.getSource(), "§a[AntiBot] Banned " + target + " ("
				+ (minutes == 0 ? "permanent" : minutes + " min") + ").");
		return 1;
	}

	/**
	 * 26.1 replaced hasPermissionLevel(int) with permission sets. GAMEMASTERS
	 * is the new equivalent of the old OP level 2. Console is always allowed.
	 */
	private static boolean isAdmin(CommandSourceStack source) {
		if (!source.isPlayer()) {
			return true;
		}

		PermissionSet permissions = source.permissions();
		return permissions instanceof LevelBasedPermissionSet levelBased
				&& levelBased.level().isEqualOrHigherThan(PermissionLevel.GAMEMASTERS);
	}

	private static void msg(CommandSourceStack source, String text) {
		source.sendSystemMessage(Component.literal(text));
	}
}
