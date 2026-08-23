import type { SceneView, Transform } from '../sceneView'
import type { Components } from '../ecs'
import { useECS, queryEntities } from '../ecs'
import {
  initPhysicsWorld, destroyPhysicsWorld, syncEntitiesToPhysics,
  stepPhysics, isGrounded, setVelocity, getBody, setBodyPosition,
  getActiveCollisions, getWorld,
} from '../physicsWorld'
import { playSound } from '../sounds'
import { emit } from '../events'
import { isKeyDown } from '../input'
import { FIXED_DT } from '../time'
import type { SpacePack } from './types'

// ──────────────────────────────────────────────
// Continuous 2D space pack
//
// Rigid-body 2D simulation on p2: gravity, collision, jumping, projectiles.
// This is the original platformer pipeline, now isolated behind SpacePack so a
// scene that does not use it pays nothing.
// ──────────────────────────────────────────────

// ── Geometry helpers ──

/** An axis-aligned box. Identical to a `Transform`; named for what it is used for. */
type AABB = Transform

function overlaps(a: AABB, b: AABB): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

function findRespawnPoint(
  view: SceneView,
  entities: Record<string, Components>,
): { x: number, y: number } {
  for (const [rid, rc] of Object.entries(entities)) {
    if (rc.respawnPoint?.enabled) {
      const t = view.getTransform(rid)
      if (t) return { x: t.x, y: t.y }
      break
    }
  }
  return { x: 100, y: 200 }
}

function teleport(view: SceneView, id: string, x: number, y: number) {
  const t = view.getTransform(id)
  if (!t) return
  view.setPosition(id, x, y)
  setBodyPosition(id, x, y, t.w, t.h)
}

// ── Deferred work ──
//
// Respawns are delayed, so a pending timer can outlive the world it was
// scheduled against. Timers are tracked and cleared on teardown, and each
// callback re-checks that the pack is still live before touching anything.

const pendingTimers = new Set<ReturnType<typeof setTimeout>>()
let active = false

function schedule(fn: () => void, ms: number): void {
  const timer = setTimeout(() => {
    pendingTimers.delete(timer)
    fn()
  }, ms)
  pendingTimers.add(timer)
}

function clearScheduled(): void {
  for (const timer of pendingTimers) clearTimeout(timer)
  pendingTimers.clear()
}

function canRunScheduled(): boolean {
  return active && getWorld() !== null
}

// ── Systems ──

/** Reads keyboard input and applies forces via p2 */
function inputSystem(entities: Record<string, Components>) {
  for (const [id, c] of queryEntities(entities, 'input', 'velocity')) {
    const input = c.input!
    const body = getBody(id)
    if (!body) continue

    const grounded = isGrounded(id)
    let vx = body.velocity[0]
    const vy = body.velocity[1]

    const speed = input.moveSpeed * 50
    const jump = input.jumpForce * 50

    if (isKeyDown('ArrowLeft', 'KeyA')) {
      vx = -speed
    } else if (isKeyDown('ArrowRight', 'KeyD')) {
      vx = speed
    } else {
      vx *= 0.8
      if (Math.abs(vx) < 1) vx = 0
    }

    if (isKeyDown('ArrowUp', 'KeyW', 'Space') && grounded) {
      setVelocity(id, vx, jump)
      playSound('jump')
    } else {
      setVelocity(id, vx, vy)
    }

    // Track direction in velocity component for sprite flipping
    c.velocity!.vx = vx
    c.velocity!.vy = vy
  }
}

/** Moves patrol entities along their path (kinematic) */
function patrolSystem(view: SceneView, entities: Record<string, Components>) {
  for (const [id, c] of queryEntities(entities, 'patrol')) {
    const p = c.patrol!
    p.progress += p.speed * p.direction * 0.01
    if (p.progress >= 1) { p.progress = 1; p.direction = -1 }
    if (p.progress <= 0) { p.progress = 0; p.direction = 1 }

    const nx = p.ax + (p.bx - p.ax) * p.progress
    const ny = p.ay + (p.by - p.ay) * p.progress

    teleport(view, id, nx, ny)
  }
}

/** Checks player overlap with collectibles */
function collectSystem(view: SceneView, entities: Record<string, Components>) {
  const store = useECS.getState()
  const players = queryEntities(entities, 'input')
  const collisions = getActiveCollisions()

  for (const [pid] of players) {
    const pBox = view.getTransform(pid)
    if (!pBox) continue

    for (const [cid, c] of queryEntities(entities, 'collectible')) {
      if (c.collectible!.collected) continue

      // Check via p2 collisions or AABB fallback
      const hasCollision = collisions.has(`${pid}:${cid}`)
      const cBox = view.getTransform(cid)
      const hasOverlap = cBox && overlaps(pBox, cBox)

      if (hasCollision || hasOverlap) {
        c.collectible!.collected = true
        store.setScore(store.score + 1)
        playSound('collect')
        emit('collected', { id: cid, score: store.score + 1 })
        emit('score_changed', { score: store.score + 1 })
      }
    }
  }
}

