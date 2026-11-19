#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogLevel {
    Info,
    Warning,
    Error,
}

impl LogLevel {
    pub fn label(self) -> &'static str {
        match self {
            Self::Info => "info",
            Self::Warning => "warning",
            Self::Error => "error",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogEntry {
    pub bot: String,
    pub level: LogLevel,
    pub time: String,
    pub text: String,
}

impl LogEntry {
    pub fn display_line(&self) -> String {
        format!("[{}] [{}] {}", self.time, self.level.label(), self.text)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LevelFilter {
    All,
    Info,
    Warning,
    Error,
}

impl LevelFilter {
    pub fn all() -> [Self; 4] {
        [Self::All, Self::Info, Self::Warning, Self::Error]
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Info => "info",
            Self::Warning => "warning",
            Self::Error => "error",
        }
    }

    fn matches(self, level: LogLevel) -> bool {
        match self {
            Self::All => true,
            Self::Info => level == LogLevel::Info,
            Self::Warning => level == LogLevel::Warning,
            Self::Error => level == LogLevel::Error,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LogFilter {
    pub bot: String,
    pub search: String,
    pub level: Option<LevelFilter>,
}

impl LogFilter {
    pub fn matches(&self, entry: &LogEntry) -> bool {
        let bot = self.bot.trim();
        if !bot.is_empty()
            && !entry.bot.to_ascii_lowercase().contains(&bot.to_ascii_lowercase())
        {
            return false;
        }
        let search = self.search.trim();
        if !search.is_empty()
            && !entry.text.to_ascii_lowercase().contains(&search.to_ascii_lowercase())
        {
            return false;
        }
        self.level
            .map(|level| level.matches(entry.level))
            .unwrap_or(true)
    }
}

pub fn infer_level(text: &str) -> LogLevel {
    let lower = text.to_ascii_lowercase();
    if lower.contains("error")
        || lower.contains("failed")
        || lower.contains("failure")
        || lower.contains("exception")
    {
        LogLevel::Error
    } else if lower.contains("warn")
        || lower.contains("kicked")
        || lower.contains("mismatch")
        || lower.contains("not implemented")
    {
        LogLevel::Warning
    } else {
        LogLevel::Info
    }
}

pub fn visible_logs<'a>(entries: &'a [LogEntry], filter: &LogFilter) -> Vec<&'a LogEntry> {
    entries.iter().filter(|entry| filter.matches(entry)).collect()
}

pub fn logs_to_text(entries: &[&LogEntry]) -> String {
    entries
        .iter()
        .map(|entry| entry.display_line())
        .collect::<Vec<_>>()
        .join("\n")
}
