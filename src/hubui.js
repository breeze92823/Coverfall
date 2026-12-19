// Hub UI (pure DOM): the Gold Brick wallet + tip, Beginner Missions, the Play button with its
// party row, the Missions / Loadout dock, the matchmaking ticket, the full-screen Select Map vote,
// and the modals (missions, free rewards, match settings, leaderboards, settings,
// the Firing Range prompt). Game state comes in through handlers.state(); actions go out through
// handlers. Shown while body.in-hub (Select Map while body.in-mapselect).
import './hubui.css'
import { CURRENCY, FREE_REWARD, MAPS, MATCH, MATCHMAKING, NET, TEAMS } from './config.js'
import { icon, portrait } from './icons.js'

const $ = (tag, cls = '', html = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html) e.innerHTML = html
  return e
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const fmt = (n) => Math.round(n).toLocaleString()
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const wait = (ms) => {
  const m = Math.ceil(ms / 60000)
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`
}
const btn = (cls, html, onClick) => {
  const b = $('button', cls, html)
  b.type = 'button'
  b.addEventListener('click', (e) => {
    e.stopPropagation()
    onClick(e)
  })
  return b
}

export function createHubUi(h) {
  const root = $('div')
  root.id = 'hubui'
  document.body.appendChild(root)
  const click = () => h.click?.()

  // --- Top: wallet + tip ---------------------------------------------------------------------------
  const top = $('div', 'h-top')
  const wallet = $('div', 'h-wallet', `<img alt="" src="${icon('coin')}"><span>0</span>`)
  const walletNum = wallet.querySelector('span')
  const tip = $('div', 'h-bubble up', `Do <b>missions</b>, earn ${CURRENCY.name.toLowerCase()}!`)
  const ticket = $('div', 'h-ticket')
  top.append(wallet, tip, ticket)

  // --- Top right: fps + leaderboards + settings ---------------------------------------------------
  const tr = $('div', 'h-tr')
  const fpsEl = $('div', 'h-fps')
  tr.append(
    fpsEl,
    btn('h-iconbtn', `<img alt="Leaderboards" src="${icon('players')}">`, () => openModal('players')),
    btn('h-iconbtn', `<img alt="Settings" src="${icon('gear')}">`, () => openModal('settings')),
  )

  // --- Left: Beginner Missions ---------------------------------------------------------------------
  const missionsEl = $('div', 'h-missions')
  missionsEl.addEventListener('click', () => openModal('missions'))

  // --- Bottom: ready bubble, play row, dock ----------------------------------------------------------
  const bottom = $('div', 'h-bottom')
  const ready = $('div', 'h-bubble down', 'Ready? Jump into a match!')
  const playRow = $('div', 'h-playrow')
  const playBtn = btn('h-play', 'Play', () => startSearch('button'))
  const party = $('div', 'h-party')
  const meAvatar = $('div', 'h-avatar', `<img alt="" src="${portrait(TEAMS[0].color, 0, false)}">`)
  const plus = btn('h-plus', '+', () => openModal('party'))
  party.append(meAvatar, plus)
  playRow.append(playBtn, party)
  const dock = $('div', 'h-dock')
  const missionsBtn = btn('h-dockbtn', `<img alt="" src="${icon('clipboard')}"><span>Missions</span><i class="badge"></i>`, () => openModal('missions'))
  const loadoutBtn = btn('h-dockbtn', `<img alt="" src="${icon('loadout')}"><span>Loadout</span>`, () => {
    click()
    h.openShop?.()
  })
  dock.append(missionsBtn, $('div', 'h-sep'), loadoutBtn)
  bottom.append(ready, playRow, dock)

  const toastBox = $('div', 'h-toasts')
  root.append(top, tr, missionsEl, bottom, toastBox)

  // --- Modals ----------------------------------------------------------------------------------------
  const modal = $('div', 'h-modal')
  const card = $('div', 'h-card')
  const cardHead = $('div', 'h-cardhead')
  const cardTitle = $('h2')
  const cardBody = $('div', 'h-cardbody')
  cardHead.append(cardTitle, btn('h-close', '&times;', () => closeModal()))
  card.append(cardHead, cardBody)
  modal.appendChild(card)
  modal.addEventListener('pointerdown', (e) => {
    if (e.target === modal) closeModal()
  })
  document.body.appendChild(modal)
  let openName = ''

  // --- Select Map ---------------------------------------------------------------------------------
  const ms = $('div', 'h-mapselect')
  const msVs = $('div', 'ms-vs')
  const msTitle = $('div', 'ms-title', 'Select Map')
  const msLine = $('div', 'ms-line', '<i></i>')
  const msBar = msLine.querySelector('i')
  const msGrid = $('div', 'ms-grid')
  const msHint = $('div', 'ms-hint')
  const msClose = btn('ms-close', '&times;', () => {
    click()
    h.leaveMapSelect?.()
  })
  ms.append(msVs, msClose, msTitle, msLine, msGrid, msHint)
  document.body.appendChild(ms)
  const cards = new Map()
  for (const m of [{ id: 'random', name: 'Random' }, ...MAPS]) {
    const c = btn('ms-card', `<div class="th">${m.id === 'random' ? `<img class="dice" alt="" src="${icon('dice')}">` : '<span class="spin"></span>'}</div><span>${esc(m.name)}</span>`, () => chooseMap(m.id))
    cards.set(m.id, c)
    msGrid.appendChild(c)
  }

  // --- State ---------------------------------------------------------------------------------------
  const opts = { teamSize: MATCH.defaultTeamSize }
  let mm = null // matchmaking (real players only, the server's queue): { source, t, count, need }
  let pick = null // map vote: { t, total, lobby, chosen }
  let shownCoins = -1
  let missionKey = ''
  let net = null
  let help = ''
  let prompt = null // the Firing Range card
  let rangeAsk = false

  // --- Wallet + missions --------------------------------------------------------------------------
  function refresh() {
    const st = h.state()
    if (st.coins !== shownCoins) {
      if (shownCoins >= 0 && st.coins > shownCoins) {
        wallet.classList.remove('pop')
        void wallet.offsetWidth
        wallet.classList.add('pop')
      }
      shownCoins = st.coins
      walletNum.textContent = fmt(st.coins)
    }
    const key = st.missions.map((m) => `${m.progress}${m.done}`).join()
    if (key !== missionKey) {
      missionKey = key
      const open = st.missions.filter((m) => !m.done)
      const done = st.missions.length - open.length
      missionsEl.style.display = open.length ? '' : 'none'
      missionsEl.innerHTML = `<h3><img alt="" src="${icon('clipboard')}">Beginner Missions</h3>${open
        .slice(0, 3)
        .map(
          (m) => `<div class="m"><img alt="" src="${icon(m.icon)}"><div class="lbl"><span>${esc(m.label)}</span><i class="bar"><b style="width:${Math.min(100, (m.progress / m.goal) * 100)}%"></b></i></div><span class="cnt">${Math.min(m.progress, m.goal)}<small> / ${m.goal}</small></span><span class="rew"><img alt="" src="${icon('coin')}"><small>x${m.reward}</small></span></div>`,
        )
        .join('')}${done ? `<div class="done"><b>&#10004;</b> ${done} completed</div>` : ''}`
      const badge = missionsBtn.querySelector('.badge')
      badge.textContent = open.length ? String(Math.min(9, open.length)) : ''
      badge.style.display = open.length ? '' : 'none'
    }
    meAvatar.title = st.name
    const pfp = h.pfp?.()
    const img = meAvatar.querySelector('img')
    if (pfp && img.getAttribute('src') !== pfp) {
      img.setAttribute('src', pfp)
      img.style.imageRendering = 'auto'
    }
    if (openName && openName !== 'settings') renderModal(openName)
  }

  function toast(html) {
    const t = $('div', 'h-toast', html)
    toastBox.appendChild(t)
    while (toastBox.children.length > 3) toastBox.firstChild.remove()
    setTimeout(() => t.remove(), 2200)
  }

  // --- Matchmaking ----------------------------------------------------------------------------------
  // No bots: the server's queue waits until enough real players want the same mode.
  function startSearch(source) {
    if (mm || pick) return
    click()
    if (!h.canQueue?.()) {
      toast('Matches need the game server: reconnecting, try again in a moment')
      return
    }
    closeModal()
    hidePrompt()
    mm = { source, t: 0, count: 1, need: opts.teamSize * 2 }
    root.classList.add('searching')
    h.queue?.(opts.teamSize)
    drawTicket()
  }
  // matched: the server already took this player out of the queue (into a match).
  function cancelSearch(matched = false) {
    if (!mm) return
    mm = null
    if (!matched) h.unqueue?.()
    root.classList.remove('searching')
    ticket.innerHTML = ''
    tkFill = tkTime = null
  }
  // The ticket is built once per search; each frame only touches the two text nodes that change.
  let tkFill = null
  let tkTime = null
  function drawTicket() {
    if (!mm) return
    if (!tkFill || !ticket.firstChild) {
      ticket.innerHTML = `<div class="spinner"></div><div class="tx"><small></small><b>Classic ${opts.teamSize}v${opts.teamSize}</b></div><div class="tm"></div>`
      tkFill = ticket.querySelector('small')
      tkTime = ticket.querySelector('.tm')
      ticket.appendChild(
        btn('tx-x', '&times;', () => {
          click()
          cancelSearch()
        }),
      )
    }
    const f = `Waiting for players... ${Math.min(mm.count, mm.need)}/${mm.need}`
    if (tkFill.textContent !== f) tkFill.textContent = f
    const t = clock(mm.t)
    if (tkTime.textContent !== t) tkTime.textContent = t
  }

  // --- Select Map ------------------------------------------------------------------------------------
  // lobby: the server's matchFound { teamSize, you, pickMs, players: [{ id, name, team, pfp }] }.
  // This player's team is drawn on the left.
  function showMapSelect(lobby) {
    const total = (lobby.pickMs || MATCHMAKING.mapPickTime * 1000) / 1000
    pick = { t: total, total, lobby, chosen: null }
    const me = lobby.players.find((p) => p.id === lobby.you)
    const mine = me?.team ?? 0
    const face = (p, i) => {
      const src = /^https?:\/\//.test(p.pfp || '') ? esc(p.pfp) : portrait(TEAMS[p.team].color, p.id === lobby.you ? 0 : 1 + ((i * 3 + p.team * 2) % 5), false)
      return `<figure title="${esc(p.name)}"><img alt="" src="${src}"><figcaption>${esc(p.id === lobby.you ? 'You' : p.name)}</figcaption></figure>`
    }
    const side = (team) => lobby.players.filter((p) => p.team === team).map(face).join('')
    msVs.innerHTML = `<div class="side">${side(mine)}</div><b>VS</b><div class="side">${side(1 - mine)}</div>`
    for (const c of cards.values()) c.classList.remove('on')
    msHint.textContent = `Classic ${lobby.teamSize}v${lobby.teamSize} · Real players`
    document.body.classList.add('in-mapselect')
  }
  function hideMapSelect() {
    pick = null
    document.body.classList.remove('in-mapselect')
  }
  function setThumb(id, url) {
    const th = cards.get(id)?.querySelector('.th')
    if (th) th.innerHTML = `<img alt="" src="${url}">`
  }
  // This player's vote; the server starts the match once everyone voted or time ran out.
  function chooseMap(id) {
    if (!pick || pick.chosen) return
    click()
    pick.chosen = id
    cards.get(id)?.classList.add('on')
    msHint.textContent = 'Waiting for the other players to vote...'
    h.vote?.(id)
  }

  // --- Prompts -------------------------------------------------------------------------------------
  function showPrompt() {
    if (prompt || mm) return
    prompt = $('div', 'h-prompt', `<b>Firing Range</b><span>Practice on targets with your rifle, brick walls and TNT. No rewards for hits, but wall and TNT missions count.</span>`)
    const row = $('div', 'row')
    row.append(
      btn('h-btn green', 'Enter', () => {
        click()
        hidePrompt()
        h.practice?.()
      }),
      btn('h-btn', 'Not now', () => {
        click()
        hidePrompt()
      }),
    )
    prompt.appendChild(row)
    root.appendChild(prompt)
  }
  function hidePrompt() {
    prompt?.remove()
    prompt = null
  }

  // --- Modals ---------------------------------------------------------------------------------------
  function openModal(name) {
    if (pick) return
    click()
    openName = name
    renderModal(name)
    modal.classList.add('show')
    h.setFrozen?.(true)
  }
  function closeModal() {
    if (!openName) return
    openName = ''
    modal.classList.remove('show')
    cardBody.innerHTML = ''
    h.setFrozen?.(false)
  }

  function renderModal(name) {
    const st = h.state()
    card.dataset.kind = name
    cardBody.innerHTML = ''
    if (name === 'missions') {
      cardTitle.innerHTML = `<img alt="" src="${icon('clipboard')}">Missions`
      const list = $('div', 'mlist')
      for (const m of st.missions) {
        list.appendChild(
          $(
            'div',
            `mrow${m.done ? ' done' : ''}`,
            `<img alt="" src="${icon(m.icon)}"><div class="lbl"><b>${esc(m.label)}</b><i class="bar"><b style="width:${Math.min(100, (m.progress / m.goal) * 100)}%"></b></i></div><span class="cnt">${m.done ? '&#10004;' : `${Math.min(m.progress, m.goal)} / ${m.goal}`}</span><span class="rew"><img alt="" src="${icon('coin')}">${m.reward}</span>`,
          ),
        )
      }
      cardBody.append($('p', 'sub', `Rewards are ${CURRENCY.name}, paid the moment a mission completes.`), list)
    } else if (name === 'gift') {
      cardTitle.innerHTML = `<img alt="" src="${icon('gift')}">Free Rewards`
      const w = h.giftWait?.() ?? 0
      const box = $('div', 'gift', `<img class="big" alt="" src="${icon('gift')}"><p><b>+${FREE_REWARD.amount} ${CURRENCY.name}</b> every ${Math.round(FREE_REWARD.everyMs / 3600000)} hours, free.</p>`)
      if (w > 0) box.appendChild($('div', 'h-btn ghost', `Next gift in ${wait(w)}`))
      else
        box.appendChild(
          btn('h-btn green', 'Claim', () => {
            const n = h.claimGift?.() ?? 0
            if (n) toast(`+${n} <img alt="" src="${icon('coin')}">`)
            closeModal()
          }),
        )
      cardBody.appendChild(box)
    } else if (name === 'party') {
      cardTitle.textContent = 'Match settings'
      const chips = (label, values, get, set) => {
        const row = $('div', 'chips')
        row.appendChild($('label', '', label))
        for (const [v, text] of values) {
          row.appendChild(
            btn(`h-chip${get() === v ? ' on' : ''}`, text, () => {
              click()
              set(v)
              renderModal('party')
            }),
          )
        }
        return row
      }
      cardBody.append(
        $('p', 'sub', 'Real players only: both teams fill with Bloxity players queueing for the same mode.'),
        chips('Mode', [[1, 'Classic 1v1'], [2, 'Classic 2v2'], [3, 'Classic 3v3']], () => opts.teamSize, (v) => (opts.teamSize = v)),
        btn('h-btn green wide', 'Play', () => startSearch('button')),
      )
    } else if (name === 'players') {
      cardTitle.innerHTML = `<img alt="" src="${icon('players')}">Leaderboards`
      const tabs = $('div', 'chips tabs')
      const list = $('div', 'blist')
      let stat = card.dataset.stat || NET.boards[0].stat
      const draw = () => {
        const spec = NET.boards.find((b) => b.stat === stat)
        const rows = net?.boards?.[stat] ?? []
        const f = (v) => (spec.time ? `${Math.floor(v / 3600)}h ${Math.floor((v % 3600) / 60)}m` : fmt(v))
        const rank = net?.ranks?.[stat]
        list.innerHTML = rows.length
          ? rows.map((r, i) => `<div class="br"><span>#${i + 1}</span><span>${esc(r.name)}</span><span>${f(r.value)}</span></div>`).join('') +
            (rank ? `<div class="br me"><span>#${rank}</span><span>You</span><span></span></div>` : '')
          : `<div class="br empty">${net?.boards ? 'No scores yet' : 'Leaderboards need a server connection'}</div>`
      }
      for (const b of NET.boards) {
        tabs.appendChild(
          btn(`h-chip${b.stat === stat ? ' on' : ''}`, b.label, (e) => {
            click()
            stat = card.dataset.stat = b.stat
            for (const o of tabs.children) o.classList.toggle('on', o === e.currentTarget)
            draw()
          }),
        )
      }
      draw()
      const online = net?.roster?.length ?? 0
      cardBody.append(tabs, list, $('p', 'sub', net?.status === 'online' ? `${online + 1} player${online ? 's' : ''} online on this server` : 'Offline'))
    } else if (name === 'settings') {
      cardTitle.innerHTML = `<img alt="" src="${icon('gear')}">Settings`
      const s = h.settings
      const slider = (label, min, max, step, value, key) => {
        const row = $('div', 'srow')
        row.appendChild($('label', '', label))
        const r = $('input')
        r.type = 'range'
        r.min = min
        r.max = max
        r.step = step
        r.value = value
        r.addEventListener('input', () => h.setSetting?.(key, Number(r.value)))
        row.appendChild(r)
        return row
      }
      const q = $('div', 'chips')
      q.appendChild($('label', '', 'Graphics'))
      for (const v of ['Low', 'Medium', 'High', 'Ultra']) {
        q.appendChild(
          btn(`h-chip${s.quality === v ? ' on' : ''}`, v, (e) => {
            click()
            h.setSetting?.('quality', v)
            for (const o of q.querySelectorAll('.h-chip')) o.classList.toggle('on', o === e.currentTarget)
          }),
        )
      }
      cardBody.append(
        slider('Look speed', 0.2, 3, 0.05, s.sensitivity, 'sensitivity'),
        slider('Music', 0, 1, 0.05, s.music, 'music'),
        slider('Effects', 0, 1, 0.05, s.sfx, 'sfx'),
        q,
        $('p', `netline s-${net?.status ?? 'offline'}`, netText()),
        $('p', 'help', help),
      )
    }
  }

  function netText() {
    if (!net) return ''
    return net.status === 'online'
      ? net.signedIn
        ? 'Progress saved to your account'
        : 'Playing as a guest: sign in to save progress'
      : net.status === 'connecting'
        ? 'Connecting...'
        : net.status === 'error'
          ? "Couldn't load your save: progress won't be saved this session"
          : 'Offline: progress lasts this page only'
  }

  // --- API ------------------------------------------------------------------------------------------
  return {
    refresh,
    toast,
    showMapSelect,
    hideMapSelect,
    setThumb,
    cancelSearch,
    // Find another match (the end screen's Play again).
    search: () => startSearch('button'),
    // The server's queue count: { teamSize, count, need }.
    queueStatus(q) {
      if (!mm || !q || q.teamSize !== opts.teamSize || !(q.count > 0)) return
      mm.count = q.count
      mm.need = q.need
      drawTicket()
    },
    // Someone left the vote: this player is back in the queue.
    requeued() {
      hideMapSelect()
      if (mm) return
      mm = { source: 'button', t: 0, count: 1, need: opts.teamSize * 2 }
      root.classList.add('searching')
      drawTicket()
    },
    get busy() {
      return !!(mm || pick)
    },
    closeModal,
    setNet(n) {
      net = n
      if (openName === 'players' || openName === 'settings') renderModal(openName)
    },
    setHelp(touch) {
      help = touch
        ? 'Hub: left stick walks, drag to look, walk onto the pad to queue. Match: left stick moves, drag to look, red button fires (drag it to aim), tap the hotbar for bricks and TNT.'
        : 'Hub: WASD walk, drag to look, wheel zoom, walk onto the pad to queue. Match: WASD move, mouse look, click fire, right-click aim, Shift sprint, C crouch, Space jump, R reload, 1/2/3 or wheel: Rifle / Brick Wall / TNT.'
    },
    fps(text) {
      fpsEl.textContent = text
    },
    // Hub zones (hub.js).
    zone(name, inside) {
      if (name === 'pad') {
        if (inside) startSearch('pad')
        else if (mm?.source === 'pad') cancelSearch()
      } else if (name === 'range') {
        if (inside && !rangeAsk) showPrompt()
        if (!inside) hidePrompt()
        rangeAsk = inside
      } else if (name === 'gift' && inside && !openName) openModal('gift')
    },
    tap(name) {
      if (name === 'gift') openModal('gift')
      else if (name.startsWith('shop:')) h.openShop?.(name.slice(5))
      else if (name === 'range') showPrompt()
      else if (name === 'pad') startSearch('button')
    },
    update(dt) {
      if (mm) {
        mm.t += dt
        drawTicket()
      }
      if (pick) {
        pick.t -= dt
        msBar.style.transform = `scaleX(${Math.max(0, pick.t / pick.total)})`
        if (pick.t <= 0 && !pick.chosen) chooseMap('random')
      }
    },
  }
}
