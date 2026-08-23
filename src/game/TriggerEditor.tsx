import { useState } from 'react'
import { useEditor } from 'tldraw'
import {
  useTriggerStore,
  createDefaultRule,
  WHEN_LABELS, ACTION_LABELS, COMPARE_OPS,
} from './triggers'
import type {
  TriggerRule, WhenType, ActionType, CompareOp,
  WhenClause, ActionClause, IfClause,
} from './triggers'
import { usePrefabStore } from './prefabs'
import { getKnownEventNames } from './events'
import { useECS } from './ecs'

// ── Styles ──

const inputStyle: React.CSSProperties = {
  background: '#111', border: '1px solid #333', color: '#e0e0e0',
  padding: '3px 6px', borderRadius: 3, fontSize: 10, fontFamily: 'monospace',
}

const selectStyle: React.CSSProperties = {
  ...inputStyle, padding: '2px 4px', cursor: 'pointer',
}

const smallBtn: React.CSSProperties = {
  background: 'transparent', border: '1px solid #333', color: '#888',
  padding: '2px 6px', borderRadius: 3, fontSize: 9, fontFamily: 'monospace',
  cursor: 'pointer',
}

const accentBtn = (color: string): React.CSSProperties => ({
  ...smallBtn, borderColor: `${color}60`, color,
})

// ── Shape picker helper ──

function ShapePicker({ value, onChange }: { value?: string; onChange: (id: string) => void }) {
  const editor = useEditor()
  const shapes = editor.getCurrentPageShapes()
  const entities = useECS((s) => s.entities)

  const getLabel = (s: any) => {
    const comps = entities[s.id]
    if (comps?.label?.name) return comps.label.name
    if (comps?.input) return 'Player'
    if (comps?.respawnPoint) return '🏁 Spawn'
    if (s.type === 'geo') return `geo (${Math.round(s.x)},${Math.round(s.y)})`
    return `${s.type} ${s.id.slice(-4)}`
  }

  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} style={{ ...selectStyle, maxWidth: 140 }}>
      <option value="">— pick shape —</option>
      {shapes.map((s) => (
        <option key={s.id} value={s.id}>{getLabel(s)}</option>
      ))}
    </select>
  )
}

function PagePicker({ value, onChange }: { value?: string; onChange: (id: string) => void }) {
  const editor = useEditor()
  const pages = editor.getPages()
  const currentPageId = editor.getCurrentPageId()

  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} style={{ ...selectStyle, maxWidth: 140 }}>
      <option value="">— pick scene —</option>
      {pages.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}{p.id === currentPageId ? ' (current)' : ''}
        </option>
      ))}
    </select>
  )
}

// ── WHEN editor ──

function WhenEditor({ when, onChange }: { when: WhenClause; onChange: (w: WhenClause) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ color: '#f9a826', fontSize: 9, fontWeight: 'bold' }}>WHEN</span>
        <select
          value={when.type}
          onChange={(e) => onChange({ ...when, type: e.target.value as WhenType })}
          style={selectStyle}
        >
          {Object.entries(WHEN_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>

      {/* Extra fields based on type */}
      {when.type === 'player_touches' && (
        <div style={{ display: 'flex', gap: 4, alignItems: 'center', paddingLeft: 12 }}>
          <span style={{ color: '#666', fontSize: 9 }}>shape:</span>
          <ShapePicker value={when.targetId} onChange={(id) => onChange({ ...when, targetId: id })} />
        </div>
      )}
      {when.type === 'timer' && (
        <div style={{ display: 'flex', gap: 4, alignItems: 'center', paddingLeft: 12 }}>
          <span style={{ color: '#666', fontSize: 9 }}>every</span>
          <input type="number" value={when.interval ?? 5} min={0.5} step={0.5}
            style={{ ...inputStyle, width: 50 }}
            onChange={(e) => onChange({ ...when, interval: Number(e.target.value) })} />
          <span style={{ color: '#666', fontSize: 9 }}>sec</span>
        </div>
      )}
      {when.type === 'timer_once' && (
        <div style={{ display: 'flex', gap: 4, alignItems: 'center', paddingLeft: 12 }}>
          <span style={{ color: '#666', fontSize: 9 }}>after</span>
          <input type="number" value={when.delay ?? 3} min={0.1} step={0.5}
            style={{ ...inputStyle, width: 50 }}
            onChange={(e) => onChange({ ...when, delay: Number(e.target.value) })} />
          <span style={{ color: '#666', fontSize: 9 }}>sec</span>
        </div>
      )}
      {when.type === 'score_reached' && (
        <div style={{ display: 'flex', gap: 4, alignItems: 'center', paddingLeft: 12 }}>
          <span style={{ color: '#666', fontSize: 9 }}>score ≥</span>
          <input type="number" value={when.threshold ?? 10} min={1}
            style={{ ...inputStyle, width: 50 }}
            onChange={(e) => onChange({ ...when, threshold: Number(e.target.value) })} />
        </div>
      )}
      {(when.type === 'on_event' || when.type === 'on_enter_scene' ||
        when.type === 'on_line_shown' || when.type === 'on_choice') && (
        <EventNamePicker when={when} onChange={onChange} />
      )}
    </div>
  )
}

