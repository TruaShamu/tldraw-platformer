import type { Editor, TLPageId } from 'tldraw'
import { toRichText, renderPlaintextFromRichText } from 'tldraw'
import type { TriggerRule, IfClause, ActionClause } from './triggers'
import { useTriggerStore, ruleAppliesToScene } from './triggers'
import { useECS, COMPONENT_DEFAULTS } from './ecs'
import { usePrefabStore } from './prefabs'
import { playSound, isSoundName } from './sounds'
import { getActiveCollisions } from './physicsWorld'
import { startVN as vnStartVN, jumpToScene as vnJumpToScene } from './vnSystem'
import {
  evaluateCondition as evalExpr, evaluateNumber, evaluate, interpolate,
} from './expression'
import { gameContext, resetExpressionClock, setExpressionEditor, setCurrentEvent } from './evalContext'
import { requestSceneChange, requestStopRun } from './runLifecycle'
import { simNow } from './clock'
import {
  CORE_EVENT_NAMES, emit, findEvent, findEvents, hasEvent, clearEvents, resetEvents, noteEventName,
} from './events'
import type { EventPayload, GameEvent } from './events'

// ──────────────────────────────────────────────
// Trigger System — evaluates rules each frame
// ──────────────────────────────────────────────

// VN signals are now ordinary events. These wrappers are kept so
// vnSystem does not need to know about the bus, and so older saved
// projects using on_enter_scene / on_line_shown / on_choice still run.
export function signalVNEnterScene(sceneId: string) {
  emit('vn_scene_entered', { sceneId })
}
export function signalVNLineShown(sceneId: string, lineIndex: number) {
  emit('vn_line_shown', { sceneId, lineIndex })
}
export function signalVNChoicePicked(label: string) {
  emit('vn_choice_picked', { label })
}

// Track which shape IDs the player is touching this frame
function getPlayerTouchSet(): Set<string> {
  const entities = useECS.getState().entities
  const touchSet = new Set<string>()

  // Find player entity
  let playerId: string | null = null
  for (const [id, c] of Object.entries(entities)) {
    if (c.input) { playerId = id; break }
  }
  if (!playerId) return touchSet

  // Use physics collision data — stored as "idA:idB" strings
  const collisions = getActiveCollisions()
  for (const pair of collisions) {
    const [a, b] = pair.split(':')
    if (a === playerId) touchSet.add(b)
    if (b === playerId) touchSet.add(a)
  }

  return touchSet
}

function getPlayerId(): string | null {
  const entities = useECS.getState().entities
  for (const [id, c] of Object.entries(entities)) {
    if (c.input) return id
  }
  return null
}

// ── Condition evaluator ──

function evaluateClause(cond: IfClause): boolean {
  const store = useTriggerStore.getState()
  const actual = store.gameVars[cond.variable]
  if (actual === undefined) return false

  const expected = cond.value
  switch (cond.op) {
    case '==': return actual == expected
    case '!=': return actual != expected
    case '>=': return Number(actual) >= Number(expected)
    case '<=': return Number(actual) <= Number(expected)
    case '>':  return Number(actual) > Number(expected)
    case '<':  return Number(actual) < Number(expected)
    default: return false
  }
}

/** Reports a bad expression once per rule so the console is not flooded. */
const _reportedErrors = new Set<string>()

function reportExprError(ruleName: string, message: string) {
  const key = `${ruleName}:${message}`
  if (_reportedErrors.has(key)) return
  _reportedErrors.add(key)
  console.warn(`[trigger] Rule "${ruleName}" has a bad condition — ${message}`)
}

function allConditionsMet(rule: TriggerRule): boolean {
  // Legacy structured clauses (AND)
  if (rule.conditions.length > 0 && !rule.conditions.every(evaluateClause)) return false

  // Free-form expression. A broken expression is false, never true.
  return evalExpr(rule.expression, gameContext, (msg) => reportExprError(rule.name, msg))
}

// ── WHEN evaluator ──

