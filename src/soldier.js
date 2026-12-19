// Blocky soldier built from boxes (team-coloured shirt, vest, helmet, rifle),
// procedurally animated (stride, aim pitch, recoil, hit flinch). Enemies can
// be "revealed": an x-ray copy draws through walls. On death the parts
// break off and tumble as gibs.
import { BoxGeometry, BufferAttribute, Color, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TEAMS } from './config.js'
import { S } from './voxels.js'

const geoCache = new Map()
function box(w, h, d, ox = 0, oy = 0, oz = 0) {
  const key = `${w},${h},${d},${ox},${oy},${oz}`
  let g = geoCache.get(key)
  if (!g) {
    g = new BoxGeometry(w, h, d)
    g.translate(ox, oy, oz)
    geoCache.set(key, g)
  }
  return g
}

const SKINS = ['#f1c79e', '#d9a47a', '#b87a50', '#8d5a3b', '#ffdcb8']
const HAIRS = ['#3b2616', '#1d1b1a', '#7b4a22', '#c98b3c', '#5a2d1a']

export class Soldier {
  // gunColors: an optional rifle skin [metal, metal2, wood, wood2] (config.js SKINS).
  constructor(scene, teamIndex, seed = 0, gunColors = null) {
    this.scene = scene
    const team = TEAMS[teamIndex]
    const skin = SKINS[seed % SKINS.length]
    const hair = HAIRS[(seed * 7 + 3) % HAIRS.length]
    // Part colours; every body part is merged into one vertex-coloured mesh
    // (7 draw calls per soldier), sharing one material for the hit flash.
    this.mats = {
      shirt: new Color(team.color),
      dark: new Color(team.dark),
      pants: new Color('#2d3440'),
      boots: new Color('#1c1f26'),
      skin: new Color(skin),
      hair: new Color(hair),
      vest: new Color('#56604a'),
      gun: new Color(gunColors?.[0] ?? '#2a2f38'),
      wood: new Color(gunColors?.[2] ?? '#8a5530'),
      eye: new Color('#1a1a1a'),
    }
    this.material = new MeshLambertMaterial({ vertexColors: true })
    this.pending = new Map()
    this.xrayMat = new MeshBasicMaterial({ color: team.xray, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false })
    this.parts = []
    this.xray = []

    const root = (this.root = new Group())
    const m = this.mats
    // Legs pivot at the hips.
    this.hips = new Group()
    this.hips.position.y = 0.8
    root.add(this.hips)
    this.legL = this.limb(this.hips, 0.13, 0, 0, [
      [box(0.22, 0.62, 0.26, 0, -0.31, 0), m.pants],
      [box(0.24, 0.2, 0.32, 0, -0.7, 0.03), m.boots],
    ])
    this.legR = this.limb(this.hips, -0.13, 0, 0, [
      [box(0.22, 0.62, 0.26, 0, -0.31, 0), m.pants],
      [box(0.24, 0.2, 0.32, 0, -0.7, 0.03), m.boots],
    ])
    // Upper body pivots at the waist and pitches with the aim.
    this.upper = new Group()
    this.upper.position.y = 0.8
    root.add(this.upper)
    this.add(this.upper, box(0.56, 0.6, 0.3, 0, 0.3, 0), m.shirt)
    this.add(this.upper, box(0.6, 0.38, 0.36, 0, 0.36, 0), m.vest)
    this.add(this.upper, box(0.14, 0.12, 0.08, -0.16, 0.3, 0.2), m.dark) // pouches
    this.add(this.upper, box(0.14, 0.12, 0.08, 0.16, 0.3, 0.2), m.dark)
    this.add(this.upper, box(0.4, 0.3, 0.14, 0, 0.36, -0.24), m.dark) // backpack
    this.add(this.upper, box(0.58, 0.08, 0.32, 0, 0.02, 0), m.boots) // belt
    // Head.
    this.head = new Group()
    this.head.position.y = 0.62
    this.upper.add(this.head)
    this.add(this.head, box(0.36, 0.36, 0.36, 0, 0.2, 0), m.skin)
    this.add(this.head, box(0.42, 0.16, 0.42, 0, 0.42, -0.01), m.shirt) // helmet
    this.add(this.head, box(0.44, 0.05, 0.46, 0, 0.34, 0.01), m.dark) // helmet rim
    this.add(this.head, box(0.36, 0.1, 0.06, 0, 0.36, -0.2), m.hair)
    this.add(this.head, box(0.06, 0.07, 0.02, -0.08, 0.22, 0.185), m.eye)
    this.add(this.head, box(0.06, 0.07, 0.02, 0.08, 0.22, 0.185), m.eye)
    // Arms reach forward to the rifle.
    this.armR = this.limb(this.upper, -0.36, 0.52, 0, [
      [box(0.17, 0.5, 0.19, 0, -0.22, 0), m.shirt],
      [box(0.15, 0.14, 0.17, 0, -0.5, 0), m.skin],
    ])
    this.armL = this.limb(this.upper, 0.36, 0.52, 0, [
      [box(0.17, 0.5, 0.19, 0, -0.22, 0), m.shirt],
      [box(0.15, 0.14, 0.17, 0, -0.5, 0), m.skin],
    ])
    this.armR.rotation.set(-1.25, 0, 0.12)
    this.armL.rotation.set(-1.45, 0, -0.55)
    // Rifle held at chest height.
    this.gun = new Group()
    this.gun.position.set(-0.12, 0.42, 0.34)
    this.upper.add(this.gun)
    this.add(this.gun, box(0.08, 0.12, 0.62, 0, 0, 0.12), m.gun)
    this.add(this.gun, box(0.08, 0.1, 0.28, 0, -0.02, -0.28), m.wood)
    this.add(this.gun, box(0.07, 0.07, 0.24, 0, 0.01, 0.52), m.gun)
    this.add(this.gun, box(0.06, 0.18, 0.08, 0, -0.14, 0.12), m.gun)
    this.add(this.gun, box(0.09, 0.09, 0.22, 0, -0.04, 0.3), m.wood)
    this.muzzleZ = 0.66
    this.mergeParts()

    this.stride = 0
    this.flash = 0
    this.recoil = 0
    this.revealed = 0
    this.alive = true
    this.gibs = []
    scene.add(root)
  }

