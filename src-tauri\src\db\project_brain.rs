use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{AppHandle, Manager};

use crate::config::{PROJECT_BRAIN_SCHEMA, PROJECT_BRAIN_SCHEMA_VERSION};
use crate::types::{
    ActivityEventRecord, AgentLoopRunRecord, AgentRunRecord, ConversationRecord,
    FileChangeProposalRecord, MessageRecord, ModelArtifactRecord, ProjectBrainPreviewRow,
    ProjectBrainPreviewTable, ProjectBrainSnapshot, ProjectBrainTableCounts, ProjectRecord,
    RepoMapRecord, RunAuditEventRecord, TaskRecord, ToolActionRecord, ToolResultRecord,
    ValidationPlanCommandRecord, ValidationPlanRecord, ValidationPlanRecoverySummary,
    ValidationResultRecord,
};

pub const PROJECT_BRAIN_APPLICATION_ID: i64 = 0x434C5850;

pub fn project_brain_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    Ok(app_data_dir.join("project-brain.sqlite3"))
}

pub fn configure_project_brain_connection(connection: &Connection) -> Result<(), String> {
    connection
        .busy_timeout(Duration::from_secs(5))
        .map_err(|error| error.to_string())?;
    ensure_project_brain_application_id(connection, true)?;
    connection
        .execute_batch(
            "
            PRAGMA foreign_keys = ON;
            PRAGMA synchronous = FULL;
            ",
        )
        .map_err(|error| error.to_string())?;
    match connection.execute_batch("PRAGMA journal_mode = WAL;") {
        Ok(()) => Ok(()),
        Err(error) => {
            let message = error.to_string().to_lowercase();
            if message.contains("database is locked") || message.contains("database is busy") {
                Ok(())
            } else {
                Err(error.to_string())
            }
        }
    }
}

pub fn open_project_brain_connection(path: impl AsRef<Path>) -> Result<Connection, String> {
    let connection = Connection::open(path).map_err(|error| error.to_string())?;
    configure_project_brain_connection(&connection)?;
    Ok(connection)
}

pub fn open_project_brain_readonly_connection(
    path: impl AsRef<Path>,
) -> Result<Connection, String> {
    let connection = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| error.to_string())?;
    connection
        .busy_timeout(Duration::from_secs(5))
        .map_err(|error| error.to_string())?;
    connection
        .execute_batch("PRAGMA foreign_keys = ON;")
        .map_err(|error| error.to_string())?;
    ensure_project_brain_application_id(&connection, false)?;
    let user_version = read_user_version(&connection)?;
    if user_version > PROJECT_BRAIN_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported Project Brain schema user_version {user_version}; maximum supported is {PROJECT_BRAIN_SCHEMA_VERSION}."
        ));
    }
    if user_version == 0 {
        return Err("Project Brain schema user_version is missing.".to_string());
    }
    Ok(connection)
}

pub fn ensure_project_brain_schema(connection: &Connection) -> Result<(), String> {
    configure_project_brain_connection(connection)?;
    for statement in PROJECT_BRAIN_SCHEMA {
        if is_project_brain_index_statement(statement) {
            continue;
        }
        connection
            .execute_batch(statement)
            .map_err(|error| error.to_string())?;
    }
    add_column_if_missing(connection, "projects", "archived_at", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "run_id", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "raw_path", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "display_path", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "project_root", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "executable", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "argv_json", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "action_id", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "validation_plan_id", "TEXT")?;
    add_column_if_missing(
        connection,
        "tool_actions",
        "root_resolution_revision",
        "TEXT",
    )?;
    add_column_if_missing(connection, "tool_actions", "index_revision", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "environment_policy_id", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "timeout_ms", "INTEGER")?;
    add_column_if_missing(connection, "tool_actions", "max_output_bytes", "INTEGER")?;
    add_column_if_missing(connection, "tool_actions", "risk_class", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "risk_reasons_json", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "grounding_json", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "template_id", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "template_version", "TEXT")?;
    add_column_if_missing(
        connection,
        "tool_actions",
        "template_variables_json",
        "TEXT",
    )?;
    add_column_if_missing(connection, "tool_actions", "planned_files_json", "TEXT")?;
    add_column_if_missing(
        connection,
        "tool_actions",
        "planned_content_hashes_json",
        "TEXT",
    )?;
    add_column_if_missing(
        connection,
        "tool_actions",
        "observed_content_hashes_json",
        "TEXT",
    )?;
    add_column_if_missing(
        connection,
        "tool_actions",
        "template_directories_json",
        "TEXT",
    )?;
    add_column_if_missing(connection, "tool_actions", "staging_directory", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "cleanup_status", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "batch_execution_status", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "publication_result", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "validation_result_id", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "recovery_status", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "execution_attempt", "INTEGER")?;
    add_column_if_missing(connection, "tool_actions", "execution_status", "TEXT")?;
    add_column_if_missing(
        connection,
        "tool_actions",
        "last_execution_result_id",
        "TEXT",
    )?;
    add_column_if_missing(connection, "tool_actions", "approved_at", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "updated_at", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "started_at", "TEXT")?;
    add_column_if_missing(connection, "tool_actions", "finished_at", "TEXT")?;
    add_column_if_missing(connection, "tool_results", "run_id", "TEXT")?;
    add_column_if_missing(connection, "tool_results", "proposal_id", "TEXT")?;
    add_column_if_missing(connection, "tool_results", "stdout", "TEXT")?;
    add_column_if_missing(connection, "tool_results", "stderr", "TEXT")?;
    add_column_if_missing(connection, "tool_results", "stdout_truncated", "INTEGER")?;
    add_column_if_missing(connection, "tool_results", "stderr_truncated", "INTEGER")?;
    add_column_if_missing(connection, "tool_results", "exit_code", "INTEGER")?;
    add_column_if_missing(connection, "tool_results", "duration_ms", "INTEGER")?;
    add_column_if_missing(connection, "tool_results", "termination_reason", "TEXT")?;
    add_column_if_missing(connection, "tool_results", "started_at", "TEXT")?;
    add_column_if_missing(connection, "tool_results", "finished_at", "TEXT")?;
    ensure_unique_tool_result_proposal_ids(connection)?;
    add_column_if_missing(connection, "agent_runs", "access_profile_id", "TEXT")?;
    add_column_if_missing(connection, "validation_plan_commands", "created_at", "TEXT")?;
    add_column_if_missing(connection, "validation_plan_commands", "updated_at", "TEXT")?;
    add_column_if_missing(connection, "file_change_proposals", "action_id", "TEXT")?;
    for statement in PROJECT_BRAIN_SCHEMA {
        if !is_project_brain_index_statement(statement) {
            continue;
        }
        connection
            .execute_batch(statement)
            .map_err(|error| error.to_string())?;
    }
    connection
        .execute(
            "INSERT INTO project_brain_meta (key, value)
             VALUES ('schema_version', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [PROJECT_BRAIN_SCHEMA_VERSION.to_string()],
        )
        .map_err(|error| error.to_string())?;
    connection
        .pragma_update(None, "user_version", PROJECT_BRAIN_SCHEMA_VERSION)
        .map_err(|error| error.to_string())?;
    let user_version = read_user_version(connection)?;
    if user_version != PROJECT_BRAIN_SCHEMA_VERSION {
        return Err(format!(
            "Project Brain user_version {user_version} does not match schema version {PROJECT_BRAIN_SCHEMA_VERSION}."
        ));
    }
    Ok(())
}

fn is_project_brain_index_statement(statement: &str) -> bool {
    statement.trim_start().starts_with("CREATE INDEX")
}

fn ensure_project_brain_application_id(
    connection: &Connection,
    writable: bool,
) -> Result<(), String> {
    let application_id = read_application_id(connection)?;
    if application_id == PROJECT_BRAIN_APPLICATION_ID {
        return Ok(());
    }
    if application_id != 0 {
        return Err(format!(
            "Conflicting SQLite application_id {application_id}; expected Cluex Project Brain application_id {PROJECT_BRAIN_APPLICATION_ID}."
        ));
    }
    if !writable {
        return Err("Project Brain application_id is missing in read-only mode.".to_string());
    }
    connection
        .pragma_update(None, "application_id", PROJECT_BRAIN_APPLICATION_ID)
        .map_err(|error| error.to_string())?;
    let updated = read_application_id(connection)?;
    if updated != PROJECT_BRAIN_APPLICATION_ID {
        return Err(format!(
            "Could not set Project Brain application_id to {PROJECT_BRAIN_APPLICATION_ID}; observed {updated}."
        ));
    }
    Ok(())
}

fn read_application_id(connection: &Connection) -> Result<i64, String> {
    connection
        .query_row("PRAGMA application_id", [], |row| row.get(0))
        .map_err(|error| error.to_string())
}

fn read_user_version(connection: &Connection) -> Result<i64, String> {
    connection
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|error| error.to_string())
}

fn ensure_unique_tool_result_proposal_ids(connection: &Connection) -> Result<(), String> {
    let duplicate: Option<(String, i64)> = connection
        .query_row(
            "SELECT proposal_id, COUNT(*)
             FROM tool_results
             WHERE proposal_id IS NOT NULL
             GROUP BY proposal_id
             HAVING COUNT(*) > 1
             LIMIT 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    if let Some((proposal_id, count)) = duplicate {
        return Err(format!(
            "Cannot apply Project Brain schema v6: proposal_id {proposal_id} has {count} tool_results records."
        ));
    }
    connection
        .execute_batch(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_tool_results_unique_proposal_id
             ON tool_results(proposal_id)
             WHERE proposal_id IS NOT NULL",
        )
        .map_err(|error| error.to_string())
}

fn add_column_if_missing(
    connection: &Connection,
    table_name: &str,
    column_name: &str,
    column_type: &str,
) -> Result<(), String> {
    let mut statement = connection
        .prepare(&format!("PRAGMA table_info({table_name})"))
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| error.to_string())?;
    for row in rows {
        if row.map_err(|error| error.to_string())? == column_name {
            return Ok(());
        }
    }

    connection
        .execute_batch(&format!(
            "ALTER TABLE {table_name} ADD COLUMN {column_name} {column_type}"
        ))
        .map_err(|error| error.to_string())
}

pub fn read_schema_version(connection: &Connection) -> Result<i64, String> {
    let result = connection.query_row(
        "SELECT value FROM project_brain_meta WHERE key = 'schema_version'",
        [],
        |row| row.get::<_, String>(0),
    );

    match result {
        Ok(value) => value.parse::<i64>().map_err(|error| error.to_string()),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(0),
        Err(error) => Err(error.to_string()),
    }
}

pub fn read_project_brain_counts(
    connection: &Connection,
) -> Result<ProjectBrainTableCounts, String> {
    Ok(ProjectBrainTableCounts {
        projects: count_rows_if_table_exists(connection, "projects")?,
        conversations: count_rows_if_table_exists(connection, "conversations")?,
        messages: count_rows_if_table_exists(connection, "messages")?,
        tasks: count_rows_if_table_exists(connection, "tasks")?,
        activity_events: count_rows_if_table_exists(connection, "activity_events")?,
        tool_actions: count_rows_if_table_exists(connection, "tool_actions")?,
        tool_results: count_rows_if_table_exists(connection, "tool_results")?,
        agent_loop_runs: count_rows_if_table_exists(connection, "agent_loop_runs")?,
        agent_runs: count_rows_if_table_exists(connection, "agent_runs")?,
        run_audit_events: count_rows_if_table_exists(connection, "run_audit_events")?,
        file_change_proposals: count_rows_if_table_exists(connection, "file_change_proposals")?,
        validation_results: count_rows_if_table_exists(connection, "validation_results")?,
        model_artifacts: count_rows_if_table_exists(connection, "model_artifacts")?,
    })
}

fn count_rows_if_table_exists(connection: &Connection, table_name: &str) -> Result<i64, String> {
    let exists: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
            [table_name],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;

    if exists == 0 {
        return Ok(0);
    }

    let query = format!("SELECT COUNT(*) FROM {table_name}");
    connection
        .query_row(&query, [], |row| row.get(0))
        .map_err(|error| error.to_string())
}

