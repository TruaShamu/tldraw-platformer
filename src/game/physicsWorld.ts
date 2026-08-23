import * as p2 from 'p2-es'
import type { Editor } from 'tldraw'
import { useECS } from './ecs'

// ──────────────────────────────────────────────
// Physics World
// ──────────────────────────────────────────────

let world: p2.World | null = null
const bodyMap = new Map<string, p2.Body>()    // shapeId → p2 body
const idMap = new Map<number, string>()        // p2 body.id → shapeId

// Collision groups
const PLAYER = 1
const PLATFORM = 2
const DEADLY = 4
const COLLECTIBLE = 8

// Track active collisions this frame
const activeCollisions = new Set<string>() // "entityA:entityB"

export function getActiveCollisions(): Set<string> {
  return activeCollisions
}

export function initPhysicsWorld() {
  world = new p2.World({ gravity: [0, 600] })
  world.defaultContactMaterial.friction = 0.3
  world.defaultContactMaterial.restitution = 0

  // Collision event tracking
  world.on('beginContact', (evt: any) => {
    const idA = idMap.get(evt.bodyA.id)
    const idB = idMap.get(evt.bodyB.id)
    if (idA && idB) {
      activeCollisions.add(`${idA}:${idB}`)
      activeCollisions.add(`${idB}:${idA}`)
    }
  })

  world.on('endContact', (evt: any) => {
    const idA = idMap.get(evt.bodyA.id)
    const idB = idMap.get(evt.bodyB.id)
    if (idA && idB) {
      activeCollisions.delete(`${idA}:${idB}`)
      activeCollisions.delete(`${idB}:${idA}`)
    }
  })

  bodyMap.clear()
  idMap.clear()
}

export function destroyPhysicsWorld() {
  if (world) {
    world.clear()
    world = null
  }
  bodyMap.clear()
  idMap.clear()
  activeCollisions.clear()
}

export function getWorld(): p2.World | null {
  return world
}

// ──────────────────────────────────────────────
// Body sync: tldraw shapes ↔ p2 bodies
// ──────────────────────────────────────────────

interface BodyConfig {
  x: number
  y: number
  w: number
  h: number
  type: 'dynamic' | 'static' | 'kinematic'
  isSensor?: boolean
  collisionGroup?: number
  collisionMask?: number
  fixedRotation?: boolean
  mass?: number
  damping?: number
}

function createBody(shapeId: string, config: BodyConfig): p2.Body {
  if (!world) throw new Error('Physics world not initialized')

  // Remove existing body if any
  removeBody(shapeId)

  const body = new p2.Body({
    mass: config.type === 'dynamic' ? (config.mass ?? 1) : 0,
    type: config.type === 'dynamic' ? p2.Body.DYNAMIC
        : config.type === 'kinematic' ? p2.Body.KINEMATIC
        : p2.Body.STATIC,
    position: [config.x + config.w / 2, config.y + config.h / 2],
    fixedRotation: config.fixedRotation ?? true,
    damping: config.damping ?? 0,
  })

  const shape = new p2.Box({ width: config.w, height: config.h })
  shape.collisionGroup = config.collisionGroup ?? (PLAYER | PLATFORM)
  shape.collisionMask = config.collisionMask ?? (PLAYER | PLATFORM | DEADLY | COLLECTIBLE)
  shape.sensor = config.isSensor ?? false
  body.addShape(shape)

  world.addBody(body)
  bodyMap.set(shapeId, body)
  idMap.set(body.id, shapeId)

  return body
}

function removeBody(shapeId: string) {
  if (!world) return
  const body = bodyMap.get(shapeId)
  if (body) {
    world.removeBody(body)
    idMap.delete(body.id)
    bodyMap.delete(shapeId)
  }
}

// ──────────────────────────────────────────────
// Sync ECS entities to p2 bodies
// ──────────────────────────────────────────────

