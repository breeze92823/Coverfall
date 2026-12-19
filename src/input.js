// Keyboard + mouse into inputState. Mouse look while pointer-locked (click on
// the world grabs it, Esc releases). Touch controls (touch.js) write the same
// state, so game code is input-agnostic. Edge-triggered fields (jump, reload,
// slot, cycle, firePressed) are cleared by the game after reading.
export const inputState = {
  move: { x: 0, z: 0 }, // x = strafe (+ right), z = forward (+ forward)
  look: { dx: 0, dy: 0 }, // raw pixels since the game last read them
  sprint: false,
  crouch: false,
  fire: false, // held
  firePressed: false, // edge
  ads: false, // held (mouse) or toggled (touch)
  jump: false, // edge
  jumpHeld: false, // held (Space or the touch JUMP button): keeps climbing a ladder
  reload: false, // edge
  slot: -1, // edge: 0..2
  cycle: 0, // edge: wheel +1 / -1
  zoom: 0, // hub: wheel steps since the hub last read them
  touchSprint: false,
  quick: -1, // touch quick button held: that slot (1 ability, 2 utility) is out and previewed
  quickUse: -1, // edge: the quick button was released, use that slot once
  touch: false, // touch controls are showing (aim assist)
}

// Hub mode: no pointer lock; dragging on the world with either mouse button orbits the camera
// and the wheel zooms (hub.js). Matches use pointer lock as before.
let hubMode = false
let hubDrag = false
// Hub: click the world to grab the cursor (mouse look), Esc releases it. main.js says when the
// cursor must stay free (modals, menus).
let hubLockBlocked = () => false
export const setHubLockBlocked = (fn) => (hubLockBlocked = fn)
export const hubLockWanted = () => hubMode && !hubLockBlocked()
let lastUnlock = -1e9
export function setHubMode(on) {
  hubMode = on
  hubDrag = false
  if (on) releaseLock()
}

const held = new Set()
const keyActions = new Map()
let canvas = null
let enabled = true
const touch = { x: 0, z: 0 }

export const isLocked = () => !!canvas && document.pointerLockElement === canvas
// Where pointer lock is refused (sandboxed frames), mouse drag looks and clicks fire.
let lockFailed = false
export const lockUnavailable = () => lockFailed
export function requestLock() {
  if (!canvas || isLocked()) return
  if (!canvas.requestPointerLock) {
    lockFailed = true
    return
  }
  try {
    const r = canvas.requestPointerLock({ unadjustedMovement: true })
    if (r instanceof Promise) {
      r.catch(() => {
        const r2 = canvas.requestPointerLock()
        if (r2 instanceof Promise) r2.catch(() => (lockFailed = true))
      })
    }
  } catch {
    lockFailed = true
  }
}
export function releaseLock() {
  if (isLocked()) document.exitPointerLock?.()
}

export function onKey(code, fn) {
  keyActions.set(code, fn)
}

// Menus turn gameplay input off (keys still reach their handlers).
export function setEnabled(on) {
  enabled = on
  if (!on) clearHeld()
}

// Mouse buttons are read from the event's bitmask: while one button is held, the
// browser reports another button's press/release only as a pointermove with new
// buttons (no pointerdown/up), so firing while aiming needs this.
let mouseButtons = 0
let swallowClick = false // the click that grabbed the cursor doesn't fire
function syncButtons(buttons) {
  if (swallowClick) {
    if (buttons === 0) swallowClick = false
    return
  }
  const left = (buttons & 1) !== 0
  if (left && !(mouseButtons & 1)) inputState.firePressed = true
  inputState.fire = left
  inputState.ads = (buttons & 2) !== 0 || touchAds
  mouseButtons = buttons
}

function clearHeld() {
  held.clear()
  mouseButtons = 0
  inputState.fire = false
  inputState.ads = inputState.ads && touchAds
  inputState.jump = false
  inputState.crouch = false
  recomputeMove()
}
let touchAds = false
export function setTouchAds(on) {
  touchAds = on
  inputState.ads = on
}

