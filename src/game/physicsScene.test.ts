import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  initPhysicsWorld, destroyPhysicsWorld, syncEntitiesToPhysics, getBody,
} from './physicsWorld'
import { useECS } from './ecs'
import type { Editor } from 'tldraw'

// ──────────────────────────────────────────────
// Scene isolation for physics
//
// A mixed-genre project keeps every scene's entities in one ECS store, but
// `editor.getShape()` resolves shapes on *any* page. Without a scene filter the
// bodies of one scene leak into another's world — a clicker's buttons become
// invisible walls in the platformer.
// ──────────────────────────────────────────────

const HERE = 'shape:here'
const ELSEWHERE = 'shape:elsewhere'

/** Two shapes exist, but only `HERE` is on the current page. */
function fakeEditor(): Editor {
  const shapes: Record<string, any> = {
    [HERE]: { id: HERE, type: 'geo', x: 0, y: 0 },
    [ELSEWHERE]: { id: ELSEWHERE, type: 'geo', x: 10, y: 10 },
  }
  return {
    getCurrentPageShapeIds: () => new Set([HERE]),
    getShape: (id: string) => shapes[id],
    getShapeGeometry: () => ({ bounds: { width: 50, height: 50 } }),
  } as unknown as Editor
}

describe('physics scene isolation', () => {
  beforeEach(() => {
    useECS.setState({ entities: {}, score: 0, playerDead: false })
    initPhysicsWorld()
  })

  afterEach(() => {
    destroyPhysicsWorld()
  })

  it('builds a body for an entity on the current page', () => {
    useECS.getState().setComponents(HERE, { solid: {} } as any)
    syncEntitiesToPhysics(fakeEditor())
    expect(getBody(HERE)).toBeDefined()
  })

  it('does not build a body for an entity on another page', () => {
    useECS.getState().setComponents(ELSEWHERE, { solid: {} } as any)
    syncEntitiesToPhysics(fakeEditor())
    expect(getBody(ELSEWHERE)).toBeUndefined()
  })

  it('keeps another scene from walling off this one', () => {
    useECS.getState().setComponents(HERE, { solid: {} } as any)
    useECS.getState().setComponents(ELSEWHERE, { clickable: { action: 'buy' } } as any)

    syncEntitiesToPhysics(fakeEditor())

    expect(getBody(HERE)).toBeDefined()
    expect(getBody(ELSEWHERE)).toBeUndefined()
  })
})
