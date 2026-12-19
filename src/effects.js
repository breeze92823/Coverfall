// Effect recipes: each combines particles, debris, light, shake and sound.
// Counts scale with the graphics preset's particle/debris multipliers.
import { Color } from 'three'
import * as audio from './audio.js'
import { BLOCKS, FX } from './config.js'
import { COL, S } from './voxels.js'

const rand = (a, b) => a + Math.random() * (b - a)
const C = {
  spark: new Color(1.0, 0.75, 0.35),
  sparkHot: new Color(1.0, 0.95, 0.7),
  fire: new Color(1.0, 0.55, 0.15),
  fireCore: new Color(1.0, 0.85, 0.5),
  smoke: new Color(0.42, 0.42, 0.45),
  smokeLight: new Color(0.75, 0.76, 0.8),
  dust: new Color(0.8, 0.8, 0.82),
  muzzle: new Color(1.0, 0.8, 0.45),
  ember: new Color(1.0, 0.45, 0.12),
  heat: new Color(0.86, 0.87, 0.9),
  white: new Color(1, 1, 1),
}
const tmp = new Color()
const tmp2 = new Color()

export class Effects {
  constructor(fx, preset) {
    this.fx = fx // { add, alpha, debris, tracers, rings, flash }
    this.setPreset(preset)
    this.shake = 0
    this.listener = { x: 0, y: 0, z: 0 }
    this.breakSoundT = 0
  }

  setPreset(p) {
    this.pk = p.particles
    this.dk = p.debris
  }

  n(count) {
    const v = count * this.pk
    return Math.floor(v) + (Math.random() < v % 1 ? 1 : 0)
  }

  addShake(amount, x, y, z) {
    let a = amount
    if (x !== undefined) {
      const d = Math.hypot(x - this.listener.x, y - this.listener.y, z - this.listener.z)
      a = amount / (1 + d * d * 0.02)
    }
    this.shake = Math.min(1.2, this.shake + a)
  }

  blockColor(t) {
    return tmp.setRGB(COL[t * 3], COL[t * 3 + 1], COL[t * 3 + 2])
  }

  // Bullet hitting a block face: a hole, a hot ember, a flash, sparks off metal,
  // a jet of dust and chips in the block's colour.
  impact(x, y, z, nx, ny, nz, t) {
    const b = BLOCKS[t]
    const { add, alpha, debris, decals } = this.fx
    const metal = b?.sound === 'metal'
    const ox = x + nx * 0.05
    const oy = y + ny * 0.05
    const oz = z + nz * 0.05
    decals?.spawn(x, y, z, nx, ny, nz)
    add.spawn(ox, oy, oz, 0, 0, 0, 0.05, metal ? 0.42 : 0.3, C.sparkHot, 1)
    add.spawn(x + nx * 0.01, y + ny * 0.01, z + nz * 0.01, 0, 0, 0, rand(0.35, 0.6), 0.07, C.ember, 0.9, 0, 0, -0.05)
    const sparks = metal ? 9 : b?.sound === 'concrete' ? 3 : 0
    for (let i = this.n(sparks); i > 0; i--) {
      add.spawn(x, y, z, nx * rand(2, 7) + rand(-3.5, 3.5), ny * rand(2, 7) + rand(-1, 4.5), nz * rand(2, 7) + rand(-3.5, 3.5), rand(0.15, 0.4), rand(0.035, 0.075), i % 2 ? C.spark : C.sparkHot, 1, 1.5, -14)
    }
    const col = tmp2.copy(this.blockColor(t)).lerp(C.dust, 0.4)
    // A fast jet straight off the face, then a slow puff that hangs.
    for (let i = this.n(metal ? 2 : 3); i > 0; i--) {
      alpha.spawn(ox, oy, oz, nx * rand(3, 6) + rand(-0.6, 0.6), ny * rand(3, 6) + rand(0, 0.8), nz * rand(3, 6) + rand(-0.6, 0.6), rand(0.25, 0.45), rand(0.08, 0.16), col, 0.8, 7, -2, 0.6)
    }
    for (let i = this.n(metal ? 2 : 4); i > 0; i--) {
      alpha.spawn(ox, oy, oz, nx * rand(0.5, 2) + rand(-0.6, 0.6), ny * rand(0.5, 2) + rand(0, 1), nz * rand(0.5, 2) + rand(-0.6, 0.6), rand(0.5, 1.0), rand(0.15, 0.3), col, 0.65, 3, -0.6, 0.55)
    }
    for (let c = Math.random() < this.dk ? (metal ? 1 : 2) : 0; c > 0; c--) {
      const s = rand(0.035, 0.08)
      debris.spawnBlock(t, x + nx * 0.06, y + ny * 0.06, z + nz * 0.06, nx * rand(1.5, 4) + rand(-1.5, 1.5), rand(1.5, 4), nz * rand(1.5, 4) + rand(-1.5, 1.5), s)
    }
    if (b) audio.impact({ x, y, z }, b.sound)
  }

