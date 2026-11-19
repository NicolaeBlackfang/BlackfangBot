use crate::config::Settings;
use std::fmt;
use std::path::Path;

#[derive(Clone)]
pub struct LaunchPlan {
    pub program: String,
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
}

impl fmt::Debug for LaunchPlan {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("LaunchPlan")
            .field("program", &self.program)
            .field("args", &self.args)
            .field(
                "env",
                &self
                    .env
                    .iter()
                    .map(|(key, value)| {
                        if key == "BOT_PASSWORD" {
                            (key.clone(), "***".to_string())
                        } else {
                            (key.clone(), value.clone())
                        }
                    })
                    .collect::<Vec<_>>(),
            )
            .finish()
    }
}

fn env_pair(key: &str, value: impl Into<String>) -> (String, String) {
    (key.to_string(), value.into())
}

/// Build the exact npm command and ModBot-supported environment for a run.
/// The password is present only in BOT_PASSWORD, never in args or files.
pub fn build_launch_plan(
    settings: &Settings,
    names: &[String],
    register_password: &str,
    login_password: &str,
    mods_info_file: &Path,
) -> Result<LaunchPlan, String> {
    if register_password.is_empty() || login_password.is_empty() {
        return Err("Both password fields are required.".into());
    }
    if register_password != login_password {
        return Err("Register and login passwords differ; set them to the same value.".into());
    }
    if names.is_empty() {
        return Err("At least one bot name is required.".into());
    }

    let single = names.len() == 1;
    let mut env = vec![
        env_pair("TEST_HOST", settings.host.trim()),
        env_pair("BOT_LIMIT", settings.max_bots.to_string()),
        env_pair("BOT_STAGGER_MS", settings.stagger_ms.to_string()),
        env_pair("MODS_DIR", &settings.mods_dir),
        env_pair("MODS_INFO_FILE", mods_info_file.to_string_lossy()),
        env_pair("BOT_PASSWORD", register_password),
    ];

    if single {
        env.push(env_pair("BOT_USERNAME", &names[0]));
        // Explicitly clear inherited fleet variables: ModBot's .env loader never
        // overrides values already present in the environment.
        env.push(env_pair("BOT_NAMES", ""));
        env.push(env_pair("BOT_COUNT", ""));
    } else {
        env.push(env_pair("BOT_NAMES", names.join(",")));
        env.push(env_pair("BOT_COUNT", names.len().to_string()));
        env.push(env_pair("BOT_USERNAME", &names[0]));
    }

    Ok(LaunchPlan {
        program: "npm".into(),
        args: if single {
            vec!["run".into(), "bot".into()]
        } else {
            vec!["run".into(), "fleet".into()]
        },
        env,
    })
}

pub fn build_scan_plan(settings: &Settings) -> LaunchPlan {
    LaunchPlan {
        program: "npm".into(),
        args: vec!["run".into(), "scan-mods".into()],
        env: vec![env_pair("MODS_DIR", &settings.mods_dir)],
    }
}
