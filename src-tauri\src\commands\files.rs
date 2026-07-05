use std::collections::HashSet;
use std::{
    fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use tauri::{AppHandle, Manager};

use crate::config::{DEFAULT_MAX_READ_BYTES, DEFAULT_MAX_WRITE_BYTES, MAX_LISTED_FILES};
use crate::security::path_guard::{
    backup_path_for, canonicalize_existing, contains_parent_traversal, ensure_inside_root,
    has_protected_component, normalize_future_path, should_skip_path,
};
use crate::types::{
    FileEntry, ProjectFileListResponse, ProjectScaffoldResponse, ProjectTemplateFileInput,
    ReadFileResponse, WriteFileResponse,
};

fn stable_content_hash(value: &str) -> String {
    let mut hash: u32 = 2166136261;
    for byte in value.as_bytes() {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(16777619);
    }
    format!("fnv1a_{hash:08x}")
}

#[tauri::command]
pub fn get_cluex_tool_root(app: AppHandle) -> Result<String, String> {
    let protected_roots = detect_protected_roots(&app);
    protected_roots
        .first()
        .map(|path| path.to_string_lossy().to_string())
        .ok_or_else(|| "Could not resolve any protected Cluex runtime root.".to_string())
}

#[tauri::command]
pub fn list_project_files(
    app: AppHandle,
    project_root: String,
    tool_root: Option<String>,
) -> Result<ProjectFileListResponse, String> {
    let mut protected_roots = detect_protected_roots(&app);
    if let Some(tool_root) = tool_root.as_deref().and_then(canonicalize_if_exists) {
        protected_roots.push(tool_root);
    }
    dedupe_paths(&mut protected_roots);
    let root = match resolve_project_listing_root(&project_root, &protected_roots)? {
        Some(root) => root,
        None => return Ok(empty_pending_project_file_list()),
    };

    if let Some(protected_root) = first_matching_protected_root(&root, &protected_roots) {
        return Err(format!(
            "Blocked: selected project is inside the Cluex protected root: {}",
            protected_root.to_string_lossy()
        ));
    }
    let mut entries = Vec::new();
    let mut visited = 0;
    let truncated = collect_files(&root, &root, &protected_roots, &mut entries, &mut visited)?;
    Ok(ProjectFileListResponse {
        entries,
        truncated,
        truncation_reason: if truncated {
            Some(format!(
                "maximum native entry count {} reached",
                MAX_LISTED_FILES
            ))
        } else {
            None
        },
        maximum_entries: MAX_LISTED_FILES,
        entries_visited: visited,
    })
}

fn resolve_project_listing_root(
    project_root: &str,
    protected_roots: &[PathBuf],
) -> Result<Option<PathBuf>, String> {
    match canonicalize_existing(project_root) {
        Ok(root) => Ok(Some(root)),
        Err(error) => {
            let future_root = normalize_future_path(project_root)?;
            if let Some(protected_root) =
                first_matching_protected_root(&future_root, protected_roots)
            {
                return Err(format!(
                    "Blocked: selected project is inside the Cluex protected root: {}",
                    protected_root.to_string_lossy()
                ));
            }
            if future_root.exists() {
                return Err(error);
            }
            Ok(None)
        }
    }
}

fn empty_pending_project_file_list() -> ProjectFileListResponse {
    ProjectFileListResponse {
        entries: Vec::new(),
        truncated: false,
        truncation_reason: Some("project root has not been created yet".to_string()),
        maximum_entries: MAX_LISTED_FILES,
        entries_visited: 0,
    }
}

#[tauri::command]
pub fn read_text_file(
    project_root: String,
    path: String,
    max_bytes: Option<u64>,
) -> Result<ReadFileResponse, String> {
    let root = canonicalize_existing(&project_root)?;
    let target = canonicalize_existing(&path)?;
    ensure_inside_root(&root, &target)?;

    let metadata = fs::metadata(&target).map_err(|error| error.to_string())?;
    if metadata.is_dir() {
        return Err("Target is a directory, not a text file.".to_string());
    }

    let limit = max_bytes.unwrap_or(DEFAULT_MAX_READ_BYTES);
    if metadata.len() > limit {
        return Err(format!(
            "File is too large to read safely: {} bytes exceeds {} bytes.",
            metadata.len(),
            limit
        ));
    }

    let content = fs::read_to_string(&target).map_err(|_| {
        "Could not read file as UTF-8 text. Binary or unsupported encoding is blocked.".to_string()
    })?;

    Ok(ReadFileResponse {
        path: target.to_string_lossy().to_string(),
        content_hash: Some(stable_content_hash(&content)),
        content,
        size_bytes: metadata.len(),
    })
}

#[tauri::command]
pub fn write_text_file(
    project_root: String,
    path: String,
    content: String,
) -> Result<WriteFileResponse, String> {
    let root = canonicalize_existing(&project_root)?;
    let future_root = normalize_future_path(&project_root)?;

    if contains_parent_traversal(&path) {
        return Err("Blocked: file path contains parent directory traversal.".to_string());
    }

    if content.len() > DEFAULT_MAX_WRITE_BYTES {
        return Err(format!(
            "Content is too large to write safely: {} bytes exceeds {} bytes.",
            content.len(),
            DEFAULT_MAX_WRITE_BYTES
        ));
    }

    let target = normalize_future_path(&path)?;
    ensure_inside_root(&future_root, &target)?;

    if has_protected_component(&future_root, &target) {
        return Err("Blocked: protected project directory cannot be written.".to_string());
    }

    let parent = target
        .parent()
        .ok_or_else(|| "Blocked: file path has no parent directory.".to_string())?;
    ensure_inside_root(&future_root, parent)?;
    if has_protected_component(&future_root, parent) {
        return Err("Blocked: protected project directory cannot be written.".to_string());
    }
    if !parent.exists() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let canonical_parent = canonicalize_existing(&parent.to_string_lossy())?;
    ensure_inside_root(&root, &canonical_parent)?;

    if target.is_dir() {
        return Err("Target is a directory, not a text file.".to_string());
    }

    if target.exists() {
        let canonical_target = canonicalize_existing(&target.to_string_lossy())?;
        ensure_inside_root(&root, &canonical_target)?;
    }

    let backup_path = if target.exists() {
        let backup = backup_path_for(&target)?;
        fs::copy(&target, &backup).map_err(|error| error.to_string())?;
        Some(backup)
    } else {
        None
    };

    fs::write(&target, content.as_bytes()).map_err(|error| error.to_string())?;
    let metadata = fs::metadata(&target).map_err(|error| error.to_string())?;
    let observed = fs::read_to_string(&target).map_err(|_| {
        "Could not verify the written file as UTF-8 text. Binary or unsupported encoding is blocked."
            .to_string()
    })?;

    Ok(WriteFileResponse {
        path: target.to_string_lossy().to_string(),
        size_bytes: metadata.len(),
        backup_path: backup_path.map(|path| path.to_string_lossy().to_string()),
        written_content_hash: Some(stable_content_hash(&observed)),
    })
}

#[tauri::command]
pub fn create_project_directory(project_root: String) -> Result<ProjectScaffoldResponse, String> {
    let root = normalize_future_path(&project_root)?;
    ensure_scaffold_target_path(&root)?;

    if root.exists() && !root.is_dir() {
        return Err("Blocked: project path exists and is not a directory.".to_string());
    }

    let mut created_directories = Vec::new();
    if !root.exists() {
        fs::create_dir_all(&root).map_err(|error| error.to_string())?;
        created_directories.push(root.to_string_lossy().to_string());
    }

    Ok(ProjectScaffoldResponse {
        project_root: root.to_string_lossy().to_string(),
        created_directories,
        created_files: Vec::new(),
        skipped_files: Vec::new(),
        message: "Project directory is ready.".to_string(),
    })
}

#[tauri::command]
pub fn write_project_template_files(
    project_root: String,
    directories: Vec<String>,
    files: Vec<ProjectTemplateFileInput>,
    allow_overwrite: Option<bool>,
) -> Result<ProjectScaffoldResponse, String> {
    let root = normalize_future_path(&project_root)?;
    ensure_scaffold_target_path(&root)?;
    let allow_overwrite = allow_overwrite.unwrap_or(false);
    if allow_overwrite {
        return Err("Blocked: template overwrite mode is disabled in Wave 1.".to_string());
    }

    let plan = preflight_template_batch(&root, &directories, &files)?;
    let stage_root = create_stage_root(&plan.destination)?;
    let stage_result = stage_template_batch(&stage_root, &plan);

    match stage_result {
        Ok((_created_directories, _created_files)) => {
            fs::rename(&stage_root, &plan.destination).map_err(|error| {
                let _ = cleanup_stage_root(&stage_root);
                format!("Blocked: atomic template publish failed: {error}")
            })?;

            let observed_files = observe_published_files(&plan.destination, &plan.files)?;
            if observed_files.len() != plan.files.len() {
                return Err(
                    "Blocked: published destination could not be observed completely.".to_string(),
                );
            }
            let published_directories =
                observe_published_directories(&plan.destination, &plan.directories)?;

            Ok(ProjectScaffoldResponse {
                project_root: plan.destination.to_string_lossy().to_string(),
                created_directories: published_directories,
                created_files: observed_files,
                skipped_files: Vec::new(),
                message: "Project template files staged, verified, and published.".to_string(),
            })
        }
        Err(error) => {
            let cleanup_error = cleanup_stage_root(&stage_root).err();
            if let Some(cleanup_error) = cleanup_error {
                Err(format!(
                    "{error} Cleanup after staged publish failure also failed: {cleanup_error}"
                ))
            } else {
                Err(error)
            }
        }
    }
}

#[derive(Debug)]
struct TemplateBatchPlan {
    destination: PathBuf,
    directories: Vec<String>,
    files: Vec<TemplateBatchFilePlan>,
}

#[derive(Debug, Clone)]
struct TemplateBatchFilePlan {
    relative_path: String,
    content: String,
    expected_hash: String,
}

fn collect_files(
    root: &Path,
    current: &Path,
    protected_roots: &[PathBuf],
    entries: &mut Vec<FileEntry>,
    entries_visited: &mut usize,
) -> Result<bool, String> {
    if entries.len() >= MAX_LISTED_FILES {
        return Ok(true);
    }

    let read_dir = fs::read_dir(current).map_err(|error| error.to_string())?;
    let mut truncated = false;
    for entry in read_dir {
        if entries.len() >= MAX_LISTED_FILES {
            truncated = true;
            break;
        }

        let entry = entry.map_err(|error| error.to_string())?;
        *entries_visited += 1;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if should_skip_path(&name) {
            continue;
        }

        let metadata = entry.metadata().map_err(|error| error.to_string())?;
        let symlink_metadata = fs::symlink_metadata(&path).map_err(|error| error.to_string())?;
        let symlink = symlink_metadata.file_type().is_symlink();
        let canonical_path = if symlink {
            path.clone()
        } else {
            fs::canonicalize(&path).map_err(|error| error.to_string())?
        };

        if current != root && is_inside_protected_root(&canonical_path, protected_roots) {
            continue;
        }

        ensure_inside_root(root, &canonical_path)?;
        entries.push(FileEntry {
            path: path.to_string_lossy().to_string(),
            is_dir: metadata.is_dir(),
            size_bytes: metadata.len(),
            modified_at: metadata
                .modified()
                .ok()
                .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                .map(|duration| duration.as_millis().to_string()),
            symlink,
        });

        if metadata.is_dir() && !symlink {
            truncated =
                collect_files(root, &path, protected_roots, entries, entries_visited)? || truncated;
        }
    }

    Ok(truncated)
}

fn detect_protected_roots(app: &AppHandle) -> Vec<PathBuf> {
    let mut protected_roots = Vec::new();

    if let Some(source_root) = development_source_root() {
        protected_roots.push(source_root);
    }

    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(parent) = current_exe.parent() {
            if let Some(path) = canonicalize_if_exists(parent.to_string_lossy().as_ref()) {
                protected_roots.push(path);
            }
        }
    }

    if let Ok(resource_dir) = app.path().resource_dir() {
        if let Some(path) = canonicalize_if_exists(resource_dir.to_string_lossy().as_ref()) {
            protected_roots.push(path);
        }
    }

    for path in [
        app.path().app_data_dir().ok(),
        app.path().app_config_dir().ok(),
        app.path().app_log_dir().ok(),
        app.path().app_cache_dir().ok(),
        app.path().app_local_data_dir().ok(),
    ]
    .into_iter()
    .flatten()
    {
        if let Some(path) = canonicalize_if_exists(path.to_string_lossy().as_ref()) {
            protected_roots.push(path);
        }
    }

    dedupe_paths(&mut protected_roots);
    protected_roots
}

