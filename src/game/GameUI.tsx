import { useEditor } from 'tldraw'
import { useEffect, useRef, useCallback, useState, useMemo } from 'react'
import { useLayout } from './layoutStore'
import { HUD } from './HUD'
import { ComponentEditor } from './ComponentEditor'
import { PrefabPalette } from './PrefabPalette'
import { SpriteManager } from './SpriteManager'
import { SceneHierarchy } from './SceneHierarchy'
import { SceneSettings } from './SceneSettings'
import { TriggerEditor } from './TriggerEditor'
import { DialogEditor } from './DialogEditor'
import { VNOverlay } from './VNOverlay'
import { PLAYER_TYPE, COLLECTIBLE_TYPE } from './types'
import { FIXED_DT, runSystems, setupInput } from './systems'
import { runPointerSystem } from './pointer'
import { advanceClock } from './clock'
import { useSceneStore } from './sceneConfig'
import { runTriggerSystem } from './triggerSystem'
import { TldrawSceneView } from './tldrawSceneView'
import { setVNAuthoringEditor } from './vnSystem'
import { applySceneChange, consumeSceneChangeRequest, consumeStopRunRequest, startRun, stopRun } from './runLifecycle'
import { useECS, COMPONENT_DEFAULTS } from './ecs'
import { useTriggerStore } from './triggers'
import { useVNStore } from './vnStore'
import {
  saveToLocalStorage, loadFromLocalStorage, deleteFromLocalStorage,
  getProjectIndex, exportToFile, importFromFile,
} from './projectStore'

const SIDEBAR_BG = '#12121e'
const SIDEBAR_BORDER = '#1e1e30'
const FIXED_DT_SECONDS = FIXED_DT
const MAX_FRAME_TIME_SECONDS = 0.25
const MAX_SIM_STEPS_PER_FRAME = 5

const sidebarStyle = (side: 'left' | 'right'): React.CSSProperties => ({
  position: 'absolute',
  top: 52,
  [side]: 0,
  bottom: 0,
  width: 260,
  background: SIDEBAR_BG,
  borderRight: side === 'left' ? `1px solid ${SIDEBAR_BORDER}` : 'none',
  borderLeft: side === 'right' ? `1px solid ${SIDEBAR_BORDER}` : 'none',
  zIndex: 999,
  overflowY: 'auto',
  padding: 12,
  fontFamily: 'monospace',
  fontSize: 12,
  color: '#e0e0e0',
})

