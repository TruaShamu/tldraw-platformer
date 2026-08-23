import { describe, it, expect, beforeEach } from 'vitest'
import { useECS } from './ecs'
import { useTriggerStore } from './triggers'
import {
  exitScene,
  requestSceneChange,
  consumeSceneChangeRequest,
  requestStopRun,
  consumeStopRunRequest,
} from './runLifecycle'
import type { TLPageId } from 'tldraw'

const PAGE_A = 'page:a' as TLPageId
const PAGE_B = 'page:b' as TLPageId

beforeEach(() => {
  useECS.setState({ entities: {}, score: 0, playerDead: false })
  useTriggerStore.setState({ rules: [], gameVars: {}, floatingTexts: [] })
  consumeSceneChangeRequest()
  consumeStopRunRequest()
})

describe('deferred scene transitions', () => {
  it('reports no pending transition by default', () => {
    expect(consumeSceneChangeRequest()).toBeNull()
  })

  it('returns the requested page exactly once', () => {
    requestSceneChange(PAGE_A)
    expect(consumeSceneChangeRequest()).toBe(PAGE_A)
    expect(consumeSceneChangeRequest()).toBeNull()
  })

  // A trigger firing twice in one step must not queue two transitions.
  it('keeps only the most recent request', () => {
    requestSceneChange(PAGE_A)
    requestSceneChange(PAGE_B)
    expect(consumeSceneChangeRequest()).toBe(PAGE_B)
    expect(consumeSceneChangeRequest()).toBeNull()
  })

  it('tracks stop requests independently of scene requests', () => {
    requestSceneChange(PAGE_A)
    expect(consumeStopRunRequest()).toBe(false)
    requestStopRun()
    expect(consumeSceneChangeRequest()).toBe(PAGE_A)
    expect(consumeStopRunRequest()).toBe(true)
  })
})

describe('exitScene preserves run-tier state', () => {
  // The whole point of mixed-genre projects: a VN scene sets a flag, a
  // platformer scene reads it after the transition.
  it('keeps gameVars across a scene boundary', () => {
    useTriggerStore.setState({ gameVars: { hasKey: true, trust: 3 } })

    exitScene()

    expect(useTriggerStore.getState().gameVars).toEqual({ hasKey: true, trust: 3 })
  })

  it('keeps the accumulated score across a scene boundary', () => {
    useECS.setState({ score: 250 })

    exitScene()

    expect(useECS.getState().score).toBe(250)
  })

  it('keeps once-per-run latches so a `once` rule cannot re-fire per scene', () => {
    useTriggerStore.setState({
      rules: [{ id: 'r1', enabled: true, once: true, _fired: true, when: { type: 'always' }, actions: [] } as any],
    })

    exitScene()

    expect(useTriggerStore.getState().rules[0]._fired).toBe(true)
  })

  it('still clears per-entity runtime state', () => {
    useECS.getState().setComponents('e1', {
      collectible: { collected: true },
      velocity: { vx: 7, vy: 2 },
    })
    useECS.setState({ playerDead: true })

    exitScene()

    const entity = useECS.getState().entities.e1
    expect(entity.collectible!.collected).toBe(false)
    expect(entity.velocity).toEqual({ vx: 0, vy: 0 })
    expect(useECS.getState().playerDead).toBe(false)
  })
})

describe('trigger store tiering', () => {
  it('clearTransientState drops screen ephemera but not run state', () => {
    useTriggerStore.setState({
      gameVars: { score: 5 },
      floatingTexts: [{ text: 'hi', x: 0, y: 0, expiresAt: Date.now() + 1000 }],
      rules: [{ id: 'r1', enabled: true, once: true, _fired: true, when: { type: 'always' }, actions: [] } as any],
    })

    useTriggerStore.getState().clearTransientState()

    const state = useTriggerStore.getState()
    expect(state.floatingTexts).toEqual([])
    expect(state.gameVars).toEqual({ score: 5 })
    expect(state.rules[0]._fired).toBe(true)
  })

  it('resetRuntime clears run state', () => {
    useTriggerStore.setState({
      gameVars: { score: 5 },
      floatingTexts: [{ text: 'hi', x: 0, y: 0, expiresAt: Date.now() + 1000 }],
      rules: [{ id: 'r1', enabled: true, once: true, _fired: true, when: { type: 'always' }, actions: [] } as any],
    })

    useTriggerStore.getState().resetRuntime()

    const state = useTriggerStore.getState()
    expect(state.gameVars).toEqual({})
    expect(state.floatingTexts).toEqual([])
    expect(state.rules[0]._fired).toBe(false)
  })
})

describe('ecs reset tiering', () => {
  it('resetEntities preserves score, reset clears it', () => {
    useECS.setState({ score: 99 })
    useECS.getState().resetEntities()
    expect(useECS.getState().score).toBe(99)

    useECS.getState().reset()
    expect(useECS.getState().score).toBe(0)
  })
})
