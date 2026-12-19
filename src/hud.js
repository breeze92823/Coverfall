// DOM HUD + menus. The game pushes state in through these methods; nothing
// here reads game objects. Layout keeps clear of Bloxity's reserved
// top-left toolbar/chat rectangles (bloxity.onReservedAreas).
import './hud.css'
import { CURRENCY, GUNFEEL, TEAMS } from './config.js'
import { icon, portrait } from './icons.js'
import { itemIcon } from './items.js'
import { setQuickArt, setQuickCount } from './touch.js'
// Kill-feed / hotbar art: the shop item's rendered icon, else the painted one.
const art = (id) => itemIcon(id, 'color') || icon(id)

const $ = (tag, cls = '', html = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html) e.innerHTML = html
  return e
}
const HEART = '<svg class="heart" viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.2 1.8-2 3.3-3.2 5.4-3.2 3.6 0 5.7 3.7 4.2 7.2C19.5 16.4 12 21 12 21z"/></svg>'
const ITEM_ICONS = ['rifle', 'brick', 'tnt']

export function createHud(handlers) {
  const root = $('div')
  root.id = 'hud'
  document.body.appendChild(root)
  const game = $('div', 'ingame')
  root.appendChild(game)

  // Score bar
  const scorebar = $('div', 'scorebar outline')
  const blue = $('div', 'team blue')
  const bluePics = $('div', 'portraits')
  const blueScore = $('div', 'score', '0')
  blue.append(bluePics, blueScore)
  const timer = $('div', 'timer', '1:40')
  const orange = $('div', 'team orange')
  const orangePics = $('div', 'portraits')
  const orangeScore = $('div', 'score', '0')
  orange.append(orangePics, orangeScore)
  scorebar.append(blue, timer, orange)

  const banner = $('div', 'banner outline')
  const bigcount = $('div', 'bigcount outline')

  const crosshair = $('div', 'crosshair', '<i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="d"></i>')
  const hitmarker = $('div', 'hitmarker', '<i></i><i></i><i></i><i></i>')
  const dmgdir = $('div', 'dmgdir')
  const arcs = []
  for (let i = 0; i < 4; i++) {
    const a = $('div', 'arc')
    dmgdir.appendChild(a)
    arcs.push({ el: a, t: 0 })
  }

  const health = $('div', 'health outline', `${HEART}<div class="bar"><div class="lag"></div><div class="fill"></div></div><span class="num">120</span>`)
  const hpFill = health.querySelector('.fill')
  const hpLag = health.querySelector('.lag')
  const hpNum = health.querySelector('.num')

  const hotbar = $('div', 'hotbar outline')
  const wname = $('div', 'wname', 'Assault Rifle')
  const ammo = $('div', 'ammo', '30 / ∞')
  const reloadbar = $('div', 'reloadbar', '<i></i>')
  const slotsEl = $('div', 'slots')
  const slots = ITEM_ICONS.map((k, i) => {
    const s = $('div', 'slot', `<span class="key">${i + 1}</span><img alt="" src="${icon(k)}"><span class="n"></span>`)
    s.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      handlers.selectSlot?.(i)
    })
    slotsEl.appendChild(s)
    return s
  })
  hotbar.append(wname, ammo, reloadbar, slotsEl)

  const missions = $('div', 'missions outline')
  const topright = $('div', 'topright outline')
  const fps = $('div', 'fps')
  const killfeed = $('div', 'killfeed')
  // Touch has no Esc: this opens the pause menu (Leave match / leave the Firing Range).
  const pauseBtn = $('button', 'pausebtn', '<i></i><i></i>')
  pauseBtn.type = 'button'
  pauseBtn.setAttribute('aria-label', 'Pause')
  pauseBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    handlers.pauseReq?.()
  })
  topright.append(pauseBtn, fps, killfeed)
  const toasts = $('div', 'toasts outline')
  const vignette = $('div', 'vignette')
  const adsvig = $('div', 'adsvig')
  const scope = $('div', 'scope', '<i class="h"></i><i class="v"></i><i class="d"></i>')
  let lastScope = false
  const dmgnums = $('div', 'dmgnums outline')
  // Pooled damage numbers; one per target stacks while you keep hitting it.
  const nums = []
  for (let i = 0; i < 8; i++) {
    const el = $('div', 'dmgnum')
    dmgnums.appendChild(el)
    nums.push({ el, id: null, t: 0, total: 0, x: 0, y: 0, pop: 0 })
  }
  let lastAds = -1
  const lowhp = $('div', 'lowhp')
  const spectate = $('div', 'spectate outline')
  const hint = $('div', 'hint outline')

  game.append(lowhp, vignette, adsvig, scope, dmgnums, scorebar, banner, bigcount, crosshair, hitmarker, dmgdir, health, hotbar, missions, topright, toasts, spectate, hint)

  // --- Pause + match end (the lobby menus live in hubui.js) -----------------------------
  const pause = $('div', 'overlay dim')
  const pauseBox = $('div', 'panel pausebox')
  const resumeBtn = $('button', 'btn', 'RESUME')
  resumeBtn.type = 'button'
  resumeBtn.addEventListener('click', () => handlers.resume?.())
  const quitBtn = $('button', 'btn secondary', 'Leave match')
  quitBtn.type = 'button'
  quitBtn.addEventListener('click', () => handlers.quit?.())
  const pauseTitle = $('h2', '', 'Paused')
  pauseBox.append(pauseTitle, resumeBtn, $('div', 'row'), quitBtn)
  pause.appendChild(pauseBox)

  const end = $('div', 'overlay dim')
  const endBox = $('div', 'panel end')
  end.appendChild(endBox)
  document.body.append(pause, end)

  // --- Reserved areas (Bloxity toolbar + chat) ---------------------------------------------
  // The score bar stays on the top edge: it slides right past the toolbar row and only drops
  // below it when there is no room. The chat feed under the toolbar never pushes it down.
  let lastAreas = []
  function setReserved(areas) {
    lastAreas = areas || []
    const w = window.innerWidth
    const barW = scorebar.offsetWidth || 280
    const barH = scorebar.offsetHeight || 40
    const rightKeep = (topright.offsetWidth || 56) + 16
    let leftBottom = 0
    let left = 0
    let right = w
    let below = 0
    for (const a of lastAreas) {
      leftBottom = Math.max(leftBottom, a.top + a.height)
      if (a.top > barH + 12) continue // under the score bar's row (the chat feed)
      if (a.left < w / 2) left = Math.max(left, a.left + a.width)
      else right = Math.min(right, a.left)
      below = Math.max(below, a.top + a.height)
    }
    const lo = left + 8 + barW / 2
    const hi = Math.min(right, w - rightKeep) - 8 - barW / 2
    let x = w / 2
    let top = 0
    if (lo > hi) top = below
    else x = Math.min(Math.max(x, lo), hi)
    // Corner insets for everything else on the edges (pause / kill feed / hub icons top right,
    // stick + health bottom left, FIRE cluster + hotbar bottom right): any portal area over that
    // corner (a full-width phone toolbar, a chat or ad box elsewhere) pushes it inward. Capped so a
    // huge area can't push the controls off screen. Shared with touch.css and hubui.css.
    // Corner widths (CSS px) the edge UI uses: top-right icons / pause + kill feed, the stick and
    // small FIRE, the FIRE cluster + hotbar. Top centre = the hub wallet (only the top row counts).
    const h = window.innerHeight
    let tr = 0
    let tc = 0
    let bl = 0
    let br = 0
    for (const a of lastAreas) {
      const top = a.top
      const bottom = a.top + a.height
      const right = a.left + a.width
      if ((top + bottom) / 2 < h / 2) {
        if (right > w - 100) tr = Math.max(tr, bottom)
        if (top < 20 && a.left < w / 2 + 90 && right > w / 2 - 90) tc = Math.max(tc, bottom)
      } else {
        if (a.left < 210) bl = Math.max(bl, h - top)
        if (right > w - 290) br = Math.max(br, h - top)
      }
    }
    const cap = (v) => `${Math.round(Math.min(v, h * 0.4))}px`
    const doc = document.documentElement.style
    doc.setProperty('--rsv-tr', cap(tr))
    doc.setProperty('--rsv-tc', cap(tc))
    doc.setProperty('--rsv-bl', cap(bl))
    doc.setProperty('--rsv-br', cap(br))
    root.style.setProperty('--score-x', `${Math.round(x)}px`)
    root.style.setProperty('--reserved-top', `${top}px`)
    root.style.setProperty('--reserved-left-bottom', `${leftBottom}px`)
  }
  window.addEventListener('resize', () => setReserved(lastAreas))

  // --- State -----------------------------------------------------------------------------
  let bannerTimer = 0
  let hitT = 0
  let hitPop = 0
  let hpShown = -1
  let lastPortraitKey = ''
  const missionKey = { v: '' }

  return {
    setReserved,

    // practice: the Firing Range (its quit button reads "Leave range").
    showPause(on, practice = false) {
      pause.classList.toggle('show', on)
      if (on) {
        pauseTitle.textContent = practice ? 'Firing Range' : 'Paused'
        quitBtn.textContent = practice ? 'Leave range' : 'Leave match'
      }
    },
    showEnd(info) {
      if (!info) {
        end.classList.remove('show')
        return
      }
      const rows = info.players
        .map((p) => `<tr class="t${p.team}${p.me ? ' me' : ''}"><td>${escapeHtml(p.name)}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${Math.round(p.damage)}</td><td>${p.blocks}</td></tr>`)
        .join('')
      endBox.innerHTML = `<h2 class="${info.win ? 'win' : 'lose'}">${info.win ? 'VICTORY' : 'DEFEAT'}</h2>
        <div class="outline" style="font-size:clamp(18px,4vmin,30px);font-weight:700">${info.score[0]} - ${info.score[1]}</div>
        ${info.forfeit ? `<div class="streakline">${info.win ? 'The other team left the match' : 'Your team left the match'}</div>` : ''}
        <table><tr><th></th><th>Elims</th><th>Deaths</th><th>Damage</th><th>Blocks</th></tr>${rows}</table>
        <div class="coinsline"><img alt="" src="${icon('coin')}">+${info.coinsEarned} ${CURRENCY.name} &nbsp;(${info.coins} total)</div>
        ${info.streak > 1 ? `<div class="streakline">&#128293; ${info.streak} win streak</div>` : ''}<div class="row"></div>`
      const again = $('button', 'btn', 'PLAY AGAIN')
      again.type = 'button'
      again.addEventListener('click', () => handlers.again?.())
      const back = $('button', 'btn secondary', 'Back to hub')
      back.type = 'button'
      back.addEventListener('click', () => handlers.toMenu?.())
      const row = $('div', 'row')
      row.append(again, back)
      endBox.appendChild(row)
      end.classList.add('show')
    },

    // The player's equipped items on the hotbar.
    setKit(kit) {
      ;[kit.weapon.id, kit.ability.id, kit.utility.id].forEach((id, i) => {
        const img = slots[i].querySelector('img')
        const src = art(id)
        if (img.src !== src) img.src = src
        if (i > 0) setQuickArt(i, src)
      })
    },
    setScore(a, b) {
      blueScore.textContent = a
      orangeScore.textContent = b
    },
    setTimer(sec) {
      const t = Math.max(0, Math.ceil(sec))
      timer.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
      timer.classList.toggle('low', t <= 15)
    },
    setTimerLabel(text) {
      timer.textContent = text
      timer.classList.remove('low')
    },
    // roster: [{ team, seed, alive }]
    setRoster(roster) {
      const key = roster.map((r) => `${r.team}${r.seed}${r.alive ? 1 : 0}`).join()
      if (key === lastPortraitKey) return
      lastPortraitKey = key
      bluePics.innerHTML = ''
      orangePics.innerHTML = ''
      for (const r of roster) {
        const img = $('img', r.alive ? '' : 'dead')
        img.src = portrait(TEAMS[r.team].color, r.seed, !r.alive)
        img.alt = ''
        ;(r.team === 0 ? bluePics : orangePics).appendChild(img)
      }
      setReserved(lastAreas) // the bar's width changed
    },
    // Called when a match starts: the bar only has a size once it is shown.
    relayout() {
      setReserved(lastAreas)
    },
    setHealth(hp, max) {
      const v = Math.max(0, Math.round(hp))
      if (v === hpShown) return
      hpShown = v
      hpFill.style.transform = `scaleX(${v / max})`
      hpLag.style.transform = `scaleX(${v / max})`
      hpNum.textContent = v
      health.classList.toggle('low', v / max <= 0.35)
      lowhp.style.opacity = v / max <= 0.35 ? String(0.4 + (1 - v / max / 0.35) * 0.6) : '0'
    },
    setItems(slot, name, mag, magSize, bricks, tnt, reload) {
      wname.textContent = name
      slots.forEach((el, i) => el.classList.toggle('sel', i === slot))
      slots[1].querySelector('.n').textContent = bricks
      slots[2].querySelector('.n').textContent = tnt
      slots[1].classList.toggle('out', bricks <= 0)
      slots[2].classList.toggle('out', tnt <= 0)
      setQuickCount(1, bricks)
      setQuickCount(2, tnt)
      if (slot === 0) {
        ammo.textContent = reload > 0 ? 'Reloading...' : `${mag} / ∞`
        ammo.classList.toggle('empty', mag === 0 && reload <= 0)
      } else {
        ammo.textContent = slot === 1 ? `${bricks} left` : `${tnt} left`
        ammo.classList.toggle('empty', (slot === 1 ? bricks : tnt) <= 0)
      }
      reloadbar.classList.toggle('on', reload > 0)
      if (reload > 0) reloadbar.firstChild.style.width = `${Math.round((1 - reload) * 100)}%`
    },
    setCrosshair(gapPx, visible) {
      crosshair.style.setProperty('--gap', `${Math.round(gapPx)}px`)
      crosshair.classList.toggle('hidden', !visible)
    },
    hitmarker(head, kill) {
      hitmarker.className = `hitmarker${head ? ' head' : ''}${kill ? ' kill' : ''}`
      hitT = kill ? 0.45 : 0.22
      hitPop = kill ? 1 : head ? 0.8 : 0.5
    },
    // A scoped gun fully aimed in: the black scope ring and reticle.
    setScope(on) {
      if (on === lastScope) return
      lastScope = on
      scope.classList.toggle('on', on)
    },
    // k: 0..1 aimed in (darkens the edges). low: the mag is nearly dry.
    setAds(k, low) {
      const v = Math.round(k * GUNFEEL.adsVignette * 100) / 100
      if (v !== lastAds) {
        lastAds = v
        adsvig.style.opacity = String(v)
      }
      ammo.classList.toggle('low', !!low)
    },
    damageNumber(id, x, y, amount, head, kill) {
      let n = nums.find((q) => q.id === id && q.t > 0)
      if (!n) {
        n = nums.reduce((a, b) => (a.t <= b.t ? a : b))
        n.id = id
        n.total = 0
        n.x = x
        n.y = y
      }
      n.total += amount
      n.t = GUNFEEL.dmgNumberLife
      n.pop = 1
      // Drift toward the latest hit so it follows the target a little.
      n.x += (x - n.x) * 0.5
      n.y += (y - n.y) * 0.5
      n.el.textContent = String(n.total)
      n.el.className = `dmgnum on${head ? ' head' : ''}${kill ? ' kill' : ''}`
    },
    damageFrom(angle) {
      // angle: radians, 0 = straight ahead, positive = to the right
      let a = arcs.find((x) => x.t <= 0) || arcs[0]
      a.t = 1.1
      a.el.style.transform = `rotate(${angle}rad)`
    },
    hurt(k) {
      vignette.style.transition = 'none'
      vignette.style.opacity = String(Math.min(1, k))
      requestAnimationFrame(() => {
        vignette.style.transition = 'opacity 0.6s'
        vignette.style.opacity = '0'
      })
    },
    killfeed(killer, kTeam, victim, vTeam, weapon, head, mine) {
      const k = $('div', `k${mine ? ' mine' : ''}`)
      const w = weapon === 'fall' ? '<span>fell</span>' : `<img alt="" src="${art(weapon)}">`
      k.innerHTML = killer
        ? `<span class="t${kTeam}">${escapeHtml(killer)}</span>${w}${head ? '<span class="head">HEADSHOT</span>' : ''}<span class="t${vTeam}">${escapeHtml(victim)}</span>`
        : `<span class="t${vTeam}">${escapeHtml(victim)}</span>${w}`
      killfeed.prepend(k)
      while (killfeed.children.length > 5) killfeed.lastChild.remove()
      setTimeout(() => k.remove(), 6000)
    },
    toast(text, kind = '', withCoin = false) {
      const t = $('div', `toast ${kind}`, `${withCoin ? `<img alt="" src="${icon('coin')}">` : ''}${escapeHtml(text)}`)
      toasts.appendChild(t)
      while (toasts.children.length > 3) toasts.firstChild.remove()
      setTimeout(() => t.remove(), 1900)
    },
    banner(text, sub = '', style = '', duration = 2.2) {
      banner.className = `banner outline ${style}`
      banner.innerHTML = `${escapeHtml(text)}${sub ? `<span class="sub">${escapeHtml(sub)}</span>` : ''}`
      void banner.offsetWidth
      banner.classList.add('show')
      bannerTimer = duration
    },
    count(n) {
      bigcount.textContent = n
      bigcount.classList.remove('pop')
      void bigcount.offsetWidth
      bigcount.classList.add('pop')
    },
    // list: [{ label, progress, goal, reward, icon, done }]
    missions(list) {
      const open = list.filter((m) => !m.done)
      const done = list.length - open.length
      const key = list.map((m) => `${m.progress}${m.done}`).join()
      if (key === missionKey.v) return
      missionKey.v = key
      missions.style.display = open.length ? '' : 'none'
      missions.innerHTML = `<h3>Beginner Missions</h3>${open
        .slice(0, 3)
        .map(
          (m) => `<div class="m"><img alt="" src="${icon(m.icon)}"><span>${escapeHtml(m.label)}</span><span>${Math.min(m.progress, m.goal)} / ${m.goal}</span><span class="rew"><img alt="" src="${icon('coin')}">x${m.reward}</span><div class="prog"><i style="width:${Math.min(100, (m.progress / m.goal) * 100)}%"></i></div></div>`,
        )
        .join('')}${done ? `<div class="done">&#10004; ${done} completed</div>` : ''}`
    },
    spectating(name) {
      this.status(name ? `Spectating ${name}` : null)
    },
    // The line under the crosshair while down: who you're watching, or the redeploy countdown.
    status(text) {
      spectate.classList.toggle('on', !!text)
      if (text && spectate.textContent !== text) spectate.textContent = text
    },
    hint(text) {
      if (hint.textContent !== text) hint.textContent = text
    },
    fps(text) {
      fps.textContent = text
    },
    update(dt) {
      if (bannerTimer > 0) {
        bannerTimer -= dt
        if (bannerTimer <= 0) banner.classList.remove('show')
      }
      if (hitT > 0) {
        hitT -= dt
        hitPop = Math.max(0, hitPop - dt * 7)
        hitmarker.style.opacity = String(Math.min(1, hitT * 6))
        hitmarker.style.transform = `scale(${(1 + hitPop * 0.6).toFixed(3)})`
      } else hitmarker.style.opacity = '0'
      for (const n of nums) {
        if (n.t <= 0) continue
        n.t -= dt
        n.pop = Math.max(0, n.pop - dt * 6)
        const age = GUNFEEL.dmgNumberLife - n.t
        const rise = age * 38
        n.el.style.transform = `translate(${n.x.toFixed(1)}px, ${(n.y - rise).toFixed(1)}px) translate(-50%, -50%) scale(${(1 + n.pop * 0.45).toFixed(3)})`
        n.el.style.opacity = String(Math.min(1, n.t * 4))
        if (n.t <= 0) {
          n.el.className = 'dmgnum'
          n.id = null
        }
      }
      for (const a of arcs) {
        if (a.t > 0) {
          a.t -= dt
          a.el.style.opacity = String(Math.min(1, a.t * 1.5))
        }
      }
    },
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}