function checkWhen(rule: TriggerRule, touchSet: Set<string>, now: number): boolean {
  const w = rule.when
  const ecsStore = useECS.getState()

  switch (w.type) {
    case 'player_touches':
      return w.targetId != null && touchSet.has(w.targetId)

    case 'all_collected': {
      const entities = ecsStore.entities
      const remaining = Object.entries(entities).filter(([_, c]) => c.collectible)
      return remaining.length === 0
    }

    case 'timer':
      // Handled by timerOccurrences, which can owe several ticks at once.
      return false

    case 'timer_once': {
      const delay = (w.delay ?? 3) * 1000
      const last = rule._lastFire ?? 0
      return !rule._fired && last === 0 ? false : now - last >= delay
    }

    case 'game_start':
      return !rule._fired

    case 'player_dies':
      return ecsStore.playerDead

    case 'score_reached':
      return ecsStore.score >= (w.threshold ?? 10)

    case 'var_changed':
      // Fires every frame a var exists — pair with IF conditions
      return true

    case 'on_event':
      return w.eventName != null && hasEvent(w.eventName)

    // ── Legacy VN types, kept so older projects still run ──
    case 'on_enter_scene': {
      const e = findEvent('vn_scene_entered')
      return e != null && w.targetId != null && e.payload.sceneId === w.targetId
    }

    case 'on_line_shown': {
      const e = findEvent('vn_line_shown')
      return e != null && w.targetId != null && e.payload.sceneId === w.targetId &&
        (w.lineIndex === undefined || e.payload.lineIndex === w.lineIndex)
    }

    case 'on_choice': {
      const e = findEvent('vn_choice_picked')
      return e != null && w.choiceLabel != null && e.payload.label === w.choiceLabel
    }

    default:
      return false
  }
}

// ── Action executor ──

function executeAction(action: ActionClause, editor: Editor) {
  const trigStore = useTriggerStore.getState()
  const ecsStore = useECS.getState()

  switch (action.type) {
    case 'destroy': {
      if (!action.targetId) break
      const shape = editor.getShape(action.targetId as any)
      if (shape) {
        editor.deleteShape(shape.id)
        ecsStore.removeEntity(action.targetId)
      }
      break
    }

    case 'spawn_prefab': {
      if (!action.prefabId) break
      const prefab = usePrefabStore.getState().prefabs.find((p) => p.id === action.prefabId)
      if (!prefab) break
      const x = action.spawnX ?? 400
      const y = action.spawnY ?? 200

      // Create shape using same logic as PrefabPalette
      if (prefab.shape.type === 'player') {
        editor.createShape({ type: prefab.shape.type as any, x, y })
      } else if (prefab.shape.type === 'collectible') {
        editor.createShape({ type: prefab.shape.type as any, x, y })
      } else {
        editor.createShape({
          type: 'geo',
          x, y,
          props: {
            w: prefab.shape.w, h: prefab.shape.h,
            color: prefab.shape.color as any,
            fill: (prefab.shape.fill ?? 'solid') as any,
            geo: (prefab.shape.geo ?? 'rectangle') as any,
          },
        })
      }

      // Register components from prefab
      const shapes = editor.getCurrentPageShapes()
      const newShape = shapes[shapes.length - 1]
      if (newShape && prefab.components) {
        const comps = JSON.parse(JSON.stringify(prefab.components))
        if (comps.patrol) {
          const dx = x - (comps.patrol.ax ?? 0)
          const dy = y - (comps.patrol.ay ?? 0)
          comps.patrol.ax = x
          comps.patrol.ay = y
          comps.patrol.bx = (comps.patrol.bx ?? x) + dx
          comps.patrol.by = (comps.patrol.by ?? y) + dy
        }
        ecsStore.setComponents(newShape.id, comps)
      }
      break
    }

    case 'set_var': {
      if (!action.variable) break
      if (action.valueExpr && action.valueExpr.trim()) {
        const { value, error } = evaluate(action.valueExpr, gameContext)
        if (error) {
          console.warn(`[trigger] set_var "${action.variable}" — ${error}`)
          break
        }
        trigStore.setVar(action.variable, value ?? 0)
      } else {
        trigStore.setVar(action.variable, action.value ?? true)
      }
      break
    }

    case 'show_text': {
      const playerId = getPlayerId()
      const shape = playerId ? editor.getShape(playerId as any) : null
      const x = shape?.x ?? 200
      const y = (shape?.y ?? 200) - 60
      trigStore.addFloatingText(interpolate(action.text ?? '', gameContext), x, y, 2500)
      break
    }

    case 'teleport_player': {
      if (!action.targetId) break
      const playerId = getPlayerId()
      if (!playerId) break
      const target = editor.getShape(action.targetId as any)
      if (!target) break
      editor.updateShape({
        id: playerId as any,
        type: editor.getShape(playerId as any)!.type,
        x: target.x,
        y: target.y,
      })
      break
    }

    case 'kill_player': {
      ecsStore.setPlayerDead(true)
      break
    }

    case 'stop_game': {
      requestStopRun()
      break
    }

    case 'goto_scene': {
      if (!action.pageId) break
      // Deferred: applied by the game loop at a simulation step boundary, so
      // systems never run against a new page's shapes mid-frame.
      requestSceneChange(action.pageId as TLPageId)
      break
    }

    case 'set_text': {
      if (!action.targetId) break
      const shape = editor.getShape(action.targetId as any)
      if (!shape) break

      const text = interpolate(action.text ?? '', gameContext)
      const props = shape.props as Record<string, unknown>

      // Rewriting only when the text actually differs keeps this out of the
      // undo/redo history and off the render path on the vast majority of
      // frames — this action is expected to run every frame from a
      // var_changed rule.
      // The shape type is a union here, so the props payload cannot be narrowed
      // to a single shape's props. The runtime checks above guarantee the shape
      // actually has the field being written.
      if (typeof props.richText !== 'undefined') {
        if (renderPlaintextFromRichText(editor, props.richText as never) === text) break
        editor.updateShape({ id: shape.id, type: shape.type, props: { richText: toRichText(text) } } as any)
      } else if (typeof props.text === 'string') {
        if (props.text === text) break
        editor.updateShape({ id: shape.id, type: shape.type, props: { text } } as any)
      }
      break
    }

    case 'add_score': {
      const amount = action.amountExpr && action.amountExpr.trim()
        ? evaluateNumber(action.amountExpr, gameContext, action.amount ?? 1)
        : (action.amount ?? 1)
      ecsStore.setScore(ecsStore.score + amount)
      break
    }

    case 'play_sound': {
      const name = String(action.value ?? 'collect')
      if (isSoundName(name)) playSound(name)
      break
    }

    case 'set_component': {
      if (!action.targetId || !action.componentName) break
      const existing = ecsStore.entities[action.targetId] ?? {}
      const defaults = (COMPONENT_DEFAULTS as any)[action.componentName]
      if (defaults) {
        ecsStore.setComponents(action.targetId, {
          ...existing,
          [action.componentName]: defaults(),
        })
      }
      break
    }

    case 'emit': {
      if (!action.eventName) break
      const payload: EventPayload = {}
      if (action.eventPayload) {
        for (const [key, expr] of Object.entries(action.eventPayload)) {
          const { value, error } = evaluate(expr, gameContext)
          if (error) {
            console.warn(`[trigger] emit "${action.eventName}" field "${key}" — ${error}`)
            continue
          }
          if (value !== undefined) payload[key] = value
        }
      }
      noteEventName(action.eventName)
      emit(action.eventName, payload)
      break
    }

    case 'start_vn': {
      vnStartVN(editor)
      break
    }

    case 'goto_vn_scene': {
      if (!action.targetId) break
      vnJumpToScene(action.targetId)
      break
    }
  }
}

