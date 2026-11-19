use crate::commands::build_launch_plan;
use crate::config::{self, ServerType, Settings};
use crate::logging::{interpret_log_line, mask_line, BotRow, BotState};
use crate::logview::{infer_level, logs_to_text, visible_logs, LevelFilter, LogEntry, LogFilter};
use crate::mods::{self, ModInfo};
use crate::names::{is_valid_name, random_names, validate_names};
use crate::process::{self, LogLine, RunningProcess, ScanResult, UploadResult};
use crate::status::{overall_state, password_error, status_line, OverallState};
use crate::window::{current_geometry, WindowGeometry};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::mpsc::{self, Receiver, Sender};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug)]
enum Action {
    Save,
    Start,
    Stop,
    Restart,
    RefreshMods,
    UploadPaths,
    UploadFiles(Vec<PathBuf>),
    GenerateNames,
    AddCommon(String),
    SaveCommon,
}

#[derive(Debug, Clone)]
struct Toast {
    message: String,
    level: crate::logview::LogLevel,
    created_at: Instant,
}

pub struct App {
    settings: Settings,
    config_path: PathBuf,
    register_password: String,
    login_password: String,
    show_passwords: bool,
    log_tx: Sender<LogLine>,
    log_rx: Receiver<LogLine>,
    scan_tx: Sender<ScanResult>,
    scan_rx: Receiver<ScanResult>,
    upload_tx: Sender<UploadResult>,
    upload_rx: Receiver<UploadResult>,
    logs: Vec<LogEntry>,
    rows: Vec<BotRow>,
    running: Option<RunningProcess>,
    restart_pending: bool,
    scan_in_flight: bool,
    upload_in_flight: bool,
    starting: bool,
    mods: Vec<ModInfo>,
    jar_paths_input: String,
    common_input: String,
    status_message: String,
    startup_errors: Vec<String>,
    error_message: Option<String>,
    log_filter: LogFilter,
    auto_scroll: bool,
    toasts: Vec<Toast>,
    last_geometry: Option<WindowGeometry>,
    last_geometry_save: Instant,
}

fn command_ok(program: &str) -> bool {
    Command::new(program)
        .arg("--version")
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

fn startup_checks(settings: &Settings) -> Vec<String> {
    let mut errors = Vec::new();
    if !command_ok("node") {
        errors.push("node is missing. Install it with: sudo pacman -S nodejs npm".into());
    }
    if !command_ok("npm") {
        errors.push("npm is missing. Install it with: sudo pacman -S nodejs npm".into());
    }
    let modbot = Path::new(&settings.modbot_dir);
    if !modbot.join("package.json").is_file() {
        errors.push(format!(
            "ModBot folder is missing. Set MODBOT_DIR or edit the config: {}",
            modbot.display()
        ));
    }
    if !modbot.join("node_modules").is_dir() {
        errors.push(format!(
            "ModBot dependencies are missing. Run: cd '{}' && npm install",
            settings.modbot_dir
        ));
    }
    errors
}

fn clock_string() -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format!("{:02}:{:02}:{:02}", (seconds / 3600) % 24, (seconds / 60) % 60, seconds % 60)
}

impl App {
    pub fn new() -> Self {
        let config_path = config::config_path();
        let settings = config::load(&config_path);
        let (log_tx, log_rx) = mpsc::channel();
        let (scan_tx, scan_rx) = mpsc::channel();
        let (upload_tx, upload_rx) = mpsc::channel();
        let mods = mods::load_installed_mods(&settings.modbot_dir);
        let startup_errors = startup_checks(&settings);
        let rows = settings.names.iter().cloned().map(BotRow::new).collect();

        Self {
            settings,
            config_path,
            register_password: String::new(),
            login_password: String::new(),
            show_passwords: false,
            log_tx,
            log_rx,
            scan_tx,
            scan_rx,
            upload_tx,
            upload_rx,
            logs: Vec::new(),
            rows,
            running: None,
            restart_pending: false,
            scan_in_flight: false,
            upload_in_flight: false,
            starting: false,
            mods,
            jar_paths_input: String::new(),
            common_input: String::new(),
            status_message: "Ready.".into(),
            startup_errors,
            error_message: None,
            log_filter: LogFilter::default(),
            auto_scroll: true,
            toasts: Vec::new(),
            last_geometry: None,
            last_geometry_save: Instant::now(),
        }
    }

