// Visual effects, all pooled (no per-frame allocation):
//  Particles  - two point clouds (additive for fire/sparks, alpha for smoke/dust)
//  Debris     - instanced cubes with real bounces off the voxel grid
//  Tracers    - instanced stretched boxes
//  Rings      - explosion shockwaves
//  Pieces     - loose chunks of the arena falling as one body, shattering on impact
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group,
  CanvasTexture, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, MeshLambertMaterial, NormalBlending, Object3D, PointLight,
  Points, Quaternion, RingGeometry, ShaderMaterial, Vector3,
} from 'three'
import { FX, GUNFEEL, TEAMS } from './config.js'
import { buildPieceGeometry, COL, S, vidx } from './voxels.js'

const rand = (a, b) => a + Math.random() * (b - a)

// --- Particles -------------------------------------------------------------------
const PARTICLE_VERT = /* glsl */ `
attribute float aSize; attribute vec4 aColor; varying vec4 vColor; uniform float uScale;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / -mv.z, 1.0, 300.0);
  gl_Position = projectionMatrix * mv;
}`
const PARTICLE_FRAG = /* glsl */ `
varying vec4 vColor; uniform float uSoft;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.5 - uSoft, d);
  if (a * vColor.a < 0.01) discard;
  gl_FragColor = vec4(vColor.rgb, a * vColor.a);
}`

export class Particles {
  constructor(scene, max, additive) {
    this.max = max
    this.count = 0
    this.pos = new Float32Array(max * 3)
    this.col = new Float32Array(max * 4)
    this.size = new Float32Array(max)
    this.vel = new Float32Array(max * 3)
    this.life = new Float32Array(max)
    this.maxLife = new Float32Array(max)
    this.drag = new Float32Array(max)
    this.grav = new Float32Array(max)
    this.grow = new Float32Array(max)
    this.alpha0 = new Float32Array(max)
    const g = new BufferGeometry()
    this.aPos = new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage)
    this.aCol = new BufferAttribute(this.col, 4).setUsage(DynamicDrawUsage)
    this.aSize = new BufferAttribute(this.size, 1).setUsage(DynamicDrawUsage)
    g.setAttribute('position', this.aPos)
    g.setAttribute('aColor', this.aCol)
    g.setAttribute('aSize', this.aSize)
    g.setDrawRange(0, 0)
    this.material = new ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: { uScale: { value: 500 }, uSoft: { value: additive ? 0.35 : 0.3 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? AdditiveBlending : NormalBlending,
    })
    this.points = new Points(g, this.material)
    this.points.frustumCulled = false
    this.points.renderOrder = additive ? 6 : 5
    scene.add(this.points)
  }

  setScale(viewportHeight, fovDeg) {
    this.material.uniforms.uScale.value = viewportHeight / (2 * Math.tan((fovDeg * Math.PI) / 360))
  }

  // color: Color; opts: drag (1/s), grav (m/s^2), grow (size/s)
  spawn(x, y, z, vx, vy, vz, life, size, color, alpha = 1, drag = 0, grav = 0, grow = 0) {
    let n = this.count
    if (n >= this.max) n = (Math.random() * this.max) | 0 // recycle a random one
    else this.count++
    const p = n * 3
    this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z
    this.vel[p] = vx; this.vel[p + 1] = vy; this.vel[p + 2] = vz
    const c = n * 4
    this.col[c] = color.r; this.col[c + 1] = color.g; this.col[c + 2] = color.b; this.col[c + 3] = alpha
    this.size[n] = size
    this.life[n] = life
    this.maxLife[n] = life
    this.drag[n] = drag
    this.grav[n] = grav
    this.grow[n] = grow
    this.alpha0[n] = alpha
  }

  update(dt) {
    let n = this.count
    for (let i = 0; i < n; i++) {
      const l = (this.life[i] -= dt)
      if (l <= 0) {
        n--
        if (i !== n) this.copy(n, i)
        i--
        continue
      }
      const p = i * 3
      const d = Math.max(0, 1 - this.drag[i] * dt)
      this.vel[p] *= d
      this.vel[p + 1] = this.vel[p + 1] * d + this.grav[i] * dt
      this.vel[p + 2] *= d
      this.pos[p] += this.vel[p] * dt
      this.pos[p + 1] += this.vel[p + 1] * dt
      this.pos[p + 2] += this.vel[p + 2] * dt
      this.size[i] += this.grow[i] * dt
      const t = l / this.maxLife[i]
      this.col[i * 4 + 3] = this.alpha0[i] * Math.min(1, t * 2.2)
    }
    this.count = n
    this.points.geometry.setDrawRange(0, n)
    this.aPos.needsUpdate = true
    this.aCol.needsUpdate = true
    this.aSize.needsUpdate = true
  }

  copy(from, to) {
    const f3 = from * 3
    const t3 = to * 3
    for (let k = 0; k < 3; k++) {
      this.pos[t3 + k] = this.pos[f3 + k]
      this.vel[t3 + k] = this.vel[f3 + k]
    }
    for (let k = 0; k < 4; k++) this.col[to * 4 + k] = this.col[from * 4 + k]
    this.size[to] = this.size[from]
    this.life[to] = this.life[from]
    this.maxLife[to] = this.maxLife[from]
    this.drag[to] = this.drag[from]
    this.grav[to] = this.grav[from]
    this.grow[to] = this.grow[from]
    this.alpha0[to] = this.alpha0[from]
  }

  clear() {
    this.count = 0
    this.points.geometry.setDrawRange(0, 0)
  }
}

