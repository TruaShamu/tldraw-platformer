import { useEditor } from 'tldraw'
import { useEffect, useState } from 'react'
import { useECS, COMPONENT_LABELS, COMPONENT_DEFAULTS } from './ecs'
import type { ComponentName, PatrolComponent, SpriteComponent, HealthComponent } from './ecs'
import { COMPONENT_REGISTRY, getAddableComponents } from './componentRegistry'
import type { FieldSpec } from './componentRegistry'
import { useSpriteStore } from './spriteStore'

/**
 * Components whose UI can't be expressed as a flat field list. Everything else
 * is rendered generically from its registry `fields` schema.
 */
const CUSTOM_EDITORS: Partial<Record<ComponentName, (id: string, value: any) => React.ReactNode>> = {
  patrol: (id, value) => <PatrolEditor id={id} patrol={value as PatrolComponent} />,
  sprite: (id, value) => <SpriteEditor id={id} sprite={value as SpriteComponent} />,
  health: (id, value) => <HealthEditor id={id} health={value as HealthComponent} />,
}

export function ComponentEditor({ inline }: { inline?: boolean } = {}) {
  const editor = useEditor()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const entities = useECS((s) => s.entities)
  const addComponent = useECS((s) => s.addComponent)
  const removeComponent = useECS((s) => s.removeComponent)
  const setComponents = useECS((s) => s.setComponents)

  // Track tldraw selection
  useEffect(() => {
    const unsub = editor.store.listen(() => {
      const selected = editor.getSelectedShapes()
      if (selected.length === 1) {
        setSelectedId(selected[0].id)
      } else {
        setSelectedId(null)
      }
    })
    return unsub
  }, [editor])

  const components = selectedId ? entities[selectedId] || {} : null
  const shape = selectedId ? editor.getShape(selectedId as any) : null

  // Components may seed themselves from the shape's position (see registry onAdd).
  const handleAddComponent = (name: ComponentName) => {
    if (!selectedId || !shape) return
    addComponent(selectedId, name, { shapeX: shape.x, shapeY: shape.y })
  }

  const tagStyle = (active: boolean): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '3px 8px',
    borderRadius: 4,
    fontSize: 11,
    fontFamily: 'monospace',
    cursor: 'pointer',
    border: active ? '1px solid #16c79a' : '1px solid #333',
    background: active ? 'rgba(22, 199, 154, 0.15)' : 'rgba(255,255,255,0.03)',
    color: active ? '#16c79a' : '#666',
    transition: 'all 0.15s',
  })

  if (!inline && !open) {
    return (
      <button
        onClick={() => setOpen(true)}
        style={{
          position: 'absolute',
          top: 12,
          left: 12,
          zIndex: 1000,
          background: '#1a1a2e',
          color: '#16c79a',
          border: '2px solid #16c79a',
          padding: '6px 12px',
          borderRadius: 6,
          fontFamily: 'monospace',
          fontSize: 12,
          fontWeight: 'bold',
          cursor: 'pointer',
        }}
      >
        🧩 ECS
      </button>
    )
  }

  const wrapperStyle: React.CSSProperties = inline ? {} : {
    position: 'absolute',
    top: 60,
    left: 12,
    zIndex: 1000,
    background: '#1a1a2e',
    border: '2px solid #16c79a',
    borderRadius: 10,
    padding: 14,
    fontFamily: 'monospace',
    fontSize: 12,
    color: '#e0e0e0',
    minWidth: 220,
    maxHeight: '70vh',
    overflowY: 'auto',
  }

  return (
    <div style={wrapperStyle}>
      {!inline && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <span style={{ color: '#16c79a', fontWeight: 'bold', fontSize: 13 }}>🧩 Component Editor</span>
          <button
            onClick={() => setOpen(false)}
            style={{
              background: 'none', border: '1px solid #333', color: '#999',
              padding: '2px 6px', borderRadius: 4, cursor: 'pointer', fontSize: 10,
            }}
          >✕</button>
        </div>
      )}
      {inline && (
        <div style={{ color: '#16c79a', fontWeight: 'bold', fontSize: 13, marginBottom: 10 }}>🧩 Components</div>
      )}

      {!selectedId && (
        <div style={{ color: '#555', fontStyle: 'italic', fontSize: 11 }}>
          Select a shape to edit its components
        </div>
      )}

      {selectedId && shape && (
        <>
          <div style={{ color: '#888', marginBottom: 8, fontSize: 11 }}>
            <strong style={{ color: '#e0e0e0' }}>{shape.type}</strong> · {shape.id.slice(0, 12)}…
          </div>

          {/* Active components */}
          <div style={{ marginBottom: 10 }}>
            <div style={{ color: '#888', fontSize: 10, marginBottom: 4 }}>ACTIVE</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {Object.keys(components || {}).length === 0 && (
                <span style={{ color: '#444', fontSize: 10, fontStyle: 'italic' }}>none</span>
              )}
              {Object.keys(components || {}).map((name) => {
                const info = COMPONENT_LABELS[name as ComponentName]
                return (
                  <span
                    key={name}
                    style={tagStyle(true)}
                    onClick={() => removeComponent(selectedId, name as ComponentName)}
                    title={`${info.description} — click to remove`}
                  >
                    {info.emoji} {info.label} ×
                  </span>
                )
              })}
            </div>
          </div>

          {/* Available components */}
          <div>
            <div style={{ color: '#888', fontSize: 10, marginBottom: 4 }}>ADD</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {getAddableComponents(shape.type).filter((n) => !components?.[n]).map((name) => {
                const info = COMPONENT_LABELS[name]
                return (
                  <span
                    key={name}
                    style={tagStyle(false)}
                    onClick={() => handleAddComponent(name)}
                    title={info.description}
                  >
                    {info.emoji} {info.label} +
                  </span>
                )
              })}
            </div>
          </div>

          {/* Per-component config — driven by the registry, so every component
              with a field schema gets an editor without touching this file. */}
          {(Object.keys(components || {}) as ComponentName[])
            .filter((name) => COMPONENT_REGISTRY[name])
            .map((name) => (
              <ComponentConfigPanel
                key={name}
                id={selectedId}
                name={name}
                value={components![name]}
              />
            ))}

          {/* Quick presets */}
          <div style={{ marginTop: 10, borderTop: '1px solid #2a2a3e', paddingTop: 8 }}>
            <div style={{ color: '#888', fontSize: 10, marginBottom: 4 }}>PRESETS</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              <PresetButton label="🏃 Player" onClick={() => {
                setComponents(selectedId, {
                  velocity: COMPONENT_DEFAULTS.velocity(),
                  gravity: COMPONENT_DEFAULTS.gravity(),
                  input: COMPONENT_DEFAULTS.input(),
                })
              }} />
              <PresetButton label="🧱 Platform" onClick={() => {
                setComponents(selectedId, { solid: COMPONENT_DEFAULTS.solid() })
              }} />
              <PresetButton label="👾 Enemy" onClick={() => {
                const p = COMPONENT_DEFAULTS.patrol()
                p.ax = shape.x; p.ay = shape.y
                p.bx = shape.x + 200; p.by = shape.y
                setComponents(selectedId, { patrol: p, deadly: COMPONENT_DEFAULTS.deadly() })
              }} />
              <PresetButton label="⭐ Pickup" onClick={() => {
                setComponents(selectedId, { collectible: COMPONENT_DEFAULTS.collectible() })
              }} />
              <PresetButton label="🚪 Gate" onClick={() => {
                setComponents(selectedId, { solid: COMPONENT_DEFAULTS.solid(), gate: COMPONENT_DEFAULTS.gate() })
              }} />
              <PresetButton label="🪨 Boulder" onClick={() => {
                setComponents(selectedId, {
                  velocity: COMPONENT_DEFAULTS.velocity(),
                  gravity: COMPONENT_DEFAULTS.gravity(),
                  solid: COMPONENT_DEFAULTS.solid(),
                  pushable: COMPONENT_DEFAULTS.pushable(),
                })
              }} />
              <PresetButton label="🗡️ Saw Blade" onClick={() => {
                const p = COMPONENT_DEFAULTS.patrol()
                p.ax = shape.x; p.ay = shape.y
                p.bx = shape.x + 200; p.by = shape.y
                setComponents(selectedId, { patrol: p, deadly: COMPONENT_DEFAULTS.deadly(), solid: COMPONENT_DEFAULTS.solid() })
              }} />
              <PresetButton label="🔥 Fire Mage" onClick={() => {
                const p = COMPONENT_DEFAULTS.patrol()
                p.ax = shape.x; p.ay = shape.y
                p.bx = shape.x + 150; p.by = shape.y
                p.speed = 0.8
                setComponents(selectedId, {
                  patrol: p,
                  deadly: COMPONENT_DEFAULTS.deadly(),
                  shooter: COMPONENT_DEFAULTS.shooter(),
                })
              }} />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function PresetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: 'rgba(255,255,255,0.05)',
        border: '1px solid #333',
        color: '#aaa',
        padding: '3px 8px',
        borderRadius: 4,
        fontSize: 10,
        fontFamily: 'monospace',
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  )
}

