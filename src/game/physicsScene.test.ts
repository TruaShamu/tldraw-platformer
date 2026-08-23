import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  initPhysicsWorld, destroyPhysicsWorld, syncEntitiesToPhysics, getBody,
} from './physicsWorld'
import { useECS } from './ecs'
import { HeadlessSceneView } from './headlessSceneView'

// ──────────────────────────────────────────────
// Scene isolation for physics
//
// A mixed-genre project keeps every scene's entities in one ECS store, but a
// scene view must only ever expose its own. Without that filter the bodies of
// one scene leak into another's world — a clicker's buttons become invisible
// walls in the platformer.
//
// The invariant now lives in the port (`getTransform` returns undefined for
// anything out of scene), so this exercises it through a real adapter rather
// than a hand-rolled fake.
// ──────────────────────────────────────────────

const HERE = 'shape:here'
const ELSEWHERE = 'shape:elsewhere'

/** Only `HERE` exists in this scene; `ELSEWHERE` is authored on another page. */
function sceneWithOnlyHere(): HeadlessSceneView {
  const view = new HeadlessSceneView('page:current')
  view.add({ id: HERE, x: 0, y: 0, w: 50, h: 50 })
  return view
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
    syncEntitiesToPhysics(sceneWithOnlyHere())
    expect(getBody(HERE)).toBeDefined()
  })

  it('does not build a body for an entity on another page', () => {
    useECS.getState().setComponents(ELSEWHERE, { solid: {} } as any)
    syncEntitiesToPhysics(sceneWithOnlyHere())
    expect(getBody(ELSEWHERE)).toBeUndefined()
  })

  it('keeps another scene from walling off this one', () => {
    useECS.getState().setComponents(HERE, { solid: {} } as any)
    useECS.getState().setComponents(ELSEWHERE, { clickable: { action: 'buy' } } as any)

    syncEntitiesToPhysics(sceneWithOnlyHere())

    expect(getBody(HERE)).toBeDefined()
    expect(getBody(ELSEWHERE)).toBeUndefined()
  })
})
