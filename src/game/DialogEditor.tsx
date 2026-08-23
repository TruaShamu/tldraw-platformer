import { useState, useEffect, useCallback } from 'react'
import { useEditor, renderPlaintextFromRichText, toRichText } from 'tldraw'
import { useVNStore, createCharacter } from './vnStore'
import { useECS, COMPONENT_DEFAULTS } from './ecs'
import { useSpriteStore } from './spriteStore'
import { startVN } from './vnSystem'

// ── Styles ──

const inputStyle: React.CSSProperties = {
  background: '#111', border: '1px solid #333', color: '#e0e0e0',
  padding: '4px 8px', borderRadius: 4, fontSize: 11, fontFamily: 'monospace',
  width: '100%',
}

const selectStyle: React.CSSProperties = {
  ...inputStyle, cursor: 'pointer', width: 'auto',
}

const smallBtn = (color: string): React.CSSProperties => ({
  background: 'transparent', border: `1px solid ${color}50`, color,
  padding: '3px 8px', borderRadius: 3, fontSize: 9,
  fontFamily: 'monospace', fontWeight: 'bold', cursor: 'pointer',
})

const sectionTitle: React.CSSProperties = {
  color: '#888', fontSize: 9, textTransform: 'uppercase',
  letterSpacing: 1, marginBottom: 6, marginTop: 12,
}

// ══════════════════════════════════════════════
// Character Editor
// ══════════════════════════════════════════════

