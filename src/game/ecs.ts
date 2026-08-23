import { create } from 'zustand'
import { ALL_COMPONENT_NAMES, COMPONENT_REGISTRY } from './componentRegistry'
import type { ComponentAddContext } from './componentRegistry'

// ──────────────────────────────────────────────
// Component Definitions
// ──────────────────────────────────────────────

export interface VelocityComponent {
  vx: number
  vy: number
}

export interface GravityComponent {
  strength: number
  maxFall: number
}

export interface InputComponent {
  moveSpeed: number
  jumpForce: number
}

export interface SolidComponent {
  enabled: boolean
}

export interface PatrolComponent {
  ax: number
  ay: number
  bx: number
  by: number
  speed: number
  progress: number // 0..1
  direction: 1 | -1
}

export interface DeadlyComponent {
  enabled: boolean
}

export interface CollectibleComponent {
  collected: boolean
  grants?: string // e.g. "invincible", "key"
}

export interface GateComponent {
  requires: 'all_collectibles' | 'key'
  open: boolean
}

export interface AnimatedComponent {
  type: 'flicker' | 'bounce' | 'spin'
  speed: number
  phase: number
}

export interface PushableComponent {
  friction: number
}

export interface ShooterComponent {
  interval: number    // ms between shots
  lastShot: number    // timestamp of last shot
  speed: number       // launch speed
  arcHeight: number   // gravity multiplier for projectiles
}

export interface ProjectileComponent {
  owner: string       // shapeId of shooter that spawned this
  lifetime: number    // ms before auto-despawn
  spawnedAt: number
}

export interface HealthComponent {
  hp: number
  maxHp: number
  lives: number
  invincibleUntil: number  // timestamp — ignore damage until then
}

export interface RespawnPointComponent {
  enabled: boolean    // marks this shape as the respawn location
}

export interface LabelComponent {
  name: string
}

export interface ClickableComponent {
  /** Emitted as `event.action` so one rule can serve many clickable shapes. */
  action: string
  /** Ignore clicks that arrive faster than this, in ms. 0 disables the cooldown. */
  cooldown: number
  /** Runtime: timestamp of the last accepted click. */
  lastClick: number
  enabled: boolean
}

// ── VN Components (canvas-native) ──

export interface VNSceneComponent {
  bgSpriteKey?: string    // sprite library key for background image
  order?: number          // explicit scene ordering (optional)
}

export interface VNLineComponent {
  speakerId: string       // character id, or '' for narrator
  sfx?: string            // sound effect name
  shake?: boolean         // screen shake
}

export interface VNTransitionComponent {
  label?: string          // choice text (also readable from arrow's richText)
  order?: number          // y-position-based ordering for choices
  conditions?: string     // expression string for conditional visibility
  setVar?: string         // "varName=value" shorthand for setting a game var on pick
}

export interface Components {
  velocity?: VelocityComponent
  gravity?: GravityComponent
  input?: InputComponent
  solid?: SolidComponent
  patrol?: PatrolComponent
  deadly?: DeadlyComponent
  collectible?: CollectibleComponent
  gate?: GateComponent
  animated?: AnimatedComponent
  pushable?: PushableComponent
  shooter?: ShooterComponent
  projectile?: ProjectileComponent
  sprite?: SpriteComponent
  health?: HealthComponent
  respawnPoint?: RespawnPointComponent
  label?: LabelComponent
  clickable?: ClickableComponent
  vnScene?: VNSceneComponent
  vnLine?: VNLineComponent
  vnTransition?: VNTransitionComponent
}

export interface SpriteComponent {
  key: string
  flipWithVelocity: boolean
}

export type ComponentName = keyof Components

// Defaults, labels, and run-reset behaviour are all derived from the registry.
// Adding a component means editing componentRegistry.ts, not this file.

export const COMPONENT_DEFAULTS = Object.fromEntries(
  ALL_COMPONENT_NAMES.map((name) => [name, COMPONENT_REGISTRY[name].create]),
) as { [K in ComponentName]: () => NonNullable<Components[K]> }

export const COMPONENT_LABELS = Object.fromEntries(
  ALL_COMPONENT_NAMES.map((name) => {
    const def = COMPONENT_REGISTRY[name]
    return [name, { emoji: def.emoji, label: def.label, description: def.description }]
  }),
) as Record<ComponentName, { emoji: string; label: string; description: string }>


// ──────────────────────────────────────────────
// Queries
// ──────────────────────────────────────────────

export type EntityEntry = [string, Components]

/**
 * Returns entities that have every one of the required components.
 *
 * The core query primitive for systems, shared by all space packs.
 */
export function queryEntities(
  entities: Record<string, Components>,
  ...required: ComponentName[]
): EntityEntry[] {
  return Object.entries(entities).filter(([_, c]) =>
    required.every((r) => c[r] !== undefined),
  )
}


// ──────────────────────────────────────────────
// Entity Component Store
// ──────────────────────────────────────────────

interface ECSState {
  entities: Record<string, Components>
  score: number
  playerDead: boolean

  setComponents: (id: string, components: Components) => void
  addComponent: (id: string, name: ComponentName, ctx?: ComponentAddContext) => void
  removeComponent: (id: string, name: ComponentName) => void
  getComponents: (id: string) => Components
  removeEntity: (id: string) => void
  setScore: (score: number) => void
  setPlayerDead: (dead: boolean) => void
  /** Scene-scoped: restores per-entity runtime state, preserving score. */
  resetEntities: () => void
  /** Run-scoped: resetEntities plus the run's accumulated score. */
  reset: () => void
}

export const useECS = create<ECSState>((set, get) => ({
  entities: {},
  score: 0,
  playerDead: false,

  setComponents: (id, components) =>
    set((s) => ({ entities: { ...s.entities, [id]: components } })),

  addComponent: (id, name, ctx) =>
    set((s) => {
      const existing = s.entities[id] || {}
      const def = COMPONENT_REGISTRY[name]
      let value = def.create()
      if (def.onAdd && ctx) {
        value = def.onAdd(value as never, ctx)
      }
      return {
        entities: {
          ...s.entities,
          [id]: { ...existing, [name]: value },
        },
      }
    }),

  removeComponent: (id, name) =>
    set((s) => {
      const existing = { ...s.entities[id] }
      delete existing[name]
      return { entities: { ...s.entities, [id]: existing } }
    }),

  getComponents: (id) => get().entities[id] || {},

  removeEntity: (id) =>
    set((s) => {
      const { [id]: _, ...rest } = s.entities
      return { entities: rest }
    }),

  setScore: (score) => set({ score }),
  setPlayerDead: (dead) => set({ playerDead: dead }),

  resetEntities: () =>
    set((s) => {
      const entities: Record<string, Components> = {}
      for (const [id, components] of Object.entries(s.entities)) {
        let next = components
        for (const name of Object.keys(components) as ComponentName[]) {
          const onResetRun = COMPONENT_REGISTRY[name]?.onResetRun
          const value = components[name]
          if (!onResetRun || value === undefined) continue
          next = { ...next, [name]: onResetRun(value as never) }
        }
        entities[id] = next
      }
      return { entities, playerDead: false }
    }),

  reset: () => {
    get().resetEntities()
    set({ score: 0 })
  },
}))
