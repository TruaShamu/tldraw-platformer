import { describe, it, expect } from 'vitest'
import {
  COMPONENT_REGISTRY,
  ALL_COMPONENT_NAMES,
  getAddableComponents,
} from './componentRegistry'
import { COMPONENT_DEFAULTS, COMPONENT_LABELS } from './ecs'
import type { ComponentName } from './ecs'

describe('component registry', () => {
  it('registers every component under its own name', () => {
    for (const name of ALL_COMPONENT_NAMES) {
      expect(COMPONENT_REGISTRY[name].name).toBe(name)
    }
  })

  it('derives defaults and labels for every component', () => {
    for (const name of ALL_COMPONENT_NAMES) {
      expect(typeof COMPONENT_DEFAULTS[name]).toBe('function')
      expect(COMPONENT_LABELS[name].label.length).toBeGreaterThan(0)
      expect(COMPONENT_LABELS[name].emoji.length).toBeGreaterThan(0)
    }
  })

  // A shared mutable default would silently alias state across every entity
  // that has the component — the classic ECS defaults bug.
  it('returns a fresh value from every create()', () => {
    for (const name of ALL_COMPONENT_NAMES) {
      const a = COMPONENT_DEFAULTS[name]()
      const b = COMPONENT_DEFAULTS[name]()
      expect(a).not.toBe(b)
      expect(a).toEqual(b)
    }
  })

  it('declares a label for every field so the inspector can render it', () => {
    for (const name of ALL_COMPONENT_NAMES) {
      for (const field of COMPONENT_REGISTRY[name].fields ?? []) {
        expect(field.key.length).toBeGreaterThan(0)
        expect(field.label.length).toBeGreaterThan(0)
      }
    }
  })

  it('does not declare the same field key twice', () => {
    for (const name of ALL_COMPONENT_NAMES) {
      const fields = COMPONENT_REGISTRY[name].fields ?? []
      const keys = fields.map((f) => f.key)
      expect(new Set(keys).size).toBe(keys.length)
    }
  })

  it('gives enum fields at least one option, defaulting to a real choice', () => {
    for (const name of ALL_COMPONENT_NAMES) {
      for (const field of COMPONENT_REGISTRY[name].fields ?? []) {
        if (field.kind !== 'enum') continue
        expect(field.options.length).toBeGreaterThan(0)
        const value = COMPONENT_REGISTRY[name].create() as Record<string, unknown>
        const current = value[field.key]
        if (current !== undefined) {
          expect(field.options).toContain(current)
        }
      }
    }
  })
})

describe('getAddableComponents', () => {
  it('excludes engine-managed components', () => {
    expect(COMPONENT_REGISTRY.projectile.addable).toBe(false)
    expect(getAddableComponents()).not.toContain<ComponentName>('projectile')
  })

  // Regression: the old hand-maintained ALL_COMPONENTS list silently omitted
  // the VN components, so they could never be added from the inspector.
  it('offers VN components on the shape types the VN tooling uses', () => {
    expect(getAddableComponents('frame')).toContain<ComponentName>('vnScene')
    expect(getAddableComponents('text')).toContain<ComponentName>('vnLine')
    expect(getAddableComponents('arrow')).toContain<ComponentName>('vnTransition')
  })

  it('hides shape-scoped components from unrelated shapes', () => {
    const onGeo = getAddableComponents('geo')
    expect(onGeo).not.toContain<ComponentName>('vnScene')
    expect(onGeo).not.toContain<ComponentName>('vnLine')
    expect(onGeo).not.toContain<ComponentName>('vnTransition')
  })

  it('offers unscoped gameplay components on any shape', () => {
    for (const shapeType of ['geo', 'frame', 'text', 'arrow']) {
      expect(getAddableComponents(shapeType)).toContain<ComponentName>('solid')
    }
  })

  it('returns every addable component when no shape type is given', () => {
    const all = getAddableComponents()
    expect(all).toContain<ComponentName>('vnScene')
    expect(all.length).toBe(ALL_COMPONENT_NAMES.length - 1) // minus projectile
  })
})

describe('run-reset hooks', () => {
  it('are pure — they never mutate the value passed in', () => {
    for (const name of ALL_COMPONENT_NAMES) {
      const def = COMPONENT_REGISTRY[name]
      if (!def.onResetRun) continue
      const value = def.create()
      const snapshot = structuredClone(value)
      def.onResetRun(value as never)
      expect(value).toEqual(snapshot)
    }
  })

  it('clears the runtime state that used to leak between runs', () => {
    expect(COMPONENT_REGISTRY.collectible.onResetRun!({ collected: true }).collected).toBe(false)
    expect(COMPONENT_REGISTRY.gate.onResetRun!({ requires: 'key', open: true }).open).toBe(false)
    expect(COMPONENT_REGISTRY.velocity.onResetRun!({ vx: 9, vy: -4 })).toEqual({ vx: 0, vy: 0 })
    expect(COMPONENT_REGISTRY.shooter.onResetRun!(
      { interval: 2000, lastShot: 123456, speed: 350, arcHeight: 0.8 },
    ).lastShot).toBe(0)
  })

  it('restores health to full without discarding the configured maximum', () => {
    const reset = COMPONENT_REGISTRY.health.onResetRun!(
      { hp: 1, maxHp: 5, lives: 2, invincibleUntil: 999999 },
    )
    expect(reset.hp).toBe(5)
    expect(reset.maxHp).toBe(5)
    expect(reset.invincibleUntil).toBe(0)
  })
})

describe('onAdd hooks', () => {
  it('seeds patrol anchors from the shape position', () => {
    const value = COMPONENT_REGISTRY.patrol.create()
    const seeded = COMPONENT_REGISTRY.patrol.onAdd!(value, { shapeX: 40, shapeY: 90 })
    expect(seeded.ax).toBe(40)
    expect(seeded.ay).toBe(90)
    expect(seeded.bx).toBe(240)
    expect(seeded.by).toBe(90)
  })

  // Previously the inspector wrote these anchors directly into zustand state.
  it('does not mutate the value passed in', () => {
    const value = COMPONENT_REGISTRY.patrol.create()
    const snapshot = structuredClone(value)
    COMPONENT_REGISTRY.patrol.onAdd!(value, { shapeX: 40, shapeY: 90 })
    expect(value).toEqual(snapshot)
  })
})
