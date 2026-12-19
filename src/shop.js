// The gun shop (Loadout): a full-screen blueprint with the selected item turning as a hologram,
// the catalogue on the left (Weapon / Ability / Utility, locked items as silhouettes), the name,
// tagline and Power / Fire Rate / Range chart on the right, and Close / Unlock (Gold Bricks) /
// Equip / Try out for free along the bottom. The 3D part is its own scene, rendered by main.js
// while the shop is open (view 'shop'); the DOM sits on top. Gold Bricks are earned money only.
import './shop.css'
import { CanvasTexture, Color, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace } from 'three'
import { CURRENCY, HUB, ITEMS, SLOTS } from './config.js'
import { icon } from './icons.js'
import { fitItem, holoItem, itemIcon, modelOf } from './items.js'

const $ = (tag, cls = '', html = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html) e.innerHTML = html
  return e
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const fmt = (n) => Math.round(n).toLocaleString()
const SLOT_LABEL = { weapon: 'Weapon', ability: 'Ability', utility: 'Utility' }
const TAB_SVG = {
  weapon: '<svg viewBox="0 0 32 32"><path d="M3 9h22l2-2h2v6h-4l-1 2H13l-2 8H6l1-8H3z"/></svg>',
  ability: '<svg viewBox="0 0 32 32"><path d="M16 3l11 4v8c0 7-5 12-11 14C10 27 5 22 5 15V7z" fill="none" stroke-width="3"/><path d="M16 9v14M11 14h10" stroke-width="3"/></svg>',
  utility: '<svg viewBox="0 0 32 32"><circle cx="15" cy="19" r="9"/><path d="M14 9V5h5v4M19 6l6-3" fill="none" stroke-width="3"/></svg>',
}
const LOCK = '<svg class="lock" viewBox="0 0 24 24"><path d="M7 10V7a5 5 0 0 1 10 0v3h1.5v11h-13V10zM9.5 10h5V7a2.5 2.5 0 0 0-5 0z"/></svg>'
const CROSS = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="13" fill="none" stroke="#fff" stroke-width="4"/><path d="M20 3v10M20 27v10M3 20h10M27 20h10" stroke="#fff" stroke-width="4"/></svg>'

// The blueprint backdrop: gradient, grid, the ruler with its corner marks, the floor's
// perspective lines, and (per item) a small side-on line drawing top right.
function backdrop(lineIcon) {
  const W = 1920
  const H = 1080
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#26395a')
  bg.addColorStop(0.72, '#3e5a80')
  bg.addColorStop(1, '#4a6890')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)
  g.strokeStyle = 'rgba(200,220,255,0.13)'
  g.lineWidth = 3
  for (let x = 0; x <= W; x += 245) {
    g.beginPath()
    g.moveTo(x + 0.5, 0)
    g.lineTo(x + 0.5, H * 0.8)
    g.stroke()
  }
  for (const y of [300, 548]) {
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(W, y)
    g.stroke()
  }
  // Floor: horizon + perspective fan.
  const hy = H * 0.8
  g.beginPath()
  g.moveTo(0, hy)
  g.lineTo(W, hy)
  g.stroke()
  for (let i = -8; i <= 8; i++) {
    g.beginPath()
    g.moveTo(W / 2 + i * 245, hy)
    g.lineTo(W / 2 + i * 245 * 2.6, H)
    g.stroke()
  }
  // Ruler with crosshair marks at both ends.
  g.strokeStyle = 'rgba(230,240,255,0.55)'
  g.lineWidth = 3
  const rx0 = 287
  const rx1 = 1633
  g.beginPath()
  g.moveTo(rx0 - 30, 75)
  g.lineTo(rx1 + 30, 75)
  g.moveTo(rx0, 40)
  g.lineTo(rx0, 780)
  g.moveTo(rx1, 40)
  g.lineTo(rx1, 790)
  g.stroke()
  g.lineWidth = 2
  for (let x = rx0; x <= rx1; x += 61) {
    g.beginPath()
    g.moveTo(x, 75)
    g.lineTo(x, (x - rx0) % 244 === 0 ? 95 : 85)
    g.stroke()
  }
  for (let y = 120; y < 420; y += 61) {
    g.beginPath()
    g.moveTo(rx0, y)
    g.lineTo(rx0 + 14, y)
    g.stroke()
  }
  for (const x of [rx0, rx1]) {
    g.beginPath()
    g.arc(x, 75, 21, 0, Math.PI * 2)
    g.stroke()
  }
  // Floor shadow under the model.
  const sh = g.createRadialGradient(W / 2, 862, 10, W / 2, 862, 330)
  sh.addColorStop(0, 'rgba(10,20,40,0.55)')
  sh.addColorStop(1, 'rgba(10,20,40,0)')
  g.save()
  g.scale(1, 0.12)
  g.fillStyle = sh
  g.beginPath()
  g.arc(W / 2, 862 / 0.12, 330, 0, Math.PI * 2)
  g.fill()
  g.restore()
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  if (lineIcon) {
    const img = new Image()
    img.onload = () => {
      g.globalAlpha = 0.85
      g.drawImage(img, 1070, 95, 420, 140)
      g.globalAlpha = 0.6
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(1075, 250)
      g.lineTo(1465, 250)
      g.moveTo(1075, 240)
      g.lineTo(1075, 260)
      g.moveTo(1465, 240)
      g.lineTo(1465, 260)
      g.stroke()
      tex.needsUpdate = true
    }
    img.src = lineIcon
  }
  return tex
}