    fn push_log(&mut self, bot: impl Into<String>, level: crate::logview::LogLevel, text: impl Into<String>) {
        self.logs.push(LogEntry {
            bot: bot.into(),
            level,
            time: clock_string(),
            text: text.into(),
        });
        if self.logs.len() > 2000 {
            self.logs.remove(0);
        }
    }

    fn push_toast(&mut self, message: impl Into<String>, level: crate::logview::LogLevel) {
        self.toasts.push(Toast {
            message: message.into(),
            level,
            created_at: Instant::now(),
        });
        if self.toasts.len() > 5 {
            self.toasts.remove(0);
        }
        self.status_message = self.toasts.last().map(|t| t.message.clone()).unwrap_or_default();
    }

    fn form_errors(&self) -> Vec<String> {
        let mut errors = self.settings.validate();
        if let Some(error) = password_error(&self.register_password, &self.login_password) {
            errors.push(error.to_string());
        }
        errors
    }

    fn overall_state(&self) -> OverallState {
        overall_state(
            self.running.is_some(),
            self.running
                .as_ref()
                .and_then(|process| process.stop_requested_at)
                .is_some(),
            self.starting,
            self.error_message.is_some() || !self.startup_errors.is_empty(),
        )
    }

    fn timings(&self) -> (Duration, Option<Duration>) {
        let total = Duration::from_secs(self.settings.run_seconds);
        match &self.running {
            Some(process) => (
                process.started_at.elapsed(),
                total.checked_sub(process.started_at.elapsed()),
            ),
            None => (Duration::ZERO, Some(total)),
        }
    }

    fn sync_rows(&mut self) {
        let names: Vec<String> = self.rows.iter().map(|row| row.name.clone()).collect();
        if self.running.is_none() && names != self.settings.names {
            self.rows = self.settings.names.iter().cloned().map(BotRow::new).collect();
        }
    }

    fn track_geometry(&mut self, frame: &eframe::Frame, ctx: &egui::Context) {
        let geometry = current_geometry(frame, ctx.screen_rect().size());
        if Some(geometry) == self.last_geometry {
            return;
        }
        self.settings.window_width = geometry.width.max(640.0);
        self.settings.window_height = geometry.height.max(480.0);
        if let Some(x) = geometry.x {
            self.settings.window_x = Some(x);
        }
        if let Some(y) = geometry.y {
            self.settings.window_y = Some(y);
        }
        self.last_geometry = Some(geometry);
        if self.last_geometry_save.elapsed() >= Duration::from_secs(2) {
            let _ = config::save(&self.config_path, &self.settings);
            self.last_geometry_save = Instant::now();
        }
    }

    fn save_settings(&mut self) {
        match config::save(&self.config_path, &self.settings) {
            Ok(()) => {
                self.status_message = format!("Config saved: {}", self.config_path.display());
                self.push_toast("Config saved", crate::logview::LogLevel::Info);
            }
            Err(err) => {
                self.error_message = Some(err.clone());
                self.push_toast(format!("Save failed: {err}"), crate::logview::LogLevel::Error);
            }
        }
    }

