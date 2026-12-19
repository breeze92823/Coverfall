// First-person hands + held item, drawn in their own scene after the world
// (depth cleared) so they never clip into walls. Everything is in camera
// space: -Z forward, +X right, +Y up. Procedural animation: walk bob, look +
// strafe sway, breathing, multi-axis recoil springs, a cycling bolt, ejected
// brass, aim-down-sights through a red-dot optic, a reload that drops the
// old mag, switch, place, throw.
import { fitItem, modelOf, solidItem } from './items.js'
import {
  AdditiveBlending, BoxGeometry, CanvasTexture, CylinderGeometry, DirectionalLight, DoubleSide, Group,
  HemisphereLight, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry, PointLight, Scene, SRGBColorSpace, Vector3,
} from 'three'
import { CAMERA, GUNFEEL, TEAMS } from './config.js'

const mat = (color) => new MeshLambertMaterial({ color })
function part(parent, w, h, d, x, y, z, material, rx = 0, ry = 0, rz = 0) {
  const m = new Mesh(new BoxGeometry(w, h, d), material)
  m.position.set(x, y, z)
  m.rotation.set(rx, ry, rz)
  parent.add(m)
  return m
}

function flashTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, 'rgba(255,255,230,1)')
  grd.addColorStop(0.25, 'rgba(255,210,110,0.95)')
  grd.addColorStop(0.6, 'rgba(255,140,40,0.35)')
  grd.addColorStop(1, 'rgba(255,100,20,0)')
  g.fillStyle = grd
  g.beginPath()
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    const r = i % 2 ? 26 : 62
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r)
  }
  g.closePath()
  g.fill()
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

function dotTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,150,140,1)')
  grd.addColorStop(0.18, 'rgba(255,60,50,1)')
  grd.addColorStop(0.45, 'rgba(255,30,30,0.35)')
  grd.addColorStop(1, 'rgba(255,0,0,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 64, 64)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

export const spring = (s, target, k, d, dt) => {
  s.v += (target - s.x) * k * dt
  s.v *= Math.max(0, 1 - d * dt)
  s.x += s.v * dt
}
const smooth = (a) => (a <= 0 ? 0 : a >= 1 ? 1 : a * a * (3 - 2 * a))
const clamp01 = (a) => (a < 0 ? 0 : a > 1 ? 1 : a)
const rand = (a, b) => a + Math.random() * (b - a)

// The red dot sits on the camera axis at full aim.
const SIGHT_Y = 0.121
const SIGHT_Z = -0.12
const MUZZLE = new Vector3(0, 0.012, -0.69)
// Sight-line height of the other weapons (where the eye sits when aiming).
const GUN_SIGHT = { handcannon: 0.082, burst: 0.118, shotgun: 0.054, sniper: 0.1, smg: 0.072, grenade: 0.13 }
// Reload keyframes (share of the reload), matched to audio.reloadSound.
const R = { release: 0.15, drop: 0.3, fetch: 0.45, insert: 0.56, rack: 0.79, rackGo: 0.85 }

export class Viewmodel {
  constructor() {
    this.scene = new Scene()
    this.camera = new PerspectiveCamera(CAMERA.vmFov, 1, 0.01, 4)
    this.scene.add(new HemisphereLight('#e8f3ff', '#6b6f78', 1.6))
    const sun = new DirectionalLight('#fff2dc', 1.6)
    sun.position.set(0.5, 1, 0.3)
    this.scene.add(sun)
    // Muzzle light: lights the gun and gloves for a frame on every shot.
    this.light = new PointLight(0xffb45a, 0, 1.6, 2)
    this.scene.add(this.light)

    this.rig = new Group() // whole held item + hands
    this.scene.add(this.rig)
    this.items = [this.buildRifle(), this.buildBrick(), this.buildTnt()]
    for (const it of this.items) {
      it.visible = false
      this.rig.add(it)
    }
    this.slot = 0
    this.items[0].visible = true

    const flashMat = new MeshBasicMaterial({ map: flashTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })
    this.flash = new Mesh(new PlaneGeometry(0.34, 0.34), flashMat)
    this.muzzle = MUZZLE.clone() // the equipped weapon's (setKit)
    this.sightY = SIGHT_Y
    this.flash.position.copy(this.muzzle)
    this.flash.visible = false
    this.items[0].add(this.flash)
    // Two side petals so the flash reads from the side too.
    this.flash2 = new Mesh(new PlaneGeometry(0.34, 0.34), flashMat)
    this.flash2.rotation.y = Math.PI / 2
    this.flash2.position.z = -0.08
    this.flash.add(this.flash2)
    this.flash3 = new Mesh(new PlaneGeometry(0.34, 0.34), flashMat)
    this.flash3.rotation.set(Math.PI / 2, 0, Math.PI / 2)
    this.flash3.position.z = -0.08
    this.flash.add(this.flash3)

    // Brass: pooled casings flung out of the ejection port (camera space, they don't follow the gun).
    const shellGeo = new CylinderGeometry(0.0058, 0.0058, 0.026, 6)
    const shellMat = new MeshLambertMaterial({ color: '#e0aa45', emissive: '#4a2c00' })
    this.shells = []
    for (let i = 0; i < 10; i++) {
      const m = new Mesh(shellGeo, shellMat)
      m.visible = false
      this.scene.add(m)
      this.shells.push({ m, life: 0, v: new Vector3(), w: new Vector3() })
    }
    this.nextShell = 0

    // The spent mag tumbling away during a reload.
    this.dropMag = this.mag.clone()
    this.dropMag.visible = false
    this.scene.add(this.dropMag)
    this.dropV = new Vector3()
    this.dropW = new Vector3()
    this.dropT = 0

    this.kick = { x: 0, v: 0 } // pushed back (z)
    this.kickRot = { x: 0, v: 0 } // muzzle climb
    this.kickYaw = { x: 0, v: 0 }
    this.kickRoll = { x: 0, v: 0 }
    this.kickUp = { x: 0, v: 0 }
    this.swayX = { x: 0, v: 0 }
    this.swayY = { x: 0, v: 0 }
    this.strafe = { x: 0, v: 0 }
    this.vertical = { x: 0, v: 0 }
    this.landKick = { x: 0, v: 0 }
    this.bobT = 0
    this.time = 0
    this.flashT = 0
    this.boltT = 0
    this.reloadT = 0
    this.reloadDur = 1
    this.reloadEv = 0
    this.switchT = 0
    this.actionT = 0 // place/throw animation
    this.actionKind = ''
    this.adsRaw = 0
    this.ads = 0 // eased 0..1, read by the HUD
    this.sprint = 0
    this.vmFov = CAMERA.vmFov
    this.tmp = new Vector3()
  }

  setTeam(teamIndex) {
    const t = TEAMS[teamIndex]
    for (const m of this.sleeveMats) m.color.set(t.color)
  }

  arms(parent, rightAt, leftAt) {
    const glove = this.gloveMat || (this.gloveMat = mat('#2a2d33'))
    this.sleeveMats ||= []
    const sleeve = mat(TEAMS[0].color)
    this.sleeveMats.push(sleeve)
    // Right forearm comes from the lower right, left from the lower left.
    const r = new Group()
    r.position.copy(rightAt)
    parent.add(r)
    part(r, 0.075, 0.075, 0.3, 0.05, -0.06, 0.16, sleeve, 0.5, 0.25)
    part(r, 0.078, 0.08, 0.09, 0, 0, 0, glove)
    const l = new Group()
    l.position.copy(leftAt)
    parent.add(l)
    part(l, 0.075, 0.075, 0.34, -0.07, -0.08, 0.17, sleeve, 0.45, -0.45)
    part(l, 0.088, 0.06, 0.1, 0, 0, 0, glove)
    return { r, l }
  }

  buildRifle() {
    const g = new Group()
    const metal = mat('#2b3038')
    const metal2 = mat('#3a414c')
    const wood = mat('#9a5a2e')
    const wood2 = mat('#7a4522')
    part(g, 0.07, 0.085, 0.36, 0, 0, -0.08, metal) // receiver
    part(g, 0.066, 0.03, 0.3, 0, 0.055, -0.08, metal2) // dust cover
    part(g, 0.032, 0.032, 0.34, 0, 0.012, -0.42, metal) // barrel
    part(g, 0.024, 0.024, 0.26, 0, 0.055, -0.37, metal2) // gas tube (thinner than the handguard round it: no shared faces)
    part(g, 0.078, 0.07, 0.2, 0, 0.0, -0.33, wood) // lower handguard
    part(g, 0.06, 0.03, 0.18, 0, 0.055, -0.34, wood2) // upper handguard
    part(g, 0.04, 0.04, 0.03, 0, 0.03, -0.5, metal) // gas block
    part(g, 0.048, 0.048, 0.07, 0, 0.012, -0.62, metal) // muzzle brake
    part(g, 0.052, 0.014, 0.012, 0, 0.012, -0.6, metal2) // brake ports
    part(g, 0.052, 0.014, 0.012, 0, 0.012, -0.635, metal2)
    part(g, 0.05, 0.11, 0.06, 0, -0.085, 0.05, wood2, -0.35) // grip
    part(g, 0.02, 0.04, 0.06, 0, -0.06, -0.02, metal) // trigger guard
    part(g, 0.062, 0.09, 0.26, 0, -0.025, 0.24, wood, 0.08) // stock
    part(g, 0.066, 0.1, 0.03, 0, -0.035, 0.37, metal) // butt plate
    part(g, 0.03, 0.012, 0.24, 0, 0.0775, -0.1, metal) // top rail
    // Red-dot optic: base, two side posts and a hood round a tinted lens with the dot.
    const optic = mat('#353b45')
    part(g, 0.05, 0.02, 0.075, 0, 0.09, SIGHT_Z, optic)
    part(g, 0.009, 0.052, 0.06, -0.028, SIGHT_Y, SIGHT_Z, optic)
    part(g, 0.009, 0.052, 0.06, 0.028, SIGHT_Y, SIGHT_Z, optic)
    part(g, 0.069, 0.011, 0.065, 0, SIGHT_Y + 0.031, SIGHT_Z, optic)
    part(g, 0.016, 0.016, 0.02, 0.036, SIGHT_Y + 0.01, SIGHT_Z + 0.005, metal2) // brightness knob
    const lens = new Mesh(new PlaneGeometry(0.048, 0.044), new MeshBasicMaterial({ color: '#7fd6ff', transparent: true, opacity: 0.14, depthWrite: false, side: DoubleSide }))
    lens.position.set(0, SIGHT_Y, SIGHT_Z - 0.026)
    lens.renderOrder = 2
    g.add(lens)
    this.dot = new Mesh(new PlaneGeometry(0.0075, 0.0075), new MeshBasicMaterial({ map: dotTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false }))
    this.dot.position.set(0, SIGHT_Y, SIGHT_Z - 0.028)
    this.dot.renderOrder = 3
    g.add(this.dot)
    // Bolt carrier showing through the ejection port; it cycles on every shot.
    part(g, 0.004, 0.026, 0.07, 0.0355, 0.022, -0.07, mat('#111317')) // port opening
    this.bolt = new Group()
    this.bolt.position.set(0.037, 0.022, -0.07)
    part(this.bolt, 0.006, 0.02, 0.05, 0, 0, 0, mat('#8b929c'))
    part(this.bolt, 0.022, 0.012, 0.012, 0.012, 0.0025, 0.03, metal2) // charging handle (top sits just under the bolt plate top)
    g.add(this.bolt)
    this.boltRest = this.bolt.position.clone()
    this.ejectLocal = new Vector3(0.045, 0.03, -0.07)
    this.mag = new Group()
    this.mag.position.set(0, -0.05, -0.16)
    part(this.mag, 0.05, 0.11, 0.075, 0, -0.06, 0, metal, 0.18)
    part(this.mag, 0.046, 0.09, 0.072, 0, -0.15, -0.035, metal, 0.42)
    g.add(this.mag)
    this.magRest = this.mag.position.clone()
    this.rifleArms = this.arms(g, new Vector3(0, -0.06, 0.06), new Vector3(0, -0.04, -0.34))
    this.leftRest = this.rifleArms.l.position.clone()
    // Everything but the hands is the Assault Rifle itself; other weapons swap in for it (setKit).
    this.rifleModel = new Group()
    for (const c of [...g.children]) if (c !== this.rifleArms.r && c !== this.rifleArms.l) this.rifleModel.add(c)
    g.add(this.rifleModel)
    return g
  }

  // The player's kit (game.js kitFor): weapon model + muzzle + sight line, and the ability /
  // utility held in the hand for slots 2 and 3.
  setKit(kit) {
    const w = kit.weapon.id
    if (this.weaponId !== w) {
      this.weaponId = w
      if (this.customGun) this.items[0].remove(this.customGun)
      this.customGun = null
      this.rifleModel.visible = w === 'rifle'
      if (w === 'rifle') {
        this.muzzle.copy(MUZZLE)
        this.sightY = SIGHT_Y
      } else {
        this.customGun = solidItem(w)
        this.customGun.castShadow = false
        this.items[0].add(this.customGun)
        this.muzzle.fromArray(modelOf(w).muzzle)
        this.sightY = GUN_SIGHT[w] ?? 0.08
      }
      this.flash.position.copy(this.muzzle)
    }
    this.holdItem(this.items[1].children[0], 'brickwall', kit.ability.id, 'ability')
    this.holdItem(this.tntBundle, 'tnt', kit.utility.id, 'utility')
  }

  // Swap what a hand holder shows: its built-in model for the default item, else the item's model.
  holdItem(holder, defaultId, id, key) {
    holder.userData.defaults ||= [...holder.children]
    const cur = holder.userData.custom
    if (holder.userData.id === id) return
    holder.userData.id = id
    if (cur) holder.remove(cur)
    holder.userData.custom = null
    const own = id === defaultId
    for (const c of holder.userData.defaults) c.visible = own
    if (!own) {
      // The holder is scaled down (~0.5): ~0.36 inside it reads as a hand-sized object.
      const m = fitItem(solidItem(id), id, id === 'rocket' ? 0.9 : 0.42)
      if (id === 'rocket') m.rotation.y = -0.4
      holder.add(m)
      holder.userData.custom = m
    }
    void key
  }

  buildBrick() {
    const g = new Group()
    const yellow = mat('#ffcf1a')
    const y2 = mat('#e9b800')
    const b = new Group()
    b.position.set(0.0, 0.02, -0.26)
    b.rotation.set(0.15, 0.4, 0)
    b.scale.setScalar(0.55)
    part(b, 0.24, 0.14, 0.14, 0, 0, 0, yellow)
    const stud = new CylinderGeometry(0.026, 0.026, 0.03, 12)
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 2; k++) {
        const s = new Mesh(stud, y2)
        s.position.set(-0.09 + i * 0.06, 0.085, -0.032 + k * 0.064)
        b.add(s)
      }
    }
    g.add(b)
    this.arms(g, new Vector3(0.04, -0.05, -0.2), new Vector3(-0.07, -0.04, -0.26))
    return g
  }

  buildTnt() {
    const g = new Group()
    const red = mat('#d72a22')
    const tape = mat('#efe6c8')
    const b = new Group()
    b.position.set(0.02, 0.0, -0.26)
    b.rotation.set(0.25, 0.3, 0.1)
    b.scale.setScalar(0.5)
    const stick = new CylinderGeometry(0.035, 0.035, 0.24, 10)
    for (const [x, z] of [[-0.04, 0], [0.04, 0], [0, -0.06]]) {
      const s = new Mesh(stick, red)
      s.position.set(x, 0, z)
      b.add(s)
    }
    part(b, 0.17, 0.04, 0.14, 0, 0.05, -0.02, tape)
    part(b, 0.17, 0.04, 0.14, 0, -0.06, -0.02, tape)
    part(b, 0.012, 0.08, 0.012, 0, 0.15, -0.02, mat('#3a3a3a'), 0.3)
    this.fuseSpark = new Mesh(new PlaneGeometry(0.06, 0.06), new MeshBasicMaterial({ map: flashTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false }))
    this.fuseSpark.position.set(0, 0.19, 0)
    b.add(this.fuseSpark)
    this.tntBundle = b
    g.add(b)
    this.arms(g, new Vector3(0.04, -0.05, -0.2), new Vector3(-0.1, -0.08, -0.22))
    return g
  }

  resize(aspect) {
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
  }

  setSlot(slot) {
    if (slot === this.slot) return
    this.slot = slot
    this.switchT = 0.28
    this.reloadT = 0
  }

  // Out of bricks/TNT: the hand is empty.
  setHolding(bricks, tnt) {
    this.holdBrick = bricks
    this.holdTnt = tnt
  }

  fire() {
    // Aiming steadies the kick but never removes it.
    const k = 1 - this.ads * (1 - GUNFEEL.adsKickScale)
    this.kick.v += rand(2.1, 2.8) * k
    this.kickRot.v += rand(8, 12) * k
    this.kickYaw.v += rand(-3, 3) * k
    this.kickRoll.v += rand(-7, 7) * k
    this.kickUp.v += rand(0.5, 0.9) * k
    this.boltT = 1
    this.flashT = 0.05
    this.flash.rotation.z = Math.random() * Math.PI
    this.flash.scale.setScalar(rand(0.55, 0.95) * (1 - this.ads * 0.35))
    this.flash2.scale.set(rand(1.2, 1.9), rand(0.55, 0.85), 1)
    this.flash3.scale.set(rand(1.2, 1.9), rand(0.55, 0.85), 1)
    this.light.intensity = rand(2.6, 3.6)
    this.ejectShell()
  }

  ejectShell() {
    const s = this.shells[this.nextShell]
    this.nextShell = (this.nextShell + 1) % this.shells.length
    this.rig.updateMatrixWorld(true)
    this.items[0].localToWorld(s.m.position.copy(this.ejectLocal))
    s.m.rotation.set(rand(0, 3), rand(0, 3), Math.PI / 2)
    s.v.set(rand(1.3, 2.1), rand(0.9, 1.5), rand(0.1, 0.5))
    s.w.set(rand(-25, 25), rand(-10, 10), rand(15, 35))
    s.life = GUNFEEL.shellLife
    s.m.visible = true
  }

  reload(duration) {
    this.reloadT = duration
    this.reloadDur = duration
    this.reloadEv = 0
  }

  action(kind) {
    this.actionKind = kind
    this.actionT = kind === 'throw' ? 0.45 : 0.3
  }

  landing(speed) {
    this.landKick.v -= Math.min(2.5, speed * 0.12)
  }

  // Muzzle position for world effects: camera-space, scaled so it lands on the
  // same screen spot through the world camera's (different) FOV.
  muzzleCamSpace(out, worldFov = CAMERA.fov) {
    this.rig.updateMatrixWorld(true)
    out.copy(this.muzzle)
    this.items[0].localToWorld(out)
    const r = Math.tan((worldFov * Math.PI) / 360) / Math.tan((this.camera.fov * Math.PI) / 360)
    out.x *= r
    out.y *= r
    return out
  }

  // s: { speed, grounded, lookDX, lookDY, ads (bool), sprint (bool), strafe (m/s, +right), vy (m/s) }
  update(dt, s) {
    this.time += dt
    const wantAds = s.ads && this.slot === 0 && this.reloadT <= 0 ? 1 : 0
    this.adsRaw += (wantAds - this.adsRaw) * Math.min(1, dt * GUNFEEL.adsSpeed)
    const a = smooth(this.adsRaw)
    this.ads = a
    this.sprint += ((s.sprint ? 1 : 0) - this.sprint) * Math.min(1, dt * 8)
    spring(this.kick, 0, 220, 17, dt)
    spring(this.kickRot, 0, 240, 17, dt)
    spring(this.kickYaw, 0, 200, 16, dt)
    spring(this.kickRoll, 0, 180, 14, dt)
    spring(this.kickUp, 0, 260, 20, dt)
    const swayK = 0.0006 * (1 - a * 0.55)
    spring(this.swayX, Math.max(-0.05, Math.min(0.05, -s.lookDX * swayK)), 120, 14, dt)
    spring(this.swayY, Math.max(-0.05, Math.min(0.05, s.lookDY * swayK)), 120, 14, dt)
    spring(this.strafe, s.strafe ?? 0, 60, 12, dt)
    spring(this.vertical, Math.max(-12, Math.min(12, s.vy ?? 0)), 80, 12, dt)
    spring(this.landKick, 0, 140, 10, dt)

    const moving = s.grounded ? Math.min(1, s.speed / 6) : 0
    this.bobT += dt * (4 + s.speed * 1.15)
    const bobK = (1 - a * 0.85) * moving * (1 + this.sprint * 0.7)
    const bx = Math.sin(this.bobT) * 0.012 * bobK
    const by = -Math.abs(Math.cos(this.bobT)) * 0.012 * bobK

    // Hip and ADS poses for the current item.
    const hip = this.slot === 0 ? [0.16, -0.17, -0.3] : [0.2, -0.19, -0.3]
    const aim = [0, -this.sightY, -0.31]
    const arc = Math.sin(a * Math.PI) // dips through the middle of the aim-in
    const steady = 1 - a * 0.6
    const breathe = this.time
    let x = hip[0] + (aim[0] - hip[0]) * a + bx + this.swayX.x - this.strafe.x * 0.003 * steady + Math.sin(breathe * 0.9) * 0.0009 * a
    let y = hip[1] + (aim[1] - hip[1]) * a + by + this.swayY.x + this.landKick.x * 0.03 - arc * 0.018
    y += Math.sin(breathe * 1.6) * 0.0022 * steady + this.kickUp.x * 0.02
    y += Math.max(-0.035, Math.min(0.035, -this.vertical.x * 0.0028)) * steady
    let z = hip[2] + (aim[2] - hip[2]) * a + this.kick.x * 0.075
    let rx = this.kickRot.x * 0.028 + Math.sin(breathe * 1.1 + 1) * 0.004 * steady
    let ry = this.swayX.x * 2 + this.kickYaw.x * 0.014
    let rz = this.kickRoll.x * 0.018 - this.strafe.x * 0.03 * steady + arc * 0.09 + Math.sin(this.bobT) * 0.012 * bobK

    // Sprint: tilt the item away and swing it.
    const sp = this.sprint * (1 - a)
    x += sp * 0.04
    y -= sp * 0.05
    rx -= sp * 0.35
    ry += sp * (0.6 + Math.sin(this.bobT) * 0.06)
    rz += sp * 0.2

    // Bolt: slams back on the shot, rides forward.
    if (this.boltT > 0) this.boltT = Math.max(0, this.boltT - dt * 14)
    let boltBack = this.boltT * 0.045

    // Reload: tilt, release + drop the mag, fetch a fresh one, seat it, rack the bolt.
    this.mag.position.copy(this.magRest)
    this.mag.visible = true
    this.rifleArms.l.position.copy(this.leftRest)
    if (this.reloadT > 0) {
      this.reloadT -= dt
      const k = 1 - Math.max(0, this.reloadT) / this.reloadDur
      const tilt = smooth(k / 0.12) * (1 - smooth((k - 0.7) / 0.25))
      rz += tilt * 0.5
      rx += tilt * 0.22
      y -= tilt * 0.03
      x -= tilt * 0.02
      const hand = this.rifleArms.l.position
      // Left hand goes to the mag well and rides with the mag.
      const toMag = smooth((k - 0.04) / 0.1) * (1 - smooth((k - R.insert) / 0.12))
      let magDy = 0
      if (k > R.release && k < R.drop) magDy = -smooth((k - R.release) / (R.drop - R.release)) * 0.13
      else if (k >= R.drop && k < R.fetch) {
        this.mag.visible = false
        magDy = -0.13
      } else if (k >= R.fetch && k < R.insert) magDy = -(1 - smooth((k - R.fetch) / (R.insert - R.fetch))) * 0.13
      this.mag.position.y += magDy
      const away = k >= R.drop && k < R.fetch ? Math.sin(((k - R.drop) / (R.fetch - R.drop)) * Math.PI) * 0.16 : 0
      hand.x += (this.magRest.x - 0.01 - hand.x) * toMag
      hand.y += (this.magRest.y - 0.1 + magDy - away - hand.y) * toMag
      hand.z += (this.magRest.z + 0.02 - hand.z) * toMag
      if (k >= R.drop && !(this.reloadEv & 1)) {
        this.reloadEv |= 1
        this.spawnDropMag()
      }
      if (k >= R.insert && !(this.reloadEv & 2)) {
        this.reloadEv |= 2
        this.kickRot.v -= 5 // seated: the gun jolts
        this.kickUp.v += 1.4
      }
      // Rack: the hand works the charging handle, the bolt is held back, then let go.
      const rack = Math.sin(clamp01((k - 0.72) / 0.22) * Math.PI)
      ry -= rack * 0.22
      rz -= rack * 0.16
      if (k >= R.rack && k < R.rackGo) boltBack = 0.05
      if (k >= R.rackGo && !(this.reloadEv & 4)) {
        this.reloadEv |= 4
        this.boltT = 1
        this.kick.v += 1.2
        this.kickRoll.v += 3
      }
    }
    this.bolt.position.z = this.boltRest.z + boltBack
    // Switch: dip down and come back up.
    if (this.switchT > 0) {
      this.switchT -= dt
      const k = Math.max(0, this.switchT) / 0.28
      y -= k * 0.28
      rx -= k * 0.6
    }
    let thrown = false
    if (this.actionT > 0) {
      this.actionT -= dt
      if (this.actionKind === 'throw') {
        const k = 1 - Math.max(0, this.actionT) / 0.45
        const wind = k < 0.35 ? k / 0.35 : Math.max(0, 1 - (k - 0.35) / 0.25)
        const out = k >= 0.35 ? Math.sin(Math.min(1, (k - 0.35) / 0.3) * Math.PI) : 0
        y += wind * 0.08 - out * 0.05
        z += wind * 0.1 - out * 0.2
        rx += wind * 0.6 - out * 0.4
        if (k >= 0.45) thrown = true
      } else {
        const k = 1 - Math.max(0, this.actionT) / 0.3
        const push = Math.sin(k * Math.PI)
        z -= push * 0.12
        rx -= push * 0.3
      }
    }

    this.rig.position.set(x, y, z)
    this.rig.rotation.set(rx, ry, rz)
    for (let i = 0; i < 3; i++) this.items[i].visible = i === this.slot
    this.items[1].children[0].visible = this.holdBrick !== false
    this.tntBundle.visible = this.holdTnt !== false && !thrown

    // The held rifle zooms in a touch while aiming.
    const fov = CAMERA.vmFov + (GUNFEEL.vmAdsFov - CAMERA.vmFov) * a
    if (Math.abs(fov - this.vmFov) > 0.01) {
      this.vmFov = fov
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }

    this.flashT -= dt
    this.flash.visible = this.flashT > 0 && this.slot === 0
    if (this.light.intensity > 0) {
      this.light.intensity = this.flashT > 0 ? this.light.intensity : Math.max(0, this.light.intensity - dt * 60)
      this.rig.updateMatrixWorld(true)
      this.items[0].localToWorld(this.light.position.copy(this.muzzle))
      this.light.position.z += 0.15
    }
    this.dot.visible = this.slot === 0
    this.dot.scale.setScalar(0.9 + a * 0.25)
    this.updateShells(dt, s)
    if (this.fuseSpark) {
      this.fuseSpark.scale.setScalar(0.7 + Math.random() * 0.7)
      this.fuseSpark.rotation.z = Math.random() * 6
    }
  }

  spawnDropMag() {
    this.rig.updateMatrixWorld(true)
    this.mag.getWorldPosition(this.dropMag.position)
    this.mag.getWorldQuaternion(this.dropMag.quaternion)
    this.dropV.set(rand(-0.1, 0.15), -0.4, rand(0, 0.2))
    this.dropW.set(rand(-4, -2), rand(-2, 2), rand(-3, 3))
    this.dropT = 0.8
    this.dropMag.visible = true
  }

  updateShells(dt, s) {
    // World-anchored things drift opposite to the look so they don't stick to the screen.
    const lx = (s.lookDX ?? 0) * CAMERA.lookSensitivity
    const ly = (s.lookDY ?? 0) * CAMERA.lookSensitivity
    for (const sh of this.shells) {
      if (sh.life <= 0) continue
      sh.life -= dt
      if (sh.life <= 0) {
        sh.m.visible = false
        continue
      }
      sh.v.y -= 9.8 * dt
      const p = sh.m.position
      const d = Math.max(0.1, -p.z)
      p.x += sh.v.x * dt - lx * d
      p.y += sh.v.y * dt + ly * d
      p.z += sh.v.z * dt
      sh.m.rotation.x += sh.w.x * dt
      sh.m.rotation.y += sh.w.y * dt
      sh.m.rotation.z += sh.w.z * dt
    }
    if (this.dropT > 0) {
      this.dropT -= dt
      this.dropV.y -= 9.8 * dt
      const p = this.dropMag.position
      const d = Math.max(0.1, -p.z)
      p.x += this.dropV.x * dt - lx * d
      p.y += this.dropV.y * dt + ly * d
      p.z += this.dropV.z * dt
      this.dropMag.rotation.x += this.dropW.x * dt
      this.dropMag.rotation.y += this.dropW.y * dt
      this.dropMag.rotation.z += this.dropW.z * dt
      if (this.dropT <= 0 || this.slot !== 0) {
        this.dropT = 0
        this.dropMag.visible = false
      }
    }
  }
}
