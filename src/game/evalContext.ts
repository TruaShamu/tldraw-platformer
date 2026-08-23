import type { EvalContext, ExprValue } from './expression'
import type { SceneView } from './sceneView'
import { useTriggerStore } from './triggers'
import { useECS } from './ecs'
import { simNow } from './clock'
import { getVNRuntimeLineIndex, getVNRuntimeSceneId, isVNRuntimePlaying, useVNStore } from './vnStore'

// ──────────────────────────────────────────────
// Game Evaluation Context
//
// Builds the variable namespace that every expression sees.
// One namespace for the whole product — triggers, VN transitions,
// and any dynamic field all read the same values.
//
// Names available:
//   score, lives, hp, maxHp, playerDead   — player and run state
//   playerX, playerY                      — player position
//   time                                  — seconds since play started
//   collectiblesLeft, collectiblesTotal   — pickup progress
//   sceneId, lineIndex, vnPlaying         — visual novel position
//   <anything the author set with set_var>
// ──────────────────────────────────────────────

let _startTime = 0

/** Rebase `time` to the current point on the simulation clock. */
export function resetExpressionClock() {
  _startTime = simNow()
}

function findPlayer(): { id: string; comps: any } | null {
  const entities = useECS.getState().entities
  for (const [id, c] of Object.entries(entities)) {
    if (c.input) return { id, comps: c }
  }
  return null
}

/** Values that come from the live game rather than from set_var. */
function getBuiltInVar(name: string): ExprValue | undefined {
  const ecs = useECS.getState()

  switch (name) {
    case 'score': return ecs.score
    case 'playerDead': return ecs.playerDead
    case 'time': return (simNow() - _startTime) / 1000

    case 'hp':
    case 'maxHp':
    case 'lives': {
      const player = findPlayer()
      const health = player?.comps?.health
      if (!health) return undefined
      return health[name]
    }

    case 'playerX':
    case 'playerY': {
      const player = findPlayer()
      if (!player) return undefined
      const t = _view?.getTransform(player.id)
      if (!t) return undefined
      return name === 'playerX' ? t.x : t.y
    }

    case 'collectiblesTotal': {
      let total = 0
      for (const c of Object.values(ecs.entities)) if (c.collectible) total++
      return total
    }

    case 'collectiblesLeft': {
      let left = 0
      for (const c of Object.values(ecs.entities)) {
        if (c.collectible && !c.collectible.collected) left++
      }
      return left
    }

    case 'sceneId': return getVNRuntimeSceneId(useVNStore.getState().runtime)
    case 'lineIndex': return getVNRuntimeLineIndex(useVNStore.getState().runtime)
    case 'vnPlaying': return isVNRuntimePlaying(useVNStore.getState().runtime)

    default:
      return undefined
  }
}

// The scene view is needed for position lookups. Set once when play starts.
let _view: SceneView | null = null

export function setExpressionView(view: SceneView | null) {
  _view = view
}

// The event a rule is currently reacting to. Set just before the rule's
// condition and actions run, so "event.sceneId" resolves inside them.
let _currentEvent: { name: string; payload: Record<string, ExprValue> } | null = null

export function setCurrentEvent(e: { name: string; payload: Record<string, ExprValue> } | null) {
  _currentEvent = e
}

/**
 * The shared context. Author variables win over built-ins so a user
 * can shadow a name without the engine fighting them.
 */
export const gameContext: EvalContext = {
  get: (name: string): ExprValue => {
    // Payload of the event that triggered the current rule
    if (name.startsWith('event.')) {
      if (!_currentEvent) return undefined
      const field = name.slice(6)
      if (field === 'name') return _currentEvent.name
      return _currentEvent.payload[field]
    }

    const vars = useTriggerStore.getState().gameVars
    // Own properties only — "constructor", "toString" and friends must
    // never resolve through the prototype chain.
    if (Object.prototype.hasOwnProperty.call(vars, name)) return vars[name]
    return getBuiltInVar(name)
  },
}

/** Names offered as autocomplete hints in the editor UI. */
export const BUILT_IN_VARS = [
  'score', 'lives', 'hp', 'maxHp', 'playerDead',
  'playerX', 'playerY', 'time',
  'collectiblesLeft', 'collectiblesTotal',
  'sceneId', 'lineIndex', 'vnPlaying',
]
