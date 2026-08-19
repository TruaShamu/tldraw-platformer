import { useEditor } from 'tldraw'
import { useEffect, useRef, useCallback, useState } from 'react'
import { PLAYER_TYPE, COLLECTIBLE_TYPE } from './types'
import { runSystems, setupInput, initSystems, destroySystems } from './systems'
import { useECS, COMPONENT_DEFAULTS } from './ecs'

export function GameController() {
  const editor = useEditor()
  const rafRef = useRef<number>(0)
  const [running, setRunning] = useState(false)
  const runningRef = useRef(false)

  useEffect(() => {
    setupInput()
  }, [])

  const gameLoop = useCallback(() => {
    if (!runningRef.current) return
    runSystems(editor)
    rafRef.current = requestAnimationFrame(gameLoop)
  }, [editor])

  const startGame = useCallback(() => {
    const store = useECS.getState()

    // Ensure player exists with ECS components
    const players = editor.getCurrentPageShapes().filter((s) => s.type === PLAYER_TYPE)
    let playerId: string
    if (players.length === 0) {
      const shape = editor.createShape({ type: PLAYER_TYPE, x: 100, y: 200 })
      playerId = editor.getCurrentPageShapes().find((s) => s.type === PLAYER_TYPE)!.id
    } else {
      playerId = players[0].id
      editor.updateShape({ id: players[0].id, type: PLAYER_TYPE, x: 100, y: 200 })
    }

    // Register player entity
    store.setComponents(playerId, {
      velocity: COMPONENT_DEFAULTS.velocity(),
      gravity: COMPONENT_DEFAULTS.gravity(),
      input: COMPONENT_DEFAULTS.input(),
    })

    // Auto-register unregistered geo shapes as solid
    const shapes = editor.getCurrentPageShapes()
    for (const shape of shapes) {
      if (shape.type === 'geo' || shape.type === 'frame') {
        if (!store.entities[shape.id]) {
          store.setComponents(shape.id, { solid: COMPONENT_DEFAULTS.solid() })
        }
      }
      // Auto-register collectible shapes
      if (shape.type === COLLECTIBLE_TYPE) {
        if (!store.entities[shape.id]) {
          store.setComponents(shape.id, { collectible: COMPONENT_DEFAULTS.collectible() })
        }
      }
    }

    // Reset game state
    store.reset()

    // Init physics world
    initSystems()

    runningRef.current = true
    setRunning(true)
    rafRef.current = requestAnimationFrame(gameLoop)
  }, [editor, gameLoop])

  const stopGame = useCallback(() => {
    runningRef.current = false
    setRunning(false)
    cancelAnimationFrame(rafRef.current)
    destroySystems()
  }, [])

  const spawnCollectible = useCallback(() => {
    const camera = editor.getCamera()
    const cx = (-camera.x + window.innerWidth / 2) / camera.z
    const cy = (-camera.y + window.innerHeight / 2) / camera.z
    editor.createShape({ type: COLLECTIBLE_TYPE, x: cx - 10, y: cy - 10 })
  }, [editor])

  useEffect(() => {
    return () => cancelAnimationFrame(rafRef.current)
  }, [])

  const buttonStyle = {
    background: '#1a1a2e',
    color: '#e94560',
    border: '2px solid #e94560',
    padding: '6px 14px',
    borderRadius: 6,
    fontFamily: 'monospace',
    fontSize: 13,
    fontWeight: 'bold' as const,
    cursor: 'pointer',
  }

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 12,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 1000,
        display: 'flex',
        gap: 8,
      }}
    >
      {!running ? (
        <button onClick={startGame} style={{ ...buttonStyle, borderColor: '#00ff88', color: '#00ff88' }}>
          ▶ PLAY
        </button>
      ) : (
        <button onClick={stopGame} style={buttonStyle}>
          ⏹ STOP
        </button>
      )}
      <button onClick={spawnCollectible} style={{ ...buttonStyle, borderColor: '#ffd700', color: '#ffd700' }}>
        ⭐ Add Star
      </button>
    </div>
  )
}