    fn start(&mut self) {
        if self.running.is_some() {
            self.status_message = "A run is already active.".into();
            return;
        }
        if !self.startup_errors.is_empty() {
            self.error_message = Some("Fix the startup errors before starting.".into());
            return;
        }
        let errors = self.form_errors();
        if !errors.is_empty() {
            self.error_message = Some(format!("Cannot start: {}", errors.join(" ")));
            return;
        }

        let modbot_dir = PathBuf::from(&self.settings.modbot_dir);
        let bots_json = modbot_dir.join("bots.json");
        let bot_entries: Vec<Value> = self
            .settings
            .names
            .iter()
            .map(|name| json!({ "username": name, "version": self.settings.version }))
            .collect();
        if let Err(err) = fs::write(
            &bots_json,
            serde_json::to_string_pretty(&bot_entries).unwrap_or_else(|_| "[]".into()),
        ) {
            self.error_message = Some(format!("Cannot write bots.json: {err}"));
            return;
        }

        let mods_info_file = self
            .config_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join("mods-info.generated.json");
        if let Err(err) = mods::prepare_mods_info(&self.settings, &mods_info_file) {
            self.error_message = Some(format!("Cannot prepare mods info: {err}"));
            return;
        }

        let plan = match build_launch_plan(
            &self.settings,
            &self.settings.names,
            &self.register_password,
            &self.login_password,
            &mods_info_file,
        ) {
            Ok(plan) => plan,
            Err(err) => {
                self.error_message = Some(err);
                return;
            }
        };

        let label = format!("{} {}", plan.program, plan.args.join(" "));
        match process::spawn_child(&plan, &modbot_dir, self.log_tx.clone()) {
            Ok(child) => {
                self.rows = self.settings.names.iter().cloned().map(BotRow::new).collect();
                self.push_log("system", crate::logview::LogLevel::Info, format!("starting {label}"));
                self.running = Some(RunningProcess {
                    child,
                    plan,
                    label: label.clone(),
                    started_at: Instant::now(),
                    ends_at: Instant::now() + Duration::from_secs(self.settings.run_seconds),
                    stop_requested_at: None,
                });
                self.starting = true;
                self.error_message = None;
                self.status_message = format!("Running: {label}");
                self.push_toast("Bots starting", crate::logview::LogLevel::Info);
                self.save_silent();
            }
            Err(err) => {
                self.error_message = Some(format!("Launch failed: {err}"));
                self.push_toast("Launch failed", crate::logview::LogLevel::Error);
            }
        }
    }

    fn save_silent(&self) {
        let _ = config::save(&self.config_path, &self.settings);
    }

    fn stop_all(&mut self, reason: &str) {
        let Some(process) = self.running.as_mut() else {
            self.status_message = "No active run to stop.".into();
            return;
        };
        match process::request_stop(process) {
            Ok(()) => {
                self.status_message = format!("{reason}; stopping {}", process.label);
                self.push_toast("Stopping bots", crate::logview::LogLevel::Warning);
            }
            Err(err) => {
                self.error_message = Some(format!("Stop signal failed: {err}"));
                self.push_toast("Stop failed", crate::logview::LogLevel::Error);
            }
        }
    }

    fn refresh_mods(&mut self) {
        if self.scan_in_flight {
            self.status_message = "A mod scan is already running.".into();
            return;
        }
        self.scan_in_flight = true;
        self.status_message = "Scanning mods...".into();
        process::spawn_scan(self.settings.clone(), self.scan_tx.clone());
    }

    fn upload_paths(&mut self, paths: Vec<PathBuf>) {
        if paths.is_empty() {
            return;
        }
        if self.upload_in_flight {
            self.status_message = "A jar upload is already running.".into();
            return;
        }
        self.upload_in_flight = true;
        self.push_toast(
            format!("Uploading {} jar(s)...", paths.len()),
            crate::logview::LogLevel::Info,
        );
        process::spawn_upload(paths, self.settings.mods_dir.clone(), self.upload_tx.clone());
    }

    fn handle_actions(&mut self, actions: Vec<Action>) {
        for action in actions {
            match action {
                Action::Save => self.save_settings(),
                Action::Start => self.start(),
                Action::Stop => self.stop_all("Stop All clicked"),
                Action::Restart => {
                    if self.running.is_some() {
                        self.restart_pending = true;
                        self.stop_all("Restart clicked");
                    } else {
                        self.start();
                    }
                }
                Action::RefreshMods => self.refresh_mods(),
                Action::UploadPaths => {
                    let paths = self
                        .jar_paths_input
                        .lines()
                        .map(str::trim)
                        .filter(|line| !line.is_empty())
                        .map(PathBuf::from)
                        .collect();
                    self.jar_paths_input.clear();
                    self.upload_paths(paths);
                }
                Action::UploadFiles(files) => self.upload_paths(files),
                Action::GenerateNames => {
                    let existing: Vec<String> = self
                        .settings
                        .names
                        .iter()
                        .chain(self.settings.common_names.iter())
                        .cloned()
                        .collect();
                    let generated = random_names(
                        self.settings.bot_count,
                        self.settings.random_name_length,
                        &existing,
                    );
                    self.settings.names = generated;
                    self.rows = self.settings.names.iter().cloned().map(BotRow::new).collect();
                    self.push_toast("Random names generated", crate::logview::LogLevel::Info);
                    self.save_silent();
                }
                Action::AddCommon(name) => {
                    let key = name.to_ascii_lowercase();
                    if !self
                        .settings
                        .common_names
                        .iter()
                        .any(|existing| existing.to_ascii_lowercase() == key)
                    {
                        self.settings.common_names.push(name);
                        self.push_toast("Added to library", crate::logview::LogLevel::Info);
                        self.save_silent();
                    }
                }
                Action::SaveCommon => {
                    let name = self.common_input.trim().to_string();
                    if !is_valid_name(&name) {
                        self.error_message = Some(
                            "Common name must be 3-16 letters, digits, or underscores.".into(),
                        );
                    } else {
                        let key = name.to_ascii_lowercase();
                        if self
                            .settings
                            .common_names
                            .iter()
                            .any(|existing| existing.to_ascii_lowercase() == key)
                        {
                            self.status_message = format!("{name} is already in the library.");
                        } else {
                            self.settings.common_names.push(name);
                            self.common_input.clear();
                            self.push_toast("Saved to library", crate::logview::LogLevel::Info);
                            self.save_silent();
                        }
                    }
                }
            }
        }
    }

