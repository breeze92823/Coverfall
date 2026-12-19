// Game server link (Colyseus). The server keeps the save (coins, missions, lifetime stats), serves
// the menu leaderboards and matches real players against each other (no bots): queue -> map vote ->
// rounds it referees, with each fighter's state and gameplay events relayed between the clients. The client keeps nothing in the
// browser: a guest's (or an offline) progress lasts the page only. Nothing here may throw or block
// the game: with no server reachable everything stays local.
import { Client } from '@colyseus/sdk'
import * as bloxity from './bloxity.js'
import { DEV_MODE, NET } from './config.js'

// status: 'offline' (no server in this build) | 'connecting' | 'online' | 'error' (save unreadable:
// saving stays off so it is never overwritten).
// roster: the OTHER players in this server room ({ id, name, inMatch, teamSize, look }), shown in the hub.
// party: this player's party ({ id, code, leader, you, members: [{ id, name, pfp, team }] }) or null.
// invites: pending party invites [{ party, from, name, pfp, at }].
// look: their Bloxity outfit { e: equipped ids, p: proportions } or null (the default character).
export const state = { status: 'offline', signedIn: false, loaded: false, boards: null, ranks: null, roster: [], party: null, invites: [] }

let hooks = null // { snapshot(), hydrate(doc | null), reset(), changed() }
let room = null
let userId = ''
let started = false
let saveTimer = 0
let retryN = 0
let retryTimer = 0
let epoch = 0 // bumps on every (re)connect so a stale callback can't touch the new room
const listeners = new Set()
// Match callbacks (main.js): onQueue, onFound, onStart, onRound, onRoundEnd, onMatchEnd,
// onCancelled, onLeft, onState(id, s), onEvent(e), onLost (the connection dropped), onPartyError(text),
// onInvite(invite).
let match = {}
const MATCH_MESSAGES = {
  queue: 'onQueue', matchFound: 'onFound', matchStart: 'onStart', round: 'onRound', roundEnd: 'onRoundEnd',
  matchEnd: 'onMatchEnd', matchCancelled: 'onCancelled', left: 'onLeft',
}

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function emit() {
  for (const fn of listeners) {
    try {
      fn(state)
    } catch (err) {
      console.warn('[net] listener threw', err)
    }
  }
}

// This player's Bloxity outfit for the others (null for guests: they wear the default look).
function currentLook() {
  if (!bloxity.authState.user) return null
  return { equipped: bloxity.getEquippedAvatar() ?? null, proportions: bloxity.getProportions() ?? null }
}

// Avatar edits in the portal: tell the room (the SDK fires twice per edit, so debounce).
let lookTimer = 0
function queueLook() {
  clearTimeout(lookTimer)
  lookTimer = setTimeout(() => {
    try {
      room?.send('look', currentLook() ?? {})
    } catch {
      // Ignore: the next join / identify carries it.
    }
  }, 400)
}
bloxity.onAvatarChanged(queueLook)
bloxity.onProportionsChanged(queueLook)

function currentUserId() {
  const u = bloxity.authState.user
  const id = u && (u.id ?? u.userId ?? u._id)
  return id != null ? String(id) : ''
}

// Whether this build can reach a server at all.
function canConnect() {
  return bloxity.canResolveServer() || DEV_MODE || import.meta.env.DEV
}

// Wire the game in and connect once Bloxity auth has settled. hooks: snapshot() -> the save
// payload; hydrate(doc | null) merges the saved doc (null = new account / guest); reset() forgets
// the local progress (another account signed in).
export function start(h) {
  if (started) return
  started = true
  hooks = h
  if (!canConnect()) {
    state.status = 'offline'
    emit()
    return
  }
  bloxity.subscribeAuth((auth) => {
    if (!auth.ready) return
    const id = currentUserId()
    if (!room) {
      userId = id
      connect()
    } else if (id !== userId) switchIdentity(id)
  })
}

async function endpointFor(id) {
  if (bloxity.canResolveServer()) {
    try {
      const { endpoint, relayRoomId } = await bloxity.resolveServerEndpoint(id)
      return { endpoint, relayRoomId }
    } catch (err) {
      // Dev builds fall back to the local server when the portal has no pod for us.
      if (!(DEV_MODE || import.meta.env.DEV)) throw err
    }
  }
  return { endpoint: NET.devUrl, relayRoomId: '' }
}

