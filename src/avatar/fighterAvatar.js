// A match fighter dressed as a Bloxity character: the same PlayerAvatar as the hub (skin, face,
// shirt, pants, replaced body parts, hats / hair / back items, proportions) holding a rifle, with
// team-coloured armbands so sides stay readable whatever the outfit. It keeps game.js's soldier
// interface (update, setReveal, hit, fired, muzzle, die, updateGibs, clearGibs, dispose,
// setShadows, setVisible, gibs) and is kept for the whole match: respawn() stands it back up.
//
// The local player wears their live look (reloads on portal edits); other players wear the look
// the server relayed ({ e, p }); practice targets and guests wear the default Bloxity look.
// avatar/animator.js runs the legs / idle / jump; the aim pose (arms on the gun, spine + head
// pitch) and the crouch are written on top each frame.
import { BoxGeometry, BufferAttribute, Color, Group, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, SkinnedMesh, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import * as bloxity from '../bloxity.js'
import { FIGHTER_AVATAR as FA, TEAMS } from '../config.js'
import { S } from '../voxels.js'
import { PlayerAvatar } from './playerAvatar.js'

const HALF_PI = Math.PI / 2
const clampHeight = (p) => {
  if (!p || typeof p !== 'object') return p ?? null
  const h = Number(p.height)
  return { ...p, height: Math.min(FA.height.max, Math.max(FA.height.min, Number.isFinite(h) ? h : 1)) }
}

// --- Shared meshes (never disposed: one set for the whole session) ----------------------------
function colored(geo, color) {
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
}
function box(w, h, d, x, y, z) {
  const g = new BoxGeometry(w, h, d)
  g.translate(x, y, z)
  return g
}

const MUZZLE_Z = 0.62
const shared = { gun: [], band: null, gunMat: null, bandMats: [] }
function gunGeometry(team) {
  if (shared.gun[team]) return shared.gun[team]
  const metal = new Color('#2a2f38')
  const wood = new Color('#8a5530')
  const stripe = new Color(TEAMS[team].color)
  const parts = [
    [box(0.08, 0.12, 0.62, 0, 0, 0.1), metal],
    [box(0.08, 0.1, 0.28, 0, -0.02, -0.3), wood],
    [box(0.07, 0.07, 0.24, 0, 0.01, 0.5), metal],
    [box(0.06, 0.18, 0.08, 0, -0.14, 0.1), metal],
    [box(0.09, 0.09, 0.22, 0, -0.04, 0.28), wood],
    [box(0.085, 0.04, 0.3, 0, 0.075, 0.08), stripe], // team stripe along the top
  ].map(([g, c]) => {
    const out = colored(g, c)
    g.dispose()
    return out
  })
  shared.gun[team] = mergeGeometries(parts)
  for (const g of parts) g.dispose()
  return shared.gun[team]
}
function gunMaterial() {
  return (shared.gunMat ||= new MeshLambertMaterial({ vertexColors: true }))
}
function bandGeometry() {
  return (shared.band ||= new BoxGeometry(...FA.band.size))
}
function bandMaterial(team) {
  return (shared.bandMats[team] ||= new MeshLambertMaterial({ color: TEAMS[team].color, emissive: new Color(TEAMS[team].dark), emissiveIntensity: 0.6 }))
}

const _inv = new Matrix4()
const _bone = new Matrix4()
const _want = new Matrix4()
const _p = new Vector3()

export class FighterAvatar {
  // look: { e: equipped, p: proportions } or null (default look); live: the local player's own look.
  constructor(scene, teamIndex, { look = null, live = false } = {}) {
    this.scene = scene
    this.team = teamIndex
    this.avatar = live
      ? new PlayerAvatar({ proportions: () => clampHeight(bloxity.authState.user ? bloxity.getProportions() : null) })
      : new PlayerAvatar({ live: false, equipped: () => look?.e ?? {}, proportions: () => clampHeight(look?.p), skinUrl: () => null })

    this.root = new Group() // world position + facing
    this.lift = new Group() // crouch drop and the death topple (pivots at the feet)
    this.root.add(this.lift)
    this.lift.add(this.avatar.holder)

    // The rifle pivots at the shoulders and pitches with the aim.
    this.gunPivot = new Group()
    this.lift.add(this.gunPivot)
    this.gun = new Mesh(gunGeometry(teamIndex), gunMaterial())
    this.gun.castShadow = true
    this.gun.position.set(FA.gun.x, FA.gun.y, FA.gun.z)
    this.gunPivot.add(this.gun)

    this.xrayMat = new MeshBasicMaterial({ color: TEAMS[teamIndex].xray, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false })
    this.xray = []
    this.xrayFor = null // the character root the x-ray copies were built for
    this.revealOn = false
    this.flashMats = []
    this.lookRoot = null
    this.shadows = true

    this.flash = 0
    this.recoil = 0
    this.alive = true
    this.gibs = []
    this.corpse = null
    this.lastYaw = null

    this.avatar.onChange = () => this.onLook()
    this.onLook()
    scene.add(this.root)
  }

  // A new character root (or new proportions): armbands, flash materials, gun height.
  onLook() {
    const root = this.avatar.root
    this.gunPivot.position.y = this.avatar.height * FA.shoulder
    if (root === this.lookRoot) return
    this.lookRoot = root
    this.flashMats = []
    if (root.userData.dressed) {
      const seen = new Set()
      root.traverse((o) => {
        const m = o.material
        if ((o.isMesh || o.isSkinnedMesh) && m && !Array.isArray(m) && m.emissive && !seen.has(m)) {
          seen.add(m)
          this.flashMats.push(m)
        }
      })
    }
    this.addBands(root)
    if (this.revealOn) this.buildXray()
  }

  // Team armbands on the upper arms, placed in character space at the bind pose (which the rig's
  // bones are still in right after set()) and parented to the arm bones so they swing with them.
  addBands(root) {
    this.avatar.holder.updateWorldMatrix(true, true)
    _inv.copy(this.avatar.holder.matrixWorld).invert()
    for (const name of ['ArmL1', 'ArmR1']) {
      const bone = root.nodes?.[name]
      if (!bone) continue
      _bone.multiplyMatrices(_inv, bone.matrixWorld)
      _p.setFromMatrixPosition(_bone)
      _want.makeTranslation(_p.x, _p.y - FA.band.drop, 0)
      const band = new Mesh(bandGeometry(), bandMaterial(this.team))
      band.userData.band = true
      band.castShadow = this.shadows
      band.matrix.copy(_bone.invert()).multiply(_want)
      band.matrix.decompose(band.position, band.quaternion, band.scale)
      bone.add(band)
    }
  }

  buildXray() {
    const root = this.avatar.root
    this.xrayFor = root
    this.xray = []
    const list = []
    root.traverse((o) => {
      if ((o.isMesh || o.isSkinnedMesh) && !o.userData.xray) list.push(o)
    })
    for (const o of list) {
      let x
      if (o.isSkinnedMesh) {
        x = new SkinnedMesh(o.geometry, this.xrayMat)
        x.bind(o.skeleton, o.bindMatrix)
        x.bindMode = o.bindMode
        x.position.copy(o.position)
        x.quaternion.copy(o.quaternion)
        x.scale.copy(o.scale)
        x.frustumCulled = false
        o.parent.add(x)
      } else {
        x = new Mesh(o.geometry, this.xrayMat)
        o.add(x)
      }
      x.userData.xray = true
      x.renderOrder = 20
      x.castShadow = false
      this.xray.push(x)
    }
    this.gunXray ||= new Mesh(this.gun.geometry, this.xrayMat)
    this.gunXray.userData.xray = true
    this.gunXray.renderOrder = 20
    this.gun.add(this.gunXray)
    this.xray.push(this.gunXray)
  }

  setShadows(on) {
    this.shadows = on
    this.avatar.setShadows(on)
    this.gun.castShadow = on
    for (const x of this.xray) x.castShadow = false
  }

  setVisible(v) {
    this.root.visible = v
  }

  // state: { x, y, z, yaw, pitch, speed, vy, grounded, crouched }
  update(dt, s) {
    if (!this.alive) return
    const r = this.root
    r.position.set(s.x, s.y, s.z)
    r.rotation.y = s.yaw + Math.PI // model faces +Z; yaw 0 looks toward -Z
    let turn = 0
    if (this.lastYaw !== null && dt > 0) {
      let d = s.yaw - this.lastYaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      turn = Math.max(-1, Math.min(1, d / dt / 4))
    }
    this.lastYaw = s.yaw
    this.avatar.update(dt, { grounded: s.grounded, speed: s.speed, verticalVelocity: s.vy ?? 0, turn })

    // Aim + crouch on top of the animator's pose.
    this.recoil = Math.max(0, this.recoil - dt * 8)
    const a = this.avatar.animator
    const pitch = s.pitch
    if (a) {
      const o = a.output
      o.add('Spine2', -pitch * FA.aim.spine)
      o.add('Neck1', -pitch * FA.aim.neck)
      const arm = -HALF_PI - pitch * FA.aim.arms - this.recoil * 0.12
      o.set('ArmR1', arm, 0.3, 0)
      o.set('ArmR2', 0)
      o.set('ArmL1', arm + 0.05, -0.75, 0)
      o.set('ArmL2', 0)
      if (s.crouched) {
        o.set('LegL1', FA.crouch.thigh)
        o.set('LegL2', FA.crouch.knee)
        o.set('LegR1', FA.crouch.thigh * 0.4)
        o.set('LegR2', FA.crouch.knee * 0.85)
      }
      a.rig.applyPose(o)
    }
    this.lift.position.y = s.crouched ? -FA.crouch.drop : 0
    this.gunPivot.rotation.x = -pitch
    this.gun.position.z = FA.gun.z - this.recoil * 0.06

    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 6)
      const k = this.flash
      for (const m of this.flashMats) m.emissive.setRGB(k, k * 0.95, k * 0.95)
    }
  }

  setReveal(on) {
    if (on === this.revealOn && (!on || this.xrayFor === this.avatar.root)) return
    this.revealOn = on
    if (on && this.xrayFor !== this.avatar.root) this.buildXray()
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
    out.set(0, 0, MUZZLE_Z)
    return this.gun.localToWorld(out)
  }

  // Knocked over backwards along the push, slides to a stop, then shrinks away.
  die(dirX, dirZ, force = 4) {
    if (!this.alive) return
    this.alive = false
    this.setReveal(false)
    this.flash = 0
    for (const m of this.flashMats) m.emissive.setRGB(0, 0, 0)
    if (dirX || dirZ) this.root.rotation.y = Math.atan2(-dirX, -dirZ)
    this.corpse = { vx: dirX * force * 0.5, vy: 2 + force * 0.15, vz: dirZ * force * 0.5, t: 0, rest: false }
    this.gibs = [this.corpse]
  }

  updateGibs(dt, world) {
    const c = this.corpse
    if (!c) return
    c.t += dt
    const p = this.root.position
    if (!c.rest) {
      c.vy -= 22 * dt
      const nx = p.x + c.vx * dt
      const nz = p.z + c.vz * dt
      const ny = p.y + c.vy * dt
      if (world.solidAt(nx, p.y + 0.3, p.z)) c.vx *= -0.3
      else p.x = nx
      if (world.solidAt(p.x, p.y + 0.3, nz)) c.vz *= -0.3
      else p.z = nz
      if (c.vy < 0 && world.solidAt(p.x, ny, p.z)) {
        p.y = Math.floor(ny / S) * S + S
        c.vy = 0
        c.vx *= 0.6
        c.vz *= 0.6
        if (Math.abs(c.vx) + Math.abs(c.vz) < 0.2) c.rest = true
      } else p.y = ny
    }
    this.lift.rotation.x = Math.max(-HALF_PI, this.lift.rotation.x - FA.corpse.topple * dt)
    const fade = c.t > FA.corpse.fadeAt ? Math.max(0, 1 - (c.t - FA.corpse.fadeAt) / FA.corpse.fade) : 1
    this.root.scale.setScalar(Math.max(0.001, fade))
    if (fade <= 0) this.clearGibs()
  }

  clearGibs() {
    if (!this.corpse) return
    this.corpse = null
    this.gibs = []
    if (!this.alive) this.root.visible = false
  }

  // Stands the same character back up for a new life (the look is kept: no reload).
  respawn() {
    this.corpse = null
    this.gibs = []
    this.alive = true
    this.flash = 0
    this.recoil = 0
    this.lastYaw = null
    this.root.visible = true
    this.root.scale.setScalar(1)
    this.lift.rotation.set(0, 0, 0)
    this.lift.position.y = 0
    for (const m of this.flashMats) m.emissive.setRGB(0, 0, 0)
  }

  dispose() {
    this.avatar.dispose()
    this.scene.remove(this.root)
    this.xrayMat.dispose()
    this.xray = []
  }
}
