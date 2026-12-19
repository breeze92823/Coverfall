// Every tunable constant lives here; the rest of src/ holds no theme values.

// --- Identity -------------------------------------------------------------
export const GAME_SLUG = 'coverfall' // slug registered on bloxity.io (lowercase: the matchmaker's /v1/play/<slug> is case-sensitive)
export const GAME_TITLE = 'Coverfall'

// Forces the Bloxity SDK and avatar CDN to be treated as unavailable (see .env.example).
export const DEV_MODE = import.meta.env.VITE_DEV_MODE === 'true'

// --- Voxel world (voxels.js) ------------------------------------------------
// The whole arena is a grid of 0.5 m blocks (+X east, +Y up, +Z toward the orange base).
// World metres = voxel index * size, so the arena spans 0..48 m x 0..80 m.
export const VOXEL = {
  size: 0.5,
  nx: 96, // 48 m wide
  ny: 48, // 24 m tall
  nz: 160, // 80 m long
  floorJ: 7, // the deck layer; its top is GROUND_Y
  chunk: [32, 16, 32], // voxels per chunk (x, y, z): one mesh, one draw call each
  collapseLimit: 6000, // flood-fill size above which a piece always counts as anchored
  rebuildBudget: 6, // chunk meshes rebuilt per frame at most
}
export const GROUND_Y = (VOXEL.floorJ + 1) * VOXEL.size // 4 m
export const MAP = {
  width: 48,
  length: 80,
  gapStart: 34, // the 12 m void channel between the two identical halves (no bridges:
  gapEnd: 46, // each team holds its own half and fights across it)
  killY: -14, // fell off the platform
}

// Surface patterns drawn by the voxel shader.
export const PAT = {
  plain: 0, corrugated: 1, checker: 2, lego: 3, wood: 4, ladder: 5, rail: 6, plate: 7, panel: 8,
  masonry: 9, hazard: 10, grass: 11, leaves: 12, asphalt: 13, hay: 14,
}

// Block types. hp 0 = indestructible. solid: blocks movement. bullet: stops bullets.
// opaque: hides neighbour faces. sound: impact/break sound family.
export const B = {
  AIR: 0, FLOOR: 1, EDGE: 2, RED: 3, BLUE: 4, TEAL: 5, SALMON: 6, SHED: 7, ROOF: 8,
  CRANE: 9, BRICK: 10, WOOD: 11, CONCRETE: 12, LADDER: 13, STEEL: 14, RAIL: 15, WINDOW: 16,
}
const block = (color, pattern, hp, sound, extra = {}) => ({ color, pattern, hp, sound, solid: true, bullet: true, opaque: true, ...extra })
export const BLOCKS = []
BLOCKS[B.AIR] = null
BLOCKS[B.FLOOR] = block('#8f959e', PAT.checker, 70, 'concrete')
BLOCKS[B.EDGE] = block('#2b3654', PAT.panel, 170, 'metal')
BLOCKS[B.RED] = block('#d8443a', PAT.corrugated, 40, 'metal')
BLOCKS[B.BLUE] = block('#1f7ee2', PAT.corrugated, 40, 'metal')
BLOCKS[B.TEAL] = block('#33c8c2', PAT.corrugated, 40, 'metal')
BLOCKS[B.SALMON] = block('#ef6c55', PAT.corrugated, 40, 'metal')
BLOCKS[B.SHED] = block('#e6ebf1', PAT.corrugated, 40, 'metal')
BLOCKS[B.ROOF] = block('#b9c3cf', PAT.corrugated, 32, 'metal')
BLOCKS[B.CRANE] = block('#f6c614', PAT.panel, 150, 'metal')
BLOCKS[B.BRICK] = block('#ffcf1a', PAT.lego, 30, 'brick')
BLOCKS[B.WOOD] = block('#b8834f', PAT.wood, 22, 'wood')
BLOCKS[B.CONCRETE] = block('#a7afba', PAT.panel, 110, 'concrete')
BLOCKS[B.LADDER] = block('#d3dbe4', PAT.ladder, 18, 'metal', { solid: false, bullet: false, opaque: false })
BLOCKS[B.STEEL] = block('#4b5669', PAT.plate, 90, 'metal')
BLOCKS[B.RAIL] = block('#f6c614', PAT.rail, 30, 'metal', { bullet: false, opaque: false })
BLOCKS[B.WINDOW] = block('#20324f', PAT.plain, 60, 'metal')