function recomputeMove() {
  let x = 0
  let z = 0
  if (held.has('KeyW') || held.has('ArrowUp')) z += 1
  if (held.has('KeyS') || held.has('ArrowDown')) z -= 1
  if (held.has('KeyD') || held.has('ArrowRight')) x += 1
  if (held.has('KeyA') || held.has('ArrowLeft')) x -= 1
  inputState.move.x = Math.max(-1, Math.min(1, x + touch.x))
  inputState.move.z = Math.max(-1, Math.min(1, z + touch.z))
  inputState.sprint = held.has('ShiftLeft') || held.has('ShiftRight') || inputState.touchSprint
  inputState.crouch = held.has('KeyC') || held.has('ControlLeft') || touchCrouch
  inputState.jumpHeld = held.has('Space') || touchJump
}
let touchJump = false
export function setTouchJump(on) {
  touchJump = on
  recomputeMove()
}
let touchCrouch = false
export function setTouchCrouch(on) {
  touchCrouch = on
  recomputeMove()
}

export function setTouchMove(x, z, sprint) {
  touch.x = x
  touch.z = z
  inputState.touchSprint = sprint
  recomputeMove()
}

export function install(onEscape, canvasEl) {
  canvas = canvasEl
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return
    if (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Tab') e.preventDefault()
    if (e.repeat) return
    if (e.code === 'Escape') {
      // Esc while the hub cursor is grabbed (or in the same instant the browser released it)
      // only releases the cursor; the Bloxity menu needs a second press.
      if (hubMode && (isLocked() || performance.now() - lastUnlock < 200)) {
        releaseLock()
        return
      }
      onEscape()
      return
    }
    keyActions.get(e.code)?.()
    if (!enabled) return
    held.add(e.code)
    if (e.code === 'Space') inputState.jump = true
    if (e.code === 'KeyR') inputState.reload = true
    if (e.code === 'Digit1') inputState.slot = 0
    if (e.code === 'Digit2') inputState.slot = 1
    if (e.code === 'Digit3') inputState.slot = 2
    if (e.code === 'KeyQ') inputState.cycle = -1
    if (e.code === 'KeyE') inputState.cycle = 1
    recomputeMove()
  })
  window.addEventListener('keyup', (e) => {
    held.delete(e.code)
    recomputeMove()
  })
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return
    if (e.target !== canvas) return
    if (hubMode) {
      hubDrag = true
      return
    }
    if (!isLocked() && !lockFailed) {
      requestLock() // the first click only grabs the cursor
      swallowClick = true
      return
    }
    if (!enabled) return
    syncButtons(e.buttons)
  })
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') return
    if (hubMode) {
      hubDrag = hubDrag && e.buttons !== 0
      // A click on the world grabs the cursor (after the tap handlers had their say).
      if (e.target === canvas && !isLocked() && !lockFailed) {
        setTimeout(() => {
          if (hubMode && !hubLockBlocked()) requestLock()
        }, 0)
      }
      return
    }
    syncButtons(e.buttons)
  })
  document.addEventListener('pointerlockerror', () => (lockFailed = true))
  window.addEventListener('pointermove', (e) => {
    if (!enabled || e.pointerType !== 'mouse') return
    if (hubMode) {
      if (isLocked() || (hubDrag && e.buttons)) {
        inputState.look.dx += e.movementX || 0
        inputState.look.dy += e.movementY || 0
      }
      return
    }
    // A second button pressed or released while one is held arrives only here.
    if (e.buttons !== mouseButtons && (isLocked() || lockFailed)) syncButtons(e.buttons)
    if (!isLocked() && !(lockFailed && e.buttons)) return
    inputState.look.dx += e.movementX || 0
    inputState.look.dy += e.movementY || 0
  })
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.target !== canvas || !enabled) return
      e.preventDefault()
      if (hubMode) inputState.zoom += e.deltaY > 0 ? 1 : -1
      else inputState.cycle = e.deltaY > 0 ? 1 : -1
    },
    { passive: false },
  )
  window.addEventListener('contextmenu', (e) => e.preventDefault())
  window.addEventListener('blur', clearHeld)
  document.addEventListener('pointerlockchange', () => {
    if (!isLocked()) {
      lastUnlock = performance.now()
      inputState.fire = false
      inputState.ads = touchAds
      mouseButtons = 0
    }
  })
}
