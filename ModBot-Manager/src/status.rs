use crate::logging::BotRow;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OverallState {
    Idle,
    Starting,
    Running,
    Stopping,
    Error,
}

impl OverallState {
    pub fn label(self) -> &'static str {
        match self {
            Self::Idle => "Idle",
            Self::Starting => "Starting",
            Self::Running => "Running",
            Self::Stopping => "Stopping",
            Self::Error => "Error",
        }
    }
}

pub fn overall_state(
    has_run: bool,
    stop_requested: bool,
    starting: bool,
    has_error: bool,
) -> OverallState {
    if has_error {
        OverallState::Error
    } else if stop_requested {
        OverallState::Stopping
    } else if starting {
        OverallState::Starting
    } else if has_run {
        OverallState::Running
    } else {
        OverallState::Idle
    }
}

pub fn in_play(rows: &[BotRow]) -> usize {
    rows.iter()
        .filter(|row| row.state == crate::logging::BotState::Play)
        .count()
}

pub fn format_duration(duration: Duration) -> String {
    let total = duration.as_secs();
    let hours = total / 3600;
    let minutes = (total % 3600) / 60;
    let seconds = total % 60;
    if hours > 0 {
        format!("{hours}h {:02}m {:02}s", minutes, seconds)
    } else {
        format!("{:02}m {:02}s", minutes, seconds)
    }
}

pub fn status_line(
    state: OverallState,
    rows: &[BotRow],
    elapsed: Duration,
    remaining: Option<Duration>,
) -> String {
    let playing = in_play(rows);
    let total = rows.len();
    let base = match state {
        OverallState::Running => format!("Running — {playing} of {total} bots in play"),
        other => other.label().to_string(),
    };
    let elapsed_text = format!("elapsed {}", format_duration(elapsed));
    match remaining {
        Some(remaining) if state != OverallState::Idle => {
            format!("{base} • {elapsed_text} • remaining {}", format_duration(remaining))
        }
        _ => format!("{base} • {elapsed_text}"),
    }
}

pub fn password_error(register: &str, login: &str) -> Option<&'static str> {
    if register.is_empty() || login.is_empty() {
        Some("Both password fields are required.")
    } else if register != login {
        Some("Register and login passwords differ.")
    } else {
        None
    }
}