fn development_source_root() -> Option<PathBuf> {
    if !cfg!(debug_assertions) {
        return None;
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let source_root = manifest_dir.parent()?;
    canonicalize_if_exists(source_root.to_string_lossy().as_ref())
}

fn canonicalize_if_exists(path: &str) -> Option<PathBuf> {
    let path = PathBuf::from(path);
    if !path.exists() {
        return None;
    }
    fs::canonicalize(path).ok()
}

fn dedupe_paths(paths: &mut Vec<PathBuf>) {
    paths.sort_by(|left, right| {
        left.to_string_lossy()
            .to_lowercase()
            .cmp(&right.to_string_lossy().to_lowercase())
    });
    paths.dedup_by(|left, right| {
        left.to_string_lossy()
            .eq_ignore_ascii_case(&right.to_string_lossy())
    });
}

fn is_inside_protected_root(path: &Path, protected_roots: &[PathBuf]) -> bool {
    first_matching_protected_root(path, protected_roots).is_some()
}

fn first_matching_protected_root<'a>(
    path: &Path,
    protected_roots: &'a [PathBuf],
) -> Option<&'a PathBuf> {
    protected_roots
        .iter()
        .find(|protected_root| path.starts_with(protected_root))
}

fn ensure_scaffold_target_path(path: &Path) -> Result<(), String> {
    if contains_parent_traversal(&path.to_string_lossy()) {
        return Err("Blocked: project path contains parent directory traversal.".to_string());
    }

    let parent = path
        .parent()
        .ok_or_else(|| "Blocked: project path has no parent directory.".to_string())?;
    canonicalize_existing(&parent.to_string_lossy())?;
    Ok(())
}

