import type {
  Components,
  ComponentName,
} from './ecs'

// ──────────────────────────────────────────────
// Component Registry
//
// Single source of truth for every component's identity, defaults, editor
// schema, and lifecycle behaviour. Adding a component means adding one entry
// here plus its interface in ecs.ts — everything else (defaults, inspector
// labels, the ADD list, run-reset semantics) is derived.
//
// This module is deliberately free of React and of any runtime imports from
// ecs.ts: it only `import type`s from it, so the cycle is erased at compile
// time and this module always evaluates before ecs.ts.
// ──────────────────────────────────────────────

export type FieldSpec =
  | { kind: 'number'; key: string; label: string; step?: number; min?: number; max?: number }
  | { kind: 'boolean'; key: string; label: string }
  | { kind: 'text'; key: string; label: string; placeholder?: string }
  | { kind: 'enum'; key: string; label: string; options: readonly string[] }

export type ComponentCategory = 'motion' | 'gameplay' | 'visual' | 'vn'

export interface ComponentAddContext {
  shapeX: number
  shapeY: number
}

export interface ComponentDef<K extends ComponentName = ComponentName> {
  name: K
  emoji: string
  label: string
  description: string
  category: ComponentCategory

  /** Factory for a fresh value. */
  create: () => NonNullable<Components[K]>

  /**
   * Editable fields, rendered generically by the inspector. Runtime-only state
   * (velocities, timestamps, collected flags) is deliberately omitted so it
   * cannot be hand-edited into an inconsistent state.
   */
  fields?: FieldSpec[]

  /** Seed values from the shape at the moment the component is attached. */
  onAdd?: (
    value: NonNullable<Components[K]>,
    ctx: ComponentAddContext,
  ) => NonNullable<Components[K]>

  /**
   * Return runtime state to its start-of-run condition. Called for every
   * entity by `useECS.reset()`. Must be pure and return a new object.
   */
  onResetRun?: (value: NonNullable<Components[K]>) => NonNullable<Components[K]>

  /**
   * False for components the engine manages itself; they never appear in the
   * inspector's ADD list.
   */
  addable?: boolean

  /**
   * Restricts which tldraw shape types the component may be attached to.
   * Omitted means "any shape".
   */
  appliesTo?: readonly string[]
}

