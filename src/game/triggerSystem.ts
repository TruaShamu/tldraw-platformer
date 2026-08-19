import type { Editor } from 'tldraw'
import type { TriggerRule, IfClause, ActionClause } from './triggers'
import { useTriggerStore } from './triggers'
import { useECS, COMPONENT_DEFAULTS } from './ecs'
import { usePrefabStore } from './prefabs'
import { playSound, isSoundName } from './sounds'
import { getActiveCollisions } from './physicsWorld'
import { startVN as vnStartVN, jumpToScene as vnJumpToScene } from './vnSystem'
import {
  evaluateCondition as evalExpr, evaluateNumber, evaluate, interpolate,
} from './expression'
import { gameContext, resetExpressionClock, setExpressionEditor, setCurrentEvent } from './evalContext'
import {
  emit, findEvent, hasEvent, clearEvents, resetEvents, noteEventName,
} from './events'
import type { EventPayload } from './events'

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

    case 'timer': {
      const interval = (w.interval ?? 5) * 1000
      const last = rule._lastFire ?? 0
      return now - last >= interval
    }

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
      // Signal to GameUI to stop — we set a flag
      ;(window as any).__triggerStopGame = true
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

    case 'goto_scene': {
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

export function initTriggerSystem(editor?: Editor) {
  _triggerInitTime = Date.now()
  _reportedErrors.clear()
  resetExpressionClock()
  resetEvents()
  setCurrentEvent(null)
  if (editor) setExpressionEditor(editor)
  useTriggerStore.getState().resetRuntime()
  // Set _lastFire for timer_once rules so they know when game started
  const store = useTriggerStore.getState()
  for (const rule of store.rules) {
    // Remember author-invented event names so the editor can suggest them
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
  ;(window as any).__triggerStopGame = false
  emit('game_start')
}

export function runTriggerSystem(editor: Editor) {
  const store = useTriggerStore.getState()
  const now = Date.now()
  const touchSet = getPlayerTouchSet()

  // Clean up expired floating texts
  store.clearExpiredTexts()

  for (const rule of store.rules) {
    if (!rule.enabled) continue
    if (rule.once && rule._fired) continue

    // Check WHEN
    if (!checkWhen(rule, touchSet, now)) continue

    // Expose the matching event's payload as "event.*" while this
    // rule's condition and actions run.
    setCurrentEvent(currentEventFor(rule))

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

    // Mark as fired
    store.updateRule(rule.id, {
      _fired: true,
      _lastFire: now,
    })
  }

  // Drain the event queue after every rule has been evaluated, so all
  // listeners see the same set of events regardless of rule order.
  clearEvents()
}

/** The event that satisfied this rule's WHEN clause, if any. */
function currentEventFor(rule: TriggerRule) {
  const w = rule.when
  let name: string | null = null

  if (w.type === 'on_event') name = w.eventName ?? null
  else if (w.type === 'on_enter_scene') name = 'vn_scene_entered'
  else if (w.type === 'on_line_shown') name = 'vn_line_shown'
  else if (w.type === 'on_choice') name = 'vn_choice_picked'

  if (!name) return null
  const e = findEvent(name)
  return e ? { name: e.name, payload: e.payload as Record<any, any> } : null
}
