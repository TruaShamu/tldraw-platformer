import { describe, it, expect } from 'vitest'
import { createDefaultRule, ruleAppliesToScene } from './triggers'
import type { TriggerRule } from './triggers'

function rule(overrides: Partial<TriggerRule> = {}): TriggerRule {
  return { ...createDefaultRule(), ...overrides }
}

describe('rule scoping', () => {
  // Regression: every rule used to be evaluated in every scene, so a rule
  // authored for one genre fired while another genre's scene was playing.
  it('does not run a rule belonging to a different scene', () => {
    expect(ruleAppliesToScene(rule({ pageId: 'page:a' }), 'page:b')).toBe(false)
  })

  it('runs a rule in its own scene', () => {
    expect(ruleAppliesToScene(rule({ pageId: 'page:a' }), 'page:a')).toBe(true)
  })

  // Rules saved before scoping existed have no pageId. Treating them as global
  // preserves their original behaviour exactly.
  it('runs an unscoped rule in every scene', () => {
    const global = rule({ pageId: undefined })
    expect(ruleAppliesToScene(global, 'page:a')).toBe(true)
    expect(ruleAppliesToScene(global, 'page:b')).toBe(true)
    expect(ruleAppliesToScene(global, undefined)).toBe(true)
  })

  it('does not run a scoped rule when the current scene is unknown', () => {
    expect(ruleAppliesToScene(rule({ pageId: 'page:a' }), undefined)).toBe(false)
  })

  it('creates global rules when no scene is given', () => {
    expect(createDefaultRule().pageId).toBeUndefined()
  })

  it('scopes newly authored rules to the scene they were created in', () => {
    expect(createDefaultRule('page:a').pageId).toBe('page:a')
  })

  // An empty pageId would otherwise be stored and never match any real page.
  it('treats an empty page id as global rather than storing it', () => {
    expect(createDefaultRule('').pageId).toBeUndefined()
  })
})
