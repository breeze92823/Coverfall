// Box-vs-voxel character physics shared by every fighter: per-axis
// moves snapped to block faces, one-block auto step-up, ladders, crouching.
// pos is the centre of the feet.
import { B, BODY } from './config.js'
import { S } from './voxels.js'

const EPS = 0.001
const MAX_SUB = 0.2 // m per collision sub-step (well under one block)

export class Body {
  constructor(world) {
    this.world = world
    this.pos = { x: 0, y: 0, z: 0 }
    this.vel = { x: 0, y: 0, z: 0 }
    this.half = BODY.halfWidth
    this.height = BODY.height
    this.crouched = false
    this.grounded = false
    this.onLadder = false
    this.offLadderT = 99 // s since the body last touched a ladder
    this.stepOffset = 0 // eye smoothing after a step-up, decays to 0
    this.fallSpeed = 0 // last landing speed, for landing effects
    this.landed = false
  }

  reset(x, y, z) {
    this.pos.x = x
    this.pos.y = y
    this.pos.z = z
    this.vel.x = this.vel.y = this.vel.z = 0
    this.crouched = false
    this.height = BODY.height
    this.stepOffset = 0
    this.offLadderT = 99
  }

  overlaps(x, y, z, h = this.height) {
    const r = this.half
    return this.world.boxSolid(x - r, y, z - r, x + r, y + h, z + r)
  }

  setCrouch(want) {
    if (want === this.crouched) return
    if (!want && this.overlaps(this.pos.x, this.pos.y, this.pos.z, BODY.height)) return // no headroom
    this.crouched = want
    this.height = want ? BODY.crouchHeight : BODY.height
  }

  // wishX/wishZ: desired horizontal velocity (m/s). climb: -1..1 ladder input.
  step(dt, wishX, wishZ, jump, climb = 0) {
    const r = this.half
    const w = this.world
    const g = r + BODY.ladderReach // grab a ladder a little before standing inside it
    this.onLadder = w.boxHasType(this.pos.x - g, this.pos.y + 0.1, this.pos.z - g, this.pos.x + g, this.pos.y + this.height * 0.9, this.pos.z + g, B.LADDER)
    this.offLadderT = this.onLadder ? 0 : this.offLadderT + dt

    // Horizontal acceleration toward the wish velocity.
    const accel = this.grounded ? BODY.accel : BODY.airAccel
    const dvx = wishX - this.vel.x
    const dvz = wishZ - this.vel.z
    const dl = Math.hypot(dvx, dvz)
    const maxDv = accel * dt
    if (dl > maxDv) {
      this.vel.x += (dvx / dl) * maxDv
      this.vel.z += (dvz / dl) * maxDv
    } else {
      this.vel.x = wishX
      this.vel.z = wishZ
    }

    if (this.onLadder && climb !== 0) {
      this.vel.y = climb * BODY.climbSpeed
    } else if (this.onLadder && !this.grounded) {
      this.vel.y = 0 // hang on: no input keeps you where you are
    } else {
      this.vel.y = Math.max(this.vel.y + BODY.gravity * dt, -BODY.maxFall)
    }
    if (jump && (this.grounded || (this.onLadder && climb === 0))) { // on a ladder, jump climbs (game.js)
      this.vel.y = BODY.jumpSpeed
      this.grounded = false
    }

    const wasGrounded = this.grounded
    // Just off the top of a ladder: step over the floor edge as if walking up a stair.
    const canStep = wasGrounded || this.offLadderT < BODY.ladderGrace
    const vyBefore = this.vel.y
    this.grounded = false
    this.landed = false

    const dx = this.vel.x * dt
    const dy = this.vel.y * dt
    const dz = this.vel.z * dt
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / MAX_SUB))
    for (let s = 0; s < steps; s++) {
      this.moveX(dx / steps, canStep)
      this.moveZ(dz / steps, canStep)
      this.moveY(dy / steps)
    }
    if (this.grounded && !wasGrounded) {
      this.landed = true
      this.fallSpeed = -vyBefore
    }
    // Ground probe: stay grounded when standing exactly on a face.
    if (!this.grounded && this.vel.y <= 0 && this.overlaps(this.pos.x, this.pos.y - 0.02, this.pos.z, 0.02)) this.grounded = true
    if (this.grounded) {
      const f = Math.max(0, 1 - BODY.friction * dt * (wishX === 0 && wishZ === 0 ? 1 : 0))
      this.vel.x *= f
      this.vel.z *= f
    }
    this.stepOffset *= Math.max(0, 1 - dt * 14)
  }

  moveX(d, canStep) {
    if (!d) return
    const p = this.pos
    const nx = p.x + d
    if (!this.overlaps(nx, p.y, p.z)) {
      p.x = nx
      return
    }
    if (canStep && this.tryStep(nx, p.z)) return
    const r = this.half
    p.x = d > 0 ? Math.floor((nx + r) / S) * S - r - EPS : Math.ceil((nx - r) / S) * S + r + EPS
    if (this.overlaps(p.x, p.y, p.z)) p.x = nx - d // safety
    this.vel.x = 0
  }

  moveZ(d, canStep) {
    if (!d) return
    const p = this.pos
    const nz = p.z + d
    if (!this.overlaps(p.x, p.y, nz)) {
      p.z = nz
      return
    }
    if (canStep && this.tryStep(p.x, nz)) return
    const r = this.half
    p.z = d > 0 ? Math.floor((nz + r) / S) * S - r - EPS : Math.ceil((nz - r) / S) * S + r + EPS
    if (this.overlaps(p.x, p.y, p.z)) p.z = nz - d
    this.vel.z = 0
  }

  // Walk up a single block: the new spot one step higher must be free. Coming off a ladder the
  // body may climb a little higher (BODY.ladderMantle) to get over the floor edge at the top.
  tryStep(x, z) {
    const p = this.pos
    const max = this.offLadderT < BODY.ladderGrace ? BODY.ladderMantle : BODY.stepHeight
    let top = Math.floor(p.y / S) * S + S // top of the block in front
    while (top - p.y <= max && this.overlaps(x, top + EPS, z)) top += S
    const rise = top - p.y
    if (rise <= 0 || rise > max) return false
    if (this.overlaps(p.x, top + EPS, p.z)) return false // head bump above us
    p.x = x
    p.z = z
    p.y = top + EPS
    if (this.vel.y > 0) this.vel.y = 0 // off a ladder: land on the floor instead of hopping
    this.stepOffset -= rise
    this.grounded = true
    return true
  }

  moveY(d) {
    if (!d) return
    const p = this.pos
    const ny = p.y + d
    if (!this.overlaps(p.x, ny, p.z)) {
      p.y = ny
      return
    }
    if (d < 0) {
      p.y = Math.ceil(ny / S) * S + EPS
      this.grounded = true
    } else {
      p.y = Math.floor((ny + this.height) / S) * S - this.height - EPS
    }
    if (this.overlaps(p.x, p.y, p.z)) p.y = ny - d
    this.vel.y = 0
  }

  // Shove (explosions); lifts off the ground.
  impulse(x, y, z) {
    this.vel.x += x
    this.vel.y = Math.max(this.vel.y, 0) + y
    this.vel.z += z
    this.grounded = false
  }
}
