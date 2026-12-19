// All sound is synthesised with WebAudio (no files): gunshots, impacts per
// material, block breaks, explosions, TNT fuse hiss, brick pops, reloads,
// footsteps, hit/kill feedback, UI, and a step-sequenced music track with a
// calm menu layer and a driving battle layer. Positional sounds are panned and
// muffled by distance from the listener.
import { AUDIO, GUNFEEL } from './config.js'

let ctx = null
let master = null
let sfxBus = null
let musicBus = null
let comp = null
let noiseBuf = null
let reverbIn = null // shared arena reverb send (gunshots, impacts, explosions)
const listener = { x: 0, y: 0, z: 0, rx: 1, rz: 0 } // position + right vector
const vol = { master: AUDIO.master, sfx: AUDIO.sfx, music: AUDIO.music }
let budget = 0 // sounds started this frame window (caps bursts)
let budgetT = 0

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    ctx = new AC({ latencyHint: 'interactive' })
    comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 4
    comp.attack.value = 0.003
    comp.release.value = 0.2
    master = ctx.createGain()
    master.gain.value = vol.master
    sfxBus = ctx.createGain()
    sfxBus.gain.value = vol.sfx
    musicBus = ctx.createGain()
    musicBus.gain.value = vol.music
    sfxBus.connect(comp)
    musicBus.connect(comp)
    comp.connect(master)
    master.connect(ctx.destination)
    const len = ctx.sampleRate * 2
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    // Short, bright yard reverb: a stereo noise impulse with an early slap and an exponential tail.
    const conv = ctx.createConvolver()
    const irLen = Math.floor(ctx.sampleRate * 1.4)
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c)
      for (let i = 0; i < irLen; i++) {
        const tt = i / ctx.sampleRate
        const slap = tt > 0.07 && tt < 0.085 ? 0.6 : 0
        ch[i] = (Math.random() * 2 - 1) * (Math.exp(-tt * 4.2) * 0.5 + slap * Math.exp(-tt * 10))
      }
    }
    conv.buffer = ir
    const wetLp = ctx.createBiquadFilter()
    wetLp.type = 'lowpass'
    wetLp.frequency.value = 4200
    const wet = ctx.createGain()
    wet.gain.value = 0.32
    reverbIn = ctx.createGain()
    reverbIn.connect(conv)
    conv.connect(wetLp)
    wetLp.connect(wet)
    wet.connect(sfxBus)
    startMusicClock()
  }
  if (ctx.state === 'suspended') ctx.resume()
}

export function setVolume(kind, v) {
  vol[kind] = v
  if (!ctx) return
  const node = kind === 'master' ? master : kind === 'sfx' ? sfxBus : musicBus
  node.gain.setTargetAtTime(v, ctx.currentTime, 0.05)
}
export const getVolume = (kind) => vol[kind]
// Silence everything (a portal ad break is playing) without touching the saved volumes.
let muted = false
export function setMuted(on) {
  muted = !!on
  if (master) master.gain.setTargetAtTime(muted ? 0 : vol.master, ctx.currentTime, 0.03)
}

export function setListener(x, y, z, yaw) {
  listener.x = x
  listener.y = y
  listener.z = z
  listener.rx = Math.cos(yaw)
  listener.rz = -Math.sin(yaw)
}

// --- Building blocks -----------------------------------------------------------
const rnd = (a, b) => a + Math.random() * (b - a)

// A chain end: gain -> (lowpass by distance) -> panner -> sfx bus (+ reverb send). Returns the input node.
function out(gain, pos, maxDist = 120, send = 0) {
  if (!ctx) return null
  let g = gain
  let lp = 22000
  let pan = 0
  if (pos) {
    const dx = pos.x - listener.x
    const dy = pos.y - listener.y
    const dz = pos.z - listener.z
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (d > maxDist) return null
    g *= 1 / (1 + d * 0.07)
    lp = 20000 / (1 + d * 0.12)
    pan = d > 0.5 ? Math.max(-0.85, Math.min(0.85, (dx * listener.rx + dz * listener.rz) / d)) : 0
  }
  if (g < 0.004) return null
  const gn = ctx.createGain()
  gn.gain.value = g
  let node = gn
  if (lp < 18000) {
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = Math.max(400, lp)
    gn.connect(f)
    node = f
  }
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner()
    p.pan.value = pan
    node.connect(p)
    node = p
  }
  node.connect(sfxBus)
  if (send > 0 && reverbIn) {
    const sg = ctx.createGain()
    // Far sounds are mostly reverb.
    sg.gain.value = send * (pos ? 1.6 : 1)
    node.connect(sg)
    sg.connect(reverbIn)
  }
  return gn
}

