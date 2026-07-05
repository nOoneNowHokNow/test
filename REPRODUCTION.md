# Wave 4A Autonomous Workflow Reproduction

## Source identity

See `SOURCE_IDENTITY.txt`.

Latest tested EXE SHA256:

F7300A56428468690CFD317E5E196D41CCDF3582FAA47F458B44DC89C3DCAF29

## Confirmed runtime state

After starting the first Benchmark A leaf and waiting approximately
240 seconds:

- AgentRun.status = running
- payload.status = running
- activeModelJobCount = 1
- runningLeaves = 1
- toolActions = 0
- toolResults = 0

## Control result

The direct packaged native Ollama timeout test passed:

- terminal reason: total_timeout
- duration: approximately 5.3 seconds

## Interpretation

The native timeout path terminates, but the Autonomous workflow does not
consume or persist the terminal outcome.

## Reproduction

1. Launch the packaged EXE.
2. Open the controlled Benchmark A project.
3. Start the Autonomous run.
4. Allow the first model leaf to execute.
5. Wait beyond the configured workflow timeout.
6. Inspect durable AgentRun, payload, leaf, request and job-count state.
7. Observe that the run remains active and no tool action was created.

## Diagnostic objective

Find the first production layer where the native/provider terminal result
fails to reach the Autonomous workflow finalizer.