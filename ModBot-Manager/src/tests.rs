use crate::commands::build_launch_plan;
use crate::config::{self, ServerType, Settings};
use crate::logging::{mask_line, BotRow, BotState};
use crate::logview::{
    infer_level, logs_to_text, visible_logs, LevelFilter, LogEntry, LogFilter, LogLevel,
};
use crate::names::{is_valid_name, random_names_with_seed, validate_names};
use crate::status::{
    format_duration, overall_state, password_error, status_line, OverallState,
};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

fn temp_dir(label: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path = std::env::temp_dir().join(format!("modbot-manager-{label}-{nanos}"));
    fs::create_dir_all(&path).unwrap();
    path
}

#[test]
fn name_validation_rules() {
    assert!(is_valid_name("Abc123"));
    assert!(is_valid_name("a_b"));
    assert!(!is_valid_name("ab"));
    assert!(!is_valid_name("abcdefghijklmnopq"));
    assert!(!is_valid_name("bad-name"));
    assert!(!is_valid_name("bad name"));

    let errors = validate_names(&[
        "BotOne".into(),
        "botone".into(),
        "x".into(),
        "Bad-Name".into(),
    ]);
    assert!(errors.iter().any(|e| e.contains("Duplicate")));
    assert_eq!(errors.iter().filter(|e| e.contains("3-16")).count(), 2);
}

#[test]
fn random_names_are_six_chars_valid_and_unique() {
    let existing = vec!["Existing".to_string()];
    let names = random_names_with_seed(20, 6, &existing, 12_345);
    assert_eq!(names.len(), 20);
    let mut seen = std::collections::HashSet::new();
    for name in &names {
        assert_eq!(name.len(), 6);
        assert!(is_valid_name(name));
        assert!(seen.insert(name.to_ascii_lowercase()));
        assert!(!existing.iter().any(|old| old == name));
    }
}

#[test]
fn config_round_trip_has_no_passwords() {
    let dir = temp_dir("config");
    let path = dir.join("config.json");
    let settings = Settings {
        host: "example.org:25570".into(),
        server_type: ServerType::NeoForge,
        bot_count: 3,
        names: vec!["Alpha1".into(), "Beta2".into(), "Gamma3".into()],
        common_names: vec!["Alpha1".into()],
        ..Default::default()
    };

    config::save(&path, &settings).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(!text.to_ascii_lowercase().contains("password"));
    assert!(!text.contains("secret-value"));
    assert!(text.contains("example.org:25570"));
    assert!(text.contains("neoforge"));

    let loaded = config::load(&path);
    assert_eq!(loaded.host, settings.host);
    assert_eq!(loaded.server_type, ServerType::NeoForge);
    assert_eq!(loaded.names, settings.names);
    assert_eq!(loaded.common_names, settings.common_names);

    fs::remove_dir_all(dir).ok();
}

#[test]
fn launch_plan_single_bot_keeps_password_only_in_env() {
    let settings = Settings {
        host: "host.example:25570".into(),
        mods_dir: "/tmp/mods".into(),
        max_bots: 20,
        stagger_ms: 500,
        ..Default::default()
    };
    let names = vec!["SoloBot".into()];
    let secret = "super-secret-value";
    let plan = build_launch_plan(
        &settings,
        &names,
        secret,
        secret,
        Path::new("/tmp/mods-info.generated.json"),
    )
    .unwrap();

    assert_eq!(plan.program, "npm");
    assert_eq!(plan.args, vec!["run", "bot"]);
    assert!(!plan.args.iter().any(|arg| arg.contains(secret)));
    let env: HashMap<_, _> = plan.env.iter().cloned().collect();
    assert_eq!(env.get("BOT_PASSWORD").unwrap(), secret);
    assert_eq!(env.get("TEST_HOST").unwrap(), "host.example:25570");
    assert_eq!(env.get("BOT_USERNAME").unwrap(), "SoloBot");
    assert_eq!(env.get("BOT_NAMES").unwrap(), "");
    assert_eq!(env.get("BOT_COUNT").unwrap(), "");
    assert_eq!(env.get("BOT_LIMIT").unwrap(), "20");
    assert_eq!(env.get("BOT_STAGGER_MS").unwrap(), "500");
    assert_eq!(env.get("MODS_DIR").unwrap(), "/tmp/mods");
    assert_eq!(
        env.get("MODS_INFO_FILE").unwrap(),
        "/tmp/mods-info.generated.json"
    );
    assert!(!format!("{plan:?}").contains(secret));
}

#[test]
fn launch_plan_fleet_uses_supported_env_vars() {
    let settings = Settings::default();
    let names = vec!["Alpha1".into(), "Beta2".into()];
    let secret = "fleet-secret";
    let plan = build_launch_plan(
        &settings,
        &names,
        secret,
        secret,
        Path::new("/tmp/mods-info.generated.json"),
    )
    .unwrap();

    assert_eq!(plan.args, vec!["run", "fleet"]);
    let env: HashMap<_, _> = plan.env.iter().cloned().collect();
    assert_eq!(env.get("BOT_NAMES").unwrap(), "Alpha1,Beta2");
    assert_eq!(env.get("BOT_COUNT").unwrap(), "2");
    assert_eq!(env.get("BOT_PASSWORD").unwrap(), secret);
    assert!(build_launch_plan(
        &settings,
        &names,
        "one",
        "two",
        Path::new("/tmp/mods-info.generated.json")
    )
    .is_err());
}

