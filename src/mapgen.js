// The arena: a floating container yard split by a wide void channel into two
// identical halves (the orange half is the blue half rotated 180 degrees about
// the centre). No bridges: each team holds its own half. Coordinates are metres; y is height
// above the deck (GROUND_Y). Every placement is mirrored unless mirror=false.
import { B, MAP, MAPS, VOXEL } from './config.js'
import { NX, NZ, S } from './voxels.js'

// Themes: the same yard re-skinned. `swap` maps a base block to its themed variant (config.js
// variants share hp/sound/flags with their base, so every map plays the same); `decor` adds
// dressing only where nothing stands (the corners behind each spawn and the deck paint).
export const MAP_THEMES = {
  yard: { swap: {}, hooks: true },
  forest: {
    swap: { FLOOR: 'GRASS', EDGE: 'DIRT', RED: 'CABIN', BLUE: 'CABIN2', TEAL: 'CABIN', SALMON: 'CABIN2', SHED: 'CABIN', ROOF: 'MOSSROOF', CRANE: 'LOG', STEEL: 'CABIN2', RAIL: 'RAILW', WINDOW: 'DARKWOOD' },
    decor: (d) => {
      d.tree(3.5, 4, 'LEAVES_O')
      d.tree(44, 5.5, 'LEAVES_Y')
      d.tree(6.5, 1.5, 'LEAVES_Y', 4)
      d.patches('DIRT', 0.04)
    },
  },
  railyard: {
    swap: { FLOOR: 'BALLAST', RED: 'CAR_BROWN', BLUE: 'CAR_GREEN', TEAL: 'CAR_SLATE', SALMON: 'CAR_RUST' },
    decor: (d) => {
      d.track(11.75)
      d.track(37.25)
    },
  },
  crosswalk: {
    swap: { FLOOR: 'ASPHALT', RED: 'RED', BLUE: 'BUILD', TEAL: 'TEAL', SALMON: 'BUILD2', CRANE: 'SIGNAL', RAIL: 'SIGNAL' },
    decor: (d) => {
      d.zebra(22, 30)
      d.paintLine(24, 2, 21)
    },
  },
  swamp: {
    swap: { FLOOR: 'MOSS', EDGE: 'BOG', RED: 'SHACK', BLUE: 'SHACK2', TEAL: 'SHACK3', SALMON: 'SHACK', SHED: 'SHACK2', ROOF: 'THATCH', CRANE: 'LOG', STEEL: 'BOG', RAIL: 'RAILW', WINDOW: 'DARKWOOD' },
    decor: (d) => {
      d.tree(3.5, 4, 'LEAVES_G', 7)
      d.tree(44, 4.5, 'LEAVES_G', 6)
      d.patches('BOG', 0.07)
    },
  },
  farmyard: {
    swap: { FLOOR: 'GRASS', EDGE: 'FENCE', RED: 'BARN', BLUE: 'HAY', TEAL: 'HAY2', SALMON: 'BARN2', SHED: 'BARN', ROOF: 'BARNROOF', CRANE: 'LOG', STEEL: 'CABIN2', RAIL: 'RAILW', WINDOW: 'WHITEWOOD' },
    decor: (d) => {
      d.bales(3, 3)
      d.bales(43, 6)
      d.tree(6.5, 2, 'LEAVES_G', 4)
      d.patches('DIRT', 0.03)
    },
  },
}

export const mapName = (id) => MAPS.find((m) => m.id === id)?.name ?? MAPS[0].name
export function resolveMap(id) {
  if (MAP_THEMES[id]) return id
  return MAPS[Math.floor(Math.random() * MAPS.length)].id
}

export function buildMap(world, mapId = 'yard') {
  world.clear()
  const J0 = VOXEL.floorJ + 1 // first layer above the deck
  const theme = MAP_THEMES[mapId] ?? MAP_THEMES.yard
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

  theme.decor?.(decorKit(fill))
}

// Dressing helpers for MAP_THEMES (all mirrored into the orange half by fill).
function decorKit(fill) {
  const raw = (x0, y0, z0, x1, y1, z1, name) => fill(x0, y0, z0, x1, y1, z1, B[name])
  return {
    // A blocky tree: trunk + two stacked canopies. Only in the free corners behind the spawns.
    tree(x, z, leaves, h = 5) {
      raw(x - 0.5, 0, z - 0.5, x + 0.5, h, z + 0.5, 'LOG')
      raw(x - 2, h - 1, z - 2, x + 2, h + 1.5, z + 2, leaves)
      raw(x - 1.5, h + 1.5, z - 1.5, x + 1.5, h + 2.5, z + 1.5, leaves)
      raw(x - 0.5, h + 2.5, z - 0.5, x + 0.5, h + 3, z + 0.5, leaves)
    },
    bales(x, z) {
      raw(x, 0, z, x + 3, 1, z + 1.5, 'HAY')
      raw(x + 0.5, 1, z, x + 2, 2, z + 1.5, 'HAY2')
    },
    // Deck paint (in the deck layer itself, so nothing to trip over).
    track(x) {
      for (let z = 1; z < MAP.gapStart - 0.5; z += 1) raw(x - 1.25, -0.5, z, x + 1.25, 0, z + 0.5, 'TIE')
      raw(x - 1, -0.5, 0.5, x - 0.5, 0, MAP.gapStart - 0.5, 'IRON')
      raw(x + 0.5, -0.5, 0.5, x + 1, 0, MAP.gapStart - 0.5, 'IRON')
    },
    zebra(z0, z1) {
      for (let x = 2; x < MAP.width - 2; x += 2) raw(x, -0.5, z0, x + 1, 0, z1, 'ZEBRA')
    },
    paintLine(x, z0, z1) {
      for (let z = z0; z < z1; z += 2) raw(x - 0.25, -0.5, z, x + 0.25, 0, z + 1, 'ROADLINE')
    },
    // Scattered patches of another deck block.
    patches(name, chance) {
      let seed = 7
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      for (let z = 1; z < MAP.gapStart - 1.5; z += 1) {
        for (let x = 1; x < MAP.width - 1.5; x += 1) if (rnd() < chance) raw(x, -0.5, z, x + 1, 0, z + 1, name)
      }
    },
  }
}

// Hook + cable dressing under each crane cab (not part of the voxel grid; yard theme only).
export const CRANE_HOOKS = [
  { x: 24, z: 17, top: 8.5, bottom: 4.5 },
  { x: MAP.width - 24, z: MAP.length - 17, top: 8.5, bottom: 4.5 },
]

// Rotate a blue-side point into the orange half.
export function mirrorPoint(x, z) {
  return [MAP.width - x, MAP.length - z]
}