/** Checks player overlap with deadly entities */
function deadlySystem(view: SceneView, entities: Record<string, Components>) {
  const store = useECS.getState()
  if (store.playerDead) return

  const players = queryEntities(entities, 'input')
  const collisions = getActiveCollisions()

  for (const [pid, pc] of players) {
    const pBox = view.getTransform(pid)
    if (!pBox) continue

    // If player has health and is invincible, skip damage
    const health = pc.health
    if (health && Date.now() < health.invincibleUntil) continue

    for (const [did] of queryEntities(entities, 'deadly')) {
      if (did === pid) continue

      const hasCollision = collisions.has(`${pid}:${did}`)
      const dBox = view.getTransform(did)
      const hasOverlap = dBox && overlaps(pBox, dBox)

      if (hasCollision || hasOverlap) {
        const respawn = findRespawnPoint(view, entities)

        if (health) {
          // Damage mode — reduce HP
          health.hp--
          health.invincibleUntil = Date.now() + 1500 // 1.5s invincibility
          playSound('hit')
          emit('player_hurt', { hp: health.hp, lives: health.lives, source: did })

          if (health.hp <= 0) {
            health.lives--
            if (health.lives <= 0) {
              // Game over
              store.setPlayerDead(true)
              playSound('death')
              emit('player_died', { source: did, lives: 0, final: true })
              return
            }
            // Respawn with full HP
            health.hp = health.maxHp
            playSound('death')
            schedule(() => {
              if (!canRunScheduled()) return
              teleport(view, pid, respawn.x, respawn.y)
            }, 300)
          }
        } else {
          // Instant death mode (no health component)
          store.setPlayerDead(true)
          playSound('death')
          emit('player_died', { source: did, final: false })
          schedule(() => {
            if (!canRunScheduled()) return
            teleport(view, pid, respawn.x, respawn.y)
            store.setPlayerDead(false)
            emit('player_respawn', { x: respawn.x, y: respawn.y })
          }, 500)
        }
        return // Only process one hit per frame
      }
    }
  }
}

/** Opens gates when conditions are met */
function gateSystem(entities: Record<string, Components>) {
  const collectibles = queryEntities(entities, 'collectible')
  const allCollected = collectibles.length > 0 && collectibles.every(([_, c]) => c.collectible!.collected)

  for (const [_, c] of queryEntities(entities, 'gate')) {
    const gate = c.gate!
    if (gate.requires === 'all_collectibles') {
      gate.open = allCollected
    }
  }
}

/** Respawn if fallen off map */
function boundsSystem(view: SceneView, entities: Record<string, Components>) {
  for (const [id] of queryEntities(entities, 'input')) {
    const t = view.getTransform(id)
    if (!t) continue
    if (t.y > 2000) {
      const respawn = findRespawnPoint(view, entities)
      teleport(view, id, respawn.x, respawn.y)
      playSound('death')
    }
  }
}

/** Shooters fire parabolic projectiles at the player */
function shooterSystem(view: SceneView, entities: Record<string, Components>) {
  const store = useECS.getState()
  const now = Date.now()
  const players = queryEntities(entities, 'input')
  if (players.length === 0) return

  const [pid] = players[0]
  const playerBox = view.getTransform(pid)
  if (!playerBox) return

  for (const [id, c] of queryEntities(entities, 'shooter')) {
    const shooter = c.shooter!
    if (now - shooter.lastShot < shooter.interval) continue
    shooter.lastShot = now

    const t = view.getTransform(id)
    if (!t) continue

    const sx = t.x + t.w / 2
    const sy = t.y

    // Aim at player with arc
    const px = playerBox.x + 15
    const py = playerBox.y + 15
    const dx = px - sx
    const dy = py - sy
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (dist < 10) continue

    // Launch angle: aim toward player with upward arc
    const angle = Math.atan2(dy, dx)
    const launchAngle = angle - 0.3 // arc upward a bit
    const vx = Math.cos(launchAngle) * shooter.speed
    const vy = Math.sin(launchAngle) * shooter.speed

    // Create fireball
    playSound('shoot')
    const fireball = view.create({
      type: 'geo',
      x: sx - 6,
      y: sy - 6,
      w: 12,
      h: 12,
      props: { fill: 'solid', color: 'orange', geo: 'ellipse' },
    })

    store.setComponents(fireball, {
      velocity: { vx, vy },
      gravity: { strength: shooter.arcHeight, maxFall: 20 },
      deadly: { enabled: true },
      projectile: { owner: id, lifetime: 4000, spawnedAt: now },
    })
  }
}

/** Clean up expired projectiles */
function projectileSystem(view: SceneView, entities: Record<string, Components>) {
  const store = useECS.getState()
  const now = Date.now()

  for (const [id, c] of queryEntities(entities, 'projectile')) {
    const proj = c.projectile!
    // Despawn if expired or off screen
    const t = view.getTransform(id)
    const expired = now - proj.spawnedAt > proj.lifetime
    const offScreen = t && (t.y > 2000 || t.x < -1000 || t.x > 5000)

    if (expired || offScreen) {
      store.removeEntity(id)
      view.destroy(id)
    }
  }
}

// ── Pack ──

export const continuous2dPack: SpacePack = {
  id: 'continuous2d',
  label: '2D physics',
  description: 'Rigid-body 2D simulation — platformers, pachinko, physics puzzles',

  init() {
    // Defensive cleanup prevents timers from an interrupted previous run
    // carrying into the next one.
    clearScheduled()
    active = true
    initPhysicsWorld()
  },

  destroy() {
    active = false
    clearScheduled()
    destroyPhysicsWorld()
  },

  run(view: SceneView) {
    const entities = useECS.getState().entities

    // Sync ECS → p2
    syncEntitiesToPhysics(view)

    // Run gameplay systems
    inputSystem(entities)
    patrolSystem(view, entities)
    shooterSystem(view, entities)

    // Step physics
    stepPhysics(view, FIXED_DT)

    // Post-physics systems
    collectSystem(view, entities)
    deadlySystem(view, entities)
    gateSystem(entities)
    boundsSystem(view, entities)
    projectileSystem(view, entities)
  },
}
