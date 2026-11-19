use directories::ProjectDirs;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_VERSION: &str = "26.1.2";
pub const DEFAULT_MODS_DIR: &str = "/home/.minecraft/mods";
pub const DEFAULT_MAX_BOTS: usize = 20;

pub fn default_modbot_dir() -> String {
    if let Ok(dir) = std::env::var("MODBOT_DIR") {
        if !dir.trim().is_empty() {
            return dir;
        }
    }
    "ModBot".into()
}

/// Validate an optional `host:port` string. Bracketed IPv6 is supported.
pub fn validate_host(value: &str) -> Vec<String> {
    let host = value.trim();
    if host.is_empty() {
        return vec!["Server host is required.".into()];
    }
    let mut errors = Vec::new();
    let port_part = if host.starts_with('[') {
        match host.find(']') {
            Some(end) => {
                let rest = &host[end + 1..];
                if rest.is_empty() {
                    None
                } else if let Some(port) = rest.strip_prefix(':') {
                    Some(port)
                } else {
                    errors.push("Invalid host: expected '[::1]:25565' for IPv6 with a port.".into());
                    None
                }
            }
            None => {
                errors.push("Invalid host: missing ']' in IPv6 address.".into());
                None
            }
        }
    } else {
        match host.rsplit_once(':') {
            Some((before, port)) if !before.contains(':') && !port.is_empty() => Some(port),
            _ => None,
        }
    };

    if let Some(port) = port_part {
        if !port.bytes().all(|byte| byte.is_ascii_digit()) {
            errors.push("Port must be a number from 1 to 65535.".into());
        } else {
            match port.parse::<u16>() {
                Ok(0) | Err(_) => errors.push("Port must be in range 1-65535.".into()),
                Ok(_) => {}
            }
        }
    }
    errors
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ServerType {
    Fabric,
    Forge,
    NeoForge,
    Vanilla,
}

impl ServerType {
    pub fn label(self) -> &'static str {
        match self {
            Self::Fabric => "Fabric",
            Self::Forge => "Forge",
            Self::NeoForge => "NeoForge",
            Self::Vanilla => "Vanilla",
        }
    }

    pub fn all() -> [Self; 4] {
        [Self::Fabric, Self::Forge, Self::NeoForge, Self::Vanilla]
    }

    /// Value written into the generated ModBot mods-info report.
    pub fn loader_value(self) -> serde_json::Value {
        match self {
            Self::Fabric => serde_json::Value::String("fabric".into()),
            Self::Forge => serde_json::Value::String("forge".into()),
            Self::NeoForge => serde_json::Value::String("neoforge".into()),
            Self::Vanilla => serde_json::Value::Null,
        }
    }
}

/// Saved settings. Deliberately contains no password fields.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub modbot_dir: String,
    pub mods_dir: String,
    pub host: String,
    pub version: String,
    pub server_type: ServerType,
    pub bot_count: usize,
    pub max_bots: usize,
    pub run_seconds: u64,
    pub stagger_ms: u64,
    pub random_name_length: usize,
    pub names: Vec<String>,
    pub common_names: Vec<String>,
    pub roam_radius: f32,
    pub window_x: Option<i32>,
    pub window_y: Option<i32>,
    pub window_width: f32,
    pub window_height: f32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            modbot_dir: default_modbot_dir(),
            mods_dir: DEFAULT_MODS_DIR.into(),
            host: String::new(),
            version: DEFAULT_VERSION.into(),
            server_type: ServerType::Fabric,
            bot_count: 1,
            max_bots: DEFAULT_MAX_BOTS,
            run_seconds: 60,
            stagger_ms: 2000,
            random_name_length: 6,
            names: vec!["MyBot".into()],
            common_names: Vec::new(),
            roam_radius: 10.0,
            window_x: None,
            window_y: None,
            window_width: 1100.0,
            window_height: 740.0,
        }
    }
}

impl Settings {
    pub fn validate(&self) -> Vec<String> {
        let mut errors = Vec::new();
        errors.extend(validate_host(&self.host));
        if self.version.trim().is_empty() {
            errors.push("Minecraft version is required.".into());
        }
        if self.bot_count == 0 || self.bot_count > self.max_bots.max(1) {
            errors.push(format!(
                "Bot count must be between 1 and {}.",
                self.max_bots.max(1)
            ));
        }
        if self.names.len() != self.bot_count {
            errors.push(format!(
                "Name list has {} entries but bot count is {}.",
                self.names.len(),
                self.bot_count
            ));
        }
        if self.random_name_length < 3 || self.random_name_length > 16 {
            errors.push("Random name length must be between 3 and 16.".into());
        }
        errors.extend(crate::names::validate_names(&self.names));
        errors
    }
}

pub fn config_path() -> PathBuf {
    if let Some(project) = ProjectDirs::from("", "", "modbot-manager") {
        project.config_dir().join("config.json")
    } else {
        PathBuf::from("modbot-manager").join("config.json")
    }
}

pub fn load(path: &Path) -> Settings {
    match fs::read_to_string(path) {
        Ok(text) => match serde_json::from_str::<Settings>(&text) {
            Ok(settings) => settings,
            Err(err) => {
                eprintln!("[modbot-manager] could not parse {}: {}", path.display(), err);
                Settings::default()
            }
        },
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Settings::default(),
        Err(err) => {
            eprintln!("[modbot-manager] could not read {}: {}", path.display(), err);
            Settings::default()
        }
    }
}

pub fn save(path: &Path, settings: &Settings) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    let text = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("serialize settings: {e}"))?;
    fs::write(path, text).map_err(|e| format!("write {}: {e}", path.display()))
}
