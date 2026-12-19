// Touch controls, shown on coarse-pointer devices (and whenever a finger
// touches the screen; a mouse click hides them again). Everything feeds
// inputState via input.js:
//   left zone   - floating joystick -> move (full forward tilt sprints)
//   right zone  - drag -> look
//   FIRE        - hold to shoot; dragging it also aims (big, right thumb)
//   small FIRE  - left-thumb trigger above the joystick
//   JUMP, AIM (toggle), RELOAD, CROUCH (toggle)
// Weapon slots are the HUD hotbar itself (tap a slot).
import './touch.css'
import { COARSE_POINTER, TOUCH } from './config.js'
import { inputState, setTouchAds, setTouchCrouch, setTouchMove } from './input.js'

const ICONS = {
  fire: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></svg>',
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
  document.body.classList.toggle('touch-ui', on)
  if (!on) setTouchMove(0, 0, false)
}
export const touchVisible = () => visible

function installJoystick(zone) {
  const base = el('div', 'joy-base')
  const knob = el('div', 'joy-knob')
  base.appendChild(knob)
  zone.appendChild(base)
  let id = null
  let cx = 0
  let cy = 0
  let radius = 1
  const release = () => {
    id = null
    base.classList.remove('active')
    base.style.left = base.style.top = ''
    knob.style.transform = ''
    setTouchMove(0, 0, false)
  }
  zone.addEventListener('pointerdown', (e) => {
    if (!isFinger(e) || id !== null) return
    e.preventDefault()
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
  zone.addEventListener('pointercancel', (e) => e.pointerId === id && release())
}

// A drag surface that turns finger motion into look deltas.
function lookDrag(target, onDown, onUp) {
  const fingers = new Map()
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
    if (!fingers.size) onUp?.()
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
  installJoystick(left)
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

  let ads = false
  let crouch = false
  const aimBtn = button('aim', ICONS.aim, (b) => {
    ads = !ads
    b.classList.toggle('on', ads)
    setTouchAds(ads)
  })
  const crouchBtn = button('crouch', ICONS.crouch, (b) => {
    crouch = !crouch
    b.classList.toggle('on', crouch)
    setTouchCrouch(crouch)
  })
  const cluster = el('div', 'touch-cluster')
  cluster.append(
    fire,
    button('jump', ICONS.jump, () => {
      inputState.jump = true
    }),
    aimBtn,
    button('reload', ICONS.reload, () => {
      inputState.reload = true
    }),
    crouchBtn,
  )
  root.append(left, right, fire2, cluster)
  document.body.appendChild(root)

  // Reset the toggles between rounds.
  const reset = () => {
    ads = crouch = false
    aimBtn.classList.remove('on')
    crouchBtn.classList.remove('on')
    setTouchAds(false)
    setTouchCrouch(false)
    inputState.fire = false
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
  return { reset }
}
