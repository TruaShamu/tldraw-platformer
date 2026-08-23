import type { Editor } from 'tldraw'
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
let currentEditor: Editor | null = null
const pending: { x: number, y: number }[] = []

function onPointerDown(e: PointerEvent) {
  if (!currentEditor) return
  // Ignore clicks on editor chrome and overlays; only the canvas plays.
  const target = e.target as HTMLElement | null
  if (!target?.closest('.tl-canvas')) return
  pending.push({ x: e.clientX, y: e.clientY })
}

/** Begin routing canvas clicks to the event bus. Called when a run starts. */
export function startPointerInput(editor: Editor) {
  currentEditor = editor
  pending.length = 0
  if (listening) return
  listening = true
  window.addEventListener('pointerdown', onPointerDown, true)
}

/** Stop routing clicks and drop anything unprocessed. */
export function stopPointerInput() {
  currentEditor = null
  pending.length = 0
  if (!listening) return
  listening = false
  window.removeEventListener('pointerdown', onPointerDown, true)
}

/**
 * Emits `shape_clicked` for each queued click that landed on a clickable
 * entity. Call once per simulation step, before rules are evaluated.
 */
export function runPointerSystem(editor: Editor) {
  if (pending.length === 0) return

  const clicks = pending.splice(0, pending.length)
  const entities = useECS.getState().entities
  const now = simNow()

  for (const click of clicks) {
    const point = editor.screenToPage({ x: click.x, y: click.y })

    // Topmost first, so a shape stacked above another wins the click.
    const shapes = editor.getCurrentPageShapes()
    for (let i = shapes.length - 1; i >= 0; i--) {
      const shape = shapes[i]
      const clickable = entities[shape.id]?.clickable
      if (!clickable || !clickable.enabled) continue

      const bounds = editor.getShapePageBounds(shape.id)
      if (!bounds?.containsPoint(point)) continue

      // `lastClick: 0` is the never-clicked sentinel. On the wall clock any
      // real timestamp dwarfed the cooldown so this fell out for free; on the
      // simulation clock 0 is the start of the run, and without this a shape
      // with a cooldown would refuse its very first click.
      const clicked = clickable.lastClick !== 0
      if (clicked && clickable.cooldown > 0 && now - clickable.lastClick < clickable.cooldown) break

      clickable.lastClick = now
      emit('shape_clicked', {
        shapeId: shape.id,
        action: clickable.action ?? '',
        x: point.x,
        y: point.y,
      })
      break // one shape per click
    }
  }
}
