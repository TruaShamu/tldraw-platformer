import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { HeadlessSceneView } from './headlessSceneView'
import { useECS } from './ecs'
import { useTriggerStore, createDefaultRule } from './triggers'
import type { TriggerRule } from './triggers'
import { useSceneStore } from './sceneConfig'
import { usePrefabStore } from './prefabs'
import { getWorld } from './physicsWorld'
import { getActiveSpace, destroySystems } from './systems'
import { runTriggerSystem } from './triggerSystem'
import {
  startRun, stopRun, enterScene, applySceneChange,
  consumeSceneChangeRequest, consumeStopRunRequest,
} from './runLifecycle'
import { resetClock } from './clock'
import type { TLPageId } from 'tldraw'

// ──────────────────────────────────────────────
// Runtime behaviour, headless
//
// `startRun`, `enterScene` and `applySceneChange` all needed a live tldraw
// Editor before the SceneView port, so they were only ever covered indirectly
// through the browser. They are now reachable directly — which is the whole
// point of having a second adapter.
// ──────────────────────────────────────────────

const PLATFORMER = 'page:platformer' as TLPageId
const CLICKER = 'page:clicker' as TLPageId

function scene(): HeadlessSceneView {
  return new HeadlessSceneView(PLATFORMER)
}

function setRules(rules: TriggerRule[]) {
  useTriggerStore.setState({ rules: [] })
  for (const r of rules) useTriggerStore.getState().addRule(r)
}

beforeEach(() => {
  resetClock()
  useECS.setState({ entities: {}, score: 0, playerDead: false })
  useTriggerStore.setState({ rules: [], gameVars: {}, floatingTexts: [] })
  useSceneStore.getState().reset()
  useSceneStore.getState().setSceneConfig(PLATFORMER, { space: 'continuous2d' })
  useSceneStore.getState().setSceneConfig(CLICKER, { space: 'none' })
  consumeSceneChangeRequest()
  consumeStopRunRequest()
})

afterEach(() => {
  destroySystems()
})

describe('startRun', () => {
  it('builds the physics world for a continuous2d scene', () => {
    startRun(scene())
    expect(getActiveSpace()).toBe('continuous2d')
    expect(getWorld()).not.toBeNull()
  })

  // A clicker has nothing to collide with; paying for a physics world would be
  // pure waste, and a stray body would drag the camera around.
  it('builds no physics world for a scene with no spatial model', () => {
    const view = scene()
    view.setSceneId(CLICKER)

    startRun(view)

    expect(getActiveSpace()).toBe('none')
    expect(getWorld()).toBeNull()
  })

  it('clears run-tier state', () => {
    useECS.setState({ score: 99 })
    useTriggerStore.setState({ gameVars: { hasKey: true } })

    startRun(scene())

    expect(useECS.getState().score).toBe(0)
    expect(useTriggerStore.getState().gameVars).toEqual({})
  })

  it('honours an explicit starting scene', () => {
    const view = scene()
    startRun(view, CLICKER)
    expect(view.getSceneId()).toBe(CLICKER)
    expect(getActiveSpace()).toBe('none')
  })
})

describe('stopRun', () => {
  it('tears the world down', () => {
    startRun(scene())
    expect(getWorld()).not.toBeNull()

    stopRun()

    expect(getWorld()).toBeNull()
  })
})

describe('scene transitions', () => {
  it('switches the scene and rebuilds systems for its space model', () => {
    const view = scene()
    startRun(view)
    expect(getWorld()).not.toBeNull()

    applySceneChange(view, CLICKER)

    expect(view.getSceneId()).toBe(CLICKER)
    expect(getActiveSpace()).toBe('none')
    expect(getWorld()).toBeNull()
  })

  // The whole reason mixed-genre projects work: a VN scene sets a flag and a
  // platformer scene reads it after the transition.
  it('preserves gameVars and score across the transition', () => {
    const view = scene()
    startRun(view)
    useTriggerStore.getState().setVar('hasKey', true)
    useECS.getState().setScore(7)

    applySceneChange(view, CLICKER)

    expect(useTriggerStore.getState().gameVars.hasKey).toBe(true)
    expect(useECS.getState().score).toBe(7)
  })

  it('enterScene alone does not clear run-tier state', () => {
    const view = scene()
    startRun(view)
    useTriggerStore.getState().setVar('trust', 3)

    enterScene(view, CLICKER)

    expect(useTriggerStore.getState().gameVars.trust).toBe(3)
  })

  // Rules are scoped to a scene, so the same rule set must behave differently
  // either side of a transition.
  it('runs only the new scenerules after a transition', () => {
    const view = scene()
    setRules([
      { ...createDefaultRule(PLATFORMER), when: { type: 'var_changed' }, conditions: [], actions: [{ type: 'add_score', amount: 1 }] },
      { ...createDefaultRule(CLICKER), when: { type: 'var_changed' }, conditions: [], actions: [{ type: 'add_score', amount: 10 }] },
    ])
    startRun(view)

    runTriggerSystem(view)
    expect(useECS.getState().score).toBe(1)

    applySceneChange(view, CLICKER)
    runTriggerSystem(view)
    expect(useECS.getState().score).toBe(11)
  })
})