function PatrolEditor({ id, patrol }: { id: string; patrol: PatrolComponent }) {
  const setComponents = useECS((s) => s.setComponents)
  const entities = useECS((s) => s.entities)

  const update = (field: keyof PatrolComponent, value: number) => {
    const c = { ...entities[id] }
    c.patrol = { ...patrol, [field]: value }
    setComponents(id, c)
  }

  const inputStyle: React.CSSProperties = {
    width: 50, background: '#111', border: '1px solid #333', color: '#e0e0e0',
    padding: '2px 4px', borderRadius: 3, fontSize: 10, fontFamily: 'monospace',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <label>Speed: <input type="number" value={patrol.speed} step={0.5} style={inputStyle}
          onChange={(e) => update('speed', Number(e.target.value))} /></label>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <label>B offset X: <input type="number" value={patrol.bx - patrol.ax} step={10} style={inputStyle}
          onChange={(e) => update('bx', patrol.ax + Number(e.target.value))} /></label>
        <label>Y: <input type="number" value={patrol.by - patrol.ay} step={10} style={inputStyle}
          onChange={(e) => update('by', patrol.ay + Number(e.target.value))} /></label>
      </div>
    </div>
  )
}

function SpriteEditor({ id, sprite }: { id: string; sprite: SpriteComponent }) {
  const setComponents = useECS((s) => s.setComponents)
  const entities = useECS((s) => s.entities)
  const spriteLib = useSpriteStore((s) => s.sprites)
  const spriteKeys = Object.keys(spriteLib)
  const currentUrl = sprite.key ? spriteLib[sprite.key] : undefined

  const update = (key: string) => {
    const c = { ...entities[id] }
    c.sprite = { ...sprite, key }
    setComponents(id, c)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 10 }}>
      {currentUrl && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <img src={currentUrl} alt={sprite.key} style={{
            width: 32, height: 32, objectFit: 'contain',
            imageRendering: 'pixelated', background: '#111',
            borderRadius: 3, border: '1px solid #333',
          }} />
          <span style={{ color: '#c084fc' }}>{sprite.key}</span>
        </div>
      )}

      {spriteKeys.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {spriteKeys.map((key) => (
            <div
              key={key}
              onClick={() => update(key)}
              style={{
                padding: 3, borderRadius: 4, cursor: 'pointer',
                border: key === sprite.key ? '2px solid #c084fc' : '1px solid #333',
                background: key === sprite.key ? 'rgba(192,132,252,0.15)' : 'transparent',
              }}
            >
              <img src={spriteLib[key]} alt={key} style={{
                width: 28, height: 28, objectFit: 'contain',
                imageRendering: 'pixelated',
              }} />
            </div>
          ))}
        </div>
      ) : (
        <div style={{ color: '#555', fontStyle: 'italic' }}>
          No sprites in library. Open 🎨 Sprites to upload.
        </div>
      )}

      <input
        value={sprite.key}
        onChange={(e) => update(e.target.value)}
        placeholder="sprite key..."
        style={{
          width: '100%', background: '#111', border: '1px solid #333', color: '#e0e0e0',
          padding: '4px 6px', borderRadius: 3, fontSize: 10, fontFamily: 'monospace',
        }}
      />
    </div>
  )
}