export function syncEntitiesToPhysics(editor: Editor) {
  if (!world) return

  const entities = useECS.getState().entities
  const activeIds = new Set<string>()

  // Only the current scene's shapes take part in the simulation. `getShape`
  // resolves across every page, so without this filter an entity authored in
  // another scene becomes an invisible body in this one — a clicker's buttons
  // silently walling off the platformer.
  const inScene = new Set(editor.getCurrentPageShapeIds())

  for (const [id, components] of Object.entries(entities)) {
    if (!inScene.has(id as any)) continue
    const shape = editor.getShape(id as any)
    if (!shape) continue

    const geo = editor.getShapeGeometry(shape)
    const w = geo.bounds.width
    const h = geo.bounds.height

    activeIds.add(id)
    const existingBody = bodyMap.get(id)

    // Determine body type from components
    const isDynamic = !!components.velocity || !!components.gravity || !!components.input || !!components.pushable
    const isKinematic = !!components.patrol && !isDynamic
    const isSensor = !!components.collectible || (!!components.deadly && !components.solid)
    const isPushable = !!components.pushable

    if (!existingBody) {
      // Create new body
      const body = createBody(id, {
        x: shape.x,
        y: shape.y,
        w, h,
        type: isDynamic ? 'dynamic' : isKinematic ? 'kinematic' : 'static',
        isSensor,
        mass: isPushable ? 5 : 1,
        damping: isPushable ? (components.pushable!.friction * 0.5) : 0,
        collisionGroup: components.input ? PLAYER
          : components.deadly ? DEADLY
          : components.collectible ? COLLECTIBLE
          : PLATFORM,
        collisionMask: components.input ? (PLATFORM | DEADLY | COLLECTIBLE)
          : isPushable ? (PLAYER | PLATFORM)
          : components.collectible ? PLAYER
          : components.deadly ? PLAYER
          : PLAYER | PLATFORM,
      })

      // Apply initial velocity
      if (components.velocity) {
        body.velocity = [components.velocity.vx, components.velocity.vy]
      }
    } else {
      // Update static/kinematic body positions from tldraw
      if (existingBody.type === p2.Body.STATIC || existingBody.type === p2.Body.KINEMATIC) {
        existingBody.position = [shape.x + w / 2, shape.y + h / 2]
      }
    }
  }

  // Remove bodies for entities that no longer exist
  for (const [id] of bodyMap) {
    if (!activeIds.has(id)) {
      removeBody(id)
    }
  }
}

// ──────────────────────────────────────────────
// Step physics and write back to tldraw
// ──────────────────────────────────────────────

export function stepPhysics(editor: Editor, dt: number) {
  if (!world) return

  world.step(dt, dt, 10)

  const entities = useECS.getState().entities

  for (const [id, components] of Object.entries(entities)) {
    const body = bodyMap.get(id)
    if (!body) continue

    const shape = editor.getShape(id as any)
    if (!shape) continue

    const geo = editor.getShapeGeometry(shape)
    const w = geo.bounds.width
    const h = geo.bounds.height

    // Write p2 positions back to tldraw for dynamic bodies
    if (body.type === p2.Body.DYNAMIC) {
      const newX = body.position[0] - w / 2
      const newY = body.position[1] - h / 2
      editor.updateShape({ id: shape.id, type: shape.type, x: newX, y: newY })

      // Sync velocity back to ECS
      if (components.velocity) {
        components.velocity.vx = body.velocity[0]
        components.velocity.vy = body.velocity[1]
      }
    }
  }
}

// ──────────────────────────────────────────────
// Grounded check via contact equations
// ──────────────────────────────────────────────

export function isGrounded(shapeId: string): boolean {
  if (!world) return false
  const body = bodyMap.get(shapeId)
  if (!body) return false

  for (const eq of world.narrowphase.contactEquations) {
    if (eq.bodyA !== body && eq.bodyB !== body) continue

    // normalA points from bodyA toward bodyB
    // Player is bodyB, platform is bodyA: normalA points up [0,-1] → grounded
    // Player is bodyA, platform is bodyB: normalA points down [0,1] → grounded
    if (eq.bodyB === body && eq.normalA[1] < -0.5) return true
    if (eq.bodyA === body && eq.normalA[1] > 0.5) return true
  }
  return false
}

// ──────────────────────────────────────────────
// Apply forces/impulses
// ──────────────────────────────────────────────

export function setVelocity(shapeId: string, vx: number, vy: number) {
  const body = bodyMap.get(shapeId)
  if (body) {
    body.velocity = [vx, vy]
  }
}

export function applyImpulse(shapeId: string, ix: number, iy: number) {
  const body = bodyMap.get(shapeId)
  if (body) {
    body.applyImpulse([ix, iy])
  }
}

export function getBody(shapeId: string): p2.Body | undefined {
  return bodyMap.get(shapeId)
}

export function setBodyPosition(shapeId: string, x: number, y: number, w: number, h: number) {
  const body = bodyMap.get(shapeId)
  if (body) {
    body.position = [x + w / 2, y + h / 2]
    body.velocity = [0, 0]
  }
}
