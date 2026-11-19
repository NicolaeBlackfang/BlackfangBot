use crate::config::Settings;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use zip::ZipArchive;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModInfo {
    #[serde(default)]
    pub file: String,
    #[serde(default)]
    pub loader: String,
    #[serde(default)]
    pub mod_id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub channels: Vec<Value>,
}

pub fn report_path(modbot_dir: &str) -> PathBuf {
    Path::new(modbot_dir).join("mods-info").join("mods.json")
}

pub fn load_installed_mods(modbot_dir: &str) -> Vec<ModInfo> {
    let path = report_path(modbot_dir);
    let Ok(text) = fs::read_to_string(&path) else {
        return Vec::new();
    };
    let Ok(value) = serde_json::from_str::<Value>(&text) else {
        return Vec::new();
    };
    let Some(mods) = value.get("mods").and_then(Value::as_array) else {
        return Vec::new();
    };
    mods.iter()
        .filter_map(|entry| serde_json::from_value::<ModInfo>(entry.clone()).ok())
        .collect()
}

/// Copy ModBot's scan report into the manager config dir with the selected
/// loader, then point the child process at it with MODS_INFO_FILE.
pub fn prepare_mods_info(settings: &Settings, output: &Path) -> Result<(), String> {
    let source = report_path(&settings.modbot_dir);
    let mut value: Value = match fs::read_to_string(&source) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_else(|_| json!({ "mods": [] })),
        Err(_) => json!({ "mods": [] }),
    };
    if let Some(object) = value.as_object_mut() {
        object.insert("loader".into(), settings.server_type.loader_value());
        object.insert(
            "managerServerType".into(),
            Value::String(settings.server_type.label().into()),
        );
    }
    if let Some(parent) = output.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    fs::write(output, serde_json::to_string_pretty(&value).unwrap())
        .map_err(|e| format!("write {}: {e}", output.display()))
}

pub fn validate_jar(path: &Path) -> Result<String, String> {
    if !path.is_file() {
        return Err(format!("not a file: {}", path.display()));
    }
    let file = fs::File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("{} is not a zip/jar: {e}", path.display()))?;
    let mut names = Vec::with_capacity(archive.len());
    for index in 0..archive.len() {
        match archive.by_index(index) {
            Ok(entry) => names.push(entry.name().to_string()),
            Err(err) => return Err(format!("read jar entry {}: {e}", index, e = err)),
        }
    }

    if names.iter().any(|name| name == "fabric.mod.json") {
        Ok("fabric".into())
    } else if names.iter().any(|name| name == "META-INF/mods.toml") {
        Ok("forge".into())
    } else if names
        .iter()
        .any(|name| name == "META-INF/neoforge.mods.toml")
    {
        Ok("neoforge".into())
    } else {
        Err(format!(
            "{} has no fabric.mod.json, META-INF/mods.toml, or META-INF/neoforge.mods.toml",
            path.display()
        ))
    }
}

pub fn upload_jars(paths: &[PathBuf], mods_dir: &str) -> Vec<String> {
    let mut messages = Vec::new();
    if paths.is_empty() {
        return messages;
    }
    let destination_dir = Path::new(mods_dir);
    if let Err(err) = fs::create_dir_all(destination_dir) {
        messages.push(format!("ERROR create {}: {err}", destination_dir.display()));
        return messages;
    }

    for path in paths {
        match validate_jar(path) {
            Ok(loader) => {
                let Some(file_name) = path.file_name() else {
                    messages.push(format!("ERROR no file name: {}", path.display()));
                    continue;
                };
                let destination = destination_dir.join(file_name);
                let same_file = path.canonicalize().ok() == destination.canonicalize().ok();
                if same_file {
                    messages.push(format!("OK {loader}: {} already installed", path.display()));
                    continue;
                }
                match fs::copy(path, &destination) {
                    Ok(_) => messages.push(format!(
                        "OK {loader}: copied {} -> {}",
                        path.display(),
                        destination.display()
                    )),
                    Err(err) => messages.push(format!(
                        "ERROR copy {} -> {}: {err}",
                        path.display(),
                        destination.display()
                    )),
                }
            }
            Err(err) => messages.push(format!("ERROR {err}")),
        }
    }
    messages
}
