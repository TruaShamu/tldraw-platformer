import { describe, it, expect, beforeEach } from 'vitest'
import { useECS, COMPONENT_DEFAULTS } from './ecs'

function resetStore() {
  useECS.setState({ entities: {}, score: 0, playerDead: false })
}

beforeEach(resetStore)

describe('addComponent', () => {
  it('attaches the registry default', () => {
    useECS.getState().addComponent('e1', 'gravity')
    expect(useECS.getState().entities.e1.gravity).toEqual(COMPONENT_DEFAULTS.gravity())
  })

  it('applies the onAdd hook when context is supplied', () => {
    useECS.getState().addComponent('e1', 'patrol', { shapeX: 10, shapeY: 20 })
    const patrol = useECS.getState().entities.e1.patrol!
    expect(patrol.ax).toBe(10)
    expect(patrol.ay).toBe(20)
    expect(patrol.bx).toBe(210)
  })

  it('falls back to the bare default when no context is supplied', () => {
    useECS.getState().addComponent('e1', 'patrol')
    expect(useECS.getState().entities.e1.patrol!.ax).toBe(0)
  })

  it('preserves components already on the entity', () => {
    useECS.getState().addComponent('e1', 'gravity')
    useECS.getState().addComponent('e1', 'solid')
    const entity = useECS.getState().entities.e1
    expect(entity.gravity).toBeDefined()
    expect(entity.solid).toBeDefined()
  })

  it('does not alias state between entities', () => {
    useECS.getState().addComponent('a', 'velocity')
    useECS.getState().addComponent('b', 'velocity')
    const { entities } = useECS.getState()
    expect(entities.a.velocity).not.toBe(entities.b.velocity)
  })
})

describe('removeComponent', () => {
  it('removes only the named component', () => {
    useECS.getState().addComponent('e1', 'gravity')
    useECS.getState().addComponent('e1', 'solid')
    useECS.getState().removeComponent('e1', 'gravity')
    const entity = useECS.getState().entities.e1
    expect(entity.gravity).toBeUndefined()
    expect(entity.solid).toBeDefined()
  })
})

describe('reset', () => {
  it('clears score and death state', () => {
    useECS.setState({ score: 40, playerDead: true })
    useECS.getState().reset()
    expect(useECS.getState().score).toBe(0)
    expect(useECS.getState().playerDead).toBe(false)
  })

  it('restores runtime state across every component that declares a reset', () => {
    useECS.getState().setComponents('e1', {
      collectible: { collected: true },
      gate: { requires: 'key', open: true },
      velocity: { vx: 5, vy: -3 },
      shooter: { interval: 2000, lastShot: 99999, speed: 350, arcHeight: 0.8 },
      health: { hp: 1, maxHp: 4, lives: 2, invincibleUntil: 88888 },
    })

    useECS.getState().reset()

    const entity = useECS.getState().entities.e1
    expect(entity.collectible!.collected).toBe(false)
    expect(entity.gate!.open).toBe(false)
    expect(entity.velocity).toEqual({ vx: 0, vy: 0 })
    expect(entity.shooter!.lastShot).toBe(0)
    // Regression: health used to survive a run boundary entirely.
    expect(entity.health!.hp).toBe(4)
    expect(entity.health!.invincibleUntil).toBe(0)
  })

  it('leaves authored configuration untouched', () => {
    useECS.getState().setComponents('e1', {
      gravity: { strength: 1.4, maxFall: 30 },
      gate: { requires: 'key', open: true },
      health: { hp: 1, maxHp: 7, lives: 5, invincibleUntil: 0 },
    })

    useECS.getState().reset()

    const entity = useECS.getState().entities.e1
    expect(entity.gravity).toEqual({ strength: 1.4, maxFall: 30 })
    expect(entity.gate!.requires).toBe('key')
    expect(entity.health!.maxHp).toBe(7)
    expect(entity.health!.lives).toBe(5)
  })

  it('keeps entities that have no resettable components', () => {
    useECS.getState().setComponents('e1', { label: { name: 'door' } })
    useECS.getState().reset()
    expect(useECS.getState().entities.e1.label!.name).toBe('door')
  })

  // Systems mutate component values in place elsewhere in the engine, so reset
  // producing new objects is what makes a fresh run observably fresh.
  it('does not mutate the previous state in place', () => {
    useECS.getState().setComponents('e1', { velocity: { vx: 5, vy: -3 } })
    const before = useECS.getState().entities.e1.velocity!

    useECS.getState().reset()

    expect(before).toEqual({ vx: 5, vy: -3 })
    expect(useECS.getState().entities.e1.velocity).not.toBe(before)
  })
})

describe('removeEntity', () => {
  it('drops the entity without disturbing its neighbours', () => {
    useECS.getState().addComponent('a', 'solid')
    useECS.getState().addComponent('b', 'solid')
    useECS.getState().removeEntity('a')
    const { entities } = useECS.getState()
    expect(entities.a).toBeUndefined()
    expect(entities.b).toBeDefined()
  })
})