// --- Debris ------------------------------------------------------------------------
const _m = new Matrix4()
const _q = new Quaternion()
const _v = new Vector3()
const _s = new Vector3()
const _e = new Object3D()
const _m4 = new Matrix4()
const _s3 = new Vector3()

export class Debris {
  constructor(scene, world, max) {
    this.world = world
    this.max = max
    this.count = 0
    this.d = []
    for (let i = 0; i < max; i++) this.d.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, size: 0.2, life: 0, max: 1, rest: false, r: 1, g: 1, b: 1 })
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial(), max)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.setColorAt(0, new Color())
    this.mesh.instanceColor.setUsage(DynamicDrawUsage)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
    this.color = new Color()
  }

  spawn(x, y, z, vx, vy, vz, size, r, g, b, life = rand(FX.debrisLife[0], FX.debrisLife[1])) {
    let n = this.count
    if (n >= this.max) n = (Math.random() * this.max) | 0
    else this.count++
    const p = this.d[n]
    p.x = x; p.y = y; p.z = z
    p.vx = vx; p.vy = vy; p.vz = vz
    p.rx = Math.random() * 6; p.ry = Math.random() * 6; p.rz = Math.random() * 6
    p.wx = rand(-12, 12); p.wy = rand(-12, 12); p.wz = rand(-12, 12)
    p.size = size
    p.life = life
    p.max = life
    p.rest = false
    p.r = r; p.g = g; p.b = b
    this.color.setRGB(r, g, b)
    this.mesh.setColorAt(n, this.color)
    this.mesh.instanceColor.needsUpdate = true
  }

  // A chunk of a block type flying out of a broken voxel.
  spawnBlock(t, x, y, z, vx, vy, vz, size) {
    const shade = rand(0.82, 1.05)
    this.spawn(x, y, z, vx, vy, vz, size, COL[t * 3] * shade, COL[t * 3 + 1] * shade, COL[t * 3 + 2] * shade)
  }

  update(dt) {
    const w = this.world
    let n = this.count
    for (let i = 0; i < n; i++) {
      const p = this.d[i]
      p.life -= dt
      if (p.life <= 0) {
        n--
        if (i !== n) {
          const last = this.d[n]
          this.d[n] = p
          this.d[i] = last
          this.color.setRGB(last.r, last.g, last.b)
          this.mesh.setColorAt(i, this.color)
          this.mesh.instanceColor.needsUpdate = true
        }
        i--
        continue
      }
      if (!p.rest) {
        p.vy -= 24 * dt
        const h = p.size * 0.5
        // Integrate per axis; bounce off solid blocks.
        let nx = p.x + p.vx * dt
        if (w.solidAt(nx, p.y, p.z)) { p.vx *= -0.35; nx = p.x }
        let nz = p.z + p.vz * dt
        if (w.solidAt(nx, p.y, nz)) { p.vz *= -0.35; nz = p.z }
        let ny = p.y + p.vy * dt
        if (w.solidAt(nx, ny - h, nz)) {
          if (p.vy < 0) {
            ny = Math.floor((ny - h) / S) * S + S + h
            if (p.vy < -2.5) {
              p.vy *= -0.32
              p.vx *= 0.6
              p.vz *= 0.6
              p.wx *= 0.5; p.wz *= 0.5
            } else {
              p.vy = 0
              p.vx *= 0.3
              p.vz *= 0.3
              if (Math.abs(p.vx) + Math.abs(p.vz) < 0.3) {
                p.rest = true
                p.rx = Math.round(p.rx / (Math.PI / 2)) * (Math.PI / 2)
                p.rz = Math.round(p.rz / (Math.PI / 2)) * (Math.PI / 2)
              }
            }
          } else {
            p.vy = 0
            ny = p.y
          }
        }
        p.x = nx; p.y = ny; p.z = nz
        p.rx += p.wx * dt; p.ry += p.wy * dt; p.rz += p.wz * dt
        if (p.y < -30) p.life = 0
      } else if (!w.solidAt(p.x, p.y - p.size * 0.5 - 0.05, p.z)) {
        p.rest = false // the floor under it broke
      }
      const fade = Math.min(1, p.life / 0.6)
      _e.position.set(p.x, p.y, p.z)
      _e.rotation.set(p.rx, p.ry, p.rz)
      _s.setScalar(p.size * fade)
      _q.setFromEuler(_e.rotation)
      _m.compose(_e.position, _q, _s)
      this.mesh.setMatrixAt(i, _m)
    }
    this.count = n
    this.mesh.count = n
    this.mesh.instanceMatrix.needsUpdate = true
  }

  clear() {
    this.count = 0
    this.mesh.count = 0
  }
}

