// Touch controls, shown on coarse-pointer devices (and whenever a finger
// touches the screen; a mouse click hides them again). Everything feeds
// inputState via input.js:
//   left zone   - floating joystick -> move (full forward tilt sprints; drag on up to the
//                 lock and let go to keep sprinting, touch the stick again to stop)
//   right zone  - drag -> look
//   FIRE        - hold to shoot; dragging it also aims (big, right thumb)
//   small FIRE  - left-thumb trigger above the joystick
//   JUMP, AIM (tap toggles, or hold: setAimHold), RELOAD, CROUCH (toggle)
//   ABILITY / UTILITY quick buttons - hold to take it out (preview, drag aims), release to use
//                 it once; the weapon comes back by itself (game.js quickBack)
// Weapon slots are the HUD hotbar itself (tap a slot).
import './touch.css'
import { COARSE_POINTER, TOUCH } from './config.js'
import { inputState, setTouchAds, setTouchCrouch, setTouchMove, setTouchJump } from './input.js'

const ICONS = {
  fire: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  jump: '<svg viewBox="0 0 24 24"><path d="M12 19V6M6 11l6-6 6 6"/></svg>',
  aim: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/></svg>',
  reload: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v5h5"/></svg>',
  crouch: '<svg viewBox="0 0 24 24"><path d="M12 5v9M6 13l6 6 6-6"/></svg>',
}

function el(tag, className, html = '') {
  const e = document.createElement(tag)
  e.className = className
  e.innerHTML = html
  return e
}

const isFinger = (e) => e.pointerType === 'touch' || e.pointerType === 'pen'

function capture(zone, id) {
  try {
    zone.setPointerCapture(id)
  } catch {
    // The pointer is already gone; the zone still works without capture.
  }
}

let visible = false
function setVisible(on) {
  visible = on
  inputState.touch = on
  document.body.classList.toggle('touch-ui', on)
  if (!on) setTouchMove(0, 0, false)
}
export const touchVisible = () => visible

// Aim button: tap toggles (default) or hold to aim.
let aimHold = false
export const setAimHold = (on) => (aimHold = !!on)

// Quick buttons show the equipped ability / utility and its charges (hud.js keeps them current).
const quick = { btns: null }
export function setQuickArt(slot, src) {
  const img = quick.btns?.[slot - 1]?.querySelector('img')
  if (img && src && img.getAttribute('src') !== src) img.src = src
}
export function setQuickCount(slot, n) {
  const b = quick.btns?.[slot - 1]
  if (!b) return
  const t = String(n)
  const span = b.firstChild.nextSibling
  if (span.textContent !== t) span.textContent = t
  b.classList.toggle('out', n <= 0)
}