// ──────────────────────────────────────────────
// Main trigger system — call each frame
// ──────────────────────────────────────────────

let _triggerInitTime = 0

/**
 * Work common to entering a run and entering a scene: the event bus, the
 * expression clock, error de-duplication, and timer baselines. Deliberately
 * touches no run-scoped state (gameVars, `_fired`).
 */
function resetTriggerRuntimeCore(editor?: Editor | null) {
  _triggerInitTime = simNow()
  _reportedErrors.clear()
  resetExpressionClock()
  resetEvents()
  for (const name of CORE_EVENT_NAMES) noteEventName(name)
  setCurrentEvent(null)
  if (editor !== undefined) setExpressionEditor(editor)

  const store = useTriggerStore.getState()
  for (const rule of store.rules) {
    // Remember author-invented event names so the editor can suggest them.
    if (rule.when.type === 'on_event' && rule.when.eventName) {
      noteEventName(rule.when.eventName)
    }
    for (const a of rule.actions) {
      if (a.type === 'emit' && a.eventName) noteEventName(a.eventName)
    }
    if (rule.when.type === 'timer_once' || rule.when.type === 'timer') {
      store.updateRule(rule.id, { _lastFire: _triggerInitTime })
    }
  }
}

/** Run-scoped reset — also clears gameVars and once-per-run latches. */
export function resetTriggerSystemRuntime(editor?: Editor | null) {
  useTriggerStore.getState().resetRuntime()
  resetTriggerRuntimeCore(editor)
}

/**
 * Scene-scoped reset. Rebuilds the event bus and timer baselines for the new
 * scene while preserving gameVars, so state authored in one scene is readable
 * from the next.
 */
export function resetTriggerSystemForScene(editor?: Editor | null) {
  useTriggerStore.getState().clearTransientState()
  resetTriggerRuntimeCore(editor)
}


export function initTriggerSystem(editor?: Editor) {
  resetTriggerSystemRuntime(editor)
  emit('game_start')
}