    fn drain_logs(&mut self) {
        let secrets = vec![self.register_password.clone(), self.login_password.clone()];
        let names = self.settings.names.clone();
        let mut incoming = Vec::new();
        while let Ok(line) = self.log_rx.try_recv() {
            incoming.push(line);
        }
        if !incoming.is_empty() {
            self.starting = false;
        }
        let mut kicked = Vec::new();
        for line in incoming {
            let masked = mask_line(&line.text, &secrets);
            let parsed = interpret_log_line(&masked, &names);
            let level = infer_level(&masked);
            if level == crate::logview::LogLevel::Error && self.error_message.is_none() {
                self.error_message = Some("Child process reported an error; see log.".into());
            }
            if let Some((name, state, event, error)) = parsed.clone() {
                if let Some(row) = self.rows.iter_mut().find(|row| row.name == name) {
                    let was_kicked = row.state == BotState::Kicked;
                    row.state = state;
                    row.last_event = event;
                    row.last_event_time = clock_string();
                    row.updated_at = Instant::now();
                    if !error.is_empty() {
                        row.last_error = error;
                    }
                    if state == BotState::Kicked && !was_kicked {
                        kicked.push(name.clone());
                    }
                }
            }
            let bot = parsed
                .as_ref()
                .map(|(name, ..)| name.clone())
                .unwrap_or_else(|| "system".into());
            let body = match parsed.as_ref() {
                Some((name, ..)) => masked.replace(&format!("[{name}]"), "").trim().to_string(),
                None => masked,
            };
            self.push_log(bot, level, body);
        }
        for name in kicked {
            self.push_toast(format!("Bot kicked: {name}"), crate::logview::LogLevel::Warning);
        }
    }

    fn drain_scan_results(&mut self) {
        while let Ok(result) = self.scan_rx.try_recv() {
            for line in result.logs {
                let level = infer_level(&line);
                self.push_log("scan-mods", level, line);
            }
            self.scan_in_flight = false;
            match result.error {
                Some(err) => {
                    self.error_message = Some(format!("Mod scan failed: {err}"));
                    self.push_toast("Scan failed", crate::logview::LogLevel::Error);
                }
                None => {
                    self.mods = mods::load_installed_mods(&self.settings.modbot_dir);
                    self.status_message = format!("Scan finished ({} mod(s)).", self.mods.len());
                    self.push_toast("Scan finished", crate::logview::LogLevel::Info);
                }
            }
        }
    }

    fn drain_upload_results(&mut self) {
        while let Ok(result) = self.upload_rx.try_recv() {
            self.upload_in_flight = false;
            let mut copied = false;
            let mut failed = false;
            for message in result.messages {
                if message.starts_with("OK") {
                    copied = true;
                } else if message.starts_with("ERROR") {
                    failed = true;
                }
                let level = infer_level(&message);
                self.push_log("mods", level, message);
            }
            if copied {
                self.push_toast("Mod copied", crate::logview::LogLevel::Info);
            }
            if failed {
                self.push_toast("Mod upload failed", crate::logview::LogLevel::Error);
            }
            if copied || failed {
                self.refresh_mods();
            }
        }
    }

