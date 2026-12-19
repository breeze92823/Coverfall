// The match: fighters (this player + the other real players, or the Firing Range targets), hitscan
// rifle, thrown TNT, brick walls, rounds/score/missions, the camera (first person, spectate) and the
// glue between the voxel world, effects and HUD. No bots: an online match (opts.online) is fought
// against real players. Each client runs only its own fighter and sends its state and events
// through the server (this.link = net.js); the others are `remote` fighters that follow what their
// owners send. Damage is the victim's call (a hit is sent to the target, who reports its death) and
// the server referees the rounds (netRound / netRoundEnd / netMatchEnd).
import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Sprite, SpriteMaterial, SRGBColorSpace, Vector3,
} from 'three'
import * as audio from './audio.js'
import { Body } from './body.js'
import {
  B, BLOCKS, BODY, BRICKS, BRIDGE_COLORS, CAMERA, COINS, DEFAULT_LOADOUT, DEPLOY, FREE_REWARD, GROUND_Y, GUNFEEL, ITEMS, itemById,
  MATCH, MAX_HP, MISSIONS, PRACTICE, PROJECTILES, RIFLE, SLOTS, slotOf, SMOKE, SPAWNS, TEAMS, TNT, TOUCH,
} from './config.js'
import { fitItem, solidItem } from './items.js'
import { inputState } from './input.js'
import { buildMap, mirrorPoint } from './mapgen.js'
import { FighterAvatar } from './avatar/fighterAvatar.js'
import { spring } from './viewmodel.js'
import { S, SOLID } from './voxels.js'

const _v = new Vector3()
const _w = new Vector3()
const _m = new Vector3()
const _v2 = new Vector3()
// Signed shortest difference between two angles.
export const angDiff = (a, b) => {
  const d = a - b
  return d - Math.PI * 2 * Math.floor((d + Math.PI) / (Math.PI * 2))
}
const rand = (a, b) => a + Math.random() * (b - a)
// A fighter's kit: the equipped weapon / ability / utility, with the weapon's gun stats merged
// over the Assault Rifle's (config.js ITEMS).
function kitFor(loadout) {
  const pick = (slot) => ITEMS[slot].find((x) => x.id === loadout[slot]) ?? ITEMS[slot][0]
  const weapon = pick('weapon')
  return { weapon, ability: pick('ability'), utility: pick('utility'), gun: { ...RIFLE, ...weapon.gun, name: weapon.name } }
}
const DEFAULT_KIT = kitFor(DEFAULT_LOADOUT)
// Weapon tags that knock bodies flying when they kill.
const BLAST = new Set(['tnt', 'c4', 'rocket', 'grenade', 'cannon'])
// How often this player's fighter state goes to the others (s).
const NET_STATE_EVERY = 1 / 15
const r2 = (v) => Math.round(v * 100) / 100
const num = (v) => typeof v === 'number' && Number.isFinite(v)
const vec3 = (a) => Array.isArray(a) && a.length === 3 && a.every(num)

// A real player's name over their soldier (allies: seen through walls, like their marker).
function nameTag(name, ally) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d')
  g.font = 'bold 30px system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineWidth = 6
  g.strokeStyle = 'rgba(0,0,0,0.75)'
  g.fillStyle = ally ? TEAMS[0].color : '#ffffff'
  const text = String(name).slice(0, 18)
  g.strokeText(text, 128, 32)
  g.fillText(text, 128, 32)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  const sp = new Sprite(new SpriteMaterial({ map: t, depthTest: !ally, depthWrite: false, transparent: true }))
  sp.scale.set(1.5, 0.375, 1)
  sp.position.y = 2.55
  sp.renderOrder = 22
  return sp
}

export function dirFromAngles(yaw, pitch, out) {
  const cp = Math.cos(pitch)
  out.x = -Math.sin(yaw) * cp
  out.y = Math.sin(pitch)
  out.z = -Math.cos(yaw) * cp
  return out
}

// Ray vs axis-aligned box; returns entry distance or Infinity.
function rayBox(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = 0
  let tmax = Infinity
  const o = [ox, oy, oz]
  const d = [dx, dy, dz]
  const mn = [minX, minY, minZ]
  const mx = [maxX, maxY, maxZ]
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < mn[a] || o[a] > mx[a]) return Infinity
    } else {
      let t1 = (mn[a] - o[a]) / d[a]
      let t2 = (mx[a] - o[a]) / d[a]
      if (t1 > t2) [t1, t2] = [t2, t1]
      tmin = Math.max(tmin, t1)
      tmax = Math.min(tmax, t2)
      if (tmin > tmax) return Infinity
    }
  }
  return tmin
}

