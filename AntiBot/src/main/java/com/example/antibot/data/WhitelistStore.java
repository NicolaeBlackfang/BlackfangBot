package com.example.antibot.data;

import com.example.antibot.util.AntiBotLogger;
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

/** Persistent set of verified players. Stored at config/antibot/whitelist.json. */
public final class WhitelistStore {
	public static final class Entry {
		public String name;
		public String ip;
		public long timestamp;

		public Entry() {
		}

		public Entry(String name, String ip, long timestamp) {
			this.name = name;
			this.ip = ip;
			this.timestamp = timestamp;
		}
	}

	private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

	private final Path file;
	private final Map<String, Entry> entries = new ConcurrentHashMap<>();

	public WhitelistStore(Path configDir) {
		this.file = configDir.resolve("antibot").resolve("whitelist.json");
		load();
	}

	public boolean isWhitelisted(String name) {
		return name != null && entries.containsKey(name.toLowerCase(Locale.ROOT));
	}

	/** Adds (or refreshes) a verified player and persists immediately. */
	public void add(String name, String ip) {
		if (name == null || name.isBlank()) {
			return;
		}

		entries.put(name.toLowerCase(Locale.ROOT), new Entry(name, ip, TimeUtil.now()));
		save();
	}

	public boolean remove(String name) {
		if (name == null) {
			return false;
		}

		Entry removed = entries.remove(name.toLowerCase(Locale.ROOT));
		save();
		return removed != null;
	}

	public int size() {
		return entries.size();
	}

	public List<String> summary() {
		List<String> out = new ArrayList<>();

		for (Entry entry : entries.values()) {
			out.add(entry.name + " / " + entry.ip + " / " + TimeUtil.format(entry.timestamp));
		}

		return out;
	}

	public void save() {
		try {
			JsonFiles.write(file, entries, GSON);
		} catch (IOException e) {
			AntiBotLogger.error("[AntiBot] Could not save whitelist", e);
		}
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
			AntiBotLogger.error("[AntiBot] Could not load whitelist", e);
		}
	}
}