    fn update_process(&mut self) {
        let mut messages = Vec::new();
        let mut exited: Option<String> = None;
        let mut unexpected_exit = false;

        if let Some(process) = self.running.as_mut() {
            if process.started_at.elapsed() >= Duration::from_secs(2) {
                self.starting = false;
            }
            if process.stop_requested_at.is_none() && Instant::now() >= process.ends_at {
                match process::request_stop(process) {
                    Ok(()) => self.status_message = "Run timer ended; stopping bots.".into(),
                    Err(err) => messages.push(format!("stop signal failed: {err}")),
                }
            }
            if let Some(requested) = process.stop_requested_at {
                if requested.elapsed() >= process::stop_grace_period() {
                    if let Err(err) = process::force_stop(process) {
                        messages.push(format!("force stop failed: {err}"));
                    }
                }
            }
            match process.child.try_wait() {
                Ok(Some(status)) => {
                    unexpected_exit = process.stop_requested_at.is_none() && !status.success();
                    exited = Some(format!("{} exited with {status}", process.label));
                }
                Ok(None) => {}
                Err(err) => exited = Some(format!("child wait error: {err}")),
            }
        }

        for message in messages {
            self.push_log("system", crate::logview::LogLevel::Error, message);
        }
        if let Some(message) = exited {
            self.push_log("system", crate::logview::LogLevel::Info, message);
            for row in &mut self.rows {
                row.state = BotState::Stopped;
                row.last_event = "stopped".into();
                row.last_event_time = clock_string();
                row.updated_at = Instant::now();
            }
            let restart = self.restart_pending;
            self.running = None;
            self.restart_pending = false;
            self.starting = false;
            self.status_message = "All bots stopped.".into();
            self.push_toast("All bots stopped", crate::logview::LogLevel::Info);
            if unexpected_exit {
                self.error_message = Some("ModBot exited unexpectedly; see log.".into());
            }
            if restart {
                self.start();
            }
        }
    }

    fn draw_toasts(&mut self, ctx: &egui::Context) {
        self.toasts
            .retain(|toast| toast.created_at.elapsed() < Duration::from_secs(4));
        let Some(toast) = self.toasts.last() else {
            return;
        };
        let color = match toast.level {
            crate::logview::LogLevel::Info => egui::Color32::GREEN,
            crate::logview::LogLevel::Warning => egui::Color32::ORANGE,
            crate::logview::LogLevel::Error => egui::Color32::RED,
        };
        let message = toast.message.clone();
        egui::Window::new("notification")
            .title_bar(false)
            .resizable(false)
            .collapsible(false)
            .anchor(egui::Align2::RIGHT_TOP, egui::vec2(-14.0, 52.0))
            .show(ctx, |ui| {
                ui.colored_label(color, message);
            });
    }

