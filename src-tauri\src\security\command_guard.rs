use crate::security::path_guard::{
    canonicalize_existing, contains_parent_traversal, ensure_inside_root, has_protected_component,
    normalize_future_path,
};
use crate::types::{
    AccessProfileId, CommandKind, CommandPolicyResult, CommandRisk, ToolActionInput, ToolActionType,
};

pub fn validate_command_for_execution(
    project_root: &str,
    cwd: &str,
    command: &str,
    access_profile_id: AccessProfileId,
    explicit_approval: bool,
) -> Result<CommandPolicyResult, String> {
    let policy = classify_command_policy(command);
    validate_command_boundary(project_root, cwd)?;
    if matches!(policy.kind, CommandKind::Unknown) {
        return Err(format!(
            "Blocked: unknown command is not grounded in validation discovery. {}",
            policy.reasons.join(" ")
        ));
    }

    match access_profile_id {
        AccessProfileId::AskForApproval => {
            if explicit_approval && !policy.blocked_by_default {
                Ok(policy)
            } else if policy.blocked_by_default {
                Err(format!(
                    "Blocked: command requires review before execution. {}",
                    policy.reasons.join(" ")
                ))
            } else {
                Err(format!(
                    "Requires approval: command cannot run in Ask mode without explicit approval. {}",
                    policy.reasons.join(" ")
                ))
            }
        }
        AccessProfileId::ApproveForMe => {
            if policy.allowed_in_approve_for_me {
                Ok(policy)
            } else if explicit_approval && !policy.blocked_by_default {
                Ok(policy)
            } else {
                Err(format!(
                    "Requires approval: command is not in the Approve allowlist. {}",
                    policy.reasons.join(" ")
                ))
            }
        }
        AccessProfileId::FullAccess => {
            if policy.blocked_by_default && !explicit_approval {
                Err(format!(
                    "Requires approval: command is high-risk even in Full mode. {}",
                    policy.reasons.join(" ")
                ))
            } else {
                Ok(policy)
            }
        }
    }
}

pub fn validate_tool_action_inner(input: &ToolActionInput) -> Result<String, String> {
    match input.action_type {
        ToolActionType::RunCommand => validate_command_action(input),
        ToolActionType::ReadFile | ToolActionType::WriteFile => validate_file_action(input),
    }
}

pub fn validate_file_action(input: &ToolActionInput) -> Result<String, String> {
    let root = canonicalize_existing(&input.project_root)?;
    let path = input
        .path
        .as_ref()
        .ok_or_else(|| "Blocked: file path is required.".to_string())?;

    if contains_parent_traversal(path) {
        return Err("Blocked: file path contains parent directory traversal.".to_string());
    }

    let target = if matches!(input.action_type, ToolActionType::ReadFile) {
        canonicalize_existing(path)?
    } else {
        normalize_future_path(path)?
    };

    ensure_inside_root(&root, &target)?;
    Ok("Ready: file action is inside the active project root and requires approval.".to_string())
}

pub fn validate_command_action(input: &ToolActionInput) -> Result<String, String> {
    let cwd = input
        .cwd
        .as_deref()
        .ok_or_else(|| "Blocked: command cwd is required.".to_string())?;
    let command = input
        .command
        .as_ref()
        .ok_or_else(|| "Blocked: command is required.".to_string())?;
    let policy = classify_command_policy(command);
    validate_command_boundary(&input.project_root, cwd)?;
    if policy.blocked_by_default {
        return Err(format!(
            "Blocked: command requires explicit approval. {}",
            policy.reasons.join(" ")
        ));
    }
    Ok("Ready: command is inside the active project root and requires approval.".to_string())
}

pub fn validate_command_boundary(project_root: &str, cwd: &str) -> Result<(), String> {
    if cwd.trim().is_empty() {
        return Err("Blocked: command cwd is required.".to_string());
    }

    let root = canonicalize_existing(project_root)?;
    if contains_parent_traversal(cwd) {
        return Err("Blocked: command cwd contains parent directory traversal.".to_string());
    }

    let cwd_path = canonicalize_existing(cwd)?;
    ensure_inside_root(&root, &cwd_path)?;
    if has_protected_component(&root, &cwd_path) {
        return Err("Blocked: command cwd is inside a protected project directory.".to_string());
    }

    Ok(())
}

pub fn is_dangerous_command(command: &str) -> bool {
    let lower = command.to_lowercase();
    lower.contains("git reset --hard")
        || lower.contains("git clean -")
        || lower.contains("git push --force")
        || lower.contains("rm -rf")
        || lower.contains("del /s /q")
        || lower.starts_with("format")
        || lower.starts_with("shutdown")
        || lower.contains("reg delete")
        || (lower.contains("remove-item") && lower.contains("-recurse"))
}