function markerTexture(color) {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  g.fillStyle = color
  g.strokeStyle = '#fff'
  g.lineWidth = 6
  g.beginPath()
  g.moveTo(32, 58)
  g.lineTo(8, 22)
  g.lineTo(56, 22)
  g.closePath()
  g.stroke()
  g.fill()
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

const freshStats = () => ({ matches: 0, matchWins: 0, roundsWon: 0, kills: 0, deaths: 0, blocks: 0, walls: 0, tnt: 0, playtime: 0, bestStreak: 0 })
const freshItems = () => SLOTS.map((s) => ITEMS[s][0].id)

export class Game {
  constructor(ctx) {
    Object.assign(this, ctx) // scene, camera, world, fx, effects, vm, hud, touch, link (net.js)
    this.state = 'menu'
    this.fighters = []
    this.tnts = []
    this.walls = []
    this.time = 0
    this.stateT = 0
    this.roundTime = MATCH.roundTime
    this.score = [0, 0]
    this.round = 0
    this.coins = 0
    this.matchCoins = 0
    this.missions = MISSIONS.map((m) => ({ ...m, progress: 0, done: false }))
    // Lifetime counters (saved by net.js, backend COUNTER_FIELDS): running totals, only ever up.
    this.stats = freshStats()
    this.playT = 0 // seconds of match time not yet added to stats.playtime
    this.onProgressChange = null // net.queueSave
    this.onUi = null // the hub UI redraws wallet / missions / loadout
    // Gun shop + hub progress (saved with the rest): owned items, the equipped loadout, the current
    // win streak and when the Free Rewards gift was last opened (ms).
    this.items = freshItems()
    this.loadout = { ...DEFAULT_LOADOUT }
    this.streak = 0
    this.giftAt = 0
    this.practice = false // Firing Range: the player alone vs targets
    this.casual = false // a private party match: no Gold Bricks, stats, streak or missions
    this.mapId = 'railyard'
    this.corpses = [] // soldiers whose gibs are still settling after a practice respawn
    this.smokes = [] // Smoke Canister clouds { x, y, z, t }
    this.deploys = [] // Crossbow Turrets and Cannons
    this.timed = [] // placed blocks that vanish (Energy Shield) { cells, t, type }
    this.player = null
    this.sensitivity = 1
    this.assistHit = { yaw: 0, pitch: 0, off: 0, cone: 1 }
    this.adsSensitivity = TOUCH.adsSensitivity // look speed while aimed in (x sensitivity)
    this.aimAssist = true // touch only
    this.quickBack = -1 // slot to return to after a touch quick throw / build
    this.quickBackT = 0
    this.paused = false
    this.breakOwner = null
    this.spectate = null
    this.camYaw = 0
    this.camPitch = 0
    // Player gun feel: camera kick springs, FOV punch, recoil that settles back, barrel heat.
    this.camKick = { x: 0, v: 0 }
    this.camRoll = { x: 0, v: 0 }
    this.fovKick = 0
    this.recoilAcc = 0
    this.lastShotT = -10
    this.heat = 0
    this.smokeT = 0
    this.fov = CAMERA.fov
    this.lookDX = 0
    this.lookDY = 0
    this.hudT = 0
    this.opts = { teamSize: MATCH.defaultTeamSize }
    this.lastBeep = -1
    this.online = null // { you, players } in a match against real players
    this.byId = new Map() // remote fighters by their connection id
    this.netT = 0

    // Brick wall placement preview.
    this.preview = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35, depthWrite: false }))
    this.preview.visible = false
    this.preview.renderOrder = 4
    this.scene.add(this.preview)

    // TNT model template.
    this.tntGeo = new CylinderGeometry(0.07, 0.07, 0.42, 10)
    this.tapeGeo = new BoxGeometry(0.3, 0.07, 0.22)
    this.tapeMat = new MeshLambertMaterial({ color: '#efe6c8' })
    this.markerMat = new SpriteMaterial({ map: markerTexture(TEAMS[0].color), depthTest: false, depthWrite: false, transparent: true })

    this.world.onBreak = (i, j, k, t, cause) => {
      this.effects.breakBlock(i, j, k, t, cause)
      const o = this.breakOwner
      if (o) {
        o.stats.blocks++
        if (o.isPlayer && !this.practice && !this.casual) {
          this.stats.blocks++
          this.progress('blocks', 1)
        }
      }
    }
    this.world.onCollapse = (voxels) => this.fx.pieces.spawn(voxels)
    this.fx.pieces.onLand = (p) => this.pieceLanded(p)
  }

  // --- Match flow --------------------------------------------------------------------
  // opts: { teamSize, map, practice, trial, online: { you, players: [{ id, name, team, slot }] } }.
  // Without online (and not practice) there is nobody to fight, so it opens the Firing Range.
  startMatch(opts, playerName) {
    this.opts = { ...opts }
    this.practice = !!opts.practice || !opts.online
    this.online = this.practice ? null : opts.online
    this.casual = !!this.online?.private
    this.mapId = opts.map || 'railyard'
    for (const f of this.fighters) this.disposeFighter(f)
    this.fighters = []
    this.byId = new Map()
    let seed = 1 + Math.floor(Math.random() * 5)
    const me = this.online?.players.find((p) => p.id === this.online.you)
    this.player = this.makeFighter(me?.team ?? 0, true, playerName || 'You', 0)
    this.player.spawnSlot = me?.slot ?? 0
    // "Try out for free": the Firing Range with one shop item swapped into its slot.
    const lo = { ...this.loadout }
    if (opts.trial && slotOf(opts.trial)) lo[slotOf(opts.trial)] = opts.trial
    this.player.kit = kitFor(lo)
    this.fighters.push(this.player)
    if (this.practice) {
      PRACTICE.targets.forEach(([x, z], i) => {
        const t = this.makeFighter(1, false, `Target ${i + 1}`, seed++)
        const [hx, hz] = mirrorPoint(x, z)
        t.home = { x: hx, z: hz }
        this.fighters.push(t)
      })
    } else {
      for (const p of this.online.players) {
        if (p.id === this.online.you) continue
        const f = this.makeFighter(p.team, false, p.name || 'Player', seed++)
        f.remote = true
        f.netId = p.id
        f.spawnSlot = p.slot | 0
        f.look = p.look && typeof p.look === 'object' ? p.look : null // their Bloxity outfit
        f.tag = nameTag(f.name, p.team === this.player.team)
        this.fighters.push(f)
        this.byId.set(p.id, f)
      }
    }
    this.score = [0, 0]
    this.round = 0
    this.matchCoins = 0
    this.hud.setScore(0, 0)
    // Online, the server starts each round (netRound), right after the vote.
    if (this.online) this.state = 'waiting'
    else this.startRound()
  }

  makeFighter(team, isPlayer, name, seed) {
    return {
      team, isPlayer, name, seed,
      body: new Body(this.world),
      yaw: 0, pitch: 0, hp: MAX_HP, alive: true, soldier: null, marker: null,
      mag: RIFLE.magSize, reloadT: 0, fireCd: 0, spread: 0,
      bricks: BRICKS.perRound, tnt: TNT.perRound, tntCd: 0, slot: 0, reveal: 0,
      stats: { kills: 0, deaths: 0, damage: 0, blocks: 0 },
      ctrl: { wx: 0, wz: 0, jump: false, crouch: false, fire: false, sprint: false },
      stepDist: 0, eyeH: BODY.eye, lastAttacker: null, lastHurtT: -10, deathT: 0, sprinting: false, ads: false,
      home: null, refillT: 0, kit: DEFAULT_KIT, burstLeft: 0, healT: 0,
      // Online: another real player's fighter, driven by what they send (net = their latest state).
      remote: false, netId: '', net: null, spawnSlot: 0, tag: null, look: null,
    }
  }

  disposeFighter(f) {
    f.soldier?.dispose()
    f.soldier = null
    if (f.tag) {
      f.tag.material.map.dispose()
      f.tag.material.dispose()
      f.tag = null
    }
  }

  // --- Online: the server's referee calls and the other players' state + events --------------------
  // Only this player's own actions are ever sent (every caller checks f.isPlayer), so replaying
  // another player's event can't echo it back.
  send(e) {
    if (this.online) this.link?.sendEvent(e)
  }

  // [x, y, z, yaw, pitch, flags (1 grounded, 2 crouched, 4 alive), slot, hp, vx, vz]
  packState() {
    const f = this.player
    const b = f.body
    return [r2(b.pos.x), r2(b.pos.y), r2(b.pos.z), r2(f.yaw), r2(f.pitch), (b.grounded ? 1 : 0) | (b.crouched ? 2 : 0) | (f.alive ? 4 : 0), f.slot, Math.max(0, Math.round(f.hp)), r2(b.vel.x), r2(b.vel.z)]
  }

  netState(id, s) {
    const f = this.byId.get(id)
    if (!f || !f.alive || s.length < 10 || !(s[5] & 4)) return // a dead fighter's last words don't move the new one
    const first = !f.net
    f.net = { x: s[0], y: s[1], z: s[2], yaw: s[3], pitch: s[4], grounded: !!(s[5] & 1), crouched: !!(s[5] & 2), slot: s[6] | 0, hp: s[7], vx: s[8], vz: s[9] }
    if (first) {
      f.body.pos.x = s[0]
      f.body.pos.y = s[1]
      f.body.pos.z = s[2]
      f.yaw = s[3]
    }
  }

  netRound(n, score) {
    if (!this.online || this.state === 'matchEnd') return
    this.score = [score?.[0] | 0, score?.[1] | 0]
    this.hud.setScore(this.score[0], this.score[1])
    this.round = Math.max(0, (n | 0) - 1)
    this.startRound()
  }

  netRoundEnd(winner, score) {
    if (!this.online || this.state === 'matchEnd' || this.state === 'waiting') return
    this.endRound(winner, score)
  }

  netMatchEnd(winner, score, forfeit) {
    if (!this.online || this.state === 'matchEnd') return
    if (score) this.score = [score[0] | 0, score[1] | 0]
    this.hud.setScore(this.score[0], this.score[1])
    this.endMatch(winner, forfeit)
  }

  netLeft(id) {
    const f = this.byId.get(id)
    if (!f) return
    this.byId.delete(id)
    if (f.alive) this.effects.eliminate(f.body.pos.x, f.body.pos.y, f.body.pos.z, TEAMS[f.team].color)
    this.hud.toast(`${f.name} left the match`, '')
    this.disposeFighter(f)
    this.fighters.splice(this.fighters.indexOf(f), 1)
    if (this.spectate === f) this.spectate = null
    if (this.killer === f) this.killer = null
    for (const d of this.deploys) if (d.owner === f) d.life = 0
  }

  // Another player's event (net.js 'e'): { id, k, ... }. Everything is bounds-checked: it came
  // over the wire.
  netEvent(e) {
    if (!this.online || this.state === 'menu' || this.state === 'waiting' || this.state === 'matchEnd') return
    const f = this.byId.get(e.id)
    if (!f) return
    {
      if (e.k === 'shot') this.remoteShot(f, e)
      else if (e.k === 'hit') {
        // Their shot / blast hit this player: health is this player's call.
        if (!num(e.d)) return
        this.applyDamage(this.player, Math.max(0, Math.min(300, e.d)), f, num(e.x) ? e.x : 0, num(e.z) ? e.z : 0, !!e.h, typeof e.w === 'string' ? e.w : 'rifle')
      } else if (e.k === 'die') {
        if (!f.alive) return
        const by = e.by && e.by === this.link?.myId?.() ? this.player : this.byId.get(e.by) ?? null
        this.kill(f, by, typeof e.w === 'string' ? e.w : 'rifle', !!e.h, num(e.x) ? e.x : 0, num(e.z) ? e.z : 0)
      } else if (e.k === 'spawn') {
        if (f.alive || this.state !== 'live') return
        this.respawnFighter(f)
      } else if (e.k === 'proj') {
        if (!f.alive || !PROJECTILES[e.kind] || !vec3(e.p) || !vec3(e.v)) return
        this.launchAt(f, e.kind, typeof e.tag === 'string' ? e.tag : e.kind, e.p[0], e.p[1], e.p[2], e.v[0], e.v[1], e.v[2])
      } else if (e.k === 'det') this.detonate(f)
      else if (e.k === 'wall') this.remoteWall(e)
      else if (e.k === 'dep') {
        if (!f.alive || !DEPLOY[e.kind] || !num(e.x) || !num(e.y) || !num(e.z)) return
        this.deploy(f, e.kind, { x: e.x, y: e.y, z: e.z }, num(e.yaw) ? e.yaw : 0)
      }
    }
  }

  // Another player's trigger pull (or their turret's): tracers from their muzzle to where each
  // pellet ended, the block they chipped, sound and a crack past this player's ear.
  remoteShot(f, e) {
    if (!Array.isArray(e.e) || e.e.length > 16) return
    const turret = e.w === 'turret'
    if (!turret && !f.alive) return
    const m = _m
    if (turret && vec3(e.m)) m.set(e.m[0], e.m[1], e.m[2])
    else if (f.soldier) f.soldier.muzzle(m)
    else return
    const bd = num(e.bd) ? Math.max(0, Math.min(500, e.bd)) : RIFLE.blockDamage
    const ox = m.x
    const oy = m.y
    const oz = m.z
    let dir = null
    for (const h of e.e) {
      if (!Array.isArray(h) || h.length < 4 || h.length > 7 || !h.every(num)) continue
      const [x, y, z, kind] = h
      const tl = Math.hypot(x - ox, y - oy, z - oz)
      if (tl < 0.05) continue
      dir = _v.set((x - ox) / tl, (y - oy) / tl, (z - oz) / tl)
      if (tl > 0.5) this.fx.tracers.spawn(ox, oy, oz, dir.x, dir.y, dir.z, tl, f.team)
      if (kind === 1 && h.length === 7) {
        const t = this.world.get(h[4], h[5], h[6])
        if (t) {
          this.effects.impact(x, y, z, -dir.x, -dir.y, -dir.z, t)
          this.breakOwner = f
          this.world.damage(h[4], h[5], h[6], bd, 'bullet')
          this.breakOwner = null
        }
      } else if (kind === 2) this.effects.hitPuff(x, y, z, dir.x, dir.z, TEAMS[1 - f.team].color, false)
      this.nearMiss(f, _w.set(ox, oy, oz), dir, { x, y, z, target: null })
    }
    if (turret) audio.throwWhoosh()
    else {
      f.shieldT = 0
      f.soldier.fired()
      f.reveal = 1.4
      audio.gunshot(m, false)
      if (dir) this.effects.muzzle(ox, oy, oz, dir.x, dir.y, dir.z, false)
    }
  }

  // This player's shot for the others: the muzzle, and where each pellet ended (1 = chipped block
  // i, j, k; 2 = hit a fighter; 0 = nothing).
  sendShot(m, ends, blockDamage, tag) {
    if (!this.online) return
    this.send({
      k: 'shot', w: tag, bd: blockDamage, m: [r2(m.x), r2(m.y), r2(m.z)],
      e: ends.map((h) => (h.block ? [r2(h.x), r2(h.y), r2(h.z), 1, h.block[0], h.block[1], h.block[2]] : [r2(h.x), r2(h.y), r2(h.z), h.target ? 2 : 0])),
    })
  }

  // Another player's wall / sapling / bridge / shield, built row by row here too.
  remoteWall(e) {
    const c = e.c
    if (!Array.isArray(c) || c.length > 600 || !num(e.r) || !num(e.s) || e.r < 1 || e.r > 64 || e.s <= 0 || e.s > 5) return
    const cells = []
    for (const v of c) {
      if (!Array.isArray(v) || v.length !== 5 || !v.every((n) => Number.isInteger(n)) || !BLOCKS[v[4]] || !v[4]) return
      cells.push(v)
    }
    this.walls.push({ cells, t: 0, done: 0, rows: e.r | 0, step: e.s, cx: num(e.x) ? e.x : 0, cy: num(e.y) ? e.y : 0, cz: num(e.z) ? e.z : 0, life: num(e.l) ? Math.max(0, Math.min(120, e.l)) : 0 })
  }

  startRound() {
    this.round++
    this.world.clear()
    buildMap(this.world, this.mapId)
    this.world.rebuildAll()
    this.clearTransient()
    const counts = [0, 0]
    for (const f of this.fighters) {
      const n = counts[f.team]++
      f.spawnIdx = (this.online ? f.spawnSlot : n) % SPAWNS.length
      f.lives = MATCH.lives
      f.respawns = 0
      const [sx, sz] = SPAWNS[f.spawnIdx]
      this.spawnFighter(f, sx, sz)
    }
    this.spectate = null
    this.hud.spectating(null)
    this.recoilAcc = 0
    this.heat = 0
    this.camKick.x = this.camKick.v = this.camRoll.x = this.camRoll.v = this.fovKick = 0
    this.vm.setSlot(0)
    this.vm.setTeam(this.player.team)
    this.vm.setKit(this.player.kit)
    this.hud.setKit?.(this.player.kit)
    this.touch?.reset()
    this.quickBack = -1
    this.state = 'countdown'
    this.stateT = MATCH.countdown
    this.lastBeep = -1
    this.roundTime = MATCH.roundTime
    if (this.practice) {
      this.hud.banner('FIRING RANGE', 'Practice on the targets', '', MATCH.countdown + 0.6)
      this.hud.setTimerLabel('RANGE')
      audio.setMusic('battle')
      return
    }
    const W = MATCH.roundsToWin
    const final = this.score[0] === W - 1 && this.score[1] === W - 1
    if (final) this.hud.banner('FINAL ROUND', '', 'red', MATCH.countdown + 0.6)
    else this.hud.banner(`ROUND ${this.round}`, this.score[0] === W - 1 || this.score[1] === W - 1 ? 'Match point' : '', '', MATCH.countdown + 0.6)
    audio.setMusic(final ? 'final' : 'battle')
    this.hud.setTimer(this.roundTime)
  }

  // (Re)spawns a fighter at its spawn (blue-side point; orange mirrors it, a practice target stands
  // at its home) with full health and kit. Its Bloxity character is built once per match (the
  // local player wears their live look, others the look the server relayed) and stood back up here.
  spawnFighter(f, sx, sz) {
    if (f.soldier) f.soldier.respawn()
    else f.soldier = new FighterAvatar(this.scene, f.team, { look: f.look, live: f.isPlayer })
    f.soldier.setShadows(this.world.shadows)
    if (f.isPlayer) f.soldier.setVisible(false)
    f.marker?.removeFromParent()
    f.marker = null
    if (!f.isPlayer && f.team === this.player.team) {
      f.marker = new Sprite(this.markerMat)
      f.marker.scale.setScalar(0.32)
      f.marker.position.y = 2.25
      f.marker.renderOrder = 21
      f.soldier.root.add(f.marker)
    }
    if (f.tag) {
      f.tag.visible = true
      f.soldier.root.add(f.tag)
    }
    f.net = null
    const [x, z] = f.home ? [f.home.x, f.home.z] : f.team === 0 ? [sx, sz] : mirrorPoint(sx, sz)
    f.body.reset(x, GROUND_Y + 0.01, z)
    f.yaw = f.team === 0 ? Math.PI : 0
    f.pitch = 0
    f.hp = MAX_HP
    f.alive = true
    // f.bricks / f.tnt are the ability / utility charges.
    f.mag = f.kit.gun.magSize
    f.reloadT = 0
    f.fireCd = 0
    f.spread = 0
    f.burstLeft = 0
    f.healT = 0
    f.bricks = f.kit.ability.perRound
    f.tnt = f.kit.utility.perRound
    f.tntCd = 0
    f.slot = 0
    f.reveal = 0
    f.lastAttacker = null
    f.refillT = 0
    f.shieldT = 0
  }

  // A fighter with a life left comes back at their spawn mid-round (MATCH.lives). The bricks and
  // TNT they already used stay used; a short spawn shield stops them being shot on arrival.
  respawnFighter(f) {
    const bricks = f.bricks
    const tnt = f.tnt
    const [sx, sz] = SPAWNS[f.spawnIdx ?? 0]
    this.spawnFighter(f, sx, sz)
    f.bricks = bricks
    f.tnt = tnt
    f.respawns = (f.respawns ?? 0) + 1
    f.shieldT = MATCH.spawnShield
    if (!f.isPlayer) return
    this.send({ k: 'spawn' })
    this.spectate = null
    this.killer = null
    this.hud.spectating(null)
    this.vm.setSlot(0)
    this.touch?.reset()
    this.recoilAcc = 0
    this.heat = 0
    const pay = this.lifePay(COINS.killByLife)
    this.hud.toast(f.lives > 1 ? 'Redeployed' : `Redeployed: last life (kills pay ${pay})`, '')
  }

  // What this player's kill / round win pays now: less after each respawn this round.
  lifePay(table) {
    return table[Math.min(this.player.respawns ?? 0, table.length - 1)]
  }

  // This player's respawn timer (a real match, not the Firing Range).
  updateRespawn() {
    const f = this.player
    if (f.alive || !(f.lives > 0)) return
    if (this.time - f.deathT >= MATCH.respawn) this.respawnFighter(f)
  }

  // Firing Range: targets sway on their spot and come back after a hit; the player respawns too
  // and empty brick / TNT slots refill.
  updatePractice(dt) {
    for (const f of this.fighters) {
      if (!f.alive) {
        if (this.time - f.deathT > PRACTICE.respawn) {
          this.spawnFighter(f, SPAWNS[0][0], SPAWNS[0][1])
          if (f.isPlayer) {
            this.vm.setSlot(0)
            this.hud.spectating(null)
            this.touch?.reset()
          }
        }
        continue
      }
      if (f.home) {
        const p = f.body.pos
        const tx = f.home.x + Math.sin(this.time * 0.7 + f.seed * 1.7) * PRACTICE.strafe
        f.ctrl.wx = Math.max(-0.5, Math.min(0.5, (tx - p.x) * 0.8))
        f.ctrl.wz = Math.max(-0.5, Math.min(0.5, (f.home.z - p.z) * 0.8))
      }
      if (f.isPlayer && (f.bricks <= 0 || f.tnt <= 0)) {
        f.refillT += dt
        if (f.refillT >= PRACTICE.refill) {
          f.refillT = 0
          if (f.bricks <= 0) f.bricks = f.kit.ability.perRound
          if (f.tnt <= 0) f.tnt = f.kit.utility.perRound
          this.hud.toast('Refilled', '')
        }
      }
    }
  }

  clearTransient() {
    for (const t of this.tnts) this.disposeTnt(t)
    this.tnts.length = 0
    this.walls.length = 0
    const { add, alpha, debris, tracers, rings, pieces } = this.fx
    add.clear()
    alpha.clear()
    debris.clear()
    tracers.clear()
    rings.clear()
    pieces.clear()
    this.fx.decals.clear()
    for (const d of this.deploys) this.scene.remove(d.mesh)
    this.deploys.length = 0
    this.smokes.length = 0
    this.timed.length = 0
    for (const f of this.fighters) f.soldier?.clearGibs()
    for (const c of this.corpses) c.dispose()
    this.corpses.length = 0
  }

  quit() {
    for (const f of this.fighters) this.disposeFighter(f)
    this.fighters = []
    this.byId = new Map()
    this.online = null
    this.clearTransient()
    this.state = 'menu'
    this.paused = false
    this.practice = false
    this.casual = false
    this.preview.visible = false
    audio.setMusic('menu')
  }

  // score: the server's (online), else the winner scores here.
  endRound(winner, score = null) {
    this.state = 'roundEnd'
    this.stateT = MATCH.roundEndDelay
    const mine = this.player.team
    if (score) this.score = [score[0] | 0, score[1] | 0]
    else if (winner >= 0) this.score[winner]++
    this.hud.setScore(this.score[0], this.score[1])
    if (winner === mine) {
      this.hud.banner('ROUND WON', `${this.score[0]} - ${this.score[1]}`, 'gold', MATCH.roundEndDelay)
      this.addCoins(this.lifePay(COINS.roundWinByLife), 'Round won')
      this.bump('roundsWon')
      this.progress('rounds', 1)
      audio.fanfare(true)
    } else if (winner < 0) {
      this.hud.banner('DRAW', 'Nobody scores', 'grey', MATCH.roundEndDelay)
    } else {
      this.hud.banner('ROUND LOST', `${this.score[0]} - ${this.score[1]}`, 'red', MATCH.roundEndDelay)
      audio.fanfare(false)
    }
  }

  // winner: the server's call (online); forfeit: the other team left.
  endMatch(winner = null, forfeit = false) {
    this.state = 'matchEnd'
    const win = winner != null ? winner === this.player.team : this.score[this.player.team] >= MATCH.roundsToWin
    this.bump('matches')
    if (win) this.bump('matchWins')
    if (!this.casual) this.streak = win ? this.streak + 1 : 0
    if (this.streak > this.stats.bestStreak) this.stats.bestStreak = this.streak
    if (win) this.addCoins(COINS.perMatchWin, 'Match won')
    audio.fanfare(win)
    audio.setMusic('menu')
    this.preview.visible = false
    this.onMatchEnd?.({
      win,
      forfeit,
      score: this.score,
      coins: this.coins,
      coinsEarned: this.matchCoins,
      streak: this.streak,
      players: this.fighters.map((f) => ({ name: f.name, team: f.team, me: f.isPlayer, ...f.stats })).sort((a, b) => a.team - b.team || b.kills - a.kills),
    })
  }

  addCoins(n, why) {
    if (this.casual) return // private matches pay nothing (no farming with a friend)
    this.coins += n
    this.matchCoins += n
    this.changed()
    this.onUi?.()
    this.hud.toast(`+${n} ${why}`, '', true)
    audio.ui('coin')
  }

  // --- Save (net.js) --------------------------------------------------------------------
  changed() {
    this.onProgressChange?.()
  }

  bump(stat, n = 1) {
    if (this.casual) return
    this.stats[stat] += n
    this.changed()
  }

  // What the server stores (backend sanitize.ts): coins, mission progress and the lifetime counters.
  snapshot() {
    const missions = {}
    for (const m of this.missions) missions[m.id] = { progress: m.progress, done: m.done }
    return { coins: this.coins, missions, ...this.stats, items: [...this.items], loadout: { ...this.loadout }, streak: this.streak, giftAt: this.giftAt }
  }

  // The saved doc (or null: new account / guest) merged into this session. Local progress made
  // before the load answered started from zero, so it is added on top of the saved one.
  hydrate(doc) {
    if (doc) {
      const playedBefore = this.stats.matches > 0
      this.coins += Math.max(0, Number(doc.coins) || 0)
      for (const k of Object.keys(this.stats)) {
        const v = Math.max(0, Number(doc[k]) || 0)
        this.stats[k] = k === 'bestStreak' ? Math.max(this.stats[k], v) : this.stats[k] + v
      }
      if (Array.isArray(doc.items)) for (const id of doc.items) if (itemById(id) && !this.items.includes(id)) this.items.push(id)
      for (const slot of SLOTS) {
        const id = doc.loadout?.[slot]
        if (this.loadout[slot] === DEFAULT_LOADOUT[slot] && this.items.includes(id) && slotOf(id) === slot) this.loadout[slot] = id
      }
      if (!playedBefore) this.streak = Math.max(0, Number(doc.streak) || 0)
      this.giftAt = Math.max(this.giftAt, Number(doc.giftAt) || 0)
      for (const m of this.missions) {
        const s = doc.missions?.[m.id]
        if (!s) continue
        m.done = m.done || s.done === true
        m.progress = m.done ? Math.max(m.progress, m.goal) : Math.min(m.goal - 1, m.progress + (Number(s.progress) || 0))
      }
    }
    this.hud.missions(this.missions)
    this.onUi?.()
  }

  // Forget the local progress (another account signed in, or a sign-out).
  reset() {
    this.coins = 0
    this.matchCoins = 0
    this.stats = freshStats()
    this.playT = 0
    this.missions = MISSIONS.map((m) => ({ ...m, progress: 0, done: false }))
    this.items = freshItems()
    this.loadout = { ...DEFAULT_LOADOUT }
    this.streak = 0
    this.giftAt = 0
    this.hud.missions(this.missions)
    this.onUi?.()
  }

  // --- Hub: gun shop + Free Rewards (Gold Bricks are earned money only) -----------------------
  // Returns 'bought' | 'owned' | 'poor' | 'unknown'. A purchase is equipped straight away.
  buyItem(id) {
    const it = itemById(id)
    if (!it) return 'unknown'
    if (this.items.includes(id)) return 'owned'
    if (this.coins < it.price) return 'poor'
    this.coins -= it.price
    this.items.push(id)
    this.loadout[slotOf(id)] = id
    this.changed()
    this.onUi?.()
    return 'bought'
  }

  equipItem(id) {
    const slot = slotOf(id)
    if (!slot || !this.items.includes(id) || this.loadout[slot] === id) return false
    this.loadout[slot] = id
    this.changed()
    this.onUi?.()
    return true
  }

  // ms until the gift opens again (0 = ready now).
  giftWait(now = Date.now()) {
    return Math.max(0, this.giftAt + FREE_REWARD.everyMs - now)
  }

  claimGift(now = Date.now()) {
    if (this.giftWait(now) > 0) return 0
    this.giftAt = now
    this.coins += FREE_REWARD.amount
    this.changed()
    this.onUi?.()
    return FREE_REWARD.amount
  }

  progress(id, n) {
    if (this.casual) return
    // The Firing Range only counts the kit missions (walls, TNT): targets don't shoot back.
    if (this.practice && id !== 'walls' && id !== 'tnt') return
    const m = this.missions.find((x) => x.id === id)
    if (!m || m.done) return
    m.progress += n
    this.changed()
    if (m.progress >= m.goal) {
      m.done = true
      this.hud.toast(`Mission complete: ${m.label}`, '', false)
      this.addCoins(m.reward, 'Mission reward')
      audio.ui('mission')
    }
    this.hud.missions(this.missions)
    this.onUi?.()
  }

  // --- Frame ----------------------------------------------------------------------------
  update(dt) {
    this.time += dt
    if (this.state === 'menu' || this.state === 'waiting') return // the hub runs the lobby; online waits for round 1
    if (this.paused) return
    if (!this.practice && !this.casual) this.playT += dt
    if (this.playT >= 1) {
      const s = Math.floor(this.playT)
      this.playT -= s
      this.stats.playtime += s
      if (this.stats.playtime % 15 === 0) this.changed() // a long match still saves now and then
    }

    let freeze = false
    if (this.state === 'countdown') {
      freeze = true
      this.stateT -= dt
      const n = Math.ceil(this.stateT)
      if (n !== this.lastBeep && n > 0) {
        this.lastBeep = n
        this.hud.count(n)
        audio.countdownBeep(false)
      }
      if (this.stateT <= 0) {
        this.state = 'live'
        this.hud.count('GO!')
        audio.horn()
      }
    } else if (this.state === 'live' && this.practice) {
      this.updatePractice(dt)
    } else if (this.state === 'live' && this.online) {
      // The server ends the round (everyone on a team down with no lives left, or time up).
      this.updateRespawn()
      this.roundTime = Math.max(0, this.roundTime - dt)
      this.hud.setTimer(this.roundTime)
    } else if (this.state === 'live') {
      this.updateRespawn()
      this.roundTime -= dt
      this.hud.setTimer(this.roundTime)
      const alive = [0, 0]
      const hp = [0, 0]
      const left = [0, 0] // still in the round: standing, or a life left to come back with
      for (const f of this.fighters) {
        if (f.alive || f.lives > 0) left[f.team]++
        if (f.alive) {
          alive[f.team]++
          hp[f.team] += f.hp
        }
      }
      if (!left[0] || !left[1]) this.endRound(left[0] ? 0 : left[1] ? 1 : -1)
      else if (this.roundTime <= 0) this.endRound(alive[0] !== alive[1] ? (alive[0] > alive[1] ? 0 : 1) : hp[0] !== hp[1] ? (hp[0] > hp[1] ? 0 : 1) : -1)
    } else if (this.state === 'roundEnd' && !this.online) {
      this.stateT -= dt
      if (this.stateT <= 0) {
        if (this.score[0] >= MATCH.roundsToWin || this.score[1] >= MATCH.roundsToWin) this.endMatch()
        else this.startRound()
      }
    }

    for (const f of this.fighters) this.updateFighter(f, dt, freeze)
    if (this.online && this.state !== 'matchEnd') {
      this.netT -= dt
      if (this.netT <= 0) {
        this.netT = NET_STATE_EVERY
        this.link?.sendState(this.packState())
      }
    }
    this.updateTnts(dt)
    this.updateWalls(dt)
    this.updateDeploys(dt)
    this.updateSmokes(dt)
    this.updateEffects(dt)
    this.updateCamera(dt)
    this.updateHud(dt)
    // Edge-triggered inputs are consumed once per frame.
    inputState.firePressed = false
    inputState.jump = false
    inputState.reload = false
    inputState.slot = -1
    inputState.cycle = 0
    inputState.quickUse = -1
  }

  updateEffects(dt) {
    const { add, alpha, debris, tracers, rings, pieces, flash } = this.fx
    this.world.update()
    pieces.update(dt)
    debris.update(dt)
    add.update(dt)
    alpha.update(dt)
    tracers.update(dt)
    this.fx.decals.update(dt)
    rings.update(dt)
    flash.update(dt)
    for (const f of this.fighters) f.soldier?.updateGibs(dt, this.world)
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i]
      c.updateGibs(dt, this.world)
      if (!c.gibs.length) {
        c.dispose()
        this.corpses.splice(i, 1)
      }
    }
  }

  // --- Fighters --------------------------------------------------------------------------
  updateFighter(f, dt, freeze) {
    if (f.shieldT > 0) f.shieldT -= dt
    if (f.remote) return this.updateRemote(f, dt)
    if (f.isPlayer) this.playerInput(f, dt, freeze)
    if (!f.alive) return
    const b = f.body
    // Timers.
    f.fireCd -= dt
    f.tntCd -= dt
    f.reveal = Math.max(0, f.reveal - dt)
    const gun = f.kit.gun
    f.spread = Math.max(0, f.spread - gun.spreadRecover * dt)
    if (f.reloadT > 0) {
      f.reloadT -= dt
      if (f.reloadT <= 0) f.mag = gun.magSize
    }
    // Bandage: heals over a moment.
    if (f.healT > 0) {
      const k = Math.min(dt, f.healT)
      f.healT -= dt
      f.hp = Math.min(MAX_HP, f.hp + (f.kit.ability.heal / f.kit.ability.healTime) * k)
    }
    // Movement.
    const c = f.ctrl
    b.setCrouch(c.crouch)
    let speed = BODY.walkSpeed
    if (b.crouched) speed = BODY.crouchSpeed
    else if (f.ads) speed = BODY.adsSpeed
    else if (c.sprint) speed = BODY.sprintSpeed
    f.sprinting = c.sprint && !b.crouched && !f.ads
    const wl = Math.hypot(c.wx, c.wz)
    const k = wl > 1 ? speed / wl : speed
    const climb = b.onLadder ? c.climb ?? 0 : 0
    const subs = dt > 1 / 45 ? 2 : 1
    for (let s = 0; s < subs; s++) b.step(dt / subs, freeze ? 0 : c.wx * k, freeze ? 0 : c.wz * k, !freeze && c.jump, freeze ? 0 : climb)
    if (b.landed && b.fallSpeed > 9 && f.isPlayer) {
      audio.land(b.fallSpeed)
      this.vm.landing(b.fallSpeed)
    }
    if (b.landed && b.fallSpeed > 15) this.applyDamage(f, (b.fallSpeed - 15) * 4, null, 0, 0, false, 'fall')
    // Eye height eases between stand and crouch.
    const eyeTarget = b.crouched ? BODY.crouchEye : BODY.eye
    f.eyeH += (eyeTarget - f.eyeH) * Math.min(1, dt * 12)
    // Footsteps.
    const hs = Math.hypot(b.vel.x, b.vel.z)
    if (b.grounded && hs > 1.5) {
      f.stepDist += hs * dt
      if (f.stepDist > (f.sprinting ? 2.6 : 2.1)) {
        f.stepDist = 0
        const under = this.world.typeAt(b.pos.x, b.pos.y - 0.1, b.pos.z)
        audio.footstep(b.pos, BLOCKS[under]?.sound ?? 'concrete', f.isPlayer)
      }
    }
    // Weapons.
    // Weapon: auto weapons fire while held, others once per press; a burst finishes on its own.
    if (!freeze && f.slot === 0 && f.reloadT <= 0 && f.fireCd <= 0 && !f.sprinting) {
      if (f.burstLeft > 0 && f.mag > 0) this.fireRifle(f)
      else if (c.fire) {
        if (f.mag > 0) {
          if (gun.burst) f.burstLeft = gun.burst
          this.fireRifle(f)
        } else {
          if (f.isPlayer) audio.dryFire()
          this.startReload(f)
        }
      }
    }
    if (f.slot === 0 && f.mag === 0 && f.reloadT <= 0 && f.burstLeft > 0) f.burstLeft = 0
    // Fell off the arena.
    if (b.pos.y < GROUND_Y - 5) {
      const by = this.time - f.lastHurtT < 5 ? f.lastAttacker : null
      this.kill(f, by, 'fall', false, 0, 0)
      return
    }
    f.soldier.update(dt, { x: b.pos.x, y: b.pos.y, z: b.pos.z, yaw: f.yaw, pitch: f.pitch, speed: hs, vy: b.vel.y, grounded: b.grounded, crouched: b.crouched })
    if (f.team !== this.player.team) f.soldier.setReveal(f.reveal > 0)
  }

  // Another real player's fighter: eased toward the state they last sent (snapped after a jump
  // of a few metres, e.g. a respawn), animated, with their footsteps.
  updateRemote(f, dt) {
    if (!f.alive || !f.soldier) return
    const b = f.body
    const n = f.net
    if (n) {
      const far = Math.hypot(n.x - b.pos.x, n.y - b.pos.y, n.z - b.pos.z) > 4
      const k = far ? 1 : 1 - Math.exp(-dt * 14)
      b.pos.x += (n.x - b.pos.x) * k
      b.pos.y += (n.y - b.pos.y) * k
      b.pos.z += (n.z - b.pos.z) * k
      f.yaw += angDiff(n.yaw, f.yaw) * k
      f.pitch += (n.pitch - f.pitch) * k
      b.vel.x = n.vx
      b.vel.z = n.vz
      b.grounded = n.grounded
      if (b.crouched !== n.crouched) {
        b.crouched = n.crouched
        b.height = n.crouched ? BODY.crouchHeight : BODY.height
      }
      f.hp = n.hp
      f.slot = n.slot
    }
    f.reveal = Math.max(0, f.reveal - dt)
    f.eyeH += ((b.crouched ? BODY.crouchEye : BODY.eye) - f.eyeH) * Math.min(1, dt * 12)
    const hs = Math.hypot(b.vel.x, b.vel.z)
    if (b.grounded && hs > 1.5) {
      f.stepDist += hs * dt
      if (f.stepDist > 2.4) {
        f.stepDist = 0
        const under = this.world.typeAt(b.pos.x, b.pos.y - 0.1, b.pos.z)
        audio.footstep(b.pos, BLOCKS[under]?.sound ?? 'concrete', false)
      }
    }
    f.soldier.update(dt, { x: b.pos.x, y: b.pos.y, z: b.pos.z, yaw: f.yaw, pitch: f.pitch, speed: hs, vy: b.grounded ? 0 : b.vel.y, grounded: b.grounded, crouched: b.crouched })
    if (f.team !== this.player.team) f.soldier.setReveal(f.reveal > 0)
  }

  playerInput(f, dt, freeze) {
    const inp = inputState
    let sens = CAMERA.lookSensitivity * this.sensitivity * (f.ads ? this.adsSensitivity : 1)
    // A scope zooms far past the rifle's sights: slow the look to match.
    if (f.ads && f.kit.gun.scope) sens *= f.kit.gun.adsFov / RIFLE.adsFov
    this.lookDX = inp.look.dx
    this.lookDY = inp.look.dy
    const assist = f.alive && inp.touch && this.aimAssist && f.slot === 0 && !freeze ? this.assistTarget(f) : null
    if (assist) {
      sens *= TOUCH.assist.slow
      // Aimed in or firing: ease toward the enemy, harder the closer the aim already is.
      if (f.ads || inp.fire) {
        const k = Math.min(1, dt * TOUCH.assist.pull) * (1 - assist.off / assist.cone)
        f.yaw += angDiff(assist.yaw, f.yaw) * k
        f.pitch += (assist.pitch - f.pitch) * k
      }
    }
    if (f.alive) {
      f.yaw -= inp.look.dx * sens
      // Pulling down against the climb counts as recovered recoil.
      if (inp.look.dy > 0) this.recoilAcc = Math.max(0, this.recoilAcc - inp.look.dy * sens)
      // Once you stop firing, the aim settles back down part of the way.
      if (this.time - this.lastShotT > GUNFEEL.recoverDelay && this.recoilAcc > 0) {
        const r = this.recoilAcc * Math.min(1, dt * GUNFEEL.recoverRate)
        this.recoilAcc -= r
        f.pitch -= r
      }
      f.pitch = Math.max(-1.52, Math.min(1.52, f.pitch - inp.look.dy * sens))
    } else {
      this.camYaw -= inp.look.dx * sens
      this.camPitch = Math.max(-1.2, Math.min(1.2, this.camPitch - inp.look.dy * sens))
    }
    inp.look.dx = inp.look.dy = 0
    const c = f.ctrl
    if (!f.alive) {
      if (inp.firePressed) this.nextSpectate()
      this.preview.visible = false
      return
    }
    // Touch quick buttons: holding one takes that slot out (with its preview), releasing uses it
    // once, then the previous slot comes back. Picking a slot by hand cancels the return.
    if (inp.slot >= 0 || inp.cycle) this.quickBack = -1
    if (inp.slot >= 0) this.selectSlot(f, inp.slot)
    if (inp.cycle) this.selectSlot(f, (f.slot + inp.cycle + 3) % 3)
    const quick = inp.quick >= 0 ? inp.quick : inp.quickUse
    if (quick >= 0 && f.slot !== quick) {
      if (this.quickBack < 0) this.quickBack = f.slot
      this.selectSlot(f, quick)
    }
    if (inp.quickUse >= 0 && this.quickBack >= 0) this.quickBackT = TOUCH.quickBack
    else if (this.quickBack >= 0 && inp.quick < 0 && this.quickBackT > 0 && (this.quickBackT -= dt) <= 0) {
      this.selectSlot(f, this.quickBack)
      this.quickBack = -1
    }
    const fx = -Math.sin(f.yaw)
    const fz = -Math.cos(f.yaw)
    const rx = Math.cos(f.yaw)
    const rz = -Math.sin(f.yaw)
    const mx = inp.move.x
    const mz = inp.move.z
    c.wx = rx * mx + fx * mz
    c.wz = rz * mx + fz * mz
    c.crouch = inp.crouch
    c.sprint = inp.sprint && mz > 0.3 && !inp.crouch
    c.jump = inp.jump
    // On a ladder: forward or jump climbs, back or crouch goes down.
    c.climb = f.body.onLadder ? (mz > 0.2 || inp.jump || inp.jumpHeld ? 1 : mz < -0.2 || inp.crouch ? -1 : 0) : 0
    const gun = f.kit.gun
    f.ads = inp.ads && f.slot === 0 && f.reloadT <= 0 && !c.sprint
    if (f.ads !== this.wasAds) {
      this.wasAds = f.ads
      if (!freeze || f.ads) audio.aim(f.ads)
    }
    if (f.ads) c.sprint = false
    c.fire = f.slot === 0 && (gun.auto === false ? inp.firePressed : inp.fire)
    if (inp.fire && c.sprint) c.sprint = false // shooting stops the sprint
    if (inp.reload && f.slot === 0 && f.mag < gun.magSize && f.reloadT <= 0) this.startReload(f)

    const touch = document.body.classList.contains('touch-ui')
    const press = (inp.firePressed || inp.quickUse >= 0) && !freeze
    if (f.slot === 1) this.useAbility(f, press, touch)
    else if (f.slot === 2) this.useUtility(f, press, touch)
    else {
      this.preview.visible = false
      this.hud.hint('')
    }
    this.vm.setHolding(f.bricks > 0, f.tnt > 0 || this.hasStuckC4(f))
  }

  // --- Abilities (slot 2) ------------------------------------------------------------------------
  useAbility(f, press, touch) {
    const a = f.kit.ability
    const verb = inputState.quick >= 0 ? 'Release' : touch ? 'Tap FIRE' : 'Click'
    if (f.bricks <= 0) {
      this.preview.visible = false
      this.hud.hint(`No ${a.name} left`)
      return
    }
    if (a.use === 'heal') {
      this.preview.visible = false
      this.hud.hint(f.healT > 0 ? 'Healing...' : f.hp >= MAX_HP ? 'Already at full health' : `${verb} to heal`)
      if (press && f.hp < MAX_HP && f.healT <= 0) {
        f.bricks--
        f.healT = a.healTime
        this.vm.action('place')
        audio.ui('mission')
      }
      return
    }
    if (a.use === 'smoke') {
      this.preview.visible = false
      this.hud.hint('')
      if (press && f.tntCd <= 0) {
        f.bricks--
        this.lob(f, 'smoke', 'smoke')
      }
      return
    }
    const plan = a.use === 'bridge' ? this.planBridge(f) : a.use === 'tree' ? this.planTree(f) : this.planWall(f, a.shape)
    this.showPreview(plan)
    this.hud.hint(plan?.valid ? `${verb} to build` : a.use === 'bridge' ? 'Face the gap and look down a little' : 'Aim at the ground nearby')
    if (plan?.valid && press) this.placeWall(f, plan)
  }

  // --- Utilities (slot 3) --------------------------------------------------------------------------
  useUtility(f, press, touch) {
    const u = f.kit.utility
    const verb = inputState.quick >= 0 ? 'Release' : touch ? 'Tap FIRE' : 'Click'
    if (u.use === 'turret' || u.use === 'cannon') {
      const plan = f.tnt > 0 ? this.planDeploy(f) : null
      this.showPreview(plan)
      this.hud.hint(f.tnt <= 0 ? `No ${u.name} left` : plan?.valid ? `${verb} to deploy` : 'Aim at the ground nearby')
      if (plan?.valid && press) this.deploy(f, u.use, plan)
      return
    }
    this.preview.visible = false
    if (u.use === 'c4' && this.hasStuckC4(f)) {
      this.hud.hint(f.tnt > 0 ? `${verb} to throw another, or R to detonate` : `${verb} to detonate`)
      if ((press && f.tnt <= 0) || inputState.reload) this.detonate(f)
      else if (press) this.lob(f, 'c4', 'c4')
      return
    }
    this.hud.hint(f.tnt > 0 ? '' : `No ${u.name} left`)
    if (!press || f.tnt <= 0 || f.tntCd > 0) return
    if (u.use === 'rocket') this.fireRocket(f)
    else if (u.use === 'c4') this.lob(f, 'c4', 'c4')
    else {
      dirFromAngles(f.yaw, f.pitch, _v)
      this.throwTnt(f, _v.x * TNT.throwSpeed + f.body.vel.x * 0.5, _v.y * TNT.throwSpeed + TNT.throwUp, _v.z * TNT.throwSpeed + f.body.vel.z * 0.5)
      this.vm.action('throw')
      audio.throwWhoosh()
    }
  }

  // Aim assist: the enemy chest nearest the crosshair inside its cone (`radius` metres wide at
  // its distance), in range and in sight. Returns { yaw, pitch, off, cone } or null.
  assistTarget(f) {
    const A = TOUCH.assist
    const ex = f.body.pos.x
    const ey = f.body.pos.y + f.eyeH
    const ez = f.body.pos.z
    let best = null
    let bestOff = Infinity
    for (const t of this.fighters) {
      if (t === f || !t.alive || t.team === f.team) continue
      const dx = t.body.pos.x - ex
      const dy = t.body.pos.y + t.eyeH * 0.72 - ey
      const dz = t.body.pos.z - ez
      const dist = Math.hypot(dx, dy, dz)
      if (dist < 0.5 || dist > A.range) continue
      const yaw = Math.atan2(-dx, -dz)
      const pitch = Math.asin(dy / dist)
      const cone = Math.max(A.minCone, Math.atan(A.radius / dist))
      const off = Math.hypot(angDiff(yaw, f.yaw) * Math.cos(pitch), pitch - f.pitch)
      if (off > cone || off >= bestOff) continue
      // In sight: nothing solid between the eye and the chest.
      if (this.world.raycast(ex, ey, ez, dx / dist, dy / dist, dz / dist, dist - 0.4, SOLID).hit) continue
      bestOff = off
      best = this.assistHit
      best.yaw = yaw
      best.pitch = pitch
      best.off = off
      best.cone = cone
    }
    return best
  }

  selectSlot(f, slot) {
    if (slot === f.slot || !f.alive) return
    f.slot = slot
    f.reloadT = 0
    if (f.isPlayer) {
      this.vm.setSlot(slot)
      audio.swap()
    }
  }

  eye(f, out) {
    const b = f.body
    return out.set(b.pos.x, b.pos.y + f.eyeH + b.stepOffset, b.pos.z)
  }

  startReload(f) {
    const gun = f.kit.gun
    if (f.reloadT > 0 || f.mag >= gun.magSize) return
    f.reloadT = gun.reloadTime
    f.burstLeft = 0
    if (f.isPlayer) {
      this.vm.reload(gun.reloadTime)
      audio.reloadSound(gun.reloadTime)
    }
  }

  currentSpread(f) {
    const b = f.body
    const hs = Math.hypot(b.vel.x, b.vel.z)
    const gun = f.kit.gun
    let s = f.ads ? gun.spreadAds : gun.spreadHip
    s += (hs / BODY.walkSpeed) * gun.spreadMove * (f.ads ? 0.3 : 1)
    if (!b.grounded && !b.onLadder) s += gun.spreadAir
    s += f.spread
    if (b.crouched) s *= 0.7
    return s
  }

  // One trigger pull of the fighter's weapon: hitscan (one or more pellets) or a grenade.
  fireRifle(f) {
    const gun = f.kit.gun
    if (f.burstLeft > 0) f.burstLeft--
    f.fireCd = gun.burst && f.burstLeft <= 0 ? gun.burstGap : gun.fireInterval
    f.shieldT = 0
    f.mag--
    const spread = this.currentSpread(f)
    f.spread = Math.min(gun.spreadMax, f.spread + gun.spreadPerShot)
    f.reveal = 1.4
    const o = this.eye(f, _w)
    const ox = o.x
    const oy = o.y
    const oz = o.z
    const m = _m
    if (f.isPlayer) {
      this.vm.muzzleCamSpace(m, this.camera.fov)
      this.camera.updateMatrixWorld()
      m.applyMatrix4(this.camera.matrixWorld)
    } else f.soldier.muzzle(m)
    let dir = null
    let hit = null
    const ends = this.online ? [] : null
    if (gun.projectile) {
      dir = dirFromAngles(f.yaw, f.pitch, _v)
      this.launch(f, gun.projectile, f.kit.weapon.id, m.x, m.y, m.z, dir.x, dir.y, dir.z)
    } else {
      for (let n = 0; n < (gun.pellets || 1); n++) {
        const a = Math.random() * Math.PI * 2
        const r = spread * Math.sqrt(Math.random())
        dir = dirFromAngles(f.yaw + Math.cos(a) * r, f.pitch + Math.sin(a) * r, _v)
        hit = this.traceShot(f, ox, oy, oz, dir.x, dir.y, dir.z, gun.range, gun, f.kit.weapon.id)
        ends?.push(hit)
        const tx = hit.x - m.x
        const ty = hit.y - m.y
        const tz = hit.z - m.z
        const tl = Math.hypot(tx, ty, tz)
        if (tl > 0.5) this.fx.tracers.spawn(m.x, m.y, m.z, tx / tl, ty / tl, tz / tl, tl, f.isPlayer ? -1 : f.team)
      }
    }
    if (f.isPlayer && ends?.length) this.sendShot(m, ends, gun.blockDamage, f.kit.weapon.id)
    if (f.isPlayer) {
      this.vm.fire()
      const climb = gun.recoilPitch * (f.ads ? 0.55 : 1) * (f.body.crouched ? 0.75 : 1) * rand(0.85, 1.15)
      f.pitch += climb
      this.recoilAcc += climb * GUNFEEL.recoilRecover
      this.lastShotT = this.time
      f.yaw += (Math.random() - 0.5) * 2 * gun.recoilYaw
      const ak = f.ads ? GUNFEEL.adsKickScale : 1
      this.camKick.v += GUNFEEL.camKick * ak * rand(0.85, 1.15)
      this.camRoll.v += GUNFEEL.camRoll * ak * (Math.random() < 0.5 ? -1 : 1) * rand(0.6, 1.2)
      this.fovKick = Math.min(GUNFEEL.fovPunch * 2.5, this.fovKick + GUNFEEL.fovPunch * (f.ads ? 0.5 : 1))
      this.heat = Math.min(1, this.heat + GUNFEEL.heatPerShot)
      this.effects.addShake(GUNFEEL.shake * ak)
      // Brass casing out to the right.
      _w.set(0.16, -0.12, -0.35).applyMatrix4(this.camera.matrixWorld)
      const rx = Math.cos(f.yaw)
      const rz = -Math.sin(f.yaw)
      this.fx.debris.spawn(_w.x, _w.y, _w.z, rx * rand(2, 3) + f.body.vel.x, rand(2, 3.5), rz * rand(2, 3) + f.body.vel.z, 0.035, 0.85, 0.62, 0.22, 1.4)
      audio.gunshot(null, true, f.mag)
      if (Math.random() < 0.6) audio.casing()
    } else {
      f.soldier.fired()
      audio.gunshot(m, false)
      if (hit) this.nearMiss(f, _w.set(ox, oy, oz), dir, hit)
    }
    this.effects.muzzle(m.x, m.y, m.z, dir.x, dir.y, dir.z, f.isPlayer)
  }

  // An enemy shot that passes close by the player cracks past their ear.
  nearMiss(f, o, dir, hit) {
    const p = this.player
    if (!p?.alive || p.team === f.team || hit.target === p) return
    const e = this.eye(p, _v2)
    const ex = e.x - o.x
    const ey = e.y - o.y
    const ez = e.z - o.z
    const t = ex * dir.x + ey * dir.y + ez * dir.z
    const hl = Math.hypot(hit.x - o.x, hit.y - o.y, hit.z - o.z)
    if (t < 1 || t > hl + 1) return
    const cx = o.x + dir.x * t
    const cy = o.y + dir.y * t
    const cz = o.z + dir.z * t
    const d = Math.hypot(e.x - cx, e.y - cy, e.z - cz)
    if (d > GUNFEEL.whizzDist) return
    audio.whizz(_v2.set(cx, cy, cz), 1 - d / GUNFEEL.whizzDist)
    this.effects.addShake(0.05 * (1 - d / GUNFEEL.whizzDist))
  }

  // Hitscan against enemies, then blocks. Returns the end point.
  // gun: the shooter's gun stats (RIFLE + overrides); tag: the kill-feed weapon id.
  traceShot(f, ox, oy, oz, dx, dy, dz, range, gun = RIFLE, tag = 'rifle') {
    let best = Infinity
    let target = null
    let head = false
    for (const g of this.fighters) {
      if (!g.alive || g === f || g.team === f.team) continue
      const p = g.body.pos
      const h = g.body.height
      const th = rayBox(ox, oy, oz, dx, dy, dz, p.x - 0.22, p.y + h - 0.42, p.z - 0.22, p.x + 0.22, p.y + h + 0.02, p.z + 0.22)
      if (th < best) {
        best = th
        target = g
        head = true
      }
      const tb = rayBox(ox, oy, oz, dx, dy, dz, p.x - 0.33, p.y, p.z - 0.33, p.x + 0.33, p.y + h - 0.42, p.z + 0.33)
      if (tb < best) {
        best = tb
        target = g
        head = false
      }
    }
    const w = this.world.raycast(ox, oy, oz, dx, dy, dz, Math.min(range, best))
    const end = { x: 0, y: 0, z: 0, target: null, block: null }
    if (w.hit && w.dist < best) {
      end.x = w.x
      end.y = w.y
      end.z = w.z
      end.block = [w.i, w.j, w.k]
      const t = w.t
      this.effects.impact(w.x, w.y, w.z, w.nx, w.ny, w.nz, t)
      this.breakOwner = f
      this.world.damage(w.i, w.j, w.k, gun.blockDamage, 'bullet')
      this.breakOwner = null
      return end
    }
    if (target && best < range) {
      end.x = ox + dx * best
      end.y = oy + dy * best
      end.z = oz + dz * best
      const fall = best <= gun.falloffStart ? 1 : Math.max(gun.falloffMin, 1 - (best - gun.falloffStart) / (gun.falloffSpan ?? 90))
      const dmg = gun.damage * fall * (head ? gun.headMult : 1)
      const hl = Math.hypot(dx, dz) || 1
      end.target = target
      this.effects.hitPuff(end.x, end.y, end.z, dx / hl, dz / hl, TEAMS[target.team].color, head)
      audio.flesh(end, head)
      const hpBefore = target.alive ? target.hp : 0
      this.applyDamage(target, dmg, f, dx / hl, dz / hl, head, tag)
      if (f.isPlayer && hpBefore > 0) this.damageNumber(target, end, Math.min(dmg, hpBefore), head, target.remote ? dmg >= hpBefore : !target.alive)
      return end
    }
    end.x = ox + dx * range
    end.y = oy + dy * range
    end.z = oz + dz * range
    return end
  }

  // Floating damage number over the target (stacks while you keep hitting them).
  damageNumber(target, at, dmg, head, kill) {
    _v2.set(at.x, at.y + 0.25, at.z).project(this.camera)
    if (_v2.z > 1) return
    const sx = (_v2.x * 0.5 + 0.5) * window.innerWidth
    const sy = (-_v2.y * 0.5 + 0.5) * window.innerHeight
    this.hud.damageNumber(target.seed, sx, sy, Math.round(dmg), head, kill)
  }

  applyDamage(target, amount, attacker, dx, dz, head, weapon) {
    if (!target.alive || this.state === 'countdown' || this.state === 'matchEnd') return
    if (target.shieldT > 0) return // just respawned
    // Another real player: only damage this player deals counts, and it is sent to them (their
    // client takes the health off and reports the death).
    if (target.remote) {
      if (!attacker?.isPlayer || this.state !== 'live') return
      this.send({ k: 'hit', t: target.netId, d: Math.round(amount * 10) / 10, h: head ? 1 : 0, x: r2(dx), z: r2(dz), w: weapon })
      attacker.stats.damage += Math.min(target.hp, amount)
      target.reveal = Math.max(target.reveal, 2)
      target.soldier?.hit()
      this.hud.hitmarker(head, amount >= target.hp)
      audio.hitmarker(head)
      return
    }
    const dealt = Math.min(target.hp, amount)
    target.hp -= amount
    target.soldier?.hit()
    target.lastHurtT = this.time
    if (attacker && attacker !== target) {
      target.lastAttacker = attacker
      attacker.stats.damage += dealt
      target.reveal = Math.max(target.reveal, 2)
    }
    const kill = target.hp <= 0
    if (target.isPlayer) {
      this.hud.hurt(Math.min(1, 0.25 + amount / 45))
      audio.hurt()
      this.effects.addShake(0.12 + amount / 160)
      if (attacker && attacker !== target) {
        const ax = attacker.body.pos.x - target.body.pos.x
        const az = attacker.body.pos.z - target.body.pos.z
        const fwd = ax * -Math.sin(target.yaw) + az * -Math.cos(target.yaw)
        const right = ax * Math.cos(target.yaw) + az * -Math.sin(target.yaw)
        this.hud.damageFrom(Math.atan2(right, fwd))
      }
    }
    if (attacker?.isPlayer && target !== attacker) {
      this.hud.hitmarker(head, kill)
      audio.hitmarker(head)
    }
    if (kill) this.kill(target, attacker, weapon, head, dx, dz)
  }

  kill(target, attacker, weapon, head, dx, dz) {
    if (!target.alive) return
    // This player went down: the others (and the server's round) hear it from here.
    if (target.isPlayer) this.send({ k: 'die', by: attacker && attacker !== target ? attacker.netId : '', w: weapon, h: head ? 1 : 0, x: r2(dx || 0), z: r2(dz || 0) })
    target.alive = false
    target.hp = 0
    target.deathT = this.time
    if (!this.practice) target.lives = Math.max(0, (target.lives ?? 1) - 1)
    target.stats.deaths++
    if (target.isPlayer && !this.practice) this.bump('deaths')
    const p = target.body.pos
    target.soldier.setVisible(true)
    target.soldier.die(dx, dz, BLAST.has(weapon) ? 9 : 4)
    this.effects.eliminate(p.x, p.y, p.z, TEAMS[target.team].color)
    const by = attacker && attacker !== target ? attacker : null
    if (by) by.stats.kills++
    if (by?.isPlayer && !this.practice) this.bump('kills')
    this.hud.killfeed(by?.name ?? null, by?.team ?? 0, target.name, target.team, weapon === 'fall' && by ? 'rifle' : weapon, head, by?.isPlayer || target.isPlayer)
    if (by?.isPlayer) {
      this.hud.toast(`ELIMINATED ${target.name}`, 'kill')
      audio.killConfirm()
      if (!this.practice) {
        this.addCoins(this.lifePay(COINS.killByLife), 'Elimination')
        this.progress('elims', 1)
      }
    }
    if (target.isPlayer) {
      audio.death()
      this.preview.visible = false
      this.hud.hint('')
      this.camYaw = target.yaw
      this.camPitch = -0.35
      this.killer = by
      this.hud.toast(by ? `Eliminated by ${by.name}` : 'You were eliminated', 'kill')
      if (!this.practice && target.lives > 0) this.hud.toast(`${target.lives} ${target.lives === 1 ? 'life' : 'lives'} left this round`, '')
    }
    if (target.marker) target.marker.visible = false
    if (target.tag) target.tag.visible = false
  }

  nextSpectate() {
    const allies = this.fighters.filter((f) => f.alive && f.team === this.player.team && !f.isPlayer)
    if (!allies.length) {
      this.spectate = null
      return
    }
    const i = allies.indexOf(this.spectate)
    this.spectate = allies[(i + 1) % allies.length]
  }

  // --- TNT --------------------------------------------------------------------------------
  // The player's TNT: lob a bundle with a fuse.
  throwTnt(f, vx, vy, vz) {
    if (f.tnt <= 0 || f.tntCd > 0 || !f.alive) return false
    f.tnt--
    f.tntCd = TNT.cooldown
    const o = this.throwOrigin(f)
    this.launchAt(f, 'tnt', 'tnt', o.x, o.y, o.z, vx, vy, vz)
    if (f.isPlayer && f.kit.utility.id === 'tnt') {
      this.bump('tnt')
      this.progress('tnt', 1)
    }
    return true
  }

  // Where a thrown thing leaves the hand (never inside a wall).
  throwOrigin(f) {
    const o = this.eye(f, new Vector3())
    const fx = -Math.sin(f.yaw)
    const fz = -Math.cos(f.yaw)
    o.x += fx * 0.45 + Math.cos(f.yaw) * 0.15
    o.z += fz * 0.45 - Math.sin(f.yaw) * 0.15
    o.y -= 0.15
    if (this.world.solidAt(o.x, o.y, o.z)) o.set(f.body.pos.x, f.body.pos.y + f.eyeH - 0.1, f.body.pos.z)
    return o
  }

  // Throw a Smoke Canister / C4 the way TNT is thrown (uses the ability / utility charge).
  lob(f, kind, tag) {
    const P = PROJECTILES[kind]
    dirFromAngles(f.yaw, f.pitch, _v)
    const o = this.throwOrigin(f)
    if (kind === 'c4') f.tnt--
    f.tntCd = TNT.cooldown
    this.launchAt(f, kind, tag, o.x, o.y, o.z, _v.x * P.speed + f.body.vel.x * 0.5, _v.y * P.speed + P.up, _v.z * P.speed + f.body.vel.z * 0.5)
    if (f.isPlayer) {
      this.vm.action('throw')
      audio.throwWhoosh()
    }
  }

  fireRocket(f) {
    f.tnt--
    f.tntCd = 0.9
    const o = this.eye(f, new Vector3())
    dirFromAngles(f.yaw, f.pitch, _v)
    o.addScaledVector(_v, 0.6)
    this.launch(f, 'rocket', 'rocket', o.x, o.y - 0.1, o.z, _v.x, _v.y, _v.z)
    if (f.isPlayer) {
      this.vm.action('throw')
      this.effects.addShake(0.25)
    }
    audio.explosion(o, 0.25)
  }

  // Fire a projectile kind along a direction at its own speed.
  launch(f, kind, tag, x, y, z, dx, dy, dz) {
    const P = PROJECTILES[kind]
    this.launchAt(f, kind, tag, x, y, z, dx * P.speed, dy * P.speed + (P.up ?? 0), dz * P.speed)
  }

  projectileMesh(kind) {
    if (kind === 'tnt') {
      const red = new MeshLambertMaterial({ color: '#d72a22', emissive: '#000000' })
      const g = new Group()
      for (const [x, z] of [[-0.07, 0.04], [0.07, 0.04], [0, -0.08]]) {
        const s = new Mesh(this.tntGeo, red)
        s.position.set(x, 0, z)
        s.castShadow = true
        g.add(s)
      }
      g.add(new Mesh(this.tapeGeo, this.tapeMat))
      return { mesh: g, red }
    }
    const model = { c4: 'c4', smoke: 'smoke', rocket: 'rocket', grenade: 'grenade', cannonball: 'cannon' }[kind]
    if (kind === 'grenade' || kind === 'cannonball') {
      const red = new MeshLambertMaterial({ color: kind === 'grenade' ? '#3b4a2a' : '#1d2026', emissive: '#000000' })
      const m = new Mesh(new BoxGeometry(1, 1, 1), red)
      m.scale.setScalar(kind === 'grenade' ? 0.16 : 0.34)
      return { mesh: m, red }
    }
    const size = { c4: 0.32, smoke: 0.3, rocket: 0.55 }[kind] ?? 0.3
    return { mesh: fitItem(solidItem(model), model, size), red: null }
  }

  launchAt(f, kind, tag, x, y, z, vx, vy, vz) {
    const P = PROJECTILES[kind]
    if (f.isPlayer) this.send({ k: 'proj', kind, tag, p: [r2(x), r2(y), r2(z)], v: [r2(vx), r2(vy), r2(vz)] })
    const { mesh, red } = this.projectileMesh(kind)
    mesh.position.set(x, y, z)
    this.scene.add(mesh)
    const t = {
      kind, tag, P, mesh, red, x, y, z, vx, vy, vz, fuse: P.fuse, owner: f, rest: false, stuck: false,
      sound: kind === 'tnt' || kind === 'c4' ? audio.fuse({ x, y, z }) : null,
      wx: P.gravity ? rand(-8, 8) : 0, wz: P.gravity ? rand(-8, 8) : 0,
    }
    if (kind === 'rocket') mesh.lookAt(x + vx, y + vy, z + vz)
    this.tnts.push(t)
    f.reveal = Math.max(f.reveal, 1)
    return t
  }

  hasStuckC4(f) {
    return this.tnts.some((t) => t.kind === 'c4' && t.owner === f)
  }

  detonate(f) {
    for (const t of this.tnts) if (t.kind === 'c4' && t.owner === f) t.fuse = Math.min(t.fuse, 0.05)
    if (!f.isPlayer) return
    this.send({ k: 'det' })
    audio.ui('click')
  }

  updateTnts(dt) {
    const w = this.world
    for (let n = this.tnts.length - 1; n >= 0; n--) {
      const t = this.tnts[n]
      const P = t.P
      t.fuse -= dt
      t.age = (t.age ?? 0) + dt
      let boom = false
      if (!t.rest && !t.stuck) {
        t.vy -= P.gravity * dt
        const r = 0.16
        let hitWall = false
        const nx = t.x + t.vx * dt
        if (w.solidAt(nx + Math.sign(t.vx) * r, t.y, t.z)) {
          hitWall = true
          if (Math.abs(t.vx) > 2 && !P.impact) audio.bounce(t)
          t.vx *= -0.35
        } else t.x = nx
        const nz = t.z + t.vz * dt
        if (w.solidAt(t.x, t.y, nz + Math.sign(t.vz) * r)) {
          hitWall = true
          if (Math.abs(t.vz) > 2 && !P.impact) audio.bounce(t)
          t.vz *= -0.35
        } else t.z = nz
        const ny = t.y + t.vy * dt
        if (w.solidAt(t.x, ny - r, t.z)) {
          hitWall = true
          if (t.vy < -3 && !P.impact) audio.bounce(t)
          t.y = Math.floor((ny - r) / S) * S + S + r
          t.vy = t.vy < -3 ? -t.vy * 0.35 : 0
          t.vx *= 0.7
          t.vz *= 0.7
          t.wx *= 0.6
          t.wz *= 0.6
          if (Math.abs(t.vx) + Math.abs(t.vz) + Math.abs(t.vy) < 0.4) t.rest = true
        } else if (w.solidAt(t.x, ny + r, t.z) && t.vy > 0) {
          hitWall = true
          t.vy = 0
        } else t.y = ny
        // Impact rounds arm after a short flight (no going off in the barrel).
        if (hitWall && P.impact && t.age > 0.12) boom = true
        if (hitWall && P.sticky) {
          t.stuck = true
          audio.bounce(t)
        }
        // Impact rounds also go off on a body.
        if (P.impact && !boom) {
          for (const g of this.fighters) {
            if (!g.alive || g.team === t.owner.team) continue
            const p = g.body.pos
            if (Math.abs(t.x - p.x) < 0.45 && Math.abs(t.z - p.z) < 0.45 && t.y > p.y - 0.1 && t.y < p.y + g.body.height + 0.1) boom = true
          }
        }
        if (P.gravity) {
          t.mesh.rotation.x += t.wx * dt
          t.mesh.rotation.z += t.wz * dt
        }
        if (P.trail) this.effects.trail(t.x, t.y, t.z)
      } else if (t.rest && !t.stuck && !w.solidAt(t.x, t.y - 0.25, t.z)) t.rest = false
      t.mesh.position.set(t.x, t.y, t.z)
      if (t.red && (t.kind === 'tnt')) {
        const blink = t.fuse < 0.8 ? 18 : 7
        const on = Math.sin(t.fuse * blink) > 0
        t.red.emissive.setRGB(on ? 0.9 : 0, on ? 0.7 : 0, on ? 0.6 : 0)
      }
      if (t.kind === 'tnt') this.effects.tntSpark(t.x, t.y + 0.25, t.z)
      t.sound?.setPos(t)
      if (boom || t.fuse <= 0 || t.y < -20) {
        this.tnts.splice(n, 1)
        this.disposeTnt(t)
        if (t.y > -20) {
          if (P.smoke) this.smokes.push({ x: t.x, y: t.y, z: t.z, t: SMOKE.life, puff: 0 })
          else this.explode(t)
        }
      }
    }
  }

  disposeTnt(t) {
    this.scene.remove(t.mesh)
    t.red?.dispose()
    t.sound?.stop()
  }

  explode(t) {
    const { x, y, z } = t
    const P = t.P ?? PROJECTILES.tnt
    this.breakOwner = t.owner
    this.world.explode(x, y, z, P.radius, P.blockPower, 'tnt')
    this.breakOwner = null
    this.effects.explosion(x, y, z)
    for (const f of this.fighters) {
      if (!f.alive) continue
      const p = f.body.pos
      const dx = p.x - x
      const dy = p.y + 0.9 - y
      const dz = p.z - z
      const d = Math.hypot(dx, dy, dz)
      if (d > P.damageRadius) continue
      const k = 1 - d / P.damageRadius
      const hl = Math.hypot(dx, dz) || 1
      if (!f.remote) f.body.impulse((dx / hl) * P.knockback * k, 4 + 6 * k, (dz / hl) * P.knockback * k)
      if (f.team === t.owner.team && f !== t.owner) continue // no friendly fire
      let dmg = P.damage * Math.pow(k, 1.2)
      if (f === t.owner) dmg *= 0.5
      this.applyDamage(f, dmg, t.owner, dx / hl, dz / hl, false, t.tag ?? 'tnt')
    }
    for (const o of this.tnts) {
      if (!o.P.smoke && Math.hypot(o.x - x, o.y - y, o.z - z) < P.radius + 1) o.fuse = Math.min(o.fuse, 0.12)
    }
    // Blasts wreck deployables nearby.
    for (const d of this.deploys) if (d.owner.team !== t.owner.team && Math.hypot(d.x - x, d.z - z) < P.radius + 0.6) d.life = Math.min(d.life, 0)
  }

  // --- Brick walls -------------------------------------------------------------------------
  // Plan a wall where f is aiming: { cells, valid, cx, cy, cz, sx, sz }.
  // shape: { w, h, d (voxels), block } from the ability.
  planWall(f, shape) {
    const o = this.eye(f, _w)
    const d = dirFromAngles(f.yaw, f.pitch, _v)
    return this.planWallAt(o.x, o.y, o.z, d.x, d.y, d.z, f.yaw, BRICKS.range, shape)
  }

  // The ground cell under where f aims (within reach), or null.
  aimGround(f, range) {
    const o = this.eye(f, _w)
    const d = dirFromAngles(f.yaw, f.pitch, _v)
    const w = this.world
    const h = w.raycast(o.x, o.y, o.z, d.x, d.y, d.z, range, SOLID)
    if (!h.hit || h.ny < 0) return null
    const i = Math.floor((h.x + h.nx * 0.25) / S)
    let j = Math.floor((h.y + h.ny * 0.25) / S)
    const k = Math.floor((h.z + h.nz * 0.25) / S)
    let n = 0
    while (n < 8 && !SOLID[w.get(i, j - 1, k)]) {
      j--
      n++
    }
    return n >= 8 ? null : { i, j, k, ox: o.x, oz: o.z }
  }

  // Sapling: a trunk and a leafy canopy that grow from the aimed ground cell.
  planTree(f) {
    const g = this.aimGround(f, BRICKS.range)
    if (!g) return null
    const { i, j, k } = g
    const cells = []
    const w = this.world
    const add = (ci, cj, ck, row, type) => {
      if (w.get(ci, cj, ck) === 0) cells.push([ci, cj, ck, row, type])
    }
    for (let r = 0; r < 6; r++) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) add(i + a, j + r, k + b, r, B.LOGW)
    for (let r = 4; r < 9; r++) {
      const rad = r < 7 ? 3 : r < 8 ? 2 : 1
      for (let a = -rad + 1; a <= rad; a++) for (let b = -rad + 1; b <= rad; b++) add(i + a, j + r, k + b, r, B.LEAF)
    }
    return this.planBox(cells, g.ox, g.oz, 9)
  }

  // Rainbow Bridge: a flat span from the player's feet out along where they face.
  planBridge(f) {
    const a = f.kit.ability
    const p = f.body.pos
    const fx = -Math.sin(f.yaw)
    const fz = -Math.cos(f.yaw)
    const alongX = Math.abs(fx) > Math.abs(fz)
    const dx = alongX ? Math.sign(fx) : 0
    const dz = alongX ? 0 : Math.sign(fz)
    const j = Math.floor((p.y - 0.05) / S) - 1
    const i0 = Math.floor(p.x / S)
    const k0 = Math.floor(p.z / S)
    const cells = []
    const half = a.width / 2
    const n = Math.round(a.length / S)
    let air = 0
    for (let s = 1; s <= n; s++) {
      const type = B[BRIDGE_COLORS[Math.floor(((s - 1) / n) * BRIDGE_COLORS.length)]]
      for (let q = -half; q < half; q++) {
        const ci = i0 + dx * s + (alongX ? 0 : q)
        const ck = k0 + dz * s + (alongX ? q : 0)
        if (this.world.get(ci, j, ck) === 0) {
          air++
          cells.push([ci, j, ck, s, type])
        }
      }
    }
    const plan = this.planBox(cells, p.x, p.z, n + 1, true)
    if (plan) plan.valid = air >= a.width * 6
    return plan
  }

  // Bounds + validity for a list of cells [i, j, k, row, type].
  planBox(cells, ox, oz, rows, allowNear = false) {
    if (!cells.length) return null
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
    for (const [i, j, k] of cells) {
      minX = Math.min(minX, i * S); maxX = Math.max(maxX, (i + 1) * S)
      minY = Math.min(minY, j * S); maxY = Math.max(maxY, (j + 1) * S)
      minZ = Math.min(minZ, k * S); maxZ = Math.max(maxZ, (k + 1) * S)
    }
    let valid = true
    if (!allowNear && Math.hypot((minX + maxX) / 2 - ox, (minZ + maxZ) / 2 - oz) < 1.1) valid = false
    return { cells, valid, rows, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, cz: (minZ + maxZ) / 2, sx: maxX - minX, sy: maxY - minY, sz: maxZ - minZ }
  }

  // Turret / Cannon: a 1 m footprint on the aimed ground.
  planDeploy(f) {
    const g = this.aimGround(f, DEPLOY.reach)
    if (!g) return null
    const x = (g.i + 0.5) * S
    const z = (g.k + 0.5) * S
    const y = g.j * S
    const valid = !this.world.boxSolid(x - 0.45, y + 0.05, z - 0.45, x + 0.45, y + 1.2, z + 0.45) && Math.hypot(x - g.ox, z - g.oz) > 0.9
    return { cells: [], valid, x, y, z, cx: x, cy: y + 0.6, cz: z, sx: 1, sy: 1.2, sz: 1 }
  }

  planWallAt(ox, oy, oz, dx, dy, dz, yaw, range = BRICKS.range, shape = null) {
    const W = shape?.w ?? BRICKS.width
    const H = shape?.h ?? BRICKS.height
    const D = shape?.d ?? 1
    const type = B[shape?.block ?? 'BRICK']
    const w = this.world
    const h = w.raycast(ox, oy, oz, dx, dy, dz, range, SOLID)
    if (!h.hit || h.ny < 0) return null
    const px = h.x + h.nx * 0.25
    const py = h.y + h.ny * 0.25
    const pz = h.z + h.nz * 0.25
    let i = Math.floor(px / S)
    let j = Math.floor(py / S)
    let k = Math.floor(pz / S)
    // Settle onto the ground under the aim point.
    let n = 0
    while (n < 8 && !SOLID[w.get(i, j - 1, k)]) {
      j--
      n++
    }
    if (n >= 8) return null
    const fx = -Math.sin(yaw)
    const fz = -Math.cos(yaw)
    const alongX = Math.abs(fz) >= Math.abs(fx) // facing mostly along Z: wall spans X
    const cells = []
    let free = 0
    const half = W / 2
    for (let r = 0; r < H; r++) {
      for (let s = -half; s < half; s++) {
        for (let q = 0; q < D; q++) {
          const ci = alongX ? i + s : i + q
          const ck = alongX ? k + q : k + s
          const cj = j + r
          if (w.get(ci, cj, ck) === 0) {
            free++
            cells.push([ci, cj, ck, r, type])
          }
        }
      }
    }
    const minX = (alongX ? i - half : i) * S
    const maxX = (alongX ? i + half : i + D) * S
    const minZ = (alongX ? k : k - half) * S
    const maxZ = (alongX ? k + D : k + half) * S
    const minY = j * S
    const maxY = (j + H) * S
    let valid = free >= W * H * D * 0.6
    const dist = Math.hypot((minX + maxX) / 2 - ox, (minZ + maxZ) / 2 - oz)
    if (dist < 1.1) valid = false
    for (const g of this.fighters) {
      if (!g.alive) continue
      const p = g.body.pos
      if (p.x + 0.3 > minX && p.x - 0.3 < maxX && p.z + 0.3 > minZ && p.z - 0.3 < maxZ && p.y < maxY && p.y + g.body.height > minY) valid = false
    }
    return { cells, valid, rows: H, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, cz: (minZ + maxZ) / 2, sx: maxX - minX, sy: maxY - minY, sz: maxZ - minZ }
  }

  showPreview(plan) {
    const p = this.preview
    if (!plan) {
      p.visible = false
      return
    }
    p.visible = true
    p.position.set(plan.cx, plan.cy, plan.cz)
    p.scale.set(plan.sx + 0.02, plan.sy + 0.02, plan.sz + 0.02)
    p.material.color.set(plan.valid ? 0xffd23f : 0xff4040)
    p.material.opacity = 0.3 + Math.sin(this.time * 8) * 0.08
  }

  placeWall(f, plan) {
    if (f.bricks <= 0 || !plan?.valid) return false
    f.bricks--
    const a = f.kit.ability
    const rows = plan.rows ?? BRICKS.height
    const step = (a.use === 'bridge' ? 0.9 : BRICKS.buildTime) / rows
    this.walls.push({ cells: plan.cells, t: 0, done: 0, rows, step, cx: plan.cx, cy: plan.cy, cz: plan.cz, life: a.life ?? 0 })
    if (f.isPlayer) this.send({ k: 'wall', c: plan.cells, r: rows, s: step, l: a.life ?? 0, x: r2(plan.cx), y: r2(plan.cy), z: r2(plan.cz) })
    if (f.isPlayer) {
      this.vm.action('place')
      if (a.id === 'brickwall') {
        this.bump('walls')
        this.progress('walls', 1)
      }
      if (f.bricks <= 0) this.selectSlot(f, 0)
    }
    return true
  }

  // --- Turrets + cannons ------------------------------------------------------------------------------
  // yaw: the way it faces (another player's deploy says so; this player's faces where they look).
  deploy(f, kind, plan, yaw = f.yaw) {
    f.tnt--
    if (f.isPlayer) this.send({ k: 'dep', kind, x: r2(plan.x), y: r2(plan.y), z: r2(plan.z), yaw: r2(yaw) })
    const D = DEPLOY[kind]
    const size = kind === 'turret' ? 1.25 : 1.7
    const holder = new Group()
    const model = fitItem(solidItem(kind), kind, size)
    model.position.y = size * (kind === 'turret' ? 0.42 : 0.3)
    holder.add(model)
    holder.position.set(plan.x, plan.y, plan.z)
    holder.rotation.y = yaw
    this.scene.add(holder)
    // A remote player's turret / cannon only stands here: its shots come from its owner's client.
    this.deploys.push({ kind, owner: f, x: plan.x, y: plan.y, z: plan.z, yaw, life: D.life, cd: 0.6, mesh: holder, remote: f.remote })
    if (f.isPlayer) this.vm.action('place')
    audio.brickPop({ x: plan.x, y: plan.y, z: plan.z }, 0)
  }

  updateDeploys(dt) {
    for (let n = this.deploys.length - 1; n >= 0; n--) {
      const d = this.deploys[n]
      const D = DEPLOY[d.kind]
      d.life -= dt
      // Gone when it runs out, its owner leaves or the floor under it breaks.
      if (d.life <= 0 || !this.world.solidAt(d.x, d.y - 0.2, d.z)) {
        this.effects.hitPuff(d.x, d.y + 0.5, d.z, 0, 0, '#9aa4b2', false)
        this.scene.remove(d.mesh)
        this.deploys.splice(n, 1)
        continue
      }
      if (d.remote) continue
      const hy = d.y + (d.kind === 'turret' ? 0.85 : 0.55)
      let best = null
      let bestD = D.range
      for (const g of this.fighters) {
        if (!g.alive || g.team === d.owner.team) continue
        const p = g.body.pos
        const dist = Math.hypot(p.x - d.x, p.y + 1 - hy, p.z - d.z)
        if (dist > bestD) continue
        _v.set(p.x - d.x, p.y + 1.1 - hy, p.z - d.z).normalize()
        const h = this.world.raycast(d.x, hy, d.z, _v.x, _v.y, _v.z, dist)
        if (d.kind === 'turret' && h.hit && h.dist < dist - 0.4) continue
        best = g
        bestD = dist
      }
      if (best) {
        const want = Math.atan2(-(best.body.pos.x - d.x), -(best.body.pos.z - d.z))
        d.yaw += angDiff(want, d.yaw) * Math.min(1, dt * 6)
        d.mesh.rotation.y = d.yaw
      }
      d.cd -= dt
      if (!best || d.cd > 0 || !d.owner) continue
      d.cd = D.every
      const p = best.body.pos
      if (d.kind === 'turret') {
        _v.set(p.x - d.x, p.y + 1.1 - hy, p.z - d.z).normalize()
        const a = Math.random() * Math.PI * 2
        _v.x += Math.cos(a) * D.spread
        _v.y += Math.sin(a) * D.spread
        _v.normalize()
        const gun = { ...RIFLE, damage: D.damage, blockDamage: D.blockDamage, falloffStart: D.range }
        const hit = this.traceShot(d.owner, d.x, hy, d.z, _v.x, _v.y, _v.z, D.range, gun, 'turret')
        if (d.owner.isPlayer) this.sendShot(_w.set(d.x, hy, d.z), [hit], D.blockDamage, 'turret')
        const tl = Math.hypot(hit.x - d.x, hit.y - hy, hit.z - d.z)
        this.fx.tracers.spawn(d.x, hy, d.z, (hit.x - d.x) / tl, (hit.y - hy) / tl, (hit.z - d.z) / tl, tl, d.owner.team)
        audio.throwWhoosh()
      } else {
        // Lob a cannonball on an arc that lands on the target.
        const P = PROJECTILES.cannonball
        const dx = p.x - d.x
        const dz = p.z - d.z
        const R = Math.hypot(dx, dz)
        const T = Math.max(0.6, Math.min(2.2, R / P.speed))
        const vy = (p.y + 0.8 - hy + 0.5 * P.gravity * T * T) / T
        this.launchAt(d.owner, 'cannonball', 'cannon', d.x, hy, d.z, dx / T, vy, dz / T)
        this.effects.muzzle(d.x, hy, d.z, dx / R, 0.3, dz / R, false)
        audio.explosion({ x: d.x, y: hy, z: d.z }, 0.35)
        this.effects.addShake(0.08, d.x, hy, d.z)
      }
    }
  }

  // --- Smoke + timed blocks ---------------------------------------------------------------------------
  updateSmokes(dt) {
    for (let n = this.smokes.length - 1; n >= 0; n--) {
      const c = this.smokes[n]
      c.t -= dt
      c.puff -= dt
      const grow = Math.min(1, (SMOKE.life - c.t) / 0.8)
      while (c.puff <= 0 && c.t > 1) {
        c.puff += SMOKE.puffEvery
        this.effects.smokeCloud(c.x, c.y, c.z, SMOKE.radius * grow)
      }
      if (c.t <= 0) this.smokes.splice(n, 1)
    }
    for (let n = this.timed.length - 1; n >= 0; n--) {
      const tb = this.timed[n]
      tb.t -= dt
      if (tb.t > 0) continue
      for (const [i, j, k, , type] of tb.cells) if (this.world.get(i, j, k) === type) this.world.remove(i, j, k)
      this.timed.splice(n, 1)
    }
  }

  updateWalls(dt) {
    for (let n = this.walls.length - 1; n >= 0; n--) {
      const wl = this.walls[n]
      wl.t += dt
      const due = Math.min(wl.rows, Math.floor(wl.t / wl.step) + 1)
      while (wl.done < due) {
        const row = wl.done++
        for (const [i, j, k, r, type] of wl.cells) {
          if (r !== row) continue
          // Never brick someone in.
          let blocked = false
          for (const g of this.fighters) {
            if (!g.alive) continue
            const p = g.body.pos
            if (p.x + 0.3 > i * S && p.x - 0.3 < (i + 1) * S && p.z + 0.3 > k * S && p.z - 0.3 < (k + 1) * S && p.y < (j + 1) * S && p.y + g.body.height > j * S) blocked = true
          }
          if (!blocked && this.world.place(i, j, k, type ?? B.BRICK)) {
            if (Math.random() < 0.35) this.effects.brickSparkle((i + 0.5) * S, (j + 1) * S, (k + 0.5) * S)
          }
        }
        audio.brickPop({ x: wl.cx, y: wl.cy, z: wl.cz }, row)
      }
      if (wl.done >= wl.rows) {
        if (wl.life) this.timed.push({ cells: wl.cells, t: wl.life })
        this.walls.splice(n, 1)
      }
    }
  }

  // --- Falling pieces -------------------------------------------------------------------------
  pieceLanded(p) {
    const drop = p.drop
    this.effects.pieceLanded(p, drop)
    const n = p.voxels.length
    // Crush anyone underneath.
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    let minY = Infinity
    for (const v of p.voxels) {
      minX = Math.min(minX, v.i * S)
      maxX = Math.max(maxX, (v.i + 1) * S)
      minZ = Math.min(minZ, v.k * S)
      maxZ = Math.max(maxZ, (v.k + 1) * S)
      minY = Math.min(minY, v.j * S + drop)
    }
    for (const f of this.fighters) {
      if (!f.alive) continue
      const q = f.body.pos
      if (q.x > minX - 0.3 && q.x < maxX + 0.3 && q.z > minZ - 0.3 && q.z < maxZ + 0.3 && q.y < minY + 2 && q.y > minY - 2.5) {
        this.applyDamage(f, Math.min(110, 25 + n * 0.6), null, 0, 0, false, 'block')
      }
    }
    // The impact chews into whatever it hit.
    const r = Math.min(2.4, 0.7 + n / 160)
    this.world.explode(p.cx, minY, p.cz, r, 55 + Math.min(120, n * 0.5), 'tnt')
  }

  // --- Camera ---------------------------------------------------------------------------------
  updateCamera(dt) {
    const cam = this.camera
    const f = this.player
    let fovTarget = CAMERA.fov
    if (f.alive) {
      this.eye(f, _w)
      cam.position.copy(_w)
      spring(this.camKick, 0, 300, 24, dt)
      spring(this.camRoll, 0, 220, 18, dt)
      this.fovKick *= Math.max(0, 1 - dt * 14)
      cam.rotation.set(f.pitch + this.camKick.x, f.yaw, this.camRoll.x, 'YXZ')
      if (f.ads) fovTarget = f.kit.gun.adsFov
      else if (f.sprinting) fovTarget = CAMERA.fov + 6
      const v = f.body.vel
      const strafe = v.x * Math.cos(f.yaw) - v.z * Math.sin(f.yaw)
      this.vm.update(dt, { speed: Math.hypot(v.x, v.z), grounded: f.body.grounded, lookDX: this.lookDX, lookDY: this.lookDY, ads: f.ads, sprint: f.sprinting, strafe, vy: v.y })
      // A scoped gun hides its model once fully aimed in: the HUD scope takes over.
      this.scoped = f.ads && !!f.kit.gun.scope && this.vm.ads > 0.85
      this.vm.rig.visible = !this.scoped
      this.barrelSmoke(dt, f)
    } else {
      this.vm.rig.visible = false
      this.scoped = false
      if (this.spectate && !this.spectate.alive) this.spectate = null
      const respawning = !this.practice && f.lives > 0 && this.state === 'live'
      if (respawning) this.spectate = null
      else if (!this.spectate && this.time - f.deathT > 2.2) this.nextSpectate()
      const t = this.spectate
      let px
      let py
      let pz
      if (t) {
        px = t.body.pos.x
        py = t.body.pos.y + 1.6
        pz = t.body.pos.z
        this.camYaw += angDiff(t.yaw, this.camYaw) * Math.min(1, dt * 3)
        this.hud.spectating(t.name)
      } else {
        px = f.body.pos.x
        py = f.body.pos.y + 1.2
        pz = f.body.pos.z
        if (this.killer?.alive) {
          const k = this.killer.body.pos
          const want = Math.atan2(-(k.x - px), -(k.z - pz))
          this.camYaw += angDiff(want, this.camYaw) * Math.min(1, dt * 2.5)
        }
        if (respawning) this.hud.status(`Redeploying in ${Math.max(1, Math.ceil(MATCH.respawn - (this.time - f.deathT)))}...`)
        else this.hud.spectating(null)
      }
      // Orbit behind the target, pulled in by walls.
      const back = dirFromAngles(this.camYaw, this.camPitch, _v).negate()
      const dist = t ? 3.4 : 4.5
      const h = this.world.raycast(px, py, pz, back.x, back.y, back.z, dist, SOLID)
      const d = h.hit ? Math.max(0.4, h.dist - 0.3) : dist
      cam.position.set(px + back.x * d, py + back.y * d + 0.3, pz + back.z * d)
      cam.rotation.set(this.camPitch, this.camYaw, 0, 'YXZ')
    }
    this.fov += (fovTarget - this.fov) * Math.min(1, dt * 12)
    const fov = this.fov + (f.alive ? this.fovKick : 0)
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    this.applyShake(dt)
    audio.setListener(cam.position.x, cam.position.y, cam.position.z, cam.rotation.y)
    this.effects.listener.x = cam.position.x
    this.effects.listener.y = cam.position.y
    this.effects.listener.z = cam.position.z
  }

  // After a long burst the barrel smokes for a moment.
  barrelSmoke(dt, f) {
    this.heat = Math.max(0, this.heat - dt * GUNFEEL.heatDecay)
    if (f.slot !== 0 || this.heat < GUNFEEL.smokeFrom || this.time - this.lastShotT < 0.15) return
    this.smokeT -= dt
    if (this.smokeT > 0) return
    this.smokeT = 0.05
    const m = this.vm.muzzleCamSpace(_m, this.camera.fov)
    this.camera.updateMatrixWorld()
    m.applyMatrix4(this.camera.matrixWorld)
    this.effects.barrelSmoke(m.x, m.y, m.z, this.heat)
  }

  applyShake(dt) {
    const e = this.effects
    if (e.shake > 0.001) {
      const s = e.shake * e.shake
      this.camera.rotation.x += (Math.random() - 0.5) * s * 0.06
      this.camera.rotation.y += (Math.random() - 0.5) * s * 0.06
      this.camera.rotation.z += (Math.random() - 0.5) * s * 0.04
      e.shake = Math.max(0, e.shake - dt * 2.6)
    }
  }

  updateHud(dt) {
    const f = this.player
    this.hud.update(dt)
    this.hud.setHealth(f.hp, MAX_HP)
    this.hudT -= dt
    if (this.hudT <= 0) {
      this.hudT = 0.08
      const kit = f.kit
      const name = f.slot === 0 ? kit.weapon.name : f.slot === 1 ? kit.ability.name : kit.utility.name
      this.hud.setItems(f.slot, name, f.mag, kit.gun.magSize, f.bricks, f.tnt, f.reloadT > 0 ? f.reloadT / kit.gun.reloadTime : 0)
      this.hud.setRoster(this.fighters.map((x) => ({ team: x.team, seed: x.seed, alive: x.alive })))
      this.hud.missions(this.missions)
    }
    // Crosshair gap follows the real spread (pixels at this FOV).
    const spread = f.alive ? this.currentSpread(f) : 0
    const px = (Math.tan(spread) / Math.tan((this.camera.fov * Math.PI) / 360)) * (window.innerHeight / 2)
    this.hud.setCrosshair(4 + px, f.alive && f.slot === 0 && !f.ads && !f.sprinting)
    this.hud.setScope?.(!!this.scoped)
    this.hud.setAds(f.alive && !this.scoped ? this.vm.ads : 0, f.alive && f.slot === 0 && f.mag > 0 && f.mag <= GUNFEEL.lowAmmo && f.reloadT <= 0)
  }
}
