import type { Editor } from 'tldraw'
import type { Components } from './ecs'
import { useECS } from './ecs'
import {
  initPhysicsWorld, destroyPhysicsWorld, syncEntitiesToPhysics,
  stepPhysics, isGrounded, setVelocity, getBody, setBodyPosition,
  getActiveCollisions,
} from './physicsWorld'
import { playSound } from './sounds'
import { emit } from './events'

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────

interface AABB {
  x: number; y: number; w: number; h: number
}

function getBounds(editor: Editor, shapeId: string): AABB | null {
  const shape = editor.getShape(shapeId as any)
  if (!shape) return null
  const geo = editor.getShapeGeometry(shape)
  return { x: shape.x, y: shape.y, w: geo.bounds.width, h: geo.bounds.height }
}

function overlaps(a: AABB, b: AABB): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

type EntityEntry = [string, Components]

function query(entities: Record<string, Components>, ...required: (keyof Components)[]): EntityEntry[] {
  return Object.entries(entities).filter(([_, c]) =>
    required.every((r) => c[r] !== undefined)
  )
}

// ──────────────────────────────────────────────
// Input tracking
// ──────────────────────────────────────────────

const keys = new Set<string>()
let inputSetup = false

export function setupInput() {
  if (inputSetup) return
  inputSetup = true
  window.addEventListener('keydown', (e) => {
    keys.add(e.code)
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault()
    }
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
}

// ──────────────────────────────────────────────
// Init / Destroy
// ──────────────────────────────────────────────

export function initSystems() {
  initPhysicsWorld()
}

export function destroySystems() {
  destroyPhysicsWorld()
}

// ──────────────────────────────────────────────
// Systems
// ──────────────────────────────────────────────

/** Reads keyboard input and applies forces via p2 */
function inputSystem(entities: Record<string, Components>) {
  for (const [id, c] of query(entities, 'input', 'velocity')) {
    const input = c.input!
    const body = getBody(id)
    if (!body) continue

    const grounded = isGrounded(id)
    let vx = body.velocity[0]
    const vy = body.velocity[1]

    const speed = input.moveSpeed * 50
    const jump = input.jumpForce * 50

    if (keys.has('ArrowLeft') || keys.has('KeyA')) {
      vx = -speed
    } else if (keys.has('ArrowRight') || keys.has('KeyD')) {
      vx = speed
    } else {
      vx *= 0.8
      if (Math.abs(vx) < 1) vx = 0
    }

    if ((keys.has('ArrowUp') || keys.has('KeyW') || keys.has('Space')) && grounded) {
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
function patrolSystem(editor: Editor, entities: Record<string, Components>) {
  for (const [id, c] of query(entities, 'patrol')) {
    const p = c.patrol!
    p.progress += p.speed * p.direction * 0.01
    if (p.progress >= 1) { p.progress = 1; p.direction = -1 }
    if (p.progress <= 0) { p.progress = 0; p.direction = 1 }

    const nx = p.ax + (p.bx - p.ax) * p.progress
    const ny = p.ay + (p.by - p.ay) * p.progress

    const shape = editor.getShape(id as any)
    if (shape) {
      const geo = editor.getShapeGeometry(shape)
      editor.updateShape({ id: shape.id, type: shape.type, x: nx, y: ny })
      setBodyPosition(id, nx, ny, geo.bounds.width, geo.bounds.height)
    }
  }
}

/** Checks player overlap with collectibles */
function collectSystem(editor: Editor, entities: Record<string, Components>) {
  const store = useECS.getState()
  const players = query(entities, 'input')
  const collisions = getActiveCollisions()

  for (const [pid] of players) {
    const pBox = getBounds(editor, pid)
    if (!pBox) continue

    for (const [cid, c] of query(entities, 'collectible')) {
      if (c.collectible!.collected) continue

      // Check via p2 collisions or AABB fallback
      const hasCollision = collisions.has(`${pid}:${cid}`)
      const cBox = getBounds(editor, cid)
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
function deadlySystem(editor: Editor, entities: Record<string, Components>) {
  const store = useECS.getState()
  if (store.playerDead) return

  const players = query(entities, 'input')
  const collisions = getActiveCollisions()

  for (const [pid, pc] of players) {
    const pBox = getBounds(editor, pid)
    if (!pBox) continue

    // If player has health and is invincible, skip damage
    const health = pc.health
    if (health && Date.now() < health.invincibleUntil) continue

    for (const [did] of query(entities, 'deadly')) {
      if (did === pid) continue

      const hasCollision = collisions.has(`${pid}:${did}`)
      const dBox = getBounds(editor, did)
      const hasOverlap = dBox && overlaps(pBox, dBox)

      if (hasCollision || hasOverlap) {
        // Find respawn point
        let respawnX = 100, respawnY = 200
        for (const [rid, rc] of Object.entries(entities)) {
          if (rc.respawnPoint?.enabled) {
            const rShape = editor.getShape(rid as any)
            if (rShape) { respawnX = rShape.x; respawnY = rShape.y }
            break
          }
        }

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
            setTimeout(() => {
              const shape = editor.getShape(pid as any)
              if (shape) {
                editor.updateShape({ id: shape.id, type: shape.type, x: respawnX, y: respawnY })
                const geo = editor.getShapeGeometry(shape)
                setBodyPosition(pid, respawnX, respawnY, geo.bounds.width, geo.bounds.height)
              }
            }, 300)
          }
        } else {
          // Instant death mode (no health component)
          store.setPlayerDead(true)
          playSound('death')
          emit('player_died', { source: did, final: false })
          setTimeout(() => {
            const shape = editor.getShape(pid as any)
            if (shape) {
              editor.updateShape({ id: shape.id, type: shape.type, x: respawnX, y: respawnY })
              const geo = editor.getShapeGeometry(shape)
              setBodyPosition(pid, respawnX, respawnY, geo.bounds.width, geo.bounds.height)
            }
            store.setPlayerDead(false)
            emit('player_respawn', { x: respawnX, y: respawnY })
          }, 500)
        }
        return // Only process one hit per frame
      }
    }
  }
}

/** Opens gates when conditions are met */
function gateSystem(entities: Record<string, Components>) {
  const collectibles = query(entities, 'collectible')
  const allCollected = collectibles.length > 0 && collectibles.every(([_, c]) => c.collectible!.collected)

  for (const [_, c] of query(entities, 'gate')) {
    const gate = c.gate!
    if (gate.requires === 'all_collectibles') {
      gate.open = allCollected
    }
  }
}

/** Respawn if fallen off map */
function boundsSystem(editor: Editor, entities: Record<string, Components>) {
  for (const [id] of query(entities, 'input')) {
    const shape = editor.getShape(id as any)
    if (!shape) continue
    if (shape.y > 2000) {
      // Find respawn point
      let rx = 100, ry = 200
      for (const [rid, rc] of Object.entries(entities)) {
        if (rc.respawnPoint?.enabled) {
          const rShape = editor.getShape(rid as any)
          if (rShape) { rx = rShape.x; ry = rShape.y }
          break
        }
      }
      editor.updateShape({ id: shape.id, type: shape.type, x: rx, y: ry })
      const geo = editor.getShapeGeometry(shape)
      setBodyPosition(id, rx, ry, geo.bounds.width, geo.bounds.height)
      playSound('death')
    }
  }
}

/** Shooters fire parabolic projectiles at the player */
function shooterSystem(editor: Editor, entities: Record<string, Components>) {
  const store = useECS.getState()
  const now = Date.now()
  const players = query(entities, 'input')
  if (players.length === 0) return

  const [pid] = players[0]
  const playerShape = editor.getShape(pid as any)
  if (!playerShape) return

  for (const [id, c] of query(entities, 'shooter')) {
    const shooter = c.shooter!
    if (now - shooter.lastShot < shooter.interval) continue
    shooter.lastShot = now

    const shape = editor.getShape(id as any)
    if (!shape) continue

    const geo = editor.getShapeGeometry(shape)
    const sx = shape.x + geo.bounds.width / 2
    const sy = shape.y

    // Aim at player with arc
    const px = playerShape.x + 15
    const py = playerShape.y + 15
    const dx = px - sx
    const dy = py - sy
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (dist < 10) continue

    // Launch angle: aim toward player with upward arc
    const angle = Math.atan2(dy, dx)
    const launchAngle = angle - 0.3 // arc upward a bit
    const vx = Math.cos(launchAngle) * shooter.speed
    const vy = Math.sin(launchAngle) * shooter.speed

    // Create fireball shape
    playSound('shoot')
    editor.createShape({
      type: 'geo',
      x: sx - 6,
      y: sy - 6,
      props: { w: 12, h: 12, fill: 'solid', color: 'orange', geo: 'ellipse' },
    })

    // Find the just-created shape (last geo shape created)
    const allShapes = editor.getCurrentPageShapes()
    const fireball = allShapes[allShapes.length - 1]
    if (!fireball) continue

    store.setComponents(fireball.id, {
      velocity: { vx, vy },
      gravity: { strength: shooter.arcHeight, maxFall: 20 },
      deadly: { enabled: true },
      projectile: { owner: id, lifetime: 4000, spawnedAt: now },
    })
  }
}

/** Clean up expired projectiles */
function projectileSystem(editor: Editor, entities: Record<string, Components>) {
  const store = useECS.getState()
  const now = Date.now()

  for (const [id, c] of query(entities, 'projectile')) {
    const proj = c.projectile!
    // Despawn if expired or off screen
    const shape = editor.getShape(id as any)
    const expired = now - proj.spawnedAt > proj.lifetime
    const offScreen = shape && (shape.y > 2000 || shape.x < -1000 || shape.x > 5000)

    if (expired || offScreen) {
      store.removeEntity(id)
      if (shape) {
        editor.deleteShape(shape.id)
      }
    }
  }
}

// ──────────────────────────────────────────────
// System Runner
// ──────────────────────────────────────────────

const FIXED_DT = 1 / 60

export function runSystems(editor: Editor) {
  const entities = useECS.getState().entities

  // Sync ECS → p2
  syncEntitiesToPhysics(editor)

  // Run gameplay systems
  inputSystem(entities)
  patrolSystem(editor, entities)
  shooterSystem(editor, entities)

  // Step physics
  stepPhysics(editor, FIXED_DT)

  // Post-physics systems
  collectSystem(editor, entities)
  deadlySystem(editor, entities)
  gateSystem(entities)
  boundsSystem(editor, entities)
  projectileSystem(editor, entities)
}