function allow(cost = 1) {
  if (!ctx) return false
  const now = ctx.currentTime
  if (now - budgetT > 0.05) {
    budgetT = now
    budget = 0
  }
  budget += cost
  return budget < 14
}

function noise(dest, t, dur, { type = 'bandpass', freq = 1000, q = 1, gain = 1, attack = 0.002, sweepTo = 0, rate = 1 } = {}) {
  const src = ctx.createBufferSource()
  src.buffer = noiseBuf
  src.playbackRate.value = rate
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.setValueAtTime(freq, t)
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur)
  f.Q.value = q
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(gain, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(f)
  f.connect(g)
  g.connect(dest)
  src.start(t, Math.random() * 1.5)
  src.stop(t + dur + 0.02)
}

function tone(dest, t, dur, { type = 'sine', freq = 440, to = 0, gain = 0.5, attack = 0.002 } = {}) {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(gain, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g)
  g.connect(dest)
  o.start(t)
  o.stop(t + dur + 0.02)
}

// --- Weapons ---------------------------------------------------------------------------
// own: the player's rifle, layered: transient snap, supersonic crack, chest-thump
// sub, mid boom, the bolt cycling, and a tail into the arena reverb.
// ammoLeft (own only): the last rounds of a mag add a rising ping, the very last a bright ring.
export function gunshot(pos, own = false, ammoLeft = 99) {
  if (!allow(own ? 0.5 : 1)) return
  const d = out(own ? 0.85 : 0.85, pos, 160, own ? 0.35 : 0.5)
  if (!d) return
  const t = ctx.currentTime
  const p = rnd(0.93, 1.07)
  if (own) {
    noise(d, t, 0.014, { type: 'highpass', freq: 5200, gain: 1.1, attack: 0.0005 }) // snap
    noise(d, t, 0.075, { type: 'bandpass', freq: 3000 * p, q: 0.8, gain: 0.95, sweepTo: 1300 }) // crack
    noise(d, t, 0.26, { type: 'lowpass', freq: 2000 * p, sweepTo: 170, gain: 1.0 }) // boom
    tone(d, t, 0.17, { type: 'sine', freq: 120 * p, to: 36, gain: 1.15 }) // sub thump
    tone(d, t, 0.06, { type: 'triangle', freq: 240 * p, to: 75, gain: 0.45 })
    // Bolt cycling: a metallic clack a beat after the shot.
    tone(d, t + 0.032, 0.022, { type: 'square', freq: 2500 * p, to: 1500, gain: 0.07 })
    noise(d, t + 0.032, 0.03, { type: 'bandpass', freq: 4300 * p, q: 5, gain: 0.3 })
    noise(d, t + 0.03, 0.45, { type: 'lowpass', freq: 900, sweepTo: 200, gain: 0.16, attack: 0.03 }) // tail
    if (ammoLeft <= GUNFEEL.lowAmmo) {
      const last = ammoLeft <= 0
      const f = last ? 3100 : 1700 + (GUNFEEL.lowAmmo - ammoLeft) * 140
      tone(d, t + 0.02, last ? 0.5 : 0.11, { type: 'sine', freq: f, gain: last ? 0.11 : 0.05 })
      if (last) tone(d, t + 0.02, 0.35, { type: 'sine', freq: f * 1.5, gain: 0.05 })
    }
  } else {
    noise(d, t, 0.09, { type: 'highpass', freq: 1800 * p, gain: 0.9 })
    noise(d, t, 0.22, { type: 'lowpass', freq: 2400 * p, sweepTo: 300, gain: 0.8 })
    tone(d, t, 0.13, { type: 'triangle', freq: 150 * p, to: 48, gain: 0.9 })
    tone(d, t + 0.003, 0.05, { type: 'square', freq: 90 * p, to: 40, gain: 0.25 })
  }
}

