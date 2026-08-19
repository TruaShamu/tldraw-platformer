import { useECS } from './ecs'
import { useTriggerStore } from './triggers'

export function HUD() {
  const score = useECS((s) => s.score)
  const playerDead = useECS((s) => s.playerDead)
  const entities = useECS((s) => s.entities)
  const gameVars = useTriggerStore((s) => s.gameVars)

  const totalCollectibles = Object.values(entities).filter((c) => c.collectible).length
  const allCollected = totalCollectibles > 0 && score >= totalCollectibles

  // Find player health
  let health: { hp: number; maxHp: number; lives: number } | null = null
  for (const c of Object.values(entities)) {
    if (c.input && c.health) {
      health = c.health
      break
    }
  }

  const varEntries = Object.entries(gameVars)

  return (
    <div
      style={{
        color: '#e94560',
        fontFamily: 'monospace',
        fontSize: 14,
        fontWeight: 'bold',
        display: 'flex',
        gap: 12,
        alignItems: 'center',
        userSelect: 'none',
        pointerEvents: 'none',
      }}
    >
      <span>⭐ {score}{totalCollectibles > 0 ? ` / ${totalCollectibles}` : ''}</span>

      {health && (
        <>
          <span style={{ color: '#ff6b6b' }}>
            {'❤️'.repeat(health.hp)}{'🖤'.repeat(health.maxHp - health.hp)}
          </span>
          <span style={{ color: '#888', fontSize: 11 }}>
            ×{health.lives}
          </span>
        </>
      )}

      {varEntries.length > 0 && (
        <span style={{ color: '#c084fc', fontSize: 10, opacity: 0.8 }}>
          {varEntries.map(([k, v]) => `${k}=${v}`).join(' ')}
        </span>
      )}

      {playerDead && <span style={{ color: '#ff4444' }}>💀 OUCH!</span>}
      {allCollected && <span style={{ color: '#00ff88' }}>🎉 YOU WIN!</span>}
    </div>
  )
}