export function GameUI() {
  const editor = useEditor()
  // The runtime talks to the scene through this port, never to the editor
  // directly. The editor is still used for editor chrome — snapshots, the
  // authoring UI, and the deferred VN arrow graph.
  const view = useMemo(() => new TldrawSceneView(editor), [editor])
  const { mode, setMode, leftPanel, rightPanel, toggleLeft, toggleRight } = useLayout()
  const rafRef = useRef<number>(0)
  const runningRef = useRef(false)
  const snapshotRef = useRef<any>(null) // tldraw snapshot for undo on stop
  const lastFrameTimeRef = useRef<number | null>(null)
  const accumulatorRef = useRef(0)

  useEffect(() => { setupInput() }, [])

  // Dev-only handle for in-browser verification. The runtime is otherwise a
  // closed box, which made checking it a matter of reading shape transforms out
  // of the DOM — brittle, because tldraw reorders those nodes between renders.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    ;(window as any).__game = { view, editor, useECS, useTriggerStore, useSceneStore }
    return () => { delete (window as any).__game }
  }, [view, editor])

  // The VN system still interprets the authoring arrow graph, so it needs the
  // editor. Registering it here keeps that dependency out of the trigger
  // system. See docs/SCENEVIEW.md §7.
  useEffect(() => {
    setVNAuthoringEditor(editor)
    return () => setVNAuthoringEditor(null)
  }, [editor])

  const stopGame = useCallback(() => {
    runningRef.current = false
    cancelAnimationFrame(rafRef.current)
    stopRun(view)
    accumulatorRef.current = 0
    lastFrameTimeRef.current = null
    // Restore shape positions from before play
    if (snapshotRef.current) {
      editor.loadSnapshot(snapshotRef.current)
      snapshotRef.current = null
    }
    setMode('edit')
  }, [editor, view, setMode])

  const gameLoop = useCallback((timestamp: number) => {
    if (!runningRef.current) return

    const previous = lastFrameTimeRef.current ?? timestamp
    lastFrameTimeRef.current = timestamp
    accumulatorRef.current += Math.min((timestamp - previous) / 1000, MAX_FRAME_TIME_SECONDS)

    let steps = 0
    while (accumulatorRef.current >= FIXED_DT_SECONDS && steps < MAX_SIM_STEPS_PER_FRAME) {
      // One batch per simulation step. Runtime writes are not user edits, so
      // the adapter keeps them out of undo history, and batching gives us a
      // single place to coalesce them later without touching any caller.
      view.batch(() => {
        // The simulation clock advances first, so everything run in this step —
        // systems, cooldowns, timer rules — agrees on what time it is.
        advanceClock(FIXED_DT_SECONDS)
        runSystems(view)
        // Clicks are drained before rules so a click fired this step is visible
        // to every rule evaluated in the same step.
        runPointerSystem(view)
        // Triggers run once per simulation step so system-emitted events are observed before the bus drains.
        runTriggerSystem(view)
      })
      steps++
      accumulatorRef.current -= FIXED_DT_SECONDS
      if (consumeStopRunRequest()) {
        stopGame()
        return
      }
      const nextSceneId = consumeSceneChangeRequest()
      if (nextSceneId) {
        applySceneChange(view, nextSceneId)
        // Drop the accumulator so the new scene does not inherit a backlog of
        // steps that were owed to the old one.
        accumulatorRef.current = 0
        break
      }
    }
    if (steps === MAX_SIM_STEPS_PER_FRAME && accumulatorRef.current >= FIXED_DT_SECONDS) {
      accumulatorRef.current = 0
    }
    // Triggers deliberately run only inside simulation steps, never once per
    // rendered frame: evaluating them per frame made rule timing, cooldowns and
    // `once` latches depend on the monitor's refresh rate. Nothing is lost by
    // skipping a step-less frame, because only systems and triggers can queue a
    // stop or scene change, and both run exclusively inside a step.

    // Camera follow — track player once per rendered frame.
    // `entities` is project-global, so an `input` entity may belong to another
    // scene; keep looking rather than giving up on the first one found.
    const entities = useECS.getState().entities
    for (const [id, c] of Object.entries(entities)) {
      if (!c.input) continue
      const t = view.getTransform(id)
      if (!t) continue
      view.setCameraCenter({ x: t.x + t.w / 2, y: t.y + t.h / 2 })
      break
    }

    rafRef.current = requestAnimationFrame(gameLoop)
  }, [view, stopGame])

  const startGame = useCallback(() => {
    const store = useECS.getState()

    // Snapshot for undo on stop
    snapshotRef.current = editor.getSnapshot()

    // Autoregistration is specific to the continuous-2D model: it invents a
    // player and makes every geo shape solid so a level drawn on a blank canvas
    // is immediately playable. In a scene with no spatial model none of that
    // applies — a clicker or VN has no player to spawn and nothing to collide
    // with, and spawning one would drag the camera away from the scene.
    const space = useSceneStore.getState().getSceneConfig(editor.getCurrentPageId()).space

    if (space === 'continuous2d') {
      const players = editor.getCurrentPageShapes().filter((s) => s.type === PLAYER_TYPE)
      let playerId: string
      if (players.length === 0) {
        playerId = view.create({ type: PLAYER_TYPE, x: 100, y: 200 })
      } else {
        playerId = players[0].id
        view.setPosition(playerId, 100, 200)
      }

      store.setComponents(playerId, {
        velocity: COMPONENT_DEFAULTS.velocity(),
        gravity: COMPONENT_DEFAULTS.gravity(),
        input: COMPONENT_DEFAULTS.input(),
      })

      const shapes = editor.getCurrentPageShapes()
      for (const shape of shapes) {
        if ((shape.type === 'geo' || shape.type === 'frame') && !store.entities[shape.id]) {
          store.setComponents(shape.id, { solid: COMPONENT_DEFAULTS.solid() })
        }
        if (shape.type === COLLECTIBLE_TYPE && !store.entities[shape.id]) {
          store.setComponents(shape.id, { collectible: COMPONENT_DEFAULTS.collectible() })
        }
      }
    }

    startRun(view)
    setMode('play')
    runningRef.current = true
    accumulatorRef.current = 0
    lastFrameTimeRef.current = null
    rafRef.current = requestAnimationFrame(gameLoop)
  }, [editor, view, gameLoop, setMode])

  useEffect(() => () => cancelAnimationFrame(rafRef.current), [])

  // VN typewriter is now local component state in VNOverlay (time-based, not frame-based)
  const vnPlaying = useVNStore((s) => s.runtime.playing)

  const isEdit = mode === 'edit'
  const isPlay = mode === 'play'

  const toolbarBtnStyle = (active: boolean, color: string): React.CSSProperties => ({
    background: active ? `${color}15` : 'transparent',
    color: active ? color : '#666',
    border: active ? `1px solid ${color}40` : '1px solid transparent',
    padding: '4px 10px',
    borderRadius: 5,
    fontFamily: 'monospace',
    fontSize: 11,
    fontWeight: 'bold',
    cursor: 'pointer',
    transition: 'all 0.15s',
  })

  return (
    <>
      {/* ─── Top Toolbar ─── */}
      <div style={{
        position: 'absolute',
        top: 0, left: 0, right: 0,
        height: 48,
        background: SIDEBAR_BG,
        borderBottom: `1px solid ${SIDEBAR_BORDER}`,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 12px',
        fontFamily: 'monospace',
      }}>
        {/* Left section */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ color: '#e94560', fontWeight: 'bold', fontSize: 14, marginRight: 8 }}>
            🎮 tldraw platformer
          </span>

          {isEdit && (
            <>
              <button
                onClick={() => toggleLeft('inspector')}
                style={toolbarBtnStyle(leftPanel === 'inspector', '#16c79a')}
              >
                🧩 Inspector
              </button>
              <button
                onClick={() => toggleLeft('triggers')}
                style={toolbarBtnStyle(leftPanel === 'triggers', '#f9a826')}
              >
                ⚡ Triggers
              </button>
              <button
                onClick={() => toggleLeft('vn')}
                style={toolbarBtnStyle(leftPanel === 'vn', '#c084fc')}
              >
                📖 VN
              </button>
            </>
          )}
        </div>

        {/* Center: HUD in play mode */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isPlay && <HUD />}

          {isEdit ? (
            <button onClick={startGame} style={{
              background: '#00ff8820', color: '#00ff88', border: '1px solid #00ff8840',
              padding: '6px 16px', borderRadius: 6, fontFamily: 'monospace',
              fontSize: 12, fontWeight: 'bold', cursor: 'pointer',
            }}>
              ▶ PLAY
            </button>
          ) : (
            <button onClick={stopGame} style={{
              background: '#e9456020', color: '#e94560', border: '1px solid #e9456040',
              padding: '6px 16px', borderRadius: 6, fontFamily: 'monospace',
              fontSize: 12, fontWeight: 'bold', cursor: 'pointer',
            }}>
              ⏹ STOP
            </button>
          )}
        </div>

        {/* Right section */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isEdit && (
            <>
              <button
                onClick={() => toggleRight('prefabs')}
                style={toolbarBtnStyle(rightPanel === 'prefabs', '#f9a826')}
              >
                📦 Prefabs
              </button>
              <button
                onClick={() => toggleRight('sprites')}
                style={toolbarBtnStyle(rightPanel === 'sprites', '#c084fc')}
              >
                🎨 Sprites
              </button>

              {/* Separator */}
              <div style={{ width: 1, height: 24, background: '#2a2a3e' }} />

              <button
                onClick={() => toggleRight('project')}
                style={toolbarBtnStyle(rightPanel === 'project', '#00bfff')}
              >
                💾 Project
              </button>
            </>
          )}
        </div>
      </div>

      {/* ─── Left Sidebar (Edit Mode) ─── */}
      {isEdit && leftPanel === 'inspector' && (
        <div style={sidebarStyle('left')}>
          <SceneSettings />
          <div style={{
            borderTop: `1px solid ${SIDEBAR_BORDER}`,
            marginTop: 12,
            paddingTop: 12,
          }}>
            <SceneHierarchy />
          </div>
          <div style={{
            borderTop: `1px solid ${SIDEBAR_BORDER}`,
            marginTop: 12,
            paddingTop: 12,
          }}>
            <InlineComponentEditor />
          </div>
        </div>
      )}
      {isEdit && leftPanel === 'triggers' && (
        <div style={sidebarStyle('left')}>
          <TriggerEditor inline />
        </div>
      )}
      {isEdit && leftPanel === 'vn' && (
        <div style={sidebarStyle('left')}>
          <DialogEditor />
        </div>
      )}

      {/* ─── Right Sidebar (Edit Mode) ─── */}
      {isEdit && rightPanel === 'prefabs' && (
        <div style={sidebarStyle('right')}>
          <InlinePrefabPalette />
        </div>
      )}
      {isEdit && rightPanel === 'sprites' && (
        <div style={sidebarStyle('right')}>
          <InlineSpriteManager />
        </div>
      )}
      {isEdit && rightPanel === 'project' && (
        <div style={sidebarStyle('right')}>
          <ProjectPanel />
        </div>
      )}

      {/* ─── Floating Texts (Play Mode) ─── */}
      {isPlay && <FloatingTexts />}

      {/* VN Overlay — renders on top of everything when VN is playing */}
      {vnPlaying && <VNOverlay />}
    </>
  )
}

