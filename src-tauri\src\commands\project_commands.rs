use std::{
    collections::HashMap,
    path::PathBuf,
    process::Stdio,
    sync::atomic::{AtomicUsize, Ordering},
    thread,
    time::{Duration, Instant},
};

use rusqlite::{Connection, OptionalExtension};
use tauri::AppHandle;

use crate::config::{DEFAULT_COMMAND_TIMEOUT_MS, MAX_COMMAND_TIMEOUT_MS};
use crate::db::project_brain::{
    ensure_project_brain_schema, open_project_brain_connection, project_brain_db_path,
    read_agent_run_by_id, read_tool_action_by_id, upsert_tool_action, upsert_tool_result,
};
use crate::process::runner::{command_runner_from_parts, truncate_output};
use crate::security::command_guard::validate_command_for_execution;
use crate::security::path_guard::{
    canonicalize_existing, ensure_inside_root, has_protected_component,
};
use crate::types::{
    AccessProfileId, AgentRunRecord, CommandRejection, CommandRejectionCode, RunCommandRequest,
    RunCommandResponse, ToolResultRecord,
};

#[tauri::command]
pub fn run_project_command(
    app: AppHandle,
    request: RunCommandRequest,
) -> Result<RunCommandResponse, CommandRejection> {
    let db_path =
        project_brain_db_path(&app).map_err(|_| durable_state_rejection(&request.proposal_id))?;
    run_project_command_core(&db_path, request, None)
}

