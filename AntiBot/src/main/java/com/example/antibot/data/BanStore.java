package com.example.antibot.data;

import com.example.antibot.util.AntiBotLogger;
import com.example.antibot.util.IpUtil;
import com.example.antibot.util.JsonFiles;
import com.example.antibot.util.TimeUtil;
import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.reflect.TypeToken;

import java.io.IOException;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Persistent IP/name bans at config/antibot/bans.json. */
public final class BanStore {
	public static final class Entry {
		public String type;       // "ip" or "name"
		public String value;
		public long expiresAt;    // 0 == permanent

		public Entry() {
		}

		public Entry(String type, String value, long expiresAt) {
			this.type = type;
			this.value = value;
			this.expiresAt = expiresAt;
		}
	}

	private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

	private final Path file;
	private final Map<String, Entry> entries = new ConcurrentHashMap<>();

	public BanStore(Path configDir) {
		this.file = configDir.resolve("antibot").resolve("bans.json");
		load();
	}

	public boolean isBanned(String ip, String name) {
		purgeExpired();

		if (ip != null && entries.containsKey(key("ip", ip))) {
			return true;
		}

		return name != null && entries.containsKey(key("name", name.toLowerCase(Locale.ROOT)));
	}

	/** @param minutes 0 or negative => permanent ban. */
	public void ban(String target, int minutes) {
		if (target == null || target.isBlank()) {
			return;
		}

		String value = target.trim();
		String type = IpUtil.looksLikeIp(value) ? "ip" : "name";

		if ("name".equals(type)) {
			value = value.toLowerCase(Locale.ROOT);
		}

		long expiresAt = minutes > 0 ? TimeUtil.now() + minutes * 60_000L : 0L;
		entries.put(key(type, value), new Entry(type, value, expiresAt));
		save();
	}

	public void banIp(String ip, int minutes) {
		if (ip != null && !IpUtil.UNKNOWN.equals(ip)) {
			ban(ip, minutes);
		}
	}

	public boolean unban(String target) {
		if (target == null) {
			return false;
		}

		String value = target.trim();
		boolean byIp = IpUtil.looksLikeIp(value);
		String type = byIp ? "ip" : "name";

		if (!byIp) {
			value = value.toLowerCase(Locale.ROOT);
		}

		Entry removed = entries.remove(key(type, value));
		save();
		return removed != null;
	}

	public int purgeExpired() {
		long now = TimeUtil.now();
		int removed = 0;

		for (Map.Entry<String, Entry> entry : entries.entrySet()) {
			Entry value = entry.getValue();

			if (value.expiresAt > 0 && value.expiresAt <= now && entries.remove(entry.getKey(), value)) {
				removed++;
			}
		}

		if (removed > 0) {
			save();
		}

		return removed;
	}

	public List<String> summary() {
		purgeExpired();
		List<String> out = new ArrayList<>();

		for (Entry entry : entries.values()) {
			out.add(entry.type + ":" + entry.value + " -> "
					+ (entry.expiresAt == 0 ? "permanent" : TimeUtil.format(entry.expiresAt)));
		}

		return out;
	}

	public int size() {
		purgeExpired();
		return entries.size();
	}

	public void save() {
		try {
			JsonFiles.write(file, entries, GSON);
		} catch (IOException e) {
			AntiBotLogger.error("[AntiBot] Could not save bans", e);
		}
	}

	private static String key(String type, String value) {
		return type + ":" + value;
	}

	private void load() {
		if (!Files.exists(file)) {
			save();
			return;
		}

		try (Reader reader = Files.newBufferedReader(file, StandardCharsets.UTF_8)) {
			Map<String, Entry> loaded = GSON.fromJson(reader,
					new TypeToken<Map<String, Entry>>() {
					}.getType());

			if (loaded != null) {
				entries.putAll(loaded);
			}
		} catch (Exception e) {
			AntiBotLogger.error("[AntiBot] Could not load bans", e);
		}
	}
}
