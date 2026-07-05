# CODEX WAVE 04A FINAL PACKAGED SMOKE MATRIX REPORT

## 0. Recommended engine and reasoning

Recommended Codex engine: Codex GPT 5.5  
Recommended reasoning: high  
Reason: Final Wave 4A closure depends on packaged evidence, H1 local-model memory gates, exact EXE identity, and regression gates.

## 1. Verdict

Verdict: **BLOCKED**.

Wave 4A is not closed. The final packaged matrix could not start truthfully because current H1 available RAM is below the smallest installed distinct chat-capable Ollama model required for the configured roles.

## 2. Source and EXE Identity

- Git commit: `NO_COMMIT_AVAILABLE`
- Working tree: uncommitted/untracked workspace; details recorded in `validation-logs/wave04a-final-packaged-matrix/git-status-short.txt`
- EXE path: `C:\Users\ADMIN\Documents\cluex\src-tauri\target\release\cluex.exe`
- EXE SHA256: `382D83993F1830E32D4929FA21E9E14E78E0C1A7A5B1E6C167FA438ECA1AB172`
- EXE metadata: `validation-logs/wave04a-final-packaged-matrix/exe-metadata.json`

## 3. Memory Gate Evidence

Initial memory sample:

- total RAM: `16253.98 MB`
- free RAM: `1361.38 MB`
- evidence: `validation-logs/wave04a-final-packaged-matrix/memory-before-packaged-matrix.json`

After wait/resample:

- total RAM: `16253.98 MB`
- free RAM: `1595.36 MB`
- evidence: `validation-logs/wave04a-final-packaged-matrix/memory-after-wait-packaged-matrix.json`

Ollama residency:

- no resident model was loaded
- evidence: `validation-logs/wave04a-final-packaged-matrix/ollama-ps-after-wait-packaged-matrix.txt`

## 4. Installed Model Evidence

Smallest installed distinct chat-capable model group:

- aliases: `deepseek-r1:1.5b`, `qwen2.5:1.5b`, `qwen2.5:3b`, `qwen2.5-coder:3b`, `qwen2.5-coder:7b`
- digest: `f72c60cabf6237b07f6e632b2c48d533cef25eda2efbd34bed21c5e9c01e6225`
- metadata size: `1929912626 bytes`
- estimated memory: `1841 MB`

The only smaller installed model is `nomic-embed-text:latest`, which is embedding-only and cannot be used for chat/planner/coder/reviewer role calls.

Evidence:

- `validation-logs/wave04a-final-packaged-matrix/ollama-tags-before-packaged-matrix.json`
- `validation-logs/wave04a-final-packaged-matrix/installed-model-summary.json`

## 5. Closure Gate Result

Wave 4A task gate:

- command: `node tools/check-task-gate.mjs wave04a-task-contract.json wave04a-acceptance-matrix.json`
- result: FAIL
- open cases: `W4A-12`, `W4A-14`, `W4A-15`, `W4A-23`, `W4A-24`, `W4A-25`
- evidence: `validation-logs/wave04a-final-packaged-matrix/wave04a-task-gate.log`

## 6. Required Matrix Scenarios

Not run due to the H1 memory stop condition:

- Packaged Benchmark A
- Mandatory packaged medium coding task
- Survival-shooter comparison
- Observed validation evidence closure
- Bounded repair closure
- Terminal checkpoint invariant packaged proof
- Normal pause/restart/resume packaged proof
- Forced termination recovery
- Durable no-replay proof
- Baseline-drift detection
- Control pack
- Wave 1/2/3 regression gates for this final matrix pass

## 7. Blocker

The current machine state does not satisfy the H1 gate:

`free RAM 1595.36 MB < smallest installed chat-capable model estimate 1841 MB`

No unrelated process or Ollama process was terminated. Downloading another smaller chat-capable model or changing the hardware/resource state requires a user decision, so the correct closure decision is **BLOCKED**.

## 8. Next Action

Free enough RAM for at least `1841 MB` available before starting the final packaged matrix, or explicitly approve installing a smaller chat-capable local model. Then rerun the same final packaged matrix against the current EXE hash or rebuild and restamp evidence if source changes.
