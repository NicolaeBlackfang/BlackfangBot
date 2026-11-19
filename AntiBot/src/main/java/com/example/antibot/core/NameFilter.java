package com.example.antibot.core;

import com.example.antibot.config.AntiBotConfig;

import java.util.regex.Pattern;

/** Allow-list name screening for offline-mode servers. */
public final class NameFilter {
	private NameFilter() {
	}

	/**
	 * Minecraft names are 3-16 characters. Unlike the old mod, the configured
	 * regex is an ALLOW-list: the name must fully match it to join. The config
	 * loader guarantees a valid, non-blank pattern (bad values fall back to the
	 * default), so no name is accidentally rejected by a broken regex.
	 */
	public static boolean allowed(String name) {
		if (name == null) {
			return false;
		}

		int length = name.length();

		if (length < 3 || length > 16) {
			return false;
		}

		Pattern pattern = AntiBotConfig.get().nameFilterPattern();
		return pattern != null && pattern.matcher(name).matches();
	}
}