function radar(stats) {
  const P = [[50, 12], [12, 80], [88, 80]] // Power (top), Fire Rate (left), Range (right)
  const at = (k) => P.map(([x, y]) => [50 + (x - 50) * k, 57 + (y - 57) * k])
  const ring = (k) => at(k).map((p) => p.join(',')).join(' ')
  const v = stats.map((s, i) => [50 + (P[i][0] - 50) * Math.max(0.06, s), 57 + (P[i][1] - 57) * Math.max(0.06, s)])
  return `<svg viewBox="0 0 100 96"><g fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="0.8">
    <polygon points="${ring(1)}"/><polygon points="${ring(0.66)}"/><polygon points="${ring(0.33)}"/>
    ${P.map(([x, y]) => `<line x1="50" y1="57" x2="${x}" y2="${y}"/>`).join('')}</g>
    <polygon points="${v.map((p) => p.join(',')).join(' ')}" fill="rgba(245,183,45,0.55)" stroke="#f5b72d" stroke-width="1.4"/>
    ${v.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#f5b72d"/>`).join('')}
    <text x="50" y="7" text-anchor="middle">Power</text><text x="8" y="93">Fire Rate</text><text x="92" y="93" text-anchor="end">Range</text></svg>`
}

// h: { state() -> { coins, items, loadout }, buy(id) -> result, equip(id), tryOut(id), close(), click() }
export function createShop(h) {
  const scene = new Scene()
  scene.background = new Color('#31476a')
  const camera = new PerspectiveCamera(32, 1, 0.1, 50)
  camera.position.set(0, 0.25, 6.2)
  camera.lookAt(0, 0.1, 0)
  const pivot = new Group()
  scene.add(pivot)
  const glow = new Mesh(new PlaneGeometry(4, 4), new MeshBasicMaterial({ color: '#9fd0ff', transparent: true, opacity: 0.06, depthWrite: false }))
  glow.rotation.x = -Math.PI / 2
  glow.position.y = -1.15
  scene.add(glow)
  const backdrops = new Map()

  // --- DOM ---------------------------------------------------------------------------------------------
  const root = $('div', 'shop')
  const left = $('div', 'sh-left')
  const tabs = $('div', 'sh-tabs')
  const list = $('div', 'sh-list')
  left.append(tabs, list)
  const info = $('div', 'sh-info')
  const card = $('div', 'sh-card')
  const chart = $('div', 'sh-chart')
  info.append(card, chart)
  const bar = $('div', 'sh-bar')
  const closeBtn = $('button', 'sh-x', 'X')
  const buyBtn = $('button', 'sh-buy')
  const tryBtn = $('button', 'sh-try', `${CROSS}`)
  const buyLabel = $('span', 'sh-lbl')
  const tryLabel = $('span', 'sh-lbl', 'Try out for free')
  const buyWrap = $('div', 'sh-btnwrap')
  const tryWrap = $('div', 'sh-btnwrap')
  buyWrap.append(buyBtn, buyLabel)
  tryWrap.append(tryBtn, tryLabel)
  // Try out for free opens the Firing Range: hidden with it (HUB.range).
  bar.append(closeBtn, $('i', 'sh-sep'), buyWrap, ...(HUB.range ? [tryWrap] : []))
  const toast = $('div', 'sh-toast')
  root.append(left, info, bar, toast)
  document.body.appendChild(root)
  for (const b of [closeBtn, buyBtn, tryBtn]) b.type = 'button'

  let selected = null
  let isOpen = false
  const rows = new Map()
  const sections = {}
  const tabBtns = {}
  for (const slot of SLOTS) {
    const t = $('button', 'sh-tab', TAB_SVG[slot])
    t.type = 'button'
    t.title = SLOT_LABEL[slot]
    t.addEventListener('click', () => {
      h.click?.()
      select(ITEMS[slot].find((x) => x.id === h.state().loadout[slot]) ? h.state().loadout[slot] : ITEMS[slot][0].id, true)
    })
    tabBtns[slot] = t
    tabs.appendChild(t)
    const sec = $('div', 'sh-sec')
    const head = $('div', 'sh-head', `<b>${SLOT_LABEL[slot]}</b><span></span>`)
    sec.appendChild(head)
    sections[slot] = { sec, count: head.querySelector('span') }
    for (const it of ITEMS[slot]) {
      const r = $('button', `sh-item${it.rare ? ' rare' : ''}`, `<img alt=""><span class="nm">${esc(it.name)}</span><span class="st"></span>`)
      r.type = 'button'
      r.addEventListener('click', () => {
        h.click?.()
        select(it.id)
      })
      rows.set(it.id, { el: r, it, slot })
      sec.appendChild(r)
    }
    list.appendChild(sec)
  }

  closeBtn.addEventListener('click', () => {
    h.click?.()
    h.close?.()
  })
  buyBtn.addEventListener('click', () => {
    const it = rows.get(selected)?.it
    if (!it) return
    const st = h.state()
    if (st.items.includes(it.id)) {
      if (st.loadout[rows.get(selected).slot] !== it.id) h.equip?.(it.id)
      refresh()
      return
    }
    const r = h.buy?.(it.id)
    if (r === 'bought') {
      flash(`Unlocked <b>${esc(it.name)}</b> and equipped it!`)
      pivot.scale.setScalar(1.15)
    } else if (r === 'poor') {
      flash(`Need ${fmt(it.price - st.coins)} more ${CURRENCY.name}. Do missions and win matches to earn them!`)
      buyBtn.classList.remove('shake')
      void buyBtn.offsetWidth
      buyBtn.classList.add('shake')
    }
    refresh()
  })
  tryBtn.addEventListener('click', () => {
    h.click?.()
    if (selected) h.tryOut?.(selected)
  })

  function flash(html) {
    toast.innerHTML = html
    toast.classList.remove('on')
    void toast.offsetWidth
    toast.classList.add('on')
  }

  // Drag to turn the hologram.
  let drag = null
  let yaw = 0 // the player's drag; a gentle sway plays on top
  let t = 0
  window.addEventListener('pointerdown', (e) => {
    if (!isOpen || e.target.tagName !== 'CANVAS') return
    drag = { id: e.pointerId, x: e.clientX }
  })
  window.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return
    yaw += (e.clientX - drag.x) * 0.01
    drag.x = e.clientX
  })
  window.addEventListener('pointerup', (e) => {
    if (drag?.id === e.pointerId) drag = null
  })

  function select(id, scroll = false) {
    selected = id
    const { it, slot, el } = rows.get(id)
    for (const r of rows.values()) r.el.classList.toggle('sel', r.it.id === id)
    for (const s of SLOTS) tabBtns[s].classList.toggle('on', s === slot)
    if (scroll) sections[slot].sec.scrollIntoView({ block: 'start', behavior: 'smooth' })
    else el.scrollIntoView({ block: 'nearest' })
    // Hologram.
    pivot.clear()
    const gun = !!modelOf(id).muzzle || !!modelOf(id).side
    const holo = fitItem(holoItem(id), id, gun ? (modelOf(id).side ? 2.6 : 3.3) : 1.9)
    holo.rotation.set(gun ? 0 : 0.35, gun ? Math.PI / 2 : 0, gun ? -0.38 : 0)
    pivot.add(holo)
    yaw = 0
    let bgTex = backdrops.get(id)
    if (!bgTex) backdrops.set(id, (bgTex = backdrop(gun ? itemIcon(id, 'lines') : null)))
    scene.background = bgTex
    card.innerHTML = `<h2 class="${it.rare ? 'rare' : ''}">${esc(it.name)}</h2><i>${esc(it.tag)}</i>`
    chart.innerHTML = it.stats ? radar(it.stats) : ''
    chart.style.display = it.stats ? '' : 'none'
    refresh()
  }

  function refresh() {
    const st = h.state()
    for (const slot of SLOTS) {
      const owned = ITEMS[slot].filter((x) => st.items.includes(x.id)).length
      sections[slot].count.textContent = `${owned}/${ITEMS[slot].length}`
    }
    for (const { el, it, slot } of rows.values()) {
      const own = st.items.includes(it.id)
      const img = el.querySelector('img')
      const src = itemIcon(it.id, own ? 'color' : 'dark')
      if (img.getAttribute('src') !== src) img.setAttribute('src', src)
      el.classList.toggle('locked', !own)
      el.querySelector('.st').innerHTML = own ? (st.loadout[slot] === it.id ? '<b class="eq">EQUIPPED</b>' : '') : LOCK
    }
    const r = rows.get(selected)
    if (!r) return
    const own = st.items.includes(r.it.id)
    const eq = st.loadout[r.slot] === r.it.id
    buyBtn.className = `sh-buy${own ? (eq ? ' done' : ' equip') : st.coins < r.it.price ? ' poor' : ''}`
    buyBtn.innerHTML = own ? (eq ? '&#10004;' : 'Equip') : `<img alt="" src="${icon('coin')}">${fmt(r.it.price)}`
    buyLabel.textContent = own ? (eq ? 'Equipped' : 'Owned') : 'Unlock now!'
    tryWrap.style.visibility = own && eq ? 'hidden' : ''
  }

  return {
    scene,
    camera,
    get isOpen() {
      return isOpen
    },
    open(id) {
      isOpen = true
      toast.classList.remove('on')
      document.body.classList.add('in-shop')
      const st = h.state()
      select(id && rows.has(id) ? id : st.loadout.weapon, true)
    },
    close() {
      isOpen = false
      document.body.classList.remove('in-shop')
      pivot.clear()
    },
    refresh,
    resize(w, hgt) {
      camera.aspect = w / hgt
      // Narrow screens: pull back so long guns still fit.
      camera.position.z = w / hgt < 1 ? 6.2 / Math.max(0.5, w / hgt) : 6.2
      // Portrait: the model sits in the band between the name card and the catalogue.
      camera.position.y = w / hgt < 1 ? -0.9 : 0.25
      camera.lookAt(0, w / hgt < 1 ? -0.75 : 0.1, 0)
      camera.updateProjectionMatrix()
    },
    update(dt) {
      t += dt
      pivot.rotation.y = yaw + Math.sin(t * 0.6) * (drag ? 0 : 0.3)
      pivot.position.y = 0.15 + Math.sin(performance.now() / 900) * 0.04
      const s = pivot.scale.x + (1 - pivot.scale.x) * Math.min(1, dt * 6)
      pivot.scale.setScalar(s)
    },
  }
}