/**
 * Names the event a rule listens for. Offers every name the engine emits plus
 * any the author has invented, while still allowing free text so a rule can be
 * written before the emitting rule exists.
 */
function EventNamePicker({ when, onChange }: { when: WhenClause; onChange: (w: WhenClause) => void }) {
  const listId = 'event-names'
  const legacyDefault =
    when.type === 'on_enter_scene' ? 'vn_scene_entered'
      : when.type === 'on_line_shown' ? 'vn_line_shown'
        : when.type === 'on_choice' ? 'vn_choice_picked'
          : ''

  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center', paddingLeft: 12 }}>
      <span style={{ color: '#666', fontSize: 9 }}>event:</span>
      <input
        list={listId}
        value={when.eventName ?? legacyDefault}
        placeholder="shape_clicked…"
        style={{ ...inputStyle, width: 150 }}
        onChange={(e) => onChange({ ...when, eventName: e.target.value })}
      />
      <datalist id={listId}>
        {getKnownEventNames().map((n) => <option key={n} value={n} />)}
      </datalist>
    </div>
  )
}

// ── IF condition row ──

function ConditionRow({ cond, onChange, onRemove }: {
  cond: IfClause; onChange: (c: IfClause) => void; onRemove: () => void
}) {
  return (
    <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
      <input value={cond.variable} placeholder="varName"
        style={{ ...inputStyle, width: 60 }}
        onChange={(e) => onChange({ ...cond, variable: e.target.value })} />
      <select value={cond.op} style={{ ...selectStyle, width: 40 }}
        onChange={(e) => onChange({ ...cond, op: e.target.value as CompareOp })}>
        {COMPARE_OPS.map((op) => <option key={op} value={op}>{op}</option>)}
      </select>
      <input value={String(cond.value)} placeholder="value"
        style={{ ...inputStyle, width: 50 }}
        onChange={(e) => {
          const v = e.target.value
          const num = Number(v)
          onChange({ ...cond, value: v === 'true' ? true : v === 'false' ? false : isNaN(num) ? v : num })
        }} />
      <button onClick={onRemove} style={{ ...smallBtn, color: '#e94560', fontSize: 8, padding: '1px 4px' }}>✕</button>
    </div>
  )
}

// ── Action row ──

