import { ACESFilmicToneMapping, Clock, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector2, WebGLRenderer } from 'three'
import * as analytics from './analytics.js'
import * as audio from './audio.js'
import * as bloxity from './bloxity.js'
import { CAMERA, COARSE_POINTER, FX, GROUND_Y, graphicsPreset, ITEMS, levelOf, MAPS, RENDER, SLOTS, TOUCH } from './config.js'
import { Effects } from './effects.js'
import { Debris, Decals, Flash, Particles, Pieces, Rings, Tracers } from './fx.js'
import { Game } from './game.js'
import * as net from './net.js'
import { createHud } from './hud.js'
import { Hub } from './hub.js'
import { createHubUi } from './hubui.js'
import { bakeIcons } from './items.js'
import { createShop } from './shop.js'
import { inputState, install as installInput, isLocked, lockUnavailable, onKey, releaseLock, requestLock, setEnabled, setHubLockBlocked } from './input.js'
import { buildMap, MAP_THEMES, resolveMap } from './mapgen.js'
import { createSky } from './sky.js'
import { installTouch, setAimHold, touchVisible } from './touch.js'
import { Viewmodel } from './viewmodel.js'
import { VoxelWorld } from './voxels.js'

// Boot: Bloxity SDK -> renderer -> sky + voxel world -> effects -> HUD + hub -> loop.
// The SDK is optional at every step. Three views: 'hub' (the walkable lobby, hub.js + hubui.js),
// 'mapselect' (the full-screen map vote; the 3D view is hidden, so map thumbnails render then)
// and 'match' (game.js, also the Firing Range practice).
bloxity.init()
analytics.init()
const settings = {
  sensitivity: 1,
  music: audio.getVolume('music'),
  sfx: audio.getVolume('sfx'),
  quality: bloxity.settings.graphics_quality,
  showFps: false,
  // Controls (saved on this device): aimed-in look speed, touch aim button mode, touch aim assist.
  adsSensitivity: TOUCH.adsSensitivity,
  aimHold: false,
  aimAssist: true,
}
const CONTROLS_KEY = 'coverfall.controls'
try {
  const saved = JSON.parse(localStorage.getItem(CONTROLS_KEY) || '{}')
  if (typeof saved.adsSensitivity === 'number') settings.adsSensitivity = Math.min(1.5, Math.max(0.2, saved.adsSensitivity))
  if (typeof saved.aimHold === 'boolean') settings.aimHold = saved.aimHold
  if (typeof saved.aimAssist === 'boolean') settings.aimAssist = saved.aimAssist
} catch {
  // No storage (private mode / sandboxed frame): the defaults hold for this visit.
}
function saveControls() {
  try {
    const { adsSensitivity, aimHold, aimAssist } = settings
    localStorage.setItem(CONTROLS_KEY, JSON.stringify({ adsSensitivity, aimHold, aimAssist }))
  } catch {
    // Not saved; it still applies until the page closes.
  }
}
let preset = graphicsPreset(settings.quality)

const renderer = new WebGLRenderer({ antialias: preset.antialias, powerPreference: 'high-performance', stencil: false })
renderer.outputColorSpace = SRGBColorSpace
renderer.toneMapping = ACESFilmicToneMapping
renderer.toneMappingExposure = RENDER.exposure
renderer.shadowMap.type = PCFSoftShadowMap
renderer.autoClear = false
renderer.info.autoReset = false
document.body.appendChild(renderer.domElement)

const scene = new Scene()
const camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far)
camera.rotation.order = 'YXZ'
bloxity.loadingStep('Building the hub')
const sky = createSky(scene)
const world = new VoxelWorld(scene)

const fx = {
  add: new Particles(scene, FX.particlesMax, true),
  alpha: new Particles(scene, FX.particlesMax, false),
  debris: new Debris(scene, world, FX.debrisMax),
  tracers: new Tracers(scene),
  decals: new Decals(scene, world),
  rings: new Rings(scene),
  pieces: new Pieces(scene, world, world.material),
  flash: new Flash(scene, true),
}
const effects = new Effects(fx, preset)
const vm = new Viewmodel()