fn run_project_command_core(
    db_path: &std::path::Path,
    request: RunCommandRequest,
    spawn_boundary: Option<&AtomicUsize>,
) -> Result<RunCommandResponse, CommandRejection> {
    let access_profile_id = AccessProfileId::AskForApproval;
    let command = build_display_command(&request.executable, &request.argv);

    let mut connection = open_project_brain_connection(db_path)
        .map_err(|_| durable_state_rejection(&request.proposal_id))?;
    ensure_project_brain_schema(&connection)
        .map_err(|_| durable_state_rejection(&request.proposal_id))?;
    let proposal = read_tool_action_by_id(&connection, &request.proposal_id)
        .map_err(|_| durable_state_rejection(&request.proposal_id))?
        .ok_or_else(|| {
            reject(
                CommandRejectionCode::ProposalNotFound,
                "Command proposal does not exist.",
                Some(request.proposal_id.clone()),
                false,
            )
        })?;
    let agent_run = read_agent_run_by_id(&connection, &request.run_id)
        .map_err(|_| durable_state_rejection(&request.proposal_id))?;
    let durable_project_root = read_project_root(&connection, &request.project_id)
        .map_err(|_| durable_state_rejection(&request.proposal_id))?
        .ok_or_else(|| {
            reject(
                CommandRejectionCode::ProjectNotFound,
                "Project record does not exist.",
                Some(request.proposal_id.clone()),
                false,
            )
        })?;
    let durable_project_root_path = canonicalize_existing(&durable_project_root).map_err(|_| {
        reject(
            CommandRejectionCode::ProjectRootMismatch,
            "Durable project root is unavailable or cannot be resolved.",
            Some(request.proposal_id.clone()),
            false,
        )
    })?;
    verify_agent_run(agent_run.as_ref(), &proposal, &request)?;
    verify_command_request(&proposal, &request)?;
    verify_project_root_authority(&durable_project_root_path, &proposal, &request)?;
    let cwd_path = canonicalize_existing(&request.cwd).map_err(|_| {
        reject(
            CommandRejectionCode::CwdOutsideProject,
            "Command working directory is unavailable or outside the approved project boundary.",
            Some(request.proposal_id.clone()),
            false,
        )
    })?;
    ensure_inside_root(&durable_project_root_path, &cwd_path).map_err(|_| {
        reject(
            CommandRejectionCode::CwdOutsideProject,
            "Command working directory is outside the durable project root.",
            Some(request.proposal_id.clone()),
            false,
        )
    })?;
    if has_protected_component(&durable_project_root_path, &cwd_path) {
        return Err(reject(
            CommandRejectionCode::CwdOutsideProject,
            "Command working directory is inside a protected project subtree.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    let durable_root = durable_project_root_path.to_string_lossy().to_string();
    let canonical_cwd = cwd_path.to_string_lossy().to_string();
    let command_policy = validate_command_for_execution(
        &durable_root,
        &canonical_cwd,
        &command,
        access_profile_id,
        request.explicit_approval,
    )
    .map_err(|_| {
        reject(
            CommandRejectionCode::UnsupportedCommand,
            "Command is not supported by the local execution policy.",
            Some(request.proposal_id.clone()),
            false,
        )
    })?;
    let max_output_bytes = request
        .max_output_bytes
        .unwrap_or(crate::config::MAX_COMMAND_OUTPUT_BYTES)
        .clamp(512, crate::config::MAX_COMMAND_OUTPUT_BYTES);
    let timeout = request
        .timeout_ms
        .unwrap_or(DEFAULT_COMMAND_TIMEOUT_MS)
        .clamp(1_000, MAX_COMMAND_TIMEOUT_MS);
    let timeout_duration = Duration::from_millis(timeout);

    let mut runner =
        command_runner_from_parts(&request.executable, &request.argv).map_err(|_| {
            reject(
                CommandRejectionCode::UnsupportedCommand,
                "Command executable or arguments are not supported by the local runner.",
                Some(request.proposal_id.clone()),
                false,
            )
        })?;
    apply_sanitized_environment(&mut runner);
    let started_at = chrono_like_now();
    let mut running_proposal = proposal.clone();
    claim_execution(
        &mut connection,
        &proposal,
        &mut running_proposal,
        &started_at,
    )?;
    let start = Instant::now();
    if let Some(counter) = spawn_boundary {
        counter.fetch_add(1, Ordering::SeqCst);
    }
    let mut child = match runner
        .current_dir(&cwd_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
    {
        Ok(child) => child,
        Err(error) => {
            let finished_at = chrono_like_now();
            let result_id = format!("command_result_{}", request.proposal_id);
            let failure_output = error.to_string();
            let terminal_execution_status = if is_missing_executable_error(&failure_output) {
                "unavailable"
            } else {
                "failed"
            };
            finalize_terminal_result(
                db_path,
                &running_proposal,
                &request,
                &cwd_path,
                &started_at,
                &finished_at,
                0,
                &result_id,
                terminal_execution_status,
                None,
                false,
                String::new(),
                failure_output.clone(),
                false,
                false,
                "spawn_error".to_string(),
            )?;
            return Ok(RunCommandResponse {
                proposal_id: request.proposal_id,
                execution_result_id: result_id,
                cwd: cwd_path.to_string_lossy().to_string(),
                command,
                executable: request.executable,
                argv: request.argv,
                exit_code: None,
                duration_ms: 0,
                timed_out: false,
                stdout: String::new(),
                stderr: failure_output,
                command_policy,
                output_truncated: false,
                max_output_bytes,
                observed_cwd: cwd_path.to_string_lossy().to_string(),
                termination_reason: "spawn_error".to_string(),
            });
        }
    };

    let mut timed_out = false;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {}
            Err(error) => {
                persist_post_claim_control_failure(
                    db_path,
                    &running_proposal,
                    &request,
                    &cwd_path,
                    &started_at,
                    start.elapsed().as_millis() as i64,
                    "poll_error",
                    error.to_string(),
                )?;
                return Err(durable_state_rejection(&request.proposal_id));
            }
        }

        if start.elapsed() >= timeout_duration {
            timed_out = true;
            if let Err(error) = child.kill() {
                persist_post_claim_control_failure(
                    db_path,
                    &running_proposal,
                    &request,
                    &cwd_path,
                    &started_at,
                    start.elapsed().as_millis() as i64,
                    "timeout_kill_error",
                    error.to_string(),
                )?;
                return Err(durable_state_rejection(&request.proposal_id));
            }
            break;
        }

        thread::sleep(Duration::from_millis(50));
    }

    let output = match child.wait_with_output() {
        Ok(output) => output,
        Err(error) => {
            persist_post_claim_control_failure(
                db_path,
                &running_proposal,
                &request,
                &cwd_path,
                &started_at,
                start.elapsed().as_millis() as i64,
                "wait_output_error",
                error.to_string(),
            )?;
            return Err(durable_state_rejection(&request.proposal_id));
        }
    };
    let duration_ms = start.elapsed().as_millis();
    let (stdout, stdout_truncated) = truncate_output(&output.stdout, max_output_bytes);
    let (stderr, stderr_truncated) = truncate_output(&output.stderr, max_output_bytes);
    let finished_at = chrono_like_now();
    let result_id = format!("command_result_{}", request.proposal_id);
    let terminal_execution_status = if timed_out {
        "timed_out"
    } else if output.status.code() == Some(0) {
        "succeeded"
    } else {
        "failed"
    };
    finalize_terminal_result(
        db_path,
        &running_proposal,
        &request,
        &cwd_path,
        &started_at,
        &finished_at,
        duration_ms as i64,
        &result_id,
        terminal_execution_status,
        output.status.code(),
        timed_out,
        stdout.clone(),
        stderr.clone(),
        stdout_truncated,
        stderr_truncated,
        if timed_out {
            "timeout".to_string()
        } else {
            "process_exit".to_string()
        },
    )?;

    Ok(RunCommandResponse {
        proposal_id: request.proposal_id,
        execution_result_id: result_id,
        cwd: cwd_path.to_string_lossy().to_string(),
        command,
        executable: request.executable,
        argv: request.argv,
        exit_code: output.status.code(),
        duration_ms,
        timed_out,
        stdout,
        stderr,
        command_policy,
        output_truncated: stdout_truncated || stderr_truncated,
        max_output_bytes,
        observed_cwd: cwd_path.to_string_lossy().to_string(),
        termination_reason: if timed_out {
            "timeout".to_string()
        } else {
            "process_exit".to_string()
        },
    })
}

fn persist_post_claim_control_failure(
    db_path: &std::path::Path,
    proposal: &crate::types::ToolActionRecord,
    request: &RunCommandRequest,
    cwd_path: &std::path::Path,
    started_at: &str,
    duration_ms: i64,
    termination_reason: &str,
    error: String,
) -> Result<(), CommandRejection> {
    let finished_at = chrono_like_now();
    let result_id = format!("command_result_{}", request.proposal_id);
    finalize_terminal_result(
        db_path,
        proposal,
        request,
        cwd_path,
        started_at,
        &finished_at,
        duration_ms,
        &result_id,
        "interrupted",
        None,
        false,
        String::new(),
        error,
        false,
        false,
        termination_reason.to_string(),
    )
}

fn read_project_root(
    connection: &Connection,
    project_id: &str,
) -> Result<Option<String>, rusqlite::Error> {
    connection
        .query_row(
            "SELECT root_path FROM projects WHERE id = ?1",
            [project_id],
            |row| row.get(0),
        )
        .optional()
}

fn finalize_terminal_result(
    db_path: &std::path::Path,
    proposal: &crate::types::ToolActionRecord,
    request: &RunCommandRequest,
    cwd_path: &std::path::Path,
    started_at: &str,
    finished_at: &str,
    duration_ms: i64,
    result_id: &str,
    terminal_execution_status: &str,
    exit_code: Option<i32>,
    timed_out: bool,
    stdout: String,
    stderr: String,
    stdout_truncated: bool,
    stderr_truncated: bool,
    termination_reason: String,
) -> Result<(), CommandRejection> {
    let mut finalize_connection = open_project_brain_connection(db_path)
        .map_err(|_| durable_state_rejection(&request.proposal_id))?;
    ensure_project_brain_schema(&finalize_connection)
        .map_err(|_| durable_state_rejection(&request.proposal_id))?;
    let transaction = finalize_connection
        .transaction()
        .map_err(|_| durable_state_rejection(&request.proposal_id))?;
    persist_terminal_result(
        &transaction,
        proposal,
        request,
        cwd_path,
        started_at,
        finished_at,
        duration_ms,
        result_id,
        terminal_execution_status,
        exit_code,
        timed_out,
        stdout,
        stderr,
        stdout_truncated,
        stderr_truncated,
        termination_reason,
    )?;
    transaction
        .commit()
        .map_err(|_| durable_state_rejection(&request.proposal_id))
}

fn persist_terminal_result(
    transaction: &rusqlite::Transaction<'_>,
    proposal: &crate::types::ToolActionRecord,
    request: &RunCommandRequest,
    cwd_path: &std::path::Path,
    started_at: &str,
    finished_at: &str,
    duration_ms: i64,
    result_id: &str,
    terminal_execution_status: &str,
    exit_code: Option<i32>,
    timed_out: bool,
    stdout: String,
    stderr: String,
    stdout_truncated: bool,
    stderr_truncated: bool,
    termination_reason: String,
) -> Result<(), CommandRejection> {
    let command = build_display_command(&request.executable, &request.argv);
    let mut finalized_proposal = proposal.clone();
    finalized_proposal.execution_status = Some(terminal_execution_status.to_string());
    finalized_proposal.last_execution_result_id = Some(result_id.to_string());
    finalized_proposal.finished_at = Some(finished_at.to_string());
    finalized_proposal.updated_at = Some(finished_at.to_string());
    finalized_proposal.resolved_at = Some(finished_at.to_string());

    let existing_result: Option<(Option<String>, String)> = transaction
        .query_row(
            "SELECT proposal_id, action_id FROM tool_results WHERE id = ?1",
            [result_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| durable_state_rejection(&request.proposal_id))?;
    if let Some((existing_proposal_id, existing_action_id)) = existing_result {
        if existing_proposal_id.as_deref() != Some(request.proposal_id.as_str())
            || existing_action_id != request.proposal_id
        {
            return Err(reject(
                CommandRejectionCode::ResultConflict,
                "Command result id already belongs to a different proposal.",
                Some(request.proposal_id.clone()),
                false,
            ));
        }
    }
    upsert_tool_action(&transaction, &finalized_proposal)
        .map_err(|_| durable_state_rejection(&request.proposal_id))?;
    upsert_tool_result(
        &transaction,
        &ToolResultRecord {
            id: result_id.to_string(),
            project_id: request.project_id.clone(),
            run_id: Some(request.run_id.clone()),
            proposal_id: Some(request.proposal_id.clone()),
            action_id: request.proposal_id.clone(),
            action_type: proposal.action_type.clone(),
            status: if timed_out || exit_code != Some(0) {
                "error".to_string()
            } else {
                "success".to_string()
            },
            summary: if timed_out {
                format!("Command timed out: {command}")
            } else if exit_code == Some(0) {
                format!("Command succeeded: {command}")
            } else if terminal_execution_status == "unavailable" {
                format!("Command unavailable: {command}")
            } else {
                format!("Command failed: {command}")
            },
            output: Some(
                [stdout.clone(), stderr.clone()]
                    .into_iter()
                    .filter(|item| !item.is_empty())
                    .collect::<Vec<_>>()
                    .join("\n\n"),
            ),
            stdout: Some(stdout.clone()),
            stderr: Some(stderr.clone()),
            stdout_truncated: Some(stdout_truncated),
            stderr_truncated: Some(stderr_truncated),
            exit_code,
            path: Some(cwd_path.to_string_lossy().to_string()),
            size_bytes: None,
            duration_ms: Some(duration_ms),
            termination_reason: Some(termination_reason),
            started_at: Some(started_at.to_string()),
            finished_at: Some(finished_at.to_string()),
            error: if timed_out
                || exit_code != Some(0)
                || terminal_execution_status == "unavailable"
            {
                Some(
                    [stderr.clone(), stdout.clone()]
                        .into_iter()
                        .filter(|item| !item.is_empty())
                        .collect::<Vec<_>>()
                        .join("\n\n"),
                )
            } else {
                None
            },
            created_at: finished_at.to_string(),
        },
    )
    .map_err(|_| durable_state_rejection(&request.proposal_id))?;
    Ok(())
}

fn is_missing_executable_error(message: &str) -> bool {
    let lower = message.to_lowercase();
    lower.contains("not found")
        || lower.contains("cannot find")
        || lower.contains("os error 2")
        || lower.contains("the system cannot find the file specified")
}

fn reject(
    code: CommandRejectionCode,
    message: impl Into<String>,
    proposal_id: Option<String>,
    retryable: bool,
) -> CommandRejection {
    CommandRejection::new(code, message, proposal_id, retryable)
}

fn durable_state_rejection(proposal_id: &str) -> CommandRejection {
    reject(
        CommandRejectionCode::DurableStateInconsistent,
        "Durable command state could not be verified.",
        Some(proposal_id.to_string()),
        false,
    )
}

fn verify_agent_run(
    run: Option<&AgentRunRecord>,
    proposal: &crate::types::ToolActionRecord,
    request: &RunCommandRequest,
) -> Result<(), CommandRejection> {
    let run = run.ok_or_else(|| {
        reject(
            CommandRejectionCode::RunNotFound,
            "Agent run does not exist.",
            Some(request.proposal_id.clone()),
            false,
        )
    })?;
    if proposal.run_id.as_deref() != Some(request.run_id.as_str()) || run.id != request.run_id {
        return Err(reject(
            CommandRejectionCode::RunMismatch,
            "Command proposal does not belong to the requested agent run.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if run.project_id != request.project_id || run.project_id != proposal.project_id {
        return Err(reject(
            CommandRejectionCode::ProjectMismatch,
            "Agent run project does not match the command proposal.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if run_is_interrupted(&run.status) {
        return Err(reject(
            CommandRejectionCode::RunInterrupted,
            "Agent run was interrupted and cannot execute commands.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if run_is_terminal(&run.status) {
        return Err(reject(
            CommandRejectionCode::RunTerminal,
            "Agent run is terminal and cannot execute commands.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    Ok(())
}

fn run_is_interrupted(status: &str) -> bool {
    status == "interrupted"
}

fn run_is_terminal(status: &str) -> bool {
    matches!(status, "done" | "failed" | "rejected" | "cancelled")
}

fn verify_command_request(
    proposal: &crate::types::ToolActionRecord,
    request: &RunCommandRequest,
) -> Result<(), CommandRejection> {
    if proposal.project_id != request.project_id {
        return Err(reject(
            CommandRejectionCode::ProjectMismatch,
            "Command proposal project does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.run_id.as_deref() != Some(request.run_id.as_str()) {
        return Err(reject(
            CommandRejectionCode::RunMismatch,
            "Command proposal run does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.action_id != request.action_id {
        return Err(reject(
            CommandRejectionCode::ActionMismatch,
            "Command proposal action does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.validation_plan_id != request.validation_plan_id {
        return Err(reject(
            CommandRejectionCode::ValidationPlanMismatch,
            "Command proposal validation plan does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.cwd.as_deref() != Some(request.cwd.as_str()) {
        return Err(reject(
            CommandRejectionCode::CwdMismatch,
            "Command proposal working directory does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.root_resolution_revision != request.root_resolution_revision {
        return Err(reject(
            CommandRejectionCode::RootRevisionMismatch,
            "Command proposal root revision does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.index_revision != request.index_revision {
        return Err(reject(
            CommandRejectionCode::IndexRevisionMismatch,
            "Command proposal index revision does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.executable.as_deref() != Some(request.executable.as_str()) {
        return Err(reject(
            CommandRejectionCode::ExecutableMismatch,
            "Command proposal executable does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.argv.clone().unwrap_or_default() != request.argv {
        return Err(reject(
            CommandRejectionCode::ArgvMismatch,
            "Command proposal arguments do not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.environment_policy_id != request.environment_policy_id {
        return Err(reject(
            CommandRejectionCode::EnvironmentPolicyMismatch,
            "Command proposal environment policy does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.timeout_ms != request.timeout_ms.map(|value| value as i64) {
        return Err(reject(
            CommandRejectionCode::TimeoutPolicyMismatch,
            "Command proposal timeout policy does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.max_output_bytes != request.max_output_bytes.map(|value| value as i64) {
        return Err(reject(
            CommandRejectionCode::OutputLimitMismatch,
            "Command proposal output limit does not match the request.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.status != "approved" {
        return Err(reject(
            CommandRejectionCode::ProposalNotApproved,
            "Command proposal is not approved for execution.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if !request.explicit_approval {
        return Err(reject(
            CommandRejectionCode::RiskNotApproved,
            "Command risk was not explicitly approved for execution.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    if proposal.execution_status.as_deref() != Some("approved") {
        return Err(proposal_state_rejection(proposal, request));
    }
    Ok(())
}

fn verify_project_root_authority(
    durable_project_root: &PathBuf,
    proposal: &crate::types::ToolActionRecord,
    request: &RunCommandRequest,
) -> Result<(), CommandRejection> {
    let request_root = canonicalize_existing(&request.project_root).map_err(|_| {
        reject(
            CommandRejectionCode::ProjectRootMismatch,
            "Request project root cannot be resolved.",
            Some(request.proposal_id.clone()),
            false,
        )
    })?;
    if request_root != *durable_project_root {
        return Err(reject(
            CommandRejectionCode::ProjectRootMismatch,
            "Request project root does not match the durable project root.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }

    let proposal_root = proposal.project_root.as_deref().ok_or_else(|| {
        reject(
            CommandRejectionCode::ProjectRootMismatch,
            "Command proposal is missing durable project root assertion.",
            Some(request.proposal_id.clone()),
            false,
        )
    })?;
    let proposal_root = canonicalize_existing(proposal_root).map_err(|_| {
        reject(
            CommandRejectionCode::ProjectRootMismatch,
            "Command proposal project root cannot be resolved.",
            Some(request.proposal_id.clone()),
            false,
        )
    })?;
    if proposal_root != *durable_project_root {
        return Err(reject(
            CommandRejectionCode::ProjectRootMismatch,
            "Command proposal project root does not match the durable project root.",
            Some(request.proposal_id.clone()),
            false,
        ));
    }
    Ok(())
}

fn claim_execution(
    connection: &mut Connection,
    proposal: &crate::types::ToolActionRecord,
    running_proposal: &mut crate::types::ToolActionRecord,
    started_at: &str,
) -> Result<(), CommandRejection> {
    let transaction = connection
        .transaction()
        .map_err(|_| durable_state_rejection(&proposal.id))?;
    let current_status: Option<String> = transaction
        .query_row(
            "SELECT execution_status FROM tool_actions WHERE id = ?1",
            [&proposal.id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| durable_state_rejection(&proposal.id))?;

    match current_status.as_deref() {
        Some("approved") => {}
        Some("executing") => {
            return Err(reject(
                CommandRejectionCode::ProposalAlreadyRunning,
                "Command proposal is already running.",
                Some(proposal.id.clone()),
                true,
            ))
        }
        Some(
            "succeeded" | "failed" | "timed_out" | "unavailable" | "cancelled" | "interrupted",
        ) => {
            return Err(reject(
                CommandRejectionCode::ProposalAlreadyExecuted,
                "Command proposal already has a terminal execution result.",
                Some(proposal.id.clone()),
                false,
            ))
        }
        Some(_) => {
            return Err(proposal_state_rejection(
                proposal,
                &request_from_proposal(proposal),
            ))
        }
        None => {
            return Err(reject(
                CommandRejectionCode::ProposalNotFound,
                "Command proposal disappeared before execution.",
                Some(proposal.id.clone()),
                false,
            ))
        }
    }

    running_proposal.execution_status = Some("executing".to_string());
    running_proposal.execution_attempt = Some(running_proposal.execution_attempt.unwrap_or(0) + 1);
    running_proposal.started_at = Some(started_at.to_string());
    running_proposal.updated_at = Some(started_at.to_string());
    let changed = transaction
        .execute(
            "UPDATE tool_actions
             SET execution_status = ?2,
                 execution_attempt = COALESCE(execution_attempt, 0) + 1,
                 started_at = ?3,
                 updated_at = ?3
             WHERE id = ?1 AND execution_status = 'approved'",
            [
                &proposal.id,
                &"executing".to_string(),
                &started_at.to_string(),
            ],
        )
        .map_err(|_| durable_state_rejection(&proposal.id))?;
    if changed != 1 {
        return Err(reject(
            CommandRejectionCode::ExecutionClaimFailed,
            "Command proposal claim lost to another execution attempt.",
            Some(proposal.id.clone()),
            true,
        ));
    }
    transaction
        .commit()
        .map_err(|_| durable_state_rejection(&proposal.id))
}

fn proposal_state_rejection(
    proposal: &crate::types::ToolActionRecord,
    request: &RunCommandRequest,
) -> CommandRejection {
    match proposal.execution_status.as_deref() {
        Some("executing") => reject(
            CommandRejectionCode::ProposalAlreadyRunning,
            "Command proposal is already running.",
            Some(request.proposal_id.clone()),
            true,
        ),
        Some(
            "succeeded" | "failed" | "timed_out" | "unavailable" | "cancelled" | "interrupted",
        ) => reject(
            CommandRejectionCode::ProposalTerminal,
            "Command proposal is terminal and cannot be executed again.",
            Some(request.proposal_id.clone()),
            false,
        ),
        Some("rejected") => reject(
            CommandRejectionCode::ProposalNotApproved,
            "Command proposal was rejected.",
            Some(request.proposal_id.clone()),
            false,
        ),
        _ => reject(
            CommandRejectionCode::ProposalStateInconsistent,
            "Command proposal state is not executable.",
            Some(request.proposal_id.clone()),
            false,
        ),
    }
}

fn request_from_proposal(proposal: &crate::types::ToolActionRecord) -> RunCommandRequest {
    RunCommandRequest {
        proposal_id: proposal.id.clone(),
        project_id: proposal.project_id.clone(),
        run_id: proposal.run_id.clone().unwrap_or_default(),
        action_id: proposal.action_id.clone(),
        validation_plan_id: proposal.validation_plan_id.clone(),
        root_resolution_revision: proposal.root_resolution_revision.clone(),
        index_revision: proposal.index_revision.clone(),
        project_root: proposal.project_root.clone().unwrap_or_default(),
        cwd: proposal.cwd.clone().unwrap_or_default(),
        executable: proposal.executable.clone().unwrap_or_default(),
        argv: proposal.argv.clone().unwrap_or_default(),
        environment_policy_id: proposal.environment_policy_id.clone(),
        explicit_approval: proposal.status == "approved",
        timeout_ms: proposal.timeout_ms.map(|value| value as u64),
        max_output_bytes: proposal.max_output_bytes.map(|value| value as usize),
    }
}

fn build_display_command(executable: &str, argv: &[String]) -> String {
    std::iter::once(executable.to_string())
        .chain(argv.iter().cloned())
        .collect::<Vec<_>>()
        .join(" ")
}

fn chrono_like_now() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let duration = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    format!("{}", duration.as_millis())
}

fn apply_sanitized_environment(runner: &mut std::process::Command) {
    runner.env_clear();
    for (key, value) in safe_environment() {
        runner.env(key, value);
    }
}

fn safe_environment() -> HashMap<String, String> {
    let mut env = HashMap::new();
    for key in [
        "PATH",
        "Path",
        "PATHEXT",
        "SystemRoot",
        "WINDIR",
        "TEMP",
        "TMP",
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
    ] {
        if let Ok(value) = std::env::var(key) {
            env.insert(key.to_string(), value);
        }
    }
    env
}

#[cfg(test)]
mod tests {
    use super::*;

    fn proposal_fixture() -> crate::types::ToolActionRecord {
        crate::types::ToolActionRecord {
            id: "proposal_1".to_string(),
            project_id: "project_1".to_string(),
            run_id: Some("run_1".to_string()),
            action_type: "run_command".to_string(),
            title: "Run tests".to_string(),
            path: None,
            raw_path: None,
            display_path: None,
            project_root: Some("C:\\workspace".to_string()),
            cwd: Some("C:\\workspace".to_string()),
            command: Some("npm test".to_string()),
            executable: Some("npm".to_string()),
            argv: Some(vec!["test".to_string()]),
            action_id: Some("proposal_1".to_string()),
            validation_plan_id: None,
            root_resolution_revision: Some("root_1".to_string()),
            index_revision: Some("index_1".to_string()),
            environment_policy_id: Some("safe-default".to_string()),
            timeout_ms: Some(60_000),
            max_output_bytes: Some(64_000),
            risk_class: Some("low".to_string()),
            risk_reasons: Some(vec![]),
            grounding: Some(vec![]),
            template_id: None,
            template_version: None,
            template_variables: None,
            planned_files: None,
            planned_content_hashes: None,
            observed_content_hashes: None,
            template_directories: None,
            staging_directory: None,
            cleanup_status: None,
            batch_execution_status: None,
            publication_result: None,
            validation_result_id: None,
            recovery_status: None,
            execution_attempt: Some(0),
            execution_status: Some("approved".to_string()),
            last_execution_result_id: None,
            approved_at: Some("1".to_string()),
            updated_at: Some("1".to_string()),
            started_at: None,
            finished_at: None,
            content_preview: None,
            reason: "Validate".to_string(),
            status: "approved".to_string(),
            validation_message: "Ready".to_string(),
            created_at: "1".to_string(),
            resolved_at: None,
        }
    }

    fn request_fixture() -> RunCommandRequest {
        RunCommandRequest {
            proposal_id: "proposal_1".to_string(),
            project_id: "project_1".to_string(),
            run_id: "run_1".to_string(),
            action_id: Some("proposal_1".to_string()),
            validation_plan_id: None,
            root_resolution_revision: Some("root_1".to_string()),
            index_revision: Some("index_1".to_string()),
            project_root: "C:\\workspace".to_string(),
            cwd: "C:\\workspace".to_string(),
            executable: "npm".to_string(),
            argv: vec!["test".to_string()],
            environment_policy_id: Some("safe-default".to_string()),
            explicit_approval: true,
            timeout_ms: Some(60_000),
            max_output_bytes: Some(64_000),
        }
    }

    fn persist_proposal(connection: &mut Connection, proposal: &crate::types::ToolActionRecord) {
        let transaction = connection.transaction().expect("transaction");
        upsert_tool_action(&transaction, proposal).expect("insert proposal");
        transaction.commit().expect("commit proposal");
    }

    fn run_fixture(status: &str) -> AgentRunRecord {
        AgentRunRecord {
            id: "run_1".to_string(),
            project_id: "project_1".to_string(),
            instruction: "Run tests".to_string(),
            intent: "code".to_string(),
            mode: "default".to_string(),
            status: status.to_string(),
            summary: String::new(),
            access_profile_id: Some("ask_for_approval".to_string()),
            pipeline_mode: Some("default".to_string()),
            pipeline_summary: None,
            payload: None,
            created_at: "1".to_string(),
            updated_at: "1".to_string(),
            completed_at: None,
        }
    }

    fn seed_project(connection: &Connection) {
        connection
            .execute(
                "INSERT INTO projects (id, name, description, root_path, status, created_at, updated_at)
                 VALUES ('project_1', 'Project', '', 'C:\\workspace', 'planning', '1', '1')",
                [],
            )
            .expect("seed project");
    }

    fn seed_project_at(connection: &Connection, root: &std::path::Path) {
        connection
            .execute(
                "INSERT INTO projects (id, name, description, root_path, status, created_at, updated_at)
                 VALUES ('project_1', 'Project', '', ?1, 'planning', '1', '1')",
                [root.to_string_lossy().to_string()],
            )
            .expect("seed project");
    }

    fn seed_agent_run(connection: &Connection, status: &str) {
        connection
            .execute(
                "INSERT INTO agent_runs (id, project_id, instruction, intent, mode, status, summary, created_at, updated_at)
                 VALUES ('run_1', 'project_1', 'Run command', 'code', 'default', ?1, '', '1', '1')",
                [status],
            )
            .expect("seed agent run");
    }

    fn temp_project_root(name: &str) -> std::path::PathBuf {
        let root = std::env::temp_dir().join(format!(
            "cluex-{name}-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("time")
                .as_nanos()
        ));
        std::fs::create_dir_all(&root).expect("create temp root");
        root
    }

    fn write_command_fixture(root: &std::path::Path) {
        std::fs::write(
            root.join("cluex-command-fixture.js"),
            r#"
const mode = process.argv[2] || "ok";
if (mode === "env") {
  const keys = ["OPENAI_API_KEY","ANTHROPIC_API_KEY","HF_TOKEN","GITHUB_TOKEN","NPM_TOKEN","AWS_ACCESS_KEY_ID","AZURE_CLIENT_SECRET"];
  const found = {};
  for (const key of keys) {
    if (process.env[key]) found[key] = process.env[key];
  }
  console.log(JSON.stringify(found));
} else if (mode === "fail") {
  console.log("fixture stdout");
  console.error("fixture stderr");
  process.exit(7);
} else if (mode === "sleep") {
  setTimeout(() => {}, 5000);
} else {
  console.log("fixture ok");
}
"#,
        )
        .expect("write fixture");
    }

    fn command_db_path(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "cluex-{name}-{}.sqlite3",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("time")
                .as_nanos()
        ))
    }

    fn seed_core_command(
        db_path: &std::path::Path,
        root: &std::path::Path,
        executable: &str,
        argv: Vec<String>,
        timeout_ms: Option<i64>,
    ) -> RunCommandRequest {
        let mut connection = Connection::open(db_path).expect("db");
        ensure_project_brain_schema(&connection).expect("schema");
        seed_project_at(&connection, root);
        seed_agent_run(&connection, "validating");
        let command = build_display_command(executable, &argv);
        let mut proposal = proposal_fixture();
        proposal.project_root = Some(root.to_string_lossy().to_string());
        proposal.cwd = Some(root.to_string_lossy().to_string());
        proposal.command = Some(command);
        proposal.executable = Some(executable.to_string());
        proposal.argv = Some(argv.clone());
        proposal.timeout_ms = timeout_ms.or(Some(60_000));
        persist_proposal(&mut connection, &proposal);
        RunCommandRequest {
            project_root: root.to_string_lossy().to_string(),
            cwd: root.to_string_lossy().to_string(),
            executable: executable.to_string(),
            argv,
            timeout_ms: timeout_ms.map(|value| value as u64).or(Some(60_000)),
            ..request_fixture()
        }
    }

    #[test]
    fn command_rejection_serializes_stable_code() {
        let rejection = reject(
            CommandRejectionCode::ProposalNotApproved,
            "Command proposal is not approved for execution.",
            Some("proposal_1".to_string()),
            false,
        );
        let value = serde_json::to_value(rejection).expect("serialize rejection");
        assert_eq!(value["code"], "proposal_not_approved");
        assert_eq!(value["proposalId"], "proposal_1");
        assert_eq!(value["retryable"], false);
    }

    #[test]
    fn terminal_and_interrupted_runs_are_rejected_before_execution_claim() {
        let proposal = proposal_fixture();
        let request = request_fixture();

        let interrupted = verify_agent_run(Some(&run_fixture("interrupted")), &proposal, &request)
            .expect_err("interrupted run should reject");
        assert_eq!(interrupted.code, CommandRejectionCode::RunInterrupted);

        let done = verify_agent_run(Some(&run_fixture("done")), &proposal, &request)
            .expect_err("terminal run should reject");
        assert_eq!(done.code, CommandRejectionCode::RunTerminal);
    }

    #[test]
    fn execution_claim_allows_exactly_one_successful_claim() {
        let mut connection = Connection::open_in_memory().expect("memory db");
        ensure_project_brain_schema(&connection).expect("schema");
        seed_project(&connection);
        let proposal = proposal_fixture();
        {
            let transaction = connection.transaction().expect("transaction");
            upsert_tool_action(&transaction, &proposal).expect("insert proposal");
            transaction.commit().expect("commit proposal");
        }

        let mut first_claim = proposal.clone();
        claim_execution(&mut connection, &proposal, &mut first_claim, "2")
            .expect("first claim succeeds");

        let mut second_claim = proposal.clone();
        let rejection = claim_execution(&mut connection, &proposal, &mut second_claim, "3")
            .expect_err("second claim rejects");
        assert_eq!(rejection.code, CommandRejectionCode::ProposalAlreadyRunning);

        let attempt: i64 = connection
            .query_row(
                "SELECT execution_attempt FROM tool_actions WHERE id = 'proposal_1'",
                [],
                |row| row.get(0),
            )
            .expect("attempt");
        assert_eq!(attempt, 1);
    }

    #[test]
    fn concurrent_claims_across_sqlite_connections_allow_one_spawn_candidate() {
        let db_path = std::env::temp_dir().join(format!(
            "cluex-command-claim-{}.sqlite3",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("time")
                .as_nanos()
        ));
        {
            let mut connection = Connection::open(&db_path).expect("file db");
            ensure_project_brain_schema(&connection).expect("schema");
            seed_project(&connection);
            let transaction = connection.transaction().expect("transaction");
            upsert_tool_action(&transaction, &proposal_fixture()).expect("insert proposal");
            transaction.commit().expect("commit proposal");
        }

        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let mut handles = Vec::new();
        for index in 0..2 {
            let db_path = db_path.clone();
            let barrier = barrier.clone();
            handles.push(std::thread::spawn(move || {
                let mut connection = Connection::open(&db_path).expect("thread db");
                let proposal = read_tool_action_by_id(&connection, "proposal_1")
                    .expect("read proposal")
                    .expect("proposal");
                let mut running = proposal.clone();
                barrier.wait();
                claim_execution(
                    &mut connection,
                    &proposal,
                    &mut running,
                    &format!("thread-{index}"),
                )
                .is_ok()
            }));
        }

        let successes = handles
            .into_iter()
            .map(|handle| handle.join().expect("thread join"))
            .filter(|success| *success)
            .count();
        let connection = Connection::open(&db_path).expect("final db");
        let persisted: (String, i64) = connection
            .query_row(
                "SELECT execution_status, execution_attempt FROM tool_actions WHERE id = 'proposal_1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("persisted claim");

        assert_eq!(successes, 1);
        assert_eq!(persisted.0, "executing");
        assert_eq!(persisted.1, 1);
        let _ = std::fs::remove_file(db_path);
    }

    #[test]
    fn command_core_rejects_missing_proposal_without_claim_spawn_or_result() {
        let root = temp_project_root("missing-proposal");
        write_command_fixture(&root);
        let db_path = command_db_path("missing-proposal");
        {
            let connection = Connection::open(&db_path).expect("db");
            ensure_project_brain_schema(&connection).expect("schema");
            seed_project_at(&connection, &root);
            seed_agent_run(&connection, "validating");
        }
        let request = RunCommandRequest {
            proposal_id: "missing_proposal".to_string(),
            project_root: root.to_string_lossy().to_string(),
            cwd: root.to_string_lossy().to_string(),
            executable: "node".to_string(),
            argv: vec!["cluex-command-fixture.js".to_string()],
            ..request_fixture()
        };
        let spawn_boundary = AtomicUsize::new(0);

        let rejection = run_project_command_core(&db_path, request, Some(&spawn_boundary))
            .expect_err("missing proposal rejects");
        let connection = Connection::open(&db_path).expect("db");
        let action_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM tool_actions", [], |row| row.get(0))
            .expect("action count");
        let result_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM tool_results", [], |row| row.get(0))
            .expect("result count");

        assert_eq!(rejection.code, CommandRejectionCode::ProposalNotFound);
        assert_eq!(spawn_boundary.load(Ordering::SeqCst), 0);
        assert_eq!(action_count, 0);
        assert_eq!(result_count, 0);
        let _ = std::fs::remove_file(db_path);
    }

    #[test]
    fn command_core_duplicate_callers_reach_one_spawn_boundary() {
        let root = temp_project_root("spawn-once");
        write_command_fixture(&root);
        let db_path = command_db_path("spawn-once");
        let request = seed_core_command(
            &db_path,
            &root,
            "node",
            vec!["cluex-command-fixture.js".to_string(), "sleep".to_string()],
            Some(1_000),
        );
        let spawn_boundary = std::sync::Arc::new(AtomicUsize::new(0));
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let mut handles = Vec::new();
        for _ in 0..2 {
            let db_path = db_path.clone();
            let request = request.clone();
            let spawn_boundary = spawn_boundary.clone();
            let barrier = barrier.clone();
            handles.push(std::thread::spawn(move || {
                barrier.wait();
                run_project_command_core(&db_path, request, Some(spawn_boundary.as_ref()))
            }));
        }
        let results: Vec<_> = handles
            .into_iter()
            .map(|handle| handle.join().expect("thread join"))
            .collect();
        let successes = results.iter().filter(|result| result.is_ok()).count();
        let duplicate_rejections = results
            .iter()
            .filter_map(|result| result.as_ref().err())
            .filter(|rejection| {
                matches!(
                    rejection.code,
                    CommandRejectionCode::ProposalAlreadyRunning
                        | CommandRejectionCode::ProposalAlreadyExecuted
                        | CommandRejectionCode::ExecutionClaimFailed
                )
            })
            .count();
        let connection = Connection::open(&db_path).expect("db");
        let persisted: (String, i64, i64) = connection
            .query_row(
                "SELECT execution_status, execution_attempt,
                        (SELECT COUNT(*) FROM tool_results WHERE proposal_id = 'proposal_1')
                 FROM tool_actions WHERE id = 'proposal_1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("persisted command");

        assert_eq!(successes, 1, "results: {results:?}");
        assert_eq!(duplicate_rejections, 1, "results: {results:?}");
        assert_eq!(
            spawn_boundary.load(Ordering::SeqCst),
            1,
            "results: {results:?}"
        );
        assert_eq!(persisted.1, 1);
        assert!(persisted.2 <= 1);
        assert_ne!(persisted.0, "executing");
        let _ = std::fs::remove_file(db_path);
    }

    #[test]
    fn command_core_child_environment_excludes_secret_sentinels() {
        let root = temp_project_root("env-proof");
        write_command_fixture(&root);
        let db_path = command_db_path("env-proof");
        for (key, value) in [
            ("OPENAI_API_KEY", "sentinel-openai"),
            ("ANTHROPIC_API_KEY", "sentinel-anthropic"),
            ("HF_TOKEN", "sentinel-hf"),
            ("GITHUB_TOKEN", "sentinel-github"),
            ("NPM_TOKEN", "sentinel-npm"),
            ("AWS_ACCESS_KEY_ID", "sentinel-aws"),
            ("AZURE_CLIENT_SECRET", "sentinel-azure"),
        ] {
            std::env::set_var(key, value);
        }
        let request = seed_core_command(
            &db_path,
            &root,
            "node",
            vec!["cluex-command-fixture.js".to_string(), "env".to_string()],
            Some(60_000),
        );

        let response = run_project_command_core(&db_path, request, None).expect("run command");

        assert_eq!(response.exit_code, Some(0));
        for sentinel in [
            "sentinel-openai",
            "sentinel-anthropic",
            "sentinel-hf",
            "sentinel-github",
            "sentinel-npm",
            "sentinel-aws",
            "sentinel-azure",
        ] {
            assert!(!response.stdout.contains(sentinel));
        }
        assert_eq!(response.stdout.trim(), "{}");
        let _ = std::fs::remove_file(db_path);
    }

    #[test]
    fn command_core_persists_real_timeout_nonzero_and_missing_executable_outcomes() {
        let cases = [
            (
                "timeout",
                "node",
                vec!["cluex-command-fixture.js".to_string(), "sleep".to_string()],
                Some(1_000),
                "timed_out",
                "timeout",
                None,
            ),
            (
                "nonzero",
                "node",
                vec!["cluex-command-fixture.js".to_string(), "fail".to_string()],
                Some(60_000),
                "failed",
                "process_exit",
                Some(7),
            ),
            (
                "missing",
                "cluex-missing-executable-r3",
                vec![],
                Some(60_000),
                "unavailable",
                "spawn_error",
                None,
            ),
        ];

        for (name, executable, argv, timeout, expected_status, expected_reason, expected_exit) in
            cases
        {
            let root = temp_project_root(name);
            write_command_fixture(&root);
            let db_path = command_db_path(name);
            let request = seed_core_command(&db_path, &root, executable, argv, timeout);

            let response =
                run_project_command_core(&db_path, request.clone(), None).expect("run command");

            let connection = Connection::open(&db_path).expect("db");
            let persisted: (String, i64, String, Option<i32>, String) = connection
                .query_row(
                    "SELECT a.execution_status,
                            (SELECT COUNT(*) FROM tool_results WHERE proposal_id = 'proposal_1'),
                            r.termination_reason,
                            r.exit_code,
                            COALESCE(r.stdout, '') || COALESCE(r.stderr, '')
                     FROM tool_actions a
                     JOIN tool_results r ON r.id = a.last_execution_result_id
                     WHERE a.id = 'proposal_1'",
                    [],
                    |row| {
                        Ok((
                            row.get(0)?,
                            row.get(1)?,
                            row.get(2)?,
                            row.get(3)?,
                            row.get(4)?,
                        ))
                    },
                )
                .expect("persisted result");
            let rerun = run_project_command_core(&db_path, request, None)
                .expect_err("terminal rerun rejects");

            assert_eq!(persisted.0, expected_status, "{name}");
            assert_eq!(persisted.1, 1, "{name}");
            assert_eq!(persisted.2, expected_reason, "{name}");
            if name == "timeout" {
                assert!(response.timed_out);
            } else {
                assert_eq!(persisted.3, expected_exit, "{name}");
            }
            assert_ne!(persisted.0, "executing");
            assert_eq!(rerun.code, CommandRejectionCode::ProposalTerminal, "{name}");
            if name == "nonzero" {
                assert!(persisted.4.contains("fixture stdout"));
                assert!(persisted.4.contains("fixture stderr"));
                assert_eq!(response.exit_code, Some(7));
            }
            let _ = std::fs::remove_file(db_path);
        }
    }

    #[test]
    fn request_verifier_returns_typed_rejections_for_mismatched_authority_fields() {
        let proposal = proposal_fixture();
        let base = request_fixture();
        let cases: Vec<(&str, RunCommandRequest, CommandRejectionCode)> = vec![
            (
                "project mismatch",
                RunCommandRequest {
                    project_id: "other".to_string(),
                    ..base.clone()
                },
                CommandRejectionCode::ProjectMismatch,
            ),
            (
                "run mismatch",
                RunCommandRequest {
                    run_id: "other".to_string(),
                    ..base.clone()
                },
                CommandRejectionCode::RunMismatch,
            ),
            (
                "action mismatch",
                RunCommandRequest {
                    action_id: Some("other".to_string()),
                    ..base.clone()
                },
                CommandRejectionCode::ActionMismatch,
            ),
            (
                "validation plan mismatch",
                RunCommandRequest {
                    validation_plan_id: Some("plan_1".to_string()),
                    ..base.clone()
                },
                CommandRejectionCode::ValidationPlanMismatch,
            ),
            (
                "root revision mismatch",
                RunCommandRequest {
                    root_resolution_revision: Some("other".to_string()),
                    ..base.clone()
                },
                CommandRejectionCode::RootRevisionMismatch,
            ),
            (
                "index revision mismatch",
                RunCommandRequest {
                    index_revision: Some("other".to_string()),
                    ..base.clone()
                },
                CommandRejectionCode::IndexRevisionMismatch,
            ),
            (
                "cwd mismatch",
                RunCommandRequest {
                    cwd: "C:\\other".to_string(),
                    ..base.clone()
                },
                CommandRejectionCode::CwdMismatch,
            ),
            (
                "executable mismatch",
                RunCommandRequest {
                    executable: "node".to_string(),
                    ..base.clone()
                },
                CommandRejectionCode::ExecutableMismatch,
            ),
            (
                "argv mismatch",
                RunCommandRequest {
                    argv: vec!["run".to_string(), "build".to_string()],
                    ..base.clone()
                },
                CommandRejectionCode::ArgvMismatch,
            ),
            (
                "environment policy mismatch",
                RunCommandRequest {
                    environment_policy_id: Some("other".to_string()),
                    ..base.clone()
                },
                CommandRejectionCode::EnvironmentPolicyMismatch,
            ),
            (
                "timeout mismatch",
                RunCommandRequest {
                    timeout_ms: Some(1_000),
                    ..base.clone()
                },
                CommandRejectionCode::TimeoutPolicyMismatch,
            ),
            (
                "output limit mismatch",
                RunCommandRequest {
                    max_output_bytes: Some(1_024),
                    ..base.clone()
                },
                CommandRejectionCode::OutputLimitMismatch,
            ),
            (
                "risk not approved",
                RunCommandRequest {
                    explicit_approval: false,
                    ..base.clone()
                },
                CommandRejectionCode::RiskNotApproved,
            ),
        ];

        for (name, request, expected) in cases {
            let rejection = verify_command_request(&proposal, &request).unwrap_err();
            assert_eq!(rejection.code, expected, "{name}");
        }
    }

    #[test]
    fn request_verifier_rejects_unapproved_and_terminal_proposals() {
        let request = request_fixture();
        let mut unapproved = proposal_fixture();
        unapproved.status = "pending".to_string();
        assert_eq!(
            verify_command_request(&unapproved, &request)
                .unwrap_err()
                .code,
            CommandRejectionCode::ProposalNotApproved
        );

        let mut terminal = proposal_fixture();
        terminal.execution_status = Some("succeeded".to_string());
        assert_eq!(
            verify_command_request(&terminal, &request)
                .unwrap_err()
                .code,
            CommandRejectionCode::ProposalTerminal
        );

        let mut inconsistent = proposal_fixture();
        inconsistent.execution_status = Some("draft".to_string());
        assert_eq!(
            verify_command_request(&inconsistent, &request)
                .unwrap_err()
                .code,
            CommandRejectionCode::ProposalStateInconsistent
        );
    }

    #[test]
    fn durable_project_root_authority_rejects_broader_request_root() {
        let durable_root = temp_project_root("durable-root");
        let broader_root = durable_root.parent().expect("parent").to_path_buf();
        let mut proposal = proposal_fixture();
        proposal.project_root = Some(durable_root.to_string_lossy().to_string());
        proposal.cwd = Some(durable_root.to_string_lossy().to_string());
        let request = RunCommandRequest {
            project_root: broader_root.to_string_lossy().to_string(),
            cwd: durable_root.to_string_lossy().to_string(),
            ..request_fixture()
        };

        let rejection = verify_project_root_authority(
            &durable_root.canonicalize().expect("canonical"),
            &proposal,
            &request,
        )
        .expect_err("broader frontend root cannot widen authority");
        assert_eq!(rejection.code, CommandRejectionCode::ProjectRootMismatch);
    }

    #[test]
    fn durable_project_root_authority_allows_matching_assertions() {
        let durable_root = temp_project_root("matching-root");
        let mut proposal = proposal_fixture();
        proposal.project_root = Some(durable_root.to_string_lossy().to_string());
        proposal.cwd = Some(durable_root.to_string_lossy().to_string());
        let request = RunCommandRequest {
            project_root: durable_root.to_string_lossy().to_string(),
            cwd: durable_root.to_string_lossy().to_string(),
            ..request_fixture()
        };

        verify_project_root_authority(
            &durable_root.canonicalize().expect("canonical"),
            &proposal,
            &request,
        )
        .expect("matching durable root assertions are allowed");
    }

    #[test]
    fn terminal_result_persistence_records_timeout_failure_and_unavailable_truthfully() {
        let cases = [
            ("timed_out", Some(1), true, "timeout", "error", "timed_out"),
            ("failed", Some(7), false, "process_exit", "error", "failed"),
            (
                "unavailable",
                None,
                false,
                "spawn_error",
                "error",
                "unavailable",
            ),
            (
                "succeeded",
                Some(0),
                false,
                "process_exit",
                "success",
                "succeeded",
            ),
        ];

        for (terminal_status, exit_code, timed_out, reason, result_status, expected_proposal) in
            cases
        {
            let mut connection = Connection::open_in_memory().expect("memory db");
            ensure_project_brain_schema(&connection).expect("schema");
            seed_project(&connection);
            let proposal = proposal_fixture();
            persist_proposal(&mut connection, &proposal);
            let request = request_fixture();
            {
                let transaction = connection.transaction().expect("transaction");
                persist_terminal_result(
                    &transaction,
                    &proposal,
                    &request,
                    std::path::Path::new("C:\\workspace"),
                    "2",
                    "3",
                    12,
                    "command_result_proposal_1",
                    terminal_status,
                    exit_code,
                    timed_out,
                    "stdout".to_string(),
                    "stderr".to_string(),
                    false,
                    false,
                    reason.to_string(),
                )
                .expect("persist terminal result");
                transaction.commit().expect("commit result");
            }

            let persisted: (String, String, Option<i32>, String, i64, String) = connection
                .query_row(
                    "SELECT a.execution_status, r.status, r.exit_code, r.termination_reason, r.duration_ms, a.last_execution_result_id
                     FROM tool_actions a JOIN tool_results r ON r.id = a.last_execution_result_id
                     WHERE a.id = 'proposal_1'",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?)),
                )
                .expect("persisted terminal result");
            assert_eq!(persisted.0, expected_proposal);
            assert_eq!(persisted.1, result_status);
            assert_eq!(persisted.2, exit_code);
            assert_eq!(persisted.3, reason);
            assert_eq!(persisted.4, 12);
            assert_eq!(persisted.5, "command_result_proposal_1");

            let rejection = claim_execution(&mut connection, &proposal, &mut proposal.clone(), "4")
                .expect_err("terminal proposal cannot be claimed again");
            assert_eq!(
                rejection.code,
                CommandRejectionCode::ProposalAlreadyExecuted
            );
        }
    }

    #[test]
    fn terminal_result_persistence_rejects_conflicting_result_id() {
        let mut connection = Connection::open_in_memory().expect("memory db");
        ensure_project_brain_schema(&connection).expect("schema");
        seed_project(&connection);
        let proposal = proposal_fixture();
        persist_proposal(&mut connection, &proposal);
        let mut other_proposal = proposal_fixture();
        other_proposal.id = "other_proposal".to_string();
        other_proposal.action_id = Some("other_proposal".to_string());
        persist_proposal(&mut connection, &other_proposal);
        connection
            .execute(
                "INSERT INTO tool_results (id, project_id, proposal_id, action_id, action_type, status, summary, created_at)
                 VALUES ('command_result_proposal_1', 'project_1', 'other_proposal', 'other_proposal', 'run_command', 'error', 'conflict', '1')",
                [],
            )
            .expect("seed conflicting result");
        let request = request_fixture();
        let transaction = connection.transaction().expect("transaction");
        let rejection = persist_terminal_result(
            &transaction,
            &proposal,
            &request,
            std::path::Path::new("C:\\workspace"),
            "2",
            "3",
            12,
            "command_result_proposal_1",
            "failed",
            Some(1),
            false,
            String::new(),
            "stderr".to_string(),
            false,
            false,
            "process_exit".to_string(),
        )
        .expect_err("conflicting result id rejects");
        assert_eq!(rejection.code, CommandRejectionCode::ResultConflict);
    }

    #[test]
    fn sanitized_environment_excludes_common_secret_variables() {
        std::env::set_var("OPENAI_API_KEY", "sentinel-openai");
        std::env::set_var("ANTHROPIC_API_KEY", "sentinel-anthropic");
        std::env::set_var("HF_TOKEN", "sentinel-hf");
        std::env::set_var("GITHUB_TOKEN", "sentinel-github");
        std::env::set_var("NPM_TOKEN", "sentinel-npm");
        std::env::set_var("AWS_ACCESS_KEY_ID", "sentinel-aws");
        std::env::set_var("AZURE_CLIENT_SECRET", "sentinel-azure");

        let env = safe_environment();
        for key in [
            "OPENAI_API_KEY",
            "ANTHROPIC_API_KEY",
            "HF_TOKEN",
            "GITHUB_TOKEN",
            "NPM_TOKEN",
            "AWS_ACCESS_KEY_ID",
            "AZURE_CLIENT_SECRET",
        ] {
            assert!(!env.contains_key(key));
        }
    }
}