export function runTriggerSystem(editor: Editor) {
  const store = useTriggerStore.getState()
  const now = simNow()
  const touchSet = getPlayerTouchSet()
  const currentPageId = editor.getCurrentPageId()

  // Clean up expired floating texts
  store.clearExpiredTexts()

  for (const rule of store.rules) {
    if (!rule.enabled) continue
    // Scene-scoped rules are inert outside their own scene. Without this a
    // mixed-genre project evaluates every rule in every scene, so one genre's
    // rules fire while another genre's scene is playing.
    if (!ruleAppliesToScene(rule, currentPageId)) continue
    if (rule.once && rule._fired) continue

    // Both timers and events are queues rather than edges: a timer can owe
    // several ticks after a slow frame, and several matching events can land
    // in one step. Each produces a list of occurrences so neither is collapsed.
    let occurrences: ({ name: string; payload: Record<any, any> } | null)[]
    let nextLastFire = now

    if (rule.when.type === 'timer') {
      const timer = timerOccurrences(rule, now)
      if (timer.count === 0) continue
      occurrences = new Array(timer.count).fill(null)
      nextLastFire = timer.nextLastFire
    } else {
      // Check WHEN
      if (!checkWhen(rule, touchSet, now)) continue
      occurrences = eventsMatching(rule)
    }

    let fired = false
    for (const event of occurrences) {
      // Expose the matching event's payload as "event.*" while this
      // rule's condition and actions run.
      setCurrentEvent(event)

      // Check IF conditions
      if (!allConditionsMet(rule)) {
        setCurrentEvent(null)
        continue
      }

      // Fire! Execute all actions
      for (const action of rule.actions) {
        executeAction(action, editor)
      }
      setCurrentEvent(null)
      fired = true

      // A once-per-run rule must not fire again for the remaining events.
      if (rule.once) break
    }

    // A timer tick whose IF condition declined has still *elapsed*. Advance the
    // schedule anyway, or the backlog dumps all at once the moment the
    // condition turns true — buy your first generator and get paid for every
    // second since the run began.
    const isTimer = rule.when.type === 'timer'
    if (!fired && !isTimer) continue

    store.updateRule(rule.id, {
      ...(fired ? { _fired: true } : {}),
      _lastFire: nextLastFire,
    })
  }

  // Drain the event queue after every rule has been evaluated, so all
  // listeners see the same set of events regardless of rule order.
  clearEvents()
}

/**
 * How many times a timer rule is owed a fire this step.
 *
 * A timer is a *queue*, not an edge. If several intervals elapsed since the
 * last fire — a slow frame, a backgrounded tab — every one of them is owed.
 * Returning a boolean here silently dropped the surplus, which an idle game
 * feels directly: production simply stops whenever the loop hitches.
 *
 * Two details matter:
 *   • `nextLastFire` advances by whole intervals, not to `now`. Rebasing to
 *     the observation time discards the overshoot on every tick, which
 *     compounds into steady drift (measured ~0.7% slow at 60fps).
 *   • The catch-up is capped per step so a long absence cannot freeze the
 *     frame, but the unpaid remainder stays owed and is paid off over the
 *     following steps rather than discarded.
 */
const MAX_TIMER_CATCHUP_PER_STEP = 60

function timerOccurrences(rule: TriggerRule, now: number): { count: number; nextLastFire: number } {
  const w = rule.when
  if (w.type !== 'timer') return { count: 0, nextLastFire: now }

  // Guard against a zero or negative interval authored by hand, which would
  // otherwise divide to Infinity and hang the loop.
  const interval = Math.max(1, (w.interval ?? 5) * 1000)
  const last = rule._lastFire ?? 0

  const owed = Math.floor((now - last) / interval)
  if (owed <= 0) return { count: 0, nextLastFire: last }

  const count = Math.min(owed, MAX_TIMER_CATCHUP_PER_STEP)
  return { count, nextLastFire: last + count * interval }
}

/**
 * The events this rule is reacting to this step.
 *
 * Returns a single null entry for non-event rules so the caller can treat every
 * rule uniformly: such a rule fires once with no `event.*` bound.
 */
function eventsMatching(rule: TriggerRule): ({ name: string; payload: Record<any, any> } | null)[] {
  const w = rule.when
  let name: string | null = null

  if (w.type === 'on_event') name = w.eventName ?? null
  else if (w.type === 'on_enter_scene') name = 'vn_scene_entered'
  else if (w.type === 'on_line_shown') name = 'vn_line_shown'
  else if (w.type === 'on_choice') name = 'vn_choice_picked'

  if (!name) return [null]

  const matches = findEvents(name)
  if (matches.length === 0) return [null]
  return matches.map((e: GameEvent) => ({ name: e.name, payload: e.payload as Record<any, any> }))
}
