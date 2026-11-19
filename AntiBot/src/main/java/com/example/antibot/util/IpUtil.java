package com.example.antibot.util;

import net.minecraft.network.Connection;
import net.minecraft.server.network.ServerGamePacketListenerImpl;

import java.net.InetSocketAddress;
import java.net.SocketAddress;

/** Extracts a readable client IP from vanilla network objects. */
public final class IpUtil {
	public static final String UNKNOWN = "unknown";

	private IpUtil() {
	}

	public static String from(Connection connection) {
		if (connection == null) {
			return UNKNOWN;
		}

		return fromAddress(connection.getRemoteAddress());
	}

	public static String from(ServerGamePacketListenerImpl listener) {
		return listener == null ? UNKNOWN : fromAddress(listener.getRemoteAddress());
	}

	public static String fromAddress(SocketAddress address) {
		if (address instanceof InetSocketAddress inet && inet.getAddress() != null) {
			return inet.getAddress().getHostAddress();
		}

		return UNKNOWN;
	}

	/** Accepts IPv4 and IPv6; used to decide whether a ban target is an IP. */
	public static boolean looksLikeIp(String value) {
		if (value == null) {
			return false;
		}

		String v = value.trim();

		if (v.contains(".")) {
			String[] parts = v.split("\\.", -1);

			if (parts.length == 4) {
				for (String part : parts) {
					try {
						int n = Integer.parseInt(part);

						if (n < 0 || n > 255) {
							return false;
						}
					} catch (NumberFormatException e) {
						return false;
					}
				}

				return true;
			}
		}

		// Be permissive with IPv6: a colon plus hex/dot characters is enough
		// for a ban target (the real client address is normalised by Java).
		return v.contains(":") && v.matches("[0-9a-fA-F:.%]+");
	}
}