fn preflight_template_batch(
    destination: &Path,
    directories: &[String],
    files: &[ProjectTemplateFileInput],
) -> Result<TemplateBatchPlan, String> {
    if destination.exists() {
        let metadata = fs::symlink_metadata(destination).map_err(|error| error.to_string())?;
        if metadata.file_type().is_symlink() {
            return Err("Blocked: project destination is a symlink or junction.".to_string());
        }
        if metadata.is_dir() {
            return Err(
                "Blocked: project destination already exists; zero files written.".to_string(),
            );
        }
        return Err(
            "Blocked: project destination exists as a file; zero files written.".to_string(),
        );
    }

    let parent = destination
        .parent()
        .ok_or_else(|| "Blocked: project path has no parent directory.".to_string())?;
    let canonical_parent = canonicalize_existing(&parent.to_string_lossy())?;
    let destination_name = destination
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| {
            "Blocked: project destination has an invalid final path segment.".to_string()
        })?;
    let canonical_destination = canonical_parent.join(destination_name);
    if has_protected_component(&canonical_parent, &canonical_destination) {
        return Err("Blocked: project destination targets a protected directory.".to_string());
    }
    validate_windows_name(destination_name)?;

    let mut seen_paths = HashSet::new();
    let mut planned_directories = Vec::new();
    for directory in directories {
        let normalized = normalize_template_relative_path(directory)?;
        if !seen_paths.insert(normalized.to_lowercase()) {
            return Err("Blocked: duplicate template paths are not allowed.".to_string());
        }
        let target = template_target_path(destination, &normalized)?;
        if has_protected_component(destination, &target) {
            return Err(
                "Blocked: template directory targets a protected project directory.".to_string(),
            );
        }
        planned_directories.push(normalized);
    }

    let mut planned_files = Vec::new();
    for file in files {
        if file.content.len() > DEFAULT_MAX_WRITE_BYTES {
            return Err(format!(
                "Content is too large to write safely: {} bytes exceeds {} bytes.",
                file.content.len(),
                DEFAULT_MAX_WRITE_BYTES
            ));
        }
        let normalized = normalize_template_relative_path(&file.path)?;
        if !seen_paths.insert(normalized.to_lowercase()) {
            return Err("Blocked: duplicate template paths are not allowed.".to_string());
        }
        let target = template_target_path(destination, &normalized)?;
        if has_protected_component(destination, &target) {
            return Err(
                "Blocked: template file targets a protected project directory.".to_string(),
            );
        }
        planned_files.push(TemplateBatchFilePlan {
            relative_path: normalized,
            content: file.content.clone(),
            expected_hash: file
                .content_hash
                .clone()
                .unwrap_or_else(|| stable_content_hash(&file.content)),
        });
    }

    Ok(TemplateBatchPlan {
        destination: destination.to_path_buf(),
        directories: planned_directories,
        files: planned_files,
    })
}