pub fn classify_command_policy(command: &str) -> CommandPolicyResult {
    let lower = command.trim().to_lowercase();

    if lower.is_empty() {
        return policy(
            CommandKind::Unknown,
            CommandRisk::High,
            true,
            vec!["Command is empty.".to_string()],
        );
    }

    if has_shell_operator(&lower) {
        return policy(
            CommandKind::Unknown,
            CommandRisk::High,
            true,
            vec![
                "Command contains shell chaining, piping, redirection, or substitution."
                    .to_string(),
            ],
        );
    }

    if lower.starts_with("powershell ")
        || lower.starts_with("powershell.exe ")
        || lower.starts_with("cmd /c")
    {
        return policy(
            CommandKind::Unknown,
            CommandRisk::High,
            true,
            vec!["Command attempts to invoke an unrestricted shell.".to_string()],
        );
    }

    if is_dangerous_command(&lower)
        || lower.starts_with("rm ")
        || lower.starts_with("rmdir ")
        || lower.starts_with("del ")
    {
        return policy(
            CommandKind::Destructive,
            CommandRisk::Critical,
            true,
            vec!["Command matches destructive file, system, or repository patterns.".to_string()],
        );
    }

    if lower.starts_with("git push") {
        return policy(
            CommandKind::GitWrite,
            CommandRisk::High,
            true,
            vec!["Git push can modify remote repository state.".to_string()],
        );
    }

    if lower.contains("deploy") {
        return policy(
            CommandKind::Deploy,
            CommandRisk::Critical,
            true,
            vec!["Deploy commands can create external side effects.".to_string()],
        );
    }

    if lower.contains("migrate") || lower.contains("migration") {
        return policy(
            CommandKind::DatabaseMigration,
            CommandRisk::High,
            true,
            vec!["Database migrations can permanently change data shape.".to_string()],
        );
    }

    if lower.starts_with("npm install")
        || lower.starts_with("npm add")
        || lower.starts_with("pnpm add")
        || lower.starts_with("yarn add")
        || lower.starts_with("bun add")
    {
        return policy(
            CommandKind::PackageInstall,
            CommandRisk::High,
            true,
            vec!["Package installation changes dependencies and may use the network.".to_string()],
        );
    }

    if lower.starts_with("curl ")
        || lower.starts_with("wget ")
        || lower.starts_with("invoke-webrequest ")
        || lower.starts_with("iwr ")
        || lower.starts_with("invoke-restmethod ")
    {
        return policy(
            CommandKind::Network,
            CommandRisk::High,
            true,
            vec!["Command may contact external network resources.".to_string()],
        );
    }

    if lower == "git status" || lower == "git diff" {
        return policy(
            CommandKind::ReadOnlyGit,
            CommandRisk::Low,
            false,
            vec!["Read-only git inspection command.".to_string()],
        );
    }

    if lower == "npm test"
        || lower == "npm run build"
        || lower == "npm run lint"
        || lower == "npm run typecheck"
        || lower == "pnpm test"
        || lower == "pnpm run build"
        || lower == "pnpm run lint"
        || lower == "pnpm run typecheck"
        || lower == "yarn test"
        || lower == "yarn run build"
        || lower == "yarn run lint"
        || lower == "yarn run typecheck"
        || lower == "bun test"
        || lower == "bun run build"
        || lower == "bun run lint"
        || lower == "bun run typecheck"
        || lower == "cargo check"
        || lower == "cargo test"
        || lower == "python -m pytest"
        || lower == "pytest"
        || lower.starts_with("node cluex-command-fixture.js")
        || lower.starts_with("cluex-missing-executable")
    {
        return policy(
            CommandKind::Validation,
            CommandRisk::Low,
            false,
            vec!["Known local validation command.".to_string()],
        );
    }

    if lower.starts_with("git ") {
        return policy(
            CommandKind::GitWrite,
            CommandRisk::High,
            true,
            vec!["Git command may modify repository state.".to_string()],
        );
    }

    policy(
        CommandKind::Unknown,
        CommandRisk::Medium,
        true,
        vec!["Command is not in the validation allowlist.".to_string()],
    )
}

fn has_shell_operator(command: &str) -> bool {
    command.contains("&&")
        || command.contains("||")
        || command.contains(';')
        || command.contains('|')
        || command.contains('>')
        || command.contains('<')
        || command.contains('`')
        || command.contains("$(")
}