describe('actions that touch the scene', () => {
  function runAction(view: HeadlessSceneView, action: TriggerRule['actions'][number]) {
    setRules([{
      ...createDefaultRule(view.getSceneId()),
      when: { type: 'var_changed' },
      conditions: [],
      actions: [action],
    }])
    runTriggerSystem(view)
  }

  it('spawn_prefab creates an entity and registers its components', () => {
    const view = scene()
    const prefab = usePrefabStore.getState().getPrefab('prefab-star')!

    runAction(view, { type: 'spawn_prefab', prefabId: prefab.id, spawnX: 300, spawnY: 150 })

    const ids = view.getEntityIds()
    expect(ids).toHaveLength(1)
    expect(view.getTransform(ids[0])).toMatchObject({ x: 300, y: 150 })
    expect(useECS.getState().entities[ids[0]].collectible).toBeDefined()
  })

  // Regression: spawn used to create the shape and then guess which one it was
  // by taking the last on the page. `create` returning an id removes the guess.
  it('spawn_prefab registers components on the entity it just created', () => {
    const view = scene()
    const existing = view.add({ x: 0, y: 0 })

    runAction(view, { type: 'spawn_prefab', prefabId: 'prefab-star', spawnX: 10, spawnY: 20 })

    expect(useECS.getState().entities[existing]).toBeUndefined()
    const spawned = view.getEntityIds().find((id) => id !== existing)!
    expect(useECS.getState().entities[spawned].collectible).toBeDefined()
  })

  it('spawn_prefab rebases a patrol path onto the spawn point', () => {
    const view = scene()

    runAction(view, { type: 'spawn_prefab', prefabId: 'prefab-enemy', spawnX: 500, spawnY: 400 })

    const id = view.getEntityIds()[0]
    const patrol = useECS.getState().entities[id].patrol!
    expect(patrol.ax).toBe(500)
    expect(patrol.ay).toBe(400)
  })

  it('destroy removes the entity from both the scene and the ECS', () => {
    const view = scene()
    const id = view.add({ x: 0, y: 0 })
    useECS.getState().setComponents(id, { solid: {} } as never)

    runAction(view, { type: 'destroy', targetId: id })

    expect(view.getTransform(id)).toBeUndefined()
    expect(useECS.getState().entities[id]).toBeUndefined()
  })

  it('destroy ignores an entity in another scene', () => {
    const view = scene()
    const elsewhere = view.add({ scene: CLICKER, x: 0, y: 0 })
    useECS.getState().setComponents(elsewhere, { solid: {} } as never)

    runAction(view, { type: 'destroy', targetId: elsewhere })

    expect(useECS.getState().entities[elsewhere]).toBeDefined()
  })

  it('teleport_player moves the player onto the target', () => {
    const view = scene()
    const player = view.add({ x: 0, y: 0, w: 30, h: 30 })
    const target = view.add({ x: 640, y: 480, w: 10, h: 10 })
    useECS.getState().setComponents(player, { input: { moveSpeed: 5, jumpForce: 10 } } as never)

    runAction(view, { type: 'teleport_player', targetId: target })

    expect(view.getTransform(player)).toMatchObject({ x: 640, y: 480 })
  })

  it('set_text writes through to the scene', () => {
    const view = scene()
    const label = view.add({ type: 'text', text: 'x' })
    useTriggerStore.getState().setVar('cookies', 12)

    runAction(view, { type: 'set_text', targetId: label, text: 'Cookies: {{cookies}}' })

    expect(view.getText(label)).toBe('Cookies: 12')
  })
})