// Hub blocks (hubgen.js) and map-theme variants (mapgen.js MAP_THEMES). A variant copies its base
// block's hp, sound and flags, so every map plays the same; only the look changes.
let nextBlock = B.WINDOW + 1
function addBlock(name, def) {
  B[name] = nextBlock++
  BLOCKS[B[name]] = def
}
const like = (base, color, pattern) => ({ ...BLOCKS[base], color, pattern: pattern ?? BLOCKS[base].pattern })
// Hub
addBlock('REDBRICK', block('#a9483a', PAT.masonry, 30, 'brick'))
addBlock('NAVY', block('#3a4766', PAT.panel, 170, 'metal'))
addBlock('MARBLE', block('#eceef1', PAT.plain, 110, 'concrete'))
addBlock('PAD_O', block('#ff8616', PAT.plain, 70, 'concrete'))
addBlock('PAD_B', block('#1f7bff', PAT.plain, 70, 'concrete'))
addBlock('PAD_EDGE', block('#46f2ff', PAT.plain, 70, 'concrete'))
addBlock('HAZARD', block('#f08a1c', PAT.hazard, 170, 'metal'))
addBlock('STRIPE', block('#f3f5f8', PAT.plain, 70, 'concrete'))
addBlock('BANNER_B', block('#2a6ff0', PAT.plain, 40, 'wood'))
addBlock('BANNER_R', block('#e2412f', PAT.plain, 40, 'wood'))
addBlock('TRIM', block('#e86a2c', PAT.plain, 170, 'metal'))
addBlock('LEGO_G', block('#43c64f', PAT.lego, 30, 'brick'))
// Gun shop items (game.js placements) + armory dressing (hubgen.js)
addBlock('DIRTWALL', block('#7a5233', PAT.grass, 60, 'wood'))
addBlock('ENERGY', block('#55e6ff', PAT.plain, 200, 'metal', { opaque: false }))
addBlock('LOGW', block('#6e4a2a', PAT.wood, 40, 'wood'))
addBlock('LEAF', block('#4fae3c', PAT.leaves, 16, 'wood'))
for (const [i, c] of ['#ff4b4b', '#ff9b2f', '#ffe14a', '#4bd65a', '#3f9bff', '#a35cff'].entries()) addBlock(`RB${i}`, block(c, PAT.plain, 50, 'wood'))
addBlock('ORANGEPOST', block('#f39a2a', PAT.corrugated, 170, 'metal'))
addBlock('COUNTER', block('#e6e9ee', PAT.plain, 170, 'concrete'))
addBlock('GOLDTRIM', block('#ffc531', PAT.plain, 170, 'metal'))
// Map themes
addBlock('GRASS', like(B.FLOOR, '#67b043', PAT.grass))
addBlock('DIRT', like(B.EDGE, '#7a5636', PAT.plain))
addBlock('LOG', like(B.CRANE, '#6e4a2a', PAT.wood))
addBlock('CABIN', like(B.RED, '#b07445', PAT.wood))
addBlock('CABIN2', like(B.BLUE, '#8a5733', PAT.wood))
addBlock('LEAVES_O', block('#e8892a', PAT.leaves, 14, 'wood'))
addBlock('LEAVES_Y', block('#f2c53a', PAT.leaves, 14, 'wood'))
addBlock('LEAVES_G', block('#3f8f3a', PAT.leaves, 14, 'wood'))
addBlock('MOSSROOF', like(B.ROOF, '#55753a', PAT.leaves))
addBlock('RAILW', like(B.RAIL, '#7a5434'))
addBlock('BALLAST', like(B.FLOOR, '#8b8478', PAT.asphalt))
addBlock('TIE', like(B.FLOOR, '#6a4a30', PAT.wood))
addBlock('IRON', like(B.FLOOR, '#5f6670', PAT.plate))
addBlock('CAR_BROWN', like(B.RED, '#8e4b2c'))
addBlock('CAR_GREEN', like(B.BLUE, '#2f6b4f'))
addBlock('CAR_SLATE', like(B.TEAL, '#5b7183'))
addBlock('CAR_RUST', like(B.SALMON, '#a65a31'))
addBlock('ASPHALT', like(B.FLOOR, '#50555e', PAT.asphalt))
addBlock('ROADLINE', like(B.FLOOR, '#f4c430', PAT.plain))
addBlock('ZEBRA', like(B.FLOOR, '#eef0f2', PAT.plain))
addBlock('BUILD', like(B.BLUE, '#e6e1d6', PAT.panel))
addBlock('BUILD2', like(B.SALMON, '#efd8a6', PAT.panel))
addBlock('SIGNAL', like(B.CRANE, '#3b414a', PAT.panel))
addBlock('MOSS', like(B.FLOOR, '#5d7a38', PAT.grass))
addBlock('BOG', like(B.EDGE, '#4a4130', PAT.wood))
addBlock('SHACK', like(B.RED, '#6b5236', PAT.wood))
addBlock('SHACK2', like(B.BLUE, '#56643c', PAT.wood))
addBlock('SHACK3', like(B.TEAL, '#4e6b5a', PAT.wood))
addBlock('THATCH', like(B.ROOF, '#9a8448', PAT.hay))
addBlock('BARN', like(B.RED, '#b8322a', PAT.wood))
addBlock('BARN2', like(B.SALMON, '#c4473a', PAT.wood))
addBlock('HAY', like(B.BLUE, '#e2c15a', PAT.hay))
addBlock('HAY2', like(B.TEAL, '#d1aa45', PAT.hay))
addBlock('WHITEWOOD', like(B.SHED, '#f1eee6', PAT.wood))
addBlock('BARNROOF', like(B.ROOF, '#5b6068', PAT.corrugated))
addBlock('DARKWOOD', like(B.WINDOW, '#4a3322', PAT.wood))
addBlock('FENCE', like(B.EDGE, '#f2efe6', PAT.wood))