// --- HUD + menus ---------------------------------------------------------------------
let game = null
let view = 'hub'
function setSetting(key, value) {
  settings[key] = value
  if (key === 'sensitivity') {
    game.sensitivity = value
    hub.sensitivity = value
  } else if (key === 'music') audio.setVolume('music', value)
  else if (key === 'sfx') audio.setVolume('sfx', value)
  else if (key === 'quality') applyQuality(value)
  else if (key === 'adsSensitivity' || key === 'aimHold' || key === 'aimAssist') {
    applyControls()
    saveControls()
  }
}
function applyControls() {
  game.adsSensitivity = settings.adsSensitivity
  game.aimAssist = settings.aimAssist
  setAimHold(settings.aimHold)
}
const hud = createHud({
  settings,
  click: () => audio.ui('click'),
  // Play again: back to the hub and into the queue for another match against real players. After a
  // private match the party card opens (the leader starts the next one); a party member waits for
  // their leader.
  again: () => {
    if (game.practice) return startMatch(game.opts)
    const priv = game.casual
    toMenu()
    if (priv) hubUi.openParty()
    else if (net.partyFollower()) hubUi.toast('Waiting for your party leader to start the next match')
    else hubUi.search()
  },
  toMenu: () => toMenu(),
  resume: () => resume(),
  quit: () => toMenu(),
  pauseReq: () => pause(),
  selectSlot: (i) => {
    inputState.slot = i
  },
})
bloxity.onReservedAreas((areas) => hud.setReserved(areas))
const playerName = () => (bloxity.authState.user || bloxity.authState.guest ? bloxity.displayName() : 'You')

// --- Hub ---------------------------------------------------------------------------------------------
// Every shop item's icons + blueprint drawings, rendered once (the armory posters need them).
bakeIcons(SLOTS.flatMap((s) => ITEMS[s].map((x) => x.id)))
const hub = new Hub({ scene, camera, world, sky })
const hubUi = createHubUi({
  settings,
  click: () => audio.ui('click'),
  state: () => ({ coins: game.coins, missions: game.missions, stats: game.stats, name: playerName() }),
  pfp: () => (bloxity.authState.user ? bloxity.getPfp() : null),
  openShop: (id) => openShop(id),
  setSetting,
  setFrozen: (on) => (hub.frozen = on),
  // Matches are real players only (net.js / the server's matchmaker).
  canQueue: () => net.canQueue(),
  reconnect: () => net.reconnect(),
  queue: () => net.queue(),
  unqueue: () => net.unqueue(),
  // Parties: invite players on this server, accept / decline, join by code, pick sides, private match.
  myId: () => net.myId(),
  partyInvite: (id) => net.partyInvite(id),
  partyAccept: (id) => net.partyAccept(id),
  partyDecline: (id) => net.partyDecline(id),
  partyJoin: (code) => net.partyJoin(code),
  partyLeave: () => net.partyLeave(),
  partyKick: (id) => net.partyKick(id),
  partySide: (team, id) => net.partySide(team, id),
  partyStart: () => net.partyStart(),
  vote: (map) => net.vote(map),
  leaveMapSelect: () => {
    net.leaveMatch()
    lobby = null
    enterHub()
  },
  practice: () => startMatch({ practice: true, map: 'railyard', teamSize: 1 }),
  giftWait: () => game.giftWait(),
  claimGift: () => {
    const n = game.claimGift()
    if (n) audio.ui('coin')
    return n
  },
})
hub.onZone = (name, inside) => hubUi.zone(name, inside)