// Brass landing near your feet: two or three little tinks.
export function casing() {
  if (!allow(0.3)) return
  const d = out(0.12)
  if (!d) return
  let t = ctx.currentTime + rnd(0.32, 0.55)
  const f = rnd(3600, 4600)
  for (let i = 0; i < 3; i++) {
    const g = 0.5 / (i + 1)
    tone(d, t, 0.09, { type: 'sine', freq: f * rnd(0.97, 1.03), gain: g })
    tone(d, t, 0.06, { type: 'sine', freq: f * 1.62, gain: g * 0.5 })
    t += rnd(0.07, 0.13) / (i + 1)
  }
}

// An enemy round snapping past: a crack plus a pitched-down whizz. k: 0..1 closeness.
export function whizz(pos, k) {
  if (!allow(0.5)) return
  const d = out(0.5 + k * 0.4, pos, 10)
  if (!d) return
  const t = ctx.currentTime
  noise(d, t, 0.02, { type: 'highpass', freq: 4500, gain: 0.7 * k + 0.2 })
  noise(d, t, 0.16, { type: 'bandpass', freq: rnd(3200, 4200), q: 6, sweepTo: 900, gain: 0.55 })
}

export function dryFire() {
  if (!allow()) return
  const d = out(0.45)
  if (!d) return
  const t = ctx.currentTime
  tone(d, t, 0.025, { type: 'square', freq: 1900, to: 1200, gain: 0.2 })
  noise(d, t, 0.03, { type: 'bandpass', freq: 3800, q: 4, gain: 0.35 })
  tone(d, t + 0.05, 0.02, { type: 'square', freq: 1300, gain: 0.1 })
}

// Aim in: cloth shuffle + a soft click of the cheek weld. Aim out: just the shuffle.
export function aim(on) {
  if (!allow(0.3)) return
  const d = out(on ? 0.3 : 0.2)
  if (!d) return
  const t = ctx.currentTime
  noise(d, t, 0.11, { type: 'bandpass', freq: on ? 900 : 1400, q: 0.9, sweepTo: on ? 2200 : 700, gain: 0.35, attack: 0.03 })
  if (on) tone(d, t + 0.07, 0.025, { type: 'square', freq: 2200, to: 1600, gain: 0.05 })
}

// Timed to the viewmodel's reload keyframes (shares of the duration).
export function reloadSound(duration = 1.7) {
  if (!ctx) return
  const d = out(0.55, null, 120, 0.12)
  if (!d) return
  const t = ctx.currentTime
  const at = (k) => t + k * duration
  click(d, at(0.15), 900) // mag release
  noise(d, at(0.17), 0.14, { freq: 520, q: 1, gain: 0.28, sweepTo: 320 }) // mag slides out
  tone(d, at(0.42), 0.08, { type: 'triangle', freq: 180, to: 90, gain: 0.12 }) // old mag hits the deck
  noise(d, at(0.42), 0.06, { freq: 1400, q: 1.5, gain: 0.12 })
  noise(d, at(0.5), 0.08, { freq: 800, q: 1.2, gain: 0.18, sweepTo: 1500 }) // fresh mag up the well
  click(d, at(0.56), 650) // mag seated
  noise(d, at(0.56), 0.07, { freq: 1700, q: 2, gain: 0.45 })
  tone(d, at(0.56), 0.07, { type: 'sine', freq: 140, to: 70, gain: 0.3 })
  noise(d, at(0.79), 0.07, { freq: 2200, q: 1.5, gain: 0.3, sweepTo: 3600 }) // bolt back
  click(d, at(0.79), 1300)
  click(d, at(0.85), 1000) // bolt slams home
  noise(d, at(0.85), 0.09, { freq: 2700, q: 3, gain: 0.38 })
  tone(d, at(0.85), 0.18, { type: 'sine', freq: 2300, gain: 0.05 }) // ring
}
function click(d, t, f) {
  tone(d, t, 0.035, { type: 'square', freq: f, to: f * 0.6, gain: 0.25 })
  noise(d, t, 0.04, { type: 'highpass', freq: 3000, gain: 0.3 })
}

export function swap() {
  if (!ctx) return
  const d = out(0.35)
  if (!d) return
  noise(d, ctx.currentTime, 0.12, { freq: 1200, q: 1.5, gain: 0.3, sweepTo: 2600 })
}