// --- Teams + match (game.js) ---------------------------------------------------
export const TEAMS = [
  { name: 'Blue', color: '#2f86ff', dark: '#1b4f9c', light: '#8fc3ff', xray: '#59a8ff' },
  { name: 'Orange', color: '#ff7a1f', dark: '#a8460c', light: '#ffc08a', xray: '#ff6a1a' },
]
// Parties (server constants.ts PARTY_MAX / PARTY_INVITE_MS): friends who queue on one team, or
// split into two sides for a private match (no Gold Bricks, stats or missions there).
export const PARTY = { max: 6, inviteMs: 60_000 }
export const MATCH = {
  roundsToWin: 3,
  roundTime: 100, // s
  countdown: 3, // s frozen before each round
  roundEndDelay: 3.6, // s of banner before the next round
  defaultTeamSize: 2,
  // Lives per round: a fighter who still has a life left comes back at their spawn after
  // `respawn` s instead of spectating (the server's LIVES_PER_ROUND / RESPAWN_MS). A team loses the
  // round once nobody on it is standing and nobody has a life left.
  lives: 2,
  respawn: 4, // s
  spawnShield: 1.5, // s of no damage after a respawn (ends early on firing)
}
// Blue spawns (metres; orange is the same rotated 180 degrees about the arena centre).
export const SPAWNS = [
  [21, 3.5], [27, 3.5], [24, 5.5], [19, 6.5], [29, 6.5],
]

// --- Player + bodies (body.js) ------------------------------------------------
export const BODY = {
  halfWidth: 0.3,
  height: 1.75,
  crouchHeight: 1.2,
  eye: 1.58,
  crouchEye: 1.08,
  gravity: -24,
  walkSpeed: 6.2,
  sprintSpeed: 8.6,
  crouchSpeed: 3.2,
  adsSpeed: 3.8,
  accel: 60,
  airAccel: 14,
  friction: 12,
  jumpSpeed: 7.7, // clears 1 m crates
  climbSpeed: 4.2,
  stepHeight: 0.52, // walks up one block without jumping
  maxFall: 40,
}
export const MAX_HP = 120

// --- Bloxity character (avatar/: the hub avatar and the players around it) ----------
// The shared Bloxity base rig (public/avatars/player.glb) dressed with the player's equipped
// skin, face, shirt, pants, body parts and accessories from the avatar CDN, scaled to the body.
export const PLAYER_DIMS = { height: BODY.height }
// Fighters in a match wear the same dressed Bloxity character (avatar/fighterAvatar.js) with a held
// rifle and team armbands. The proportions' height is clamped here so a tall or tiny avatar can't
// look bigger or smaller than its hitbox.
export const FIGHTER_AVATAR = {
  height: { min: 0.92, max: 1.08 },
  shoulder: 0.75, // shoulder height as a fraction of the character's height (the gun pivot)
  gun: { x: -0.13, y: -0.12, z: 0.3 }, // m from the shoulder pivot (model faces +Z, -X = its right)
  band: { size: [0.37, 0.11, 0.48], drop: 0.22 }, // armband (m; the rig's arm is 0.33 x 0.44) and how far below the shoulder pivot
  aim: { spine: 0.3, neck: 0.4, arms: 0.65 }, // share of the aim pitch per bone
  crouch: { drop: 0.42, thigh: -1.15, knee: 1.7 },
  corpse: { fadeAt: 3.2, fade: 0.8, topple: 7 }, // s, s, rad/s
}
// Fallback look, used only when player.glb cannot load.
export const CHARACTER_COLORS = { skin: '#f2c79a', suit: '#2f6fd0', hair: '#4a2f1c' }
export const MATERIAL_PBR = { PLAYER: { roughness: 0.7, metalness: 0 } }
// The base rig, measured from player.glb: origin at the feet, 6.4 units tall at bind pose.
export const RIG_HEIGHT = 6.4
// Bind-pose values of the rig nodes the SDK proportions drive.
export const RIG = { armOffsetX: 2, legOffsetX: 0.6, neckOffsetY: 0.6 }
// getProportions() ranges, straight from the SDK spec; clamped before they reach the scene graph.
export const PROPORTIONS = {
  height: { def: 1, min: 0.5, max: 1.6 },
  shoulderWidth: { def: 1, min: 0.5, max: 1.5 },
  armLength: { def: 1, min: 0.05, max: 3 },
  legOffsetX: { def: 1, min: -0.7, max: 5 },
  torsoScaleX: { def: 1, min: 0.3, max: 2 },
  neckHeight: { def: 1, min: 0.94, max: 1.2 },
  headScale: { def: 1, min: 0.3, max: 2.6 },
}

