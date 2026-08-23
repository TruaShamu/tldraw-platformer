import { toRichText, createShapeId } from 'tldraw'
import type { Editor, TLPageId } from 'tldraw'
import { useECS } from '../ecs'
import { useTriggerStore, createDefaultRule } from '../triggers'
import type { TriggerRule } from '../triggers'
import { useSceneStore } from '../sceneConfig'

// ──────────────────────────────────────────────
// Clicker demo scene
//
// A worked example of a genre with no spatial simulation. Everything here is
// authored through the same primitives the editor exposes — a `clickable`
// component, `on_event: shape_clicked` rules, expressions over game variables,
// and `set_text` to draw state onto the canvas. Nothing is special-cased in the
// engine for clickers.
//
// It doubles as reference material: this is the shape a generated project
// should take.
// ──────────────────────────────────────────────

const COOKIE = 'cookie'
const BUY = 'buy'
const FARM = 'farm'
const PAGE_NAME = '🍪 Clicker'

function textShape(editor: Editor, x: number, y: number, text: string, size: 'm' | 'l' | 'xl') {
  const id = createShapeId()
  editor.createShape({
    id, type: 'text', x, y,
    props: { richText: toRichText(text), size, color: 'black' },
  })
  return id
}

export function createClickerScene(editor: Editor): TLPageId {
  const ecs = useECS.getState()
  const triggers = useTriggerStore.getState()

  // onMount can fire more than once (React StrictMode, HMR remounts). Without
  // this guard each remount appends another copy of the scene.
  const existing = editor.getPages().find((p) => p.name === PAGE_NAME)
  if (existing) return existing.id

  editor.createPage({ name: PAGE_NAME })
  const page = editor.getPages().find((p) => p.name === PAGE_NAME)!
  const pageId = page.id
  editor.setCurrentPage(pageId)

  // No physics: nothing here falls, collides, or is driven by a player body.
  useSceneStore.getState().setSceneConfig(pageId, {
    space: 'none',
    update: 'realtime',
    input: 'pointer',
  })

  // ── Shapes ──

  textShape(editor, 260, 60, '🍪 Cookie Clicker', 'xl')

  const cookieId = createShapeId()
  editor.createShape({
    id: cookieId, type: 'geo', x: 220, y: 140,
    props: { w: 220, h: 220, geo: 'ellipse', fill: 'solid', color: 'orange' },
  })

  const buyId = createShapeId()
  editor.createShape({
    id: buyId, type: 'geo', x: 520, y: 200,
    props: { w: 220, h: 90, geo: 'rectangle', fill: 'solid', color: 'light-green' },
  })

  const farmId = createShapeId()
  editor.createShape({
    id: farmId, type: 'geo', x: 520, y: 380,
    props: { w: 220, h: 90, geo: 'rectangle', fill: 'solid', color: 'light-blue' },
  })

  const coinsLabelId = textShape(editor, 220, 390, 'Cookies: 0', 'l')
  const costLabelId = textShape(editor, 520, 310, 'Upgrade: 10', 'm')
  const rateLabelId = textShape(editor, 220, 440, 'Per click: 1', 'm')
  const cpsLabelId = textShape(editor, 220, 480, 'Per second: 0', 'm')
  const farmCostLabelId = textShape(editor, 520, 490, 'Farm: 25', 'm')
  textShape(editor, 250, 540, 'Click the cookie. Buy upgrades.', 'm')

  // ── Components ──

  ecs.setComponents(cookieId, {
    clickable: { action: COOKIE, cooldown: 0, lastClick: 0, enabled: true },
    label: { name: 'Cookie' },
  })
  ecs.setComponents(buyId, {
    clickable: { action: BUY, cooldown: 0, lastClick: 0, enabled: true },
    label: { name: 'Upgrade button' },
  })
  ecs.setComponents(farmId, {
    clickable: { action: FARM, cooldown: 0, lastClick: 0, enabled: true },
    label: { name: 'Farm button' },
  })

  // ── Rules ──
  //
  // Scoped to this page so they stay inert in the platformer and VN scenes.

  const rule = (name: string, extra: Partial<TriggerRule>) =>
    triggers.addRule({ ...createDefaultRule(pageId), name, conditions: [], ...extra })

  rule('🍪 Setup', {
    once: true,
    when: { type: 'game_start' },
    actions: [
      { type: 'set_var', variable: 'cookies', valueExpr: '0' },
      { type: 'set_var', variable: 'perClick', valueExpr: '1' },
      { type: 'set_var', variable: 'cost', valueExpr: '10' },
      { type: 'set_var', variable: 'cps', valueExpr: '0' },
      { type: 'set_var', variable: 'farmCost', valueExpr: '25' },
    ],
  })

  rule('🍪 Click the cookie', {
    when: { type: 'on_event', eventName: 'shape_clicked' },
    expression: `event.action == "${COOKIE}"`,
    actions: [
      { type: 'set_var', variable: 'cookies', valueExpr: 'cookies + perClick' },
      { type: 'play_sound', value: 'collect' },
    ],
  })

  // The affordability check lives in the rule's condition, so a click that
  // cannot be paid for simply does nothing.
  rule('⬆️ Buy upgrade', {
    when: { type: 'on_event', eventName: 'shape_clicked' },
    expression: `event.action == "${BUY}" && cookies >= cost`,
    actions: [
      { type: 'set_var', variable: 'cookies', valueExpr: 'cookies - cost' },
      { type: 'set_var', variable: 'perClick', valueExpr: 'perClick + 1' },
      { type: 'set_var', variable: 'cost', valueExpr: 'round(cost * 1.5)' },
      { type: 'play_sound', value: 'win' },
    ],
  })

  rule('❌ Cannot afford', {
    when: { type: 'on_event', eventName: 'shape_clicked' },
    expression: `event.action == "${BUY}" && cookies < cost`,
    actions: [{ type: 'show_text', text: 'Not enough cookies!' }],
  })

  // Idle production. Buying a farm raises `cps`; the timer below pays it out.
  rule('🚜 Buy farm', {
    when: { type: 'on_event', eventName: 'shape_clicked' },
    expression: `event.action == "${FARM}" && cookies >= farmCost`,
    actions: [
      { type: 'set_var', variable: 'cookies', valueExpr: 'cookies - farmCost' },
      { type: 'set_var', variable: 'cps', valueExpr: 'cps + 1' },
      { type: 'set_var', variable: 'farmCost', valueExpr: 'round(farmCost * 1.6)' },
      { type: 'play_sound', value: 'win' },
    ],
  })

  // The idle tick. Every elapsed second is paid exactly once, including the
  // seconds that pass while the loop is stalled or the tab is in the
  // background — the timer owes them and catches up.
  rule('⏱️ Cookies per second', {
    when: { type: 'timer', interval: 1 },
    expression: 'cps > 0',
    actions: [
      { type: 'set_var', variable: 'cookies', valueExpr: 'cookies + cps' },
    ],
  })

  // Redraws the on-canvas labels. set_text skips the write when the text is
  // unchanged, so running this every frame is cheap.
  rule('🔤 Update display', {
    when: { type: 'var_changed' },
    actions: [
      { type: 'set_text', targetId: coinsLabelId, text: 'Cookies: {{ cookies }}' },
      { type: 'set_text', targetId: costLabelId, text: 'Upgrade: {{ cost }}' },
      { type: 'set_text', targetId: rateLabelId, text: 'Per click: {{ perClick }}' },
      { type: 'set_text', targetId: cpsLabelId, text: 'Per second: {{ cps }}' },
      { type: 'set_text', targetId: farmCostLabelId, text: 'Farm: {{ farmCost }}' },
    ],
  })

  return pageId
}