// --- Impacts / destruction ------------------------------------------------------------
export function impact(pos, material) {
  if (!allow(0.5)) return
  const d = out(0.45, pos, 60, 0.15)
  if (!d) return
  const t = ctx.currentTime
  const p = rnd(0.85, 1.15)
  if (material === 'metal') {
    tone(d, t, 0.18, { type: 'sine', freq: 1700 * p, to: 1500 * p, gain: 0.22 })
    tone(d, t, 0.12, { type: 'sine', freq: 2600 * p, gain: 0.12 })
    noise(d, t, 0.05, { type: 'highpass', freq: 3500, gain: 0.5 })
    // Sometimes it ricochets off with a whine.
    if (Math.random() < 0.22) tone(d, t + 0.02, 0.28, { type: 'sine', freq: rnd(2600, 3400), to: rnd(900, 1300), gain: 0.07 })
  } else if (material === 'wood') {
    noise(d, t, 0.08, { freq: 700 * p, q: 3, gain: 0.7 })
    tone(d, t, 0.06, { type: 'triangle', freq: 260 * p, to: 180, gain: 0.3 })
  } else if (material === 'brick') {
    tone(d, t, 0.05, { type: 'square', freq: 520 * p, to: 300, gain: 0.15 })
    noise(d, t, 0.06, { freq: 2200 * p, q: 2, gain: 0.45 })
  } else {
    noise(d, t, 0.09, { freq: 1300 * p, q: 1, gain: 0.6 })
    noise(d, t, 0.05, { type: 'highpass', freq: 4000, gain: 0.3 })
  }
}

export function flesh(pos, head) {
  if (!allow(0.5)) return
  const d = out(0.6, pos, 60)
  if (!d) return
  const t = ctx.currentTime
  noise(d, t, 0.08, { type: 'lowpass', freq: 900, gain: 0.8 })
  tone(d, t, 0.08, { type: 'sine', freq: head ? 300 : 170, to: 80, gain: 0.5 })
}

export function breakBlock(pos, material) {
  if (!allow(1)) return
  const d = out(0.6, pos, 80)
  if (!d) return
  const t = ctx.currentTime
  const p = rnd(0.85, 1.15)
  if (material === 'metal') {
    noise(d, t, 0.25, { freq: 2200 * p, q: 1.5, gain: 0.5, sweepTo: 900 })
    tone(d, t, 0.3, { type: 'sawtooth', freq: 420 * p, to: 140, gain: 0.12 })
    for (let i = 0; i < 3; i++) tone(d, t + 0.05 + i * rnd(0.04, 0.09), 0.08, { type: 'sine', freq: rnd(1500, 3000), gain: 0.08 })
  } else if (material === 'wood') {
    noise(d, t, 0.18, { freq: 900 * p, q: 2, gain: 0.8, sweepTo: 400 })
    tone(d, t, 0.12, { type: 'triangle', freq: 200, to: 90, gain: 0.4 })
  } else if (material === 'brick') {
    // Toy bricks: plasticky pop + clatter.
    tone(d, t, 0.07, { type: 'square', freq: 700 * p, to: 1400 * p, gain: 0.16 })
    for (let i = 0; i < 4; i++) tone(d, t + 0.04 + i * rnd(0.03, 0.07), 0.04, { type: 'triangle', freq: rnd(900, 2000), gain: 0.12 })
  } else {
    noise(d, t, 0.3, { type: 'lowpass', freq: 1400 * p, gain: 0.9, sweepTo: 300 })
    noise(d, t + 0.02, 0.18, { freq: 3000, q: 1, gain: 0.25 })
  }
}

export function explosion(pos, big = 1) {
  if (!ctx) return
  const d = out(1.3 * big, pos, 260)
  if (!d) return
  const t = ctx.currentTime
  tone(d, t, 1.1, { type: 'sine', freq: 95, to: 28, gain: 1.2, attack: 0.005 })
  tone(d, t, 0.4, { type: 'triangle', freq: 180, to: 40, gain: 0.6 })
  noise(d, t, 1.6, { type: 'lowpass', freq: 2600, sweepTo: 120, gain: 1.3, attack: 0.004 })
  noise(d, t, 0.25, { type: 'highpass', freq: 2500, gain: 0.6 })
  for (let i = 0; i < 6; i++) noise(d, t + rnd(0.08, 0.7), 0.08, { freq: rnd(1500, 4000), q: 2, gain: rnd(0.1, 0.25) }) // crackle
}

