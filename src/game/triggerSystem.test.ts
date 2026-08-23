import { describe, it, expect, beforeEach } from 'vitest'
import { useTriggerStore, createDefaultRule } from './triggers'
import type { TriggerRule } from './triggers'
import { runTriggerSystem } from './triggerSystem'
import { useECS } from './ecs'
import type { Editor } from 'tldraw'

function editorOnPage(pageId: string): Editor {
  return {
    getCurrentPageId: () => pageId,
    getShape: () => undefined,
    getCurrentPageShapes: () => [],
  } as unknown as Editor
}

function scoringRule(name: string, pageId?: string): TriggerRule {
  return {
    ...createDefaultRule(pageId),
    name,
    when: { type: 'var_changed' }, // always true, so scoping is the only filter
    conditions: [],
    actions: [{ type: 'add_score', amount: 1 }],
  }
}

function setRules(rules: TriggerRule[]) {
  const store = useTriggerStore.getState()
  for (const r of store.rules) store.removeRule(r.id)
  for (const r of rules) useTriggerStore.getState().addRule(r)
}

describe('runTriggerSystem scene scoping', () => {
  beforeEach(() => {
    useECS.getState().setScore(0)
    setRules([])
  })

  // Regression: the evaluation loop had no scene filter, so in a mixed-genre
  // project every rule fired in every scene.
  it('skips rules belonging to another scene', () => {
    setRules([scoringRule('a', 'page:a'), scoringRule('b', 'page:b')])

    runTriggerSystem(editorOnPage('page:a'))

    expect(useECS.getState().score).toBe(1)
  })

  it('runs unscoped rules in any scene', () => {
    setRules([scoringRule('global', undefined)])

    runTriggerSystem(editorOnPage('page:a'))
    runTriggerSystem(editorOnPage('page:b'))

    expect(useECS.getState().score).toBe(2)
  })

  it('runs the current scene\'s rules alongside global ones', () => {
    setRules([
      scoringRule('a', 'page:a'),
      scoringRule('b', 'page:b'),
      scoringRule('global', undefined),
    ])

    runTriggerSystem(editorOnPage('page:a'))

    expect(useECS.getState().score).toBe(2)
  })

  it('fires no rules in a scene that owns none', () => {
    setRules([scoringRule('a', 'page:a'), scoringRule('b', 'page:b')])

    runTriggerSystem(editorOnPage('page:c'))

    expect(useECS.getState().score).toBe(0)
  })
})