// --- Gun shop (Loadout) ------------------------------------------------------------------------------
const shop = createShop({
  click: () => audio.ui('click'),
  state: () => ({ coins: game.coins, items: game.items, loadout: game.loadout }),
  buy: (id) => {
    const r = game.buyItem(id)
    audio.ui(r === 'bought' ? 'coin' : 'click')
    return r
  },
  equip: (id) => {
    if (game.equipItem(id)) audio.swap()
  },
  // "Try out for free": the Firing Range with that item in its slot.
  tryOut: (id) => {
    closeShop()
    startMatch({ practice: true, map: 'railyard', teamSize: 1, trial: id })
  },
  close: () => closeShop(),
})
function openShop(id) {
  if (view !== 'hub') return
  view = 'shop'
  hub.paused = true
  hubUi.closeModal()
  hubUi.cancelSearch()
  setEnabled(false)
  shop.resize(window.innerWidth, window.innerHeight)
  shop.open(id)
}
function closeShop() {
  if (view !== 'shop') return
  shop.close()
  view = 'hub'
  hub.paused = false
  setEnabled(true)
}
// E at an armory counter opens that item in the shop.
onKey('KeyE', () => {
  if (view === 'hub' && hub.near) openShop(hub.near)
})
hub.onTap = (name) => hubUi.tap(name)

const touch = installTouch()
game = new Game({ scene, camera, world, fx, effects, vm, hud, touch, link: { sendState: net.sendState, sendEvent: net.sendEvent, myId: net.myId } })
game.sensitivity = settings.sensitivity
hub.sensitivity = settings.sensitivity
applyControls()

// Portal ad breaks cover the whole screen: drop every held key / finger (a lifted finger never
// reports while the ad is up), go quiet, and pause a match (online it can't stop: the fighter
// just stands, as in the pause menu). Afterwards the match waits on the pause menu's RESUME.
bloxity.declareAdScreens()
bloxity.onAdBreak(
  () => {
    touch.releaseAll()
    audio.setMuted(true)
    if (view === 'match') pause()
    else if (view === 'hub') setEnabled(false)
  },
  () => {
    audio.setMuted(false)
    if (view === 'hub') setEnabled(true)
  },
)
game.onProgressChange = net.queueSave
// Wallet / missions / loadout changed: redraw the hub (the board and avatar only while there).
game.onUi = () => {
  hubUi.refresh()
  if (view === 'hub') syncHub()
  if (view === 'shop') shop.refresh()
}
function syncHub() {
  hub.setPlayer(playerName(), levelOf(game.stats))
  hub.setBoard(net.state, { name: playerName(), stats: game.stats, coins: game.coins })
}
net.onChange((s) => {
  hubUi.setNet(s)
  hub.setRoster(s.roster)
  if (view === 'hub') hub.setBoard(s, { name: playerName(), stats: game.stats, coins: game.coins })
})
hubUi.setNet(net.state)
net.start({
  snapshot: () => game.snapshot(),
  hydrate: (doc) => {
    analytics.saveLoaded(doc) // new vs returning player for the FTUE funnel
    game.hydrate(doc)
  },
  reset: () => game.reset(),
})
// --- Matches against real players (the server queues, runs the vote and referees the rounds) -------
let lobby = null // the server's matchFound while this player is in a match
net.setMatchHandlers({
  onQueue: (q) => {
    if (q?.count > 0) analytics.ftue('02_Queued') // solo or with a party (the server's ticket)
    hubUi.queueStatus(q)
  },
  onCounts: (m) => hubUi.queueCounts(m),
  onFound: (m) => {
    if (!m || !Array.isArray(m.players) || view === 'match') return
    if (view === 'shop') closeShop()
    lobby = m
    analytics.ftue('03_MatchFound')
    hubUi.cancelSearch(true)
    hubUi.closeModal()
    openMapSelect(m)
  },
  onStart: (m) => {
    if (!lobby || m?.id !== lobby.id) return
    const players = lobby.players.map((p) => ({ id: p.id, name: p.name, team: p.team, slot: p.slot, look: net.parseLook(p.look) }))
    startMatch({ teamSize: lobby.teamSize, map: m.map, online: { you: lobby.you, players, private: !!lobby.private } })
  },
  onRound: (m) => view === 'match' && game.netRound(m?.n, m?.score),
  onRoundEnd: (m) => {
    if (view !== 'match') return
    analytics.ftue('05_FirstRound')
    game.netRoundEnd(m?.winner, m?.score)
  },
  onMatchEnd: (m) => {
    if (view === 'match' && game.online) game.netMatchEnd(m?.winner, m?.score, !!m?.forfeit)
    lobby = null
  },
  onCancelled: (m) => {
    lobby = null
    if (view !== 'mapselect') return
    enterHub()
    if (m?.private) hubUi.toast('A player left: private match cancelled')
    else {
      hubUi.toast('A player left the vote: back in the lobby')
      hubUi.requeued()
    }
  },
  onPartyError: (text) => text && hubUi.toast(text),
  onInvite: () => {
    if (view === 'hub') audio.ui('mission')
  },
  onLeft: (m) => view === 'match' && game.netLeft(m?.id),
  onState: (id, s) => view === 'match' && game.netState(id, s),
  onEvent: (e) => view === 'match' && game.netEvent(e),
  // The connection dropped: a match can't go on without it.
  onLost: () => {
    hubUi.cancelSearch(true)
    const was = lobby
    lobby = null
    if (view === 'mapselect' || (view === 'match' && game.online && game.state !== 'matchEnd')) {
      toMenu(false)
      if (was) hubUi.toast('Lost the connection to the match')
    }
  },
})
game.onMatchEnd = (info) => {
  if (game.online) analytics.ftue('06_MatchFinished')
  analytics.matchEnd(info.win, info.score?.[game.player?.team ?? 0])
  net.setStatus(false)
  net.flush()
  setPlaying(false)
  releaseLock()
  hud.showEnd(info)
}

