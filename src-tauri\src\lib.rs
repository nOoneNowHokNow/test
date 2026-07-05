mod commands;
mod config;
mod db;
mod process;
mod security;
mod types;

use commands::files::{
    create_project_directory, get_cluex_tool_root, list_project_files, read_text_file,
    write_project_template_files, write_text_file,
};
use commands::local_model::{
    local_model_chat_completion, local_model_health_check, ollama_cancel_request,
    ollama_health_check, ollama_list_models, ollama_stream_chat,
};
use commands::project_brain::{
    export_project_brain_to_sqlite, get_agent_run, init_project_brain_storage,
    inspect_project_brain_sqlite, list_project_runs, load_active_validation_plan_by_run,
    load_project_brain, load_project_brain_sqlite_snapshot, load_project_index_snapshot,
    load_validation_plan, load_validation_plan_commands, project_brain_sqlite_summary,
    project_brain_storage_status, recover_validation_plans_on_startup, save_agent_run,
    save_file_change_proposal, save_model_artifact, save_project_brain_snapshot,
    save_project_index_snapshot, save_run_audit_event, save_tool_action_proposal,
    save_tool_execution_result, save_validation_plan, save_validation_plan_command,
    save_validation_result,
};
use commands::project_commands::run_project_command;
use security::command_guard::{classify_command_policy, validate_tool_action_inner};
use types::{BackendStatus, ToolActionInput, ToolValidationResult};

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemResourceSnapshot {
    available_memory_bytes: u64,
    captured_at_unix_ms: u128,
    source: String,
    total_memory_bytes: u64,
}

#[tauri::command]
fn backend_status() -> BackendStatus {
    BackendStatus {
        local_only: true,
        backend_ready: true,
        tool_execution_enabled: true,
        max_auto_fix_attempts: 3,
    }
}

#[tauri::command]
fn system_resource_snapshot() -> Result<SystemResourceSnapshot, String> {
    read_system_resource_snapshot()
}

#[cfg(windows)]
fn read_system_resource_snapshot() -> Result<SystemResourceSnapshot, String> {
    #[repr(C)]
    #[derive(Debug, Default)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }

    extern "system" {
        fn GlobalMemoryStatusEx(buffer: *mut MemoryStatusEx) -> i32;
    }

    let mut status = MemoryStatusEx {
        dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
        ..MemoryStatusEx::default()
    };
    let ok = unsafe { GlobalMemoryStatusEx(&mut status as *mut MemoryStatusEx) };
    if ok == 0 {
        return Err("Could not read Windows memory status.".to_string());
    }

    Ok(SystemResourceSnapshot {
        available_memory_bytes: status.ull_avail_phys,
        captured_at_unix_ms: current_unix_ms(),
        source: "windows-global-memory-status-ex".to_string(),
        total_memory_bytes: status.ull_total_phys,
    })
}

#[cfg(not(windows))]
fn read_system_resource_snapshot() -> Result<SystemResourceSnapshot, String> {
    Err("Native memory snapshot is only implemented for Windows.".to_string())
}

fn current_unix_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

#[tauri::command]
fn task02_smoke_hooks_status() -> bool {
    std::env::var("CLUEX_TASK02_SMOKE_HOOKS")
        .map(|value| value == "1")
        .unwrap_or(false)
}

#[tauri::command]
fn validate_tool_action(input: ToolActionInput) -> ToolValidationResult {
    let command_policy = input.command.as_deref().map(classify_command_policy);
    match validate_tool_action_inner(&input) {
        Ok(message) => ToolValidationResult {
            allowed: true,
            blocked: false,
            message,
            command_policy,
        },
        Err(message) => ToolValidationResult {
            allowed: false,
            blocked: true,
            message,
            command_policy,
        },
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            backend_status,
            system_resource_snapshot,
            task02_smoke_hooks_status,
            validate_tool_action,
            list_project_files,
            get_cluex_tool_root,
            read_text_file,
            write_text_file,
            create_project_directory,
            write_project_template_files,
            local_model_health_check,
            local_model_chat_completion,
            ollama_health_check,
            ollama_list_models,
            ollama_stream_chat,
            ollama_cancel_request,
            run_project_command,
            project_brain_storage_status,
            init_project_brain_storage,
            project_brain_sqlite_summary,
            export_project_brain_to_sqlite,
            load_project_brain,
            recover_validation_plans_on_startup,
            save_project_brain_snapshot,
            save_agent_run,
            save_tool_action_proposal,
            save_tool_execution_result,
            save_run_audit_event,
            save_file_change_proposal,
            save_validation_plan,
            save_validation_plan_command,
            load_validation_plan,
            load_active_validation_plan_by_run,
            load_validation_plan_commands,
            save_validation_result,
            save_model_artifact,
            load_project_index_snapshot,
            save_project_index_snapshot,
            list_project_runs,
            get_agent_run,
            inspect_project_brain_sqlite,
            load_project_brain_sqlite_snapshot
        ])
        .run(tauri::generate_context!())
        .expect("error while running Cluex");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn system_resource_snapshot_reads_windows_memory() {
        let snapshot = read_system_resource_snapshot().expect("memory snapshot");

        assert!(snapshot.total_memory_bytes > 0);
        assert!(snapshot.available_memory_bytes > 0);
        assert!(snapshot.available_memory_bytes <= snapshot.total_memory_bytes);
        assert_eq!(snapshot.source, "windows-global-memory-status-ex");
    }
}
