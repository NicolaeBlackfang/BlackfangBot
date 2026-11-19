package com.example.antibot.events;

import com.example.antibot.AntiBotMod;
import com.example.antibot.core.PlayerFreezer;
import net.fabricmc.fabric.api.message.v1.ServerMessageEvents;

/**
 * Chat is dropped for players inside the action challenge. There is no answer
 * handling and no command registration here: typed answers were removed.
 */
public final class ChatListener {
	private ChatListener() {
	}

	public static void register() {
		// ALLOW_CHAT_MESSAGE is the current 26.1 Fabric API name. Returning
		// false stops the broadcast. Slash commands are filtered separately by
		// ServerGamePacketListenerImplMixin.handleChatCommand.
		ServerMessageEvents.ALLOW_CHAT_MESSAGE.register((message, sender, bound) -> {
			if (AntiBotMod.detections() != null) {
				AntiBotMod.detections().noteChat(sender.getGameProfile().name());
			}
			return !PlayerFreezer.isFrozen(sender.getUUID());
		});
	}
}