function installJoystick(zone) {
  const base = el('div', 'joy-base')
  const knob = el('div', 'joy-knob')
  const lock = el('div', 'joy-lock', ICONS.lock)
  base.append(knob, lock)
  zone.appendChild(base)
  let id = null
  let cx = 0
  let cy = 0
  let radius = 1
  let armed = false
  let locked = false
  const unlock = () => {
    if (!locked) return
    locked = false
    base.classList.remove('locked')
    knob.style.transform = ''
    setTouchMove(0, 0, false)
  }
  const release = () => {
    id = null
    base.classList.remove('active', 'sprint', 'armed')
    base.style.left = base.style.top = ''
    if (armed) {
      // Sprint lock: keep running forward at full speed with the thumb off the stick.
      armed = false
      locked = true
      base.classList.add('locked')
      knob.style.transform = `translate(0, ${-radius}px)`
      setTouchMove(0, 1, true)
      return
    }
    knob.style.transform = ''
    setTouchMove(0, 0, false)
  }
  zone.addEventListener('pointerdown', (e) => {
    if (!isFinger(e) || id !== null) return
    e.preventDefault()
    unlock()
    id = e.pointerId
    capture(zone, id)
    const zr = zone.getBoundingClientRect()
    radius = base.offsetWidth / 2
    cx = e.clientX
    cy = e.clientY
    base.style.left = `${cx - zr.left}px`
    base.style.top = `${cy - zr.top}px`
    base.classList.add('active')
  })
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return
    let dx = e.clientX - cx
    let dy = e.clientY - cy
    // Dragged well past the top of the ring (matches only): letting go locks the sprint.
    armed = !document.body.classList.contains('in-hub') && -dy > radius * TOUCH.sprintLockAt && Math.abs(dx) < radius
    base.classList.toggle('armed', armed)
    const len = Math.hypot(dx, dy)
    if (len > radius) {
      dx *= radius / len
      dy *= radius / len
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`
    const mag = Math.min(len / radius, 1)
    const live = mag < TOUCH.deadZone ? 0 : (mag - TOUCH.deadZone) / (1 - TOUCH.deadZone)
    const k = len > 0 ? live / Math.min(len, radius) : 0
    const sprint = live >= TOUCH.sprintAt && -dy > Math.abs(dx) * 1.5
    base.classList.toggle('sprint', sprint)
    setTouchMove(dx * k, -dy * k, sprint)
  })
  zone.addEventListener('pointerup', (e) => e.pointerId === id && release())
  zone.addEventListener('pointercancel', (e) => {
    if (e.pointerId !== id) return
    armed = false
    release()
  })
  // Forget a finger that will never report lifting (an ad break took the screen).
  const cancel = () => {
    armed = false
    if (id !== null) release()
    unlock()
  }
  return { unlock, cancel }
}

// A drag surface that turns finger motion into look deltas.
const dragClears = []
function lookDrag(target, onDown, onUp) {
  const fingers = new Map()
  dragClears.push(() => {
    if (!fingers.size) return
    fingers.clear()
    onUp?.(true)
  })
  target.addEventListener('pointerdown', (e) => {
    if (!isFinger(e)) return
    e.preventDefault()
    e.stopPropagation()
    capture(target, e.pointerId)
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    onDown?.()
  })
  target.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId)
    if (!f) return
    inputState.look.dx += (e.clientX - f.x) * TOUCH.lookScale
    inputState.look.dy += (e.clientY - f.y) * TOUCH.lookScale
    f.x = e.clientX
    f.y = e.clientY
  })
  const lift = (e) => {
    if (!fingers.delete(e.pointerId)) return
    if (!fingers.size) onUp?.(e.type === 'pointercancel')
  }
  target.addEventListener('pointerup', lift)
  target.addEventListener('pointercancel', lift)
}

function button(className, html, down, up) {
  const b = el('button', `touch-btn ${className}`, html)
  b.type = 'button'
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    down?.(b)
  })
  if (up) {
    b.addEventListener('pointerup', (e) => {
      e.preventDefault()
      up(b)
    })
    b.addEventListener('pointercancel', () => up(b))
  }
  return b
}

export function installTouch() {
  const root = el('div', 'touch-root')
  const left = el('div', 'touch-zone touch-left')
  const right = el('div', 'touch-zone touch-right')
  const stick = installJoystick(left)
  lookDrag(right)

  const fireDown = () => {
    inputState.fire = true
    inputState.firePressed = true
  }
  const fireUp = () => {
    inputState.fire = false
  }
  const fire = el('div', 'touch-btn fire', `${ICONS.fire}`)
  lookDrag(fire, fireDown, fireUp)
  const fire2 = el('div', 'touch-btn fire2', `${ICONS.fire}`)
  lookDrag(fire2, fireDown, fireUp)

  // Quick ability / utility: hold = out + preview (dragging aims), release = use once.
  const quickBtns = [1, 2].map((slot) => {
    const q = el('div', `touch-btn quick q${slot}`, '<img alt=""><span class="n"></span>')
    lookDrag(
      q,
      () => {
        inputState.quick = slot
        q.classList.add('on')
      },
      (cancelled) => {
        inputState.quick = -1
        if (!cancelled) inputState.quickUse = slot
        q.classList.remove('on')
      },
    )
    return q
  })
  quick.btns = quickBtns

  let ads = false
  let crouch = false
  const setAds = (b, on) => {
    ads = on
    b.classList.toggle('on', ads)
    setTouchAds(ads)
  }
  const aimBtn = button(
    'aim',
    ICONS.aim,
    (b) => setAds(b, aimHold ? true : !ads),
    (b) => aimHold && setAds(b, false),
  )
  const crouchBtn = button('crouch', ICONS.crouch, (b) => {
    crouch = !crouch
    b.classList.toggle('on', crouch)
    setTouchCrouch(crouch)
  })
  const cluster = el('div', 'touch-cluster')
  cluster.append(
    fire,
    button(
      'jump',
      ICONS.jump,
      () => {
        inputState.jump = true
        setTouchJump(true)
      },
      () => setTouchJump(false),
    ),
    aimBtn,
    button('reload', ICONS.reload, () => {
      inputState.reload = true
    }),
    crouchBtn,
    ...quickBtns,
  )
  root.append(left, right, fire2, cluster)
  document.body.appendChild(root)

  // Reset the toggles between rounds.
  const reset = () => {
    ads = crouch = false
    stick.unlock()
    inputState.quick = inputState.quickUse = -1
    for (const q of quickBtns) q.classList.remove('on')
    aimBtn.classList.remove('on')
    crouchBtn.classList.remove('on')
    setTouchAds(false)
    setTouchCrouch(false)
    inputState.fire = false
  }

  // Let go of everything (an ad break covers the screen; fingers lift without a pointerup).
  const releaseAll = () => {
    stick.cancel()
    for (const clear of dragClears) clear()
    reset()
    setTouchMove(0, 0, false)
    inputState.fire = false
    setTouchJump(false)
  }

  setVisible(COARSE_POINTER)
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (isFinger(e)) setVisible(true)
      else if (e.pointerType === 'mouse') setVisible(false)
    },
    { capture: true },
  )
  return { reset, releaseAll }
}