export function crash(pos, size) {
  if (!ctx) return
  const g = Math.min(1.2, 0.4 + size / 300)
  const d = out(g, pos, 160)
  if (!d) return
  const t = ctx.currentTime
  noise(d, t, 0.9, { type: 'lowpass', freq: 1800, sweepTo: 150, gain: 1 })
  tone(d, t, 0.6, { type: 'sine', freq: 70, to: 30, gain: 0.9 })
  for (let i = 0; i < 8; i++) tone(d, t + rnd(0.03, 0.6), 0.12, { type: 'sine', freq: rnd(800, 2600), gain: 0.06 })
}

// Looping hiss for a lit fuse; returns { setPos(pos), stop() }.
export function fuse(pos) {
  if (!ctx) return { setPos() {}, stop() {} }
  const src = ctx.createBufferSource()
  src.buffer = noiseBuf
  src.loop = true
  const f = ctx.createBiquadFilter()
  f.type = 'bandpass'
  f.frequency.value = 5200
  f.Q.value = 0.8
  const g = ctx.createGain()
  g.gain.value = 0
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null
  src.connect(f)
  f.connect(g)
  if (pan) {
    g.connect(pan)
    pan.connect(sfxBus)
  } else g.connect(sfxBus)
  src.start()
  const setPos = (p) => {
    const dx = p.x - listener.x
    const dy = p.y - listener.y
    const dz = p.z - listener.z
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
    g.gain.setTargetAtTime(0.28 / (1 + d * 0.25), ctx.currentTime, 0.03)
    if (pan && d > 0.5) pan.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, (dx * listener.rx + dz * listener.rz) / d)), ctx.currentTime, 0.03)
  }
  setPos(pos)
  return {
    setPos,
    stop() {
      try {
        src.stop()
      } catch {
        // Already stopped.
      }
    },
  }
}

export function throwWhoosh() {
  if (!ctx) return
  const d = out(0.5)
  if (!d) return
  noise(d, ctx.currentTime, 0.28, { freq: 600, q: 1.2, gain: 0.5, sweepTo: 2400, attack: 0.08 })
}

export function bounce(pos) {
  if (!allow(0.5)) return
  const d = out(0.45, pos, 50)
  if (!d) return
  tone(d, ctx.currentTime, 0.08, { type: 'triangle', freq: 220, to: 140, gain: 0.5 })
  noise(d, ctx.currentTime, 0.05, { freq: 900, q: 2, gain: 0.3 })
}

// Rising pops as a brick wall builds row by row.
export function brickPop(pos, row) {
  if (!allow(0.5)) return
  const d = out(0.5, pos, 60)
  if (!d) return
  const t = ctx.currentTime
  const f = 520 * Math.pow(1.19, row)
  tone(d, t, 0.09, { type: 'square', freq: f, to: f * 1.5, gain: 0.14 })
  tone(d, t, 0.12, { type: 'sine', freq: f * 2, gain: 0.1 })
  noise(d, t, 0.03, { type: 'highpass', freq: 3000, gain: 0.2 })
}

export function footstep(pos, material, own) {
  if (!allow(0.3)) return
  const d = out(own ? 0.16 : 0.3, own ? null : pos, 30)
  if (!d) return
  const t = ctx.currentTime
  const p = rnd(0.85, 1.15)
  if (material === 'metal') {
    noise(d, t, 0.06, { freq: 1800 * p, q: 3, gain: 0.6 })
    tone(d, t, 0.06, { type: 'sine', freq: 700 * p, gain: 0.15 })
  } else {
    noise(d, t, 0.05, { type: 'lowpass', freq: 900 * p, gain: 0.8 })
  }
}

export function land(speed) {
  if (!ctx) return
  const d = out(Math.min(0.6, speed * 0.05))
  if (!d) return
  noise(d, ctx.currentTime, 0.12, { type: 'lowpass', freq: 600, gain: 0.9 })
}