function CharacterEditor() {
  const characters = useVNStore((s) => s.characters)
  const addCharacter = useVNStore((s) => s.addCharacter)
  const updateCharacter = useVNStore((s) => s.updateCharacter)
  const removeCharacter = useVNStore((s) => s.removeCharacter)
  const sprites = useSpriteStore((s) => s.sprites)
  const spriteKeys = Object.keys(sprites)

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={sectionTitle}>👤 Characters</div>
        <button onClick={() => addCharacter(createCharacter())} style={smallBtn('#16c79a')}>+ Add</button>
      </div>

      {characters.length === 0 && (
        <div style={{ color: '#444', fontSize: 10, fontStyle: 'italic', padding: '8px 0' }}>
          No characters yet.
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {characters.map((char) => (
          <div key={char.id} style={{
            padding: 8, background: 'rgba(255,255,255,0.02)',
            borderRadius: 6, border: '1px solid #1e1e30',
            display: 'flex', flexDirection: 'column', gap: 4,
          }}>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <input type="color" value={char.color}
                onChange={(e) => updateCharacter(char.id, { color: e.target.value })}
                style={{ width: 24, height: 20, border: 'none', padding: 0, cursor: 'pointer' }} />
              <input value={char.name}
                onChange={(e) => updateCharacter(char.id, { name: e.target.value })}
                placeholder="Name..." style={{ ...inputStyle, flex: 1, fontWeight: 'bold' }} />
              <button onClick={() => removeCharacter(char.id)} style={smallBtn('#e94560')}>✕</button>
            </div>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center', paddingLeft: 28 }}>
              <span style={{ color: '#666', fontSize: 9 }}>portrait:</span>
              <select value={char.spriteKey ?? ''}
                onChange={(e) => updateCharacter(char.id, { spriteKey: e.target.value || undefined })}
                style={{ ...selectStyle, flex: 1 }}>
                <option value="">— none —</option>
                {spriteKeys.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ══════════════════════════════════════════════
// Scene Frame Inspector (for selected vnScene frame)
// ══════════════════════════════════════════════

function SceneFrameInspector({ frameId, frameName }: { frameId: string; frameName: string }) {
  const editor = useEditor()
  const characters = useVNStore((s) => s.characters)
  const entities = useECS((s) => s.entities)
  const setComponents = useECS((s) => s.setComponents)
  const [lines, setLines] = useState<{ id: string; text: string; y: number }[]>([])

  // Read text shapes inside this frame
  const refreshLines = useCallback(() => {
    const childIds = editor.getSortedChildIdsForParent(frameId as any)
    const result: { id: string; text: string; y: number }[] = []
    for (const childId of childIds) {
      const child = editor.getShape(childId)
      if (!child || (child.type !== 'text' && child.type !== 'note')) continue
      const props = child.props as any
      let text = ''
      if (props?.richText) {
        text = renderPlaintextFromRichText(editor, props.richText).trim()
      } else if (typeof props?.text === 'string') {
        text = props.text.trim()
      }
      if (!text) continue
      result.push({ id: child.id, text, y: child.y })
    }
    result.sort((a, b) => a.y - b.y)
    setLines(result)
  }, [editor, frameId])

  useEffect(() => {
    refreshLines()
    const unsub = editor.store.listen(refreshLines)
    return unsub
  }, [editor, refreshLines])

  // Find outgoing arrows with vnTransition
  const outgoing: { arrowId: string; targetName: string; label: string }[] = []
  for (const shape of editor.getCurrentPageShapes()) {
    if (shape.type !== 'arrow') continue
    if (!entities[shape.id]?.vnTransition) continue
    const bindings = editor.getBindingsFromShape(shape.id, 'arrow')
    let startId: string | null = null
    let endId: string | null = null
    for (const b of bindings) {
      const p = b.props as any
      if (p?.terminal === 'start') startId = b.toId
      else if (p?.terminal === 'end') endId = b.toId
    }
    if (startId === frameId && endId) {
      const targetShape = editor.getShape(endId as any)
      const props = shape.props as any
      let label = ''
      if (props?.richText) label = renderPlaintextFromRichText(editor, props.richText).trim()
      outgoing.push({
        arrowId: shape.id,
        targetName: (targetShape?.props as any)?.name || 'Scene',
        label: label || entities[shape.id]?.vnTransition?.label || '',
      })
    }
  }

  const handleAddLine = () => {
    const frame = editor.getShape(frameId as any)
    if (!frame) return
    const yOffset = lines.length * 220 + 10
    editor.createShape({
      type: 'note',
      x: 10,
      y: yOffset,
      parentId: frameId as any,
      props: {
        richText: toRichText('New dialog line...'),
        color: 'yellow' as any,
        size: 's' as any,
      },
    })
    const shapes = editor.getCurrentPageShapes()
    const newShape = shapes[shapes.length - 1]
    if (newShape) {
      setComponents(newShape.id, { vnLine: COMPONENT_DEFAULTS.vnLine() })
    }
    refreshLines()
  }

  const frameComps = entities[frameId]
  const bgSpriteKey = frameComps?.vnScene?.bgSpriteKey ?? ''
  const sprites = useSpriteStore((s) => s.sprites)
  const spriteKeys = Object.keys(sprites)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ color: '#c084fc', fontWeight: 'bold', fontSize: 12 }}>
        🎬 {frameName}
      </div>

      {/* Background sprite */}
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <span style={{ color: '#666', fontSize: 9 }}>BG:</span>
        <select value={bgSpriteKey}
          onChange={(e) => setComponents(frameId, {
            ...frameComps,
            vnScene: { ...frameComps?.vnScene, bgSpriteKey: e.target.value || undefined },
          })}
          style={{ ...selectStyle, flex: 1 }}>
          <option value="">— none —</option>
          {spriteKeys.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
      </div>

      {/* Dialog lines (text shapes inside frame) */}
      <div style={sectionTitle}>💬 Dialog Lines ({lines.length})</div>

      {lines.length === 0 && (
        <div style={{ color: '#444', fontSize: 9, fontStyle: 'italic' }}>
          No text shapes in this frame yet. Add lines below.
        </div>
      )}

      {lines.map((line, idx) => {
        const lineComps = entities[line.id]
        const speaker = characters.find((c) => c.id === lineComps?.vnLine?.speakerId)
        return (
          <div key={line.id} style={{
            display: 'flex', flexDirection: 'column', gap: 3,
            padding: 6, background: 'rgba(255,255,255,0.02)',
            borderRadius: 4, borderLeft: `3px solid ${speaker?.color ?? '#555'}`,
          }}>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <span style={{ color: '#555', fontSize: 8, minWidth: 14 }}>#{idx + 1}</span>
              <select
                value={lineComps?.vnLine?.speakerId ?? ''}
                onChange={(e) => setComponents(line.id, {
                  ...lineComps,
                  vnLine: { ...(lineComps?.vnLine ?? COMPONENT_DEFAULTS.vnLine()), speakerId: e.target.value },
                })}
                style={{ ...selectStyle, flex: 1 }}>
                <option value="">Narrator</option>
                {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button onClick={() => editor.select(line.id as any)}
                style={smallBtn('#4fc3f7')} title="Select on canvas">📍</button>
            </div>
            <div style={{
              color: '#aaa', fontSize: 10, padding: '2px 4px',
              background: 'rgba(0,0,0,0.2)', borderRadius: 3,
              maxHeight: 60, overflow: 'hidden',
            }}>
              {line.text}
            </div>
          </div>
        )
      })}

      <button onClick={handleAddLine}
        style={{ ...smallBtn('#16c79a'), width: '100%', padding: '5px 0', textAlign: 'center' }}>
        + Add Dialog Line
      </button>

      {/* Outgoing transitions */}
      {outgoing.length > 0 && (
        <div style={{ marginTop: 8, padding: 8, background: 'rgba(192,132,252,0.05)', borderRadius: 6 }}>
          <div style={{ color: '#888', fontSize: 9, marginBottom: 4 }}>🔀 TRANSITIONS ({outgoing.length})</div>
          {outgoing.map((t, i) => (
            <div key={i} style={{ fontSize: 10, color: '#c084fc', padding: '2px 0' }}>
              → {t.label || t.targetName}
            </div>
          ))}
          <div style={{ color: '#555', fontSize: 8, marginTop: 4 }}>
            {outgoing.length > 1 ? 'Multiple arrows = player choice' : 'Single arrow = auto-advance'}
          </div>
        </div>
      )}

      {outgoing.length === 0 && (
        <div style={{ color: '#555', fontSize: 9, fontStyle: 'italic', padding: '4px 0' }}>
          💡 Draw arrows to other scene frames. Add vnTransition component to arrows.
        </div>
      )}
    </div>
  )
}

// ══════════════════════════════════════════════
// Scene Frame List
// ══════════════════════════════════════════════

function SceneFrameList() {
  const editor = useEditor()
  const entities = useECS((s) => s.entities)
  const [frames, setFrames] = useState<{ id: string; name: string }[]>([])

  useEffect(() => {
    const update = () => {
      const result: { id: string; name: string }[] = []
      for (const shape of editor.getCurrentPageShapes()) {
        if (shape.type === 'frame' && entities[shape.id]?.vnScene) {
          result.push({ id: shape.id, name: (shape.props as any).name || 'Scene' })
        }
      }
      setFrames(result)
    }
    update()
    const unsub = editor.store.listen(update)
    return unsub
  }, [editor, entities])

  return (
    <div>
      <div style={sectionTitle}>🎬 Scene Frames ({frames.length})</div>
      {frames.length === 0 ? (
        <div style={{ color: '#444', fontSize: 10, fontStyle: 'italic' }}>
          No scene frames. Create one below or add vnScene component to a Frame.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, maxHeight: '25vh', overflowY: 'auto' }}>
          {frames.map((f) => (
            <div key={f.id} onClick={() => editor.select(f.id as any)}
              style={{
                padding: '4px 8px', borderRadius: 4, cursor: 'pointer',
                fontSize: 10, color: '#ccc', background: 'rgba(255,255,255,0.02)',
                border: '1px solid #1e1e30',
              }}>
              🎬 {f.name}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ══════════════════════════════════════════════
// Main Dialog Editor
// ══════════════════════════════════════════════

export function DialogEditor() {
  const editor = useEditor()
  const entities = useECS((s) => s.entities)
  const setComponents = useECS((s) => s.setComponents)
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null)
  const [selectedFrameName, setSelectedFrameName] = useState('')

  // Track selected frame
  useEffect(() => {
    const update = () => {
      const selectedIds = editor.getSelectedShapeIds()
      if (selectedIds.length === 1) {
        const id = selectedIds[0] as string
        const shape = editor.getShape(id as any)
        if (shape?.type === 'frame' && entities[id]?.vnScene) {
          setSelectedFrameId(id)
          setSelectedFrameName((shape.props as any).name || 'Scene')
          return
        }
      }
      setSelectedFrameId(null)
      setSelectedFrameName('')
    }
    update()
    const unsub = editor.store.listen(update)
    return unsub
  }, [editor, entities])

  const handleCreateScene = () => {
    const camera = editor.getCamera()
    const cx = (-camera.x + window.innerWidth / 2) / camera.z
    const cy = (-camera.y + window.innerHeight / 2) / camera.z

    // Count existing vnScene frames for naming
    let count = 0
    for (const shape of editor.getCurrentPageShapes()) {
      if (shape.type === 'frame' && entities[shape.id]?.vnScene) count++
    }

    editor.createShape({
      type: 'frame',
      x: cx - 200, y: cy - 150,
      props: { w: 400, h: 300, name: `Scene ${count + 1}` },
    })

    const shapes = editor.getCurrentPageShapes()
    const frame = shapes[shapes.length - 1]
    if (frame) {
      setComponents(frame.id, { vnScene: COMPONENT_DEFAULTS.vnScene() })
    }
  }

  const handleStartVN = () => {
    startVN(editor)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ color: '#c084fc', fontWeight: 'bold', fontSize: 13 }}>📖 Visual Novel</span>
      </div>

      <button onClick={handleStartVN} style={{
        background: '#c084fc15', border: '1px solid #c084fc40', color: '#c084fc',
        padding: '6px 12px', borderRadius: 6, fontFamily: 'monospace',
        fontSize: 11, fontWeight: 'bold', cursor: 'pointer', textAlign: 'center',
      }}>
        ▶ Play VN
      </button>

      <button onClick={handleCreateScene} style={{
        ...smallBtn('#f9a826'), width: '100%', padding: '5px 0', textAlign: 'center',
      }}>
        + Create Scene Frame
      </button>

      <CharacterEditor />
      <SceneFrameList />

      {selectedFrameId ? (
        <div style={{ borderTop: '1px solid #1e1e30', paddingTop: 10, marginTop: 4 }}>
          <SceneFrameInspector frameId={selectedFrameId} frameName={selectedFrameName} />
        </div>
      ) : (
        <div style={{ color: '#555', fontSize: 10, fontStyle: 'italic', textAlign: 'center', padding: '12px 0' }}>
          Select a scene frame on the canvas to edit its dialog.
        </div>
      )}

      <div style={{ color: '#444', fontSize: 8, lineHeight: 1.4, marginTop: 4, borderTop: '1px solid #1e1e30', paddingTop: 8 }}>
        <strong>Canvas-native VN:</strong><br />
        1. Create frames → add vnScene component<br />
        2. Add text shapes inside frames = dialog lines<br />
        3. Add vnLine component to text shapes → assign speaker<br />
        4. Draw arrows between frames + add vnTransition<br />
        5. Arrow labels = choice text (visible on canvas!)<br />
        6. Leftmost frame = starting scene<br />
        7. Uses shared game variables from trigger system
      </div>
    </div>
  )
}
