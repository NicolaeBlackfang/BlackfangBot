use std::time::Instant;

pub const MASK: &str = "***";

/// Replace every known secret with *** before a child-process line is shown.
pub fn mask_line(text: &str, passwords: &[String]) -> String {
    let mut result = text.to_string();
    for secret in passwords {
        if secret.is_empty() {
            continue;
        }
        result = result.replace(secret, MASK);
    }
    result
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BotState {
    Connecting,
    Configuration,
    Play,
    Kicked,
    Error,
    Stopped,
}

impl BotState {
    pub fn label(self) -> &'static str {
        match self {
            Self::Connecting => "connecting",
            Self::Configuration => "configuration",
            Self::Play => "play",
            Self::Kicked => "kicked",
            Self::Error => "error",
            Self::Stopped => "stopped",
        }
    }
}

#[derive(Debug, Clone)]
pub struct BotRow {
    pub name: String,
    pub state: BotState,
    pub last_event: String,
    pub last_event_time: String,
    pub last_error: String,
    pub updated_at: Instant,
}

impl BotRow {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            state: BotState::Connecting,
            last_event: "waiting for process".into(),
            last_event_time: "--:--:--".into(),
            last_error: String::new(),
            updated_at: Instant::now(),
        }
    }

    pub fn connect_progress(&self) -> f32 {
        if matches!(self.state, BotState::Connecting | BotState::Configuration) {
            ((self.updated_at.elapsed().as_secs_f32() % 6.0) / 6.0).clamp(0.05, 0.95)
        } else {
            1.0
        }
    }
}

/// Map a masked log line to a bot row. Returns (bot name, state, event, error).
pub fn interpret_log_line(line: &str, names: &[String]) -> Option<(String, BotState, String, String)> {
    let name = names.iter().find(|name| line.contains(&format!("[{name}]")))?;
    let lower = line.to_ascii_lowercase();

    let (state, error) = if lower.contains("kicked") {
        (BotState::Kicked, String::new())
    } else if lower.contains("error") || lower.contains("failed") {
        (BotState::Error, line.to_string())
    } else if lower.contains("configuration") {
        (BotState::Configuration, String::new())
    } else if lower.contains("login:") || lower.contains("starting") || lower.contains("connect") {
        (BotState::Connecting, String::new())
    } else if lower.contains("spawn") || lower.contains("play") || lower.contains("authenticated") {
        (BotState::Play, String::new())
    } else if lower.contains("end:") || lower.contains("stopped") {
        (BotState::Stopped, String::new())
    } else {
        return Some((name.clone(), BotState::Connecting, line.to_string(), String::new()));
    };

    Some((name.clone(), state, line.to_string(), error))
}