#[test]
fn log_masking_replaces_every_secret() {
    let passwords = vec!["hunter2".into(), "other".into()];
    assert_eq!(
        mask_line("/register hunter2 hunter2 and /login other", &passwords),
        "/register *** *** and /login ***"
    );
    assert_eq!(mask_line("nothing to hide", &passwords), "nothing to hide");
    assert_eq!(mask_line("value: other", &["".into()]), "value: other");
}

#[test]
fn overall_state_precedence() {
    assert_eq!(overall_state(false, false, false, false), OverallState::Idle);
    assert_eq!(overall_state(true, false, false, false), OverallState::Running);
    assert_eq!(overall_state(true, true, false, false), OverallState::Stopping);
    assert_eq!(overall_state(false, false, true, false), OverallState::Starting);
    assert_eq!(overall_state(true, true, true, true), OverallState::Error);
    assert_eq!(overall_state(false, false, false, true), OverallState::Error);
}

#[test]
fn status_line_reports_playing_and_remaining() {
    let mut rows: Vec<BotRow> = ["Alpha", "Beta", "Gamma"]
        .iter()
        .map(|name| BotRow::new(*name))
        .collect();
    rows[0].state = BotState::Play;
    rows[2].state = BotState::Play;

    let line = status_line(
        OverallState::Running,
        &rows,
        Duration::from_secs(65),
        Some(Duration::from_secs(35)),
    );
    assert_eq!(
        line,
        "Running — 2 of 3 bots in play • elapsed 01m 05s • remaining 00m 35s"
    );

    let idle = status_line(OverallState::Idle, &rows, Duration::ZERO, Some(Duration::from_secs(30)));
    assert_eq!(idle, "Idle • elapsed 00m 00s");
}

#[test]
fn duration_formatting() {
    assert_eq!(format_duration(Duration::from_secs(0)), "00m 00s");
    assert_eq!(format_duration(Duration::from_secs(59)), "00m 59s");
    assert_eq!(format_duration(Duration::from_secs((3 * 3600) + (4 * 60) + 5)), "3h 04m 05s");
}

#[test]
fn log_filter_by_bot_level_and_search() {
    let entries = vec![
        LogEntry {
            bot: "Alpha".into(),
            level: LogLevel::Info,
            time: "12:00:00".into(),
            text: "joined play".into(),
        },
        LogEntry {
            bot: "Beta".into(),
            level: LogLevel::Error,
            time: "12:00:01".into(),
            text: "connection failed".into(),
        },
        LogEntry {
            bot: "Alpha".into(),
            level: LogLevel::Warning,
            time: "12:00:02".into(),
            text: "was kicked".into(),
        },
    ];

    let mut filter = LogFilter::default();
    assert_eq!(visible_logs(&entries, &filter).len(), 3);

    filter.bot = "alpha".into();
    assert_eq!(visible_logs(&entries, &filter).len(), 2);

    filter.level = Some(LevelFilter::Warning);
    let visible = visible_logs(&entries, &filter);
    assert_eq!(visible.len(), 1);
    assert_eq!(visible[0].text, "was kicked");
    assert_eq!(
        logs_to_text(&visible),
        "[12:00:02] [warning] was kicked"
    );

    filter.bot.clear();
    filter.level = Some(LevelFilter::Error);
    filter.search = "FAILED".into();
    let visible = visible_logs(&entries, &filter);
    assert_eq!(visible.len(), 1);
    assert_eq!(visible[0].bot, "Beta");
}

#[test]
fn infer_levels_from_text() {
    assert_eq!(infer_level("connected to server"), LogLevel::Info);
    assert_eq!(infer_level("Kicked by server"), LogLevel::Warning);
    assert_eq!(infer_level("failed to connect"), LogLevel::Error);
}

#[test]
fn host_port_validation() {
    assert!(config::validate_host("example.org:25565").is_empty());
    assert!(config::validate_host("localhost").is_empty());
    assert!(config::validate_host("[::1]:25565").is_empty());
    assert!(config::validate_host("example.org:0")
        .iter()
        .any(|e| e.contains("1-65535")));
    assert!(config::validate_host("example.org:70000")
        .iter()
        .any(|e| e.contains("1-65535")));
    assert!(config::validate_host("example.org:abc")
        .iter()
        .any(|e| e.contains("number")));
    assert!(!config::validate_host("").is_empty());
}

#[test]
fn password_validation_requires_match() {
    assert!(password_error("", "").is_some());
    assert!(password_error("same", "same").is_none());
    assert!(password_error("one", "two")
        .unwrap()
        .contains("differ"));
}

#[test]
fn config_round_trip_keeps_window_geometry() {
    let dir = temp_dir("geometry");
    let path = dir.join("config.json");
    let settings = Settings {
        window_x: Some(120),
        window_y: Some(80),
        window_width: 1024.0,
        window_height: 700.0,
        ..Default::default()
    };
    config::save(&path, &settings).unwrap();
    let loaded = config::load(&path);
    assert_eq!(loaded.window_x, Some(120));
    assert_eq!(loaded.window_y, Some(80));
    assert_eq!(loaded.window_width, 1024.0);
    assert_eq!(loaded.window_height, 700.0);
    fs::remove_dir_all(dir).ok();
}