// ──────────────────────────────────────────────
// Generic, schema-driven component config
// ──────────────────────────────────────────────

const fieldInputStyle: React.CSSProperties = {
  background: '#111', border: '1px solid #333', color: '#e0e0e0',
  padding: '2px 4px', borderRadius: 3, fontSize: 10, fontFamily: 'monospace',
}

function ComponentConfigPanel({ id, name, value }: { id: string; name: ComponentName; value: any }) {
  const def = COMPONENT_REGISTRY[name]
  const custom = CUSTOM_EDITORS[name]
  const fields = def.fields ?? []

  // Nothing to configure — pure runtime state or a marker component.
  if (!custom && fields.length === 0) return null

  return (
    <div style={{ marginTop: 10, padding: 8, background: 'rgba(255,255,255,0.03)', borderRadius: 6 }}>
      <div style={{ color: '#888', fontSize: 10, marginBottom: 4 }}>
        {def.emoji} {def.label.toUpperCase()}
      </div>
      {custom?.(id, value)}
      {fields.length > 0 && (
        <div style={{
          display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 10,
          marginTop: custom ? 6 : 0,
        }}>
          {fields.map((field) => (
            <FieldEditor key={field.key} id={id} name={name} field={field} value={value} />
          ))}
        </div>
      )}
    </div>
  )
}

