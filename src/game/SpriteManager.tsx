import { useState } from 'react'
import { loadImageAsDataUrl, useSpriteStore } from './spriteStore'

export function SpriteManager({ inline }: { inline?: boolean } = {}) {
  const [open, setOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const sprites = useSpriteStore((s) => s.sprites)
  const addSprite = useSpriteStore((s) => s.addSprite)
  const removeSprite = useSpriteStore((s) => s.removeSprite)

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const url = await loadImageAsDataUrl(file)
    // Generate name from filename (strip extension)
    const name = newName.trim() || file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_')
    addSprite(name, url)
    setNewName('')
    // Reset the input
    e.target.value = ''
  }

  const panelStyle: React.CSSProperties = {
    position: 'absolute',
    top: 60,
    right: 12,
    zIndex: 1000,
    background: '#1a1a2e',
    border: '2px solid #c084fc',
    borderRadius: 10,
    padding: 16,
    fontFamily: 'monospace',
    fontSize: 13,
    color: '#e0e0e0',
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    minWidth: 220,
  }

  const btnStyle: React.CSSProperties = {
    background: '#1a1a2e',
    color: '#c084fc',
    border: '1px solid #c084fc',
    padding: '4px 10px',
    borderRadius: 5,
    fontFamily: 'monospace',
    fontSize: 11,
    fontWeight: 'bold',
    cursor: 'pointer',
  }

  if (!inline && !open) {
    return (
      <button
        onClick={() => setOpen(true)}
        style={{
          position: 'absolute',
          top: 12,
          right: 12,
          zIndex: 1000,
          ...btnStyle,
          padding: '6px 12px',
          fontSize: 12,
        }}
      >
        🎨 Sprites
      </button>
    )
  }

  const wrapperStyle: React.CSSProperties = inline ? {} : panelStyle
  const spriteKeys = Object.keys(sprites)

  return (
    <div style={wrapperStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ color: '#c084fc', fontWeight: 'bold', fontSize: 13 }}>🎨 Sprite Library</span>
        {!inline && <button onClick={() => setOpen(false)} style={{ ...btnStyle, padding: '2px 8px', fontSize: 10 }}>✕</button>}
      </div>

      {/* Upload section */}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="sprite name..."
          style={{
            flex: 1, background: '#111', border: '1px solid #333',
            color: '#e0e0e0', padding: '4px 8px', borderRadius: 4,
            fontSize: 11, fontFamily: 'monospace',
          }}
        />
        <label style={btnStyle}>
          + Upload
          <input type="file" accept="image/*" onChange={handleUpload} style={{ display: 'none' }} />
        </label>
      </div>

      {/* Sprite grid */}
      {spriteKeys.length === 0 ? (
        <div style={{ color: '#444', fontSize: 10, fontStyle: 'italic' }}>
          No sprites uploaded yet. Upload PNGs to build your library.
        </div>
      ) : (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(70px, 1fr))',
          gap: 6,
          maxHeight: '50vh',
          overflowY: 'auto',
        }}>
          {spriteKeys.map((key) => (
            <div
              key={key}
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid #2a2a3e',
                borderRadius: 6,
                padding: 6,
                textAlign: 'center',
                position: 'relative',
              }}
            >
              <button
                onClick={() => removeSprite(key)}
                style={{
                  position: 'absolute', top: 2, right: 4,
                  background: 'none', border: 'none', color: '#555',
                  cursor: 'pointer', fontSize: 9, padding: 0,
                }}
              >✕</button>
              <img
                src={sprites[key]}
                alt={key}
                style={{
                  width: 40, height: 40,
                  objectFit: 'contain',
                  imageRendering: 'pixelated',
                  borderRadius: 3,
                  background: '#111',
                }}
              />
              <div style={{
                fontSize: 9, color: '#888', marginTop: 4,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {key}
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ color: '#555', fontSize: 9, lineHeight: 1.4 }}>
        Upload sprites here, then assign them to entities via the 🖼️ Sprite component in the inspector. Use the sprite name as the key.
      </div>
    </div>
  )
}
