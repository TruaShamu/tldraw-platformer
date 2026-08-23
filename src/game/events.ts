// ──────────────────────────────────────────────
// Event Bus
//
// A frame-scoped message queue. Any system emits a named event with
// an optional payload; rules listen with when: { type: 'on_event' }.
//
// The queue is drained at the end of every frame, so an event is
// visible for exactly one frame. This keeps rule evaluation order
// independent — every listener sees every event fired that frame,
// no matter which rule is checked first.
//
// Genre packs emit their own vocabulary through this one channel
// rather than adding a WhenType and a checkWhen branch each time.
// ──────────────────────────────────────────────

export type EventPayload = Record<string, number | string | boolean>

export interface GameEvent {
  name: string
  payload: EventPayload
}

// Events fired during the current frame.
let _queue: GameEvent[] = []

// Events fired during the PREVIOUS frame, plus the current one.
// Systems run before rules within a frame, so a system emitting at
// step N must still be visible to rules at step N. We therefore read
// from the live queue and clear only after all rules have run.

/** Fire an event. Visible to every rule evaluated this frame. */
export function emit(name: string, payload: EventPayload = {}) {
  if (!name) return
  _queue.push({ name, payload })
}

/** All events fired this frame. */
export function getEvents(): GameEvent[] {
  return _queue
}

/** The first event with this name, or undefined. */
export function findEvent(name: string): GameEvent | undefined {
  for (const e of _queue) if (e.name === name) return e
  return undefined
}

/**
 * Every event with this name fired this frame.
 *
 * A rule listening for an event fires once per matching event, not once per
 * step: several clicks can drain into a single simulation step when frames are
 * slow, and collapsing them would silently swallow player input.
 */
export function findEvents(name: string): GameEvent[] {
  return _queue.filter((e) => e.name === name)
}

/** True when an event with this name fired this frame. */
export function hasEvent(name: string): boolean {
  return findEvent(name) !== undefined
}

/** Drop every queued event. Called once per frame after rules run. */
export function clearEvents() {
  if (_queue.length > 0) _queue = []
}

/** Reset the bus. Called when play starts. */
export function resetEvents() {
  _queue = []
  _recentNames.clear()
}

// ──────────────────────────────────────────────
// Name discovery (for the editor UI and the agent)
//
// Rules can listen for events that no system declares up front, so we
// remember which names have actually been seen. The editor offers
// these as suggestions instead of a fixed dropdown.
// ──────────────────────────────────────────────

const _recentNames = new Set<string>()

export function noteEventName(name: string) {
  if (name) _recentNames.add(name)
}

export function getKnownEventNames(): string[] {
  return [..._recentNames].sort()
}

// Events the built-in packs emit. Shown as suggestions alongside any
// custom names the author has invented.
export const CORE_EVENT_NAMES = [
  'game_start',
  'player_died',
  'player_respawn',
  'collected',
  'score_changed',
  'shape_clicked',
  'vn_scene_entered',
  'vn_line_shown',
  'vn_choice_picked',
  'vn_finished',
]

for (const n of CORE_EVENT_NAMES) _recentNames.add(n)