// ─── Floating text overlay ───

function FloatingTexts() {
  const texts = useTriggerStore((s) => s.floatingTexts)
  if (texts.length === 0) return null

  return (
    <>
      {texts.map((t, i) => (
        <div
          key={i}
          style={{
            position: 'fixed',
            top: '30%',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 2000,
            color: '#fff',
            fontSize: 20,
            fontWeight: 'bold',
            fontFamily: 'monospace',
            textShadow: '0 2px 8px rgba(0,0,0,0.8)',
            background: 'rgba(0,0,0,0.6)',
            padding: '10px 24px',
            borderRadius: 8,
            pointerEvents: 'none',
            marginTop: i * 40,
          }}
        >
          {t.text}
        </div>
      ))}
    </>
  )
}

// ─── Inline versions (no floating panels) ───

function InlineComponentEditor() {
  return <ComponentEditor inline />
}

function InlinePrefabPalette() {
  return <PrefabPalette inline />
}

function InlineSpriteManager() {
  return <SpriteManager inline />
}

function ProjectPanel() {
  const editor = useEditor()
  const [projectName, setProjectName] = useState('Untitled')
  const [savedProjects, setSavedProjects] = useState<string[]>([])
  const [status, setStatus] = useState('')

  useEffect(() => {
    setSavedProjects(getProjectIndex())
  }, [])

  const showStatus = (msg: string) => {
    setStatus(msg)
    setTimeout(() => setStatus(''), 2500)
  }

  const handleSave = () => {
    saveToLocalStorage(editor, projectName)
    setSavedProjects(getProjectIndex())
    showStatus(`Saved "${projectName}" ✓`)
  }

  const handleLoad = (name: string) => {
    if (loadFromLocalStorage(editor, name)) {
      setProjectName(name)
      showStatus(`Loaded "${name}" ✓`)
    } else {
      showStatus(`Failed to load "${name}"`)
    }
  }

  const handleDelete = (name: string) => {
    deleteFromLocalStorage(name)
    setSavedProjects(getProjectIndex())
    showStatus(`Deleted "${name}"`)
  }

  const handleExport = () => {
    exportToFile(editor, projectName)
    showStatus(`Exported "${projectName}.tlplatformer.json"`)
  }

  const handleImport = async () => {
    try {
      const name = await importFromFile(editor)
      setProjectName(name)
      showStatus(`Imported "${name}" ✓`)
    } catch (e) {
      showStatus(`Import failed: ${e}`)
    }
  }

  const btnStyle: React.CSSProperties = {
    background: 'transparent',
    border: '1px solid #00bfff40',
    color: '#00bfff',
    padding: '5px 10px',
    borderRadius: 4,
    fontFamily: 'monospace',
    fontSize: 10,
    fontWeight: 'bold',
    cursor: 'pointer',
    flex: 1,
    textAlign: 'center',
  }

  const dangerBtn: React.CSSProperties = {
    ...btnStyle,
    borderColor: '#e9456040',
    color: '#e94560',
    flex: 0,
    padding: '3px 6px',
    fontSize: 9,
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <span style={{ color: '#00bfff', fontWeight: 'bold', fontSize: 13 }}>💾 Project</span>

      {/* Project name */}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          value={projectName}
          onChange={(e) => setProjectName(e.target.value)}
          placeholder="Project name..."
          style={{
            flex: 1, background: '#111', border: '1px solid #333',
            color: '#e0e0e0', padding: '5px 8px', borderRadius: 4,
            fontSize: 11, fontFamily: 'monospace',
          }}
        />
      </div>

      {/* Save / Export row */}
      <div style={{ display: 'flex', gap: 6 }}>
        <button onClick={handleSave} style={btnStyle}>💾 Save</button>
        <button onClick={handleExport} style={btnStyle}>📤 Export .json</button>
      </div>

      {/* Import row */}
      <button onClick={handleImport} style={{ ...btnStyle, flex: 'unset' }}>
        📥 Import from file
      </button>

      {/* Status */}
      {status && (
        <div style={{
          color: status.includes('✓') ? '#16c79a' : '#e94560',
          fontSize: 10, textAlign: 'center',
          padding: '4px 8px', background: 'rgba(255,255,255,0.03)',
          borderRadius: 4,
        }}>
          {status}
        </div>
      )}

      {/* Saved projects list */}
      <div style={{ borderTop: '1px solid #1e1e30', paddingTop: 10 }}>
        <div style={{ color: '#888', fontSize: 9, marginBottom: 6 }}>SAVED PROJECTS</div>
        {savedProjects.length === 0 ? (
          <div style={{ color: '#444', fontSize: 10, fontStyle: 'italic' }}>
            No saved projects yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {savedProjects.map((name) => (
              <div key={name} style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '4px 8px', background: 'rgba(255,255,255,0.02)',
                borderRadius: 4, border: '1px solid #1e1e30',
              }}>
                <span style={{
                  flex: 1, fontSize: 10, color: '#e0e0e0',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {name}
                </span>
                <button onClick={() => handleLoad(name)} style={{ ...btnStyle, flex: 0, padding: '2px 8px' }}>
                  Load
                </button>
                <button onClick={() => handleDelete(name)} style={dangerBtn}>
                  🗑
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ color: '#444', fontSize: 8, lineHeight: 1.4, marginTop: 4 }}>
        Save stores shapes, ECS components, triggers, prefabs, and sprites. 
        Export creates a portable .tlplatformer.json file you can share.
      </div>
    </div>
  )
}
