package com.example.antibot.util;

import com.google.gson.Gson;

import java.io.BufferedWriter;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/** Small JSON helper. All writes are temp-file + atomic rename. */
public final class JsonFiles {
	private JsonFiles() {
	}

	public static <T> T read(Path path, Class<T> type, Gson gson) throws IOException {
		if (!Files.exists(path)) {
			return null;
		}

		try (var reader = Files.newBufferedReader(path, StandardCharsets.UTF_8)) {
			return gson.fromJson(reader, type);
		}
	}

	public static void write(Path path, Object value, Gson gson) throws IOException {
		Path parent = path.toAbsolutePath().getParent();
		Files.createDirectories(parent);

		// Write to a sibling temp file first so a crash can never leave a
		// half-written store behind.
		Path tmp = Files.createTempFile(parent, path.getFileName().toString(), ".tmp");

		try {
			try (BufferedWriter writer = Files.newBufferedWriter(tmp, StandardCharsets.UTF_8)) {
				gson.toJson(value, writer);
				writer.flush();
			}

			try {
				Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
			} catch (AtomicMoveNotSupportedException e) {
				// Some host filesystems (network mounts) do not support ATOMIC_MOVE.
				Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING);
			}
		} finally {
			// Also cleans up if serialisation failed before the rename.
			Files.deleteIfExists(tmp);
		}
	}
}
