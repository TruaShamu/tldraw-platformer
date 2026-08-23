import { create } from 'zustand'

// ──────────────────────────────────────────────
// Trigger / Action Rule System
// ──────────────────────────────────────────────

// ── WHEN conditions ──

export type WhenType =
  | 'player_touches'   // player AABB overlaps a specific shape
  | 'all_collected'    // every collectible entity has been collected
  | 'timer'            // fires every N seconds
  | 'timer_once'       // fires once after N seconds
  | 'var_changed'      // fires when any game var changes
  | 'game_start'       // fires once on play
  | 'player_dies'      // fires when player hits deadly
  | 'score_reached'    // fires when score >= threshold
  | 'on_event'         // fires when a named event is emitted
  // ── Deprecated: use on_event with the matching name ──
  | 'on_enter_scene'   // → on_event 'vn_scene_entered'
  | 'on_line_shown'    // → on_event 'vn_line_shown'
  | 'on_choice'        // → on_event 'vn_choice_picked'

export interface WhenClause {
  type: WhenType
  targetId?: string       // for player_touches, on_enter_scene — which shape
  interval?: number       // for timer — seconds between fires
  delay?: number          // for timer_once — seconds delay
  threshold?: number      // for score_reached
  lineIndex?: number      // for on_line_shown — which line in the scene
  choiceLabel?: string    // for on_choice — which choice was picked
  eventName?: string      // for on_event — which event to listen for
}

// ── IF conditions ──

export type CompareOp = '==' | '!=' | '>=' | '<=' | '>' | '<'

export interface IfClause {
  variable: string
  op: CompareOp
  value: number | string | boolean
}

// ── DO actions ──

export type ActionType =
  | 'destroy'          // remove a shape
  | 'spawn_prefab'     // stamp a prefab at a position
  | 'set_var'          // set a game variable
  | 'show_text'        // display floating text
  | 'teleport_player'  // move player to a shape's position
  | 'kill_player'      // trigger player death
  | 'stop_game'        // end the game
  | 'play_sound'       // placeholder for future audio
  | 'add_score'        // add to score
  | 'set_component'    // change a component value on an entity
  | 'emit'             // fire a named event that other rules can hear
  | 'start_vn'         // start the VN from canvas
  | 'goto_vn_scene'    // jump to a specific VN dialogue node (frame shape ID)
  | 'goto_scene'       // switch to another scene (tldraw page)
  | 'set_text'         // rewrite a shape's label from an expression

export interface ActionClause {
  type: ActionType
  targetId?: string       // for destroy, teleport_player — which shape
  prefabId?: string       // for spawn_prefab
  spawnX?: number         // for spawn_prefab position
  spawnY?: number
  variable?: string       // for set_var
  value?: number | string | boolean
  valueExpr?: string      // for set_var — expression, e.g. "trust + 1"
  text?: string           // for show_text — supports {{ expression }}
  amount?: number         // for add_score
  amountExpr?: string     // for add_score — expression
  componentName?: string  // for set_component
  eventName?: string      // for emit — which event to fire
  eventPayload?: Record<string, string>  // for emit — field: expression
  pageId?: string         // for goto_scene — which scene (tldraw page) to enter
}

// ── Rule ──

export interface TriggerRule {
  id: string
  name: string
  enabled: boolean
  when: WhenClause
  conditions: IfClause[]   // legacy: all must be true (AND)
  expression?: string      // free-form condition, e.g. "trust >= 3 && !doorOpen"
  actions: ActionClause[]  // executed in order
  once: boolean            // if true, disable after first fire
  /**
   * Which scene (tldraw page) this rule belongs to.
   *
   * Undefined means the rule is global and evaluates in every scene — the
   * behaviour every rule had before scoping existed, so old projects are
   * unaffected. New rules are scoped to the scene they were authored in, which
   * is what a mixed-genre project almost always wants: a pachinko rule should
   * not fire while a visual-novel scene is playing.
   */
  pageId?: string
  _fired?: boolean         // runtime: has this rule fired
  _lastFire?: number       // runtime: last fire time for timers
}

/** True when a rule should be evaluated in the given scene. */
export function ruleAppliesToScene(rule: TriggerRule, pageId: string | undefined): boolean {
  return rule.pageId === undefined || rule.pageId === pageId
}

// ── Game Variables ──

export type GameVars = Record<string, number | string | boolean>

// ── Store ──

interface TriggerStore {
  rules: TriggerRule[]
  gameVars: GameVars
  floatingTexts: { text: string; x: number; y: number; expiresAt: number }[]

  addRule: (rule: TriggerRule) => void
  updateRule: (id: string, patch: Partial<TriggerRule>) => void
  removeRule: (id: string) => void
  duplicateRule: (id: string) => void

