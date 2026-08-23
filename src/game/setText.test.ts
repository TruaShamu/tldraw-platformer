import { describe, it, expect, beforeEach } from 'vitest'
import { useTriggerStore, createDefaultRule } from './triggers'
import type { TriggerRule } from './triggers'
import { runTriggerSystem } from './triggerSystem'
import { resetEvents, emit } from './events'
import type { Editor } from 'tldraw'

/**
 * Records updateShape calls against a single text shape so the assertions can
 * distinguish "wrote the right text" from "wrote at all" — the write-skip is
 * the behaviour that keeps a per-frame set_text rule cheap.
 */
function textEditor(initial: string) {
  const writes: string[] = []
  let current = initial
  const editor = {
    getShape: (id: string) => id === 'shape:label'
      ? { id, type: 'text', props: { text: current } }
      : undefined,
    updateShape: (patch: any) => { current = patch.props.text; writes.push(current) },
    getCurrentPageId: () => 'page:a',
    getCurrentPageShapes: () => [],
  } as unknown as Editor
  return { editor, writes, get current() { return current } }
}

function setRules(rules: TriggerRule[]) {
  const store = useTriggerStore.getState()
  for (const r of store.rules) store.removeRule(r.id)
  for (const r of rules) useTriggerStore.getState().addRule(r)
}

function setTextRule(text: string): TriggerRule {
  return {
    ...createDefaultRule('page:a'),
    name: 'label',
    when: { type: 'var_changed' },
    conditions: [],
    actions: [{ type: 'set_text', targetId: 'shape:label', text }],
  }
}

describe('set_text', () => {
  beforeEach(() => {
    resetEvents()
    useTriggerStore.getState().resetRuntime()
    setRules([])
  })

  it('writes a literal string to the shape', () => {
    const t = textEditor('old')
    setRules([setTextRule('hello')])

    runTriggerSystem(t.editor)

    expect(t.current).toBe('hello')
  })

  it('interpolates game variables', () => {
    const t = textEditor('')
    useTriggerStore.getState().setVar('cookies', 42)
    setRules([setTextRule('Cookies: {{ cookies }}')])

    runTriggerSystem(t.editor)

    expect(t.current).toBe('Cookies: 42')
  })

  it('evaluates expressions, not just variable names', () => {
    const t = textEditor('')
    useTriggerStore.getState().setVar('cost', 10)
    setRules([setTextRule('Next: {{ cost * 2 }}')])

    runTriggerSystem(t.editor)

    expect(t.current).toBe('Next: 20')
  })

  // This rule is expected to run every frame, so an unchanged value must not
  // touch the shape — otherwise every frame lands in the undo stack.
  it('does not write when the text is unchanged', () => {
    const t = textEditor('same')
    setRules([setTextRule('same')])

    runTriggerSystem(t.editor)
    runTriggerSystem(t.editor)

    expect(t.writes).toEqual([])
  })

  it('writes again once the value changes', () => {
    const t = textEditor('')
    useTriggerStore.getState().setVar('n', 1)
    setRules([setTextRule('n={{ n }}')])

    runTriggerSystem(t.editor)
    useTriggerStore.getState().setVar('n', 2)
    runTriggerSystem(t.editor)

    expect(t.writes).toEqual(['n=1', 'n=2'])
  })

  it('ignores a missing target shape', () => {
    const t = textEditor('')
    const rule = setTextRule('hi')
    rule.actions[0].targetId = 'shape:gone'
    setRules([rule])

    expect(() => runTriggerSystem(t.editor)).not.toThrow()
    expect(t.writes).toEqual([])
  })

  it('ignores an action with no target', () => {
    const t = textEditor('')
    const rule = setTextRule('hi')
    delete rule.actions[0].targetId
    setRules([rule])

    expect(() => runTriggerSystem(t.editor)).not.toThrow()
    expect(t.writes).toEqual([])
  })
})