    fn draw_settings(&mut self, ui: &mut egui::Ui, actions: &mut Vec<Action>, errors: &[String]) {
        let settings = &mut self.settings;
        let register = &mut self.register_password;
        let login = &mut self.login_password;
        let show = &mut self.show_passwords;
        let common_input = &mut self.common_input;
        let jar_input = &mut self.jar_paths_input;
        let config_path = &self.config_path;

        if ui.button("Save settings").clicked() {
            actions.push(Action::Save);
        }
        ui.label(format!("Config: {}", config_path.display()));
        ui.label("No passwords are stored in this file.");
        if !errors.is_empty() {
            ui.colored_label(egui::Color32::YELLOW, format!("{} issue(s) to fix", errors.len()));
        }
        ui.separator();

        ui.collapsing("Connection and version", |ui| {
            ui.label("Server host (host or host:port)");
            ui.text_edit_singleline(&mut settings.host);
            for error in config::validate_host(&settings.host) {
                ui.colored_label(egui::Color32::RED, error);
            }
            ui.label("Minecraft version");
            ui.text_edit_singleline(&mut settings.version);
            if settings.version.trim().is_empty() {
                ui.colored_label(egui::Color32::RED, "Version is required.");
            }
            egui::ComboBox::from_label("Server type")
                .selected_text(settings.server_type.label())
                .show_ui(ui, |ui| {
                    for kind in ServerType::all() {
                        ui.selectable_value(&mut settings.server_type, kind, kind.label());
                    }
                });
            ui.label("ModBot folder (or set MODBOT_DIR before launch)");
            ui.text_edit_singleline(&mut settings.modbot_dir);
        });

        ui.collapsing("Bot count and timing", |ui| {
            ui.horizontal(|ui| {
                ui.label("Bots");
                ui.add(egui::DragValue::new(&mut settings.bot_count).range(1..=settings.max_bots.max(1)));
                ui.label("Max");
                ui.add(egui::DragValue::new(&mut settings.max_bots).range(1..=200));
            });
            if settings.bot_count > settings.max_bots.max(1) {
                settings.bot_count = settings.max_bots.max(1);
            }
            while settings.names.len() < settings.bot_count {
                settings.names.push(format!("Bot{}", settings.names.len() + 1));
            }
            if settings.names.len() > settings.bot_count {
                settings.names.truncate(settings.bot_count);
            }
            ui.horizontal(|ui| {
                ui.label("Run for");
                ui.add(egui::DragValue::new(&mut settings.run_seconds).range(1..=36000).suffix(" s"));
            });
            ui.horizontal(|ui| {
                ui.label("Stagger");
                ui.add(egui::DragValue::new(&mut settings.stagger_ms).range(0..=60000).suffix(" ms"));
            });
            ui.label(format!("Name preview: {}", settings.names.join(", ")));
        });

        ui.collapsing("Account passwords", |ui| {
            ui.label("Commands: /register <pw> <pw> and /login <pw>.");
            ui.horizontal(|ui| {
                ui.label("Register");
                ui.add_sized([170.0, 20.0], egui::TextEdit::singleline(register).password(!*show));
            });
            ui.horizontal(|ui| {
                ui.label("Login   ");
                ui.add_sized([170.0, 20.0], egui::TextEdit::singleline(login).password(!*show));
                if ui.button(if *show { "Hide" } else { "Show" }).clicked() {
                    *show = !*show;
                }
            });
            if let Some(error) = password_error(register, login) {
                ui.colored_label(egui::Color32::RED, error);
            } else {
                ui.colored_label(egui::Color32::GREEN, "Passwords match.");
            }
        });

        ui.collapsing("Bot names", |ui| {
            ui.label("3-16 letters, digits, or underscores; unique within the run.");
            let mut remove_at = None;
            for (index, name) in settings.names.iter_mut().enumerate() {
                ui.horizontal(|ui| {
                    ui.label(format!("#{}", index + 1));
                    ui.text_edit_singleline(name);
                    if ui.button("Library").clicked() {
                        actions.push(Action::AddCommon(name.clone()));
                    }
                    if ui.button("Remove").clicked() {
                        remove_at = Some(index);
                    }
                });
            }
            if let Some(index) = remove_at {
                settings.names.remove(index);
                settings.bot_count = settings.names.len().max(1);
            }
            if ui.button("Add name").clicked() {
                settings.names.push(format!("Bot{}", settings.names.len() + 1));
                settings.bot_count = settings.names.len();
            }
            for error in validate_names(&settings.names) {
                ui.colored_label(egui::Color32::RED, error);
            }

            ui.separator();
            ui.horizontal(|ui| {
                ui.label("Random length");
                ui.add(egui::Slider::new(&mut settings.random_name_length, 3..=16));
            });
            if ui.button("Generate random names").clicked() {
                actions.push(Action::GenerateNames);
            }

            ui.separator();
            ui.label("Common bots library (click to insert):");
            let library = settings.common_names.clone();
            let mut insert = None;
            for name in library.iter() {
                if ui.button(name).clicked() {
                    insert = Some(name.clone());
                }
            }
            if let Some(name) = insert {
                if settings.names.len() < settings.max_bots.max(1) {
                    settings.names.push(name);
                    settings.bot_count = settings.names.len();
                }
            }
            ui.horizontal(|ui| {
                ui.text_edit_singleline(common_input);
                if ui.button("Save to library").clicked() {
                    actions.push(Action::SaveCommon);
                }
            });
        });

        ui.collapsing("Mods", |ui| {
            ui.label("Mods directory (MODS_DIR)");
            ui.text_edit_singleline(&mut settings.mods_dir);
            ui.label("Handshake metadata only: bots do not run the mod jars.");
            if ui.button("Refresh scan (npm run scan-mods)").clicked() {
                actions.push(Action::RefreshMods);
            }
            ui.separator();
            ui.label("Drop .jar files here or paste full paths:");
            ui.text_edit_multiline(jar_input);
            if ui.button("Upload listed jars").clicked() {
                actions.push(Action::UploadPaths);
            }
        });

        ui.collapsing("Bot behavior events", |ui| {
            ui.label("Checked against ModBot's scripts and library API.");
            let mut disabled = false;
            ui.add_enabled(false, egui::Checkbox::new(&mut disabled, "Jump every N seconds"));
            ui.label(egui::RichText::new("  not implemented in ModBot yet.").small().weak());
            ui.add_enabled(false, egui::Checkbox::new(&mut disabled, "Roam around spawn"));
            ui.add_enabled(false, egui::DragValue::new(&mut settings.roam_radius).suffix(" blocks"));
            ui.label(egui::RichText::new("  not implemented in ModBot yet.").small().weak());
            ui.add_enabled(false, egui::Checkbox::new(&mut disabled, "Chat greeting on login"));
            ui.label(egui::RichText::new("  not implemented in ModBot yet.").small().weak());
            ui.label("Combat, weapons, and player targeting are intentionally excluded.");
        });
    }

