// The arena: a floating container yard split by a wide void channel into two
// identical halves (the orange half is the blue half rotated 180 degrees about
// the centre). No bridges: each team holds its own half. Coordinates are metres; y is height
// above the deck (GROUND_Y). Every placement is mirrored unless mirror=false.
import { B, MAP, MAPS, VOXEL } from './config.js'
import { NX, NZ, S } from './voxels.js'

// Maps. `swap` maps a base block to its themed variant (config.js variants share hp/sound/flags
// with their base); `decor` adds deck paint; `build` replaces the container-yard layout (Railyard
// uses that layout, Demolition Site has its own).
export const MAP_THEMES = {
  railyard: {
    swap: { FLOOR: 'BALLAST', RED: 'CAR_BROWN', BLUE: 'CAR_GREEN', TEAL: 'CAR_SLATE', SALMON: 'CAR_RUST' },
    decor: (d) => {
      d.track(11.75)
      d.track(37.25)
    },
  },
  demolition: {
    swap: { FLOOR: 'SITEDECK', EDGE: 'HAZARD' },
    build: (k) => buildDemolition(k),
  },
}

export const mapName = (id) => MAPS.find((m) => m.id === id)?.name ?? MAPS[0].name
export function resolveMap(id) {
  if (MAP_THEMES[id]) return id
  return MAPS[Math.floor(Math.random() * MAPS.length)].id
}

