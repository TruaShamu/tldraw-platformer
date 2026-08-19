import { useEditor } from 'tldraw'
import { useState } from 'react'
import { usePrefabStore, cloneComponents } from './prefabs'
import type { Prefab, PrefabShapeConfig } from './prefabs'
import { useECS, COMPONENT_DEFAULTS, COMPONENT_LABELS } from './ecs'
import type { ComponentName } from './ecs'
import { PLAYER_TYPE, COLLECTIBLE_TYPE } from './types'

export function PrefabPalette({ inline }: { inline?: boolean } = {}) {
  const editor = useEditor()
  const [open, setOpen] = useState(false)
  const prefabs = usePrefabStore((s) => s.prefabs)
  const addPrefab = usePrefabStore((s) => s.addPrefab)
  const removePrefab = usePrefabStore((s) => s.removePrefab)
  const store = useECS.getState

  const [saveName, setSaveName] = useState('')
  const [saveEmoji, setSaveEmoji] = useState('🎮')
  const [showSave, setShowSave] = useState(false)

  const stampPrefab = (prefab: Prefab) => {
    // Place at center of viewport
    const camera = editor.getCamera()
    const cx = (-camera.x + window.innerWidth / 2) / camera.z
    const cy = (-camera.y + window.innerHeight / 2) / camera.z
    const x = cx - prefab.shape.w / 2
    const y = cy - prefab.shape.h / 2

    // Create shape based on type
    if (prefab.shape.type === PLAYER_TYPE) {
      editor.createShape({ type: PLAYER_TYPE, x, y })
    } else if (prefab.shape.type === COLLECTIBLE_TYPE) {
      editor.createShape({ type: COLLECTIBLE_TYPE, x, y })
    } else {
      editor.createShape({
        type: 'geo',
        x, y,
        props: {
          w: prefab.shape.w,
          h: prefab.shape.h,
          color: prefab.shape.color as any,
          fill: (prefab.shape.fill ?? 'solid') as any,
          geo: (prefab.shape.geo ?? 'rectangle') as any,
        },
      })
    }

    // Find the just-created shape and register components
    const shapes = editor.getCurrentPageShapes()
    const newShape = shapes[shapes.length - 1]
    if (newShape) {
      const components = cloneComponents(prefab.components)
      // Fix patrol anchors to the actual spawn position
      if (components.patrol) {
        const origOffX = components.patrol.bx - components.patrol.ax
        const origOffY = components.patrol.by - components.patrol.ay
        components.patrol.ax = x
        components.patrol.ay = y
        components.patrol.bx = x + origOffX
        components.patrol.by = y + origOffY
      }
      useECS.getState().setComponents(newShape.id, components)
    }
  }

  const saveSelectedAsPrefab = () => {
    const selected = editor.getSelectedShapes()
    if (selected.length !== 1 || !saveName.trim()) return

    const shape = selected[0]
    const geo = editor.getShapeGeometry(shape)
    const components = useECS.getState().entities[shape.id] || {}

    const shapeConfig: PrefabShapeConfig = {
      type: shape.type,
      w: geo.bounds.width,
      h: geo.bounds.height,
      color: (shape.props as any)?.color ?? 'grey',
      fill: (shape.props as any)?.fill ?? 'solid',
      geo: (shape.props as any)?.geo ?? 'rectangle',
    }

    const prefab: Prefab = {
      id: `custom-${Date.now()}`,
      name: saveName.trim(),
      emoji: saveEmoji,
      description: `Custom: ${Object.keys(components).join(', ')}`,
      shape: shapeConfig,
      components: cloneComponents(components),
    }

    addPrefab(prefab)
    setSaveName('')
    setShowSave(false)
  }

  const panelStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: 54,
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: 1000,
    background: '#1a1a2e',
    border: '2px solid #f9a826',
    borderRadius: 12,
    padding: 14,
    fontFamily: 'monospace',
    fontSize: 12,
    color: '#e0e0e0',
    maxWidth: '90vw',
  }

  if (!inline && !open) {
    return (
      <button
        onClick={() => setOpen(true)}
        style={{
          position: 'absolute',
          bottom: 12,
          right: 12,
          zIndex: 1000,
          background: '#1a1a2e',
          color: '#f9a826',
          border: '2px solid #f9a826',
          padding: '6px 12px',
          borderRadius: 6,
          fontFamily: 'monospace',
          fontSize: 12,
          fontWeight: 'bold',
          cursor: 'pointer',
        }}
      >
        📦 Prefabs
      </button>
    )
  }

  const wrapperStyle: React.CSSProperties = inline ? {} : panelStyle

  return (
    <div style={wrapperStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <span style={{ color: '#f9a826', fontWeight: 'bold', fontSize: 13 }}>📦 Prefabs</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            onClick={() => setShowSave(!showSave)}
            style={{
              background: 'none', border: '1px solid #16c79a', color: '#16c79a',
              padding: '2px 8px', borderRadius: 4, cursor: 'pointer', fontSize: 10,
            }}
          >
            {showSave ? '✕ Cancel' : '💾 Save'}
          </button>
          {!inline && (
            <button
              onClick={() => setOpen(false)}
              style={{
                background: 'none', border: '1px solid #333', color: '#999',
                padding: '2px 6px', borderRadius: 4, cursor: 'pointer', fontSize: 10,
              }}
            >✕</button>
          )}
        </div>
      </div>

      {/* Save panel */}
      {showSave && (
        <div style={{
          marginBottom: 10, padding: 8, background: 'rgba(22,199,154,0.1)',
          borderRadius: 6, border: '1px solid #16c79a',
          display: 'flex', gap: 6, alignItems: 'center',
        }}>
          <input
            value={saveEmoji}
            onChange={(e) => setSaveEmoji(e.target.value)}
            style={{
              width: 30, background: '#111', border: '1px solid #333',
              color: '#e0e0e0', padding: '4px', borderRadius: 4,
              fontSize: 14, textAlign: 'center', fontFamily: 'monospace',
            }}
            maxLength={2}
          />
          <input
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder="Prefab name..."
            style={{
              flex: 1, background: '#111', border: '1px solid #333',
              color: '#e0e0e0', padding: '4px 8px', borderRadius: 4,
              fontSize: 11, fontFamily: 'monospace',
            }}
          />
          <button
            onClick={saveSelectedAsPrefab}
            disabled={!saveName.trim()}
            style={{
              background: '#16c79a', border: 'none', color: '#1a1a2e',
              padding: '4px 10px', borderRadius: 4, cursor: 'pointer',
              fontSize: 11, fontWeight: 'bold', fontFamily: 'monospace',
              opacity: saveName.trim() ? 1 : 0.4,
            }}
          >Save</button>
        </div>
      )}

      {/* Prefab grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))',
        gap: 6,
        maxHeight: '40vh',
        overflowY: 'auto',
      }}>
        {prefabs.map((prefab) => (
          <PrefabCard
            key={prefab.id}
            prefab={prefab}
            onStamp={() => stampPrefab(prefab)}
            onRemove={prefab.id.startsWith('custom-') ? () => removePrefab(prefab.id) : undefined}
          />
        ))}
      </div>

      <div style={{ color: '#555', fontSize: 9, marginTop: 8, textAlign: 'center' }}>
        Click a prefab to stamp it at the center of your view
      </div>
    </div>
  )
}

function PrefabCard({ prefab, onStamp, onRemove }: {
  prefab: Prefab
  onStamp: () => void
  onRemove?: () => void
}) {
  const componentNames = Object.keys(prefab.components) as ComponentName[]

  return (
    <div
      onClick={onStamp}
      title={prefab.description}
      style={{
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid #2a2a3e',
        borderRadius: 8,
        padding: '8px 6px',
        cursor: 'pointer',
        textAlign: 'center',
        transition: 'all 0.15s',
        position: 'relative',
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLElement).style.borderColor = '#f9a826'
        ;(e.currentTarget as HTMLElement).style.background = 'rgba(249,168,38,0.08)'
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.borderColor = '#2a2a3e'
        ;(e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.04)'
      }}
    >
      {onRemove && (
        <button
          onClick={(e) => { e.stopPropagation(); onRemove() }}
          style={{
            position: 'absolute', top: 2, right: 4,
            background: 'none', border: 'none', color: '#555',
            cursor: 'pointer', fontSize: 9, padding: 0,
          }}
        >✕</button>
      )}
      <div style={{ fontSize: 22, marginBottom: 4 }}>{prefab.emoji}</div>
      <div style={{ fontSize: 10, fontWeight: 'bold', color: '#ccc', marginBottom: 4 }}>
        {prefab.name}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'center' }}>
        {componentNames.map((name) => (
          <span
            key={name}
            title={COMPONENT_LABELS[name]?.description}
            style={{
              fontSize: 8,
              padding: '1px 3px',
              borderRadius: 2,
              background: 'rgba(255,255,255,0.06)',
              color: '#777',
            }}
          >
            {COMPONENT_LABELS[name]?.emoji}
          </span>
        ))}
      </div>
    </div>
  )
}
