use std::fs;

use tauri::AppHandle;

use crate::config::PROJECT_BRAIN_SCHEMA_VERSION;
use crate::db::project_brain::{
    count_project_brain_tables, count_truncated_tables, ensure_project_brain_schema,
    inspect_project_brain_tables, open_project_brain_connection,
    open_project_brain_readonly_connection, project_brain_db_path,
    read_active_validation_plan_by_run, read_project_brain_counts, read_project_brain_snapshot,
    read_project_index_snapshot, read_schema_version, read_validation_plan_by_id,
    read_validation_plan_commands, recover_validation_plans, upsert_agent_run,
    upsert_file_change_proposal, upsert_model_artifact, upsert_project_brain_snapshot,
    upsert_project_index_snapshot, upsert_run_audit_event, upsert_tool_action, upsert_tool_result,
    upsert_validation_plan, upsert_validation_plan_command, upsert_validation_result,
    validate_project_brain_snapshot,
};
use crate::types::{
    AgentRunRecord, FileChangeProposalRecord, ModelArtifactRecord, NativeStorageStatus,
    ProjectBrainExportResult, ProjectBrainSnapshot, ProjectBrainSqliteInspection,
    ProjectBrainSqliteSnapshot, ProjectBrainStorageSummary, ProjectBrainTableCounts, RepoMapRecord,
    RunAuditEventRecord, ToolActionRecord, ToolResultRecord, ValidationPlanCommandRecord,
    ValidationPlanRecord, ValidationPlanRecoverySummary, ValidationResultRecord,
};

#[tauri::command]
pub fn project_brain_storage_status(app: AppHandle) -> Result<NativeStorageStatus, String> {
    let db_path = project_brain_db_path(&app)?;
    if !db_path.exists() {
        return Ok(NativeStorageStatus {
            storage_ready: false,
            sqlite_ready: false,
            db_path: db_path.to_string_lossy().to_string(),
            schema_version: 0,
            table_count: 0,
            message: "SQLite Project Brain database has not been initialized yet.".to_string(),
        });
    }

    let connection = open_project_brain_connection(&db_path)?;
    let schema_version = read_schema_version(&connection)?;
    let table_count = count_project_brain_tables(&connection)?;

    Ok(NativeStorageStatus {
        storage_ready: schema_version >= PROJECT_BRAIN_SCHEMA_VERSION,
        sqlite_ready: true,
        db_path: db_path.to_string_lossy().to_string(),
        schema_version,
        table_count,
        message: if schema_version >= PROJECT_BRAIN_SCHEMA_VERSION {
            "SQLite Project Brain storage is initialized.".to_string()
        } else {
            "SQLite database exists but schema metadata is incomplete.".to_string()
        },
    })
}