    fn draw_monitor(&mut self, ui: &mut egui::Ui) {
        ui.heading("Live monitor");
        egui::ScrollArea::horizontal().show(ui, |ui| {
            egui::Grid::new("bot_monitor")
                .striped(true)
                .spacing([10.0, 6.0])
                .show(ui, |ui| {
                    ui.strong("Bot");
                    ui.strong("State");
                    ui.strong("Progress");
                    ui.strong("Last event");
                    ui.strong("Time");
                    ui.strong("Last error");
                    ui.end_row();
                    for row in &self.rows {
                        ui.label(&row.name);
                        let color = match row.state {
                            BotState::Connecting => egui::Color32::YELLOW,
                            BotState::Configuration => egui::Color32::LIGHT_BLUE,
                            BotState::Play => egui::Color32::GREEN,
                            BotState::Kicked => egui::Color32::ORANGE,
                            BotState::Error => egui::Color32::RED,
                            BotState::Stopped => egui::Color32::GRAY,
                        };
                        ui.colored_label(color, format!("● {}", row.state.label()));
                        ui.add(
                            egui::ProgressBar::new(row.connect_progress()).desired_width(70.0),
                        );
                        ui.label(&row.last_event);
                        ui.label(&row.last_event_time);
                        ui.label(&row.last_error);
                        ui.end_row();
                    }
                });
        });
    }

    fn draw_logs(&mut self, ui: &mut egui::Ui) {
        ui.heading("Live log (secrets shown as ***)");
        ui.horizontal_wrapped(|ui| {
            ui.label("Bot");
            ui.add_sized([90.0, 20.0], egui::TextEdit::singleline(&mut self.log_filter.bot));
            ui.label("Level");
            egui::ComboBox::from_id_salt("log_level")
                .selected_text(
                    self.log_filter
                        .level
                        .unwrap_or(LevelFilter::All)
                        .label(),
                )
                .show_ui(ui, |ui| {
                    for level in LevelFilter::all() {
                        ui.selectable_value(&mut self.log_filter.level, Some(level), level.label());
                    }
                });
            ui.label("Search");
            ui.add_sized([110.0, 20.0], egui::TextEdit::singleline(&mut self.log_filter.search));
            ui.checkbox(&mut self.auto_scroll, "Auto-scroll");
            if ui.button("Copy visible logs").clicked() {
                let text = {
                    let entries = visible_logs(&self.logs, &self.log_filter);
                    logs_to_text(&entries)
                };
                ui.ctx().copy_text(text);
                self.push_toast("Visible logs copied", crate::logview::LogLevel::Info);
            }
        });

        let entries: Vec<LogEntry> = visible_logs(&self.logs, &self.log_filter)
            .into_iter()
            .cloned()
            .collect();
        egui::ScrollArea::vertical()
            .stick_to_bottom(self.auto_scroll)
            .min_scrolled_height(140.0)
            .show(ui, |ui| {
                for entry in entries {
                    let color = match entry.level {
                        crate::logview::LogLevel::Info => egui::Color32::LIGHT_GRAY,
                        crate::logview::LogLevel::Warning => egui::Color32::YELLOW,
                        crate::logview::LogLevel::Error => egui::Color32::RED,
                    };
                    ui.colored_label(color, entry.display_line());
                }
            });
    }