// Procedural animation (avatar/animator.js), ported from Clean Leaves for Loot.
// Rotations are radians in CHARACTER space: +X swings a limb backward, +Y yaws, +Z rolls.
const deg = (d) => (d * Math.PI) / 180
export const ANIM = {
  airborneDelay: 0.07, // s off the ground before the air pose (ignores a step down a ledge)
  // Walk -> run is one cycle at two depths; phase advances with distance travelled.
  locomotion: {
    minFrequency: 0.7,
    maxFrequency: 3.6,
    strideDistance: 3.8, // m per cycle
    idleSpeed: 0.6,
    walkSpeed: 2.5,
    runSpeed: 8,
    sprintSpeed: 13,
    hipSwing: { walk: deg(22), run: deg(42), sprint: deg(56) },
    kneeBend: { walk: deg(30), run: deg(58), sprint: deg(72) },
    armSwing: { walk: deg(18), run: deg(36), sprint: deg(52) },
    elbowBend: { walk: deg(14), run: deg(44), sprint: deg(70) },
    torsoTwist: { walk: deg(4), run: deg(7), sprint: deg(9) },
    torsoLean: { walk: deg(3), run: deg(10), sprint: deg(18) },
    headCounterTwist: { walk: deg(2), run: deg(4), sprint: deg(5) },
    torsoRoll: { walk: deg(2), run: deg(3), sprint: deg(3) },
    bob: { walk: 0.03, run: 0.07, sprint: 0.09 }, // m, on the avatar root
    bankAngle: deg(9),
    bankRate: 8,
  },
  idle: {
    breathFrequency: 0.35,
    breathAmount: deg(1.8),
    breathBob: 0.007,
    basePose: {
      ArmL1: { x: deg(-4), z: deg(8) },
      ArmL2: { x: deg(12) },
      ArmR1: { x: deg(-4), z: deg(-8) },
      ArmR2: { x: deg(12) },
      LegL1: { x: deg(-4) },
      LegR1: { x: deg(4) },
    },
  },
  airborne: {
    rise: {
      LegL1: { x: deg(-38) }, LegR1: { x: deg(8) }, LegL2: { x: deg(62) }, LegR2: { x: deg(40) },
      ArmL1: { x: deg(-40), z: deg(34) }, ArmR1: { x: deg(-30), z: deg(-34) },
      ArmL2: { x: deg(30) }, ArmR2: { x: deg(30) }, Spine1: { x: deg(6) },
    },
    fall: {
      LegL1: { x: deg(-14) }, LegR1: { x: deg(10) }, LegL2: { x: deg(22) }, LegR2: { x: deg(18) },
      ArmL1: { x: deg(-70), z: deg(40) }, ArmR1: { x: deg(-60), z: deg(-40) },
      ArmL2: { x: deg(20) }, ArmR2: { x: deg(20) }, Spine1: { x: deg(-4) },
    },
    velocityReference: 8, // m/s vertical speed that reads as fully rising / falling
  },
  landing: {
    duration: 0.16,
    pose: {
      LegL1: { x: deg(-34) }, LegR1: { x: deg(-34) }, LegL2: { x: deg(58) }, LegR2: { x: deg(58) },
      ArmL1: { x: deg(-18), z: deg(20) }, ArmR1: { x: deg(-18), z: deg(-20) }, Spine1: { x: deg(14) },
    },
    bobY: -0.2,
  },
  transitions: { toLocomotion: 0.14, toAirborne: 0.12, toLanding: 0.06 }, // s to blend a pose change
}

// --- Weapons (game.js, viewmodel.js) ------------------------------------------
export const RIFLE = {
  name: 'Assault Rifle',
  damage: 17,
  headMult: 1.6,
  falloffStart: 30, // m
  falloffMin: 0.6, // damage multiplier at long range
  range: 140,
  fireInterval: 0.095, // s (~630 rpm)
  magSize: 30,
  reloadTime: 1.7,
  blockDamage: 13, // per bullet against voxels
  spreadHip: 0.022, // radians
  spreadAds: 0.004,
  spreadMove: 0.03,
  spreadAir: 0.05,
  spreadPerShot: 0.006,
  spreadMax: 0.06,
  spreadRecover: 0.12, // radians/s
  recoilPitch: 0.012,
  recoilYaw: 0.004,
  adsFov: 48,
}
// How firing the rifle feels (viewmodel.js, game.js, effects.js, audio.js, hud.js).
export const GUNFEEL = {
  // Camera: the aim climbs RIFLE.recoilPitch per shot; this share settles back once you stop.
  recoilRecover: 0.65,
  recoverDelay: 0.13, // s after the last shot before the aim settles
  recoverRate: 7, // 1/s
  camKick: 0.32, // camera pitch punch (spring impulse)
  camRoll: 0.22, // camera roll punch (random side)
  fovPunch: 0.9, // degrees of FOV kick per shot (hip; halved when aiming)
  shake: 0.035,
  adsKickScale: 0.55, // camera + viewmodel kick while aiming
  // Viewmodel.
  vmAdsFov: 46, // the held rifle zooms in a little while aiming
  adsSpeed: 11, // aim in/out blend (1/s)
  adsVignette: 0.6,
  shellLife: 0.7,
  // Barrel smoke after a long burst.
  heatPerShot: 0.075,
  heatDecay: 0.32, // per s
  smokeFrom: 0.3, // heat above which the barrel smokes when you stop firing
  // Feedback.
  lowAmmo: 6, // the last rounds of a mag ping
  whizzDist: 2.4, // m: enemy shots passing this close crack past you
  decals: 110, // bullet holes kept
  decalLife: 16, // s
  dmgNumberLife: 0.9, // s
}
export const BRICKS = { name: 'Brick Wall', perRound: 3, width: 6, height: 4, range: 9, buildTime: 0.35 } // width/height in voxels
export const TNT = {
  name: 'TNT',
  perRound: 3,
  fuse: 2.2,
  throwSpeed: 18, // carries TNT across the channel
  throwUp: 3.5,
  radius: 2.7, // m of blocks removed
  blockPower: 240,
  damage: 115,
  damageRadius: 5,
  knockback: 11,
  cooldown: 0.8,
}