  // A block just broke apart.
  breakBlock(i, j, k, t, cause) {
    const x = (i + 0.5) * S
    const y = (j + 0.5) * S
    const z = (k + 0.5) * S
    const b = BLOCKS[t]
    const { alpha, debris } = this.fx
    const heavy = cause === 'tnt'
    const chunks = heavy ? (Math.random() < 0.5 * this.dk ? 1 : 0) : Math.max(1, Math.round(FX.debrisPerBreak * this.dk))
    for (let c = 0; c < chunks; c++) {
      const s = rand(0.14, 0.3)
      const ex = heavy ? 1 : 0.4
      debris.spawnBlock(t, x + rand(-0.12, 0.12), y + rand(-0.12, 0.12), z + rand(-0.12, 0.12), rand(-2, 2) * ex * 2, rand(1, 4) * (heavy ? 1.6 : 1), rand(-2, 2) * ex * 2, s)
    }
    if (!heavy || Math.random() < 0.3) {
      const col = tmp2.copy(this.blockColor(t)).lerp(C.dust, 0.5)
      for (let p = this.n(heavy ? 1 : 3); p > 0; p--) alpha.spawn(x, y, z, rand(-1, 1), rand(0, 1.5), rand(-1, 1), rand(0.6, 1.1), rand(0.35, 0.6), col, 0.55, 2, 0.3, 0.6)
    }
    if (!heavy && b) audio.breakBlock({ x, y, z }, b.sound)
  }

  explosion(x, y, z) {
    const { add, alpha, rings, flash } = this.fx
    add.spawn(x, y, z, 0, 0, 0, 0.18, 7, C.sparkHot, 1, 0, 0, 10)
    for (let i = this.n(34); i > 0; i--) {
      const a = Math.random() * Math.PI * 2
      const u = rand(-0.2, 1)
      const sp = rand(3, 9)
      const r = Math.sqrt(1 - u * u)
      add.spawn(x, y, z, Math.cos(a) * r * sp, u * sp + 1.5, Math.sin(a) * r * sp, rand(0.3, 0.7), rand(0.6, 1.4), i % 3 ? C.fire : C.fireCore, 0.95, 3.5, 2, 1.8)
    }
    for (let i = this.n(26); i > 0; i--) {
      add.spawn(x, y, z, rand(-14, 14), rand(2, 14), rand(-14, 14), rand(0.4, 0.9), rand(0.05, 0.1), C.sparkHot, 1, 1.2, -18)
    }
    for (let i = this.n(22); i > 0; i--) {
      alpha.spawn(x + rand(-1, 1), y + rand(-0.5, 1), z + rand(-1, 1), rand(-2.5, 2.5), rand(1, 4), rand(-2.5, 2.5), rand(1.6, 3.2), rand(1.2, 2.2), i % 2 ? C.smoke : C.smokeLight, 0.6, 1.4, 0.6, 1.3)
    }
    rings.spawn(x, y + 0.1, z, 7)
    flash.fire(x, y + 1, z, 60, 0xffa955, 22)
    this.addShake(1.1, x, y, z)
    audio.explosion({ x, y, z })
  }