  limb(parent, x, y, z, parts) {
    const g = new Group()
    g.position.set(x, y, z)
    parent.add(g)
    for (const [geo, mat] of parts) this.add(g, geo, mat)
    return g
  }

  add(parent, geo, color) {
    if (!this.pending.has(parent)) this.pending.set(parent, [])
    this.pending.get(parent).push([geo, color])
  }

  mergeParts() {
    for (const [parent, list] of this.pending) {
      const geos = list.map(([geo, color]) => {
        const g = geo.clone()
        const n = g.attributes.position.count
        const c = new Float32Array(n * 3)
        for (let i = 0; i < n; i++) {
          c[i * 3] = color.r
          c[i * 3 + 1] = color.g
          c[i * 3 + 2] = color.b
        }
        g.setAttribute('color', new BufferAttribute(c, 3))
        return g
      })
      const merged = mergeGeometries(geos)
      for (const g of geos) g.dispose()
      const mesh = new Mesh(merged, this.material)
      mesh.castShadow = true
      parent.add(mesh)
      this.parts.push(mesh)
      const x = new Mesh(merged, this.xrayMat)
      x.renderOrder = 20
      x.visible = false
      mesh.add(x)
      this.xray.push(x)
    }
    this.pending = null
  }

  setShadows(on) {
    for (const p of this.parts) p.castShadow = on
  }

  setVisible(v) {
    this.root.visible = v
  }