// --- Missions (game.js, hud.js). Rewards are Coins (earned money), never premium currency.
export const MISSIONS = [
  { id: 'walls', label: 'Place Brick Walls', goal: 3, reward: 50, icon: 'brick' },
  { id: 'tnt', label: 'Throw TNT', goal: 3, reward: 50, icon: 'tnt' },
  { id: 'elims', label: 'Get Eliminations', goal: 5, reward: 100, icon: 'rifle' },
  { id: 'blocks', label: 'Break Blocks', goal: 150, reward: 75, icon: 'block' },
  { id: 'rounds', label: 'Win Rounds', goal: 3, reward: 100, icon: 'trophy' },
]
export const COINS = {
  perKill: 10,
  perRoundWin: 25,
  perMatchWin: 60,
  // After a respawn the rest of the round pays less (index = respawns used this round).
  killByLife: [10, 7],
  roundWinByLife: [25, 15],
}
// The earned currency is shown as Gold Bricks (saved as `coins`). Never premium currency.
export const CURRENCY = { name: 'Gold Bricks', one: 'Gold Brick' }

// --- Hub (hubgen.js, hub.js, hubui.js) ---------------------------------------------
// The lobby is built in the same voxel grid as the arenas (metres, y above the deck). The camera
// starts behind the player looking north (-Z) at the Play pad and the statues.
export const HUB = {
  spawn: [24, 66],
  spawnYaw: 0,
  walkSpeed: 7,
  sprintSpeed: 10.5,
  range: false, // Firing Range building, sign, props, tap target and prompt (hidden for now)
  cam: { dist: 8.5, minDist: 4, maxDist: 15, pitch: -0.3, minPitch: -1.15, maxPitch: 0.2, height: 2.1, zoomStep: 1.1 },
  // Trigger areas [x0, z0, x1, z1] (+ min height above the deck).
  zones: {
    pad: { box: [14.5, 16.5, 33.5, 28.5], minY: 0.8 },
    range: { box: [10.5, 41, 15.5, 51] },
    gift: { box: [5, 63, 11, 69] },
  },
  // Armory counters (gun shop): the top's centre (x, z), length along the wall, depth, and the way
  // the front faces. Each shows its item, a blueprint poster above and an E / tap prompt nearby.
  counters: [
    { id: 'smg', x: 36.5, z: 36.25, len: 4, depth: 2, face: [0, 1] },
    { id: 'dirtblock', x: 42, z: 36.25, len: 4, depth: 2, face: [0, 1] },
    { id: 'handcannon', x: 36.5, z: 55.75, len: 4, depth: 2, face: [0, -1] },
    { id: 'cannon', x: 42, z: 55.75, len: 4, depth: 2, face: [0, -1] },
    { id: 'shotgun', x: 44, z: 41, len: 4, depth: 2, face: [-1, 0] },
    { id: 'sniper', x: 44, z: 51, len: 4, depth: 2, face: [-1, 0] },
  ],
  counterReach: 2.6, // m from a counter's front edge that shows its prompt
  vaults: [[34.05, 39.8], [34.05, 52.2]],
  gift: [8, 66],
  board: { x: 43.2, z: 63, y: 2.4, w: 7.4, h: 8.6, yaw: -Math.PI / 2 + 0.42 },
  beam: [24, 9],
  sunDir: [0.42, 0.8, 0.44], // from the south-east, so the statues and signs face the light
  // Where other online players stand (x, z, yaw).
  hangouts: [[19, 62, 0.4], [29, 61, -0.5], [21, 70, 2.6], [28, 69, -2.4], [16, 55, 0.9], [32, 55, -0.8], [14, 66, 1.4], [34, 66, -1.5]],
  maxPlayers: 8,
  maxPlayersMobile: 4,
  tapSlop: 9, // px a tap may move and still count as a tap (not a camera drag)
}
// Matchmaking: real players only (no bots), no mode to pick. Play joins the server's one lobby
// (backend src/matchmaking.ts), which starts the biggest fair match it can: a full 3v3 at once, else
// the biggest one (3v3 > 2v2 > 1v1) lobbyFill s after any match became possible (backend
// LOBBY_FILL_MS; the server sends the real countdown, this is for help text). Then the map vote
// (mapPickTime s, backend MAP_PICK_MS) and the rounds it referees.
export const MATCHMAKING = { mapPickTime: 20, lobbyFill: 25 }
// Arena themes (mapgen.js MAP_THEMES): same layout, different look. 'random' picks one.
export const MAPS = [
  { id: 'forest', name: 'Forest' },
  { id: 'railyard', name: 'Railyard' },
  { id: 'crosswalk', name: 'Crosswalk' },
  { id: 'swamp', name: 'Swamp' },
  { id: 'farmyard', name: 'Farmyard' },
  { id: 'yard', name: 'Container Yard' },
]
// Free Rewards gift in the hub: Gold Bricks every few hours (earned currency, never premium).
export const FREE_REWARD = { amount: 40, everyMs: 4 * 60 * 60 * 1000 }
// Firing Range (practice): the player alone vs static targets on the far half. No currency or
// leaderboard stats there (missions for walls / TNT still count).
export const PRACTICE = {
  targets: [[8, 31.5], [24, 32.5], [40, 31.5]], // blue-side points; targets stand on the mirrored ones
  strafe: 1.8, // m each target sways
  respawn: 1.6, // s
  refill: 2.5, // s until an empty brick / TNT slot refills
}
// --- Gun shop / Loadout (shop.js, items.js, game.js) ---------------------------------------
// Three slots: weapon (1), ability (2), utility (3). One item per slot is equipped; the first of
// each list is owned from the start. Everything is bought with Gold Bricks (earned money only;
// never premium currency, see the root CLAUDE.md). `rare` items only get a red name tag.
// stats (0..1) feed the shop's Power / Fire Rate / Range chart. `gun` overrides RIFLE.
export const ITEMS = {
  weapon: [
    { id: 'rifle', name: 'Assault Rifle', price: 0, tag: 'Steady, reliable, ready for anything.', stats: [0.45, 0.75, 0.7], gun: {} },
    { id: 'handcannon', name: 'Hand Cannon', price: 150, tag: 'Seven shots. Make every one count.', stats: [0.85, 0.25, 0.6],
      gun: { damage: 46, headMult: 1.8, fireInterval: 0.36, auto: false, magSize: 7, reloadTime: 1.45, spreadHip: 0.012, spreadAds: 0.002, spreadPerShot: 0.02, recoilPitch: 0.05, recoilYaw: 0.012, blockDamage: 30, adsFov: 52 } },
    { id: 'burst', name: 'Burst Carbine', price: 250, tag: 'Three rounds per squeeze.', stats: [0.55, 0.55, 0.65],
      gun: { damage: 21, fireInterval: 0.07, burst: 3, burstGap: 0.3, magSize: 24, reloadTime: 1.6, spreadHip: 0.016, spreadPerShot: 0.004, blockDamage: 14, auto: false } },
    { id: 'shotgun', name: 'Pump Shotgun', price: 300, tag: 'Best friends with walls and faces.', stats: [0.95, 0.2, 0.2],
      gun: { damage: 12, pellets: 9, headMult: 1.3, fireInterval: 0.85, auto: false, magSize: 6, reloadTime: 2.1, spreadHip: 0.075, spreadAds: 0.055, spreadPerShot: 0, range: 40, falloffStart: 7, falloffMin: 0.25, falloffSpan: 18, blockDamage: 11, recoilPitch: 0.07, adsFov: 62 } },
    { id: 'sniper', name: 'Sniper Rifle', price: 450, tag: 'See them first. Hit them once.', stats: [1, 0.12, 1],
      gun: { damage: 92, headMult: 2, fireInterval: 1.25, auto: false, magSize: 5, reloadTime: 2.3, spreadHip: 0.06, spreadAds: 0, spreadMove: 0.06, spreadPerShot: 0, range: 220, falloffStart: 200, blockDamage: 45, recoilPitch: 0.06, adsFov: 22 } },
    { id: 'smg', name: 'Submachine Gun', price: 350, tag: 'Hold the trigger and keep moving.', stats: [0.3, 1, 0.35],
      gun: { damage: 11, fireInterval: 0.058, magSize: 40, reloadTime: 1.5, spreadHip: 0.03, spreadAds: 0.012, spreadMove: 0.012, spreadPerShot: 0.004, range: 70, falloffStart: 14, blockDamage: 9, recoilPitch: 0.008, adsFov: 58 } },
    { id: 'grenade', name: 'Grenade Launcher', price: 900, rare: true, tag: 'Lob it over their cover.', stats: [0.9, 0.3, 0.5],
      gun: { projectile: 'grenade', fireInterval: 0.75, auto: false, magSize: 4, reloadTime: 2.4, spreadHip: 0.01, spreadAds: 0.004, spreadPerShot: 0, recoilPitch: 0.06, adsFov: 60 } },
  ],
  ability: [
    { id: 'brickwall', name: 'Brick Wall', price: 0, tag: 'Instant cover, built row by row.', use: 'wall', perRound: 3, shape: { w: 6, h: 4, d: 1, block: 'BRICK' } },
    { id: 'bandage', name: 'Bandage', price: 80, tag: 'Patch up and get back in.', use: 'heal', perRound: 2, heal: 60, healTime: 1.2 },
    { id: 'smoke', name: 'Smoke Canister', price: 120, tag: "They can't hit what they can't see.", use: 'smoke', perRound: 2 },
    { id: 'dirtblock', name: 'Dirt Block', price: 80, tag: 'A chunky wall of packed earth.', use: 'wall', perRound: 2, shape: { w: 6, h: 4, d: 2, block: 'DIRTWALL' } },
    { id: 'sapling', name: 'Sapling', price: 150, tag: 'Plant it. Hide behind it.', use: 'tree', perRound: 2 },
    { id: 'bridge', name: 'Rainbow Bridge', price: 400, tag: 'A colourful way across the gap.', use: 'bridge', perRound: 1, length: 15, width: 4 },
    { id: 'shield', name: 'Energy Shield', price: 1000, rare: true, tag: 'A wall of light that soaks up bullets.', use: 'wall', perRound: 2, shape: { w: 8, h: 5, d: 1, block: 'ENERGY' }, life: 9 },
  ],
  utility: [
    { id: 'tnt', name: 'TNT', price: 0, tag: 'Light it, throw it, run.', use: 'tnt', perRound: 3 },
    { id: 'turret', name: 'Crossbow Turret', price: 350, tag: 'A second pair of eyes that shoots back.', use: 'turret', perRound: 1 },
    { id: 'c4', name: 'C4', price: 200, tag: 'Sticks where it lands. Goes off when you say.', use: 'c4', perRound: 2 },
    { id: 'rocket', name: 'Rocket Launcher', price: 600, tag: 'Straight line, big bang.', use: 'rocket', perRound: 2 },
    { id: 'cannon', name: 'Cannon', price: 750, tag: 'Aims, loads and fires on its own.', use: 'cannon', perRound: 1 },
  ],
}
export const SLOTS = ['weapon', 'ability', 'utility']
export const DEFAULT_LOADOUT = { weapon: 'rifle', ability: 'brickwall', utility: 'tnt' }
export const itemById = (id) => SLOTS.map((s) => ITEMS[s].find((x) => x.id === id)).find(Boolean) ?? null
export const slotOf = (id) => SLOTS.find((s) => ITEMS[s].some((x) => x.id === id)) ?? null
// Explosives and deployables used by the utilities / grenade launcher (game.js projectiles).
export const PROJECTILES = {
  tnt: { speed: 18, up: 3.5, gravity: 22, fuse: 2.2, radius: 2.7, blockPower: 240, damage: 115, damageRadius: 5, knockback: 11 },
  grenade: { speed: 26, up: 2, gravity: 22, fuse: 3, impact: true, radius: 1.9, blockPower: 160, damage: 85, damageRadius: 3.6, knockback: 8 },
  rocket: { speed: 42, up: 0, gravity: 0, fuse: 4, impact: true, radius: 2.3, blockPower: 220, damage: 105, damageRadius: 4, knockback: 10, trail: true },
  c4: { speed: 14, up: 2.5, gravity: 22, fuse: 8, sticky: true, radius: 3, blockPower: 280, damage: 125, damageRadius: 5, knockback: 12 },
  smoke: { speed: 15, up: 3, gravity: 22, fuse: 1.1, smoke: true },
  cannonball: { speed: 22, gravity: 22, fuse: 5, impact: true, radius: 2.1, blockPower: 200, damage: 90, damageRadius: 3.6, knockback: 10 },
}
export const SMOKE = { life: 9, radius: 4.2, puffEvery: 0.06 }
export const DEPLOY = {
  turret: { life: 20, range: 32, every: 0.85, damage: 20, blockDamage: 12, spread: 0.012 },
  cannon: { life: 16, range: 45, every: 2.6 },
  reach: 7, // m: how far ahead a deployable can be placed
}
export const BRIDGE_COLORS = ['RB0', 'RB1', 'RB2', 'RB3', 'RB4', 'RB5']

