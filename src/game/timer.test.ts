import { describe, it, expect, beforeEach } from 'vitest'
import { useTriggerStore, createDefaultRule } from './triggers'
import type { TriggerRule } from './triggers'
import { runTriggerSystem, resetTriggerSystemRuntime } from './triggerSystem'
import { resetClock, advanceClock } from './clock'

// ──────────────────────────────────────────────
// Timer rules
//
// A timer is a queue, not an edge. These tests pin the two properties an idle
// game depends on: every elapsed interval is eventually paid, and the schedule
// does not drift away from simulated time.
// ──────────────────────────────────────────────

const PAGE = 'page:a'

const editor = {
  getCurrentPageId: () => PAGE,
  getCurrentPageShapes: () => [],
  getShape: () => undefined,
  updateShape: () => {},
} as any

/** Advance the clock by `seconds` and run exactly one simulation step. */
function step(seconds: number) {
  advanceClock(seconds)
  runTriggerSystem(editor)
}

function addRule(extra: Partial<TriggerRule>) {
  useTriggerStore.getState().addRule({
    ...createDefaultRule(PAGE),
    name: 'tick',
    conditions: [],
    ...extra,
  } as TriggerRule)
}

const vars = () => useTriggerStore.getState().gameVars

describe('timer rules', () => {
  beforeEach(() => {
    resetClock()
    resetTriggerSystemRuntime(editor)
    useTriggerStore.setState({ rules: [] })
  })

  function tickRule(interval: number, expr = 'n + 1') {
    addRule({
      when: { type: 'timer', interval },
      actions: [{ type: 'set_var', variable: 'n', valueExpr: expr }],
    })
    useTriggerStore.getState().setVar('n', 0)
  }

  it('does not fire before the interval has elapsed', () => {
    tickRule(1)
    step(0.5)
    expect(vars().n).toBe(0)
  })

  it('fires once when exactly one interval has elapsed', () => {
    tickRule(1)
    step(1)
    expect(vars().n).toBe(1)
  })

  // The bug this suite exists for: a backgrounded tab or a long stall means
  // several intervals elapse between steps. Each one is owed.
  it('pays every interval that elapsed during a single step', () => {
    tickRule(1)
    step(10)
    expect(vars().n).toBe(10)
  })

  // Rebasing to the observation time instead of advancing by whole intervals
  // discards the overshoot on every tick, which compounds.
  it('does not drift across many small steps', () => {
    tickRule(1)
    for (let i = 0; i < 600 * 60; i++) step(1 / 60)
    expect(vars().n).toBe(600)
  })

  it('keeps sub-interval remainders instead of discarding them', () => {
    tickRule(1)
    step(0.7)
    step(0.7) // 1.4s total — one whole interval, 0.4s carried
    expect(vars().n).toBe(1)
    step(0.7) // 2.1s total
    expect(vars().n).toBe(2)
  })

  // A huge gap must not lock the frame replaying thousands of rule bodies,
  // but the debt is deferred rather than forgiven.
  it('caps catch-up per step yet still pays the backlog', () => {
    tickRule(1)
    step(500)
    expect(vars().n).toBe(60)

    // Subsequent steps drain the remainder without any further time passing.
    for (let i = 0; i < 20; i++) step(0)
    expect(vars().n).toBe(500)
  })

  it('scales catch-up by the payout expression', () => {
    addRule({
      when: { type: 'timer', interval: 1 },
      actions: [{ type: 'set_var', variable: 'cookies', valueExpr: 'cookies + cps' }],
    })
    useTriggerStore.getState().setVar('cookies', 0)
    useTriggerStore.getState().setVar('cps', 3)

    step(5)
    expect(vars().cookies).toBe(15)
  })

  // A tick whose IF declined has still elapsed. If the schedule did not
  // advance, buying a generator would pay out for the whole run at once.
  it('does not bank ticks that failed their condition', () => {
    addRule({
      when: { type: 'timer', interval: 1 },
      expression: 'hasGenerator == 1',
      actions: [{ type: 'set_var', variable: 'cookies', valueExpr: 'cookies + 1' }],
    })
    useTriggerStore.getState().setVar('cookies', 0)
    useTriggerStore.getState().setVar('hasGenerator', 0)

    step(10)
    expect(vars().cookies).toBe(0)

    useTriggerStore.getState().setVar('hasGenerator', 1)
    step(1)

    // Exactly the one second that passed, not the ten that were declined.
    expect(vars().cookies).toBe(1)
  })

  it('treats a zero interval as the smallest safe interval rather than hanging', () => {
    tickRule(0)
    step(1)
    expect(vars().n).toBeGreaterThan(0)
    expect(vars().n).toBeLessThanOrEqual(60)
  })

  it('restarts the schedule when the run restarts', () => {
    tickRule(1)
    step(3)
    expect(vars().n).toBe(3)

    resetClock()
    resetTriggerSystemRuntime(editor)
    useTriggerStore.getState().setVar('n', 0)

    step(0.5)
    expect(vars().n).toBe(0)
    step(0.5)
    expect(vars().n).toBe(1)
  })
})