export function buildMap(world, mapId = 'railyard') {
  world.clear()
  const J0 = VOXEL.floorJ + 1 // first layer above the deck
  const theme = MAP_THEMES[mapId] ?? MAP_THEMES.railyard
  const swapT = new Map()
  for (const [from, to] of Object.entries(theme.swap)) swapT.set(B[from], B[to])

  function fill(x0, y0, z0, x1, y1, z1, t0, mirror = true) {
    const t = swapT.get(t0) ?? t0
    const i0 = Math.round(x0 / S)
    const i1 = Math.round(x1 / S)
    const j0 = J0 + Math.round(y0 / S)
    const j1 = J0 + Math.round(y1 / S)
    const k0 = Math.round(z0 / S)
    const k1 = Math.round(z1 / S)
    for (let j = j0; j < j1; j++) {
      for (let k = k0; k < k1; k++) {
        for (let i = i0; i < i1; i++) {
          world.setRaw(i, j, k, t)
          if (mirror) world.setRaw(NX - 1 - i, j, NZ - 1 - k, t)
        }
      }
    }
  }
  const carve = (x0, y0, z0, x1, y1, z1, mirror = true) => fill(x0, y0, z0, x1, y1, z1, B.AIR, mirror)

  // A 6 x 2.5 x 2.5 m shipping container shell (no floor: you walk on the deck inside).
  function container(x, z, dir, t, { y = 0, openA = false, openB = false, windows = false, doors = true } = {}) {
    const L = 6
    const W = 2.5
    const H = 2.5
    const sx = dir === 'x' ? L : W
    const sz = dir === 'x' ? W : L
    fill(x, y, z, x + sx, y + H, z + sz, t)
    carve(x + 0.5, y, z + 0.5, x + sx - 0.5, y + H - 0.5, z + sz - 0.5)
    if (dir === 'x') {
      if (openA) carve(x, y, z + 0.5, x + 0.5, y + H - 0.5, z + sz - 0.5)
      if (openB) carve(x + sx - 0.5, y, z + 0.5, x + sx, y + H - 0.5, z + sz - 0.5)
      if (windows) carve(x + 2, y + 1, z, x + 4, y + 1.5, z + sz)
      if (doors && !openA) fill(x - 0.001, y + 0.5, z + 1, x + 0.5, y + 2, z + 1.5, B.WINDOW)
    } else {
      if (openA) carve(x + 0.5, y, z, x + sx - 0.5, y + H - 0.5, z + 0.5)
      if (openB) carve(x + 0.5, y, z + sz - 0.5, x + sx - 0.5, y + H - 0.5, z + sz)
      if (windows) carve(x, y + 1, z + 2, x + sx, y + 1.5, z + 4)
      if (doors && !openA) fill(x + 1, y + 0.5, z, x + 1.5, y + 2, z + 0.5, B.WINDOW)
    }
  }

  // --- Deck ----------------------------------------------------------------------
  fill(0, -0.5, 0, MAP.width, 0, MAP.gapStart, B.FLOOR)
  fill(0, -0.5, 0, MAP.width, 0, 0.5, B.EDGE) // rim
  fill(0, -0.5, 0, 0.5, 0, MAP.gapStart, B.EDGE)
  fill(MAP.width - 0.5, -0.5, 0, MAP.width, 0, MAP.gapStart, B.EDGE)
  fill(0, -0.5, MAP.gapStart - 0.5, MAP.width, 0, MAP.gapStart, B.EDGE)
  fill(0, -1, 0, MAP.width, -0.5, 0.5, B.EDGE) // thicker skirt under the rim
  fill(0, -1, MAP.gapStart - 0.5, MAP.width, -0.5, MAP.gapStart, B.EDGE)
  // Low parapet on the outer edges (not on the channel side).
  fill(0, 0, 0, MAP.width, 1, 0.5, B.EDGE)
  fill(0, 0, 0, 0.5, 1, MAP.gapStart, B.EDGE)
  fill(MAP.width - 0.5, 0, 0, MAP.width, 1, MAP.gapStart, B.EDGE)


  if (theme.build) theme.build({ fill, carve, container })
  else yardLayout()
  theme.decor?.(decorKit(fill))

  // The container-yard layout (Railyard).
  function yardLayout() {
    // --- Spawn shed --------------------------------------------------------------------
    fill(16, 0, 1, 32, 4, 9, B.SHED)
    carve(16.5, 0, 1.5, 31.5, 4, 8.5)
    carve(21, 0, 8.5, 27, 3, 9) // big door toward the middle
    carve(16, 1.5, 4, 16.5, 2.5, 6.5) // side windows
    carve(31.5, 1.5, 4, 32, 2.5, 6.5)
    carve(17.5, 1.5, 8.5, 19.5, 2.5, 9) // front windows
    carve(28.5, 1.5, 8.5, 30.5, 2.5, 9)
    fill(15.5, 4, 0.5, 32.5, 4.5, 9.5, B.ROOF)
    fill(15.5, 4.5, 2.5, 32.5, 5, 7.5, B.ROOF)
    fill(15.5, 5, 4, 32.5, 5.5, 6, B.ROOF)
    fill(20.5, 3, 8.5, 27.5, 3.5, 9.5, B.EDGE) // door lintel
    fill(17, 0, 2, 18, 1, 3, B.WOOD)
    fill(30, 0, 2, 31, 2, 3, B.WOOD)
    fill(29, 0, 2, 30, 1, 3, B.WOOD)

    // --- Containers -------------------------------------------------------------------
    container(2.5, 10.5, 'z', B.RED, { openA: true, openB: true })
    container(2.5, 10.5, 'z', B.BLUE, { y: 2.5, windows: true })
    fill(2, 0, 12, 2.5, 5, 12.5, B.LADDER) // up the stack
    container(43, 10.5, 'z', B.BLUE, { openA: true, openB: true })
    container(8, 20, 'x', B.TEAL, { windows: true })
    container(28, 24, 'x', B.RED, { openA: true, openB: true })
    container(28, 24, 'x', B.TEAL, { y: 2.5, windows: true })
    fill(35, 0, 24, 36, 1, 25, B.WOOD) // crate steps onto the red container
    fill(34, 0, 24, 35, 2, 25, B.WOOD)
    container(37, 16, 'z', B.SALMON, { openB: true })
    container(18, 28.5, 'x', B.BLUE, { windows: true })
    container(9, 4, 'z', B.TEAL, { openA: true })
    container(35, 2.5, 'x', B.SALMON)

    // --- Toy-brick cover, crates, barriers ------------------------------------------------
    fill(20, 0, 15, 23, 2, 15.5, B.BRICK)
    fill(28, 0, 13, 31, 1.5, 13.5, B.BRICK)
    fill(5, 0, 27, 8, 2, 27.5, B.BRICK)
    fill(40, 0, 29, 43, 1.5, 29.5, B.BRICK)
    fill(13, 0, 13, 15, 1, 15, B.BRICK)
    fill(13, 1, 13, 14, 1.5, 15, B.BRICK)
    fill(12, 0, 26, 14, 1, 27, B.WOOD)
    fill(12.5, 1, 26, 13.5, 2, 27, B.WOOD)
    fill(30, 0, 30, 31, 1, 31, B.WOOD)
    fill(25, 0, 19, 26, 1, 20, B.WOOD)
    fill(44, 0, 24, 45, 1, 25, B.WOOD)
    fill(44, 0, 25, 45, 2, 26, B.WOOD)
    fill(8, 0, 31, 10, 1, 31.5, B.CONCRETE)
    fill(38, 0, 31, 40, 1, 31.5, B.CONCRETE)
    fill(30, 0, 19, 30.5, 1, 21, B.CONCRETE)
    fill(16, 0, 22, 17.5, 1, 22.5, B.CONCRETE)

    // --- Gantry crane spanning the half --------------------------------------------------
    fill(0.5, 0, 13.5, 2.5, 0.5, 15.5, B.CONCRETE) // feet
    fill(0.5, 0, 18.5, 2.5, 0.5, 20.5, B.CONCRETE)
    fill(45.5, 0, 13.5, 47.5, 0.5, 15.5, B.CONCRETE)
    fill(45.5, 0, 18.5, 47.5, 0.5, 20.5, B.CONCRETE)
    fill(1, 0, 14, 2, 12, 15, B.CRANE) // legs
    fill(1, 0, 19, 2, 12, 20, B.CRANE)
    fill(46, 0, 14, 47, 12, 15, B.CRANE)
    fill(46, 0, 19, 47, 12, 20, B.CRANE)
    fill(1, 6, 15, 2, 6.5, 19, B.CRANE) // cross braces
    fill(46, 6, 15, 47, 6.5, 19, B.CRANE)
    fill(0.5, 11, 14, 47.5, 12.5, 15, B.CRANE) // main girders
    fill(0.5, 11, 19, 47.5, 12.5, 20, B.CRANE)
    fill(0.5, 12, 15, 47.5, 12.5, 19, B.STEEL) // walkway deck
    fill(3, 12.5, 14, 47.5, 13.5, 14.5, B.RAIL)
    fill(3, 12.5, 19.5, 47.5, 13.5, 20, B.RAIL)
    fill(47, 12.5, 14, 47.5, 13.5, 20, B.RAIL)
    fill(0.5, 12.5, 14, 1, 13.5, 19.5, B.RAIL)
    fill(1, 0, 20, 2, 12.5, 20.5, B.LADDER)
    // Operator cab under the walkway, with a dark window band.
    fill(21.5, 8.5, 15, 26.5, 12, 19, B.CRANE) // hangs from the walkway deck
    fill(21.5, 9.5, 15, 26.5, 10.5, 19, B.WINDOW)
    fill(22, 9.5, 15.5, 26, 10.5, 18.5, B.CRANE)
  }
}