fn normalize_template_relative_path(path: &str) -> Result<String, String> {
    if path.trim().is_empty() {
        return Err("Blocked: template path must not be empty.".to_string());
    }
    if contains_parent_traversal(path) {
        return Err("Blocked: template path contains parent directory traversal.".to_string());
    }
    let relative = PathBuf::from(path);
    if relative.is_absolute() {
        return Err("Blocked: template path must be relative.".to_string());
    }

    let mut parts = Vec::new();
    for component in relative.components() {
        match component {
            std::path::Component::Normal(value) => {
                let segment = value.to_str().ok_or_else(|| {
                    "Blocked: template path contains non-UTF8 segments.".to_string()
                })?;
                validate_windows_name(segment)?;
                parts.push(segment.to_string());
            }
            std::path::Component::CurDir => {}
            _ => return Err("Blocked: template path contains unsupported components.".to_string()),
        }
    }

    if parts.is_empty() {
        return Err("Blocked: template path must not resolve to the destination root.".to_string());
    }

    Ok(parts.join(std::path::MAIN_SEPARATOR_STR))
}

fn validate_windows_name(segment: &str) -> Result<(), String> {
    const RESERVED: [&str; 22] = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    let trimmed = segment.trim_matches([' ', '.']);
    if trimmed.is_empty() {
        return Err("Blocked: template path contains an empty or invalid segment.".to_string());
    }
    let upper = trimmed
        .split('.')
        .next()
        .unwrap_or(trimmed)
        .to_ascii_uppercase();
    if RESERVED.contains(&upper.as_str()) {
        return Err("Blocked: template path contains a reserved Windows file name.".to_string());
    }
    Ok(())
}

