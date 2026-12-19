// Hub UI (pure DOM): the Gold Brick wallet + tip, Beginner Missions, the Play button with its
// party row, the Missions / Loadout dock, the matchmaking ticket, the full-screen Select Map vote,
// party invites, and the modals (missions, free rewards, party + match settings, leaderboards, settings,
// the Firing Range prompt). Game state comes in through handlers.state(); actions go out through
// handlers. Shown while body.in-hub (Select Map while body.in-mapselect).
import './hubui.css'
import { CURRENCY, FREE_REWARD, MAPS, MATCH, MATCHMAKING, NET, PARTY, TEAMS } from './config.js'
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
// Team sizes a quick match can search (server constants.ts TEAM_SIZES).
const ALL_SIZES = [1, 2, 3]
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
  // While searching: a step-by-step guide under the ticket (queue -> players -> map vote -> fight),
  // the two teams' slots filling up, and the mode switch.
  const guide = $('div', 'h-mmguide')
  // Few players online: "1 player waiting in 2v2" + a button to search that mode too.
  const hintEl = $('div', 'h-mmhint')
  top.append(wallet, tip, ticket, hintEl, guide)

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
  const mates = $('div', 'h-mates') // the other party members' faces
  const plus = btn('h-plus', '+', () => openModal('party'))
  plus.title = 'Party & match settings'
  party.append(meAvatar, mates, plus)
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
  const inviteBox = $('div', 'h-invites') // party invites from other players (Accept / Decline)
  root.append(top, tr, missionsEl, bottom, toastBox, inviteBox)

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
  // sizes: the modes to search at once (all three = Quick Play: the first mode that fills starts).
  const opts = { sizes: [...ALL_SIZES] }
  // matchmaking (real players only, the server's queue): { source, sizes, teamSize, t, count, need }
  // teamSize / count / need: the searched mode closest to filling (the server's pick).
  let mm = null
  let counts = { 1: 0, 2: 0, 3: 0 } // players waiting per mode in this server room (server queueCounts)
  let hint = null // the server's queueHint while searching: { teamSize, waiting, ready }
  let hintKey = ''
  let hintAlerted = false
  let pick = null // map vote: { t, total, lobby, chosen }
  let shownCoins = -1
  let missionKey = ''
  let net = null
  let help = ''
  let touchHelp = false
  let prompt = null // the Firing Range card
  let rangeAsk = false
  const sent = new Map() // invites sent: player id -> time (the button shows Sent for a while)
  let codeDraft = '' // the party modal's Join-by-code field, kept across redraws
  let partyKey = ''
  let inviteKey = ''
  const myId = () => h.myId?.() ?? ''
  const inParty = () => !!net?.party
  const isLeader = () => !net?.party || net.party.leader === myId()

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
    // (Not while typing a party code: a redraw would drop the focus.)
    if (openName && openName !== 'settings' && !(openName === 'party' && document.activeElement?.closest?.('.pt-join'))) renderModal(openName)
  }

  function toast(html) {
    const t = $('div', 'h-toast', html)
    toastBox.appendChild(t)
    while (toastBox.children.length > 3) toastBox.firstChild.remove()
    setTimeout(() => t.remove(), 2200)
  }

  // --- Matchmaking ----------------------------------------------------------------------------------
  // No bots: the server's queue waits until enough real players want the same mode.
  // In a party only the leader starts it, for the whole party (it always plays on one team).
  function startSearch(source) {
    if (mm || pick) return
    click()
    if (!h.canQueue?.()) {
      h.reconnect?.()
      toast('Connecting to the game server, try again in a moment')
      return
    }
    if (!isLeader()) {
      toast('Your party leader starts the match')
      return
    }
    const size = partySize()
    if (size > 3) {
      toast(`A party of ${size} can only play a private match`)
      return
    }
    let sizes = fitSizes(opts.sizes)
    if (!sizes.length) {
      sizes = fitSizes(ALL_SIZES)
      opts.sizes = sizes
      toast(`Mode set to ${modeLabel(sizes)} to fit your party`)
    }
    closeModal()
    hidePrompt()
    const n = sizes[0]
    mm = { source, sizes, teamSize: n, t: 0, count: size, need: n * 2 }
    clearHint()
    root.classList.add('searching')
    h.queue?.(sizes)
    drawTicket()
  }
  // --- Modes (several at once) and who waits where --------------------------------------------------
  const partySize = () => net?.party?.members.length ?? 1
  // The modes this player's party fits (a party of 2 can't play 1v1).
  const fitSizes = (sizes) => sizes.filter((n) => n >= partySize())
  const isAny = (sizes) => sizes.length === fitSizes(ALL_SIZES).length
  const modeLabel = (sizes) => (isAny(sizes) ? 'Quick Play' : sizes.map((n) => `${n}v${n}`).join(' / '))
  // A mode chip: 0 = Any (every mode that fits); a size toggles in or out; none left = Any again.
  function toggleSize(sizes, v) {
    const all = fitSizes(ALL_SIZES)
    if (v === 0) return all
    const next = sizes.includes(v) ? sizes.filter((n) => n !== v) : [...sizes, v].sort((a, b) => a - b)
    return fitSizes(next).length ? fitSizes(next) : all
  }
  // Other players waiting in mode n (while searching it, without this player's own group).
  const othersIn = (n) => Math.max(0, (counts[n] || 0) - (mm?.sizes.includes(n) ? partySize() : 0))
  // Mode chips with a live "players waiting" badge (Any + 1v1 / 2v2 / 3v3).
  function modeChips(sizes, onPick, { locked = false, others = false } = {}) {
    const row = $('div', 'modes chips', '<label>Mode</label>')
    for (const [v, text] of [[0, 'Any'], ...ALL_SIZES.map((n) => [n, `${n}v${n}`])]) {
      const off = locked || (v > 0 && v < partySize())
      const on = v === 0 ? isAny(sizes) : sizes.includes(v)
      const w = v === 0 ? 0 : others ? othersIn(v) : counts[v] || 0
      const c = btn(`h-chip${on ? ' on' : ''}${off ? ' off' : ''}`, `${text}${w ? `<i class="qn" title="${w} waiting">${w}</i>` : ''}`, () => {
        if (off) return
        click()
        onPick(toggleSize(sizes, v))
      })
      c.title = locked
        ? 'Your party leader picks the mode'
        : v > 0 && v < partySize()
          ? `Your party has ${partySize()} players`
          : v === 0
            ? 'Search every mode: the first that fills starts (fastest)'
            : `${w ? `${w} player${w > 1 ? 's' : ''} waiting. ` : ''}Search Classic ${v}v${v}${on ? ' (on)' : ''}`
      row.appendChild(c)
    }
    return row
  }
  // The Play button names the modes it searches; the bubble above it says where players wait.
  let playKey = ''
  function drawPlay() {
    const sizes = fitSizes(opts.sizes)
    let best = 0
    for (const n of fitSizes(ALL_SIZES)) if ((counts[n] || 0) > (counts[best] || 0)) best = n
    const w = counts[best] || 0
    const key = `${modeLabel(sizes)}|${best}|${w}|${sizes.includes(best)}`
    if (key === playKey) return
    playKey = key
    playBtn.innerHTML = `Play<small>${modeLabel(sizes)}</small>`
    ready.innerHTML = w
      ? `<b>${w} player${w > 1 ? 's' : ''}</b> waiting in <b>${best}v${best}</b>!${sizes.includes(best) ? ' Press Play' : ' Pick it in +'}`
      : 'Ready? Jump into a match!'
    ready.classList.toggle('live', w > 0)
  }
  function clearHint() {
    hint = null
    hintKey = ''
    hintAlerted = false
    hintEl.innerHTML = ''
    hintEl.className = 'h-mmhint'
  }
  // The server's hint: players wait in a mode this search leaves out. After hintDelay s, one that
  // would start a match right now pops (with a sound).
  function drawHint() {
    const show = !!(mm && hint?.teamSize)
    const urgent = show && hint.ready && mm.t >= MATCHMAKING.hintDelay
    const key = show ? `${hint.teamSize}|${hint.waiting}|${hint.ready}|${urgent}|${isLeader()}` : ''
    if (key === hintKey) return
    hintKey = key
    hintEl.className = `h-mmhint${urgent ? ' urgent' : ''}`
    hintEl.innerHTML = ''
    if (!show) return
    if (urgent && !hintAlerted) {
      hintAlerted = true
      h.alert?.()
    }
    const n = hint.teamSize
    const w = hint.waiting
    const who = `<b>${w} player${w > 1 ? 's' : ''}</b> waiting in <b>${n}v${n}</b>`
    hintEl.appendChild($('span', '', urgent ? `Still no match in your mode. ${who}: join to start right now!` : hint.ready ? `${who}: join to start right now!` : `${who}.`))
    hintEl.appendChild(
      isLeader()
        ? btn(`h-btn${hint.ready ? ' green' : ''}`, hint.ready ? `Play ${n}v${n} now` : `Also search ${n}v${n}`, () => {
            click()
            h.queueAdd?.(n)
          })
        : $('small', '', 'Your party leader can switch'),
    )
  }
  // The leader started a private match: the server answers with matchFound (or a partyError).
  function startPrivate() {
    click()
    if (!h.canQueue?.()) {
      h.reconnect?.()
      toast('Connecting to the game server, try again in a moment')
      return
    }
    h.partyStart?.()
  }
  // matched: the server already took this player out of the queue (into a match).
  function cancelSearch(matched = false) {
    if (!mm) return
    mm = null
    if (!matched) h.unqueue?.()
    root.classList.remove('searching')
    ticket.innerHTML = ''
    guide.innerHTML = ''
    tkFill = tkTime = null
    guideKey = ''
    clearHint()
  }
  // Change the searched modes while searching: the server re-queues the whole group for them.
  function setModes(sizes) {
    if (!mm || !isLeader() || !sizes.length || sizes.join() === mm.sizes.join()) return
    opts.sizes = sizes
    mm.sizes = sizes
    ticket.innerHTML = ''
    tkFill = null
    h.queue?.(sizes)
    drawPlay()
    drawTicket()
  }
  // The ticket is built once per search; each frame only touches the two text nodes that change.
  let tkFill = null
  let tkTime = null
  function drawTicket() {
    if (!mm) return
    if (!tkFill || !ticket.firstChild) {
      const title = mm.sizes.length > 1 ? modeLabel(mm.sizes) : `Classic ${mm.sizes[0]}v${mm.sizes[0]}`
      ticket.innerHTML = `<div class="spinner"></div><div class="tx"><small></small><b>${title}${inParty() ? ' · Party' : ''}</b></div><div class="tm"></div>`
      tkFill = ticket.querySelector('small')
      tkTime = ticket.querySelector('.tm')
      ticket.appendChild(
        btn('tx-x', '&times;', () => {
          click()
          cancelSearch()
        }),
      )
    }
    const f = `Waiting for players... ${Math.min(mm.count, mm.need)}/${mm.need}${mm.sizes.length > 1 ? ` in ${mm.teamSize}v${mm.teamSize}` : ''}`
    if (tkFill.textContent !== f) tkFill.textContent = f
    const t = clock(mm.t)
    if (tkTime.textContent !== t) tkTime.textContent = t
    drawGuide()
    drawHint()
  }

  // The matchmaking guide: rebuilt only when the mode, the count, the party or the leader changes.
  let guideKey = ''
  function drawGuide() {
    const party = net?.party
    const size = party?.members.length ?? 1
    const leader = isLeader()
    const key = `${mm.teamSize}|${mm.sizes.join()}|${mm.count}|${mm.need}|${mm.source}|${size}|${leader}|${h.pfp?.() ?? ''}|${ALL_SIZES.map(othersIn).join()}`
    if (key === guideKey) return
    guideKey = key
    const n = mm.teamSize
    const found = Math.max(size, Math.min(mm.count, mm.need))
    const left = Math.max(0, mm.need - found)
    // Your group fills your team first; the other players found fill the rest, alternating sides.
    const blue = Array(n).fill(null)
    const orange = Array(n).fill(null)
    const myPfp = h.pfp?.()
    const me = /^https?:\/\//.test(myPfp || '') ? esc(myPfp) : portrait(TEAMS[0].color, 0, false)
    const mates = (party?.members ?? []).filter((p) => p.id !== myId())
    blue[0] = { label: 'You', src: me, me: true }
    mates.slice(0, n - 1).forEach((p, i) => {
      const src = /^https?:\/\//.test(p.pfp || '') ? esc(p.pfp) : portrait(TEAMS[0].color, 2, false)
      blue[i + 1] = { label: esc(p.name), src }
    })
    let others = found - Math.min(size, n)
    for (let i = 0; others > 0 && i < n * 2; i++) {
      const side = i % 2 === 0 ? orange : blue
      const slot = side.indexOf(null)
      if (slot < 0) continue
      side[slot] = { label: 'Player', src: portrait(side === blue ? TEAMS[0].color : TEAMS[1].color, 1 + (i % 5), false) }
      others--
    }
    const slotHtml = (s, team) =>
      s
        ? `<figure class="sl on${s.me ? ' me' : ''}"><img alt="" src="${s.src}"><figcaption>${s.label}</figcaption></figure>`
        : `<figure class="sl ${team}"><span>?</span><figcaption>Open</figcaption></figure>`
    const step = (i, cls, title, sub) => `<div class="st ${cls}"><i>${cls === 'done' ? '&#10004;' : i}</i><b>${title}</b><small>${sub}</small></div>`
    const leave = mm.source === 'pad' ? 'Step off the pad to leave the queue' : 'Press &times; to leave the queue'
    guide.innerHTML = `<div class="steps">${step(1, 'done', 'Queue', mm.sizes.length > 1 ? modeLabel(mm.sizes) : `Classic ${n}v${n}`)}<em></em>${step(2, 'on', 'Find players', `${found}/${mm.need} found`)}<em></em>${step(3, '', 'Vote map', `${MATCHMAKING.mapPickTime}s, most votes`)}<em></em>${step(4, '', 'Fight', `First to ${MATCH.roundsToWin} rounds`)}</div>
      <div class="teams"><div class="tm blue"><h4>${TEAMS[0].name} · your team</h4><div class="row">${blue.map((s) => slotHtml(s, 'blue')).join('')}</div></div><b class="vs">VS</b><div class="tm orange"><h4>${TEAMS[1].name}</h4><div class="row">${orange.map((s) => slotHtml(s, 'orange')).join('')}</div></div></div>
      <p class="cap">${left ? `Waiting for <b>${left}</b> more real player${left > 1 ? 's' : ''} in ${n}v${n}.${mm.sizes.length > 1 ? ' Searching several modes: the first that fills starts.' : ' When every slot is filled, everyone votes on a map.'}` : 'Every slot filled! Getting the map vote ready...'}</p>`
    guide.appendChild(modeChips(mm.sizes, setModes, { locked: !leader, others: true }))
    guide.appendChild($('p', 'leave', leave))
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
    msHint.textContent = lobby.private ? `Private ${lobby.teamSize}v${lobby.teamSize} · Your party` : `Classic ${lobby.teamSize}v${lobby.teamSize} · Real players`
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
    const keep = card.dataset.kind === name ? cardBody.scrollTop : 0
    card.dataset.kind = name
    cardBody.innerHTML = ''
    requestAnimationFrame(() => (cardBody.scrollTop = keep))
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
      renderParty()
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
      // Two-way chip row for a boolean setting.
      const toggle = (label, key, onText, offText) => {
        const row = $('div', 'chips')
        row.appendChild($('label', '', label))
        for (const v of [true, false]) {
          row.appendChild(
            btn(`h-chip${!!s[key] === v ? ' on' : ''}`, v ? onText : offText, (e) => {
              click()
              h.setSetting?.(key, v)
              for (const o of row.querySelectorAll('.h-chip')) o.classList.toggle('on', o === e.currentTarget)
            }),
          )
        }
        return row
      }
      cardBody.append(
        slider('Look speed', 0.2, 3, 0.05, s.sensitivity, 'sensitivity'),
        slider('Aimed look speed', 0.2, 1.5, 0.05, s.adsSensitivity, 'adsSensitivity'),
        ...(touchHelp ? [toggle('Aim button', 'aimHold', 'Hold', 'Tap'), toggle('Aim assist', 'aimAssist', 'On', 'Off')] : []),
        slider('Music', 0, 1, 0.05, s.music, 'music'),
        slider('Effects', 0, 1, 0.05, s.sfx, 'sfx'),
        q,
        $('p', `netline s-${net?.status ?? 'offline'}`, netText()),
        $('p', 'help', help),
      )
    }
  }

  // --- Party + match settings ---------------------------------------------------------------------
  // Quick match (the party queues as one team) or a private match (the party's two sides).
  function renderParty() {
    cardTitle.innerHTML = `<img alt="" src="${icon('players')}">Party &amp; Match`
    const party = net?.party
    const me = myId()
    const leader = isLeader()
    const size = party?.members.length ?? 1
    const online = net?.status === 'online'
    const face = (p) => {
      const src = /^https?:\/\//.test(p.pfp || '') ? esc(p.pfp) : portrait(TEAMS[p.team ?? 0].color, p.id === me ? 0 : 2, false)
      return `<img alt="" src="${src}">`
    }

    // Members (with their side for a private match).
    const box = $('div', 'pt-box')
    if (party) {
      const list = $('div', 'pt-list')
      for (const p of party.members) {
        const row = $('div', `pt-row t${p.team}`, `${face(p)}<b>${esc(p.id === me ? 'You' : p.name)}${p.id === party.leader ? ' <i title="Party leader">&#9733;</i>' : ''}</b>`)
        const sides = $('div', 'pt-sides')
        for (const t of [0, 1]) {
          const mine = p.id === me || leader
          sides.appendChild(
            btn(`pt-side s${t}${p.team === t ? ' on' : ''}${mine ? '' : ' off'}`, TEAMS[t].name, () => {
              if (!mine || p.team === t) return
              click()
              h.partySide?.(t, p.id === me ? '' : p.id)
            }),
          )
        }
        row.appendChild(sides)
        if (leader && p.id !== me) {
          const k = btn('pt-kick', '&times;', () => {
            click()
            h.partyKick?.(p.id)
          })
          k.title = 'Remove from party'
          row.appendChild(k)
        }
        list.appendChild(row)
      }
      box.appendChild(list)
      const foot = $('div', 'pt-foot', `<span>Party code <b class="pt-code">${esc(party.code)}</b></span>`)
      foot.appendChild(
        btn('h-btn pt-leave', 'Leave party', () => {
          click()
          h.partyLeave?.()
        }),
      )
      box.appendChild(foot)
    } else {
      box.appendChild($('p', 'sub', `Invite friends to queue on the same team, or split into two sides for a private match. Friends on another server: use Bloxity's friend invite first so you land on the same server.`))
    }

    // Invite players on this server.
    const others = (net?.roster ?? []).filter((p) => p.id && !party?.members.some((m) => m.id === p.id))
    const inv = $('div', 'pt-invite')
    inv.appendChild($('label', '', 'Invite players on this server'))
    if (!online) inv.appendChild($('div', 'pt-empty', 'Parties need the game server'))
    else if (!others.length) inv.appendChild($('div', 'pt-empty', 'Nobody else is on this server yet'))
    else if (size >= PARTY.max) inv.appendChild($('div', 'pt-empty', `Party full (${PARTY.max} players)`))
    else {
      const list = $('div', 'pt-people')
      for (const p of others.slice(0, 30)) {
        const row = $('div', 'pt-person', `<b>${esc(p.name)}</b>${p.inMatch ? '<small>in a match</small>' : ''}`)
        const was = Date.now() - (sent.get(p.id) ?? -Infinity) < PARTY.inviteMs
        row.appendChild(
          btn(`h-btn green pt-send${was ? ' off' : ''}`, was ? 'Sent' : 'Invite', (e) => {
            if (Date.now() - (sent.get(p.id) ?? -Infinity) < PARTY.inviteMs) return
            click()
            sent.set(p.id, Date.now())
            h.partyInvite?.(p.id)
            e.currentTarget.textContent = 'Sent'
            e.currentTarget.classList.add('off')
          }),
        )
        list.appendChild(row)
      }
      inv.appendChild(list)
    }

    // Join by code.
    const join = $('div', 'pt-join')
    const input = $('input')
    input.type = 'text'
    input.maxLength = 8
    input.placeholder = 'Party code'
    input.autocomplete = 'off'
    input.spellcheck = false
    input.value = codeDraft
    input.addEventListener('input', () => (codeDraft = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '')))
    input.addEventListener('keydown', (e) => {
      e.stopPropagation() // WASD / Space must not walk the avatar
      if (e.key === 'Enter') joinByCode()
    })
    const joinByCode = () => {
      if (!codeDraft) return
      click()
      h.partyJoin?.(codeDraft)
      codeDraft = ''
      input.value = ''
    }
    join.append(input, btn('h-btn', 'Join', joinByCode))

    // Quick match (queue) + private match.
    const quick = $('div', 'pt-play')
    quick.appendChild($('h3', '', 'Quick match'))
    quick.appendChild($('p', 'sub', `${party ? 'Your party queues together and always plays on the same team. The rest fills with real players.' : 'Real players only: both teams fill with Bloxity players.'} Pick one or more modes: the first that fills starts. <b>Any</b> finds a match fastest. The numbers show who is waiting now.`))
    quick.appendChild(
      modeChips(fitSizes(opts.sizes).length ? fitSizes(opts.sizes) : fitSizes(ALL_SIZES), (sizes) => {
        opts.sizes = sizes
        drawPlay()
        renderModal('party')
      }),
    )
    quick.appendChild(leader ? btn(`h-btn green wide${size > 3 ? ' off' : ''}`, 'Play', () => startSearch('button')) : $('div', 'h-btn ghost wide', 'Your party leader starts the match'))

    const priv = $('div', 'pt-play')
    priv.appendChild($('h3', '', 'Private match'))
    if (!party) priv.appendChild($('p', 'sub', 'Duel a friend or set up a custom 2v2 / 3v3: invite them, pick sides, start. Private matches pay no Gold Bricks and don\'t count for stats or missions.'))
    else {
      const blue = party.members.filter((p) => p.team === 0).length
      const orange = size - blue
      const even = blue === orange && blue >= 1 && blue <= 3
      priv.appendChild($('p', 'sub', `${TEAMS[0].name} ${blue} vs ${orange} ${TEAMS[1].name}${even ? '' : ': sides must be even'}. Private matches pay no ${CURRENCY.name} and don't count for stats or missions.`))
      priv.appendChild(leader ? btn(`h-btn gold wide${even ? '' : ' off'}`, even ? `Start private ${blue}v${blue}` : 'Even out the sides', () => even && startPrivate()) : $('div', 'h-btn ghost wide', 'Your party leader starts the match'))
    }
    cardBody.append(box, inv, join, quick, priv)
  }

  // Pending invites (net.state.invites) as cards with Accept / Decline; they expire on their own.
  function drawInvites() {
    const list = (net?.invites ?? []).filter((i) => Date.now() - i.at < PARTY.inviteMs)
    const key = list.map((i) => i.party).join()
    if (key === inviteKey) return
    inviteKey = key
    inviteBox.innerHTML = ''
    for (const i of list) {
      const src = /^https?:\/\//.test(i.pfp || '') ? esc(i.pfp) : portrait(TEAMS[0].color, 3, false)
      const c = $('div', 'h-invite', `<img alt="" src="${src}"><span><b>${esc(i.name)}</b> invited you to their party</span>`)
      const row = $('div', 'row')
      row.append(
        btn('h-btn green', 'Join', () => {
          click()
          if (mm) cancelSearch()
          h.partyAccept?.(i.party)
        }),
        btn('h-btn', 'Decline', () => {
          click()
          h.partyDecline?.(i.party)
        }),
      )
      c.appendChild(row)
      inviteBox.appendChild(c)
    }
  }

  // The party row next to Play: the other members' faces.
  function drawMates() {
    const party = net?.party
    const me = myId()
    const key = party ? party.members.map((p) => `${p.id}${p.team}${p.pfp}`).join() + party.leader : ''
    if (key === partyKey) return false
    partyKey = key
    mates.innerHTML = ''
    for (const p of party?.members ?? []) {
      if (p.id === me) continue
      const src = /^https?:\/\//.test(p.pfp || '') ? esc(p.pfp) : portrait(TEAMS[p.team].color, 2, false)
      const f = $('div', 'h-avatar mate', `<img alt="" src="${src}">`)
      f.title = p.name + (p.id === party.leader ? ' (leader)' : '')
      mates.appendChild(f)
    }
    root.classList.toggle('partied', !!party)
    return true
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

  drawPlay()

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
    // The server's queue count: { teamSize, count, need, sizes }. A party member sees the ticket their
    // leader started; count 0 = out of the queue (cancelled, maybe by another party member).
    // sizes: every mode the group searches; teamSize / count / need: the one closest to filling.
    queueStatus(q) {
      if (!q || pick) return
      if (!(q.count > 0)) {
        if (mm) {
          const other = inParty()
          cancelSearch(true)
          if (other) toast('Your party left the queue')
        }
        return
      }
      const sizes = Array.isArray(q.sizes) && q.sizes.length ? q.sizes : [q.teamSize]
      if (!mm) {
        mm = { source: 'party', sizes, teamSize: q.teamSize, t: 0, count: q.count, need: q.need }
        root.classList.add('searching')
        closeModal()
        hidePrompt()
      }
      if (sizes.join() !== mm.sizes.join()) {
        mm.sizes = sizes // e.g. the hint's "Also search 2v2"
        tkFill = null
      }
      mm.teamSize = q.teamSize
      mm.count = q.count
      mm.need = q.need
      drawTicket()
    },
    // Players waiting per mode in this room: { 1: n, 2: n, 3: n } (the server's queueCounts).
    queueCounts(c) {
      if (!c || typeof c !== 'object') return
      counts = { 1: Number(c[1]) || 0, 2: Number(c[2]) || 0, 3: Number(c[3]) || 0 }
      drawPlay()
      if (openName === 'party' && !document.activeElement?.closest?.('.pt-join')) renderModal('party')
    },
    // The server's hint while searching: { teamSize, waiting, ready } (teamSize 0 = none).
    queueHint(m) {
      hint = m && m.teamSize ? { teamSize: Number(m.teamSize), waiting: Number(m.waiting) || 0, ready: !!m.ready } : null
      if (mm) drawHint()
    },
    // Someone left the vote: this player is back in the queue (the server's queue message follows).
    requeued(teamSize = 1) {
      hideMapSelect()
      if (mm) return
      const sizes = fitSizes(opts.sizes).length ? fitSizes(opts.sizes) : [teamSize]
      mm = { source: 'button', sizes, teamSize, t: 0, count: 1, need: teamSize * 2 }
      root.classList.add('searching')
      drawTicket()
    },
    get busy() {
      return !!(mm || pick)
    },
    closeModal,
    openParty: () => openModal('party'),
    setNet(n) {
      net = n
      const partyMoved = drawMates()
      drawInvites()
      if (openName === 'players' || openName === 'settings') renderModal(openName)
      else if (openName === 'party' && (partyMoved || !document.activeElement?.closest?.('.pt-join'))) renderModal('party')
      // A party grew past a mode: the Play button only names the modes it still fits.
      drawPlay()
    },
    setHelp(touch) {
      touchHelp = !!touch
      help = touch
        ? 'Hub: left stick walks, drag to look, walk onto the pad to queue. Match: left stick moves (push it up past the ring to the lock and let go to keep sprinting), drag to look, red button fires (drag it to aim), hold a quick button (next to FIRE) to aim a wall or throw, release to use it.'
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
      if (inviteBox.firstChild) drawInvites() // drops expired invites (no-op otherwise)
      if (pick) {
        pick.t -= dt
        msBar.style.transform = `scaleX(${Math.max(0, pick.t / pick.total)})`
        if (pick.t <= 0 && !pick.chosen) chooseMap('random')
      }
    },
  }
}
