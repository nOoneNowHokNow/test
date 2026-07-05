use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

pub fn should_skip_path(name: &str) -> bool {
    matches!(
        name,
        ".git"
            | ".venv"
            | "venv"
            | "node_modules"
            | "target"
            | "dist"
            | "build"
            | "coverage"
            | "__pycache__"
            | ".pytest_cache"
            | ".next"
            | ".nuxt"
            | ".cache"
            | "tmp"
            | "temp"
            | "logs"
    )
}

pub fn canonicalize_existing(path: &str) -> Result<PathBuf, String> {
    fs::canonicalize(path).map_err(|_| format!("Path does not exist or cannot be resolved: {path}"))
}

pub fn normalize_future_path(path: &str) -> Result<PathBuf, String> {
    let path_buf = PathBuf::from(path);
    if path_buf.is_absolute() {
        Ok(path_buf)
    } else {
        Err("Blocked: path must be absolute.".to_string())
    }
}

pub fn ensure_inside_root(root: &Path, target: &Path) -> Result<(), String> {
    if target.starts_with(root) {
        Ok(())
    } else {
        Err("Blocked: target is outside the active project root.".to_string())
    }
}

pub fn contains_parent_traversal(path: &str) -> bool {
    Path::new(path)
        .components()
        .any(|component| matches!(component, std::path::Component::ParentDir))
}

pub fn has_protected_component(root: &Path, target: &Path) -> bool {
    target
        .strip_prefix(root)
        .ok()
        .map(|relative| {
            relative.components().any(|component| {
                matches!(
                    component.as_os_str().to_str(),
                    Some(
                        ".git"
                            | ".venv"
                            | "venv"
                            | "node_modules"
                            | "target"
                            | "dist"
                            | "build"
                            | "coverage"
                            | "__pycache__"
                            | ".pytest_cache"
                            | ".next"
                            | ".nuxt"
                            | ".cache"
                            | "tmp"
                            | "temp"
                            | "logs"
                    )
                )
            })
        })
        .unwrap_or(true)
}

pub fn backup_path_for(target: &Path) -> Result<PathBuf, String> {
    let file_name = target
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "Could not create backup path for target file.".to_string())?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis();
    Ok(target.with_file_name(format!("{file_name}.cluex.{timestamp}.bak")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_parent_traversal() {
        assert!(contains_parent_traversal("../outside.txt"));
        assert!(contains_parent_traversal("safe/../outside.txt"));
        assert!(!contains_parent_traversal("safe/file.txt"));
    }

    #[test]
    fn requires_absolute_future_paths() {
        assert!(normalize_future_path("relative/file.txt").is_err());
        assert!(
            normalize_future_path(&std::env::temp_dir().join("file.txt").to_string_lossy()).is_ok()
        );
    }

    #[test]
    fn checks_project_root_containment() {
        let root = std::env::temp_dir().join("cluex-root");
        let inside = root.join("src").join("main.rs");
        let outside = std::env::temp_dir().join("cluex-outside").join("main.rs");

        assert!(ensure_inside_root(&root, &inside).is_ok());
        assert!(ensure_inside_root(&root, &outside).is_err());
    }

    #[test]
    fn detects_protected_project_components() {
        let root = std::env::temp_dir().join("cluex-root");

        assert!(has_protected_component(
            &root,
            &root.join("node_modules").join("pkg")
        ));
        assert!(has_protected_component(
            &root,
            &root.join(".git").join("config")
        ));
        assert!(has_protected_component(
            &root,
            &root.join(".venv").join("site.py")
        ));
        assert!(!has_protected_component(
            &root,
            &root.join("src").join("App.tsx")
        ));
    }
}