export function jumpSound() {
  if (!ctx) return
  const d = out(0.12)
  if (!d) return
  noise(d, ctx.currentTime, 0.08, { freq: 900, q: 1, gain: 0.5 })
}

// --- Feedback ---------------------------------------------------------------------------
// Body hit: a crisp tick with a soft thud under it. Headshot: a bell-like ding on top.
export function hitmarker(head) {
  if (!ctx) return
  const d = out(head ? 0.5 : 0.34)
  if (!d) return
  const t = ctx.currentTime
  const p = rnd(0.97, 1.03)
  tone(d, t, 0.04, { type: 'square', freq: 1750 * p, to: 1400 * p, gain: 0.2 })
  noise(d, t, 0.025, { type: 'highpass', freq: 5000, gain: 0.25 })
  tone(d, t, 0.07, { type: 'sine', freq: 190, to: 90, gain: 0.35 })
  if (head) {
    tone(d, t + 0.008, 0.32, { type: 'sine', freq: 3150 * p, gain: 0.24 })
    tone(d, t + 0.008, 0.22, { type: 'sine', freq: 4720 * p, gain: 0.1 })
    tone(d, t + 0.008, 0.12, { type: 'triangle', freq: 1575 * p, gain: 0.12 })
  }
}

export function killConfirm() {
  if (!ctx) return
  const d = out(0.5)
  if (!d) return
  const t = ctx.currentTime
  tone(d, t, 0.12, { type: 'triangle', freq: 880, gain: 0.35 })
  tone(d, t + 0.08, 0.3, { type: 'triangle', freq: 1320, gain: 0.35 })
  tone(d, t, 0.25, { type: 'sine', freq: 110, to: 55, gain: 0.6 })
}

export function hurt() {
  if (!allow(0.5)) return
  const d = out(0.5)
  if (!d) return
  const t = ctx.currentTime
  tone(d, t, 0.15, { type: 'sine', freq: 120, to: 60, gain: 0.8 })
  noise(d, t, 0.1, { type: 'lowpass', freq: 500, gain: 0.6 })
}

export function heartbeat() {
  if (!ctx) return
  const d = out(0.5)
  if (!d) return
  const t = ctx.currentTime
  tone(d, t, 0.12, { type: 'sine', freq: 60, to: 40, gain: 0.8 })
  tone(d, t + 0.18, 0.12, { type: 'sine', freq: 55, to: 38, gain: 0.6 })
}

export function death() {
  if (!ctx) return
  const d = out(0.6)
  if (!d) return
  const t = ctx.currentTime
  tone(d, t, 0.9, { type: 'sawtooth', freq: 220, to: 55, gain: 0.25 })
  noise(d, t, 0.5, { type: 'lowpass', freq: 800, sweepTo: 100, gain: 0.5 })
}

export function ui(kind = 'click') {
  if (!ctx) return
  const d = out(0.35)
  if (!d) return
  const t = ctx.currentTime
  if (kind === 'click') tone(d, t, 0.06, { type: 'triangle', freq: 900, to: 1300, gain: 0.3 })
  else if (kind === 'coin') {
    tone(d, t, 0.08, { type: 'square', freq: 1320, gain: 0.12 })
    tone(d, t + 0.07, 0.25, { type: 'square', freq: 1760, gain: 0.12 })
  } else if (kind === 'mission') {
    ;[784, 988, 1175, 1568].forEach((f, i) => tone(d, t + i * 0.07, 0.25, { type: 'triangle', freq: f, gain: 0.25 }))
  }
}

export function countdownBeep(final) {
  if (!ctx) return
  const d = out(0.45)
  if (!d) return
  tone(d, ctx.currentTime, final ? 0.5 : 0.15, { type: 'square', freq: final ? 1046 : 523, gain: 0.18 })
}

export function horn() {
  if (!ctx) return
  const d = out(0.5)
  if (!d) return
  const t = ctx.currentTime
  for (const f of [220, 277, 330]) tone(d, t, 0.9, { type: 'sawtooth', freq: f, gain: 0.12, attack: 0.03 })
}

export function fanfare(win) {
  if (!ctx) return
  const d = out(0.55)
  if (!d) return
  const t = ctx.currentTime
  const notes = win ? [523, 659, 784, 1046, 784, 1046] : [392, 349, 311, 262]
  notes.forEach((f, i) => {
    tone(d, t + i * 0.12, 0.35, { type: 'square', freq: f, gain: 0.12 })
    tone(d, t + i * 0.12, 0.35, { type: 'triangle', freq: f / 2, gain: 0.2 })
  })
}

