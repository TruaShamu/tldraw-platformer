import type { SceneView } from './sceneView'
import { useECS } from './ecs'
import { emit } from './events'
import { simNow } from './clock'

// ──────────────────────────────────────────────
// Pointer input
//
// Turns clicks on the canvas into `shape_clicked` events. Deliberately does not
// add a WhenType: the event bus is the extension point, so a rule listens with
// `on_event: shape_clicked` and narrows with an IF on `event.shapeId` or
// `event.action`. That keeps the WHEN/IF/DO grammar closed.
//
// Clicks are queued on arrival and drained on the simulation step, so a click
// is observed at a deterministic point in the frame rather than mid-step.
// ──────────────────────────────────────────────

let listening = false
let currentView: SceneView | null = null
const pending: { x: number, y: number }[] = []

/**
 * Pointer input is the one system that needs a host beyond the scene view.
 * A headless runtime (a test, or an exported game running server-side) has no
 * DOM to listen to, and must still be able to start a run — so the listener is
 * simply not attached rather than the run failing.
 */
function hasPointerHost(): boolean {
  return typeof window !== 'undefined'
}

function onPointerDown(e: PointerEvent) {
  if (!currentView) return
  // Ignore clicks on editor chrome and overlays; only the canvas plays.
  const target = e.target as HTMLElement | null
  if (!target?.closest('.tl-canvas')) return
  pending.push({ x: e.clientX, y: e.clientY })
}

/** Begin routing canvas clicks to the event bus. Called when a run starts. */
export function startPointerInput(view: SceneView) {
  currentView = view
  pending.length = 0
  if (listening || !hasPointerHost()) return
  listening = true
  window.addEventListener('pointerdown', onPointerDown, true)
}

/** Stop routing clicks and drop anything unprocessed. */
export function stopPointerInput() {
  currentView = null
  pending.length = 0
  if (!listening || !hasPointerHost()) return
  listening = false
  window.removeEventListener('pointerdown', onPointerDown, true)
}

/**
 * Emits `shape_clicked` for each queued click that landed on a clickable
 * entity. Call once per simulation step, before rules are evaluated.
 */
export function runPointerSystem(view: SceneView) {
  if (pending.length === 0) return

  const clicks = pending.splice(0, pending.length)
  const entities = useECS.getState().entities
  const now = simNow()

  for (const click of clicks) {
    const point = view.screenToWorld({ x: click.x, y: click.y })

    // `hitTest` returns topmost first, so a shape stacked above another wins.
    for (const id of view.hitTest(point)) {
      const clickable = entities[id]?.clickable
      if (!clickable || !clickable.enabled) continue

      // `lastClick: 0` is the never-clicked sentinel. On the wall clock any
      // real timestamp dwarfed the cooldown so this fell out for free; on the
      // simulation clock 0 is the start of the run, and without this a shape
      // with a cooldown would refuse its very first click.
      const clicked = clickable.lastClick !== 0
      if (clicked && clickable.cooldown > 0 && now - clickable.lastClick < clickable.cooldown) break

      clickable.lastClick = now
      emit('shape_clicked', {
        shapeId: id,
        action: clickable.action ?? '',
        x: point.x,
        y: point.y,
      })
      break // one shape per click
    }
  }
}
