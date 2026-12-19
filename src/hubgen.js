// The hub (lobby) as voxels in the same grid as the arenas: a floating checkered plaza with navy
// ledges, the monument (two statues on plinths, banner pillars round the light beam), the Play
// pad on its dais, the brick Firing Range (west), the navy Armory / Loadout (east) and the
// open south end where players spawn. Coordinates are metres, y above the deck (GROUND_Y).
// Non-voxel dressing (beam, signs, board, gift, glow frame) lives in hub.js.
import { B, HUB, VOXEL } from './config.js'
import { S } from './voxels.js'

export function buildHub(world) {
  world.clear()
  const J0 = VOXEL.floorJ + 1
  function fill(x0, y0, z0, x1, y1, z1, t) {
    const i0 = Math.round(x0 / S)
    const i1 = Math.round(x1 / S)
    const j0 = J0 + Math.round(y0 / S)
    const j1 = J0 + Math.round(y1 / S)
    const k0 = Math.round(z0 / S)
    const k1 = Math.round(z1 / S)
    for (let j = j0; j < j1; j++) for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) world.setRaw(i, j, k, t)
  }
  const air = (x0, y0, z0, x1, y1, z1) => fill(x0, y0, z0, x1, y1, z1, B.AIR)
  // Deterministic jitter so the broken brick edges look the same every visit.
  let seed = 12345
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

  // --- Plaza deck, skirt and parapet -------------------------------------------------
  fill(1, -0.5, 2, 47, 0, 79, B.FLOOR)
  fill(1, -1.5, 2, 47, -0.5, 2.5, B.EDGE)
  fill(1, -1.5, 78.5, 47, -0.5, 79, B.EDGE)
  fill(1, -1.5, 2, 1.5, -0.5, 79, B.EDGE)
  fill(46.5, -1.5, 2, 47, -0.5, 79, B.EDGE)
  fill(1, -0.5, 2, 47, 0, 2.5, B.EDGE)
  fill(1, -0.5, 78.5, 47, 0, 79, B.EDGE)
  fill(1, -0.5, 2, 1.5, 0, 79, B.EDGE)
  fill(46.5, -0.5, 2, 47, 0, 79, B.EDGE)
  // Parapet: tall enough that a jump can't clear it.
  fill(1, 0, 2, 47, 1.5, 3, B.NAVY)
  fill(1, 0, 78, 47, 1.5, 79, B.NAVY)
  fill(1, 0, 2, 2, 1.5, 79, B.NAVY)
  fill(46, 0, 2, 47, 1.5, 79, B.NAVY)
  fill(1, 1.5, 2, 47, 2, 2.5, B.EDGE)
  fill(1, 1.5, 78.5, 47, 2, 79, B.EDGE)
  fill(1, 1.5, 2, 1.5, 2, 79, B.EDGE)
  fill(46.5, 1.5, 2, 47, 2, 79, B.EDGE)

  // Painted lane lines from the spawn up to the pad, and corner marks round the spawn.
  const paint = (x0, z0, x1, z1) => fill(x0, -0.5, z0, x1, 0, z1, B.STRIPE)
  paint(16.5, 31, 17, 74)
  paint(31, 31, 31.5, 74)
  for (const [x, z, dx, dz] of [[19, 58, 1, 1], [29, 58, -1, 1], [19, 73, 1, -1], [29, 73, -1, -1]]) {
    paint(Math.min(x, x + dx * 3), z, Math.max(x, x + dx * 3), z + 0.5)
    paint(x, Math.min(z, z + dz * 3), x + 0.5, Math.max(z, z + dz * 3))
  }

  // --- Monument: plinths + statues, banner pillars round the beam ----------------------
  fill(4, 0, 4, 18, 3, 12.5, B.EDGE)
  fill(30, 0, 4, 44, 3, 12.5, B.EDGE)
  fill(4, 2.5, 4, 18, 3, 12.5, B.NAVY)
  fill(30, 2.5, 4, 44, 3, 12.5, B.NAVY)
  fill(4, 1.2, 12.5, 18, 1.6, 13, B.TRIM)
  fill(30, 1.2, 12.5, 44, 1.6, 13, B.TRIM)
  statue(fill, 11, 8, 3, 1)
  statue(fill, 37, 8, 3, -1)
  // Pillars framing the beam, with hanging banners (pointed tails).
  for (const [x0, banner] of [[20, B.BANNER_B], [26, B.BANNER_R]]) {
    fill(x0, 0, 6, x0 + 2, 15, 9.5, B.EDGE)
    fill(x0 - 0.5, 14.5, 5.5, x0 + 2.5, 15.5, 10, B.NAVY)
    fill(x0, 6, 6, x0 + 2, 6.5, 9.5, B.NAVY)
    fill(x0 + 0.25, 4, 9.5, x0 + 1.75, 14, 10, banner)
    fill(x0 + 0.5, 3, 9.5, x0 + 1.5, 4, 10, banner)
    fill(x0 + 0.75, 2.5, 9.5, x0 + 1.25, 3, 10, banner)
  }
  // The beam's base ring.
  fill(22.5, 0, 7.5, 25.5, 0.5, 10.5, B.NAVY)
  air(23, 0, 8, 25, 0.5, 10)
  fill(23, -0.5, 8, 25, 0, 10, B.PAD_EDGE)

  // --- Play pad on its dais ----------------------------------------------------------------
  fill(13, 0, 15, 35, 1, 30, B.EDGE)
  fill(13, 0.5, 15, 35, 1, 30, B.NAVY)
  fill(18, 0, 30, 30, 0.5, 31.5, B.NAVY) // step
  fill(14, 1, 16, 34, 1.5, 29, B.WOOD)
  fill(14.5, 1, 16.5, 33.5, 1.5, 22.5, B.PAD_O)
  fill(14.5, 1, 22.5, 33.5, 1.5, 28.5, B.PAD_B)
  fill(14.5, 1, 28, 33.5, 1.5, 28.5, B.PAD_EDGE)
  fill(14.5, 1, 22.5, 15, 1.5, 28.5, B.PAD_EDGE)
  fill(33, 1, 22.5, 33.5, 1.5, 28.5, B.PAD_EDGE)
  // TNT crates (left) and a stepped brick stack (right) beside the dais.
  fill(7, 0, 23, 9, 1, 25, B.WOOD)
  fill(9, 0, 23, 11, 1, 25, B.WOOD)
  fill(8, 0, 25, 10, 1, 27, B.WOOD)
  fill(8, 1, 23, 10, 2, 25, B.WOOD)
  fill(37, 0, 22, 42, 1, 27, B.REDBRICK)
  fill(38.5, 1, 22, 42, 2, 27, B.REDBRICK)
  fill(40, 2, 22, 42, 3, 25, B.REDBRICK)

  // --- Navy ledges that split the plaza into levels ----------------------------------------
  fill(2, 0, 30, 12, 2.5, 34, B.EDGE)
  fill(2, 2, 30, 12, 2.5, 34, B.NAVY)
  fill(36, 0, 30, 46, 2.5, 34, B.EDGE)
  fill(36, 2, 30, 46, 2.5, 34, B.NAVY)
  fill(2, 0, 57, 5, 3.5, 62, B.EDGE)
  fill(43, 0, 70, 46, 3.5, 77, B.EDGE)
  fill(2, 0, 72, 7, 1.5, 78, B.EDGE)
  fill(2, 1, 72, 7, 1.5, 78, B.NAVY)

  // --- Firing Range (west): brick building with a broken top edge, open to the east ------
  // Hidden for now: HUB.range (config.js).
  if (HUB.range) {
    const R = { x0: 2, x1: 15.5, z0: 36, z1: 56 }
    fill(R.x0, 0, R.z0, R.x1, 7, R.z1, B.REDBRICK)
    air(R.x0 + 1, 0, R.z0 + 1, R.x1 - 1, 7, R.z1 - 1)
    // Ragged top: knock out random steps along every wall.
    for (let z = R.z0; z < R.z1; z += 0.5) {
      const h = 5 + Math.floor(rnd() * 4) * 0.5
      air(R.x0, h, z, R.x0 + 1, 7, z + 0.5)
      air(R.x1 - 1, 5.5 + Math.floor(rnd() * 3) * 0.5, z, R.x1, 7, z + 0.5)
    }
    for (let x = R.x0; x < R.x1; x += 0.5) {
      air(x, 5 + Math.floor(rnd() * 4) * 0.5, R.z0, x + 0.5, 7, R.z0 + 1)
      air(x, 5 + Math.floor(rnd() * 4) * 0.5, R.z1 - 1, x + 0.5, 7, R.z1)
    }
    // The wide opening with a jagged brick edge round it.
    air(R.x1 - 1, 0, 41, R.x1, 4.5, 51)
    for (let y = 0; y < 4.5; y += 0.5) {
      const a = rnd() < 0.5 ? 0.5 : 0
      const b = rnd() < 0.5 ? 0.5 : 0
      if (a) fill(R.x1 - 1, y, 41, R.x1 - 0.5, y + 0.5, 41.5, B.REDBRICK)
      if (b) fill(R.x1 - 1, y, 50.5, R.x1 - 0.5, y + 0.5, 51, B.REDBRICK)
    }
    for (let z = 41; z < 51; z += 0.5) if (rnd() < 0.35) fill(R.x1 - 1, 4, z, R.x1, 4.5, z + 0.5, B.REDBRICK)
    // Inside: navy sign band, back wall, counter, lane stripes.
    fill(R.x1 - 0.5, 4.5, 41.5, R.x1, 6.5, 50.5, B.NAVY)
    fill(R.x0 + 1, 0, R.z0 + 1, R.x0 + 1.5, 4, R.z1 - 1, B.EDGE)
    fill(9, 0, 41.5, 10, 1.1, 50.5, B.WOOD)
    fill(9, 1, 41.5, 10, 1.5, 50.5, B.NAVY)
    for (let z = 42.5; z < 50.5; z += 2.5) fill(3.5, -0.5, z, 9, 0, z + 0.25, B.STRIPE)
    fill(R.x0 + 1, 0, R.z0 + 1, R.x1 - 1, 0.5, R.z0 + 1.5, B.EDGE)
  }

  // --- Armory (east): the gun shop hall. Navy shell, hazard-striped door jambs, counters along the
  // walls (HUB.counters: displays + posters + vault doors are meshes in hub.js), orange pillars.
  const A = { x0: 33, x1: 46, z0: 34, z1: 58 }
  fill(A.x0, 0, A.z0, A.x1, 8, A.z1, B.EDGE)
  air(A.x0 + 1, 0, A.z0 + 1, A.x1 - 1, 7.5, A.z1 - 1)
  fill(A.x0 + 1, 7.5, A.z0 + 1, A.x1 - 1, 8, A.z1 - 1, B.NAVY)
  air(A.x0, 0, 42, A.x0 + 1, 5, 50)
  fill(A.x0, 0, 40.5, A.x0 + 1, 5, 42, B.HAZARD)
  fill(A.x0, 0, 50, A.x0 + 1, 5, 51.5, B.HAZARD)
  fill(A.x0 - 0.5, 5, 40, A.x0 + 1, 5.5, 52, B.NAVY)
  fill(A.x0 - 0.5, 6.5, A.z0, A.x0, 7, A.z1, B.NAVY)
  fill(A.x0 - 0.5, 7.5, A.z0, A.x0, 8, A.z1, B.TRIM)
  for (const z of [36, 37.5, 54, 55.5]) fill(A.x0 - 0.5, 1, z, A.x0, 5.5, z + 0.5, B.WINDOW)
  // Inside: lighter navy wainscot band, a dark lane down the middle.
  fill(A.x0 + 1, 0, A.z0 + 1, A.x1 - 1, 0.5, A.z0 + 1.5, B.NAVY)
  fill(A.x0 + 1, 0, A.z1 - 1.5, A.x1 - 1, 0.5, A.z1 - 1, B.NAVY)
  for (const x of [35, 44]) fill(x, -0.5, 44, x + 0.5, 0, 48, B.EDGE)
  // Counters: navy base, white top that overhangs the front.
  for (const c of HUB.counters) {
    const [fx, fz] = c.face
    const along = fz !== 0 // runs along X
    const hw = c.len / 2
    const x0 = along ? c.x - hw : c.x - c.depth / 2
    const x1 = along ? c.x + hw : c.x + c.depth / 2
    const z0 = along ? c.z - c.depth / 2 : c.z - hw
    const z1 = along ? c.z + c.depth / 2 : c.z + hw
    fill(x0, 0, z0, x1, 1, z1, B.NAVY)
    fill(Math.min(x0, x0 + fx * 0.5), 1, Math.min(z0, z0 + fz * 0.5), Math.max(x1, x1 + fx * 0.5), 1.5, Math.max(z1, z1 + fz * 0.5), B.COUNTER)
  }
  // Orange pillars between the bays.
  for (const [x, z] of [[34, 35], [39, 35], [44.5, 35], [34, 56.5], [39, 56.5], [44.5, 56.5], [44.5, 45.75]]) fill(x, 0, z, x + 0.5, 7.5, z + 0.5, B.ORANGEPOST)
  // Green toy-brick piles (as in the reference).
  fill(39.5, 0, 38.5, 40.5, 1, 39.5, B.LEGO_G)
  fill(39.75, 1, 38.75, 40.25, 2, 39.25, B.LEGO_G)
  fill(39.5, 0, 52.5, 40.5, 0.5, 53.5, B.LEGO_G)
  fill(31, 0, 51.5, 32.5, 0.5, 53, B.LEGO_G)

  // --- South: board plinth and the gift's platform ------------------------------------------
  fill(41.5, 0, 59.5, 45.5, 0.5, 66.5, B.NAVY)
  fill(5.5, 0, 63.5, 10.5, 0.5, 68.5, B.NAVY)
}