#[tauri::command]
pub fn init_project_brain_storage(app: AppHandle) -> Result<NativeStorageStatus, String> {
    let db_path = project_brain_db_path(&app)?;
    let parent = db_path
        .parent()
        .ok_or_else(|| "Could not resolve Project Brain database directory.".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let connection = open_project_brain_connection(&db_path)?;
    ensure_project_brain_schema(&connection)?;

    project_brain_storage_status(app)
}

#[tauri::command]
pub fn project_brain_sqlite_summary(app: AppHandle) -> Result<ProjectBrainStorageSummary, String> {
    let status = project_brain_storage_status(app)?;
    if !status.storage_ready {
        return Ok(ProjectBrainStorageSummary {
            storage_ready: false,
            db_path: status.db_path,
            schema_version: status.schema_version,
            counts: ProjectBrainTableCounts::zero(),
            message: "SQLite Project Brain database has not been initialized yet.".to_string(),
        });
    }

    let connection = open_project_brain_readonly_connection(&status.db_path)?;
    let counts = read_project_brain_counts(&connection)?;

    Ok(ProjectBrainStorageSummary {
        storage_ready: status.storage_ready,
        db_path: status.db_path,
        schema_version: status.schema_version,
        counts,
        message: "SQLite Project Brain summary loaded.".to_string(),
    })
}

#[tauri::command]
pub fn export_project_brain_to_sqlite(
    app: AppHandle,
    snapshot: ProjectBrainSnapshot,
) -> Result<ProjectBrainExportResult, String> {
    validate_project_brain_snapshot(&snapshot)?;

    let db_path = project_brain_db_path(&app)?;
    let parent = db_path
        .parent()
        .ok_or_else(|| "Could not resolve Project Brain database directory.".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let mut connection = open_project_brain_connection(&db_path)?;
    ensure_project_brain_schema(&connection)?;
    let exported_counts = ProjectBrainTableCounts::from_snapshot(&snapshot);

    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    upsert_project_brain_snapshot(&transaction, &snapshot)?;
    transaction.commit().map_err(|error| error.to_string())?;

    let schema_version = read_schema_version(&connection)?;
    let sqlite_counts = read_project_brain_counts(&connection)?;

    Ok(ProjectBrainExportResult {
        storage_ready: schema_version >= PROJECT_BRAIN_SCHEMA_VERSION,
        db_path: db_path.to_string_lossy().to_string(),
        schema_version,
        exported_counts,
        sqlite_counts,
        message: "Project Brain exported to SQLite. localStorage remains active and untouched."
            .to_string(),
    })
}

#[tauri::command]
pub fn inspect_project_brain_sqlite(
    app: AppHandle,
    limit: Option<i64>,
) -> Result<ProjectBrainSqliteInspection, String> {
    let row_limit = limit.unwrap_or(5).clamp(1, 20);
    let status = project_brain_storage_status(app)?;
    if !status.storage_ready {
        return Ok(ProjectBrainSqliteInspection {
            storage_ready: false,
            db_path: status.db_path,
            schema_version: status.schema_version,
            limit: row_limit,
            counts: ProjectBrainTableCounts::zero(),
            tables: Vec::new(),
            message: "SQLite Project Brain database has not been initialized yet.".to_string(),
        });
    }

    let connection = open_project_brain_readonly_connection(&status.db_path)?;
    let counts = read_project_brain_counts(&connection)?;
    let tables = inspect_project_brain_tables(&connection, row_limit)?;

    Ok(ProjectBrainSqliteInspection {
        storage_ready: status.storage_ready,
        db_path: status.db_path,
        schema_version: status.schema_version,
        limit: row_limit,
        counts,
        tables,
        message: "SQLite Project Brain inspection loaded.".to_string(),
    })
}

#[tauri::command]
pub fn load_project_brain_sqlite_snapshot(
    app: AppHandle,
    limit: Option<i64>,
) -> Result<ProjectBrainSqliteSnapshot, String> {
    let read_limit = limit.unwrap_or(500).clamp(1, 1000);
    let status = project_brain_storage_status(app)?;
    if !status.storage_ready {
        return Ok(ProjectBrainSqliteSnapshot {
            storage_ready: false,
            db_path: status.db_path,
            schema_version: status.schema_version,
            read_limit,
            counts: ProjectBrainTableCounts::zero(),
            snapshot_counts: ProjectBrainTableCounts::zero(),
            truncated_tables: Vec::new(),
            is_truncated: false,
            snapshot: ProjectBrainSnapshot::empty(),
            message: "SQLite Project Brain database has not been initialized yet.".to_string(),
        });
    }

    let connection = open_project_brain_readonly_connection(&status.db_path)?;
    let counts = read_project_brain_counts(&connection)?;
    let snapshot = read_project_brain_snapshot(&connection, read_limit)?;
    let snapshot_counts = ProjectBrainTableCounts::from_snapshot(&snapshot);
    let truncated_tables = count_truncated_tables(&counts, &snapshot_counts);

    Ok(ProjectBrainSqliteSnapshot {
        storage_ready: status.storage_ready,
        db_path: status.db_path,
        schema_version: status.schema_version,
        read_limit,
        counts,
        snapshot_counts,
        is_truncated: !truncated_tables.is_empty(),
        truncated_tables,
        snapshot,
        message: "SQLite Project Brain snapshot loaded for preview only.".to_string(),
    })
}

#[tauri::command]
pub fn load_project_brain(app: AppHandle) -> Result<ProjectBrainSnapshot, String> {
    let status = project_brain_storage_status(app)?;
    if !status.storage_ready {
        return Ok(ProjectBrainSnapshot::empty());
    }

    let connection = open_project_brain_readonly_connection(&status.db_path)?;
    let counts = read_project_brain_counts(&connection)?;
    let full_limit = max_project_brain_table_count(&counts).max(1);
    read_project_brain_snapshot(&connection, full_limit)
}

fn max_project_brain_table_count(counts: &ProjectBrainTableCounts) -> i64 {
    [
        counts.projects,
        counts.conversations,
        counts.messages,
        counts.tasks,
        counts.activity_events,
        counts.tool_actions,
        counts.tool_results,
        counts.agent_loop_runs,
        counts.agent_runs,
        counts.run_audit_events,
        counts.file_change_proposals,
        counts.validation_results,
        counts.model_artifacts,
    ]
    .into_iter()
    .max()
    .unwrap_or(0)
}

#[tauri::command]
pub fn recover_validation_plans_on_startup(
    app: AppHandle,
) -> Result<ValidationPlanRecoverySummary, String> {
    let db_path = project_brain_db_path(&app)?;
    if !db_path.exists() {
        return Ok(ValidationPlanRecoverySummary {
            plans_examined: 0,
            commands_reconciled: 0,
            plans_finished: 0,
            validation_results_created: 0,
            inconsistencies: 0,
        });
    }
    let connection = open_project_brain_connection(&db_path)?;
    ensure_project_brain_schema(&connection)?;
    recover_validation_plans(&connection, &chrono_like_now())
}

#[tauri::command]
pub fn save_project_brain_snapshot(
    app: AppHandle,
    snapshot: ProjectBrainSnapshot,
) -> Result<ProjectBrainExportResult, String> {
    export_project_brain_to_sqlite(app, snapshot)
}

#[tauri::command]
pub fn save_agent_run(app: AppHandle, run: AgentRunRecord) -> Result<(), String> {
    with_project_brain_transaction(app, |transaction| upsert_agent_run(transaction, &run))
}

#[tauri::command]
pub fn save_tool_action_proposal(app: AppHandle, action: ToolActionRecord) -> Result<(), String> {
    with_project_brain_transaction(app, |transaction| upsert_tool_action(transaction, &action))
}

#[tauri::command]
pub fn save_tool_execution_result(app: AppHandle, result: ToolResultRecord) -> Result<(), String> {
    with_project_brain_transaction(app, |transaction| upsert_tool_result(transaction, &result))
}

#[tauri::command]
pub fn save_run_audit_event(app: AppHandle, event: RunAuditEventRecord) -> Result<(), String> {
    with_project_brain_transaction(app, |transaction| {
        upsert_run_audit_event(transaction, &event)
    })
}

#[tauri::command]
pub fn save_file_change_proposal(
    app: AppHandle,
    change: FileChangeProposalRecord,
) -> Result<(), String> {
    with_project_brain_transaction(app, |transaction| {
        upsert_file_change_proposal(transaction, &change)
    })
}

#[tauri::command]
pub fn save_validation_result(
    app: AppHandle,
    result: ValidationResultRecord,
) -> Result<(), String> {
    with_project_brain_transaction(app, |transaction| {
        upsert_validation_result(transaction, &result)
    })
}

#[tauri::command]
pub fn save_validation_plan(app: AppHandle, plan: ValidationPlanRecord) -> Result<(), String> {
    with_project_brain_transaction(app, |transaction| {
        upsert_validation_plan(transaction, &plan)
    })
}

#[tauri::command]
pub fn save_validation_plan_command(
    app: AppHandle,
    command: ValidationPlanCommandRecord,
) -> Result<(), String> {
    with_project_brain_transaction(app, |transaction| {
        upsert_validation_plan_command(transaction, &command)
    })
}

#[tauri::command]
pub fn load_validation_plan(
    app: AppHandle,
    plan_id: String,
) -> Result<Option<ValidationPlanRecord>, String> {
    let db_path = project_brain_db_path(&app)?;
    if !db_path.exists() {
        return Ok(None);
    }
    let connection = open_project_brain_connection(&db_path)?;
    ensure_project_brain_schema(&connection)?;
    read_validation_plan_by_id(&connection, &plan_id)
}

#[tauri::command]
pub fn load_active_validation_plan_by_run(
    app: AppHandle,
    run_id: String,
) -> Result<Option<ValidationPlanRecord>, String> {
    let db_path = project_brain_db_path(&app)?;
    if !db_path.exists() {
        return Ok(None);
    }
    let connection = open_project_brain_connection(&db_path)?;
    ensure_project_brain_schema(&connection)?;
    read_active_validation_plan_by_run(&connection, &run_id)
}

#[tauri::command]
pub fn load_validation_plan_commands(
    app: AppHandle,
    plan_id: String,
) -> Result<Vec<ValidationPlanCommandRecord>, String> {
    let db_path = project_brain_db_path(&app)?;
    if !db_path.exists() {
        return Ok(Vec::new());
    }
    let connection = open_project_brain_connection(&db_path)?;
    ensure_project_brain_schema(&connection)?;
    read_validation_plan_commands(&connection, &plan_id)
}

#[tauri::command]
pub fn save_model_artifact(app: AppHandle, artifact: ModelArtifactRecord) -> Result<(), String> {
    with_project_brain_transaction(app, |transaction| {
        upsert_model_artifact(transaction, &artifact)
    })
}

#[tauri::command]
pub fn load_project_index_snapshot(
    app: AppHandle,
    project_id: String,
    root_resolution_revision: String,
) -> Result<Option<RepoMapRecord>, String> {
    let db_path = project_brain_db_path(&app)?;
    if !db_path.exists() {
        return Ok(None);
    }
    let connection = open_project_brain_connection(&db_path)?;
    ensure_project_brain_schema(&connection)?;
    read_project_index_snapshot(&connection, &project_id, &root_resolution_revision)
}

#[tauri::command]
pub fn save_project_index_snapshot(app: AppHandle, repo_map: RepoMapRecord) -> Result<(), String> {
    with_project_brain_transaction(app, |transaction| {
        upsert_project_index_snapshot(transaction, &repo_map)
    })
}

#[tauri::command]
pub fn list_project_runs(
    app: AppHandle,
    project_id: String,
) -> Result<Vec<AgentRunRecord>, String> {
    let snapshot = load_project_brain(app)?;
    Ok(snapshot
        .agent_runs
        .into_iter()
        .filter(|run| run.project_id == project_id)
        .collect())
}

#[tauri::command]
pub fn get_agent_run(app: AppHandle, run_id: String) -> Result<Option<AgentRunRecord>, String> {
    let snapshot = load_project_brain(app)?;
    Ok(snapshot.agent_runs.into_iter().find(|run| run.id == run_id))
}

fn with_project_brain_transaction<F>(app: AppHandle, operation: F) -> Result<(), String>
where
    F: FnOnce(&rusqlite::Transaction<'_>) -> Result<(), String>,
{
    let db_path = project_brain_db_path(&app)?;
    let parent = db_path
        .parent()
        .ok_or_else(|| "Could not resolve Project Brain database directory.".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let mut connection = open_project_brain_connection(&db_path)?;
    ensure_project_brain_schema(&connection)?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    operation(&transaction)?;
    transaction.commit().map_err(|error| error.to_string())
}

fn chrono_like_now() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let duration = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    format!("{}", duration.as_millis())
}
