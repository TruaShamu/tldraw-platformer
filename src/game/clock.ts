// ──────────────────────────────────────────────
// Simulation clock
//
// One monotonic clock for everything time-dependent: timer rules, the `time`
// expression variable, and click cooldowns.
//
// It advances by exactly one fixed step per simulation step rather than
// reading `Date.now()`, which buys three things wall-clock cannot:
//
//   • determinism — the same inputs produce the same run on any machine,
//     at any frame rate, so a replay is reproducible.
//   • pausability — a stopped game genuinely stops. Wall-clock keeps running
//     while nothing is stepping, so time-based rules see a jump on resume.
//   • honesty — it never claims more time passed than was actually simulated.
//
// The last point matters most. `GameUI` deliberately caps how many steps a
// single frame may run, so after a stall the simulation is *behind* wall time.
// A timer reading `Date.now()` would believe the missed seconds happened even
// though nothing simulated them.
// ──────────────────────────────────────────────

let _simMs = 0

/** Milliseconds of simulated time since the run began. */
export function simNow(): number {
  return _simMs
}

/** Advance one simulation step. Called by the game loop, once per fixed step. */
export function advanceClock(dtSeconds: number) {
  _simMs += dtSeconds * 1000
}

/** Rewind to zero. Called when a run starts. */
export function resetClock() {
  _simMs = 0
}
