// GameAnalytics (https://docs.gameanalytics.com): SDK init, sessions, match progression and the
// new-player (FTUE) funnel. Every call is a no-op without keys (ANALYTICS in config.js) and never
// throws into the game.
//
// Funnel: each step in ANALYTICS.ftue is sent once per device as design event `FTUE:<step>`, value =
// seconds since the first visit. Only new players count: a device with no funnel record whose server
// save shows no matches played. Steps reached before the save answers wait for it (or saveWait);
// a returning player (matches > 0 before reaching 04_MatchStarted) is dropped from the funnel.
import { gameanalytics } from 'gameanalytics'
import { ANALYTICS } from './config.js'

// The package's default export is the command-queue function; the class has the typed API.
const GameAnalytics = gameanalytics.GameAnalytics

const on = !!(ANALYTICS.gameKey && ANALYTICS.secretKey)
const safe = (fn) => {
  if (!on) return
  try {
    fn()
  } catch (e) {
    console.warn('[analytics]', e)
  }
}

// --- FTUE record (localStorage): { t: first visit ms, s: { step: true }, x: true = not a new player }
let rec = null
let known = false // the server save answered (or saveWait passed)
const pending = [] // steps reached before `known`: [step, seconds]
function load() {
  try {
    rec = JSON.parse(localStorage.getItem(ANALYTICS.storageKey) || 'null')
  } catch {
    rec = null
  }
  if (!rec || typeof rec.t !== 'number') rec = { t: Date.now(), s: {} }
  save()
}
function save() {
  try {
    localStorage.setItem(ANALYTICS.storageKey, JSON.stringify(rec))
  } catch {
    // No storage: the funnel only lasts this page.
  }
}
const finished = () => rec.x || ANALYTICS.ftue.every((s) => rec.s[s])
const expired = () => Date.now() - rec.t > ANALYTICS.ftueMaxDays * 864e5

function send(step, secs) {
  safe(() => GameAnalytics.addDesignEvent(`FTUE:${step}`, secs))
}

// One funnel step (a name from ANALYTICS.ftue). Steps fire once and in order: a later step marks
// the ones it skipped as reached too (they can't be re-sent later out of order).
export function ftue(step) {
  if (!on || !rec || rec.x || rec.s[step] || expired()) return
  const i = ANALYTICS.ftue.indexOf(step)
  if (i < 0) return
  for (let j = 0; j < i; j++) if (!rec.s[ANALYTICS.ftue[j]]) return // earlier step missing: out of order, skip
  rec.s[step] = true
  save()
  const secs = Math.round((Date.now() - rec.t) / 1000)
  if (known) send(step, secs)
  else pending.push([step, secs])
}

// The server save arrived (net.js hydrate; null = new account / guest). Decides new vs returning.
export function saveLoaded(doc) {
  if (!on || !rec || known) return
  if (doc && Number(doc.matches) > 0 && !rec.s['04_MatchStarted']) {
    rec.x = true // played before (another device / cleared storage): not part of the funnel
    save()
  }
  flush()
}
function flush() {
  known = true
  if (!rec.x) for (const [step, secs] of pending) send(step, secs)
  pending.length = 0
}

// --- Matches (progression events): Start / Complete (win) / Fail (loss), by mode and map.
const modeName = (o) => (o.practice ? 'Practice' : o.online?.private ? `Private${o.teamSize}v${o.teamSize}` : `Mode${o.teamSize}v${o.teamSize}`)
let current = null // [mode, map] of the running match
export function matchStart(opts) {
  current = [modeName(opts), String(opts.map || 'unknown')]
  safe(() => GameAnalytics.addProgressionEvent(gameanalytics.EGAProgressionStatus.Start, current[0], current[1]))
}
export function matchEnd(win, score) {
  if (!current) return
  const [mode, map] = current
  current = null
  const status = win ? gameanalytics.EGAProgressionStatus.Complete : gameanalytics.EGAProgressionStatus.Fail
  safe(() => GameAnalytics.addProgressionEvent(status, mode, map, undefined, Math.max(0, score | 0)))
}
// Left before the end (Leave match, connection lost): counts as a Fail.
export function matchQuit() {
  if (current) matchEnd(false, 0)
}

// Other design events (ids: 1-5 parts split by ':', each part at most 32 chars).
export function design(id, value) {
  safe(() => (value == null ? GameAnalytics.addDesignEvent(id) : GameAnalytics.addDesignEvent(id, value)))
}

// --- Boot ----------------------------------------------------------------------------------
export function init() {
  if (!on) {
    if (import.meta.env.DEV) console.info('[analytics] no VITE_GA_GAME_KEY / VITE_GA_SECRET_KEY: GameAnalytics is off')
    return
  }
  load()
  if (finished() || expired()) known = true
  setTimeout(() => !known && flush(), ANALYTICS.saveWait)
  safe(() => {
    GameAnalytics.setEnabledInfoLog(ANALYTICS.infoLog)
    GameAnalytics.configureBuild(ANALYTICS.build)
    GameAnalytics.initialize(ANALYTICS.gameKey, ANALYTICS.secretKey)
  })
  // Tab hidden for a while = session over (the SDK itself ends it on unload); back = new session.
  let stopTimer = 0
  let stopped = false
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopTimer = setTimeout(() => {
        stopped = true
        safe(() => GameAnalytics.onStop())
      }, ANALYTICS.stopAfter)
    } else {
      clearTimeout(stopTimer)
      if (stopped) {
        stopped = false
        safe(() => GameAnalytics.onResume())
      }
    }
  })
}