// Player level on nametags, from lifetime stats.
export const LEVEL = { xpPerKill: 10, xpPerRound: 25, xpPerMatch: 20, xpPerWin: 40, base: 120 }
export function levelOf(stats) {
  const xp = stats.kills * LEVEL.xpPerKill + stats.roundsWon * LEVEL.xpPerRound + stats.matches * LEVEL.xpPerMatch + stats.matchWins * LEVEL.xpPerWin
  return 1 + Math.floor(Math.sqrt(xp / LEVEL.base))
}

// --- Analytics (analytics.js: GameAnalytics JS SDK) ---------------------------------------------
// Keys come from the GameAnalytics game settings page via .env (VITE_GA_GAME_KEY / VITE_GA_SECRET_KEY);
// without them analytics is off. The FTUE funnel (new players only) sends each step once per device
// as a design event `FTUE:<step>` with the seconds since the first visit as its value.
export const ANALYTICS = {
  gameKey: import.meta.env.VITE_GA_GAME_KEY || '',
  secretKey: import.meta.env.VITE_GA_SECRET_KEY || '',
  build: '1.0.0',
  infoLog: import.meta.env.DEV, // SDK logs in the console on dev builds
  storageKey: 'coverfall.ftue',
  // Funnel steps, in order (dashboard funnel = these design events).
  ftue: ['01_Loaded', '02_Queued', '03_MatchFound', '04_MatchStarted', '05_FirstRound', '06_MatchFinished', '07_SecondMatch'],
  ftueMaxDays: 7, // steps reached later than this after the first visit no longer count
  saveWait: 10000, // ms to wait for the server save before deciding new vs returning
  stopAfter: 30000, // ms hidden before the GA session ends (short tab switches keep it)
}

