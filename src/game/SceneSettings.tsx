import { useEditor } from 'tldraw'
import { useEffect, useState } from 'react'
import {
  useSceneStore,
  UPDATE_MODELS,
  INPUT_MODELS,
  DEFAULT_SCENE_CONFIG,
} from './sceneConfig'
import type { SpaceModel, UpdateModel, InputModel } from './sceneConfig'
import { getRegisteredSpaceModels, getSpacePack } from './packs'

// The picker offers whatever packs are registered, so adding a space pack makes
// it selectable without touching this component.
const availableSpaces = () =>
  getRegisteredSpaceModels().map((id) => {
    const pack = getSpacePack(id)!
    return { id, label: `${pack.label} — ${pack.description.split('—').pop()!.trim()}` }
  })

const selectStyle: React.CSSProperties = {
  background: '#111', border: '1px solid #333', color: '#e0e0e0',
  padding: '3px 6px', borderRadius: 3, fontSize: 10, fontFamily: 'monospace',
  width: '100%',
}

const rowStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 8,
}

const labelStyle: React.CSSProperties = { color: '#888', fontSize: 10 }

/** Per-scene genre configuration for the current tldraw page. */
export function SceneSettings() {
  const editor = useEditor()
  const [pageId, setPageId] = useState(() => editor.getCurrentPageId())
  const [pageName, setPageName] = useState(() => editor.getPage(editor.getCurrentPageId())?.name ?? '')
  const configs = useSceneStore((s) => s.configs)
  const setSceneConfig = useSceneStore((s) => s.setSceneConfig)

  // The page can change from tldraw's own page menu, not just from our UI.
  useEffect(() => {
    const unsub = editor.store.listen(() => {
      const current = editor.getCurrentPageId()
      setPageId(current)
      setPageName(editor.getPage(current)?.name ?? '')
    })
    return unsub
  }, [editor])

  const config = configs[pageId] ?? DEFAULT_SCENE_CONFIG

  return (
    <div style={{ fontSize: 11 }}>
      <div style={{ color: '#16c79a', fontWeight: 'bold', fontSize: 13, marginBottom: 8 }}>
        🎭 Scene Settings
      </div>
      <div style={{ color: '#666', fontSize: 10, marginBottom: 10 }}>
        {pageName || 'Untitled page'}
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>SPACE</span>
        <select
          value={config.space}
          style={selectStyle}
          onChange={(e) => setSceneConfig(pageId, { space: e.target.value as SpaceModel })}
        >
          {availableSpaces().map(({ id, label }) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>UPDATE (not yet enforced)</span>
        <select
          value={config.update}
          style={selectStyle}
          onChange={(e) => setSceneConfig(pageId, { update: e.target.value as UpdateModel })}
        >
          {UPDATE_MODELS.map((model) => (
            <option key={model} value={model}>{model}</option>
          ))}
        </select>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>INPUT (not yet enforced)</span>
        <select
          value={config.input}
          style={selectStyle}
          onChange={(e) => setSceneConfig(pageId, { input: e.target.value as InputModel })}
        >
          {INPUT_MODELS.map((model) => (
            <option key={model} value={model}>{model}</option>
          ))}
        </select>
      </div>

      {config.space === 'none' && (
        <div style={{
          color: '#c084fc', fontSize: 10, lineHeight: 1.5,
          background: 'rgba(192,132,252,0.08)', padding: 6, borderRadius: 4,
        }}>
          No physics world is built for this scene. Triggers and dialogue still
          run; movement, collision and gravity do not.
        </div>
      )}
    </div>
  )
}