function ActionRow({ action, onChange, onRemove }: {
  action: ActionClause; onChange: (a: ActionClause) => void; onRemove: () => void
}) {
  const prefabs = usePrefabStore((s) => s.prefabs)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '4px 0',
      borderBottom: '1px solid #1a1a2e' }}>
      <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
        <select value={action.type} style={selectStyle}
          onChange={(e) => onChange({ ...action, type: e.target.value as ActionType })}>
          {Object.entries(ACTION_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <button onClick={onRemove} style={{ ...smallBtn, color: '#e94560', fontSize: 8, padding: '1px 4px' }}>✕</button>
      </div>

      {/* Contextual fields */}
      {(action.type === 'destroy' || action.type === 'teleport_player') && (
        <div style={{ paddingLeft: 8 }}>
          <ShapePicker value={action.targetId} onChange={(id) => onChange({ ...action, targetId: id })} />
        </div>
      )}

      {action.type === 'goto_vn_scene' && (
        <div style={{ paddingLeft: 8 }}>
          <ShapePicker value={action.targetId} onChange={(id) => onChange({ ...action, targetId: id })} />
        </div>
      )}

      {action.type === 'goto_scene' && (
        <div style={{ paddingLeft: 8 }}>
          <PagePicker value={action.pageId} onChange={(id) => onChange({ ...action, pageId: id })} />
        </div>
      )}

      {action.type === 'set_text' && (
        <div style={{ display: 'flex', gap: 4, paddingLeft: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <ShapePicker value={action.targetId} onChange={(id) => onChange({ ...action, targetId: id })} />
          <input
            value={action.text ?? ''}
            placeholder="Cost: {{ cost }}"
            style={{ ...inputStyle, width: 150 }}
            onChange={(e) => onChange({ ...action, text: e.target.value })}
          />
        </div>
      )}

      {action.type === 'spawn_prefab' && (
        <div style={{ display: 'flex', gap: 4, paddingLeft: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select value={action.prefabId ?? ''} style={selectStyle}
            onChange={(e) => onChange({ ...action, prefabId: e.target.value })}>
            <option value="">— prefab —</option>
            {prefabs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <span style={{ color: '#666', fontSize: 9 }}>at</span>
          <input type="number" value={action.spawnX ?? 400} style={{ ...inputStyle, width: 40 }}
            onChange={(e) => onChange({ ...action, spawnX: Number(e.target.value) })} />
          <input type="number" value={action.spawnY ?? 200} style={{ ...inputStyle, width: 40 }}
            onChange={(e) => onChange({ ...action, spawnY: Number(e.target.value) })} />
        </div>
      )}

      {action.type === 'set_var' && (
        <div style={{ display: 'flex', gap: 4, paddingLeft: 8, alignItems: 'center' }}>
          <input value={action.variable ?? ''} placeholder="varName" style={{ ...inputStyle, width: 60 }}
            onChange={(e) => onChange({ ...action, variable: e.target.value })} />
          <span style={{ color: '#666', fontSize: 9 }}>=</span>
          <input value={String(action.value ?? '')} placeholder="value" style={{ ...inputStyle, width: 60 }}
            onChange={(e) => {
              const v = e.target.value
              const num = Number(v)
              onChange({ ...action, value: v === 'true' ? true : v === 'false' ? false : isNaN(num) ? v : num })
            }} />
        </div>
      )}

      {action.type === 'show_text' && (
        <div style={{ paddingLeft: 8 }}>
          <input value={action.text ?? ''} placeholder="message..." style={{ ...inputStyle, width: '90%' }}
            onChange={(e) => onChange({ ...action, text: e.target.value })} />
        </div>
      )}

      {action.type === 'add_score' && (
        <div style={{ display: 'flex', gap: 4, paddingLeft: 8, alignItems: 'center' }}>
          <span style={{ color: '#666', fontSize: 9 }}>+</span>
          <input type="number" value={action.amount ?? 1} style={{ ...inputStyle, width: 40 }}
            onChange={(e) => onChange({ ...action, amount: Number(e.target.value) })} />
        </div>
      )}
    </div>
  )
}

// ── Single Rule Card ──

function RuleCard({ rule }: { rule: TriggerRule }) {
  const [expanded, setExpanded] = useState(false)
  const updateRule = useTriggerStore((s) => s.updateRule)
  const removeRule = useTriggerStore((s) => s.removeRule)
  const duplicateRule = useTriggerStore((s) => s.duplicateRule)

  const updateWhen = (when: WhenClause) => updateRule(rule.id, { when })

  const updateCondition = (idx: number, cond: IfClause) => {
    const conditions = [...rule.conditions]
    conditions[idx] = cond
    updateRule(rule.id, { conditions })
  }
  const removeCondition = (idx: number) => {
    updateRule(rule.id, { conditions: rule.conditions.filter((_, i) => i !== idx) })
  }
  const addCondition = () => {
    updateRule(rule.id, {
      conditions: [...rule.conditions, { variable: '', op: '==' as CompareOp, value: 0 }],
    })
  }

  const updateAction = (idx: number, action: ActionClause) => {
    const actions = [...rule.actions]
    actions[idx] = action
    updateRule(rule.id, { actions })
  }
  const removeAction = (idx: number) => {
    updateRule(rule.id, { actions: rule.actions.filter((_, i) => i !== idx) })
  }
  const addAction = () => {
    updateRule(rule.id, {
      actions: [...rule.actions, { type: 'show_text' as ActionType, text: '' }],
    })
  }

  const borderColor = rule.enabled ? '#16c79a40' : '#33333380'

  return (
    <div style={{
      border: `1px solid ${borderColor}`,
      borderRadius: 6, padding: 8,
      background: rule.enabled ? 'rgba(22,199,154,0.03)' : 'rgba(255,255,255,0.01)',
      display: 'flex', flexDirection: 'column', gap: 6,
    }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input
          type="checkbox"
          checked={rule.enabled}
          onChange={(e) => updateRule(rule.id, { enabled: e.target.checked })}
          style={{ accentColor: '#16c79a' }}
        />
        <input
          value={rule.name}
          onChange={(e) => updateRule(rule.id, { name: e.target.value })}
          style={{ ...inputStyle, flex: 1, fontWeight: 'bold', fontSize: 11 }}
        />
        <button onClick={() => setExpanded(!expanded)} style={smallBtn}>
          {expanded ? '▲' : '▼'}
        </button>
        <button onClick={() => duplicateRule(rule.id)} style={smallBtn}>📋</button>
        <button onClick={() => removeRule(rule.id)} style={accentBtn('#e94560')}>🗑</button>
      </div>

      {/* Summary line when collapsed */}
      {!expanded && (
        <div style={{ fontSize: 9, color: '#666', paddingLeft: 20 }}>
          {WHEN_LABELS[rule.when.type]}
          {rule.conditions.length > 0 && ` → IF ${rule.conditions.length} cond`}
          {` → ${rule.actions.length} action${rule.actions.length !== 1 ? 's' : ''}`}
          {rule.once && ' (once)'}
          {rule.pageId === undefined && ' · all scenes'}
        </div>
      )}

      {/* Expanded editor */}
      {expanded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingLeft: 4 }}>
          {/* WHEN */}
          <WhenEditor when={rule.when} onChange={updateWhen} />

          {/* IF conditions */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <span style={{ color: '#c084fc', fontSize: 9, fontWeight: 'bold' }}>IF</span>
              <button onClick={addCondition} style={accentBtn('#c084fc')}>+ condition</button>
            </div>
            {rule.conditions.length === 0 && (
              <div style={{ color: '#444', fontSize: 9, fontStyle: 'italic', paddingLeft: 12 }}>
                (always — no conditions)
              </div>
            )}
            {rule.conditions.map((c, i) => (
              <div key={i} style={{ paddingLeft: 12, marginBottom: 2 }}>
                <ConditionRow cond={c} onChange={(nc) => updateCondition(i, nc)} onRemove={() => removeCondition(i)} />
              </div>
            ))}
          </div>

          {/* DO actions */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <span style={{ color: '#00ff88', fontSize: 9, fontWeight: 'bold' }}>DO</span>
              <button onClick={addAction} style={accentBtn('#00ff88')}>+ action</button>
            </div>
            {rule.actions.map((a, i) => (
              <div key={i} style={{ paddingLeft: 12 }}>
                <ActionRow action={a} onChange={(na) => updateAction(i, na)} onRemove={() => removeAction(i)} />
              </div>
            ))}
          </div>

          {/* Options */}
          <div style={{
            display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap',
            paddingTop: 4, borderTop: '1px solid #1a1a2e',
          }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 9, color: '#888' }}>
              <input type="checkbox" checked={rule.once}
                onChange={(e) => updateRule(rule.id, { once: e.target.checked })}
                style={{ accentColor: '#f9a826' }} />
              Fire once only
            </label>
            <RuleScopePicker rule={rule} />
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Chooses whether a rule runs only in its own scene or in all of them.
 *
 * Rules loaded from a pre-scoping project have no pageId and are therefore
 * global; switching one to "This scene" binds it to the page being viewed.
 */
function RuleScopePicker({ rule }: { rule: TriggerRule }) {
  const editor = useEditor()
  const updateRule = useTriggerStore((s) => s.updateRule)
  const currentPageId = editor.getCurrentPageId()
  const isGlobal = rule.pageId === undefined
  const pageName = rule.pageId
    ? editor.getPage(rule.pageId as any)?.name ?? 'a deleted scene'
    : null

  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 9, color: '#888' }}>
      <span>Scope</span>
      <select
        value={isGlobal ? 'global' : 'scene'}
        onChange={(e) => updateRule(rule.id, {
          pageId: e.target.value === 'global' ? undefined : currentPageId,
        })}
        style={{
          background: '#111', border: '1px solid #333', color: '#e0e0e0',
          fontSize: 9, borderRadius: 3, padding: '1px 3px', fontFamily: 'monospace',
        }}
      >
        <option value="scene">This scene</option>
        <option value="global">All scenes</option>
      </select>
      {!isGlobal && rule.pageId !== currentPageId && (
        <span style={{ color: '#f9a826' }} title="This rule belongs to another scene and will not fire here.">
          ⚠ {pageName}
        </span>
      )}
    </label>
  )
}

// ── Preset Rules ──

function addPresetRule(preset: 'win' | 'key_door' | 'timed_spawn' | 'teleporter', pageId?: string) {
  const store = useTriggerStore.getState()
  const base = () => createDefaultRule(pageId)

  switch (preset) {
    case 'win':
      store.addRule({
        ...base(),
        name: '🏆 Win — All Collected',
        once: true,
        when: { type: 'all_collected' },
        conditions: [],
        actions: [
          { type: 'show_text', text: '🎉 You Win!' },
          { type: 'stop_game' },
        ],
      })
      break

    case 'key_door':
      store.addRule({
        ...base(),
        name: '🔑 Pick Up Key',
        once: true,
        when: { type: 'player_touches' },
        conditions: [],
        actions: [
          { type: 'set_var', variable: 'hasKey', value: true },
          { type: 'show_text', text: '🔑 Got the key!' },
        ],
      })
      store.addRule({
        ...base(),
        name: '🚪 Open Door',
        once: true,
        when: { type: 'player_touches' },
        conditions: [{ variable: 'hasKey', op: '==', value: true }],
        actions: [
          { type: 'show_text', text: '🚪 Door opened!' },
        ],
      })
      break

    case 'timed_spawn':
      store.addRule({
        ...base(),
        name: '⏱️ Spawn Enemies',
        when: { type: 'timer', interval: 8 },
        conditions: [],
        actions: [{ type: 'spawn_prefab' }],
      })
      break

    case 'teleporter':
      store.addRule({
        ...base(),
        name: '🌀 Teleport Pad',
        when: { type: 'player_touches' },
        conditions: [],
        actions: [{ type: 'teleport_player' }],
      })
      break
  }
}

// ── Main Component ──

export function TriggerEditor({ inline: _inline }: { inline?: boolean }) {
  const editor = useEditor()
  const rules = useTriggerStore((s) => s.rules)
  const addRule = useTriggerStore((s) => s.addRule)
  const gameVars = useTriggerStore((s) => s.gameVars)
  const currentPageId = editor.getCurrentPageId()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ color: '#f9a826', fontWeight: 'bold', fontSize: 13 }}>⚡ Triggers</span>
        <span style={{ color: '#444', fontSize: 9 }}>{rules.length} rule{rules.length !== 1 ? 's' : ''}</span>
      </div>

      {/* Quick presets */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        <button onClick={() => addPresetRule('win', currentPageId)} style={accentBtn('#f9a826')}>🏆 Win</button>
        <button onClick={() => addPresetRule('key_door', currentPageId)} style={accentBtn('#f9a826')}>🔑 Key+Door</button>
        <button onClick={() => addPresetRule('timed_spawn', currentPageId)} style={accentBtn('#f9a826')}>⏱️ Spawner</button>
        <button onClick={() => addPresetRule('teleporter', currentPageId)} style={accentBtn('#f9a826')}>🌀 Teleport</button>
      </div>

      {/* Add custom rule */}
      <button
        onClick={() => addRule(createDefaultRule(currentPageId))}
        style={{
          ...accentBtn('#16c79a'),
          padding: '5px 10px', fontSize: 10,
          width: '100%', textAlign: 'center',
        }}
      >
        + New Rule
      </button>

      {/* Rule list */}
      {rules.length === 0 ? (
        <div style={{ color: '#444', fontSize: 10, fontStyle: 'italic', textAlign: 'center', padding: 12 }}>
          No trigger rules yet. Add a preset or create a custom rule.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {rules.map((rule) => (
            <RuleCard key={rule.id} rule={rule} />
          ))}
        </div>
      )}

      {/* Game vars display */}
      {Object.keys(gameVars).length > 0 && (
        <div style={{
          marginTop: 8, padding: 8,
          background: 'rgba(255,255,255,0.02)',
          borderRadius: 6, border: '1px solid #1a1a2e',
        }}>
          <div style={{ color: '#888', fontSize: 9, marginBottom: 4 }}>📝 GAME VARIABLES</div>
          {Object.entries(gameVars).map(([k, v]) => (
            <div key={k} style={{ fontSize: 9, color: '#666', display: 'flex', gap: 4 }}>
              <span style={{ color: '#c084fc' }}>{k}</span>
              <span>=</span>
              <span style={{ color: '#e0e0e0' }}>{String(v)}</span>
            </div>
          ))}
        </div>
      )}

      <div style={{ color: '#444', fontSize: 8, lineHeight: 1.4, marginTop: 4 }}>
        Rules run every frame during play. Use WHEN to trigger, IF to gate, DO to act. 
        Assign shapes by selecting them in the picker.
      </div>
    </div>
  )
}