// --- Tracers ---------------------------------------------------------------------------
export class Tracers {
  constructor(scene, max = 48) {
    this.max = max
    this.list = []
    for (let i = 0; i < max; i++) this.list.push({ life: 0, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, len: 1, speed: 0, travel: 0, total: 0, kind: -1 })
    const geo = new BoxGeometry(1, 1, 1)
    geo.translate(0, 0, -0.5)
    this.mesh = new InstancedMesh(geo, new MeshBasicMaterial({ color: 0xffffff, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9 }), max)
    // Hot white-gold for your own rounds, a tint of the shooter's team for everyone else's.
    this.colors = [new Color(3.2, 2.6, 1.4), ...TEAMS.map((t) => new Color(t.color).multiplyScalar(2.2).lerp(new Color(2.6, 2.2, 1.6), 0.35))]
    this.mesh.setColorAt(0, this.colors[0])
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 7
    scene.add(this.mesh)
    this.next = 0
  }

  // A streak from (x,y,z) travelling along d for total metres. kind: -1 = the player, else the team.
  spawn(x, y, z, dx, dy, dz, total, kind = -1) {
    const t = this.list[this.next]
    this.next = (this.next + 1) % this.max
    t.x = x; t.y = y; t.z = z
    t.dx = dx; t.dy = dy; t.dz = dz
    t.total = total
    t.travel = 0
    t.speed = 260
    t.len = Math.min(total, kind < 0 ? 6 : 5)
    t.life = 1
    t.kind = kind
  }

  update(dt) {
    let n = 0
    for (const t of this.list) {
      if (t.life <= 0) continue
      t.travel += t.speed * dt
      if (t.travel - t.len > t.total) {
        t.life = 0
        continue
      }
      const head = Math.min(t.travel, t.total)
      const tail = Math.max(0, t.travel - t.len)
      const len = head - tail
      if (len <= 0.01) continue
      _v.set(t.x + t.dx * head, t.y + t.dy * head, t.z + t.dz * head)
      _e.position.copy(_v)
      _e.lookAt(_v.x - t.dx, _v.y - t.dy, _v.z - t.dz)
      const w = t.kind < 0 ? 0.03 : 0.04
      _e.scale.set(w, w, len)
      _e.updateMatrix()
      this.mesh.setColorAt(n, this.colors[t.kind + 1])
      this.mesh.setMatrixAt(n++, _e.matrix)
    }
    this.mesh.count = n
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }

  clear() {
    for (const t of this.list) t.life = 0
    this.mesh.count = 0
  }
}