  setVar: (key: string, value: number | string | boolean) => void
  getVar: (key: string) => number | string | boolean | undefined
  resetRuntime: () => void
  clearTransientState: () => void

  addFloatingText: (text: string, x: number, y: number, duration?: number) => void
  clearExpiredTexts: () => void
}

let ruleCounter = 0

export function generateRuleId(): string {
  return `rule-${Date.now()}-${ruleCounter++}`
}

export const useTriggerStore = create<TriggerStore>((set, get) => ({
  rules: [],
  gameVars: {},
  floatingTexts: [],

  addRule: (rule) =>
    set((s) => ({ rules: [...s.rules, rule] })),

  updateRule: (id, patch) =>
    set((s) => ({
      rules: s.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    })),

  removeRule: (id) =>
    set((s) => ({ rules: s.rules.filter((r) => r.id !== id) })),

  duplicateRule: (id) => {
    const rule = get().rules.find((r) => r.id === id)
    if (!rule) return
    const clone: TriggerRule = {
      ...JSON.parse(JSON.stringify(rule)),
      id: generateRuleId(),
      name: `${rule.name} (copy)`,
    }
    set((s) => ({ rules: [...s.rules, clone] }))
  },

  setVar: (key, value) => {
    set((s) => ({ gameVars: { ...s.gameVars, [key]: value } }))
  },

  getVar: (key) => get().gameVars[key],

  // Run-scoped reset: clears the cross-scene save file (gameVars) and the
  // once-per-run `_fired` latches. Not called on a scene change.
  resetRuntime: () => {
    set((s) => ({
      gameVars: {},
      floatingTexts: [],
      rules: s.rules.map((r) => ({ ...r, _fired: false, _lastFire: undefined })),
    }))
  },

  // Scene-scoped reset: drops on-screen ephemera that is tied to the scene
  // being left, while preserving gameVars and once-per-run latches.
  clearTransientState: () => {
    set({ floatingTexts: [] })
  },

  addFloatingText: (text, x, y, duration = 2000) => {
    set((s) => ({
      floatingTexts: [
        ...s.floatingTexts,
        { text, x, y, expiresAt: Date.now() + duration },
      ],
    }))
  },

  clearExpiredTexts: () => {
    const now = Date.now()
    set((s) => ({
      floatingTexts: s.floatingTexts.filter((t) => t.expiresAt > now),
    }))
  },
}))

// ── Labels for UI ──

export const WHEN_LABELS: Record<WhenType, string> = {
  player_touches: '🤝 Player Touches',
  all_collected: '⭐ All Collected',
  timer: '⏱️ Timer (repeat)',
  timer_once: '⏳ Timer (once)',
  var_changed: '📝 Var Changed',
  game_start: '🎬 Game Start',
  player_dies: '💀 Player Dies',
  score_reached: '🏆 Score Reached',
  on_event: '📡 On Event',
  on_enter_scene: '🎬 VN Enter Scene (old)',
  on_line_shown: '💬 VN Line Shown (old)',
  on_choice: '🔀 VN Choice Picked (old)',
}

/** Deprecated WHEN types — hidden from the editor's dropdown for new rules. */
export const LEGACY_WHEN_TYPES: WhenType[] = ['on_enter_scene', 'on_line_shown', 'on_choice']

export const ACTION_LABELS: Record<ActionType, string> = {
  destroy: '💥 Destroy Shape',
  spawn_prefab: '📦 Spawn Prefab',
  set_var: '📝 Set Variable',
  show_text: '💬 Show Text',
  teleport_player: '🌀 Teleport Player',
  kill_player: '💀 Kill Player',
  stop_game: '🏁 Stop Game',
  play_sound: '🔊 Play Sound',
  add_score: '⭐ Add Score',
  set_component: '🧩 Set Component',
  emit: '📡 Emit Event',
  start_vn: '📖 Start VN',
  goto_vn_scene: '🎬 Go To VN Scene',
  goto_scene: '🚪 Go To Scene',
  set_text: '🔤 Set Text',
}

export const COMPARE_OPS: CompareOp[] = ['==', '!=', '>=', '<=', '>', '<']

// ── Default rule factory ──

/**
 * @param pageId Scene the rule belongs to. Omit for a global rule; the editor
 * passes the current page so newly authored rules are scoped by default.
 */
export function createDefaultRule(pageId?: string): TriggerRule {
  return {
    id: generateRuleId(),
    name: 'New Rule',
    enabled: true,
    once: false,
    when: { type: 'player_touches' },
    conditions: [],
    actions: [{ type: 'show_text', text: 'Hello!' }],
    ...(pageId ? { pageId } : {}),
  }
}