fn create_stage_root(destination: &Path) -> Result<PathBuf, String> {
    let parent = destination
        .parent()
        .ok_or_else(|| "Blocked: project path has no parent directory.".to_string())?;
    let destination_name = destination
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| {
            "Blocked: project destination has an invalid final path segment.".to_string()
        })?;
    let timestamp = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos();
    let stage_root = parent.join(format!(".cluex-stage-{destination_name}-{timestamp}"));
    fs::create_dir(&stage_root)
        .map_err(|error| format!("Blocked: could not create staging directory: {error}"))?;
    Ok(stage_root)
}

fn stage_template_batch(
    stage_root: &Path,
    plan: &TemplateBatchPlan,
) -> Result<(Vec<String>, Vec<String>), String> {
    let mut created_directories = vec![stage_root.to_string_lossy().to_string()];
    let mut created_files = Vec::new();

    for directory in &plan.directories {
        let target = template_target_path(stage_root, directory)?;
        fs::create_dir_all(&target)
            .map_err(|error| format!("Blocked: could not create staged directory: {error}"))?;
        created_directories.push(target.to_string_lossy().to_string());
    }

    for file in &plan.files {
        let target = template_target_path(stage_root, &file.relative_path)?;
        if let Some(parent) = target.parent() {
            if !parent.exists() {
                fs::create_dir_all(parent).map_err(|error| {
                    format!("Blocked: could not create staged parent directory: {error}")
                })?;
                created_directories.push(parent.to_string_lossy().to_string());
            }
        }
        fs::write(&target, file.content.as_bytes())
            .map_err(|error| format!("Blocked: could not write staged template file: {error}"))?;
        let observed = fs::read_to_string(&target)
            .map_err(|error| format!("Blocked: could not verify staged template file: {error}"))?;
        let observed_hash = stable_content_hash(&observed);
        if observed_hash != file.expected_hash {
            return Err(format!(
                "Blocked: staged template hash mismatch for {}.",
                file.relative_path
            ));
        }
        created_files.push(target.to_string_lossy().to_string());
    }

    if created_files.len() != plan.files.len() {
        return Err(
            "Blocked: staged file count does not match the planned template file count."
                .to_string(),
        );
    }

    Ok((dedupe_preserve_order(created_directories), created_files))
}

fn observe_published_files(
    destination: &Path,
    planned_files: &[TemplateBatchFilePlan],
) -> Result<Vec<String>, String> {
    let mut observed_files = Vec::new();
    for file in planned_files {
        let target = template_target_path(destination, &file.relative_path)?;
        let observed = fs::read_to_string(&target).map_err(|error| {
            format!("Blocked: published template file could not be observed: {error}")
        })?;
        let observed_hash = stable_content_hash(&observed);
        if observed_hash != file.expected_hash {
            return Err(format!(
                "Blocked: published template hash mismatch for {}.",
                file.relative_path
            ));
        }
        observed_files.push(target.to_string_lossy().to_string());
    }
    Ok(observed_files)
}