// --- Game server (net.js; the backend is C:\ThreeJS\Coverfall\Coverfall-backend) -----------------
// The server keeps the save (coins, missions, lifetime stats) and the menu leaderboards, and matches
// real players (queue, map vote, rounds, state/event relay). A contract change goes in both
// projects (backend src/constants.ts).
export const NET = {
  room: 'world',
  // Used when the Bloxity SDK can't hand out an endpoint (local dev with VITE_DEV_MODE=true, or
  // VITE_SERVER_URL). Production builds without the SDK stay offline.
  devUrl: import.meta.env.VITE_SERVER_URL || 'ws://localhost:2567',
  saveDelay: 2500, // ms after the last change before the save is sent
  retry: [1000, 2000, 4000, 8000], // reconnect backoff, ms (the last one repeats)
  // The server keeps a dropped player's seat for RECONNECT_SECONDS (backend constants.ts, 20 s);
  // the SDK's own reconnect stays inside that window (backoff 100 ms .. 4 s, ~16 s in all).
  seatHoldMs: 18000,
  sdkReconnect: { maxRetries: 8, minDelay: 100, maxDelay: 4000 },
  connectTimeout: 12000, // ms a join may take before it is dropped and retried (half-open phone sockets)
  // Menu boards, in tab order: the saved field (backend LEADERBOARD_STATS) and how it reads.
  // tab: the short label on the hub's 3D board.
  boards: [
    { stat: 'bestStreak', label: 'Win streak', tab: 'STREAK', title: 'WIN STREAK' },
    { stat: 'matchWins', label: 'Match wins', tab: 'WINS', title: 'MATCH WINS' },
    { stat: 'kills', label: 'Eliminations', tab: 'ELIMS', title: 'ELIMINATIONS' },
    { stat: 'blocks', label: 'Blocks broken', tab: 'BLOCKS', title: 'BLOCKS BROKEN' },
    { stat: 'coins', label: 'Gold Bricks', tab: 'GOLD', title: 'GOLD BRICKS' },
    { stat: 'playtime', label: 'Playtime', time: true, tab: 'TIME', title: 'PLAYTIME' },
  ],
  boardCycle: 9, // s each tab shows on the hub board
}

