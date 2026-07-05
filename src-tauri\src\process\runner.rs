use std::process::Command;

#[cfg(test)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedCommand {
    pub executable: String,
    pub argv: Vec<String>,
}

#[cfg(test)]
pub fn command_runner(command: &str) -> Result<Command, String> {
    let parsed = parse_command(command)?;
    command_runner_from_parts(&parsed.executable, &parsed.argv)
}

pub fn command_runner_from_parts(executable: &str, argv: &[String]) -> Result<Command, String> {
    if executable.trim().is_empty() || executable.contains('\\') || executable.contains('/') {
        return Err("Blocked: executable must be a program name, not a path.".to_string());
    }
    let mut runner = Command::new(resolve_program(executable));
    runner.args(argv);
    Ok(runner)
}

#[cfg(test)]
pub fn parse_command(command: &str) -> Result<ParsedCommand, String> {
    let argv = parse_command_argv(command)?;
    let executable = argv
        .first()
        .ok_or_else(|| "Blocked: command is empty.".to_string())?
        .to_string();
    if executable.contains('\\') || executable.contains('/') {
        return Err("Blocked: executable must be a program name, not a path.".to_string());
    }
    Ok(ParsedCommand {
        executable,
        argv: argv.into_iter().skip(1).collect(),
    })
}

#[cfg(test)]
pub fn parse_command_argv(command: &str) -> Result<Vec<String>, String> {
    let normalized = command.trim();
    let mut parts = normalized.split_whitespace();
    let program = parts
        .next()
        .ok_or_else(|| "Blocked: command is empty.".to_string())?;
    let args: Vec<String> = std::iter::once(program)
        .chain(parts)
        .map(|part| part.to_string())
        .collect();
    Ok(args)
}

fn resolve_program(program: &str) -> &str {
    #[cfg(target_os = "windows")]
    {
        if program == "npm" {
            return "npm.cmd";
        }
    }

    program
}

pub fn truncate_output(bytes: &[u8], max_output_bytes: usize) -> (String, bool) {
    let output = String::from_utf8_lossy(bytes);
    if output.len() <= max_output_bytes {
        return (output.to_string(), false);
    }

    let mut end = 0;
    for (index, _) in output.char_indices() {
        if index > max_output_bytes {
            break;
        }
        end = index;
    }

    (
        format!(
            "{}\n[Cluex truncated command output to {} bytes.]",
            &output[..end],
            max_output_bytes
        ),
        true,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_argv_runner_for_allowlisted_command() {
        let runner = command_runner("npm test").expect("runner");
        let program = runner.get_program().to_string_lossy().to_lowercase();
        assert!(program == "npm" || program == "npm.cmd");
        let args: Vec<String> = runner
            .get_args()
            .map(|arg| arg.to_string_lossy().to_string())
            .collect();
        assert_eq!(args, vec!["test"]);
    }

    #[test]
    fn parses_structured_command_contract() {
        let parsed = parse_command("npm run build").expect("parsed");
        assert_eq!(parsed.executable, "npm");
        assert_eq!(parsed.argv, vec!["run", "build"]);
    }

    #[test]
    fn command_runner_preserves_case_sensitive_args() {
        let runner = command_runner("npm run Build:Prod").expect("runner");
        let args: Vec<String> = runner
            .get_args()
            .map(|arg| arg.to_string_lossy().to_string())
            .collect();
        assert_eq!(args, vec!["run", "Build:Prod"]);
    }

    #[test]
    fn parses_npm_run_script_without_lowercasing() {
        assert_eq!(
            parse_command_argv("npm run Build:Prod").expect("argv"),
            vec!["npm", "run", "Build:Prod"]
        );
    }

    #[test]
    fn parses_node_script_path_without_lowercasing() {
        assert_eq!(
            parse_command_argv("node ./scripts/MyScript.js").expect("argv"),
            vec!["node", "./scripts/MyScript.js"]
        );
    }

    #[test]
    fn reports_truncated_output() {
        let max_output_bytes = 128usize;
        let bytes = vec![b'a'; max_output_bytes + 16];
        let (output, truncated) = truncate_output(&bytes, max_output_bytes);
        assert!(truncated);
        assert!(output.contains("Cluex truncated command output"));
    }
}