// --- Bullet holes ------------------------------------------------------------------------
function holeTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  // Scorched ring, chipped rim, dark core.
  const ring = g.createRadialGradient(32, 32, 4, 32, 32, 31)
  ring.addColorStop(0, 'rgba(10,10,12,1)')
  ring.addColorStop(0.3, 'rgba(25,24,26,0.95)')
  ring.addColorStop(0.55, 'rgba(40,36,34,0.45)')
  ring.addColorStop(1, 'rgba(40,36,34,0)')
  g.fillStyle = ring
  g.fillRect(0, 0, 64, 64)
  g.strokeStyle = 'rgba(20,20,22,0.6)'
  g.lineWidth = 1.5
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + Math.random() * 0.6
    const r = 10 + Math.random() * 14
    g.beginPath()
    g.moveTo(32 + Math.cos(a) * 8, 32 + Math.sin(a) * 8)
    g.lineTo(32 + Math.cos(a + 0.2) * r, 32 + Math.sin(a + 0.2) * r)
    g.stroke()
  }
  g.fillStyle = 'rgba(0,0,0,1)'
  g.beginPath()
  g.arc(32, 32, 6, 0, Math.PI * 2)
  g.fill()
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

// One instanced draw for every hole. Each remembers its voxel and vanishes when that block goes.
export class Decals {
  constructor(scene, world, max = GUNFEEL.decals) {
    this.world = world
    this.max = max
    this.list = []
    for (let i = 0; i < max; i++) this.list.push({ life: 0, i: 0, j: 0, k: 0, m: new Matrix4() })
    const mat = new MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    this.mesh = new InstancedMesh(new PlaneGeometry(1, 1), mat, max)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
    scene.add(this.mesh)
    this.next = 0
    this.checkT = 0
    this.dirty = false
  }

  spawn(x, y, z, nx, ny, nz) {
    const d = this.list[this.next]
    this.next = (this.next + 1) % this.max
    d.i = Math.floor((x - nx * 0.02) / S)
    d.j = Math.floor((y - ny * 0.02) / S)
    d.k = Math.floor((z - nz * 0.02) / S)
    if (!this.world.get(d.i, d.j, d.k)) return
    _e.position.set(x + nx * 0.004, y + ny * 0.004, z + nz * 0.004)
    _e.lookAt(_e.position.x + nx, _e.position.y + ny, _e.position.z + nz)
    _e.rotateZ(Math.random() * Math.PI * 2)
    _e.scale.setScalar(rand(0.1, 0.14))
    _e.updateMatrix()
    d.m.copy(_e.matrix)
    d.life = GUNFEEL.decalLife
    this.dirty = true
  }

  update(dt) {
    this.checkT -= dt
    const check = this.checkT <= 0
    if (check) this.checkT = 0.2
    let n = 0
    for (const d of this.list) {
      if (d.life <= 0) continue
      d.life -= dt
      if (d.life <= 0 || (check && !this.world.get(d.i, d.j, d.k))) {
        d.life = 0
        this.dirty = true
        continue
      }
      if (d.life < 1) {
        // Shrink away over the last second.
        _m4.copy(d.m)
        _m4.scale(_s3.setScalar(d.life))
        this.mesh.setMatrixAt(n++, _m4)
        this.dirty = true
      } else this.mesh.setMatrixAt(n++, d.m)
    }
    if (this.dirty || n !== this.mesh.count) {
      this.mesh.count = n
      this.mesh.instanceMatrix.needsUpdate = true
      this.dirty = false
    }
  }

  clear() {
    for (const d of this.list) d.life = 0
    this.mesh.count = 0
  }
}

// --- Shockwave rings --------------------------------------------------------------------
export class Rings {
  constructor(scene, max = 6) {
    this.list = []
    const geo = new RingGeometry(0.7, 1, 40)
    geo.rotateX(-Math.PI / 2)
    for (let i = 0; i < max; i++) {
      const m = new Mesh(geo, new MeshBasicMaterial({ color: 0xfff1d0, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending }))
      m.visible = false
      m.renderOrder = 6
      scene.add(m)
      this.list.push({ mesh: m, t: 0, max: 0.45, r: 6 })
    }
    this.next = 0
  }

  spawn(x, y, z, radius) {
    const r = this.list[this.next]
    this.next = (this.next + 1) % this.list.length
    r.mesh.position.set(x, y, z)
    r.mesh.visible = true
    r.t = 0
    r.r = radius
  }