// --- Music --------------------------------------------------------------------------------
// A minor groove: Am - F - C - G, 16 steps per bar. 'menu' = pad + soft arp,
// 'battle' = drums + bass + lead arp, 'final' = battle with a busier hat line.
let musicMode = 'off'
let nextStep = 0
let step = 0
let timer = null
const CHORDS = [
  [57, 60, 64], // Am
  [53, 57, 60], // F
  [48, 52, 55], // C
  [55, 59, 62], // G
]
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12)

export function setMusic(mode) {
  musicMode = mode
}

function startMusicClock() {
  if (timer) return
  nextStep = ctx.currentTime + 0.1
  timer = setInterval(schedule, 25)
}

function schedule() {
  if (!ctx || musicMode === 'off') {
    if (ctx) nextStep = ctx.currentTime + 0.05
    return
  }
  const stepDur = 60 / AUDIO.bpm / 4
  while (nextStep < ctx.currentTime + 0.12) {
    playStep(step, nextStep, stepDur)
    nextStep += stepDur
    step = (step + 1) % 64
  }
}

function playStep(s, t, dur) {
  const bar = (s / 16) | 0
  const i = s % 16
  const chord = CHORDS[bar]
  const battle = musicMode === 'battle' || musicMode === 'final'
  const dest = musicBus
  if (!battle) {
    // Menu: long pad + gentle arp.
    if (i === 0) for (const n of chord) padNote(dest, t, dur * 16, midi(n))
    if (i % 4 === 2) tone(dest, t, dur * 3, { type: 'triangle', freq: midi(chord[((i / 4) | 0) % 3] + 12), gain: 0.06 })
    if (i % 8 === 4) noise(dest, t, 0.05, { type: 'highpass', freq: 8000, gain: 0.03 })
    return
  }
  // Drums
  if (i % 4 === 0) {
    tone(dest, t, 0.22, { type: 'sine', freq: 150, to: 42, gain: 0.85 })
  }
  if (i === 4 || i === 12) {
    noise(dest, t, 0.16, { freq: 1900, q: 0.8, gain: 0.45 })
    tone(dest, t, 0.1, { type: 'triangle', freq: 200, to: 140, gain: 0.25 })
  }
  if (i % 2 === 1 || (musicMode === 'final' && i % 2 === 0)) noise(dest, t, 0.035, { type: 'highpass', freq: 8000, gain: i % 4 === 2 ? 0.1 : 0.06 })
  // Bass: root on 8ths with an octave pop.
  if (i % 2 === 0) {
    const n = chord[0] - 24 + (i % 8 === 6 ? 12 : 0)
    bassNote(dest, t, dur * 1.8, midi(n))
  }
  // Lead arpeggio (16ths), chord tones walking up.
  const order = [0, 1, 2, 1, 0, 2, 1, 2]
  if (i % 2 === 0 || musicMode === 'final') {
    const n = chord[order[i % 8]] + 12 + (i >= 8 ? 12 : 0)
    tone(dest, t, dur * 0.9, { type: 'square', freq: midi(n), gain: 0.035 })
  }
  if (i === 0) for (const n of chord) padNote(dest, t, dur * 16, midi(n), 0.025)
}

function bassNote(dest, t, dur, f) {
  const o = ctx.createOscillator()
  o.type = 'sawtooth'
  o.frequency.value = f
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.setValueAtTime(900, t)
  lp.frequency.exponentialRampToValueAtTime(180, t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(0.22, t + 0.005)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(lp)
  lp.connect(g)
  g.connect(dest)
  o.start(t)
  o.stop(t + dur + 0.02)
}

function padNote(dest, t, dur, f, gain = 0.04) {
  for (const det of [-6, 6]) {
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.value = f
    o.detune.value = det
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 1100
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(gain, t + dur * 0.3)
    g.gain.linearRampToValueAtTime(0.0001, t + dur)
    o.connect(lp)
    lp.connect(g)
    g.connect(dest)
    o.start(t)
    o.stop(t + dur + 0.05)
  }
}