// A blocky statue on a plinth top (y0), facing the plaza (+Z). dir = +1 aims a rifle up toward
// +X (the beam), -1 heaves a brick wall toward -X.
function statue(fill, cx, cz, y0, dir) {
  const M = B.MARBLE
  const box = (x0, y0b, z0, x1, y1, z1, t = M) => {
    const a = cx + x0 * dir
    const b = cx + x1 * dir
    fill(Math.min(a, b), y0 + y0b, cz + z0, Math.max(a, b), y0 + y1, cz + z1, t)
  }
  // Legs in a wide stance, torso, head.
  box(-2, 0, -0.75, -0.5, 4, 0.75)
  box(0.5, 0, -0.75, 2, 4, 0.75)
  box(-2.25, 0, -1, -0.25, 0.5, 1.25)
  box(0.25, 0, -1, 2.25, 0.5, 1.25)
  box(-2, 4, -1, 2, 8.5, 1)
  box(-1, 8.5, -1, 1, 10.5, 1)
  box(-1.25, 9.5, -1.25, 1.25, 10, 1.25) // brow band
  if (dir > 0) {
    // Arms reach forward and to the side, a rifle angled up past them.
    box(2, 7, -0.75, 4.5, 8.5, 0.75)
    box(-2, 6.5, -0.75, -0.5, 8, 2)
    box(-0.5, 6.5, 0.5, 2.5, 7.5, 2)
    for (let s = 0; s < 14; s++) box(1 + s * 0.5, 7 + s * 0.5, -0.5, 2.5 + s * 0.5, 8 + s * 0.5, 0.5, B.EDGE)
    box(-1, 6, -0.5, 1.5, 7.5, 0.5, B.EDGE) // stock
    box(4, 8.5, -0.25, 5, 10, 0.25, B.EDGE) // magazine under the barrel line
  } else {
    // Both arms up, shoving a leaning brick wall over the shoulder.
    box(2, 8, -0.75, 3.5, 11.5, 0.75)
    box(-2, 7, -0.75, -0.5, 8.5, 0.75)
    box(-0.5, 7.5, -0.75, 2, 9, 0.75)
    for (let r = 0; r < 12; r++) box(2.5 + r * 0.2, 8 + r * 0.5, -1.5, 6 + r * 0.2, 8.5 + r * 0.5, -0.5, B.REDBRICK)
  }
}