function applyQuality(name) {
  settings.quality = name
  preset = graphicsPreset(name)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, preset.dpr))
  renderer.shadowMap.enabled = preset.shadows
  sky.setShadows(preset)
  world.setShadows(preset.shadows)
  for (const f of game?.fighters ?? []) f.soldier?.setShadows(preset.shadows)
  effects.setPreset(preset)
  fx.flash.enabled = preset.flashLight
  if (fx.flash.light) fx.flash.light.visible = preset.flashLight
  resize()
}

bloxity.onSetting((key, value) => {
  if (key === 'graphics_quality') applyQuality(value)
  else if (key === 'camera_sensitivity') {
    settings.sensitivity = value
    if (game) game.sensitivity = value
  } else if (key === 'show_fps') settings.showFps = value
  else if (key === 'fullscreen') bloxity.requestFullscreen(value)
})

function resize() {
  const w = window.innerWidth
  const h = window.innerHeight
  renderer.setSize(w, h)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  vm.resize(w / h)
  const size = renderer.getDrawingBufferSize(new Vector2())
  fx.add.setScale(size.y, camera.fov)
  fx.alpha.setScale(size.y, camera.fov)
  hubUi.setHelp(touchVisible() || COARSE_POINTER)
  shop.resize(w, h)
}
window.addEventListener('resize', resize)
applyQuality(settings.quality)

// --- States ------------------------------------------------------------------------------
function setPlaying(on) {
  document.body.classList.toggle('playing', on)
  setEnabled(on)
}

function enterHub() {
  view = 'hub'
  thumbQueue.length = 0
  hubUi.hideMapSelect()
  document.body.classList.add('in-hub')
  setEnabled(true) // WASD walks the avatar
  releaseLock()
  hub.enter()
  syncHub()
  hubUi.refresh()
  audio.setMusic('menu')
}