export const COMPONENT_REGISTRY: { [K in ComponentName]: ComponentDef<K> } = {
  label: {
    name: 'label',
    emoji: '🏷️',
    label: 'Label',
    description: 'Named entity for triggers',
    category: 'gameplay',
    create: () => ({ name: '' }),
    fields: [{ kind: 'text', key: 'name', label: 'Name', placeholder: 'Entity name…' }],
  },

  velocity: {
    name: 'velocity',
    emoji: '💨',
    label: 'Velocity',
    description: 'Has speed and direction',
    category: 'motion',
    create: () => ({ vx: 0, vy: 0 }),
    // Pure runtime state — no editable fields.
    onResetRun: () => ({ vx: 0, vy: 0 }),
  },

  gravity: {
    name: 'gravity',
    emoji: '🪨',
    label: 'Gravity',
    description: 'Falls downward',
    category: 'motion',
    create: () => ({ strength: 0.6, maxFall: 12 }),
    fields: [
      { kind: 'number', key: 'strength', label: 'Strength', step: 0.1 },
      { kind: 'number', key: 'maxFall', label: 'Max fall', step: 1 },
    ],
  },

  input: {
    name: 'input',
    emoji: '🎮',
    label: 'Player Input',
    description: 'Controlled by keyboard',
    category: 'motion',
    create: () => ({ moveSpeed: 4, jumpForce: -11 }),
    fields: [
      { kind: 'number', key: 'moveSpeed', label: 'Move speed', step: 0.5 },
      { kind: 'number', key: 'jumpForce', label: 'Jump force', step: 0.5 },
    ],
  },

  solid: {
    name: 'solid',
    emoji: '🧱',
    label: 'Solid',
    description: 'Blocks movement',
    category: 'gameplay',
    create: () => ({ enabled: true }),
    fields: [{ kind: 'boolean', key: 'enabled', label: 'Enabled' }],
  },

  patrol: {
    name: 'patrol',
    emoji: '🔄',
    label: 'Patrol',
    description: 'Moves between two points',
    category: 'motion',
    create: () => ({ ax: 0, ay: 0, bx: 200, by: 0, speed: 1.5, progress: 0, direction: 1 as const }),
    // Custom inspector UI (edits B as an offset from A).
    onAdd: (value, ctx) => ({
      ...value,
      ax: ctx.shapeX,
      ay: ctx.shapeY,
      bx: ctx.shapeX + 200,
      by: ctx.shapeY,
    }),
    onResetRun: (value) => ({ ...value, progress: 0, direction: 1 as const }),
  },

  deadly: {
    name: 'deadly',
    emoji: '💀',
    label: 'Deadly',
    description: 'Kills player on touch',
    category: 'gameplay',
    create: () => ({ enabled: true }),
    fields: [{ kind: 'boolean', key: 'enabled', label: 'Enabled' }],
  },

  collectible: {
    name: 'collectible',
    emoji: '⭐',
    label: 'Collectible',
    description: 'Can be picked up',
    category: 'gameplay',
    create: () => ({ collected: false }),
    fields: [{ kind: 'text', key: 'grants', label: 'Grants', placeholder: 'invincible, key…' }],
    onResetRun: (value) => ({ ...value, collected: false }),
  },

  clickable: {
    name: 'clickable',
    emoji: '👆',
    label: 'Clickable',
    description: 'Emits shape_clicked when the player clicks it',
    category: 'gameplay',
    create: () => ({ action: '', cooldown: 0, lastClick: 0, enabled: true }),
    fields: [
      { kind: 'text', key: 'action', label: 'Action', placeholder: 'buy_upgrade…' },
      { kind: 'number', key: 'cooldown', label: 'Cooldown (ms)', step: 50, min: 0 },
      { kind: 'boolean', key: 'enabled', label: 'Enabled' },
    ],
    // lastClick is a runtime latch; a replay must start with the shape clickable.
    onResetRun: (value) => ({ ...value, lastClick: 0 }),
  },

  gate: {
    name: 'gate',
    emoji: '🚪',
    label: 'Gate',
    description: 'Opens when condition is met',
    category: 'gameplay',
    create: () => ({ requires: 'all_collectibles' as const, open: false }),
    fields: [
      { kind: 'enum', key: 'requires', label: 'Requires', options: ['all_collectibles', 'key'] },
    ],
    onResetRun: (value) => ({ ...value, open: false }),
  },

  animated: {
    name: 'animated',
    emoji: '✨',
    label: 'Animated',
    description: 'Visual animation effect',
    category: 'visual',
    create: () => ({ type: 'bounce' as const, speed: 2, phase: 0 }),
    fields: [
      { kind: 'enum', key: 'type', label: 'Type', options: ['flicker', 'bounce', 'spin'] },
      { kind: 'number', key: 'speed', label: 'Speed', step: 0.5 },
    ],
  },

  pushable: {
    name: 'pushable',
    emoji: '📦',
    label: 'Pushable',
    description: 'Player can push this',
    category: 'gameplay',
    create: () => ({ friction: 0.9 }),
    fields: [{ kind: 'number', key: 'friction', label: 'Friction', step: 0.05, min: 0, max: 1 }],
  },

  shooter: {
    name: 'shooter',
    emoji: '🔥',
    label: 'Shooter',
    description: 'Fires parabolic projectiles at player',
    category: 'gameplay',
    create: () => ({ interval: 2000, lastShot: 0, speed: 350, arcHeight: 0.8 }),
    fields: [
      { kind: 'number', key: 'interval', label: 'Interval (ms)', step: 100, min: 0 },
      { kind: 'number', key: 'speed', label: 'Speed', step: 10 },
      { kind: 'number', key: 'arcHeight', label: 'Arc height', step: 0.1 },
    ],
    // Stale timestamps would otherwise carry a cooldown across runs.
    onResetRun: (value) => ({ ...value, lastShot: 0 }),
  },

  projectile: {
    name: 'projectile',
    emoji: '☄️',
    label: 'Projectile',
    description: 'A fired projectile (auto-managed)',
    category: 'gameplay',
    create: () => ({ owner: '', lifetime: 4000, spawnedAt: Date.now() }),
    addable: false,
  },

  sprite: {
    name: 'sprite',
    emoji: '🖼️',
    label: 'Sprite',
    description: 'Custom sprite from library',
    category: 'visual',
    create: () => ({ key: '', flipWithVelocity: true }),
    // Custom inspector UI (image picker).
    fields: [{ kind: 'boolean', key: 'flipWithVelocity', label: 'Flip with velocity' }],
  },

  health: {
    name: 'health',
    emoji: '❤️',
    label: 'Health',
    description: 'Has HP and lives',
    category: 'gameplay',
    create: () => ({ hp: 3, maxHp: 3, lives: 3, invincibleUntil: 0 }),
    // Custom inspector UI (maxHp clamps hp).
    onResetRun: (value) => ({ ...value, hp: value.maxHp, invincibleUntil: 0 }),
  },

  respawnPoint: {
    name: 'respawnPoint',
    emoji: '🏁',
    label: 'Respawn Point',
    description: 'Player respawns here',
    category: 'gameplay',
    create: () => ({ enabled: true }),
    fields: [{ kind: 'boolean', key: 'enabled', label: 'Enabled' }],
  },

  // ── VN components ──
  // Scoped to the shape types the VN tooling places them on, so they no longer
  // have to be hidden from the inspector wholesale.

  vnScene: {
    name: 'vnScene',
    emoji: '🎬',
    label: 'VN Scene',
    description: 'Visual novel scene node (on frames)',
    category: 'vn',
    create: () => ({}),
    fields: [
      { kind: 'text', key: 'bgSpriteKey', label: 'Background', placeholder: 'sprite key…' },
      { kind: 'number', key: 'order', label: 'Order', step: 1 },
    ],
    appliesTo: ['frame'],
  },

  vnLine: {
    name: 'vnLine',
    emoji: '💬',
    label: 'VN Line',
    description: 'Dialog line (on text shapes in a scene frame)',
    category: 'vn',
    create: () => ({ speakerId: '' }),
    fields: [
      { kind: 'text', key: 'speakerId', label: 'Speaker', placeholder: 'character id (blank = narrator)' },
      { kind: 'text', key: 'sfx', label: 'SFX', placeholder: 'sound name…' },
      { kind: 'boolean', key: 'shake', label: 'Screen shake' },
    ],
    appliesTo: ['text'],
  },

  vnTransition: {
    name: 'vnTransition',
    emoji: '🔀',
    label: 'VN Transition',
    description: 'Scene transition (on arrows between scene frames)',
    category: 'vn',
    create: () => ({}),
    fields: [
      { kind: 'text', key: 'label', label: 'Choice text', placeholder: 'shown to player…' },
      { kind: 'number', key: 'order', label: 'Order', step: 1 },
      { kind: 'text', key: 'conditions', label: 'Condition', placeholder: 'e.g. hasKey == true' },
      { kind: 'text', key: 'setVar', label: 'Set var', placeholder: 'name=value' },
    ],
    appliesTo: ['arrow'],
  },
}

/** Every registered component name. Derived — never hand-maintained. */
export const ALL_COMPONENT_NAMES = Object.keys(COMPONENT_REGISTRY) as ComponentName[]

/** Components a user may attach by hand, optionally filtered by shape type. */
export function getAddableComponents(shapeType?: string): ComponentName[] {
  return ALL_COMPONENT_NAMES.filter((name) => {
    const def = COMPONENT_REGISTRY[name]
    if (def.addable === false) return false
    if (def.appliesTo && shapeType !== undefined && !def.appliesTo.includes(shapeType)) return false
    return true
  })
}
