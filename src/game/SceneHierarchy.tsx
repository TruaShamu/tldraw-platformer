import { useEditor } from 'tldraw'
import { useEffect, useState } from 'react'
import { useECS, COMPONENT_LABELS } from './ecs'
import type { ComponentName } from './ecs'

export function SceneHierarchy() {
  const editor = useEditor()
  const entities = useECS((s) => s.entities)
  const [shapes, setShapes] = useState<{ id: string; type: string; label: string; components: ComponentName[] }[]>([])

  useEffect(() => {
    const update = () => {
      const allShapes = editor.getCurrentPageShapes()
      const list = allShapes.map((s) => {
        const comps = entities[s.id] || {}
        const compNames = Object.keys(comps) as ComponentName[]
        let label = s.type
        if (comps.label?.name) label = comps.label.name
        else if (comps.input) label = 'Player'
        else if (comps.shooter) label = 'Fire Mage'
        else if (comps.deadly && comps.patrol) label = 'Enemy'
        else if (comps.collectible) label = 'Star'
        else if (comps.gate) label = 'Gate'
        else if (comps.pushable) label = 'Boulder'
        else if (comps.patrol && comps.solid) label = 'Moving Platform'
        else if (comps.solid) label = 'Platform'
        else if (s.type === 'geo') label = 'Shape'

        return { id: s.id, type: s.type, label, components: compNames }
      })
      setShapes(list)
    }

    update()
    const unsub = editor.store.listen(update)
    return unsub
  }, [editor, entities])

  const selectedIds = editor.getSelectedShapeIds()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <div style={{ color: '#888', fontSize: 9, textTransform: 'uppercase', marginBottom: 4 }}>
        Scene · {shapes.length} entities
      </div>
      {shapes.length === 0 && (
        <div style={{ color: '#444', fontSize: 10, fontStyle: 'italic' }}>No shapes on canvas</div>
      )}
      <div style={{ maxHeight: '30vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1 }}>
        {shapes.map((s) => {
          const isSelected = selectedIds.includes(s.id as any)
          return (
            <div
              key={s.id}
              onClick={() => editor.select(s.id as any)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '3px 6px',
                borderRadius: 4,
                cursor: 'pointer',
                background: isSelected ? 'rgba(249,168,38,0.15)' : 'transparent',
                border: isSelected ? '1px solid rgba(249,168,38,0.3)' : '1px solid transparent',
                fontSize: 10,
              }}
            >
              <span style={{ color: '#888', minWidth: 65, fontWeight: isSelected ? 'bold' : 'normal', color: isSelected ? '#f9a826' : '#ccc' }}>
                {s.label}
              </span>
              <span style={{ display: 'flex', gap: 2 }}>
                {s.components.map((c) => (
                  <span key={c} title={COMPONENT_LABELS[c]?.description} style={{ fontSize: 9 }}>
                    {COMPONENT_LABELS[c]?.emoji}
                  </span>
                ))}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