// The lobby is full: hide the hub and show the map vote (thumbnails render meanwhile).
function openMapSelect(found) {
  view = 'mapselect'
  hub.exit()
  document.body.classList.remove('in-hub')
  setEnabled(false)
  hubUi.showMapSelect(found)
  for (const m of MAPS) {
    if (thumbs.has(m.id)) hubUi.setThumb(m.id, thumbs.get(m.id))
    else thumbQueue.push(m.id)
  }
}

function startMatch(opts) {
  audio.unlock()
  audio.ui('click')
  hub.exit()
  hubUi.cancelSearch()
  hubUi.closeModal()
  hubUi.hideMapSelect()
  thumbQueue.length = 0
  document.body.classList.remove('in-hub')
  hud.showEnd(null)
  hud.showPause(false)
  hudPaused = false
  const map = resolveMap(opts.map)
  const o = { ...opts, map }
  view = 'match'
  sky.setHooks(!!MAP_THEMES[map].hooks)
  analytics.matchQuit() // a Firing Range restart ends the previous one
  game.startMatch(o, playerName())
  analytics.matchStart(o)
  if (o.online) {
    analytics.ftue('07_SecondMatch') // only once 06_MatchFinished was reached
    analytics.ftue('04_MatchStarted')
  }
  net.setStatus(true, o.practice ? 0 : o.teamSize)
  setPlaying(true)
  hud.relayout()
  game.paused = false
  if (!touchVisible()) requestLock()
}

// leave: tell the server this player quit a match still running (the others see them go).
function toMenu(leave = true) {
  analytics.matchQuit() // left before the end (no-op after a finished match)
  if (leave && game.online && game.state !== 'matchEnd') net.leaveMatch()
  lobby = null
  net.setStatus(false)
  net.flush()
  hud.showEnd(null)
  hud.showPause(false)
  hudPaused = false
  game.quit()
  setPlaying(false)
  enterHub()
}

// Online the match can't stop for one player: the menu opens over it and the fighter stands still.
function pause() {
  if (view !== 'match' || game.state === 'menu' || game.state === 'matchEnd' || game.paused || hudPaused) return
  if (!game.online) game.paused = true
  hudPaused = true
  setEnabled(false)
  releaseLock()
  hud.showPause(true, game.practice)
}
let hudPaused = false

function resume() {
  audio.unlock()
  hudPaused = false
  hud.showPause(false)
  game.paused = false
  setEnabled(true)
  if (!touchVisible()) requestLock()
}

// --- Map thumbnails ------------------------------------------------------------------------------
// While the map vote covers the screen, each map is built in turn, drawn once from a fixed corner
// camera onto the (hidden) canvas and copied to a small JPEG. Cached for the session.
const thumbs = new Map()
const thumbQueue = []
const thumbCam = new PerspectiveCamera(46, 16 / 9, 0.5, 400)
const thumbCanvas = document.createElement('canvas')
thumbCanvas.width = 384
thumbCanvas.height = 216
function stepThumbs(dt) {
  const id = thumbQueue.shift()
  if (!id) return
  buildMap(world, id)
  world.rebuildAll()
  sky.setHooks(!!MAP_THEMES[id].hooks)
  // A 16:9 viewport in the bottom-left of the (hidden) canvas, whatever its shape.
  const el = renderer.domElement
  const pr = renderer.getPixelRatio()
  const sw = Math.min(el.width, (el.height * 16) / 9)
  const sh = (sw * 9) / 16
  thumbCam.aspect = 16 / 9
  thumbCam.position.set(-4, GROUND_Y + 12, 26)
  thumbCam.lookAt(28, GROUND_Y - 2, 50)
  thumbCam.updateProjectionMatrix()
  sky.update(dt, thumbCam.position, world)
  renderer.setViewport(0, 0, sw / pr, sh / pr)
  renderer.clear()
  renderer.render(scene, thumbCam)
  // Copy it straight away (same task, so no preserveDrawingBuffer needed).
  const g = thumbCanvas.getContext('2d')
  g.drawImage(el, 0, el.height - sh, sw, sh, 0, 0, 384, 216)
  renderer.setViewport(0, 0, el.width / pr, el.height / pr)
  const url = thumbCanvas.toDataURL('image/jpeg', 0.82)
  thumbs.set(id, url)
  hubUi.setThumb(id, url)
}

