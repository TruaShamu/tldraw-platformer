import { create } from 'zustand'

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
  vnScene?: VNSceneComponent
  vnLine?: VNLineComponent
  vnTransition?: VNTransitionComponent
}

export interface SpriteComponent {
  key: string
  flipWithVelocity: boolean
}

export type ComponentName = keyof Components

export const COMPONENT_DEFAULTS: Record<ComponentName, () => NonNullable<Components[ComponentName]>> = {
  velocity: () => ({ vx: 0, vy: 0 }),
  gravity: () => ({ strength: 0.6, maxFall: 12 }),
  input: () => ({ moveSpeed: 4, jumpForce: -11 }),
  solid: () => ({ enabled: true }),
  patrol: () => ({ ax: 0, ay: 0, bx: 200, by: 0, speed: 1.5, progress: 0, direction: 1 as const }),
  deadly: () => ({ enabled: true }),
  collectible: () => ({ collected: false }),
  gate: () => ({ requires: 'all_collectibles' as const, open: false }),
  animated: () => ({ type: 'bounce' as const, speed: 2, phase: 0 }),
  pushable: () => ({ friction: 0.9 }),
  shooter: () => ({ interval: 2000, lastShot: 0, speed: 350, arcHeight: 0.8 }),
  projectile: () => ({ owner: '', lifetime: 4000, spawnedAt: Date.now() }),
  sprite: () => ({ key: '', flipWithVelocity: true }),
  health: () => ({ hp: 3, maxHp: 3, lives: 3, invincibleUntil: 0 }),
  respawnPoint: () => ({ enabled: true }),
  label: () => ({ name: '' }),
  vnScene: () => ({}),
  vnLine: () => ({ speakerId: '' }),
  vnTransition: () => ({}),
}

export const COMPONENT_LABELS: Record<ComponentName, { emoji: string; label: string; description: string }> = {
  velocity: { emoji: '💨', label: 'Velocity', description: 'Has speed and direction' },
  gravity: { emoji: '🪨', label: 'Gravity', description: 'Falls downward' },
  input: { emoji: '🎮', label: 'Player Input', description: 'Controlled by keyboard' },
  solid: { emoji: '🧱', label: 'Solid', description: 'Blocks movement' },
  patrol: { emoji: '🔄', label: 'Patrol', description: 'Moves between two points' },
  deadly: { emoji: '💀', label: 'Deadly', description: 'Kills player on touch' },
  collectible: { emoji: '⭐', label: 'Collectible', description: 'Can be picked up' },
  gate: { emoji: '🚪', label: 'Gate', description: 'Opens when condition is met' },
  animated: { emoji: '✨', label: 'Animated', description: 'Visual animation effect' },
  pushable: { emoji: '📦', label: 'Pushable', description: 'Player can push this' },
  shooter: { emoji: '🔥', label: 'Shooter', description: 'Fires parabolic projectiles at player' },
  projectile: { emoji: '☄️', label: 'Projectile', description: 'A fired projectile (auto-managed)' },
  sprite: { emoji: '🖼️', label: 'Sprite', description: 'Custom sprite from library' },
  health: { emoji: '❤️', label: 'Health', description: 'Has HP and lives' },
  respawnPoint: { emoji: '🏁', label: 'Respawn Point', description: 'Player respawns here' },
  label: { emoji: '🏷️', label: 'Label', description: 'Named entity for triggers' },
  vnScene: { emoji: '🎬', label: 'VN Scene', description: 'Visual novel scene node (on frames)' },
  vnLine: { emoji: '💬', label: 'VN Line', description: 'Dialog line (on text shapes in a scene frame)' },
  vnTransition: { emoji: '🔀', label: 'VN Transition', description: 'Scene transition (on arrows between scene frames)' },
}

// ──────────────────────────────────────────────
// Entity Component Store
// ──────────────────────────────────────────────

interface ECSState {
  entities: Record<string, Components>
  score: number
  playerDead: boolean

  setComponents: (id: string, components: Components) => void
  addComponent: (id: string, name: ComponentName) => void
  removeComponent: (id: string, name: ComponentName) => void
  getComponents: (id: string) => Components
  removeEntity: (id: string) => void
  setScore: (score: number) => void
  setPlayerDead: (dead: boolean) => void
  reset: () => void
}

export const useECS = create<ECSState>((set, get) => ({
  entities: {},
  score: 0,
  playerDead: false,

  setComponents: (id, components) =>
    set((s) => ({ entities: { ...s.entities, [id]: components } })),

  addComponent: (id, name) =>
    set((s) => {
      const existing = s.entities[id] || {}
      return {
        entities: {
          ...s.entities,
          [id]: { ...existing, [name]: COMPONENT_DEFAULTS[name]() },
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

  reset: () =>
    set((s) => {
      const entities = { ...s.entities }
      for (const id of Object.keys(entities)) {
        const c = entities[id]
        if (c.collectible) {
          entities[id] = { ...c, collectible: { ...c.collectible, collected: false } }
        }
        if (c.gate) {
          entities[id] = { ...c, gate: { ...c.gate, open: false } }
        }
        if (c.velocity) {
          entities[id] = { ...c, velocity: { vx: 0, vy: 0 } }
        }
      }
      return { entities, score: 0, playerDead: false }
    }),
}))