pub fn count_project_brain_tables(connection: &Connection) -> Result<i64, String> {
    connection
        .query_row(
            "SELECT COUNT(*)
             FROM sqlite_master
             WHERE type = 'table'
             AND name IN (
                'project_brain_meta',
                'projects',
                'conversations',
                'messages',
                'tasks',
                'activity_events',
                'tool_actions',
                'tool_results',
                'agent_loop_runs',
                'agent_runs',
                'run_audit_events',
                'file_change_proposals',
                'validation_results',
                'validation_plans',
                'validation_plan_commands',
                'model_artifacts',
                'project_index_snapshots',
                'project_index_entries',
                'settings',
                'schema_migrations'
             )",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())
}

pub fn read_project_index_snapshot(
    connection: &Connection,
    project_id: &str,
    root_resolution_revision: &str,
) -> Result<Option<RepoMapRecord>, String> {
    if !table_exists(connection, "project_index_snapshots")? {
        return Ok(None);
    }

    let result: Result<String, rusqlite::Error> = connection.query_row(
        "SELECT repo_json
         FROM project_index_snapshots
         WHERE project_id = ?1 AND root_resolution_revision = ?2",
        params![project_id, root_resolution_revision],
        |row| row.get(0),
    );

    match result {
        Ok(repo_json) => serde_json::from_str(&repo_json)
            .map(Some)
            .map_err(|error| error.to_string()),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

pub fn inspect_project_brain_tables(
    connection: &Connection,
    limit: i64,
) -> Result<Vec<ProjectBrainPreviewTable>, String> {
    Ok(vec![
        preview_table(
            connection,
            "projects",
            "SELECT id, name, status, root_path, created_at
             FROM projects
             ORDER BY updated_at DESC, created_at DESC
             LIMIT ?1",
            limit,
        )?,
        preview_table(
            connection,
            "conversations",
            "SELECT id, title, mode, project_id, created_at
             FROM conversations
             ORDER BY updated_at DESC, created_at DESC
             LIMIT ?1",
            limit,
        )?,
        preview_table(
            connection,
            "messages",
            "SELECT id, role, COALESCE(model, ''), substr(content, 1, 90), created_at
             FROM messages
             ORDER BY created_at DESC
             LIMIT ?1",
            limit,
        )?,
        preview_table(
            connection,
            "tasks",
            "SELECT id, title, status, mode || ' / ' || priority || ' / ' || risk, created_at
             FROM tasks
             ORDER BY updated_at DESC, created_at DESC
             LIMIT ?1",
            limit,
        )?,
        preview_table(
            connection,
            "activity_events",
            "SELECT id, summary, event_type, COALESCE(task_id, ''), created_at
             FROM activity_events
             ORDER BY created_at DESC
             LIMIT ?1",
            limit,
        )?,
        preview_table(
            connection,
            "tool_actions",
            "SELECT id, title, status, type, created_at
             FROM tool_actions
             ORDER BY created_at DESC
             LIMIT ?1",
            limit,
        )?,
        preview_table(
            connection,
            "tool_results",
            "SELECT id, summary, status, action_type, created_at
             FROM tool_results
             ORDER BY created_at DESC
             LIMIT ?1",
            limit,
        )?,
        preview_table(
            connection,
            "agent_loop_runs",
            "SELECT id, goal, 'reviewed', 'valid ' || valid_action_count || ' / invalid ' || invalid_action_count, created_at
             FROM agent_loop_runs
             ORDER BY created_at DESC
             LIMIT ?1",
            limit,
        )?,
    ])
}

fn preview_table(
    connection: &Connection,
    table_name: &str,
    query: &str,
    limit: i64,
) -> Result<ProjectBrainPreviewTable, String> {
    if !table_exists(connection, table_name)? {
        return Ok(ProjectBrainPreviewTable {
            table_name: table_name.to_string(),
            rows: Vec::new(),
        });
    }

    let mut statement = connection
        .prepare(query)
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            Ok(ProjectBrainPreviewRow {
                id: row.get(0)?,
                title: row.get(1)?,
                status: row.get(2)?,
                detail: row.get(3)?,
                created_at: row.get(4)?,
            })
        })
        .map_err(|error| error.to_string())?;

    let mut preview_rows = Vec::new();
    for row in rows {
        preview_rows.push(row.map_err(|error| error.to_string())?);
    }

    Ok(ProjectBrainPreviewTable {
        table_name: table_name.to_string(),
        rows: preview_rows,
    })
}

fn table_exists(connection: &Connection, table_name: &str) -> Result<bool, String> {
    let count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
            [table_name],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    Ok(count > 0)
}

pub fn read_project_brain_snapshot(
    connection: &Connection,
    limit: i64,
) -> Result<ProjectBrainSnapshot, String> {
    Ok(ProjectBrainSnapshot {
        projects: read_projects(connection, limit)?,
        conversations: read_conversations(connection, limit)?,
        messages: read_messages(connection, limit)?,
        tasks: read_tasks(connection, limit)?,
        activity_events: read_activity_events(connection, limit)?,
        tool_actions: read_tool_actions(connection, limit)?,
        tool_results: read_tool_results(connection, limit)?,
        agent_loop_runs: read_agent_loop_runs(connection, limit)?,
        agent_runs: read_agent_runs(connection, limit)?,
        run_audit_events: read_run_audit_events(connection, limit)?,
        file_change_proposals: read_file_change_proposals(connection, limit)?,
        validation_results: read_validation_results(connection, limit)?,
        model_artifacts: read_model_artifacts(connection, limit)?,
    })
}

fn read_projects(connection: &Connection, limit: i64) -> Result<Vec<ProjectRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, name, description, root_path, status, archived_at, created_at, updated_at
             FROM projects
             ORDER BY updated_at DESC, created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            Ok(ProjectRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                root_path: row.get(3)?,
                status: row.get(4)?,
                archived_at: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn read_conversations(
    connection: &Connection,
    limit: i64,
) -> Result<Vec<ConversationRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, project_id, title, mode, created_at, updated_at
             FROM conversations
             ORDER BY updated_at DESC, created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            Ok(ConversationRecord {
                id: row.get(0)?,
                project_id: row.get(1)?,
                title: row.get(2)?,
                mode: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn read_messages(connection: &Connection, limit: i64) -> Result<Vec<MessageRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, conversation_id, role, content, model, created_at
             FROM messages
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            Ok(MessageRecord {
                id: row.get(0)?,
                conversation_id: row.get(1)?,
                role: row.get(2)?,
                content: row.get(3)?,
                model: row.get(4)?,
                created_at: row.get(5)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn read_tasks(connection: &Connection, limit: i64) -> Result<Vec<TaskRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, project_id, title, description, mode, status, priority, risk,
                    owner_role, validation_commands_json, result_summary, created_at, updated_at
             FROM tasks
             ORDER BY updated_at DESC, created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            let validation_commands_json: String = row.get(9)?;
            Ok(TaskRecord {
                id: row.get(0)?,
                project_id: row.get(1)?,
                title: row.get(2)?,
                description: row.get(3)?,
                mode: row.get(4)?,
                status: row.get(5)?,
                priority: row.get(6)?,
                risk: row.get(7)?,
                owner_role: row.get(8)?,
                validation_commands: parse_json_array(&validation_commands_json),
                result_summary: row.get(10)?,
                created_at: row.get(11)?,
                updated_at: row.get(12)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn read_activity_events(
    connection: &Connection,
    limit: i64,
) -> Result<Vec<ActivityEventRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, project_id, task_id, event_type, summary, payload_json, created_at
             FROM activity_events
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            let payload_json: Option<String> = row.get(5)?;
            Ok(ActivityEventRecord {
                id: row.get(0)?,
                project_id: row.get(1)?,
                task_id: row.get(2)?,
                event_type: row.get(3)?,
                summary: row.get(4)?,
                payload: parse_json_value(payload_json.as_deref()),
                created_at: row.get(6)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn read_tool_actions(connection: &Connection, limit: i64) -> Result<Vec<ToolActionRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, project_id, run_id, type, title, path, raw_path, display_path, project_root, cwd, command,
                    executable, argv_json, action_id, validation_plan_id, root_resolution_revision, index_revision,
                    environment_policy_id, timeout_ms, max_output_bytes, risk_class, risk_reasons_json, grounding_json,
                    template_id, template_version, template_variables_json, planned_files_json,
                    planned_content_hashes_json, observed_content_hashes_json, template_directories_json,
                    staging_directory, cleanup_status, batch_execution_status, publication_result,
                    validation_result_id, recovery_status,
                    execution_attempt, execution_status, last_execution_result_id, approved_at, updated_at, started_at,
                    finished_at, content_preview, reason, status, validation_message, created_at, resolved_at
             FROM tool_actions
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            Ok(ToolActionRecord {
                id: row.get(0)?,
                project_id: row.get(1)?,
                run_id: row.get(2)?,
                action_type: row.get(3)?,
                title: row.get(4)?,
                path: row.get(5)?,
                raw_path: row.get(6)?,
                display_path: row.get(7)?,
                project_root: row.get(8)?,
                cwd: row.get(9)?,
                command: row.get(10)?,
                executable: row.get(11)?,
                argv: row
                    .get::<_, Option<String>>(12)?
                    .map(|value| parse_json_array(&value))
                    .or(Some(Vec::new())),
                action_id: row.get(13)?,
                validation_plan_id: row.get(14)?,
                root_resolution_revision: row.get(15)?,
                index_revision: row.get(16)?,
                environment_policy_id: row.get(17)?,
                timeout_ms: row.get(18)?,
                max_output_bytes: row.get(19)?,
                risk_class: row.get(20)?,
                risk_reasons: row
                    .get::<_, Option<String>>(21)?
                    .map(|value| parse_json_array(&value))
                    .or(Some(Vec::new())),
                grounding: row
                    .get::<_, Option<String>>(22)?
                    .map(|value| parse_json_array(&value))
                    .or(Some(Vec::new())),
                template_id: row.get(23)?,
                template_version: row.get(24)?,
                template_variables: row
                    .get::<_, Option<String>>(25)?
                    .and_then(|value| parse_json_object(&value)),
                planned_files: row
                    .get::<_, Option<String>>(26)?
                    .map(|value| parse_json_array(&value))
                    .or(Some(Vec::new())),
                planned_content_hashes: row
                    .get::<_, Option<String>>(27)?
                    .and_then(|value| parse_json_object(&value)),
                observed_content_hashes: row
                    .get::<_, Option<String>>(28)?
                    .and_then(|value| parse_json_object(&value)),
                template_directories: row
                    .get::<_, Option<String>>(29)?
                    .map(|value| parse_json_array(&value))
                    .or(Some(Vec::new())),
                staging_directory: row.get(30)?,
                cleanup_status: row.get(31)?,
                batch_execution_status: row.get(32)?,
                publication_result: row.get(33)?,
                validation_result_id: row.get(34)?,
                recovery_status: row.get(35)?,
                execution_attempt: row.get(36)?,
                execution_status: row.get(37)?,
                last_execution_result_id: row.get(38)?,
                approved_at: row.get(39)?,
                updated_at: row.get(40)?,
                started_at: row.get(41)?,
                finished_at: row.get(42)?,
                content_preview: row.get(43)?,
                reason: row.get(44)?,
                status: row.get(45)?,
                validation_message: row.get(46)?,
                created_at: row.get(47)?,
                resolved_at: row.get(48)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

pub fn read_tool_action_by_id(
    connection: &Connection,
    action_id: &str,
) -> Result<Option<ToolActionRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, project_id, run_id, type, title, path, raw_path, display_path, project_root, cwd, command,
                    executable, argv_json, action_id, validation_plan_id, root_resolution_revision, index_revision,
                    environment_policy_id, timeout_ms, max_output_bytes, risk_class, risk_reasons_json, grounding_json,
                    template_id, template_version, template_variables_json, planned_files_json,
                    planned_content_hashes_json, observed_content_hashes_json, template_directories_json,
                    staging_directory, cleanup_status, batch_execution_status, publication_result,
                    validation_result_id, recovery_status,
                    execution_attempt, execution_status, last_execution_result_id, approved_at, updated_at, started_at,
                    finished_at, content_preview, reason, status, validation_message, created_at, resolved_at
             FROM tool_actions
             WHERE id = ?1",
        )
        .map_err(|error| error.to_string())?;
    let result = statement.query_row([action_id], |row| {
        Ok(ToolActionRecord {
            id: row.get(0)?,
            project_id: row.get(1)?,
            run_id: row.get(2)?,
            action_type: row.get(3)?,
            title: row.get(4)?,
            path: row.get(5)?,
            raw_path: row.get(6)?,
            display_path: row.get(7)?,
            project_root: row.get(8)?,
            cwd: row.get(9)?,
            command: row.get(10)?,
            executable: row.get(11)?,
            argv: row
                .get::<_, Option<String>>(12)?
                .map(|value| parse_json_array(&value))
                .or(Some(Vec::new())),
            action_id: row.get(13)?,
            validation_plan_id: row.get(14)?,
            root_resolution_revision: row.get(15)?,
            index_revision: row.get(16)?,
            environment_policy_id: row.get(17)?,
            timeout_ms: row.get(18)?,
            max_output_bytes: row.get(19)?,
            risk_class: row.get(20)?,
            risk_reasons: row
                .get::<_, Option<String>>(21)?
                .map(|value| parse_json_array(&value))
                .or(Some(Vec::new())),
            grounding: row
                .get::<_, Option<String>>(22)?
                .map(|value| parse_json_array(&value))
                .or(Some(Vec::new())),
            template_id: row.get(23)?,
            template_version: row.get(24)?,
            template_variables: row
                .get::<_, Option<String>>(25)?
                .and_then(|value| parse_json_object(&value)),
            planned_files: row
                .get::<_, Option<String>>(26)?
                .map(|value| parse_json_array(&value))
                .or(Some(Vec::new())),
            planned_content_hashes: row
                .get::<_, Option<String>>(27)?
                .and_then(|value| parse_json_object(&value)),
            observed_content_hashes: row
                .get::<_, Option<String>>(28)?
                .and_then(|value| parse_json_object(&value)),
            template_directories: row
                .get::<_, Option<String>>(29)?
                .map(|value| parse_json_array(&value))
                .or(Some(Vec::new())),
            staging_directory: row.get(30)?,
            cleanup_status: row.get(31)?,
            batch_execution_status: row.get(32)?,
            publication_result: row.get(33)?,
            validation_result_id: row.get(34)?,
            recovery_status: row.get(35)?,
            execution_attempt: row.get(36)?,
            execution_status: row.get(37)?,
            last_execution_result_id: row.get(38)?,
            approved_at: row.get(39)?,
            updated_at: row.get(40)?,
            started_at: row.get(41)?,
            finished_at: row.get(42)?,
            content_preview: row.get(43)?,
            reason: row.get(44)?,
            status: row.get(45)?,
            validation_message: row.get(46)?,
            created_at: row.get(47)?,
            resolved_at: row.get(48)?,
        })
    });
    match result {
        Ok(action) => Ok(Some(action)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

pub fn read_validation_plan_by_id(
    connection: &Connection,
    plan_id: &str,
) -> Result<Option<ValidationPlanRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, run_id, project_id, package_root, root_resolution_revision, index_revision, status,
                    maximum_commands, execution_policy, commands_considered_json, commands_selected_json,
                    commands_excluded_json, grounding_sources_json, created_at, updated_at, finished_at,
                    aggregate_status, aggregate_reason
             FROM validation_plans
             WHERE id = ?1",
        )
        .map_err(|error| error.to_string())?;
    let result = statement.query_row([plan_id], |row| {
        let commands_excluded_json: String = row.get(11)?;
        Ok(ValidationPlanRecord {
            id: row.get(0)?,
            run_id: row.get(1)?,
            project_id: row.get(2)?,
            package_root: row.get(3)?,
            root_resolution_revision: row.get(4)?,
            index_revision: row.get(5)?,
            status: row.get(6)?,
            maximum_commands: row.get(7)?,
            execution_policy: row.get(8)?,
            commands_considered: parse_json_array(&row.get::<_, String>(9)?),
            commands_selected: parse_json_array(&row.get::<_, String>(10)?),
            commands_excluded: parse_json_value(Some(&commands_excluded_json))
                .unwrap_or(serde_json::Value::Array(vec![])),
            grounding_sources: parse_json_array(&row.get::<_, String>(12)?),
            created_at: row.get(13)?,
            updated_at: row.get(14)?,
            finished_at: row.get(15)?,
            aggregate_status: row.get(16)?,
            aggregate_reason: row.get(17)?,
        })
    });
    match result {
        Ok(plan) => Ok(Some(plan)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

pub fn read_active_validation_plan_by_run(
    connection: &Connection,
    run_id: &str,
) -> Result<Option<ValidationPlanRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, run_id, project_id, package_root, root_resolution_revision, index_revision, status,
                    maximum_commands, execution_policy, commands_considered_json, commands_selected_json,
                    commands_excluded_json, grounding_sources_json, created_at, updated_at, finished_at,
                    aggregate_status, aggregate_reason
             FROM validation_plans
             WHERE run_id = ?1 AND status NOT IN ('completed', 'failed')
             ORDER BY created_at DESC
             LIMIT 1",
        )
        .map_err(|error| error.to_string())?;
    let result = statement.query_row([run_id], |row| {
        let commands_excluded_json: String = row.get(11)?;
        Ok(ValidationPlanRecord {
            id: row.get(0)?,
            run_id: row.get(1)?,
            project_id: row.get(2)?,
            package_root: row.get(3)?,
            root_resolution_revision: row.get(4)?,
            index_revision: row.get(5)?,
            status: row.get(6)?,
            maximum_commands: row.get(7)?,
            execution_policy: row.get(8)?,
            commands_considered: parse_json_array(&row.get::<_, String>(9)?),
            commands_selected: parse_json_array(&row.get::<_, String>(10)?),
            commands_excluded: parse_json_value(Some(&commands_excluded_json))
                .unwrap_or(serde_json::Value::Array(vec![])),
            grounding_sources: parse_json_array(&row.get::<_, String>(12)?),
            created_at: row.get(13)?,
            updated_at: row.get(14)?,
            finished_at: row.get(15)?,
            aggregate_status: row.get(16)?,
            aggregate_reason: row.get(17)?,
        })
    });
    match result {
        Ok(plan) => Ok(Some(plan)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

pub fn read_validation_plan_commands(
    connection: &Connection,
    plan_id: &str,
) -> Result<Vec<ValidationPlanCommandRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, validation_plan_id, command, executable, argv_json, cwd, grounding_json,
                    selection_reason, exclusion_reason, risk_class, proposal_id, result_id, status,
                    kind, selected, ordinal, COALESCE(NULLIF(created_at, ''), 'legacy'),
                    COALESCE(NULLIF(updated_at, ''), COALESCE(NULLIF(created_at, ''), 'legacy'))
             FROM validation_plan_commands
             WHERE validation_plan_id = ?1
             ORDER BY ordinal ASC",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([plan_id], |row| {
            Ok(ValidationPlanCommandRecord {
                id: row.get(0)?,
                validation_plan_id: row.get(1)?,
                command: row.get(2)?,
                executable: row.get(3)?,
                argv: parse_json_array(&row.get::<_, String>(4)?),
                cwd: row.get(5)?,
                grounding: parse_json_array(&row.get::<_, String>(6)?),
                selection_reason: row.get(7)?,
                exclusion_reason: row.get(8)?,
                risk_class: row.get(9)?,
                proposal_id: row.get(10)?,
                result_id: row.get(11)?,
                status: row.get(12)?,
                kind: row.get(13)?,
                selected: row.get::<_, i64>(14)? != 0,
                ordinal: row.get(15)?,
                created_at: row.get(16)?,
                updated_at: row.get(17)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

pub fn recover_validation_plans(
    connection: &Connection,
    timestamp: &str,
) -> Result<ValidationPlanRecoverySummary, String> {
    let mut summary = ValidationPlanRecoverySummary {
        plans_examined: 0,
        commands_reconciled: 0,
        plans_finished: 0,
        validation_results_created: 0,
        inconsistencies: 0,
    };
    let plan_ids = read_recoverable_validation_plan_ids(connection)?;

    for plan_id in plan_ids {
        let Some(plan) = read_validation_plan_by_id(connection, &plan_id)? else {
            continue;
        };
        summary.plans_examined += 1;
        if validation_plan_is_terminal(&plan.status) {
            continue;
        }

        let commands = read_validation_plan_commands(connection, &plan.id)?;
        let mut reconciled_commands = Vec::new();
        for mut command in commands {
            if !command.selected {
                reconciled_commands.push(command);
                continue;
            }
            let previous_status = command.status.clone();
            let next_status = reconcile_validation_plan_command(
                connection,
                &plan,
                &command,
                timestamp,
                &mut summary,
            )?;
            if next_status != previous_status {
                command.status = next_status;
                command.updated_at = timestamp.to_string();
                update_validation_plan_command_recovery(connection, &command)?;
                summary.commands_reconciled += 1;
            }
            reconciled_commands.push(command);
        }

        let aggregate = aggregate_validation_plan_commands(&reconciled_commands);
        if validation_aggregate_is_terminal(&aggregate) {
            let status = if aggregate == "passed" || aggregate == "skipped" {
                "completed"
            } else {
                "failed"
            };
            let finished_at = plan
                .finished_at
                .clone()
                .unwrap_or_else(|| timestamp.to_string());
            connection
                .execute(
                    "UPDATE validation_plans
                     SET status = ?2,
                         aggregate_status = ?3,
                         aggregate_reason = ?4,
                         finished_at = COALESCE(finished_at, ?5),
                         updated_at = ?5
                     WHERE id = ?1 AND status NOT IN ('completed', 'failed')",
                    params![
                        plan.id,
                        status,
                        aggregate,
                        format!("Recovered ValidationPlan as {aggregate}."),
                        finished_at
                    ],
                )
                .map_err(|error| error.to_string())?;
            summary.plans_finished += 1;
            if create_recovered_validation_result(connection, &plan, &aggregate, timestamp)? {
                summary.validation_results_created += 1;
            }
        }
    }

    Ok(summary)
}

fn read_recoverable_validation_plan_ids(connection: &Connection) -> Result<Vec<String>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id FROM validation_plans
             WHERE status NOT IN ('completed', 'failed')
             ORDER BY created_at ASC",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn reconcile_validation_plan_command(
    connection: &Connection,
    plan: &ValidationPlanRecord,
    command: &ValidationPlanCommandRecord,
    timestamp: &str,
    summary: &mut ValidationPlanRecoverySummary,
) -> Result<String, String> {
    let Some(proposal_id) = command.proposal_id.as_deref() else {
        audit_validation_plan_consistency(
            connection,
            plan,
            command,
            "selected_validation_command_missing_proposal",
            timestamp,
        )?;
        summary.inconsistencies += 1;
        return Ok("skipped_after_error".to_string());
    };
    let Some(action) = read_tool_action_by_id(connection, proposal_id)? else {
        audit_validation_plan_consistency(
            connection,
            plan,
            command,
            "linked_command_proposal_not_found",
            timestamp,
        )?;
        summary.inconsistencies += 1;
        return Ok("skipped_after_error".to_string());
    };
    if action.validation_plan_id.as_deref() != Some(plan.id.as_str()) {
        audit_validation_plan_consistency(
            connection,
            plan,
            command,
            "proposal_belongs_to_different_validation_plan",
            timestamp,
        )?;
        summary.inconsistencies += 1;
        return Ok("skipped_after_error".to_string());
    }

    let result = match command.result_id.as_deref() {
        Some(result_id) => read_tool_result_by_id(connection, result_id)?,
        None => match action.last_execution_result_id.as_deref() {
            Some(result_id) => read_tool_result_by_id(connection, result_id)?,
            None => read_tool_result_by_action_id(connection, proposal_id)?,
        },
    };

    if let Some(result) = result {
        if result.proposal_id.as_deref() != Some(proposal_id) || result.action_id != proposal_id {
            audit_validation_plan_consistency(
                connection,
                plan,
                command,
                "linked_result_belongs_to_different_proposal",
                timestamp,
            )?;
            summary.inconsistencies += 1;
            return Ok("skipped_after_error".to_string());
        }
        if command.result_id.as_deref() != Some(result.id.as_str()) {
            connection
                .execute(
                    "UPDATE validation_plan_commands SET result_id = ?2, updated_at = ?3 WHERE id = ?1",
                    params![command.id, result.id, timestamp],
                )
                .map_err(|error| error.to_string())?;
        }
        return Ok(map_tool_result_to_validation_command_status(&result));
    }

    match action.execution_status.as_deref() {
        Some("succeeded") => Ok("passed".to_string()),
        Some("failed") => Ok("failed".to_string()),
        Some("timed_out") => Ok("timed_out".to_string()),
        Some("unavailable") => Ok("unavailable".to_string()),
        Some("cancelled") => Ok("cancelled".to_string()),
        Some("interrupted") => Ok("interrupted".to_string()),
        Some("approved" | "pending_approval") => Ok("not_started".to_string()),
        Some("executing") => Ok("interrupted".to_string()),
        Some("rejected") => Ok("skipped_after_error".to_string()),
        _ => Ok(command.status.clone()),
    }
}

fn update_validation_plan_command_recovery(
    connection: &Connection,
    command: &ValidationPlanCommandRecord,
) -> Result<(), String> {
    connection
        .execute(
            "UPDATE validation_plan_commands SET status = ?2, updated_at = ?3 WHERE id = ?1",
            params![command.id, command.status, command.updated_at],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn map_tool_result_to_validation_command_status(result: &ToolResultRecord) -> String {
    if result.status == "success" {
        return "passed".to_string();
    }
    match result.termination_reason.as_deref() {
        Some("timeout") => "timed_out".to_string(),
        Some("spawn_error") => "unavailable".to_string(),
        Some("cancelled") => "cancelled".to_string(),
        Some("interrupted") => "interrupted".to_string(),
        _ => {
            if result.summary.to_lowercase().contains("unavailable") {
                "unavailable".to_string()
            } else {
                "failed".to_string()
            }
        }
    }
}

fn aggregate_validation_plan_commands(commands: &[ValidationPlanCommandRecord]) -> String {
    let selected: Vec<&ValidationPlanCommandRecord> =
        commands.iter().filter(|command| command.selected).collect();
    if selected.is_empty() {
        return "skipped".to_string();
    }
    if selected
        .iter()
        .any(|command| command.status == "skipped_after_error")
    {
        return "error".to_string();
    }
    if selected.iter().any(|command| command.status == "timed_out") {
        return "timed_out".to_string();
    }
    if selected.iter().any(|command| command.status == "cancelled") {
        return "cancelled".to_string();
    }
    if selected
        .iter()
        .any(|command| command.status == "interrupted")
    {
        return "interrupted".to_string();
    }
    if selected.iter().any(|command| {
        matches!(
            command.status.as_str(),
            "failed"
                | "skipped_after_failure"
                | "skipped_after_timeout"
                | "skipped_after_cancellation"
        )
    }) {
        return "failed".to_string();
    }
    if selected
        .iter()
        .all(|command| matches!(command.status.as_str(), "unavailable" | "excluded"))
    {
        return "unavailable".to_string();
    }
    if selected.iter().all(|command| command.status == "passed") {
        return "passed".to_string();
    }
    if selected.iter().any(|command| {
        matches!(
            command.status.as_str(),
            "not_started" | "pending" | "executing" | "selected"
        )
    }) {
        return "running".to_string();
    }
    "error".to_string()
}

fn validation_aggregate_is_terminal(aggregate: &str) -> bool {
    !matches!(aggregate, "running" | "incomplete" | "pending")
}

fn validation_plan_is_terminal(status: &str) -> bool {
    matches!(status, "completed" | "failed")
}

fn create_recovered_validation_result(
    connection: &Connection,
    plan: &ValidationPlanRecord,
    aggregate: &str,
    timestamp: &str,
) -> Result<bool, String> {
    let id = format!("validation_result_{}_startup_recovery", plan.id);
    let exists: Option<String> = connection
        .query_row(
            "SELECT id FROM validation_results WHERE id = ?1",
            [&id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    if exists.is_some() {
        return Ok(false);
    }
    let status = match aggregate {
        "passed" => "passed",
        "skipped" => "skipped",
        _ => "failed",
    };
    connection
        .execute(
            "INSERT INTO validation_results (
                id, project_id, run_id, command, status, exit_code, summary,
                important_lines_json, output_preview, created_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6, '[]', NULL, ?7)",
            params![
                id,
                plan.project_id,
                plan.run_id,
                "ValidationPlan startup recovery",
                status,
                format!("ValidationPlan recovered with aggregate status {aggregate}."),
                timestamp
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(true)
}

fn audit_validation_plan_consistency(
    connection: &Connection,
    plan: &ValidationPlanRecord,
    command: &ValidationPlanCommandRecord,
    reason: &str,
    timestamp: &str,
) -> Result<(), String> {
    let id = format!("audit_{}_{}_{}", plan.id, command.id, reason);
    let metadata = serde_json::json!({
        "reason": reason,
        "validationPlanId": plan.id,
        "validationPlanCommandId": command.id,
        "proposalId": command.proposal_id,
        "resultId": command.result_id
    });
    connection
        .execute(
            "INSERT OR IGNORE INTO run_audit_events (
                id, project_id, run_id, type, message, created_at, metadata_json
             )
             VALUES (?1, ?2, ?3, 'validation_failed', ?4, ?5, ?6)",
            params![
                id,
                plan.project_id,
                plan.run_id,
                format!("ValidationPlan recovery consistency condition: {reason}."),
                timestamp,
                json_string(&Some(metadata))?
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn read_tool_results(connection: &Connection, limit: i64) -> Result<Vec<ToolResultRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, project_id, run_id, proposal_id, action_id, action_type, status, summary,
                    output, stdout, stderr, stdout_truncated, stderr_truncated, exit_code,
                    path, size_bytes, duration_ms, termination_reason, started_at, finished_at, error, created_at
             FROM tool_results
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            Ok(ToolResultRecord {
                id: row.get(0)?,
                project_id: row.get(1)?,
                run_id: row.get(2)?,
                proposal_id: row.get(3)?,
                action_id: row.get(4)?,
                action_type: row.get(5)?,
                status: row.get(6)?,
                summary: row.get(7)?,
                output: row.get(8)?,
                stdout: row.get(9)?,
                stderr: row.get(10)?,
                stdout_truncated: row.get::<_, Option<i64>>(11)?.map(|value| value != 0),
                stderr_truncated: row.get::<_, Option<i64>>(12)?.map(|value| value != 0),
                exit_code: row.get(13)?,
                path: row.get(14)?,
                size_bytes: row.get(15)?,
                duration_ms: row.get(16)?,
                termination_reason: row.get(17)?,
                started_at: row.get(18)?,
                finished_at: row.get(19)?,
                error: row.get(20)?,
                created_at: row.get(21)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

pub fn read_tool_result_by_id(
    connection: &Connection,
    result_id: &str,
) -> Result<Option<ToolResultRecord>, String> {
    let result = connection
        .query_row(
            "SELECT id, project_id, run_id, proposal_id, action_id, action_type, status, summary,
                    output, stdout, stderr, stdout_truncated, stderr_truncated, exit_code,
                    path, size_bytes, duration_ms, termination_reason, started_at, finished_at, error, created_at
             FROM tool_results
             WHERE id = ?1",
            [result_id],
            |row| {
                Ok(ToolResultRecord {
                    id: row.get(0)?,
                    project_id: row.get(1)?,
                    run_id: row.get(2)?,
                    proposal_id: row.get(3)?,
                    action_id: row.get(4)?,
                    action_type: row.get(5)?,
                    status: row.get(6)?,
                    summary: row.get(7)?,
                    output: row.get(8)?,
                    stdout: row.get(9)?,
                    stderr: row.get(10)?,
                    stdout_truncated: row.get::<_, Option<i64>>(11)?.map(|value| value != 0),
                    stderr_truncated: row.get::<_, Option<i64>>(12)?.map(|value| value != 0),
                    exit_code: row.get(13)?,
                    path: row.get(14)?,
                    size_bytes: row.get(15)?,
                    duration_ms: row.get(16)?,
                    termination_reason: row.get(17)?,
                    started_at: row.get(18)?,
                    finished_at: row.get(19)?,
                    error: row.get(20)?,
                    created_at: row.get(21)?,
                })
            },
        )
        .optional()
        .map_err(|error| error.to_string())?;
    Ok(result)
}

pub fn read_tool_result_by_action_id(
    connection: &Connection,
    action_id: &str,
) -> Result<Option<ToolResultRecord>, String> {
    let result_id: Option<String> = connection
        .query_row(
            "SELECT id FROM tool_results WHERE action_id = ?1 ORDER BY created_at DESC LIMIT 1",
            [action_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    match result_id {
        Some(id) => read_tool_result_by_id(connection, &id),
        None => Ok(None),
    }
}

fn read_agent_loop_runs(
    connection: &Connection,
    limit: i64,
) -> Result<Vec<AgentLoopRunRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, project_id, goal, prompt, response, valid_action_count,
                    invalid_action_count, invalid_reasons_json, proposal_ids_json, created_at
             FROM agent_loop_runs
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            let invalid_reasons_json: String = row.get(7)?;
            let proposal_ids_json: String = row.get(8)?;
            Ok(AgentLoopRunRecord {
                id: row.get(0)?,
                project_id: row.get(1)?,
                goal: row.get(2)?,
                prompt: row.get(3)?,
                response: row.get(4)?,
                valid_action_count: row.get(5)?,
                invalid_action_count: row.get(6)?,
                invalid_reasons: parse_json_array(&invalid_reasons_json),
                proposal_ids: parse_json_array(&proposal_ids_json),
                created_at: row.get(9)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn read_agent_runs(connection: &Connection, limit: i64) -> Result<Vec<AgentRunRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, project_id, instruction, intent, mode, status, summary,
                    access_profile_id, pipeline_mode, pipeline_summary, created_at, updated_at, completed_at,
                    payload_json
             FROM agent_runs
             ORDER BY updated_at DESC, created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            let payload_json: Option<String> = row.get(13)?;
            Ok(AgentRunRecord {
                id: row.get(0)?,
                project_id: row.get(1)?,
                instruction: row.get(2)?,
                intent: row.get(3)?,
                mode: row.get(4)?,
                status: row.get(5)?,
                summary: row.get(6)?,
                access_profile_id: row.get(7)?,
                pipeline_mode: row.get(8)?,
                pipeline_summary: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
                completed_at: row.get(12)?,
                payload: parse_json_value(payload_json.as_deref()),
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

pub fn read_agent_run_by_id(
    connection: &Connection,
    run_id: &str,
) -> Result<Option<AgentRunRecord>, String> {
    let result = connection.query_row(
        "SELECT id, project_id, instruction, intent, mode, status, summary,
                access_profile_id, pipeline_mode, pipeline_summary, created_at, updated_at, completed_at,
                payload_json
         FROM agent_runs
         WHERE id = ?1",
        [run_id],
        |row| {
            let payload_json: Option<String> = row.get(13)?;
            Ok(AgentRunRecord {
                id: row.get(0)?,
                project_id: row.get(1)?,
                instruction: row.get(2)?,
                intent: row.get(3)?,
                mode: row.get(4)?,
                status: row.get(5)?,
                summary: row.get(6)?,
                access_profile_id: row.get(7)?,
                pipeline_mode: row.get(8)?,
                pipeline_summary: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
                completed_at: row.get(12)?,
                payload: parse_json_value(payload_json.as_deref()),
            })
        },
    );
    match result {
        Ok(run) => Ok(Some(run)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

fn read_run_audit_events(
    connection: &Connection,
    limit: i64,
) -> Result<Vec<RunAuditEventRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, run_id, project_id, type, message, created_at, metadata_json
             FROM run_audit_events
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            let metadata_json: Option<String> = row.get(6)?;
            Ok(RunAuditEventRecord {
                id: row.get(0)?,
                run_id: row.get(1)?,
                project_id: row.get(2)?,
                event_type: row.get(3)?,
                message: row.get(4)?,
                created_at: row.get(5)?,
                metadata: parse_json_value(metadata_json.as_deref()),
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn read_file_change_proposals(
    connection: &Connection,
    limit: i64,
) -> Result<Vec<FileChangeProposalRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, run_id, project_id, action_id, kind, relative_path, absolute_path,
                    reason, risk, status, created_at, applied_at, error, payload_json
             FROM file_change_proposals
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            let payload_json: Option<String> = row.get(13)?;
            let payload = parse_json_value(payload_json.as_deref()).unwrap_or_default();
            Ok(FileChangeProposalRecord {
                id: row.get(0)?,
                run_id: row.get(1)?,
                project_id: row.get(2)?,
                action_id: row.get(3)?,
                kind: row.get(4)?,
                relative_path: row.get(5)?,
                absolute_path: row.get(6)?,
                before_content: payload
                    .get("beforeContent")
                    .and_then(|value| value.as_str())
                    .map(ToString::to_string),
                baseline_status: payload
                    .get("baselineStatus")
                    .and_then(|value| value.as_str())
                    .map(ToString::to_string),
                baseline_observed_at: payload
                    .get("baselineObservedAt")
                    .and_then(|value| value.as_str())
                    .map(ToString::to_string),
                after_content: payload
                    .get("afterContent")
                    .and_then(|value| value.as_str())
                    .map(ToString::to_string),
                reason: row.get(7)?,
                risk: row.get(8)?,
                status: row.get(9)?,
                created_at: row.get(10)?,
                applied_at: row.get(11)?,
                error: row.get(12)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn read_validation_results(
    connection: &Connection,
    limit: i64,
) -> Result<Vec<ValidationResultRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, project_id, run_id, command, status, exit_code, summary,
                    important_lines_json, output_preview, created_at
             FROM validation_results
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            let important_lines_json: String = row.get(7)?;
            Ok(ValidationResultRecord {
                id: row.get(0)?,
                project_id: row.get(1)?,
                run_id: row.get(2)?,
                command: row.get(3)?,
                status: row.get(4)?,
                exit_code: row.get(5)?,
                summary: row.get(6)?,
                important_lines: parse_json_array(&important_lines_json),
                output_preview: row.get(8)?,
                created_at: row.get(9)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn read_model_artifacts(
    connection: &Connection,
    limit: i64,
) -> Result<Vec<ModelArtifactRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, project_id, run_id, role, artifact_type, summary, payload_preview, created_at
             FROM model_artifacts
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([limit], |row| {
            Ok(ModelArtifactRecord {
                id: row.get(0)?,
                project_id: row.get(1)?,
                run_id: row.get(2)?,
                role: row.get(3)?,
                artifact_type: row.get(4)?,
                summary: row.get(5)?,
                payload_preview: row.get(6)?,
                created_at: row.get(7)?,
            })
        })
        .map_err(|error| error.to_string())?;
    collect_rows(rows)
}

fn collect_rows<T>(
    rows: rusqlite::MappedRows<'_, impl FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<T>>,
) -> Result<Vec<T>, String> {
    let mut collected = Vec::new();
    for row in rows {
        collected.push(row.map_err(|error| error.to_string())?);
    }
    Ok(collected)
}

fn parse_json_array(value: &str) -> Vec<String> {
    serde_json::from_str(value).unwrap_or_default()
}

fn parse_json_object(value: &str) -> Option<serde_json::Value> {
    serde_json::from_str(value).ok()
}

fn parse_json_value(value: Option<&str>) -> Option<serde_json::Value> {
    value.and_then(|item| serde_json::from_str(item).ok())
}

pub fn count_truncated_tables(
    counts: &ProjectBrainTableCounts,
    snapshot_counts: &ProjectBrainTableCounts,
) -> Vec<String> {
    let mut truncated = Vec::new();
    push_truncated(
        &mut truncated,
        "projects",
        counts.projects,
        snapshot_counts.projects,
    );
    push_truncated(
        &mut truncated,
        "conversations",
        counts.conversations,
        snapshot_counts.conversations,
    );
    push_truncated(
        &mut truncated,
        "messages",
        counts.messages,
        snapshot_counts.messages,
    );
    push_truncated(&mut truncated, "tasks", counts.tasks, snapshot_counts.tasks);
    push_truncated(
        &mut truncated,
        "activityEvents",
        counts.activity_events,
        snapshot_counts.activity_events,
    );
    push_truncated(
        &mut truncated,
        "toolActions",
        counts.tool_actions,
        snapshot_counts.tool_actions,
    );
    push_truncated(
        &mut truncated,
        "toolResults",
        counts.tool_results,
        snapshot_counts.tool_results,
    );
    push_truncated(
        &mut truncated,
        "agentLoopRuns",
        counts.agent_loop_runs,
        snapshot_counts.agent_loop_runs,
    );
    push_truncated(
        &mut truncated,
        "agentRuns",
        counts.agent_runs,
        snapshot_counts.agent_runs,
    );
    push_truncated(
        &mut truncated,
        "runAuditEvents",
        counts.run_audit_events,
        snapshot_counts.run_audit_events,
    );
    push_truncated(
        &mut truncated,
        "fileChangeProposals",
        counts.file_change_proposals,
        snapshot_counts.file_change_proposals,
    );
    push_truncated(
        &mut truncated,
        "validationResults",
        counts.validation_results,
        snapshot_counts.validation_results,
    );
    push_truncated(
        &mut truncated,
        "modelArtifacts",
        counts.model_artifacts,
        snapshot_counts.model_artifacts,
    );
    truncated
}

fn push_truncated(target: &mut Vec<String>, table_name: &str, total: i64, loaded: i64) {
    if total > loaded {
        target.push(table_name.to_string());
    }
}

pub fn validate_project_brain_snapshot(snapshot: &ProjectBrainSnapshot) -> Result<(), String> {
    for project in &snapshot.projects {
        validate_record_id("project", &project.id)?;
    }
    for conversation in &snapshot.conversations {
        validate_record_id("conversation", &conversation.id)?;
    }
    for message in &snapshot.messages {
        validate_record_id("message", &message.id)?;
    }
    for task in &snapshot.tasks {
        validate_record_id("task", &task.id)?;
    }
    for event in &snapshot.activity_events {
        validate_record_id("activity event", &event.id)?;
    }
    for action in &snapshot.tool_actions {
        validate_record_id("tool action", &action.id)?;
    }
    for result in &snapshot.tool_results {
        validate_record_id("tool result", &result.id)?;
    }
    for run in &snapshot.agent_loop_runs {
        validate_record_id("agent loop run", &run.id)?;
    }
    for run in &snapshot.agent_runs {
        validate_record_id("agent run", &run.id)?;
    }
    for event in &snapshot.run_audit_events {
        validate_record_id("run audit event", &event.id)?;
    }
    for change in &snapshot.file_change_proposals {
        validate_record_id("file change proposal", &change.id)?;
    }
    for result in &snapshot.validation_results {
        validate_record_id("validation result", &result.id)?;
    }
    for artifact in &snapshot.model_artifacts {
        validate_record_id("model artifact", &artifact.id)?;
    }
    Ok(())
}

fn validate_record_id(label: &str, id: &str) -> Result<(), String> {
    if id.trim().is_empty() {
        Err(format!("Cannot export {label}: id is empty."))
    } else {
        Ok(())
    }
}

pub fn upsert_project_brain_snapshot(
    connection: &rusqlite::Transaction<'_>,
    snapshot: &ProjectBrainSnapshot,
) -> Result<(), String> {
    for project in &snapshot.projects {
        connection
            .execute(
                "INSERT INTO projects (
                    id, name, description, root_path, status, archived_at, created_at, updated_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    description = excluded.description,
                    root_path = excluded.root_path,
                    status = excluded.status,
                    archived_at = excluded.archived_at,
                    created_at = excluded.created_at,
                    updated_at = excluded.updated_at",
                params![
                    project.id,
                    project.name,
                    project.description,
                    project.root_path,
                    project.status,
                    project.archived_at,
                    project.created_at,
                    project.updated_at
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    for conversation in &snapshot.conversations {
        connection
            .execute(
                "INSERT INTO conversations (
                    id, project_id, title, mode, created_at, updated_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(id) DO UPDATE SET
                    project_id = excluded.project_id,
                    title = excluded.title,
                    mode = excluded.mode,
                    created_at = excluded.created_at,
                    updated_at = excluded.updated_at",
                params![
                    conversation.id,
                    conversation.project_id,
                    conversation.title,
                    conversation.mode,
                    conversation.created_at,
                    conversation.updated_at
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    for message in &snapshot.messages {
        connection
            .execute(
                "INSERT INTO messages (
                    id, conversation_id, role, content, model, created_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(id) DO UPDATE SET
                    conversation_id = excluded.conversation_id,
                    role = excluded.role,
                    content = excluded.content,
                    model = excluded.model,
                    created_at = excluded.created_at",
                params![
                    message.id,
                    message.conversation_id,
                    message.role,
                    message.content,
                    message.model,
                    message.created_at
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    for task in &snapshot.tasks {
        let validation_commands_json = json_string(&task.validation_commands)?;
        connection
            .execute(
                "INSERT INTO tasks (
                    id, project_id, title, description, mode, status, priority, risk,
                    owner_role, validation_commands_json, result_summary, created_at, updated_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
                 ON CONFLICT(id) DO UPDATE SET
                    project_id = excluded.project_id,
                    title = excluded.title,
                    description = excluded.description,
                    mode = excluded.mode,
                    status = excluded.status,
                    priority = excluded.priority,
                    risk = excluded.risk,
                    owner_role = excluded.owner_role,
                    validation_commands_json = excluded.validation_commands_json,
                    result_summary = excluded.result_summary,
                    created_at = excluded.created_at,
                    updated_at = excluded.updated_at",
                params![
                    task.id,
                    task.project_id,
                    task.title,
                    task.description,
                    task.mode,
                    task.status,
                    task.priority,
                    task.risk,
                    task.owner_role,
                    validation_commands_json,
                    task.result_summary,
                    task.created_at,
                    task.updated_at
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    for event in &snapshot.activity_events {
        let payload_json = json_string(&event.payload)?;
        connection
            .execute(
                "INSERT INTO activity_events (
                    id, project_id, task_id, event_type, summary, payload_json, created_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(id) DO UPDATE SET
                    project_id = excluded.project_id,
                    task_id = excluded.task_id,
                    event_type = excluded.event_type,
                    summary = excluded.summary,
                    payload_json = excluded.payload_json,
                    created_at = excluded.created_at",
                params![
                    event.id,
                    event.project_id,
                    event.task_id,
                    event.event_type,
                    event.summary,
                    payload_json,
                    event.created_at
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    for action in &snapshot.tool_actions {
        let argv_json = json_string(&action.argv.clone().unwrap_or_default())?;
        let risk_reasons_json = json_string(&action.risk_reasons.clone().unwrap_or_default())?;
        let grounding_json = json_string(&action.grounding.clone().unwrap_or_default())?;
        let template_variables_json = json_string(&action.template_variables)?;
        let planned_files_json = json_string(&action.planned_files.clone().unwrap_or_default())?;
        let planned_content_hashes_json = json_string(&action.planned_content_hashes)?;
        let observed_content_hashes_json = json_string(&action.observed_content_hashes)?;
        let template_directories_json =
            json_string(&action.template_directories.clone().unwrap_or_default())?;
        connection
            .execute(
                "INSERT INTO tool_actions (
                    id, project_id, run_id, type, title, path, raw_path, display_path, project_root, cwd, command,
                    executable, argv_json, action_id, validation_plan_id, root_resolution_revision, index_revision,
                    environment_policy_id, timeout_ms, max_output_bytes, risk_class, risk_reasons_json, grounding_json,
                    template_id, template_version, template_variables_json, planned_files_json,
                    planned_content_hashes_json, observed_content_hashes_json, template_directories_json,
                    staging_directory, cleanup_status, batch_execution_status, publication_result,
                    validation_result_id, recovery_status,
                    execution_attempt, execution_status, last_execution_result_id, approved_at, updated_at, started_at,
                    finished_at, content_preview, reason, status, validation_message, created_at, resolved_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33, ?34, ?35, ?36, ?37, ?38, ?39, ?40, ?41, ?42, ?43, ?44, ?45, ?46, ?47, ?48, ?49)
                 ON CONFLICT(id) DO UPDATE SET
                    project_id = excluded.project_id,
                    run_id = excluded.run_id,
                    type = excluded.type,
                    title = excluded.title,
                    path = excluded.path,
                    raw_path = excluded.raw_path,
                    display_path = excluded.display_path,
                    project_root = excluded.project_root,
                    cwd = excluded.cwd,
                    command = excluded.command,
                    executable = excluded.executable,
                    argv_json = excluded.argv_json,
                    action_id = excluded.action_id,
                    validation_plan_id = excluded.validation_plan_id,
                    root_resolution_revision = excluded.root_resolution_revision,
                    index_revision = excluded.index_revision,
                    environment_policy_id = excluded.environment_policy_id,
                    timeout_ms = excluded.timeout_ms,
                    max_output_bytes = excluded.max_output_bytes,
                    risk_class = excluded.risk_class,
                    risk_reasons_json = excluded.risk_reasons_json,
                    grounding_json = excluded.grounding_json,
                    template_id = excluded.template_id,
                    template_version = excluded.template_version,
                    template_variables_json = excluded.template_variables_json,
                    planned_files_json = excluded.planned_files_json,
                    planned_content_hashes_json = excluded.planned_content_hashes_json,
                    observed_content_hashes_json = excluded.observed_content_hashes_json,
                    template_directories_json = excluded.template_directories_json,
                    staging_directory = excluded.staging_directory,
                    cleanup_status = excluded.cleanup_status,
                    batch_execution_status = excluded.batch_execution_status,
                    publication_result = excluded.publication_result,
                    validation_result_id = excluded.validation_result_id,
                    recovery_status = excluded.recovery_status,
                    execution_attempt = excluded.execution_attempt,
                    execution_status = excluded.execution_status,
                    last_execution_result_id = excluded.last_execution_result_id,
                    approved_at = excluded.approved_at,
                    updated_at = excluded.updated_at,
                    started_at = excluded.started_at,
                    finished_at = excluded.finished_at,
                    content_preview = excluded.content_preview,
                    reason = excluded.reason,
                    status = excluded.status,
                    validation_message = excluded.validation_message,
                    created_at = excluded.created_at,
                    resolved_at = excluded.resolved_at",
                params![
                    action.id,
                    action.project_id,
                    action.run_id,
                    action.action_type,
                    action.title,
                    action.path,
                    action.raw_path,
                    action.display_path,
                    action.project_root,
                    action.cwd,
                    action.command,
                    action.executable,
                    argv_json,
                    action.action_id,
                    action.validation_plan_id,
                    action.root_resolution_revision,
                    action.index_revision,
                    action.environment_policy_id,
                    action.timeout_ms,
                    action.max_output_bytes,
                    action.risk_class,
                    risk_reasons_json,
                    grounding_json,
                    action.template_id,
                    action.template_version,
                    template_variables_json,
                    planned_files_json,
                    planned_content_hashes_json,
                    observed_content_hashes_json,
                    template_directories_json,
                    action.staging_directory,
                    action.cleanup_status,
                    action.batch_execution_status,
                    action.publication_result,
                    action.validation_result_id,
                    action.recovery_status,
                    action.execution_attempt,
                    action.execution_status,
                    action.last_execution_result_id,
                    action.approved_at,
                    action.updated_at,
                    action.started_at,
                    action.finished_at,
                    action.content_preview,
                    action.reason,
                    action.status,
                    action.validation_message,
                    action.created_at,
                    action.resolved_at
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    for result in &snapshot.tool_results {
        connection
            .execute(
                "INSERT INTO tool_results (
                    id, project_id, run_id, proposal_id, action_id, action_type, status, summary,
                    output, stdout, stderr, stdout_truncated, stderr_truncated, exit_code,
                    path, size_bytes, duration_ms, termination_reason, started_at, finished_at, error, created_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22)
                 ON CONFLICT(id) DO UPDATE SET
                    project_id = excluded.project_id,
                    run_id = excluded.run_id,
                    proposal_id = excluded.proposal_id,
                    action_id = excluded.action_id,
                    action_type = excluded.action_type,
                    status = excluded.status,
                    summary = excluded.summary,
                    output = excluded.output,
                    stdout = excluded.stdout,
                    stderr = excluded.stderr,
                    stdout_truncated = excluded.stdout_truncated,
                    stderr_truncated = excluded.stderr_truncated,
                    exit_code = excluded.exit_code,
                    path = excluded.path,
                    size_bytes = excluded.size_bytes,
                    duration_ms = excluded.duration_ms,
                    termination_reason = excluded.termination_reason,
                    started_at = excluded.started_at,
                    finished_at = excluded.finished_at,
                    error = excluded.error,
                    created_at = excluded.created_at",
                params![
                    result.id,
                    result.project_id,
                    result.run_id,
                    result.proposal_id,
                    result.action_id,
                    result.action_type,
                    result.status,
                    result.summary,
                    result.output,
                    result.stdout,
                    result.stderr,
                    result.stdout_truncated.map(|value| if value { 1 } else { 0 }),
                    result.stderr_truncated.map(|value| if value { 1 } else { 0 }),
                    result.exit_code,
                    result.path,
                    result.size_bytes,
                    result.duration_ms,
                    result.termination_reason,
                    result.started_at,
                    result.finished_at,
                    result.error,
                    result.created_at
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    for run in &snapshot.agent_loop_runs {
        let invalid_reasons_json = json_string(&run.invalid_reasons)?;
        let proposal_ids_json = json_string(&run.proposal_ids)?;
        connection
            .execute(
                "INSERT INTO agent_loop_runs (
                    id, project_id, goal, prompt, response, valid_action_count,
                    invalid_action_count, invalid_reasons_json, proposal_ids_json, created_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT(id) DO UPDATE SET
                    project_id = excluded.project_id,
                    goal = excluded.goal,
                    prompt = excluded.prompt,
                    response = excluded.response,
                    valid_action_count = excluded.valid_action_count,
                    invalid_action_count = excluded.invalid_action_count,
                    invalid_reasons_json = excluded.invalid_reasons_json,
                    proposal_ids_json = excluded.proposal_ids_json,
                    created_at = excluded.created_at",
                params![
                    run.id,
                    run.project_id,
                    run.goal,
                    run.prompt,
                    run.response,
                    run.valid_action_count,
                    run.invalid_action_count,
                    invalid_reasons_json,
                    proposal_ids_json,
                    run.created_at
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    for run in &snapshot.agent_runs {
        upsert_agent_run(connection, run)?;
    }

    for event in &snapshot.run_audit_events {
        upsert_run_audit_event(connection, event)?;
    }

    for change in &snapshot.file_change_proposals {
        upsert_file_change_proposal(connection, change)?;
    }

    for result in &snapshot.validation_results {
        upsert_validation_result(connection, result)?;
    }

    for artifact in &snapshot.model_artifacts {
        upsert_model_artifact(connection, artifact)?;
    }

    Ok(())
}

pub fn upsert_agent_run(
    connection: &rusqlite::Transaction<'_>,
    run: &AgentRunRecord,
) -> Result<(), String> {
    validate_record_id("agent run", &run.id)?;
    let payload_json = json_string(&run.payload)?;
    connection
        .execute(
            "INSERT INTO agent_runs (
                id, project_id, instruction, intent, mode, status, summary,
                access_profile_id, pipeline_mode, pipeline_summary, created_at, updated_at, completed_at, payload_json
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
             ON CONFLICT(id) DO UPDATE SET
                project_id = excluded.project_id,
                instruction = excluded.instruction,
                intent = excluded.intent,
                mode = excluded.mode,
                status = excluded.status,
                summary = excluded.summary,
                access_profile_id = excluded.access_profile_id,
                pipeline_mode = excluded.pipeline_mode,
                pipeline_summary = excluded.pipeline_summary,
                updated_at = excluded.updated_at,
                completed_at = excluded.completed_at,
                payload_json = excluded.payload_json",
            params![
                run.id,
                run.project_id,
                run.instruction,
                run.intent,
                run.mode,
                run.status,
                run.summary,
                run.access_profile_id,
                run.pipeline_mode,
                run.pipeline_summary,
                run.created_at,
                run.updated_at,
                run.completed_at,
                payload_json
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn upsert_tool_action(
    connection: &rusqlite::Transaction<'_>,
    action: &ToolActionRecord,
) -> Result<(), String> {
    validate_record_id("tool action", &action.id)?;
    let argv_json = json_string(&action.argv.clone().unwrap_or_default())?;
    let risk_reasons_json = json_string(&action.risk_reasons.clone().unwrap_or_default())?;
    let grounding_json = json_string(&action.grounding.clone().unwrap_or_default())?;
    let template_variables_json = json_string(&action.template_variables)?;
    let planned_files_json = json_string(&action.planned_files.clone().unwrap_or_default())?;
    let planned_content_hashes_json = json_string(&action.planned_content_hashes)?;
    let observed_content_hashes_json = json_string(&action.observed_content_hashes)?;
    let template_directories_json =
        json_string(&action.template_directories.clone().unwrap_or_default())?;
    connection
        .execute(
            "INSERT INTO tool_actions (
                id, project_id, run_id, type, title, path, raw_path, display_path, project_root, cwd, command,
                executable, argv_json, action_id, validation_plan_id, root_resolution_revision, index_revision,
                environment_policy_id, timeout_ms, max_output_bytes, risk_class, risk_reasons_json, grounding_json,
                template_id, template_version, template_variables_json, planned_files_json,
                planned_content_hashes_json, observed_content_hashes_json, template_directories_json,
                staging_directory, cleanup_status, batch_execution_status, publication_result,
                validation_result_id, recovery_status,
                execution_attempt, execution_status, last_execution_result_id, approved_at, updated_at, started_at,
                finished_at, content_preview, reason, status, validation_message, created_at, resolved_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33, ?34, ?35, ?36, ?37, ?38, ?39, ?40, ?41, ?42, ?43, ?44, ?45, ?46, ?47, ?48, ?49)
             ON CONFLICT(id) DO UPDATE SET
                project_id = excluded.project_id,
                run_id = excluded.run_id,
                type = excluded.type,
                title = excluded.title,
                path = excluded.path,
                raw_path = excluded.raw_path,
                display_path = excluded.display_path,
                project_root = excluded.project_root,
                cwd = excluded.cwd,
                command = excluded.command,
                executable = excluded.executable,
                argv_json = excluded.argv_json,
                action_id = excluded.action_id,
                validation_plan_id = excluded.validation_plan_id,
                root_resolution_revision = excluded.root_resolution_revision,
                index_revision = excluded.index_revision,
                environment_policy_id = excluded.environment_policy_id,
                timeout_ms = excluded.timeout_ms,
                max_output_bytes = excluded.max_output_bytes,
                risk_class = excluded.risk_class,
                risk_reasons_json = excluded.risk_reasons_json,
                grounding_json = excluded.grounding_json,
                template_id = excluded.template_id,
                template_version = excluded.template_version,
                template_variables_json = excluded.template_variables_json,
                planned_files_json = excluded.planned_files_json,
                planned_content_hashes_json = excluded.planned_content_hashes_json,
                observed_content_hashes_json = excluded.observed_content_hashes_json,
                template_directories_json = excluded.template_directories_json,
                staging_directory = excluded.staging_directory,
                cleanup_status = excluded.cleanup_status,
                batch_execution_status = excluded.batch_execution_status,
                publication_result = excluded.publication_result,
                validation_result_id = excluded.validation_result_id,
                recovery_status = excluded.recovery_status,
                execution_attempt = excluded.execution_attempt,
                execution_status = excluded.execution_status,
                last_execution_result_id = excluded.last_execution_result_id,
                approved_at = excluded.approved_at,
                updated_at = excluded.updated_at,
                started_at = excluded.started_at,
                finished_at = excluded.finished_at,
                content_preview = excluded.content_preview,
                reason = excluded.reason,
                status = excluded.status,
                validation_message = excluded.validation_message,
                resolved_at = excluded.resolved_at",
            params![
                action.id,
                action.project_id,
                action.run_id,
                action.action_type,
                action.title,
                action.path,
                action.raw_path,
                action.display_path,
                action.project_root,
                action.cwd,
                action.command,
                action.executable,
                argv_json,
                action.action_id,
                action.validation_plan_id,
                action.root_resolution_revision,
                action.index_revision,
                action.environment_policy_id,
                action.timeout_ms,
                action.max_output_bytes,
                action.risk_class,
                risk_reasons_json,
                grounding_json,
                action.template_id,
                action.template_version,
                template_variables_json,
                planned_files_json,
                planned_content_hashes_json,
                observed_content_hashes_json,
                template_directories_json,
                action.staging_directory,
                action.cleanup_status,
                action.batch_execution_status,
                action.publication_result,
                action.validation_result_id,
                action.recovery_status,
                action.execution_attempt,
                action.execution_status,
                action.last_execution_result_id,
                action.approved_at,
                action.updated_at,
                action.started_at,
                action.finished_at,
                action.content_preview,
                action.reason,
                action.status,
                action.validation_message,
                action.created_at,
                action.resolved_at
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn upsert_validation_plan(
    connection: &rusqlite::Transaction<'_>,
    plan: &ValidationPlanRecord,
) -> Result<(), String> {
    validate_record_id("validation plan", &plan.id)?;
    connection
        .execute(
            "INSERT INTO validation_plans (
                id, run_id, project_id, package_root, root_resolution_revision, index_revision, status,
                maximum_commands, execution_policy, commands_considered_json, commands_selected_json,
                commands_excluded_json, grounding_sources_json, created_at, updated_at, finished_at,
                aggregate_status, aggregate_reason
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
             ON CONFLICT(id) DO UPDATE SET
                run_id = excluded.run_id,
                project_id = excluded.project_id,
                package_root = excluded.package_root,
                root_resolution_revision = excluded.root_resolution_revision,
                index_revision = excluded.index_revision,
                status = excluded.status,
                maximum_commands = excluded.maximum_commands,
                execution_policy = excluded.execution_policy,
                commands_considered_json = excluded.commands_considered_json,
                commands_selected_json = excluded.commands_selected_json,
                commands_excluded_json = excluded.commands_excluded_json,
                grounding_sources_json = excluded.grounding_sources_json,
                updated_at = excluded.updated_at,
                finished_at = excluded.finished_at,
                aggregate_status = excluded.aggregate_status,
                aggregate_reason = excluded.aggregate_reason",
            params![
                plan.id,
                plan.run_id,
                plan.project_id,
                plan.package_root,
                plan.root_resolution_revision,
                plan.index_revision,
                plan.status,
                plan.maximum_commands,
                plan.execution_policy,
                json_string(&plan.commands_considered)?,
                json_string(&plan.commands_selected)?,
                json_string(&plan.commands_excluded)?,
                json_string(&plan.grounding_sources)?,
                plan.created_at,
                plan.updated_at,
                plan.finished_at,
                plan.aggregate_status,
                plan.aggregate_reason
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn upsert_validation_plan_command(
    connection: &rusqlite::Transaction<'_>,
    command: &ValidationPlanCommandRecord,
) -> Result<(), String> {
    validate_record_id("validation plan command", &command.id)?;
    connection
        .execute(
            "INSERT INTO validation_plan_commands (
                id, validation_plan_id, command, executable, argv_json, cwd, grounding_json,
                selection_reason, exclusion_reason, risk_class, proposal_id, result_id, status,
                kind, selected, ordinal, created_at, updated_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
             ON CONFLICT(id) DO UPDATE SET
                validation_plan_id = excluded.validation_plan_id,
                command = excluded.command,
                executable = excluded.executable,
                argv_json = excluded.argv_json,
                cwd = excluded.cwd,
                grounding_json = excluded.grounding_json,
                selection_reason = excluded.selection_reason,
                exclusion_reason = excluded.exclusion_reason,
                risk_class = excluded.risk_class,
                proposal_id = excluded.proposal_id,
                result_id = excluded.result_id,
                status = excluded.status,
                kind = excluded.kind,
                selected = excluded.selected,
                ordinal = excluded.ordinal,
                updated_at = excluded.updated_at",
            params![
                command.id,
                command.validation_plan_id,
                command.command,
                command.executable,
                json_string(&command.argv)?,
                command.cwd,
                json_string(&command.grounding)?,
                command.selection_reason,
                command.exclusion_reason,
                command.risk_class,
                command.proposal_id,
                command.result_id,
                command.status,
                command.kind,
                if command.selected { 1 } else { 0 },
                command.ordinal,
                command.created_at,
                command.updated_at
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn upsert_tool_result(
    connection: &rusqlite::Transaction<'_>,
    result: &ToolResultRecord,
) -> Result<(), String> {
    validate_record_id("tool result", &result.id)?;
    connection
        .execute(
            "INSERT INTO tool_results (
                id, project_id, run_id, proposal_id, action_id, action_type, status, summary,
                output, stdout, stderr, stdout_truncated, stderr_truncated, exit_code,
                path, size_bytes, duration_ms, termination_reason, started_at, finished_at, error, created_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22)
             ON CONFLICT(id) DO UPDATE SET
                project_id = excluded.project_id,
                run_id = excluded.run_id,
                proposal_id = excluded.proposal_id,
                action_id = excluded.action_id,
                action_type = excluded.action_type,
                status = excluded.status,
                summary = excluded.summary,
                output = excluded.output,
                stdout = excluded.stdout,
                stderr = excluded.stderr,
                stdout_truncated = excluded.stdout_truncated,
                stderr_truncated = excluded.stderr_truncated,
                exit_code = excluded.exit_code,
                path = excluded.path,
                size_bytes = excluded.size_bytes,
                duration_ms = excluded.duration_ms,
                termination_reason = excluded.termination_reason,
                started_at = excluded.started_at,
                finished_at = excluded.finished_at,
                error = excluded.error",
            params![
                result.id,
                result.project_id,
                result.run_id,
                result.proposal_id,
                result.action_id,
                result.action_type,
                result.status,
                result.summary,
                result.output,
                result.stdout,
                result.stderr,
                result.stdout_truncated.map(|value| if value { 1 } else { 0 }),
                result.stderr_truncated.map(|value| if value { 1 } else { 0 }),
                result.exit_code,
                result.path,
                result.size_bytes,
                result.duration_ms,
                result.termination_reason,
                result.started_at,
                result.finished_at,
                result.error,
                result.created_at
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn upsert_run_audit_event(
    connection: &rusqlite::Transaction<'_>,
    event: &RunAuditEventRecord,
) -> Result<(), String> {
    validate_record_id("run audit event", &event.id)?;
    let metadata_json = json_string(&event.metadata)?;
    connection
        .execute(
            "INSERT INTO run_audit_events (
                id, project_id, run_id, type, message, created_at, metadata_json
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                project_id = excluded.project_id,
                run_id = excluded.run_id,
                type = excluded.type,
                message = excluded.message,
                metadata_json = excluded.metadata_json",
            params![
                event.id,
                event.project_id,
                event.run_id,
                event.event_type,
                event.message,
                event.created_at,
                metadata_json
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn upsert_file_change_proposal(
    connection: &rusqlite::Transaction<'_>,
    change: &FileChangeProposalRecord,
) -> Result<(), String> {
    validate_record_id("file change proposal", &change.id)?;
    let payload_json = json_string(change)?;
    connection
        .execute(
            "INSERT INTO file_change_proposals (
                id, project_id, run_id, action_id, kind, relative_path, absolute_path, reason,
                risk, status, created_at, applied_at, error, payload_json
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
             ON CONFLICT(id) DO UPDATE SET
                project_id = excluded.project_id,
                run_id = excluded.run_id,
                action_id = excluded.action_id,
                kind = excluded.kind,
                relative_path = excluded.relative_path,
                absolute_path = excluded.absolute_path,
                reason = excluded.reason,
                risk = excluded.risk,
                status = excluded.status,
                applied_at = excluded.applied_at,
                error = excluded.error,
                payload_json = excluded.payload_json",
            params![
                change.id,
                change.project_id,
                change.run_id,
                change.action_id,
                change.kind,
                change.relative_path,
                change.absolute_path,
                change.reason,
                change.risk,
                change.status,
                change.created_at,
                change.applied_at,
                change.error,
                payload_json
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn upsert_validation_result(
    connection: &rusqlite::Transaction<'_>,
    result: &ValidationResultRecord,
) -> Result<(), String> {
    validate_record_id("validation result", &result.id)?;
    let important_lines_json = json_string(&result.important_lines)?;
    connection
        .execute(
            "INSERT INTO validation_results (
                id, project_id, run_id, command, status, exit_code, summary,
                important_lines_json, output_preview, created_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET
                project_id = excluded.project_id,
                run_id = excluded.run_id,
                command = excluded.command,
                status = excluded.status,
                exit_code = excluded.exit_code,
                summary = excluded.summary,
                important_lines_json = excluded.important_lines_json,
                output_preview = excluded.output_preview",
            params![
                result.id,
                result.project_id,
                result.run_id,
                result.command,
                result.status,
                result.exit_code,
                result.summary,
                important_lines_json,
                result.output_preview,
                result.created_at
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn upsert_model_artifact(
    connection: &rusqlite::Transaction<'_>,
    artifact: &ModelArtifactRecord,
) -> Result<(), String> {
    validate_record_id("model artifact", &artifact.id)?;
    connection
        .execute(
            "INSERT INTO model_artifacts (
                id, project_id, run_id, role, artifact_type, summary, payload_preview, created_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
                project_id = excluded.project_id,
                run_id = excluded.run_id,
                role = excluded.role,
                artifact_type = excluded.artifact_type,
                summary = excluded.summary,
                payload_preview = excluded.payload_preview",
            params![
                artifact.id,
                artifact.project_id,
                artifact.run_id,
                artifact.role,
                artifact.artifact_type,
                artifact.summary,
                artifact.payload_preview,
                artifact.created_at
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn upsert_project_index_snapshot(
    connection: &rusqlite::Transaction<'_>,
    repo_map: &RepoMapRecord,
) -> Result<(), String> {
    let repo_json = json_string(repo_map)?;
    connection
        .execute(
            "INSERT INTO project_index_snapshots (
                project_id, root_resolution_revision, index_revision, repo_json, repo_root,
                workspace_root, package_root, truncated, truncation_reason, created_at, updated_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(project_id, root_resolution_revision) DO UPDATE SET
                index_revision = excluded.index_revision,
                repo_json = excluded.repo_json,
                repo_root = excluded.repo_root,
                workspace_root = excluded.workspace_root,
                package_root = excluded.package_root,
                truncated = excluded.truncated,
                truncation_reason = excluded.truncation_reason,
                created_at = excluded.created_at,
                updated_at = excluded.updated_at",
            params![
                repo_map.project_id,
                repo_map.root_resolution.root_resolution_revision,
                repo_map.index_revision,
                repo_json,
                repo_map.root_resolution.repo_root,
                repo_map.root_resolution.workspace_root,
                repo_map.root_resolution.package_root,
                if repo_map.truncated { 1 } else { 0 },
                repo_map.truncation_reason,
                repo_map.created_at,
                repo_map.updated_at
            ],
        )
        .map_err(|error| error.to_string())?;

    connection
        .execute(
            "DELETE FROM project_index_entries
             WHERE project_id = ?1 AND root_resolution_revision = ?2",
            params![
                repo_map.project_id,
                repo_map.root_resolution.root_resolution_revision
            ],
        )
        .map_err(|error| error.to_string())?;

    for entry in &repo_map.file_entries {
        let symbol_summary_json = json_string(&entry.symbol_summary)?;
        connection
            .execute(
                "INSERT INTO project_index_entries (
                    project_id, root_resolution_revision, relative_path, index_revision,
                    canonical_path, size_bytes, modified_at, content_hash, file_kind, language,
                    ignored, ignore_reason, safe_to_read, symbol_summary_json, last_indexed_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                params![
                    repo_map.project_id,
                    repo_map.root_resolution.root_resolution_revision,
                    entry.relative_path,
                    repo_map.index_revision,
                    entry.canonical_path,
                    entry.size_bytes,
                    entry.modified_at,
                    entry.content_hash,
                    entry.file_kind,
                    entry.language,
                    if entry.ignored { 1 } else { 0 },
                    entry.ignore_reason,
                    if entry.safe_to_read { 1 } else { 0 },
                    symbol_summary_json,
                    entry.last_indexed_at
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    Ok(())
}

fn json_string<T: Serialize>(value: &T) -> Result<String, String> {
    serde_json::to_string(value).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn in_memory_connection() -> Connection {
        Connection::open_in_memory().expect("in-memory SQLite should open")
    }

    fn temp_db_path(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "cluex-project-brain-{label}-{}.sqlite3",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("time")
                .as_nanos()
        ))
    }

    #[test]
    fn open_project_brain_connection_applies_connection_policy() {
        let db_path = temp_db_path("connection-policy");
        let connection = open_project_brain_connection(&db_path).expect("connection");
        ensure_project_brain_schema(&connection).expect("schema");

        let foreign_keys: i64 = connection
            .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
            .expect("foreign keys");
        let synchronous: i64 = connection
            .query_row("PRAGMA synchronous", [], |row| row.get(0))
            .expect("synchronous");
        let journal_mode: String = connection
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .expect("journal mode");

        assert_eq!(foreign_keys, 1);
        let application_id: i64 = connection
            .query_row("PRAGMA application_id", [], |row| row.get(0))
            .expect("application id");
        let user_version: i64 = connection
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .expect("user version");
        let busy_timeout: i64 = connection
            .query_row("PRAGMA busy_timeout", [], |row| row.get(0))
            .expect("busy timeout");

        assert_eq!(synchronous, 2);
        assert_eq!(journal_mode.to_lowercase(), "wal");
        assert_eq!(application_id, PROJECT_BRAIN_APPLICATION_ID);
        assert_eq!(user_version, PROJECT_BRAIN_SCHEMA_VERSION);
        assert_eq!(busy_timeout, 5000);
        drop(connection);
        let _ = std::fs::remove_file(&db_path);
        let _ = std::fs::remove_file(db_path.with_extension("sqlite3-wal"));
        let _ = std::fs::remove_file(db_path.with_extension("sqlite3-shm"));
    }

    #[test]
    fn conflicting_application_id_is_rejected() {
        let db_path = temp_db_path("conflicting-application-id");
        {
            let connection = Connection::open(&db_path).expect("connection");
            connection
                .pragma_update(None, "application_id", 12345)
                .expect("set conflicting id");
        }

        let error = open_project_brain_connection(&db_path)
            .expect_err("conflicting application id rejects");

        assert!(error.contains("Conflicting SQLite application_id"));
        let _ = std::fs::remove_file(&db_path);
    }

    #[test]
    fn schema_migration_adds_columns_before_dependent_indexes() {
        let connection = in_memory_connection();
        connection
            .execute_batch(
                "
                CREATE TABLE tool_actions (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    type TEXT NOT NULL,
                    title TEXT NOT NULL,
                    reason TEXT NOT NULL,
                    status TEXT NOT NULL,
                    validation_message TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                ",
            )
            .expect("legacy tool_actions table");

        ensure_project_brain_schema(&connection).expect("schema migration");

        let run_id_column_exists: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('tool_actions') WHERE name = 'run_id'",
                [],
                |row| row.get(0),
            )
            .expect("run_id column");
        let run_id_index_exists: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_tool_actions_run_id'",
                [],
                |row| row.get(0),
            )
            .expect("run_id index");

        assert_eq!(run_id_column_exists, 1);
        assert_eq!(run_id_index_exists, 1);
    }

    #[test]
    fn read_only_connection_validates_identity_and_schema_without_mutation() {
        let db_path = temp_db_path("readonly-policy");
        {
            let connection = open_project_brain_connection(&db_path).expect("writable");
            ensure_project_brain_schema(&connection).expect("schema");
        }

        let connection = open_project_brain_readonly_connection(&db_path).expect("read only");
        let application_id: i64 = connection
            .query_row("PRAGMA application_id", [], |row| row.get(0))
            .expect("application id");
        let user_version: i64 = connection
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .expect("user version");

        assert_eq!(application_id, PROJECT_BRAIN_APPLICATION_ID);
        assert_eq!(user_version, PROJECT_BRAIN_SCHEMA_VERSION);
        assert!(connection
            .execute("INSERT INTO projects (id, name, description, root_path, status, created_at, updated_at) VALUES ('p', 'p', '', 'C:\\workspace', 'planning', '1', '1')", [])
            .is_err());
        drop(connection);
        let _ = std::fs::remove_file(&db_path);
        let _ = std::fs::remove_file(db_path.with_extension("sqlite3-wal"));
        let _ = std::fs::remove_file(db_path.with_extension("sqlite3-shm"));
    }

    #[test]
    fn read_only_connection_rejects_unsupported_newer_user_version() {
        let db_path = temp_db_path("unsupported-user-version");
        {
            let connection = open_project_brain_connection(&db_path).expect("writable");
            ensure_project_brain_schema(&connection).expect("schema");
            connection
                .pragma_update(None, "user_version", PROJECT_BRAIN_SCHEMA_VERSION + 1)
                .expect("set newer version");
        }

        let error =
            open_project_brain_readonly_connection(&db_path).expect_err("newer schema rejects");

        assert!(error.contains("Unsupported Project Brain schema user_version"));
        let _ = std::fs::remove_file(&db_path);
        let _ = std::fs::remove_file(db_path.with_extension("sqlite3-wal"));
        let _ = std::fs::remove_file(db_path.with_extension("sqlite3-shm"));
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

    fn seed_run(connection: &Connection) {
        connection
            .execute(
                "INSERT INTO agent_runs (id, project_id, instruction, intent, mode, status, summary, created_at, updated_at)
                 VALUES ('run_1', 'project_1', 'Validate', 'code', 'default', 'validating', '', '1', '1')",
                [],
            )
            .expect("seed run");
    }

    fn seed_validation_plan(connection: &Connection, status: &str) {
        connection
            .execute(
                "INSERT INTO validation_plans (
                    id, run_id, project_id, package_root, root_resolution_revision, index_revision, status,
                    maximum_commands, execution_policy, commands_considered_json, commands_selected_json,
                    commands_excluded_json, grounding_sources_json, created_at, updated_at, aggregate_status
                 )
                 VALUES (
                    'plan_1', 'run_1', 'project_1', 'C:\\workspace', 'root_1', 'index_1', ?1,
                    3, 'stop_on_failure', '[\"npm test\"]', '[\"npm test\"]',
                    '[]', '[\"package.json\"]', '1', '1', 'pending'
                 )",
                [status],
            )
            .expect("seed validation plan");
    }

    fn seed_validation_plan_command(
        connection: &Connection,
        id: &str,
        proposal_id: Option<&str>,
        result_id: Option<&str>,
        status: &str,
        ordinal: i64,
    ) {
        connection
            .execute(
                "INSERT INTO validation_plan_commands (
                    id, validation_plan_id, command, executable, argv_json, cwd, grounding_json,
                    selection_reason, exclusion_reason, risk_class, proposal_id, result_id, status,
                    kind, selected, ordinal, created_at, updated_at
                 )
                 VALUES (?1, 'plan_1', 'npm test', 'npm', '[\"test\"]', 'C:\\workspace',
                    '[\"package.json\"]', 'package script', NULL, 'low', ?2, ?3, ?4,
                    'test', 1, ?5, '1', '1')",
                params![id, proposal_id, result_id, status, ordinal],
            )
            .expect("seed validation plan command");
    }

    fn seed_action(
        connection: &Connection,
        id: &str,
        execution_status: &str,
        result_id: Option<&str>,
    ) {
        connection
            .execute(
                "INSERT INTO tool_actions (
                    id, project_id, run_id, type, title, cwd, command, executable, argv_json,
                    action_id, validation_plan_id, root_resolution_revision, index_revision,
                    environment_policy_id, timeout_ms, max_output_bytes, execution_attempt,
                    execution_status, last_execution_result_id, approved_at, reason, status,
                    validation_message, created_at
                 )
                 VALUES (?1, 'project_1', 'run_1', 'run_command', 'Run tests', 'C:\\workspace',
                    'npm test', 'npm', '[\"test\"]', ?1, 'plan_1', 'root_1', 'index_1',
                    'safe-default', 60000, 64000, 1, ?2, ?3, '1', 'Validate', 'approved',
                    'Ready', '1')",
                params![id, execution_status, result_id],
            )
            .expect("seed action");
    }

    fn seed_result(
        connection: &Connection,
        id: &str,
        proposal_id: &str,
        status: &str,
        exit_code: Option<i64>,
    ) {
        connection
            .execute(
                "INSERT INTO tool_results (
                    id, project_id, run_id, proposal_id, action_id, action_type, status, summary,
                    stdout, stderr, exit_code, duration_ms, termination_reason, started_at, finished_at, created_at
                 )
                 VALUES (?1, 'project_1', 'run_1', ?2, ?2, 'run_command', ?3, 'Command result',
                    'out', 'err', ?4, 12, 'process_exit', '2', '3', '3')",
                params![id, proposal_id, status, exit_code],
            )
            .expect("seed result");
    }

    #[test]
    fn initializes_schema_and_counts_empty_tables() {
        let connection = in_memory_connection();

        ensure_project_brain_schema(&connection).expect("schema should initialize");

        assert_eq!(
            read_schema_version(&connection).unwrap(),
            PROJECT_BRAIN_SCHEMA_VERSION
        );
        assert_eq!(count_project_brain_tables(&connection).unwrap(), 20);

        let counts = read_project_brain_counts(&connection).unwrap();
        assert_eq!(counts.projects, 0);
        assert_eq!(counts.tasks, 0);
        assert_eq!(counts.agent_loop_runs, 0);
    }

    #[test]
    fn reads_empty_snapshot_after_schema_init() {
        let connection = in_memory_connection();
        ensure_project_brain_schema(&connection).expect("schema should initialize");

        let snapshot = read_project_brain_snapshot(&connection, 10).unwrap();
        let counts = ProjectBrainTableCounts::from_snapshot(&snapshot);

        assert_eq!(counts.projects, 0);
        assert_eq!(counts.conversations, 0);
        assert_eq!(counts.tool_results, 0);
    }

    #[test]
    fn operational_snapshot_reads_records_above_preview_boundary() {
        let connection = in_memory_connection();
        ensure_project_brain_schema(&connection).expect("schema should initialize");
        for index in 0..1006 {
            connection
                .execute(
                    "INSERT INTO projects (id, name, description, root_path, status, created_at, updated_at)
                     VALUES (?1, ?1, '', 'C:\\workspace', 'planning', ?2, ?2)",
                    params![format!("project_{index:04}"), format!("{index:04}")],
                )
                .expect("seed project");
        }

        let counts = read_project_brain_counts(&connection).expect("counts");
        let operational_snapshot = read_project_brain_snapshot(&connection, counts.projects)
            .expect("operational snapshot");
        let preview_snapshot =
            read_project_brain_snapshot(&connection, 1000).expect("preview snapshot");

        assert_eq!(counts.projects, 1006);
        assert_eq!(operational_snapshot.projects.len(), 1006);
        assert_eq!(preview_snapshot.projects.len(), 1000);
        assert!(operational_snapshot
            .projects
            .iter()
            .any(|project| project.id == "project_0000"));
    }

    #[test]
    fn operational_snapshot_reconciles_proposal_result_records_above_preview_boundary() {
        let connection = in_memory_connection();
        ensure_project_brain_schema(&connection).expect("schema should initialize");
        seed_project(&connection);
        seed_run(&connection);
        for index in 0..1006 {
            let proposal_id = format!("proposal_{index:04}");
            let result_id = format!("result_{index:04}");
            seed_action(&connection, &proposal_id, "succeeded", Some(&result_id));
            seed_result(&connection, &result_id, &proposal_id, "success", Some(0));
        }

        let counts = read_project_brain_counts(&connection).expect("counts");
        let operational_snapshot = read_project_brain_snapshot(&connection, counts.tool_actions)
            .expect("operational snapshot");
        let target_action = operational_snapshot
            .tool_actions
            .iter()
            .find(|action| action.id == "proposal_1005")
            .expect("proposal beyond preview boundary");
        let target_result = operational_snapshot
            .tool_results
            .iter()
            .find(|result| result.id == "result_1005")
            .expect("result beyond preview boundary");

        assert_eq!(counts.tool_actions, 1006);
        assert_eq!(counts.tool_results, 1006);
        assert_eq!(
            target_action.last_execution_result_id.as_deref(),
            Some("result_1005")
        );
        assert_eq!(target_result.proposal_id.as_deref(), Some("proposal_1005"));
    }

    #[test]
    fn template_batch_fields_survive_sqlite_round_trip() {
        let mut connection = in_memory_connection();
        ensure_project_brain_schema(&connection).expect("schema should initialize");
        seed_project(&connection);
        let transaction = connection.transaction().expect("transaction");
        upsert_tool_action(
            &transaction,
            &ToolActionRecord {
                id: "template_batch_1".to_string(),
                project_id: "project_1".to_string(),
                run_id: Some("template_run_1".to_string()),
                action_type: "template_batch".to_string(),
                title: "Create Static HTML project".to_string(),
                path: Some("C:\\workspace\\created".to_string()),
                raw_path: None,
                display_path: None,
                project_root: Some("C:\\workspace\\created".to_string()),
                cwd: None,
                command: None,
                executable: None,
                argv: Some(Vec::new()),
                action_id: Some("template_batch_1".to_string()),
                validation_plan_id: None,
                root_resolution_revision: Some("root_rev_1".to_string()),
                index_revision: Some("index_rev_1".to_string()),
                environment_policy_id: None,
                timeout_ms: None,
                max_output_bytes: None,
                risk_class: None,
                risk_reasons: Some(Vec::new()),
                grounding: Some(Vec::new()),
                template_id: Some("static_html".to_string()),
                template_version: Some("1.0.0".to_string()),
                template_variables: Some(serde_json::json!({})),
                planned_files: Some(vec!["index.html".to_string(), "README.md".to_string()]),
                planned_content_hashes: Some(serde_json::json!({
                    "index.html": "fnv1a_11111111",
                    "README.md": "fnv1a_22222222"
                })),
                observed_content_hashes: Some(serde_json::json!({
                    "index.html": "fnv1a_11111111",
                    "README.md": "fnv1a_22222222"
                })),
                template_directories: Some(vec!["assets".to_string()]),
                staging_directory: None,
                cleanup_status: Some("not_needed".to_string()),
                batch_execution_status: Some("succeeded".to_string()),
                publication_result: Some("published".to_string()),
                validation_result_id: Some("validation_template_batch_1".to_string()),
                recovery_status: Some("not_needed".to_string()),
                execution_attempt: Some(1),
                execution_status: Some("succeeded".to_string()),
                last_execution_result_id: Some("tool_result_template_batch_1".to_string()),
                approved_at: Some("2026-07-02T00:00:00.000Z".to_string()),
                updated_at: Some("2026-07-02T00:00:01.000Z".to_string()),
                started_at: Some("2026-07-02T00:00:00.500Z".to_string()),
                finished_at: Some("2026-07-02T00:00:01.000Z".to_string()),
                content_preview: None,
                reason: "Template batch requires one approval.".to_string(),
                status: "approved".to_string(),
                validation_message: "Template batch verified.".to_string(),
                created_at: "2026-07-02T00:00:00.000Z".to_string(),
                resolved_at: Some("2026-07-02T00:00:01.000Z".to_string()),
            },
        )
        .expect("upsert template batch");
        transaction.commit().expect("commit");

        let snapshot = read_project_brain_snapshot(&connection, 10).expect("snapshot");
        let action = snapshot
            .tool_actions
            .iter()
            .find(|action| action.id == "template_batch_1")
            .expect("template batch action");

        assert_eq!(action.template_id.as_deref(), Some("static_html"));
        assert_eq!(action.batch_execution_status.as_deref(), Some("succeeded"));
        assert_eq!(action.publication_result.as_deref(), Some("published"));
        assert_eq!(
            action.validation_result_id.as_deref(),
            Some("validation_template_batch_1")
        );
        assert_eq!(
            action.planned_files.as_ref().expect("planned files"),
            &vec!["index.html".to_string(), "README.md".to_string()]
        );
        assert_eq!(
            action
                .observed_content_hashes
                .as_ref()
                .expect("observed hashes")["README.md"],
            "fnv1a_22222222"
        );
    }

    #[test]
    fn schema_migration_rejects_duplicate_tool_results_for_one_proposal() {
        let connection = in_memory_connection();
        ensure_project_brain_schema(&connection).expect("schema should initialize");
        connection
            .execute_batch("DROP INDEX idx_tool_results_unique_proposal_id")
            .expect("simulate pre-v6 schema");
        seed_project(&connection);
        connection
            .execute(
                "INSERT INTO tool_actions (id, project_id, type, title, reason, status, validation_message, created_at)
                 VALUES ('proposal_1', 'project_1', 'run_command', 'Run tests', 'Validate', 'approved', 'Ready', '1')",
                [],
            )
            .expect("seed proposal");
        connection
            .execute(
                "INSERT INTO tool_results (id, project_id, proposal_id, action_id, action_type, status, summary, created_at)
                 VALUES ('result_1', 'project_1', 'proposal_1', 'proposal_1', 'run_command', 'error', 'first', '1')",
                [],
            )
            .expect("seed first result");
        connection
            .execute(
                "INSERT INTO tool_results (id, project_id, proposal_id, action_id, action_type, status, summary, created_at)
                 VALUES ('result_2', 'project_1', 'proposal_1', 'proposal_1', 'run_command', 'error', 'second', '2')",
                [],
            )
            .expect("seed duplicate result");

        let error =
            ensure_project_brain_schema(&connection).expect_err("duplicates reject migration");
        assert!(error.contains("proposal_id proposal_1 has 2 tool_results records"));
    }

    #[test]
    fn reports_truncated_tables_when_total_exceeds_loaded_count() {
        let counts = ProjectBrainTableCounts {
            projects: 2,
            conversations: 0,
            messages: 0,
            tasks: 1,
            activity_events: 0,
            tool_actions: 0,
            tool_results: 0,
            agent_loop_runs: 1,
            agent_runs: 0,
            run_audit_events: 0,
            file_change_proposals: 0,
            validation_results: 0,
            model_artifacts: 0,
        };
        let snapshot_counts = ProjectBrainTableCounts {
            projects: 1,
            conversations: 0,
            messages: 0,
            tasks: 1,
            activity_events: 0,
            tool_actions: 0,
            tool_results: 0,
            agent_loop_runs: 0,
            agent_runs: 0,
            run_audit_events: 0,
            file_change_proposals: 0,
            validation_results: 0,
            model_artifacts: 0,
        };

        assert_eq!(
            count_truncated_tables(&counts, &snapshot_counts),
            vec!["projects".to_string(), "agentLoopRuns".to_string()]
        );
    }

    #[test]
    fn rejects_empty_record_ids_before_export() {
        let mut snapshot = ProjectBrainSnapshot::empty();
        snapshot.projects.push(ProjectRecord {
            id: " ".to_string(),
            name: "Bad project".to_string(),
            description: String::new(),
            root_path: String::new(),
            status: "planning".to_string(),
            archived_at: None,
            created_at: "2026-06-13T00:00:00.000Z".to_string(),
            updated_at: "2026-06-13T00:00:00.000Z".to_string(),
        });

        assert!(validate_project_brain_snapshot(&snapshot).is_err());
    }

    #[test]
    fn validation_plan_recovery_reconciles_terminal_result_and_is_idempotent() {
        let connection = in_memory_connection();
        ensure_project_brain_schema(&connection).expect("schema");
        seed_project(&connection);
        seed_run(&connection);
        seed_validation_plan(&connection, "running");
        seed_action(&connection, "proposal_1", "succeeded", Some("result_1"));
        seed_result(&connection, "result_1", "proposal_1", "success", Some(0));
        seed_validation_plan_command(
            &connection,
            "plan_command_1",
            Some("proposal_1"),
            Some("result_1"),
            "executing",
            0,
        );

        let first = recover_validation_plans(&connection, "10").expect("recover");
        let second = recover_validation_plans(&connection, "11").expect("recover again");

        assert_eq!(first.plans_finished, 1);
        assert_eq!(first.validation_results_created, 1);
        assert_eq!(second.validation_results_created, 0);
        let status: String = connection
            .query_row(
                "SELECT status FROM validation_plan_commands WHERE id = 'plan_command_1'",
                [],
                |row| row.get(0),
            )
            .expect("command status");
        assert_eq!(status, "passed");
        let plan_status: String = connection
            .query_row(
                "SELECT status FROM validation_plans WHERE id = 'plan_1'",
                [],
                |row| row.get(0),
            )
            .expect("plan status");
        assert_eq!(plan_status, "completed");
        let result_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM validation_results", [], |row| {
                row.get(0)
            })
            .expect("result count");
        assert_eq!(result_count, 1);
    }

    #[test]
    fn validation_plan_recovery_marks_interrupted_and_missing_proposal_truthfully() {
        let connection = in_memory_connection();
        ensure_project_brain_schema(&connection).expect("schema");
        seed_project(&connection);
        seed_run(&connection);
        seed_validation_plan(&connection, "running");
        seed_action(&connection, "proposal_1", "interrupted", None);
        seed_validation_plan_command(
            &connection,
            "plan_command_1",
            Some("proposal_1"),
            None,
            "executing",
            0,
        );
        seed_validation_plan_command(&connection, "plan_command_2", None, None, "pending", 1);

        let summary = recover_validation_plans(&connection, "10").expect("recover");

        assert_eq!(summary.inconsistencies, 1);
        let statuses: Vec<String> = {
            let mut statement = connection
                .prepare("SELECT status FROM validation_plan_commands ORDER BY ordinal")
                .expect("prepare");
            let rows = statement
                .query_map([], |row| row.get::<_, String>(0))
                .expect("rows");
            collect_rows(rows).expect("collect")
        };
        assert_eq!(statuses, vec!["interrupted", "skipped_after_error"]);
        let aggregate: String = connection
            .query_row(
                "SELECT aggregate_status FROM validation_plans WHERE id = 'plan_1'",
                [],
                |row| row.get(0),
            )
            .expect("aggregate");
        assert_eq!(aggregate, "error");
    }

    #[test]
    fn validation_plan_command_timestamp_migration_is_readable() {
        let connection = in_memory_connection();
        ensure_project_brain_schema(&connection).expect("schema");
        seed_project(&connection);
        seed_run(&connection);
        seed_validation_plan(&connection, "running");
        connection
            .execute(
                "INSERT INTO validation_plan_commands (
                    id, validation_plan_id, command, executable, argv_json, cwd, grounding_json,
                    selection_reason, risk_class, status, kind, selected, ordinal
                 )
                 VALUES ('legacy_command', 'plan_1', 'npm test', 'npm', '[\"test\"]',
                    'C:\\workspace', '[]', 'legacy', 'low', 'pending', 'test', 1, 0)",
                [],
            )
            .expect("legacy command");
        let commands = read_validation_plan_commands(&connection, "plan_1").expect("commands");
        assert_eq!(commands[0].created_at, "legacy");
        assert_eq!(commands[0].updated_at, "legacy");
    }
}