// Demolition Site: a half-built concrete frame (two wings), a scaffold tower and a tower crane
// whose jib reaches over the channel with a bundle of steel beams hanging on one cable above the
// other team's front line. Nothing here needs new physics: the collapse system (voxels.js) drops
// any piece that loses its last link to the deck, and a landing piece crushes whoever is under it.
//   - Shoot the cable (one bullet) and the beams fall on the enemy's front cover.
//   - Cut a wing's four ground-floor columns (TNT, rockets or a lot of rifle fire) and its floors
//     come down in one piece; the scaffold tower falls the same way from its six thin poles.
//   - Take out the crane mast and the whole crane (jib, cab, counterweight, load) drops.
// Blue-half coordinates; `fill` mirrors everything into the orange half.
function buildDemolition({ fill, carve, container }) {
  // --- Site office: two stacked portacabins behind the west spawn ---------------------------------
  container(2, 1.5, 'x', B.SHED, { windows: true })
  container(2, 1.5, 'x', B.SHED, { y: 2.5, windows: true, doors: false })
  fill(8, 0, 2.5, 8.5, 5, 3, B.LADDER)
  fill(9, 0, 9, 12, 1.5, 9.5, B.BLOCKWALL) // low wall in front of the office

  // --- West wing: three storeys (floors at 4 m and 8 m) --------------------------------------------
  const columns = (x0, x1, z0, z1, top) => {
    for (const x of [x0, x1 - 1]) {
      for (const z of [z0, z1 - 1]) {
        fill(x, 0, z, x + 1, top, z + 1, B.COLUMN)
        fill(x, top, z, x + 0.5, top + 1, z + 0.5, B.REBAR) // bars sticking out of the pour
        fill(x + 0.5, top, z + 0.5, x + 1, top + 1, z + 1, B.REBAR)
      }
    }
  }
  columns(14, 23, 12, 22, 8)
  fill(14, 3.5, 11, 23, 4, 22, B.SLAB) // first floor (with a landing on the spawn side)
  fill(14, 7.5, 12, 23, 8, 22, B.SLAB) // second floor
  fill(16, 3.5, 22, 21, 4, 24.5, B.SLAB) // cantilevered balcony toward the gap
  fill(16, 4, 24, 21, 5, 24.5, B.GUARD)
  // Ladders start half a metre up (still climbable from the deck) so they never hold a floor up.
  fill(16, 0.5, 10.5, 17, 4, 11, B.LADDER) // deck -> first floor
  fill(20, 4, 11.5, 21, 8, 12, B.LADDER) // first floor landing -> second floor
  // Block walls behind the ladders so forward climbs instead of walking through. Like the ladders
  // they start 0.5 m up, so a ladder + wall never holds a floor up.
  fill(16, 0.5, 11, 17, 3, 11.5, B.BLOCKWALL)
  fill(20, 4, 12, 21, 7, 12.5, B.BLOCKWALL)
  // Ground floor: half-built block walls that stop short of the slab and the columns (they hold
  // nothing up).
  fill(15.5, 0, 21.5, 21.5, 1, 22, B.BLOCKWALL) // clear of the columns (or it would brace them)
  carve(18, 0, 21.5, 19, 1, 22)
  fill(14.5, 0, 14, 15, 3, 19, B.BLOCKWALL)
  carve(14.5, 1, 15.5, 15, 2, 17.5) // window opening
  // First floor: block parapet toward the gap, rails on the sides.
  fill(15, 4, 21.5, 16, 5, 22, B.BLOCKWALL)
  fill(21, 4, 21.5, 22, 5, 22, B.BLOCKWALL)
  fill(14, 4, 13, 14.5, 5, 21, B.GUARD)
  fill(18, 4, 15, 19, 7, 16, B.BLOCKWALL) // a stub wall to fight around (stops short of the slab)
  // Second floor: open deck with rails and a pallet of bricks waiting to be laid.
  fill(14, 8, 21.5, 23, 9, 22, B.GUARD)
  fill(14, 8, 12, 14.5, 9, 21.5, B.GUARD)
  fill(15.5, 8, 13.5, 17.5, 9, 15, B.REDBRICK)
  fill(15.5, 9, 13.5, 16.5, 9.5, 15, B.REDBRICK)

  // --- East wing: two storeys, heavy pallets on the roof -------------------------------------------
  columns(25, 34, 12, 22, 4)
  fill(25, 3.5, 11, 34, 4, 22, B.SLAB)
  fill(31, 0.5, 10.5, 32, 4, 11, B.LADDER)
  fill(31, 0.5, 11, 32, 3, 11.5, B.BLOCKWALL)
  fill(23, 3.5, 15, 24.5, 4, 17, B.PLANK) // plank ledge toward the east wing (a short hop: not a support)
  fill(26.5, 0, 21.5, 29, 2, 22, B.BLOCKWALL) // ground-floor walls keep clear of the columns
  fill(33.5, 0, 13.5, 34, 1, 20.5, B.BLOCKWALL)
  fill(25, 4, 21.5, 34, 5, 22, B.GUARD)
  fill(33.5, 4, 12, 34, 5, 21.5, B.GUARD)
  fill(27, 4, 13, 30, 5.5, 15, B.REDBRICK) // pallet stacks (cover up top, more weight to drop)
  fill(30.5, 4, 18, 32.5, 5, 20.5, B.REDBRICK)
  fill(26, 4, 18.5, 27, 6, 19.5, B.PIPE) // a concrete ring standing on end

  // --- Scaffold tower: three plank lifts on six thin poles ------------------------------------------
  for (const x of [1.5, 5.5]) for (const z of [13, 16, 19.5]) fill(x, 0, z, x + 0.5, 10, z + 0.5, B.SCAFF)
  for (const y of [2.5, 5.5, 8.5]) fill(1.5, y, 13, 6, y + 0.5, 20, B.PLANK)
  fill(6, 0.5, 17, 6.5, 9, 17.5, B.LADDER) // clear of the pole, whose top sticks out above the deck
  fill(5.5, 0.5, 17, 6, 9, 17.5, B.SCAFF) // brace behind the ladder (off the deck: not a support)
  fill(1.5, 9, 19.5, 6, 10, 20, B.GUARD)
  fill(1.5, 9, 13, 6, 10, 13.5, B.GUARD)
  fill(1.5, 9, 13.5, 2, 10, 19.5, B.GUARD)
  fill(1.5, 6, 19.5, 6, 6.5, 20, B.GUARD)
  fill(1.5, 3, 19.5, 6, 3.5, 20, B.GUARD)

  // --- Tower crane ----------------------------------------------------------------------------------
  fill(41.5, 0, 6.5, 45.5, 0.5, 10.5, B.CONCRETE) // base
  fill(42.5, 0.5, 7.5, 44.5, 16, 9.5, B.LATTICE) // mast (no ladder: the jib is not a way across)
  fill(42, 16, 7, 45, 17, 10, B.CRANE) // slewing ring
  fill(44.5, 14, 7.5, 46, 16.5, 9.5, B.CRANE) // operator cab
  fill(44.5, 15, 7.5, 46, 15.5, 9.5, B.WINDOW)
  fill(43, 17, 2.5, 44, 18, 54, B.LATTICE) // jib + counter-jib
  fill(43, 18, 6, 44, 20, 10, B.LATTICE) // apex
  fill(42.5, 15, 2.5, 44.5, 17, 5, B.CONCRETE) // counterweight
  fill(42.5, 16.5, 49.5, 44.5, 17, 51, B.CRANE) // trolley
  fill(43, 11, 50, 43.5, 16.5, 50.5, B.CABLE) // the one cable
  fill(42.5, 10.5, 49.5, 44, 11, 51, B.CRANE) // hook block
  // The load: four steel beams strapped together, hanging over the other team's front line.
  fill(39.5, 9, 47.5, 45, 10.5, 53.5, B.GIRDER)
  for (const x of [40.5, 42, 43.5]) carve(x, 9, 47.5, x + 0.5, 10, 53.5)

  // --- Bulldozer ------------------------------------------------------------------------------------
  fill(36, 0, 14, 41, 1, 15, B.TRACK)
  fill(36, 0, 17.5, 41, 1, 18.5, B.TRACK)
  fill(36.5, 1, 14.5, 40.5, 2.5, 18, B.DOZER)
  fill(37, 2.5, 15, 39, 4, 17.5, B.DOZER)
  fill(37, 3, 15, 39, 3.5, 17.5, B.WINDOW)
  fill(41, 0, 13.5, 41.5, 1.5, 19, B.STEEL) // blade
  fill(36.5, 2.5, 17.5, 37, 4.5, 18, B.STEEL) // exhaust

  // --- Ground cover between the buildings and the gap ----------------------------------------------
  fill(10, 0, 25, 16, 2.5, 27.5, B.PIPE) // concrete pipe you can crawl through
  carve(10, 0.5, 25.5, 16, 2, 27)
  fill(2, 0, 26.5, 8, 1, 28, B.GIRDER) // beam rack (right under the other team's hanging load)
  fill(3, 1, 26.5, 7, 1.5, 28, B.GIRDER)
  // Sand pile: walk up the steps, or blow it away.
  fill(28, 0, 25, 34, 0.5, 31, B.SAND)
  fill(28.5, 0.5, 25.5, 33.5, 1, 30.5, B.SAND)
  fill(29, 1, 26, 33, 1.5, 30, B.SAND)
  fill(29.5, 1.5, 26.5, 32.5, 2, 29.5, B.SAND)
  fill(30.5, 2, 27, 31.5, 2.5, 29, B.SAND)
  // Skip bin you can jump into.
  fill(36, 0, 25.5, 41, 2, 28.5, B.SKIP)
  carve(36.5, 0.5, 26, 40.5, 2, 28)
  // Concrete barriers.
  fill(19, 0, 27.5, 22, 1, 28, B.CONCRETE)
  fill(12, 0, 31, 15, 1, 31.5, B.CONCRETE)
  fill(32, 0, 32, 35, 1, 32.5, B.CONCRETE)
  fill(44, 0, 22, 44.5, 1.5, 25, B.CONCRETE)
}

// Deck paint for MAP_THEMES (mirrored into the orange half by fill).
function decorKit(fill) {
  const raw = (x0, y0, z0, x1, y1, z1, name) => fill(x0, y0, z0, x1, y1, z1, B[name])
  return {
    // Deck paint (in the deck layer itself, so nothing to trip over).
    track(x) {
      for (let z = 1; z < MAP.gapStart - 0.5; z += 1) raw(x - 1.25, -0.5, z, x + 1.25, 0, z + 0.5, 'TIE')
      raw(x - 1, -0.5, 0.5, x - 0.5, 0, MAP.gapStart - 0.5, 'IRON')
      raw(x + 0.5, -0.5, 0.5, x + 1, 0, MAP.gapStart - 0.5, 'IRON')
    },
  }
}

// Hook + cable dressing under each crane cab (not part of the voxel grid; only for a theme with
// `hooks: true`, none at the moment).
export const CRANE_HOOKS = [
  { x: 24, z: 17, top: 8.5, bottom: 4.5 },
  { x: MAP.width - 24, z: MAP.length - 17, top: 8.5, bottom: 4.5 },
]

// Rotate a blue-side point into the orange half.
export function mirrorPoint(x, z) {
  return [MAP.width - x, MAP.length - z]
}