// The room to try first: the ?roomId= the page was opened with (Open Rooms Join / a friend invite),
// then, after a dropped connection, the room this player was in. Gone or full = matchmaking instead.
let preferredRoom = bloxity.launchRoomId()
async function joinPreferred(options) {
  const id = preferredRoom
  preferredRoom = ''
  if (!id) return null
  try {
    if (!bloxity.canResolveServer()) return await new Client(NET.devUrl).joinById(id.split('~').pop(), options)
    const at = await bloxity.locateRoom(id)
    if (at) return await new Client(at.endpoint).joinById(at.roomId, options)
  } catch (err) {
    console.info('[net] that room is gone or full; matchmaking instead', err?.message ?? err)
  }
  return null
}

async function connect() {
  const mine = ++epoch
  state.status = 'connecting'
  emit()
  try {
    const options = { userId, username: bloxity.displayName(), pfp: bloxity.getPfp(), look: currentLook() }
    let r = await joinPreferred(options)
    if (!r && mine === epoch) {
      const { endpoint } = await endpointFor(userId)
      r = await new Client(endpoint).joinOrCreate(NET.room, options)
    }
    if (mine !== epoch) {
      r?.leave()
      return
    }
    room = r
    retryN = 0
    state.signedIn = !!userId
    // Bloxity's Esc menu ("In this server", invite / report) and friend invites: the bare room id.
    bloxity.updateRoom(r.roomId || '')
    bind(r, mine)
  } catch (err) {
    if (mine !== epoch) return
    console.info('[net] server unreachable, playing offline:', err?.message ?? err)
    state.status = 'offline'
    emit()
    scheduleRetry()
  }
}

function scheduleRetry() {
  clearTimeout(retryTimer)
  const wait = NET.retry[Math.min(retryN++, NET.retry.length - 1)]
  retryTimer = setTimeout(connect, wait)
}

function bind(r, mine) {
  r.onMessage('progress', (doc) => {
    if (mine !== epoch) return
    state.loaded = true
    state.status = 'online'
    hooks.hydrate(doc)
    emit()
    save() // writes the merged result (any pre-load progress included)
  })
  r.onMessage('noProgress', () => {
    if (mine !== epoch) return
    state.loaded = true
    state.status = 'online'
    hooks.hydrate(null)
    emit()
    if (userId) save() // a new account: create its save
  })
  r.onMessage('serverError', () => {
    if (mine !== epoch) return
    state.status = 'error'
    state.loaded = false
    emit()
  })
  for (const [type, fn] of Object.entries(MATCH_MESSAGES)) {
    r.onMessage(type, (m) => {
      if (mine !== epoch) return
      try {
        match[fn]?.(m)
      } catch (err) {
        console.warn(`[net] ${type} handler threw`, err)
      }
    })
  }
  r.onMessage('s', (m) => {
    if (mine === epoch && m && typeof m.id === 'string' && Array.isArray(m.s)) match.onState?.(m.id, m.s)
  })
  r.onMessage('e', (m) => {
    if (mine !== epoch || !m || typeof m.id !== 'string') return
    try {
      match.onEvent?.(m)
    } catch (err) {
      console.warn('[net] event handler threw', err)
    }
  })
  // Parties: the server's view of this player's party, invites to others' parties, refusals.
  r.onMessage('party', (m) => {
    if (mine !== epoch) return
    state.party = m && typeof m.id === 'string' && m.id && Array.isArray(m.members) ? m : null
    if (state.party) state.invites = state.invites.filter((i) => i.party !== state.party.id)
    emit()
  })
  r.onMessage('partyInvite', (m) => {
    if (mine !== epoch || !m || typeof m.party !== 'string') return
    const inv = { party: m.party, from: String(m.from || ''), name: String(m.name || 'Player'), pfp: String(m.pfp || ''), at: Date.now() }
    state.invites = [...state.invites.filter((i) => i.party !== inv.party), inv].slice(-5)
    emit()
    match.onInvite?.(inv)
  })
  r.onMessage('partyError', (m) => {
    if (mine === epoch) match.onPartyError?.(String(m?.text || ''))
  })
  r.onMessage('leaderboard', (m) => {
    if (mine !== epoch) return
    state.boards = m?.boards ?? null
    state.ranks = m?.ranks ?? null
    emit()
  })
  // Roster: re-read at most once a second from the synced room state.
  let rosterKey = ''
  let rosterTimer = 0
  const readRoster = () => {
    rosterTimer = 0
    if (mine !== epoch) return
    const list = []
    try {
      r.state?.players?.forEach((p, id) => {
        if (id !== r.sessionId) list.push({ id, name: String(p.username || 'Player'), inMatch: !!p.inMatch, teamSize: Number(p.teamSize) || 0, lookKey: String(p.look || ''), look: parseLook(p.look) })
      })
    } catch {
      return
    }
    const key = list.map((p) => `${p.id}${p.name}${p.inMatch}${p.lookKey}`).join('|')
    if (key === rosterKey) return
    rosterKey = key
    state.roster = list
    emit()
  }
  r.onStateChange(() => {
    if (!rosterTimer) rosterTimer = setTimeout(readRoster, 1000)
  })
  r.onLeave((code) => {
    if (mine !== epoch) return
    room = null
    if (code !== 1000 && code !== 4000) preferredRoom = r.roomId || '' // dropped: try to get back in
    bloxity.updateRoom('')
    state.roster = []
    state.party = null
    state.invites = []
    state.loaded = false
    state.status = 'offline'
    emit()
    match.onLost?.()
    if (code !== 1000 && code !== 4000) scheduleRetry() // 1000 = we left, 4000 = evicted by another tab
  })
}

