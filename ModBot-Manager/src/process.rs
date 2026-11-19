use crate::commands::{build_scan_plan, LaunchPlan};
use crate::config::Settings;
use crate::mods;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::Sender;
use std::time::{Duration, Instant};

#[derive(Debug, Clone)]
pub struct LogLine {
    pub source: &'static str,
    pub text: String,
}

pub struct RunningProcess {
    pub child: Child,
    pub plan: LaunchPlan,
    pub label: String,
    pub started_at: Instant,
    pub ends_at: Instant,
    pub stop_requested_at: Option<Instant>,
}

pub struct ScanResult {
    pub logs: Vec<String>,
    pub error: Option<String>,
}

pub struct UploadResult {
    pub messages: Vec<String>,
}

fn stream_lines(
    pipe: impl std::io::Read + Send + 'static,
    source: &'static str,
    tx: Sender<LogLine>,
) {
    std::thread::spawn(move || {
        for line in BufReader::new(pipe).lines() {
            match line {
                Ok(text) => {
                    if tx.send(LogLine { source, text }).is_err() {
                        break;
                    }
                }
                Err(err) => {
                    let _ = tx.send(LogLine {
                        source,
                        text: format!("log reader error: {err}"),
                    });
                    break;
                }
            }
        }
    });
}

pub fn spawn_child(
    plan: &LaunchPlan,
    cwd: &Path,
    log_tx: Sender<LogLine>,
) -> Result<Child, String> {
    let mut command = Command::new(&plan.program);
    command
        .args(&plan.args)
        .current_dir(cwd)
        .envs(plan.env.iter().cloned())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    // Put npm and its node child in one new process group so SIGINT reaches both.
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        unsafe {
            command.pre_exec(|| {
                if libc::setsid() == -1 {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            });
        }
    }

    let mut child = command
        .spawn()
        .map_err(|e| format!("spawn {} {}: {e}", plan.program, plan.args.join(" ")))?;

    if let Some(stdout) = child.stdout.take() {
        stream_lines(stdout, "stdout", log_tx.clone());
    }
    if let Some(stderr) = child.stderr.take() {
        stream_lines(stderr, "stderr", log_tx);
    }
    Ok(child)
}

#[cfg(unix)]
fn signal_group(pid: u32, signal: libc::c_int) -> Result<(), String> {
    let result = unsafe { libc::kill(-(pid as i32), signal) };
    if result == 0 {
        Ok(())
    } else {
        Err(format!("signal process group {pid}: {e}", e = std::io::Error::last_os_error()))
    }
}

pub fn request_stop(process: &mut RunningProcess) -> Result<(), String> {
    if process.stop_requested_at.is_some() {
        return Ok(());
    }
    #[cfg(unix)]
    {
        signal_group(process.child.id(), libc::SIGINT)?;
    }
    #[cfg(not(unix))]
    {
        process.child.kill().map_err(|e| format!("kill process: {e}"))?;
    }
    process.stop_requested_at = Some(Instant::now());
    Ok(())
}

pub fn force_stop(process: &mut RunningProcess) -> Result<(), String> {
    #[cfg(unix)]
    {
        signal_group(process.child.id(), libc::SIGKILL)?;
    }
    #[cfg(not(unix))]
    {
        process.child.kill().map_err(|e| format!("kill process: {e}"))?;
    }
    Ok(())
}

pub fn spawn_scan(settings: Settings, tx: Sender<ScanResult>) {
    std::thread::spawn(move || {
        let plan = build_scan_plan(&settings);
        let result = Command::new(&plan.program)
            .args(&plan.args)
            .current_dir(&settings.modbot_dir)
            .envs(plan.env.iter().cloned())
            .output();

        match result {
            Ok(output) => {
                let mut logs = Vec::new();
                for line in String::from_utf8_lossy(&output.stdout).lines() {
                    logs.push(format!("[scan-mods] {line}"));
                }
                for line in String::from_utf8_lossy(&output.stderr).lines() {
                    logs.push(format!("[scan-mods:stderr] {line}"));
                }
                let error = if output.status.success() {
                    None
                } else {
                    Some(format!("scan-mods exited with {}", output.status))
                };
                let _ = tx.send(ScanResult { logs, error });
            }
            Err(err) => {
                let _ = tx.send(ScanResult {
                    logs: Vec::new(),
                    error: Some(format!("spawn npm scan-mods: {err}")),
                });
            }
        }
    });
}

pub fn spawn_upload(paths: Vec<std::path::PathBuf>, mods_dir: String, tx: Sender<UploadResult>) {
    std::thread::spawn(move || {
        let messages = mods::upload_jars(&paths, &mods_dir);
        let _ = tx.send(UploadResult { messages });
    });
}

pub fn stop_grace_period() -> Duration {
    Duration::from_secs(3)
}