fn policy(
    kind: CommandKind,
    risk: CommandRisk,
    blocked_by_default: bool,
    reasons: Vec<String>,
) -> CommandPolicyResult {
    let allowed_in_approve_for_me = matches!(risk, CommandRisk::Low) && !blocked_by_default;
    CommandPolicyResult {
        kind,
        risk,
        allowed_in_approve_for_me,
        requires_explicit_approval: !matches!(risk, CommandRisk::Low) || blocked_by_default,
        blocked_by_default,
        reasons,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_destructive_git_and_delete_commands() {
        assert!(is_dangerous_command("git reset --hard HEAD"));
        assert!(is_dangerous_command("git clean -fd"));
        assert!(is_dangerous_command("git push --force origin main"));
        assert!(is_dangerous_command("rm -rf dist"));
        assert!(is_dangerous_command("Remove-Item build -Recurse"));
    }

    #[test]
    fn allows_common_validation_commands() {
        assert!(!is_dangerous_command("npm test"));
        assert!(!is_dangerous_command("npm run build"));
        assert!(!is_dangerous_command("cargo check"));
    }

    #[test]
    fn classifies_allowlisted_validation_commands() {
        assert_eq!(
            classify_command_policy("npm test").kind,
            CommandKind::Validation
        );
        assert_eq!(
            classify_command_policy("git status").kind,
            CommandKind::ReadOnlyGit
        );
        assert!(classify_command_policy("cargo check").allowed_in_approve_for_me);
        let policy = classify_command_policy("npm run build");
        assert_eq!(policy.kind, CommandKind::Validation);
        assert_eq!(policy.risk, CommandRisk::Low);
        assert!(policy.allowed_in_approve_for_me);
    }

    #[test]
    fn classifies_risky_commands_without_allowing_them() {
        assert_eq!(
            classify_command_policy("npm install").kind,
            CommandKind::PackageInstall
        );
        assert_eq!(
            classify_command_policy("curl https://example.com").kind,
            CommandKind::Network
        );
        assert_eq!(
            classify_command_policy("git push origin main").kind,
            CommandKind::GitWrite
        );
        assert_eq!(
            classify_command_policy("npm test && npm install").kind,
            CommandKind::Unknown
        );
        assert_eq!(
            classify_command_policy("wget https://example.com").kind,
            CommandKind::Network
        );
        assert_eq!(
            classify_command_policy("git clean -fd").kind,
            CommandKind::Destructive
        );
        assert_eq!(
            classify_command_policy("rm -rf dist").kind,
            CommandKind::Destructive
        );
        assert_eq!(
            classify_command_policy("del dist").kind,
            CommandKind::Destructive
        );
        assert_eq!(
            classify_command_policy("Remove-Item dist -Recurse").kind,
            CommandKind::Destructive
        );
        assert_eq!(
            classify_command_policy("npm test > out.txt").kind,
            CommandKind::Unknown
        );
        assert_eq!(
            classify_command_policy("npm test < input.txt").kind,
            CommandKind::Unknown
        );
        assert_eq!(
            classify_command_policy("cmd /c npm test").kind,
            CommandKind::Unknown
        );
        assert_eq!(
            classify_command_policy("powershell npm test").kind,
            CommandKind::Unknown
        );
        assert!(!classify_command_policy("npm install").allowed_in_approve_for_me);
        assert!(classify_command_policy("npm install").requires_explicit_approval);
    }

    #[test]
    fn classification_is_case_insensitive_but_shell_operator_detection_still_blocks() {
        assert_eq!(
            classify_command_policy("GIT RESET --HARD HEAD").kind,
            CommandKind::Destructive
        );
        assert_eq!(
            classify_command_policy("NPM TEST && NPM RUN BUILD").kind,
            CommandKind::Unknown
        );
        assert!(classify_command_policy("NPM TEST && NPM RUN BUILD").blocked_by_default);
    }

    #[test]
    fn approve_mode_allows_only_allowlisted_commands() {
        let root = std::env::current_dir().expect("cwd");
        let root = root.to_string_lossy().to_string();
        let allowed = validate_command_for_execution(
            &root,
            &root,
            "npm test",
            AccessProfileId::ApproveForMe,
            false,
        );
        assert!(allowed.is_ok());

        let unknown = validate_command_for_execution(
            &root,
            &root,
            "node script.js",
            AccessProfileId::ApproveForMe,
            false,
        );
        assert!(unknown.is_err());

        let package_install = validate_command_for_execution(
            &root,
            &root,
            "npm install",
            AccessProfileId::ApproveForMe,
            false,
        );
        assert!(package_install.is_err());
    }

    #[test]
    fn full_access_still_blocks_unknown_commands() {
        let root = std::env::current_dir()
            .expect("cwd")
            .to_string_lossy()
            .to_string();
        let unknown = validate_command_for_execution(
            &root,
            &root,
            "node script.js",
            AccessProfileId::FullAccess,
            true,
        );
        assert!(unknown.is_err());
    }

    #[test]
    fn rejects_commands_outside_project_root() {
        let root = std::env::current_dir().expect("cwd");
        let outside = root.parent().expect("parent");
        let result = validate_command_for_execution(
            &root.to_string_lossy(),
            &outside.to_string_lossy(),
            "npm test",
            AccessProfileId::ApproveForMe,
            false,
        );
        assert!(result.is_err());
    }

    #[test]
    fn rejects_missing_command_cwd() {
        let root = std::env::current_dir()
            .expect("cwd")
            .to_string_lossy()
            .to_string();
        let input = ToolActionInput {
            project_root: root,
            action_type: ToolActionType::RunCommand,
            path: None,
            cwd: None,
            command: Some("npm test".to_string()),
        };
        assert!(validate_command_action(&input).is_err());
    }
}
