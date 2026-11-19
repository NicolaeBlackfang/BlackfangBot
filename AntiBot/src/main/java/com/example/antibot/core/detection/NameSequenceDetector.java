package com.example.antibot.core.detection;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Flags a burst of identical or numbered usernames, for example
 * {@code Bot1, Bot2, Bot3} or three joins as {@code SameName}.
 */
public final class NameSequenceDetector {
	private static final Pattern NUMBERED = Pattern.compile("^(.*?)(\\d+)$");

	private NameSequenceDetector() {
	}

	public static DetectionResult evaluate(List<String> recentNames, int threshold) {
		if (threshold <= 0 || recentNames == null || recentNames.isEmpty()) {
			return DetectionResult.CLEAN;
		}

		Map<String, Integer> identical = new HashMap<>();
		Map<String, TreeSet<Integer>> numbered = new HashMap<>();

		for (String raw : recentNames) {
			if (raw == null || raw.isBlank()) {
				continue;
			}

			String name = raw.toLowerCase(Locale.ROOT);
			identical.merge(name, 1, Integer::sum);

			Matcher matcher = NUMBERED.matcher(name);
			if (matcher.matches()) {
				String prefix = matcher.group(1);
				try {
					int number = Integer.parseInt(matcher.group(2));
					numbered.computeIfAbsent(prefix, key -> new TreeSet<>()).add(number);
				} catch (NumberFormatException ignored) {
					// Very long digit strings are not useful for this heuristic.
				}
			}
		}

		int repeated = 0;
		String repeatedName = "";
		for (Map.Entry<String, Integer> entry : identical.entrySet()) {
			if (entry.getValue() > repeated) {
				repeated = entry.getValue();
				repeatedName = entry.getKey();
			}
		}

		int run = 0;
		String runPrefix = "";
		int runStart = 0;
		int runEnd = 0;
		for (Map.Entry<String, TreeSet<Integer>> entry : numbered.entrySet()) {
			int current = 0;
			Integer previous = null;
			int start = 0;
			for (int number : entry.getValue()) {
				if (previous != null && number == previous + 1) {
					current++;
				} else {
					current = 1;
					start = number;
				}

				if (current > run) {
					run = current;
					runPrefix = entry.getKey();
					runStart = start;
					runEnd = number;
				}
				previous = number;
			}
		}

		if (repeated >= threshold && repeated >= run) {
			int score = repeated - threshold + 1;
			return new DetectionResult("NAME_REPEAT", score,
					"identical username '" + repeatedName + "' seen " + repeated
							+ " times in recent joins (threshold " + threshold + ")");
		}

		if (run >= threshold) {
			int score = run - threshold + 1;
			return new DetectionResult("NAME_SEQUENCE", score,
					"sequential usernames '" + runPrefix + runStart + "'..'" + runPrefix + runEnd
							+ "' (" + run + " in recent joins, threshold " + threshold + ")");
		}

		return DetectionResult.CLEAN;
	}

	/** Small helper used by the tracker to keep only the most recent names. */
	public static List<String> last(List<String> names, int limit) {
		if (names.size() <= limit) {
			return new ArrayList<>(names);
		}
		return new ArrayList<>(names.subList(names.size() - limit, names.size()));
	}
}
