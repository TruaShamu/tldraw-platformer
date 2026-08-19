import { create } from 'zustand'
import type { Components } from './ecs'
import { COMPONENT_DEFAULTS } from './ecs'

// ──────────────────────────────────────────────
// Prefab Definition
// ──────────────────────────────────────────────

export interface PrefabShapeConfig {
  type: string
  w: number
  h: number
  color: string
  geo?: string
  fill?: string
}

export interface Prefab {
  id: string
  name: string
  emoji: string
  description: string
  shape: PrefabShapeConfig
  components: Components
  spriteKey?: 'player' | 'collectible' // which sprite slot to use
}

// ──────────────────────────────────────────────
// Built-in Prefabs
// ──────────────────────────────────────────────

function makePatrol(offX: number = 200, offY: number = 0, speed: number = 1.5) {
  const p = COMPONENT_DEFAULTS.patrol()
  p.bx = offX; p.by = offY; p.speed = speed
  return p
}

const BUILTIN_PREFABS: Prefab[] = [
  {
    id: 'prefab-player',
    name: 'Player',
    emoji: '🏃',
    description: 'Keyboard-controlled player character',
    shape: { type: 'player', w: 30, h: 30, color: 'red' },
    components: {
      velocity: COMPONENT_DEFAULTS.velocity(),
      gravity: COMPONENT_DEFAULTS.gravity(),
      input: COMPONENT_DEFAULTS.input(),
    },
    spriteKey: 'player',
  },
  {
    id: 'prefab-platform',
    name: 'Platform',
    emoji: '🧱',
    description: 'Solid platform',
    shape: { type: 'geo', w: 150, h: 20, color: 'light-blue', fill: 'solid' },
    components: { solid: COMPONENT_DEFAULTS.solid() },
  },
  {
    id: 'prefab-moving-platform',
    name: 'Moving Platform',
    emoji: '↔️',
    description: 'Platform that moves back and forth',
    shape: { type: 'geo', w: 120, h: 20, color: 'light-green', fill: 'solid' },
    components: {
      solid: COMPONENT_DEFAULTS.solid(),
      patrol: makePatrol(200, 0, 1),
    },
  },
  {
    id: 'prefab-enemy',
    name: 'Patrol Enemy',
    emoji: '👾',
    description: 'Patrols and kills on touch',
    shape: { type: 'geo', w: 25, h: 25, color: 'red', fill: 'solid' },
    components: {
      patrol: makePatrol(150, 0, 1.2),
      deadly: COMPONENT_DEFAULTS.deadly(),
    },
  },
  {
    id: 'prefab-fire-mage',
    name: 'Fire Mage',
    emoji: '🔥',
    description: 'Patrols and shoots fireballs',
    shape: { type: 'geo', w: 30, h: 40, color: 'red', fill: 'solid' },
    components: {
      patrol: makePatrol(150, 0, 0.8),
      deadly: COMPONENT_DEFAULTS.deadly(),
      shooter: COMPONENT_DEFAULTS.shooter(),
    },
  },
  {
    id: 'prefab-saw-blade',
    name: 'Saw Blade',
    emoji: '🗡️',
    description: 'Moving deadly solid',
    shape: { type: 'geo', w: 24, h: 24, color: 'grey', fill: 'solid', geo: 'diamond' },
    components: {
      patrol: makePatrol(200, 0, 2),
      deadly: COMPONENT_DEFAULTS.deadly(),
      solid: COMPONENT_DEFAULTS.solid(),
    },
  },
  {
    id: 'prefab-vertical-saw',
    name: 'Vertical Saw',
    emoji: '⬆️',
    description: 'Moves up and down, deadly',
    shape: { type: 'geo', w: 24, h: 24, color: 'grey', fill: 'solid', geo: 'diamond' },
    components: {
      patrol: makePatrol(0, -150, 1.5),
      deadly: COMPONENT_DEFAULTS.deadly(),
      solid: COMPONENT_DEFAULTS.solid(),
    },
  },
  {
    id: 'prefab-star',
    name: 'Star',
    emoji: '⭐',
    description: 'Collectible star',
    shape: { type: 'collectible', w: 20, h: 20, color: 'yellow' },
    components: { collectible: COMPONENT_DEFAULTS.collectible() },
    spriteKey: 'collectible',
  },
  {
    id: 'prefab-boulder',
    name: 'Boulder',
    emoji: '🪨',
    description: 'Pushable falling block',
    shape: { type: 'geo', w: 35, h: 35, color: 'grey', fill: 'solid' },
    components: {
      velocity: COMPONENT_DEFAULTS.velocity(),
      gravity: COMPONENT_DEFAULTS.gravity(),
      solid: COMPONENT_DEFAULTS.solid(),
      pushable: COMPONENT_DEFAULTS.pushable(),
    },
  },
  {
    id: 'prefab-gate',
    name: 'Gate Door',
    emoji: '🚪',
    description: 'Opens when all stars collected',
    shape: { type: 'geo', w: 20, h: 60, color: 'light-violet', fill: 'solid' },
    components: {
      solid: COMPONENT_DEFAULTS.solid(),
      gate: COMPONENT_DEFAULTS.gate(),
    },
  },
]

// ──────────────────────────────────────────────
// Prefab Store
// ──────────────────────────────────────────────

interface PrefabState {
  prefabs: Prefab[]
  addPrefab: (prefab: Prefab) => void
  removePrefab: (id: string) => void
  getPrefab: (id: string) => Prefab | undefined
}

export const usePrefabStore = create<PrefabState>((set, get) => ({
  prefabs: [...BUILTIN_PREFABS],

  addPrefab: (prefab) =>
    set((s) => ({ prefabs: [...s.prefabs, prefab] })),

  removePrefab: (id) =>
    set((s) => ({
      prefabs: s.prefabs.filter((p) => p.id !== id || BUILTIN_PREFABS.some((b) => b.id === id)),
    })),

  getPrefab: (id) => get().prefabs.find((p) => p.id === id),
}))

// ──────────────────────────────────────────────
// Deep clone components (so instances are independent)
// ──────────────────────────────────────────────

export function cloneComponents(components: Components): Components {
  return JSON.parse(JSON.stringify(components))
}