// --- Effects (fx.js) -------------------------------------------------------------
export const FX = {
  particlesMax: 2200,
  debrisMax: 520,
  debrisLife: [2.5, 4.5],
  tracerLife: 0.07,
  shakeDecay: 2.6,
  debrisPerBreak: 2,
  explosionDebris: 90,
}

// --- Look ------------------------------------------------------------------
export const RENDER = { exposure: 1.05 }
export const SKY = {
  zenith: '#0d4fd8',
  horizon: '#8fd0ff',
  below: '#bfe6ff',
  fogColor: '#a7dcff',
  fogNear: 70,
  fogFar: 210,
  sunColor: '#fff3df',
  sunIntensity: 2.3,
  sunDir: [0.45, 0.82, -0.36],
  hemiSky: '#dbeeff',
  hemiGround: '#7b8798',
  hemiIntensity: 1.25,
}
export const CAMERA = { fov: 72, near: 0.06, far: 400, vmFov: 54, lookSensitivity: 0.0022 }

// --- Graphics presets, picked by the Bloxity graphics_quality setting ----------
export const GRAPHICS_PRESETS = {
  Low: { shadows: false, shadowMap: 512, antialias: false, dpr: 0.85, particles: 0.4, debris: 0.4, flashLight: false },
  Medium: { shadows: false, shadowMap: 1024, antialias: false, dpr: 1.25, particles: 0.7, debris: 0.7, flashLight: true },
  High: { shadows: true, shadowMap: 2048, antialias: true, dpr: 1.75, particles: 1, debris: 1, flashLight: true },
  Ultra: { shadows: true, shadowMap: 4096, antialias: true, dpr: 2, particles: 1, debris: 1, flashLight: true },
}
export const COARSE_POINTER = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
export const DEFAULT_GRAPHICS = COARSE_POINTER ? 'Medium' : 'High'
// Phones render at most DPR 1.5 without shadows: the arena's lighting is baked into vertex AO.
export const MOBILE_GRAPHICS_CAP = { dpr: 1.5, shadowMap: 1024, particles: 0.7, debris: 0.6 }

export function graphicsPreset(name) {
  const p = GRAPHICS_PRESETS[name] ?? GRAPHICS_PRESETS[DEFAULT_GRAPHICS]
  if (!COARSE_POINTER) return p
  const cap = MOBILE_GRAPHICS_CAP
  return {
    ...p,
    shadows: false,
    dpr: Math.min(p.dpr, cap.dpr),
    shadowMap: Math.min(p.shadowMap, cap.shadowMap),
    particles: Math.min(p.particles, cap.particles),
    debris: Math.min(p.debris, cap.debris),
  }
}

// --- Touch controls (touch.js) --------------------------------------------------
export const TOUCH = {
  deadZone: 0.12,
  lookScale: 1.35, // touch drag pixels -> look, relative to a mouse pixel
  sprintAt: 0.92, // joystick tilt that sprints
  sprintLockAt: 1.45, // drag the stick this many radii up to lock the sprint; release to keep running
  quickBack: 0.45, // s after a quick throw/build before the weapon comes back
  // Aim assist (touch only, rifle slot): within `radius` metres of an enemy's chest (seen from the
  // eye) the look slows to `slow`; while aiming in or firing the aim also eases toward the enemy.
  assist: { radius: 0.9, minCone: 0.035, range: 60, slow: 0.55, pull: 3.2 },
  adsSensitivity: 0.55, // default look speed while aimed in, relative to the normal look speed
}

// --- Audio (audio.js) ---------------------------------------------------------------
export const AUDIO = { master: 0.8, sfx: 0.9, music: 0.38, bpm: 124 }

// --- Bloxity (bloxity.js) ------------------------------------------------------------
export const SETTINGS = {
  graphics_quality: { def: DEFAULT_GRAPHICS, type: 'enum', values: ['Low', 'Medium', 'High', 'Ultra'] },
  camera_sensitivity: { def: '1', type: 'number', min: 0.1, max: 5 },
  show_fps: { def: 'false', type: 'bool' },
  fullscreen: { def: 'false', type: 'bool' },
}

export const FONT_FAMILY = 'Fredoka'

export function clamp(n, min, max) {
  return n < min ? min : n > max ? max : n
}

export function coerceSetting(key, raw) {
  const spec = SETTINGS[key]
  if (!spec) return raw
  const value = raw === '' || raw == null ? spec.def : raw
  if (spec.type === 'bool') return value === 'true' || value === true
  if (spec.type === 'enum') return spec.values.includes(value) ? value : spec.def
  const n = Number(value)
  return clamp(Number.isFinite(n) ? n : Number(spec.def), spec.min, spec.max)
}