function FieldEditor({ id, name, field, value }: {
  id: string
  name: ComponentName
  field: FieldSpec
  value: any
}) {
  const setComponents = useECS((s) => s.setComponents)
  const entities = useECS((s) => s.entities)

  const update = (next: unknown) => {
    const components = { ...entities[id] }
    ;(components as any)[name] = { ...value, [field.key]: next }
    setComponents(id, components)
  }

  const current = value?.[field.key]

  if (field.kind === 'boolean') {
    return (
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <input
          type="checkbox"
          checked={Boolean(current)}
          onChange={(e) => update(e.target.checked)}
        />
        {field.label}
      </label>
    )
  }

  if (field.kind === 'enum') {
    return (
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        {field.label}:
        <select
          value={String(current ?? field.options[0])}
          onChange={(e) => update(e.target.value)}
          style={fieldInputStyle}
        >
          {field.options.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </label>
    )
  }

  if (field.kind === 'number') {
    return (
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        {field.label}:
        <input
          type="number"
          value={current ?? ''}
          step={field.step}
          min={field.min}
          max={field.max}
          onChange={(e) => update(e.target.value === '' ? undefined : Number(e.target.value))}
          style={{ ...fieldInputStyle, width: 60 }}
        />
      </label>
    )
  }

  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%' }}>
      {field.label}:
      <input
        value={String(current ?? '')}
        placeholder={field.placeholder}
        onChange={(e) => update(e.target.value)}
        style={{ ...fieldInputStyle, flex: 1, minWidth: 0 }}
      />
    </label>
  )
}

function HealthEditor({ id, health }: { id: string; health: HealthComponent }) {
  const setComponents = useECS((s) => s.setComponents)
  const entities = useECS((s) => s.entities)

  const update = (field: keyof HealthComponent, value: number) => {
    const c = { ...entities[id] }
    c.health = { ...health, [field]: value }
    if (field === 'maxHp') c.health!.hp = Math.min(c.health!.hp, value)
    setComponents(id, c)
  }

  const inputStyle: React.CSSProperties = {
    width: 45, background: '#111', border: '1px solid #333', color: '#e0e0e0',
    padding: '2px 4px', borderRadius: 3, fontSize: 10, fontFamily: 'monospace',
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 10 }}>
      <label>HP: <input type="number" value={health.maxHp} min={1} style={inputStyle}
        onChange={(e) => update('maxHp', Number(e.target.value))} /></label>
      <label>Lives: <input type="number" value={health.lives} min={1} style={inputStyle}
        onChange={(e) => update('lives', Number(e.target.value))} /></label>
    </div>
  )
}