  update(dt) {
    for (const r of this.list) {
      if (!r.mesh.visible) continue
      r.t += dt
      const k = r.t / r.max
      if (k >= 1) {
        r.mesh.visible = false
        continue
      }
      const e = 1 - (1 - k) * (1 - k)
      r.mesh.scale.setScalar(0.5 + r.r * e)
      r.mesh.material.opacity = (1 - k) * 0.8
    }
  }

  clear() {
    for (const r of this.list) r.mesh.visible = false
  }
}

// --- Falling pieces -------------------------------------------------------------------------
export class Pieces {
  constructor(scene, world, material) {
    this.scene = scene
    this.world = world
    this.material = material
    this.list = []
    this.onLand = null // (piece info) -> void
  }

  // voxels: [{ i, j, k, t, hp }] already removed from the grid.
  spawn(voxels) {
    if (!voxels.length) return
    const geo = buildPieceGeometry(voxels)
    if (!geo) return
    let cx = 0
    let cy = 0
    let cz = 0
    for (const v of voxels) {
      cx += v.i; cy += v.j; cz += v.k
    }
    cx = ((cx / voxels.length) + 0.5) * S
    cy = ((cy / voxels.length) + 0.5) * S
    cz = ((cz / voxels.length) + 0.5) * S
    const pivot = new Group()
    pivot.position.set(cx, cy, cz)
    const mesh = new Mesh(geo, this.material)
    mesh.position.set(-cx, -cy, -cz)
    mesh.frustumCulled = false
    mesh.castShadow = this.world.shadows
    pivot.add(mesh)
    this.scene.add(pivot)
    // Every block with nothing of the piece under it can touch down; test a spread of them.
    const own = new Set(voxels.map((v) => vidx(v.i, v.j, v.k)))
    const feet = voxels.filter((v) => !own.has(vidx(v.i, v.j - 1, v.k)))
    feet.sort((a, b) => a.j - b.j)
    const probe = feet.slice(0, 24)
    const step = Math.max(1, Math.floor(feet.length / 40))
    for (let p = 24; p < feet.length; p += step) probe.push(feet[p])
    this.list.push({
      pivot, mesh, voxels, probe, cx, cy, cz,
      vy: 0, drop: 0, t: 0,
      spinX: rand(-0.35, 0.35) / Math.max(1, voxels.length / 120),
      spinZ: rand(-0.35, 0.35) / Math.max(1, voxels.length / 120),
    })
  }

  update(dt) {
    const w = this.world
    for (let n = this.list.length - 1; n >= 0; n--) {
      const p = this.list[n]
      p.t += dt
      p.vy -= 20 * dt
      p.drop += p.vy * dt
      p.pivot.position.y = p.cy + p.drop
      p.pivot.rotation.x += p.spinX * dt
      p.pivot.rotation.z += p.spinZ * dt
      let hit = p.cy + p.drop < -30
      if (!hit && p.t > 0.05) {
        for (const v of p.probe) {
          if (w.solidAt((v.i + 0.5) * S, v.j * S + p.drop - 0.05, (v.k + 0.5) * S)) {
            hit = true
            break
          }
        }
      }
      if (hit) {
        this.scene.remove(p.pivot)
        p.mesh.geometry.dispose()
        this.list.splice(n, 1)
        this.onLand?.(p)
      }
    }
  }

  clear() {
    for (const p of this.list) {
      this.scene.remove(p.pivot)
      p.mesh.geometry.dispose()
    }
    this.list.length = 0
  }
}

// --- Flash light (one pooled point light, so shaders never recompile) ----------------------
export class Flash {
  constructor(scene, enabled) {
    this.enabled = enabled
    this.light = enabled ? new PointLight(0xffc477, 0, 14, 1.6) : null
    if (this.light) scene.add(this.light)
    this.t = 0
    this.peak = 0
  }

  fire(x, y, z, intensity, color = 0xffc477, range = 14) {
    if (!this.light) return
    if (intensity < this.light.intensity) return
    this.light.position.set(x, y, z)
    this.light.color.set(color)
    this.light.distance = range
    this.light.intensity = intensity
    this.peak = intensity
  }

  update(dt) {
    if (!this.light) return
    this.light.intensity = Math.max(0, this.light.intensity - this.peak * dt * 9)
  }
}