describe('clicker mechanics', () => {
  beforeEach(() => {
    resetEvents()
    useTriggerStore.getState().resetRuntime()
    setRules([])
  })

  function clickerRules(): TriggerRule[] {
    return [
      {
        ...createDefaultRule('page:a'),
        name: 'click',
        when: { type: 'on_event', eventName: 'shape_clicked' },
        conditions: [],
        expression: 'event.action == "cookie"',
        actions: [{ type: 'set_var', variable: 'cookies', valueExpr: 'cookies + perClick' }],
      },
      {
        ...createDefaultRule('page:a'),
        name: 'buy',
        when: { type: 'on_event', eventName: 'shape_clicked' },
        conditions: [],
        expression: 'event.action == "buy" && cookies >= cost',
        actions: [
          { type: 'set_var', variable: 'cookies', valueExpr: 'cookies - cost' },
          { type: 'set_var', variable: 'perClick', valueExpr: 'perClick + 1' },
          { type: 'set_var', variable: 'cost', valueExpr: 'round(cost * 1.5)' },
        ],
      },
    ]
  }

  function start() {
    const store = useTriggerStore.getState()
    store.setVar('cookies', 0)
    store.setVar('perClick', 1)
    store.setVar('cost', 10)
    setRules(clickerRules())
  }

  const vars = () => useTriggerStore.getState().gameVars

  function click(action: string, editor: Editor) {
    emit('shape_clicked', { shapeId: 'shape:x', action })
    runTriggerSystem(editor)
  }

  it('accrues one cookie per click at the starting rate', () => {
    const t = textEditor('')
    start()

    for (let i = 0; i < 3; i++) click('cookie', t.editor)

    expect(vars().cookies).toBe(3)
  })

  // The two click rules are distinguished only by event.action, so this also
  // proves payload-based dispatch works.
  it('does not pay out cookies for a click on the buy button', () => {
    const t = textEditor('')
    start()

    click('buy', t.editor)

    expect(vars().cookies).toBe(0)
  })

  it('refuses an upgrade that cannot be afforded', () => {
    const t = textEditor('')
    start()

    click('buy', t.editor)

    expect(vars()).toMatchObject({ cookies: 0, perClick: 1, cost: 10 })
  })

  it('buys an upgrade and raises the price', () => {
    const t = textEditor('')
    start()
    for (let i = 0; i < 10; i++) click('cookie', t.editor)

    click('buy', t.editor)

    expect(vars()).toMatchObject({ cookies: 0, perClick: 2, cost: 15 })
  })

  it('pays out at the upgraded rate afterwards', () => {
    const t = textEditor('')
    start()
    for (let i = 0; i < 10; i++) click('cookie', t.editor)
    click('buy', t.editor)

    click('cookie', t.editor)

    expect(vars().cookies).toBe(2)
  })

  // Clicks arrive faster than the frame rate, so several land in one simulation
  // step. The event queue is drained per step, so a rule that fired only once
  // per step would silently swallow every click but the first.
  it('pays out for every click that lands in a single step', () => {
    const t = textEditor('')
    start()

    emit('shape_clicked', { shapeId: 'a', action: 'cookie' })
    emit('shape_clicked', { shapeId: 'a', action: 'cookie' })
    emit('shape_clicked', { shapeId: 'a', action: 'cookie' })
    runTriggerSystem(t.editor)

    expect(vars().cookies).toBe(3)
  })

  it('applies the IF condition to each event separately', () => {
    const t = textEditor('')
    start()

    // Only the two cookie clicks should pay out; the buy is unaffordable.
    emit('shape_clicked', { shapeId: 'a', action: 'cookie' })
    emit('shape_clicked', { shapeId: 'b', action: 'buy' })
    emit('shape_clicked', { shapeId: 'a', action: 'cookie' })
    runTriggerSystem(t.editor)

    expect(vars()).toMatchObject({ cookies: 2, perClick: 1, cost: 10 })
  })

  // A burst must not let a once-per-run rule fire more than once.
  it('fires a once rule only once within a burst', () => {
    const t = textEditor('')
    useTriggerStore.getState().setVar('n', 0)
    setRules([{
      ...createDefaultRule('page:a'),
      name: 'once',
      once: true,
      when: { type: 'on_event', eventName: 'ping' },
      conditions: [],
      actions: [{ type: 'set_var', variable: 'n', valueExpr: 'n + 1' }],
    }])

    emit('ping', {})
    emit('ping', {})
    emit('ping', {})
    runTriggerSystem(t.editor)

    expect(vars().n).toBe(1)
  })

  it('still fires a non-event rule exactly once per step', () => {
    const t = textEditor('')
    useTriggerStore.getState().setVar('n', 0)
    setRules([{
      ...createDefaultRule('page:a'),
      name: 'every step',
      when: { type: 'var_changed' },
      conditions: [],
      actions: [{ type: 'set_var', variable: 'n', valueExpr: 'n + 1' }],
    }])

    runTriggerSystem(t.editor)

    expect(vars().n).toBe(1)
  })
})