// A sign-in / sign-out after join: flush under the old identity, then tell the server.
function switchIdentity(id) {
  if (!room) return
  flush()
  // A guest's progress merges into the account that signs in; one account's never carries to another.
  if (userId) hooks.reset()
  userId = id
  state.signedIn = !!id
  state.loaded = false
  room.send('identify', { userId: id, username: bloxity.displayName(), pfp: bloxity.getPfp(), look: currentLook() ?? {} })
  emit()
}

// Debounced: call after any change to the progress.
export function queueSave() {
  if (!room || !state.loaded || !userId) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(save, NET.saveDelay)
}

function save() {
  clearTimeout(saveTimer)
  saveTimer = 0
  if (!room || !state.loaded || !userId || state.status !== 'online') return
  try {
    room.send('saveProgress', { ...hooks.snapshot(), lastSeen: Date.now() })
  } catch (err) {
    console.warn('[net] save failed', err)
  }
}

// Sends a pending save right away (page hide, sign-out).
export function flush() {
  if (saveTimer) save()
}

// Roster status for the other players: { inMatch, teamSize }.
export function setStatus(inMatch, teamSize = 0) {
  try {
    room?.send('status', { inMatch, teamSize })
  } catch {
    // Ignore.
  }
}

// --- Matches between real players ------------------------------------------------------------
export function setMatchHandlers(h) {
  match = h ?? {}
}
// Whether a match can be found right now (it needs the server: there are no bots).
export const canQueue = () => !!room && state.status !== 'connecting'
// This connection's id: how the server and the other clients name this player's fighter.
export const myId = () => room?.sessionId ?? ''
function send(type, msg) {
  try {
    room?.send(type, msg)
  } catch {
    // Dropped: onLeave handles it.
  }
}
export const queue = (teamSize) => send('queue', { teamSize })
export const unqueue = () => send('unqueue', {})
export const vote = (map) => send('vote', { map })
export const leaveMatch = () => send('leaveMatch', {})
// Parties (friends who queue on one team, or split into sides for a private match).
export const partyInvite = (to) => send('partyInvite', { to })
export function partyAccept(party) {
  state.invites = state.invites.filter((i) => i.party !== party)
  send('partyAccept', { party })
  emit()
}
export function partyDecline(party) {
  state.invites = state.invites.filter((i) => i.party !== party)
  send('partyDecline', { party })
  emit()
}
export const partyJoin = (code) => send('partyJoin', { code })
export const partyLeave = () => send('partyLeave', {})
export const partyKick = (id) => send('partyKick', { id })
export const partySide = (team, id = '') => send('partySide', { team, id })
export const partyStart = () => send('partyStart', {})
// Whether this player is in a party but not its leader (only the leader starts a match).
export const partyFollower = () => !!state.party && state.party.leader !== myId()
// The local fighter's state (game.js packState) and one gameplay event ({ k, ... }).
export const sendState = (s) => send('s', s)
export const sendEvent = (e) => send('e', e)

window.addEventListener('pagehide', flush)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flush()
})

// The roster's look string -> { e, p } (cached; malformed = null, the default character).
const looks = new Map()
export function parseLook(raw) {
  if (!raw || typeof raw !== 'string') return null
  if (!looks.has(raw)) {
    let v = null
    try {
      const o = JSON.parse(raw)
      if (o && typeof o === 'object') v = { e: o.e && typeof o.e === 'object' ? o.e : {}, p: o.p && typeof o.p === 'object' ? o.p : null }
    } catch {
      v = null
    }
    if (looks.size > 200) looks.clear()
    looks.set(raw, v)
  }
  return looks.get(raw)
}
