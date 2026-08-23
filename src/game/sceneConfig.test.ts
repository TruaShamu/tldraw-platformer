import { describe, it, expect, beforeEach } from 'vitest'
import { useSceneStore, coerceConfig, DEFAULT_SCENE_CONFIG } from './sceneConfig'

describe('coerceConfig', () => {
  it('falls back to defaults for non-object input', () => {
    expect(coerceConfig(null)).toEqual(DEFAULT_SCENE_CONFIG)
    expect(coerceConfig('nope')).toEqual(DEFAULT_SCENE_CONFIG)
    expect(coerceConfig(undefined)).toEqual(DEFAULT_SCENE_CONFIG)
  })

  it('repairs invalid axes while preserving valid ones', () => {
    expect(coerceConfig({ space: 'none', update: 'nonsense', input: 'pointer' })).toEqual({
      space: 'none',
      update: DEFAULT_SCENE_CONFIG.update,
      input: 'pointer',
    })
  })

  it('does not return the shared default object', () => {
    const a = coerceConfig(null)
    a.space = 'none'
    expect(DEFAULT_SCENE_CONFIG.space).toBe('continuous2d')
  })
})

describe('sceneConfig store', () => {
  beforeEach(() => {
    useSceneStore.getState().reset()
  })

  it('returns the default config for a page that has never been configured', () => {
    expect(useSceneStore.getState().getSceneConfig('page:unknown')).toEqual(DEFAULT_SCENE_CONFIG)
  })

  // Existing projects are platformers; changing this default would silently
  // strip physics from every saved scene.
  it('defaults to continuous2d', () => {
    expect(DEFAULT_SCENE_CONFIG.space).toBe('continuous2d')
  })

  it('patches a single axis without disturbing the others', () => {
    useSceneStore.getState().setSceneConfig('page:a', { space: 'none' })

    const config = useSceneStore.getState().getSceneConfig('page:a')
    expect(config.space).toBe('none')
    expect(config.update).toBe(DEFAULT_SCENE_CONFIG.update)
    expect(config.input).toBe(DEFAULT_SCENE_CONFIG.input)
  })

  it('keeps scene configs independent per page', () => {
    const store = useSceneStore.getState()
    store.setSceneConfig('page:a', { space: 'none' })
    store.setSceneConfig('page:b', { space: 'continuous2d' })

    expect(useSceneStore.getState().getSceneConfig('page:a').space).toBe('none')
    expect(useSceneStore.getState().getSceneConfig('page:b').space).toBe('continuous2d')
  })

  it('replaces rather than merges when loading a project', () => {
    const store = useSceneStore.getState()
    store.setSceneConfig('page:old', { space: 'none' })
    store.loadSceneConfigs({ 'page:new': { space: 'none', update: 'realtime', input: 'pointer' } })

    expect(Object.keys(useSceneStore.getState().getAllSceneConfigs())).toEqual(['page:new'])
  })

  it('sanitises malformed persisted entries on load', () => {
    useSceneStore.getState().loadSceneConfigs({
      'page:garbage': { space: 'wormhole', update: 42, input: null },
      'page:null': null,
    })

    const state = useSceneStore.getState()
    expect(state.getSceneConfig('page:garbage')).toEqual(DEFAULT_SCENE_CONFIG)
    expect(state.getSceneConfig('page:null')).toEqual(DEFAULT_SCENE_CONFIG)
  })

  it('round-trips through save and load', () => {
    const store = useSceneStore.getState()
    store.setSceneConfig('page:a', { space: 'none', input: 'pointer' })
    store.setSceneConfig('page:b', { update: 'idle' })

    const saved = JSON.parse(JSON.stringify(useSceneStore.getState().getAllSceneConfigs()))
    useSceneStore.getState().reset()
    useSceneStore.getState().loadSceneConfigs(saved)

    expect(useSceneStore.getState().getAllSceneConfigs()).toEqual(saved)
  })

  it('clears all configs on reset so a new project does not inherit them', () => {
    useSceneStore.getState().setSceneConfig('page:a', { space: 'none' })
    useSceneStore.getState().reset()
    expect(useSceneStore.getState().getAllSceneConfigs()).toEqual({})
  })
})