// Desktop: losing the cursor (Esc, alt-tab) pauses the match.
document.addEventListener('pointerlockchange', () => {
  if (view === 'match' && !isLocked() && !touchVisible() && !lockUnavailable()) pause()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
})
installInput(() => {
  if (view === 'match' && game.state !== 'matchEnd' && !game.paused) pause()
  else if (view === 'shop') closeShop()
  else if (view === 'hub' && document.querySelector('.h-modal.show')) hubUi.closeModal()
  else bloxity.showMenu()
}, renderer.domElement)
// Hub cursor grab stays off while a modal / the Bloxity menu needs the mouse.
const hubCursorBlocked = () => view !== 'hub' || !!document.querySelector('.h-modal.show') || document.body.classList.contains('bx-menu')
setHubLockBlocked(hubCursorBlocked)
window.addEventListener('pointerdown', () => audio.unlock(), { capture: true })
window.addEventListener('keydown', () => audio.unlock(), { capture: true })

enterHub()
resize()

// --- Loop ----------------------------------------------------------------------------------
const clock = new Clock()
// Queued for a match (the hub UI shows the matchmaking ticket).
let hubUiEl = null
const hubSearching = () => (hubUiEl ||= document.getElementById('hubui'))?.classList.contains('searching') ?? false
let first = true
let fpsT = 0
let frames = 0
renderer.setAnimationLoop(() => {
  const raw = clock.getDelta()
  const dt = Math.min(raw, 0.05) // simulation step
  const uiDt = Math.min(raw, 1) // UI timers follow the wall clock even on slow frames
  renderer.info.reset()
  if (view === 'mapselect') {
    // The vote covers the screen: no scene render, just one thumbnail per frame.
    hubUi.update(uiDt)
    stepThumbs(dt)
  } else if (view === 'shop') {
    shop.update(dt)
    renderer.clear()
    renderer.render(shop.scene, shop.camera)
  } else {
    if (view === 'hub') {
      if (isLocked() && hubCursorBlocked()) releaseLock()
      hub.update(dt)
      hubUi.update(uiDt)
      world.update()
    } else game.update(dt)
    sky.update(dt, camera.position, world)
    renderer.clear()
    renderer.render(scene, camera)
    if (view === 'match' && game.state !== 'menu' && game.player?.alive && vm.rig.visible) {
      renderer.clearDepth()
      renderer.render(vm.scene, vm.camera)
    }
  }
  // Ad breaks wait while this is on: a running match (not its results, nor a paused Firing
  // Range), the map vote, and the queue (a match can start any second).
  bloxity.setGameplay(
    (view === 'match' && game.state !== 'matchEnd' && game.state !== 'menu' && !(game.paused && !game.online)) ||
      view === 'mapselect' ||
      (view === 'hub' && hubSearching()),
  )
  if (first) {
    first = false
    bloxity.notifyFirstFrame()
    analytics.ftue('01_Loaded')
  }
  frames++
  fpsT += dt
  if (fpsT >= 0.5) {
    const text = settings.showFps || import.meta.env.DEV ? `${Math.round(frames / fpsT)} FPS · ${renderer.info.render.calls} draws` : ''
    hud.fps(text)
    hubUi.fps(text)
    frames = 0
    fpsT = 0
  }
})

window.addEventListener('beforeunload', bloxity.teardown)

if (import.meta.env.DEV) window.__game = { game, world, scene, renderer, camera, fx, hub, hubUi, input: inputState, start: startMatch, toMenu, get view() { return view } }