fn observe_published_directories(
    destination: &Path,
    planned_directories: &[String],
) -> Result<Vec<String>, String> {
    let mut observed = vec![destination.to_string_lossy().to_string()];
    for directory in planned_directories {
        let target = template_target_path(destination, directory)?;
        let metadata = fs::metadata(&target).map_err(|error| {
            format!("Blocked: published template directory could not be observed: {error}")
        })?;
        if !metadata.is_dir() {
            return Err(format!(
                "Blocked: published template directory is missing or invalid: {}.",
                directory
            ));
        }
        observed.push(target.to_string_lossy().to_string());
    }
    Ok(dedupe_preserve_order(observed))
}

fn cleanup_stage_root(stage_root: &Path) -> Result<(), String> {
    if stage_root.exists() {
        fs::remove_dir_all(stage_root).map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn dedupe_preserve_order(paths: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut deduped = Vec::new();
    for path in paths {
        let key = path.to_lowercase();
        if seen.insert(key) {
            deduped.push(path);
        }
    }
    deduped
}

fn template_target_path(root: &Path, relative_path: &str) -> Result<PathBuf, String> {
    if contains_parent_traversal(relative_path) {
        return Err("Blocked: template path contains parent directory traversal.".to_string());
    }
    let relative = PathBuf::from(relative_path);
    if relative.is_absolute() {
        return Err("Blocked: template path must be relative.".to_string());
    }
    let target = root.join(relative);
    if !target.starts_with(root) {
        return Err("Blocked: target is outside the active project root.".to_string());
    }
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn stable_content_hash_uses_utf8_bytes() {
        let vectors = [
            ("hello", "fnv1a_4f9f2cab"),
            ("ข้อความทดสอบ", "fnv1a_3b5b7cd4"),
            ("<h1>สวัสดี</h1>", "fnv1a_0eed718b"),
            ("emoji 😀", "fnv1a_a2133a36"),
            ("CRLF text\r\nline", "fnv1a_c2f61a90"),
            ("LF text\nline", "fnv1a_a7a81bae"),
            ("", "fnv1a_811c9dc5"),
        ];

        for (value, expected) in vectors {
            assert_eq!(
                stable_content_hash(value),
                expected,
                "vector mismatch for {value:?}"
            );
        }
    }

    #[test]
    fn write_inside_project_creates_parent_directory() {
        let root = temp_project_root("write-inside");
        fs::create_dir_all(&root).expect("create root");
        let target = root.join("src").join("generated.txt");

        let result = write_text_file(
            root.to_string_lossy().to_string(),
            target.to_string_lossy().to_string(),
            "hello".to_string(),
        )
        .expect("write file");

        assert_eq!(result.size_bytes, 5);
        assert_eq!(fs::read_to_string(target).expect("read"), "hello");
        cleanup(&root);
    }

    #[test]
    fn write_outside_project_is_rejected() {
        let root = temp_project_root("write-outside-root");
        let outside = temp_project_root("write-outside-target");
        fs::create_dir_all(&root).expect("create root");
        fs::create_dir_all(&outside).expect("create outside");

        let result = write_text_file(
            root.to_string_lossy().to_string(),
            outside.join("file.txt").to_string_lossy().to_string(),
            "nope".to_string(),
        );

        assert!(result.is_err());
        cleanup(&root);
        cleanup(&outside);
    }

    #[test]
    fn write_with_traversal_is_rejected() {
        let root = temp_project_root("write-traversal");
        fs::create_dir_all(&root).expect("create root");

        let result = write_text_file(
            root.to_string_lossy().to_string(),
            root.join("..")
                .join("outside.txt")
                .to_string_lossy()
                .to_string(),
            "nope".to_string(),
        );

        assert!(result.is_err());
        cleanup(&root);
    }

    #[test]
    fn write_through_symlinked_directory_outside_root_is_rejected() {
        let root = temp_project_root("write-symlink-root");
        let outside = temp_project_root("write-symlink-outside");
        fs::create_dir_all(&root).expect("create root");
        fs::create_dir_all(&outside).expect("create outside");
        let link = root.join("linked-outside");

        if create_directory_symlink(&outside, &link).is_err() {
            cleanup(&root);
            cleanup(&outside);
            return;
        }

        let result = write_text_file(
            root.to_string_lossy().to_string(),
            link.join("escaped.txt").to_string_lossy().to_string(),
            "nope".to_string(),
        );

        assert!(result.is_err());
        assert!(!outside.join("escaped.txt").exists());
        cleanup(&root);
        cleanup(&outside);
    }

    #[test]
    fn list_project_files_rejects_tool_root_selection() {
        let root = temp_project_root("tool-root");
        fs::create_dir_all(&root).expect("create root");

        assert!(first_matching_protected_root(&root, std::slice::from_ref(&root)).is_some());
        cleanup(&root);
    }

    #[test]
    fn list_project_files_treats_missing_future_root_as_empty() {
        let root = temp_project_root("pending-project-root");

        let resolved =
            resolve_project_listing_root(root.to_string_lossy().as_ref(), &[]).expect("resolve");

        assert!(resolved.is_none());
        let response = empty_pending_project_file_list();
        assert!(response.entries.is_empty());
        assert_eq!(response.entries_visited, 0);
        assert_eq!(
            response.truncation_reason.as_deref(),
            Some("project root has not been created yet")
        );
        assert!(!root.exists());
    }

    #[test]
    fn list_project_files_still_blocks_missing_future_root_under_protected_root() {
        let protected = temp_project_root("protected-future-root");
        let future_child = protected.join("future-child");

        let result = resolve_project_listing_root(
            future_child.to_string_lossy().as_ref(),
            std::slice::from_ref(&protected),
        );

        assert!(result
            .expect_err("protected future root rejects")
            .contains("protected root"));
        assert!(!future_child.exists());
    }

    #[test]
    fn template_write_blocks_non_empty_destination_before_any_write() {
        let root = temp_project_root("template-non-empty");
        fs::create_dir_all(&root).expect("create root");
        fs::write(root.join("existing.txt"), "keep").expect("existing");

        let result = write_project_template_files(
            root.to_string_lossy().to_string(),
            vec!["src".to_string()],
            vec![ProjectTemplateFileInput {
                path: "src/main.ts".to_string(),
                content: "console.log('nope');".to_string(),
                content_hash: None,
            }],
            Some(false),
        );

        assert!(result.is_err());
        assert!(!root.join("src").exists());
        assert_eq!(
            fs::read_to_string(root.join("existing.txt")).expect("read"),
            "keep"
        );
        cleanup(&root);
    }

    #[test]
    fn template_write_blocks_existing_empty_destination_before_any_write() {
        let root = temp_project_root("template-empty-destination");
        fs::create_dir_all(&root).expect("create root");

        let result = write_project_template_files(
            root.to_string_lossy().to_string(),
            vec!["src".to_string()],
            vec![ProjectTemplateFileInput {
                path: "src/main.ts".to_string(),
                content: "console.log('nope');".to_string(),
                content_hash: None,
            }],
            Some(false),
        );

        assert!(result.is_err());
        assert_eq!(
            fs::read_dir(&root).expect("read dir").count(),
            0,
            "destination must remain untouched",
        );
        cleanup(&root);
    }

    #[test]
    fn template_write_blocks_existing_file_destination_before_any_write() {
        let parent = temp_project_root("template-file-destination-parent");
        fs::create_dir_all(&parent).expect("create parent");
        let target = parent.join("cluex-project");
        fs::write(&target, "existing").expect("write file target");

        let result = write_project_template_files(
            target.to_string_lossy().to_string(),
            vec!["src".to_string()],
            vec![ProjectTemplateFileInput {
                path: "src/main.ts".to_string(),
                content: "console.log('nope');".to_string(),
                content_hash: None,
            }],
            Some(false),
        );

        assert!(result.is_err());
        assert_eq!(
            fs::read_to_string(&target).expect("read target"),
            "existing"
        );
        cleanup(&parent);
    }

    #[test]
    fn template_write_blocks_invalid_relative_path_before_any_write() {
        let target = temp_project_root("template-invalid-path");

        let result = write_project_template_files(
            target.to_string_lossy().to_string(),
            vec![],
            vec![ProjectTemplateFileInput {
                path: "../outside.txt".to_string(),
                content: "nope".to_string(),
                content_hash: None,
            }],
            Some(false),
        );

        assert!(result.is_err());
        assert!(!target.exists());
    }

    #[test]
    fn template_write_publishes_only_after_stage_verification() {
        let target = temp_project_root("template-stage-publish");

        let result = write_project_template_files(
            target.to_string_lossy().to_string(),
            vec!["src".to_string()],
            vec![
                ProjectTemplateFileInput {
                    path: "src/main.ts".to_string(),
                    content: "console.log('ok');".to_string(),
                    content_hash: Some(stable_content_hash("console.log('ok');")),
                },
                ProjectTemplateFileInput {
                    path: "README.md".to_string(),
                    content: "# Hello\n".to_string(),
                    content_hash: Some(stable_content_hash("# Hello\n")),
                },
            ],
            Some(false),
        )
        .expect("publish template");

        assert!(target.exists());
        assert_eq!(
            fs::read_to_string(target.join("src").join("main.ts")).expect("read main"),
            "console.log('ok');"
        );
        assert_eq!(
            fs::read_to_string(target.join("README.md")).expect("read readme"),
            "# Hello\n"
        );
        assert!(
            result
                .created_directories
                .iter()
                .all(|path| !path.contains(".cluex-stage-")),
            "staging paths must not leak into the final result"
        );
        cleanup(&target);
    }

    #[test]
    fn template_write_hash_mismatch_prevents_publish_and_cleans_stage() {
        let target = temp_project_root("template-hash-mismatch");
        let parent = target.parent().expect("parent").to_path_buf();

        let result = write_project_template_files(
            target.to_string_lossy().to_string(),
            vec!["src".to_string()],
            vec![ProjectTemplateFileInput {
                path: "src/main.ts".to_string(),
                content: "console.log('ok');".to_string(),
                content_hash: Some("fnv1a_deadbeef".to_string()),
            }],
            Some(false),
        );

        assert!(result.is_err());
        assert!(!target.exists(), "destination must not be published");
        let target_name = target
            .file_name()
            .and_then(|value| value.to_str())
            .expect("target file name");
        let stage_count = fs::read_dir(parent)
            .expect("read parent")
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                let name = entry.file_name().to_string_lossy().to_string();
                name.contains(".cluex-stage-") && name.contains(target_name)
            })
            .count();
        assert_eq!(stage_count, 0, "staging directory must be cleaned");
    }

    #[test]
    fn list_project_files_reports_native_truncation() {
        let root = temp_project_root("scan-truncated");
        fs::create_dir_all(&root).expect("create root");
        for index in 0..(MAX_LISTED_FILES + 3) {
            fs::write(root.join(format!("file-{index}.txt")), "x").expect("write");
        }
        let canonical_root = fs::canonicalize(&root).expect("canonical root");

        let mut entries = Vec::new();
        let mut visited = 0;
        let truncated = collect_files(
            &canonical_root,
            &canonical_root,
            &[],
            &mut entries,
            &mut visited,
        )
        .expect("list");

        assert_eq!(entries.len(), MAX_LISTED_FILES);
        assert!(truncated);
        assert!(visited >= MAX_LISTED_FILES);
        cleanup(&root);
    }

    #[test]
    fn protected_subtree_is_excluded_from_broad_scan() {
        let root = temp_project_root("broad-scan");
        let protected = root.join("cluex-protected");
        fs::create_dir_all(root.join("src")).expect("create src");
        fs::create_dir_all(protected.join("secret")).expect("create protected");
        fs::write(root.join("src").join("main.ts"), "export const ok = true;").expect("write");
        fs::write(protected.join("secret").join("dont-read.txt"), "nope").expect("write");
        let canonical_root = fs::canonicalize(&root).expect("canonical root");
        let canonical_protected = fs::canonicalize(&protected).expect("canonical protected");

        let mut entries = Vec::new();
        let mut visited = 0;
        let truncated = collect_files(
            &canonical_root,
            &canonical_root,
            &[canonical_protected],
            &mut entries,
            &mut visited,
        )
        .expect("collect");

        assert!(!truncated);
        assert!(entries.iter().any(
            |entry| entry.path.ends_with("src\\main.ts") || entry.path.ends_with("src/main.ts")
        ));
        assert!(!entries
            .iter()
            .any(|entry| entry.path.contains("dont-read.txt")));
        cleanup(&root);
    }

    fn temp_project_root(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        std::env::temp_dir().join(format!("cluex-{name}-{stamp}"))
    }

    fn cleanup(path: &Path) {
        let _ = fs::remove_dir_all(path);
    }

    #[cfg(unix)]
    fn create_directory_symlink(target: &Path, link: &Path) -> std::io::Result<()> {
        std::os::unix::fs::symlink(target, link)
    }

    #[cfg(windows)]
    fn create_directory_symlink(target: &Path, link: &Path) -> std::io::Result<()> {
        std::os::windows::fs::symlink_dir(target, link)
    }
}