    fn draw_mods(&self, ui: &mut egui::Ui) {
        ui.heading("Installed mods");
        ui.label(format!("{} mod(s) in report", self.mods.len()));
        egui::ScrollArea::vertical().show(ui, |ui| {
            egui::Grid::new("installed_mods")
                .striped(true)
                .spacing([8.0, 4.0])
                .show(ui, |ui| {
                    ui.strong("File");
                    ui.strong("Loader");
                    ui.strong("Mod ID");
                    ui.end_row();
                    for mod_info in &self.mods {
                        ui.label(&mod_info.file);
                        ui.label(&mod_info.loader);
                        ui.label(&mod_info.mod_id);
                        ui.end_row();
                    }
                });
        });
    }
}

impl Default for App {
    fn default() -> Self {
        Self::new()
    }
}

impl eframe::App for App {
    fn update(&mut self, ctx: &egui::Context, frame: &mut eframe::Frame) {
        let mut actions = Vec::new();
        self.sync_rows();
        self.track_geometry(frame, ctx);

        let dropped: Vec<PathBuf> = ctx.input(|input| {
            input
                .raw
                .dropped_files
                .iter()
                .filter_map(|file| file.path.clone())
                .filter(|path| {
                    path.extension()
                        .and_then(|ext| ext.to_str())
                        .map(|ext| ext.eq_ignore_ascii_case("jar"))
                        .unwrap_or(false)
                })
                .collect()
        });
        if !dropped.is_empty() {
            actions.push(Action::UploadFiles(dropped));
        }

        let errors = self.form_errors();
        let start_enabled = errors.is_empty()
            && self.startup_errors.is_empty()
            && self.running.is_none()
            && !self.scan_in_flight
            && !self.upload_in_flight;
        let (elapsed, remaining) = self.timings();
        let status_text = status_line(self.overall_state(), &self.rows, elapsed, remaining);

        // Buttons are queued here; draw_top_bar is intentionally read-only.
        egui::TopBottomPanel::top("top").show(ctx, |ui| {
            ui.horizontal_wrapped(|ui| {
                ui.heading("ModBot Manager");
                ui.separator();
                if ui.add_enabled(start_enabled, egui::Button::new("Start")).clicked() {
                    actions.push(Action::Start);
                }
                if ui.button("Stop All").clicked() {
                    actions.push(Action::Stop);
                }
                if ui.button("Restart").clicked() {
                    actions.push(Action::Restart);
                }
                ui.separator();
                let state = self.overall_state();
                let color = match state {
                    OverallState::Idle => egui::Color32::GRAY,
                    OverallState::Starting => egui::Color32::YELLOW,
                    OverallState::Running => egui::Color32::GREEN,
                    OverallState::Stopping => egui::Color32::ORANGE,
                    OverallState::Error => egui::Color32::RED,
                };
                ui.colored_label(color, format!("● {}", state.label()));
                ui.label(&status_text);
            });
            if !errors.is_empty() && !start_enabled {
                ui.colored_label(egui::Color32::YELLOW, format!("Start disabled: {}", errors[0]));
            }
            if !self.startup_errors.is_empty() {
                ui.colored_label(
                    egui::Color32::RED,
                    format!("Startup check: {}", self.startup_errors.join("  ")),
                );
            }
            if let Some(err) = &self.error_message {
                ui.colored_label(egui::Color32::RED, format!("Error: {err}"));
            }
        });

        self.draw_toasts(ctx);

        let side_width = (ctx.screen_rect().width() * 0.34).clamp(280.0, 380.0);
        egui::SidePanel::left("settings")
            .default_width(side_width)
            .min_width(280.0)
            .max_width(420.0)
            .resizable(true)
            .show(ctx, |ui| {
                egui::ScrollArea::vertical().show(ui, |ui| self.draw_settings(ui, &mut actions, &errors));
            });

        egui::CentralPanel::default().show(ctx, |ui| {
            ui.columns(2, |columns| {
                columns[0].vertical(|ui| {
                    egui::ScrollArea::vertical().show(ui, |ui| {
                        self.draw_monitor(ui);
                        ui.separator();
                        self.draw_logs(ui);
                    });
                });
                columns[1].vertical(|ui| self.draw_mods(ui));
            });
        });

        self.handle_actions(actions);
        self.update_process();
        self.drain_logs();
        self.drain_scan_results();
        self.drain_upload_results();

        if self.running.is_some() || self.scan_in_flight || self.upload_in_flight || self.starting {
            ctx.request_repaint();
        }
    }
}