  // own: the player's rifle (closer, so smaller particles, plus side vents from the brake).
  muzzle(x, y, z, dx, dy, dz, own = false) {
    const { add, alpha, flash } = this.fx
    const k = own ? 0.6 : 1
    add.spawn(x, y, z, dx * 2, dy * 2, dz * 2, 0.05, own ? 0.2 : 0.5, C.muzzle, 1)
    for (let i = this.n(own ? 5 : 3); i > 0; i--) add.spawn(x, y, z, dx * rand(5, 12) + rand(-1.2, 1.2), dy * rand(5, 12) + rand(-1.2, 1.2), dz * rand(5, 12) + rand(-1.2, 1.2), rand(0.05, 0.14), rand(0.03, 0.08) * k + 0.02, C.sparkHot, 1, 4, -3)
    if (own) {
      // Brake vents: two little jets out to the sides.
      const sx = -dz
      const sz = dx
      for (const sgn of [-1, 1]) add.spawn(x, y, z, sx * sgn * rand(2, 4) + dx * 2, rand(0, 0.5), sz * sgn * rand(2, 4) + dz * 2, 0.05, 0.12, C.muzzle, 0.8, 6)
    }
    if (Math.random() < 0.75) alpha.spawn(x, y, z, dx * 1.6 + rand(-0.3, 0.3), dy * 1.5 + rand(0, 0.6), dz * 1.6 + rand(-0.3, 0.3), rand(0.5, 1.0), rand(0.12, 0.26) * (own ? 0.8 : 1), C.smokeLight, 0.28, 2.2, 0.4, 0.9)
    flash.fire(x, y, z, own ? 8 : 6, 0xffc26b, own ? 11 : 9)
  }

  // Wisps off a hot barrel after a long burst.
  barrelSmoke(x, y, z, heat) {
    if (Math.random() > 0.35 + heat * 0.6) return
    this.fx.alpha.spawn(x + rand(-0.02, 0.02), y + 0.02, z + rand(-0.02, 0.02), rand(-0.08, 0.08), rand(0.25, 0.55), rand(-0.08, 0.08), rand(0.9, 1.5), rand(0.04, 0.07), C.heat, 0.12 + heat * 0.22, 0.8, 0.15, 0.16)
  }

  // Smoke Canister cloud: one big soft puff somewhere inside it.
  smokeCloud(x, y, z, r) {
    const a = Math.random() * Math.PI * 2
    const d = Math.sqrt(Math.random()) * r
    this.fx.alpha.spawn(x + Math.cos(a) * d, y + rand(0, r * 0.55), z + Math.sin(a) * d, rand(-0.25, 0.25), rand(0.05, 0.3), rand(-0.25, 0.25), rand(2.4, 3.4), rand(1.5, 2.4), C.smokeLight, 0.6, 0.5, 0, 0.45)
  }

  // Rocket / cannonball exhaust.
  trail(x, y, z, fire = true) {
    this.fx.alpha.spawn(x, y, z, rand(-0.3, 0.3), rand(-0.1, 0.3), rand(-0.3, 0.3), rand(0.5, 0.9), rand(0.14, 0.26), C.smokeLight, 0.45, 1.5, 0, 0.6)
    if (fire) this.fx.add.spawn(x, y, z, 0, 0, 0, 0.08, 0.2, C.fire, 0.9)
  }

