# Resource Lifecycle Policy

Rendering this material is GPU-intensive. An earlier development session left
headless verification browsers, several dev servers, and a respawning supervisor
holding the GPU long after the work had finished. This policy exists so that
cannot happen again. It applies to every verification script and every
contributor.

## Lease limits

| Resource | Limit |
| --- | --- |
| Project-owned verification browser sessions | **1** (one root process + its normal child processes) |
| Actively rendering MATTER tabs | **1** |
| MATTER dev / preview servers | **1** |
| GPU-intensive benchmarks running at once | **1** |
| Rendering verification workers at once | **1** |
| Browser profiles | **1** temporary Playwright profile owned by the current batch |
| Forbidden | duplicate profiles, respawn supervisors, background rendering after a batch |

Independent *non-rendering* work — reading code, review, documentation — may run
alongside a verification batch.

## Rules

1. **One lease at a time.** Use the repository scripts for browser verification and the package commands to serve MATTER. They acquire the same lease. The process that started a batch owns its verification.
2. **Close on batch end.** The verification runner starts one preview and opens a single browser with a temporary profile. It closes both before releasing the lease. Render cases sequentially, closing each tab before opening the next.
3. **Servers.** The main preview uses `http://127.0.0.1:4199`. Stop a manually started preview before running an automated batch. The runner checks the known preview and development ports before starting its own server.
4. **No supervisors.** Never leave a process that can relaunch a terminated task. Kill any watcher when a worker is abandoned.
5. **Ownership-verified termination only.** Match on command line + profile path + port. Never kill by process name alone. Never touch unrelated browsers, editors, or other projects.
6. **Bounded waits.** Use process notifications or short polls, not long fixed sleeps. Timeouts: navigation 30 s, capture 60 s, perf sample 30–60 s, stress ≤ 120 s.
7. **Error-path cleanup.** The runner closes the browser by its Playwright owner handle and the server by its Vite handle. Handled cancellation and timeouts enter the same cleanup path.
8. **Final teardown is a release-blocking gate.** Confirm the lease is free and no browser or verification server remains. A separately requested final preview may run on 4199 under its own lease.

## Inspecting the lease

Run `npm run lease:status` to get the live owner PID and task, or `FREE`. The
endpoint is keyed by the resolved Git common directory so linked worktrees
contend for the same lease. It is a named pipe on Windows and a deterministic
loopback listener elsewhere. The listener binds atomically. Release requires the
in-process owner token. A dead owner drops the listener via the operating system,
with no stale PID file to remove. An unexpected listener at the address blocks
acquisition.

This mechanism coordinates the repository entry points. Direct browser or Vite
launches, unmanaged scripts on other checkouts, and an external process surviving
a forced termination require separate process inspection. Never terminate a
process solely because a known port is occupied.

With a production build already present, the verification suites run the managed
capture and write a new evidence directory. Run `npm run build` from the
intended checkout immediately beforehand.