  // state: { x, y, z, yaw, pitch, speed, grounded, crouched }
  update(dt, s) {
    if (!this.alive) return
    const r = this.root
    r.position.set(s.x, s.y, s.z)
    r.rotation.y = s.yaw + Math.PI // model faces +Z; yaw 0 looks toward -Z
    const moving = Math.min(1, s.speed / 6)
    this.stride += s.speed * dt * 2.1
    const swing = Math.sin(this.stride) * 0.7 * moving
    this.legL.rotation.x = s.grounded ? swing : -0.5
    this.legR.rotation.x = s.grounded ? -swing : 0.3
    const crouch = s.crouched ? 1 : 0
    this.hips.position.y = 0.8 - crouch * 0.35
    this.upper.position.y = 0.8 - crouch * 0.4 + Math.abs(Math.cos(this.stride)) * 0.04 * moving
    if (crouch) {
      this.legL.rotation.x = -1.2
      this.legR.rotation.x = 0.2
    }
    this.recoil = Math.max(0, this.recoil - dt * 8)
    this.upper.rotation.x = -s.pitch * 0.55 - this.recoil * 0.12
    this.head.rotation.x = -s.pitch * 0.45
    this.upper.rotation.y = Math.sin(this.stride) * 0.06 * moving
    this.gun.position.z = 0.34 - this.recoil * 0.06

    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 6)
      const k = this.flash
      this.material.emissive.setRGB(k, k * 0.95, k * 0.95)
    }
    this.revealed = Math.max(0, this.revealed - dt)
  }

  setReveal(on) {
    for (const x of this.xray) x.visible = on
  }

  hit() {
    this.flash = 0.9
  }

  fired() {
    this.recoil = 1
  }

  // World position of the muzzle, for tracers.
  muzzle(out) {
    this.root.updateMatrixWorld(true)
    out.set(0, 0, this.muzzleZ)
    return this.gun.localToWorld(out)
  }

  // Breaks into tumbling parts flying away from dir.
  die(dirX, dirZ, force = 4) {
    if (!this.alive) return
    this.alive = false
    this.setReveal(false)
    this.root.updateMatrixWorld(true)
    this.material.emissive.setRGB(0, 0, 0)
    for (const p of this.parts) {
      p.updateWorldMatrix(true, false)
      p.matrixWorld.decompose(p.position, p.quaternion, p.scale)
      this.scene.add(p)
      this.gibs.push({
        mesh: p,
        vx: dirX * force * (0.4 + Math.random()) + (Math.random() - 0.5) * 3,
        vy: 2 + Math.random() * 4,
        vz: dirZ * force * (0.4 + Math.random()) + (Math.random() - 0.5) * 3,
        wx: (Math.random() - 0.5) * 14,
        wy: (Math.random() - 0.5) * 14,
        wz: (Math.random() - 0.5) * 14,
        rest: false,
      })
    }
    this.gibT = 0
    this.root.visible = false
  }

  updateGibs(dt, world) {
    if (!this.gibs.length) return
    this.gibT += dt
    const fade = this.gibT > 3.2 ? Math.max(0, 1 - (this.gibT - 3.2) / 0.8) : 1
    for (const g of this.gibs) {
      const m = g.mesh
      if (!g.rest) {
        g.vy -= 22 * dt
        const nx = m.position.x + g.vx * dt
        const ny = m.position.y + g.vy * dt
        const nz = m.position.z + g.vz * dt
        if (world.solidAt(nx, m.position.y, m.position.z)) g.vx *= -0.3
        else m.position.x = nx
        if (world.solidAt(m.position.x, m.position.y, nz)) g.vz *= -0.3
        else m.position.z = nz
        if (world.solidAt(m.position.x, ny - 0.08, m.position.z)) {
          m.position.y = Math.floor((ny - 0.08) / S) * S + S + 0.08
          if (g.vy < -3) {
            g.vy *= -0.3
          } else {
            g.vy = 0
            g.vx *= 0.5
            g.vz *= 0.5
            if (Math.abs(g.vx) + Math.abs(g.vz) < 0.2) g.rest = true
          }
          g.wx *= 0.6; g.wy *= 0.6; g.wz *= 0.6
        } else m.position.y = ny
        m.rotation.x += g.wx * dt
        m.rotation.y += g.wy * dt
        m.rotation.z += g.wz * dt
      }
      m.scale.setScalar(Math.max(0.001, fade))
    }
    if (fade <= 0) this.clearGibs()
  }

  clearGibs() {
    for (const g of this.gibs) this.scene.remove(g.mesh)
    this.gibs.length = 0
  }

  dispose() {
    this.clearGibs()
    this.scene.remove(this.root)
    for (const p of this.parts) p.geometry.dispose()
    this.material.dispose()
    this.xrayMat.dispose()
  }
}