  // Bullet hitting a soldier: a puff in their team colour + little cubes.
  hitPuff(x, y, z, dx, dz, color, head) {
    const { add, alpha, debris } = this.fx
    tmp.set(color)
    for (let i = this.n(head ? 10 : 6); i > 0; i--) {
      alpha.spawn(x, y, z, dx * rand(1, 3) + rand(-1.2, 1.2), rand(0, 2.5), dz * rand(1, 3) + rand(-1.2, 1.2), rand(0.3, 0.55), rand(0.12, 0.25), tmp, 0.9, 3, -4, 0.3)
    }
    if (head) {
      add.spawn(x, y, z, 0, 0, 0, 0.1, 0.6, C.white, 1)
      for (let i = this.n(6); i > 0; i--) add.spawn(x, y, z, rand(-3, 3), rand(1, 4), rand(-3, 3), rand(0.2, 0.4), rand(0.04, 0.08), C.sparkHot, 1, 2, -10)
    } else add.spawn(x, y, z, 0, 0, 0, 0.06, 0.3, tmp, 0.8)
    if (Math.random() < this.dk) debris.spawn(x, y, z, dx * 2 + rand(-1, 1), rand(1, 3), dz * 2 + rand(-1, 1), rand(0.05, 0.09), tmp.r, tmp.g, tmp.b, rand(0.8, 1.5))
  }

  // Elimination: a burst of team-coloured cubes and confetti sparks.
  eliminate(x, y, z, color) {
    const { add, alpha, debris } = this.fx
    tmp.set(color)
    for (let i = this.n(20); i > 0; i--) {
      add.spawn(x, y + 1, z, rand(-4, 4), rand(1, 6), rand(-4, 4), rand(0.4, 0.8), rand(0.08, 0.16), tmp, 1, 2, -8)
    }
    for (let i = this.n(10); i > 0; i--) alpha.spawn(x + rand(-0.4, 0.4), y + rand(0.3, 1.6), z + rand(-0.4, 0.4), rand(-1, 1), rand(0.5, 2), rand(-1, 1), rand(0.6, 1.2), rand(0.4, 0.7), C.smokeLight, 0.5, 2, 0.3, 0.8)
    for (let i = Math.round(8 * this.dk); i > 0; i--) debris.spawn(x, y + rand(0.5, 1.5), z, rand(-4, 4), rand(2, 6), rand(-4, 4), rand(0.07, 0.14), tmp.r, tmp.g, tmp.b)
  }

  // A falling piece slammed into the ground.
  pieceLanded(p, dropY) {
    const { alpha, debris } = this.fx
    const vox = p.voxels
    const max = Math.min(vox.length, Math.round(140 * this.dk))
    const stepN = vox.length / Math.max(1, max)
    for (let n = 0; n < max; n++) {
      const v = vox[Math.floor(n * stepN)]
      debris.spawnBlock(v.t, (v.i + 0.5) * S, (v.j + 0.5) * S + dropY, (v.k + 0.5) * S, rand(-3, 3), rand(1, 5), rand(-3, 3), rand(0.15, 0.32))
    }
    const x = p.cx
    const z = p.cz
    const y = p.cy + dropY
    const dusts = Math.min(30, 6 + vox.length / 10)
    for (let i = this.n(dusts); i > 0; i--) {
      alpha.spawn(x + rand(-2, 2), y + rand(-1, 1), z + rand(-2, 2), rand(-3, 3), rand(0.5, 2.5), rand(-3, 3), rand(1, 2), rand(0.8, 1.6), C.dust, 0.55, 1.5, 0.2, 1)
    }
    this.addShake(Math.min(0.9, 0.2 + vox.length / 300), x, y, z)
    audio.crash({ x, y, z }, vox.length)
  }

  brickSparkle(x, y, z) {
    const { add } = this.fx
    for (let i = this.n(4); i > 0; i--) add.spawn(x + rand(-0.3, 0.3), y + rand(-0.2, 0.2), z + rand(-0.3, 0.3), rand(-1, 1), rand(1, 2.5), rand(-1, 1), rand(0.25, 0.5), rand(0.06, 0.12), C.sparkHot, 1, 2, -4)
  }

  tntSpark(x, y, z) {
    const { add } = this.fx
    if (Math.random() < 0.7) add.spawn(x, y, z, rand(-1, 1), rand(0.5, 2), rand(-1, 1), rand(0.15, 0.3), rand(0.05, 0.09), C.sparkHot, 1, 1, -6)
    if (Math.random() < 0.15) this.fx.alpha.spawn(x, y, z, 0, 0.6, 0, 0.7, 0.18, C.smokeLight, 0.35, 1, 0.3, 0.4)
  }
}
