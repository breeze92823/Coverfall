// The destructible arena: a dense grid of 0.5 m blocks drawn as one mesh per
// 32x16x32 chunk (only faces next to air, with baked vertex ambient occlusion).
// Each block has hit points; damage shows as procedural cracks in the shader,
// zero hp removes it. Pieces that lose every link to the deck fall as one
// rigid chunk (onCollapse) and shatter where they land.
import { BufferAttribute, BufferGeometry, Color, Mesh, MeshLambertMaterial, Sphere, Vector3 } from 'three'
import { BLOCKS, PAT, VOXEL } from './config.js'

export const S = VOXEL.size
export const NX = VOXEL.nx
export const NY = VOXEL.ny
export const NZ = VOXEL.nz
const CHX = VOXEL.chunk[0]
const CHY = VOXEL.chunk[1]
const CHZ = VOXEL.chunk[2]
const CX = Math.ceil(NX / CHX)
const CY = Math.ceil(NY / CHY)
const CZ = Math.ceil(NZ / CHZ)
const N = NX * NY * NZ
const LAYER = NX * NZ
const FLOOR_J = VOXEL.floorJ

// Per-type lookup tables (indexed by block id).
const NB = BLOCKS.length
export const SOLID = new Uint8Array(NB)
export const BULLET = new Uint8Array(NB)
export const OPAQUE = new Uint8Array(NB)
export const MAXHP = new Uint8Array(NB)
export const PATTERN = new Uint8Array(NB)
export const COL = new Float32Array(NB * 3) // linear-ish 0..1 sRGB components
for (let t = 1; t < NB; t++) {
  const b = BLOCKS[t]
  SOLID[t] = b.solid ? 1 : 0
  BULLET[t] = b.bullet ? 1 : 0
  OPAQUE[t] = b.opaque ? 1 : 0
  MAXHP[t] = b.hp
  PATTERN[t] = b.pattern
  const c = new Color(b.color)
  COL[t * 3] = c.r
  COL[t * 3 + 1] = c.g
  COL[t * 3 + 2] = c.b
}

export const vidx = (i, j, k) => i + NX * k + LAYER * j

// --- Shader --------------------------------------------------------------------
// Lambert (so shadows, fog and lights come for free) plus face patterns and cracks.
// Patterns use object-space position so a falling chunk keeps its look.
const PATTERN_GLSL = /* glsl */ `
varying vec3 vVP; varying vec3 vVN; varying vec2 vInfo;
vec2 cfHash2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float cfCrack(vec2 x, out float rnd) {
  vec2 n = floor(x); vec2 f = fract(x); vec2 mg; vec2 mr; float md = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)); vec2 r = g + cfHash2(n + g) - f; float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  md = 8.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 g = mg + vec2(float(i), float(j)); vec2 r = g + cfHash2(n + g) - f;
    if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  rnd = cfHash2(n + mg).x;
  return md;
}
`
const PATTERN_FRAG = /* glsl */ `
{
  vec3 an = abs(vVN);
  bool top = an.y > 0.5;
  vec2 uv = top ? vVP.xz : (an.x > 0.5 ? vVP.zy : vVP.xy);
  vec2 fv = fract(uv * 2.0);
  float pat = floor(vInfo.x + 0.5);
  float dmg = vInfo.y / 255.0;
  float shade = 1.0;
  float edge = min(min(fv.x, 1.0 - fv.x), min(fv.y, 1.0 - fv.y));
  if (pat < 0.5) {
  } else if (pat < 1.5) { // corrugated metal: vertical ribs
    if (!top) { float r = fract(uv.x * 3.0); shade = 0.84 + 0.16 * smoothstep(0.1, 0.3, r) * smoothstep(0.75, 0.55, r); }
    else shade = 0.96;
  } else if (pat < 2.5) { // deck tiles: 2 m checker with grout
    if (top) {
      float c = mod(floor(uv.x * 0.5) + floor(uv.y * 0.5), 2.0);
      vec2 g = fract(uv * 0.5); float gl = min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y));
      shade = mix(0.88, 1.0, c) * mix(0.78, 1.0, smoothstep(0.0, 0.018, gl));
    } else shade = 0.72;
  } else if (pat < 3.5) { // toy bricks: inset square per block, studs on top
    shade = 1.0 - 0.26 * (smoothstep(0.1, 0.13, edge) - smoothstep(0.17, 0.2, edge)) - 0.12 * (1.0 - smoothstep(0.0, 0.05, edge));
    if (top) { float d = length(fv - 0.5); shade += 0.12 * (smoothstep(0.24, 0.28, d) - smoothstep(0.3, 0.34, d)) - 0.06 * smoothstep(0.28, 0.24, d); }
  } else if (pat < 4.5) { // wood crate planks
    float grain = sin((uv.x + sin(uv.y * 5.0) * 0.08) * 46.0) * 0.5 + 0.5;
    float plank = fract(uv.y * 4.0);
    shade = 0.86 + 0.1 * grain;
    shade *= mix(0.62, 1.0, smoothstep(0.0, 0.08, plank));
    shade *= mix(0.7, 1.0, smoothstep(0.0, 0.07, edge));
  } else if (pat < 5.5) { // ladder: side rails + rungs, the rest is see-through
    bool rail = fv.x < 0.14 || fv.x > 0.86;
    bool rung = fract(uv.y * 3.0) < 0.2;
    if (!(rail || rung)) discard;
    shade = rail ? 0.9 : 1.0;
  } else if (pat < 6.5) { // railing: top bar + posts
    bool bar = fv.y > 0.8;
    bool post = fract(uv.x / 1.5) < 0.09;
    if (!(bar || post)) discard;
  } else if (pat < 7.5) { // steel deck plate
    vec2 q = fract(uv * 3.0) - 0.5;
    shade = 0.9 + 0.1 * step(0.36, abs(q.x) + abs(q.y));
    vec2 g = fract(uv); float gl = min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y));
    shade *= mix(0.75, 1.0, smoothstep(0.0, 0.02, gl));
  } else if (pat < 8.5) { // panels: soft 1 m seams
    vec2 g = fract(uv); float gl = min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y));
    shade = mix(0.86, 1.0, smoothstep(0.0, 0.025, gl));
  } else if (pat < 9.5) { // masonry: small running-bond bricks with mortar
    float row = floor(uv.y * 11.0);
    vec2 b = vec2(uv.x * 4.0 + mod(row, 2.0) * 0.5, uv.y * 11.0);
    vec2 bf = fract(b);
    float m = min(min(bf.x, 1.0 - bf.x) * 0.34, min(bf.y, 1.0 - bf.y));
    float v = cfHash2(floor(b)).x;
    shade = (0.8 + 0.26 * v) * mix(1.32, 1.0, smoothstep(0.03, 0.075, m));
  } else if (pat < 10.5) { // hazard: diagonal black stripes
    float s = fract((uv.x + uv.y) * 1.25);
    shade = mix(1.0, 0.1, smoothstep(0.48, 0.52, s) * (1.0 - smoothstep(0.96, 1.0, s)));
  } else if (pat < 11.5) { // grass: speckled top, darker earthy sides
    float n = cfHash2(floor(uv * 9.0)).x;
    shade = top ? 0.86 + 0.18 * n : mix(0.62, 0.95, step(0.72, fract(uv.y * 2.0))) * (0.92 + 0.08 * n);
  } else if (pat < 12.5) { // leaves: blotchy clumps
    float n = cfHash2(floor(uv * 5.0)).x;
    float n2 = cfHash2(floor(uv * 11.0) + 3.1).y;
    shade = 0.74 + 0.22 * n + 0.1 * n2;
  } else if (pat < 13.5) { // asphalt / gravel speckle
    float n = cfHash2(floor(uv * 18.0)).x;
    shade = 0.9 + 0.12 * n;
  } else { // hay / thatch: straw lines
    float s = sin(uv.y * 58.0 + sin(uv.x * 9.0) * 1.6) * 0.5 + 0.5;
    shade = (0.84 + 0.16 * s) * mix(0.8, 1.0, smoothstep(0.0, 0.06, edge));
  }
  if (dmg > 0.02) {
    float rnd;
    float e = cfCrack(uv * 2.3, rnd);
    float w = 0.015 + 0.06 * dmg;
    float show = step(rnd, dmg * 1.5 + 0.15);
    float crack = (1.0 - smoothstep(w * 0.5, w, e)) * show;
    shade *= mix(1.0, 0.16, crack) * (1.0 - dmg * 0.18);
  }
  diffuseColor.rgb *= shade;
}
`
export function makeVoxelMaterial() {
  const m = new MeshLambertMaterial({ vertexColors: true })
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aInfo;\nvarying vec3 vVP; varying vec3 vVN; varying vec2 vInfo;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVP = position; vVN = normal; vInfo = aInfo * 255.0;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${PATTERN_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${PATTERN_FRAG}`)
  }
  m.customProgramCacheKey = () => 'coverfall-voxel'
  return m
}

// --- Meshing tables ------------------------------------------------------------
const FACES = [
  { a: 0, s: 1, n: [1, 0, 0] }, { a: 0, s: -1, n: [-1, 0, 0] },
  { a: 1, s: 1, n: [0, 1, 0] }, { a: 1, s: -1, n: [0, -1, 0] },
  { a: 2, s: 1, n: [0, 0, 1] }, { a: 2, s: -1, n: [0, 0, -1] },
]
const CORNERS_POS = [[0, 0], [1, 0], [1, 1], [0, 1]]
const CORNERS_NEG = [[0, 0], [0, 1], [1, 1], [1, 0]]
const AO_LEVELS = [0.52, 0.7, 0.86, 1]
const FACE_LIGHT = [0.94, 0.94, 1.0, 0.7, 0.97, 0.97] // a touch of directional shading baked in

// Scratch buffers sized for the worst chunk.
const MAXQ = CHX * CHY * CHZ * 6
const SP = new Float32Array(MAXQ * 12)
const SN = new Int8Array(MAXQ * 12)
const SC = new Uint8Array(MAXQ * 12)
const SI8 = new Uint8Array(MAXQ * 8)
const SIDX = new Uint32Array(MAXQ * 6)

const _c = [0, 0, 0]
const _L = [0, 0, 0]
const _ao = [3, 3, 3, 3]
const _P = [0, 0, 0]

function hash3(i, j, k) {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

// Shared face emitter: `occ(x, y, z)` says whether a cell hides neighbour faces / darkens AO.
function emitFaces(ctx, i, j, k, t, dmgByte, occ, same, offX, offY, offZ) {
  const pat = PATTERN[t]
  const thin = pat === PAT.ladder || pat === PAT.rail
  const tint = 0.94 + hash3(i, j, k) * 0.09
  const r0 = COL[t * 3] * tint
  const g0 = COL[t * 3 + 1] * tint
  const b0 = COL[t * 3 + 2] * tint
  const c = _c
  const L = _L
  const ao = _ao
  const P = _P
  for (let f = 0; f < 6; f++) {
    if (thin && (f === 2 || f === 3)) continue
    const F = FACES[f]
    const nx = i + F.n[0]
    const ny = j + F.n[1]
    const nz = k + F.n[2]
    if (same(nx, ny, nz, t)) continue
    const a = F.a
    const u = (a + 1) % 3
    const v = (a + 2) % 3
    const corners = F.s > 0 ? CORNERS_POS : CORNERS_NEG
    L[0] = nx; L[1] = ny; L[2] = nz
    const q = ctx.q
    if (q >= MAXQ) return
    const vb = q * 4
    for (let ci = 0; ci < 4; ci++) {
      const cu = corners[ci][0]
      const cv = corners[ci][1]
      let lvl = 3
      if (!thin) {
        const du = cu ? 1 : -1
        const dv = cv ? 1 : -1
        c[0] = L[0]; c[1] = L[1]; c[2] = L[2]
        c[u] += du
        const s1 = occ(c[0], c[1], c[2])
        c[u] -= du; c[v] += dv
        const s2 = occ(c[0], c[1], c[2])
        c[u] += du
        const cc = occ(c[0], c[1], c[2])
        lvl = s1 && s2 ? 0 : 3 - (s1 + s2 + cc)
      }
      ao[ci] = lvl
      const p = (vb + ci) * 3
      P[0] = i; P[1] = j; P[2] = k
      P[a] += F.s > 0 ? 1 : 0
      P[u] += cu
      P[v] += cv
      SP[p] = (P[0] + offX) * S
      SP[p + 1] = (P[1] + offY) * S
      SP[p + 2] = (P[2] + offZ) * S
      SN[p] = F.n[0] * 127
      SN[p + 1] = F.n[1] * 127
      SN[p + 2] = F.n[2] * 127
      const lit = AO_LEVELS[lvl] * FACE_LIGHT[f]
      SC[p] = Math.min(255, r0 * lit * 255)
      SC[p + 1] = Math.min(255, g0 * lit * 255)
      SC[p + 2] = Math.min(255, b0 * lit * 255)
      SI8[(vb + ci) * 2] = pat
      SI8[(vb + ci) * 2 + 1] = dmgByte
    }
    const ib = q * 6
    if (ao[0] + ao[2] < ao[1] + ao[3]) {
      SIDX[ib] = vb + 1; SIDX[ib + 1] = vb + 2; SIDX[ib + 2] = vb + 3
      SIDX[ib + 3] = vb + 1; SIDX[ib + 4] = vb + 3; SIDX[ib + 5] = vb
    } else {
      SIDX[ib] = vb; SIDX[ib + 1] = vb + 1; SIDX[ib + 2] = vb + 2
      SIDX[ib + 3] = vb; SIDX[ib + 4] = vb + 2; SIDX[ib + 5] = vb + 3
    }
    ctx.q = q + 1
  }
}

function geometryFromScratch(q, old) {
  const g = old && old.userData.cap >= q ? old : new BufferGeometry()
  const nv = q * 4
  if (g !== old) {
    // Allocate with headroom so small edits reuse the buffers.
    const cap = Math.max(16, Math.ceil(q * 1.25))
    g.userData.cap = cap
    g.setAttribute('position', new BufferAttribute(new Float32Array(cap * 12), 3))
    g.setAttribute('normal', new BufferAttribute(new Int8Array(cap * 12), 3, true))
    g.setAttribute('color', new BufferAttribute(new Uint8Array(cap * 12), 3, true))
    g.setAttribute('aInfo', new BufferAttribute(new Uint8Array(cap * 8), 2, true))
    g.setIndex(new BufferAttribute(new Uint32Array(cap * 6), 1))
  }
  const pos = g.attributes.position
  pos.array.set(SP.subarray(0, nv * 3))
  g.attributes.normal.array.set(SN.subarray(0, nv * 3))
  g.attributes.color.array.set(SC.subarray(0, nv * 3))
  g.attributes.aInfo.array.set(SI8.subarray(0, nv * 2))
  g.index.array.set(SIDX.subarray(0, q * 6))
  for (const key of ['position', 'normal', 'color', 'aInfo']) g.attributes[key].needsUpdate = true
  g.index.needsUpdate = true
  g.setDrawRange(0, q * 6)
  return g
}

// --- World ---------------------------------------------------------------------
export class VoxelWorld {
  constructor(scene) {
    this.scene = scene
    this.types = new Uint8Array(N)
    this.hp = new Uint8Array(N)
    this.visit = new Uint32Array(N)
    this.stamp = 1
    this.queue = new Int32Array(VOXEL.collapseLimit + 8)
    this.material = makeVoxelMaterial()
    this.meshes = new Array(CX * CY * CZ).fill(null)
    this.dirty = new Set()
    this.pendingIntegrity = []
    this.version = 0
    this.shadows = false
    this.onBreak = null // (i, j, k, type, cause)
    this.onCollapse = null // ([{ i, j, k, t }])
    this.hit = { hit: false, i: 0, j: 0, k: 0, t: 0, dist: 0, nx: 0, ny: 0, nz: 0, x: 0, y: 0, z: 0 }
    this._occ = (x, y, z) => OPAQUE[this.get(x, y, z)]
    this._same = (x, y, z, t) => {
      const nt = this.get(x, y, z)
      return nt !== 0 && (OPAQUE[nt] === 1 || nt === t)
    }
  }

  get(i, j, k) {
    if (i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ) return 0
    return this.types[i + NX * k + LAYER * j]
  }

  typeAt(x, y, z) {
    return this.get(Math.floor(x / S), Math.floor(y / S), Math.floor(z / S))
  }

  solidAt(x, y, z) {
    return SOLID[this.typeAt(x, y, z)] === 1
  }

  // Map building writes straight into the grid; call rebuildAll() after.
  setRaw(i, j, k, t) {
    if (i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ) return
    const id = i + NX * k + LAYER * j
    this.types[id] = t
    this.hp[id] = t ? MAXHP[t] : 0
  }

  clear() {
    this.types.fill(0)
    this.hp.fill(0)
    this.pendingIntegrity.length = 0
    this.version++
  }

  setShadows(on) {
    this.shadows = on
    for (const m of this.meshes) if (m) m.castShadow = m.receiveShadow = on
  }

  rebuildAll() {
    this.dirty.clear()
    for (let c = 0; c < this.meshes.length; c++) this.buildChunk(c)
  }

  markDirtyAt(i, j, k) {
    const cx = (i / CHX) | 0
    const cy = (j / CHY) | 0
    const cz = (k / CHZ) | 0
    this.dirty.add(cx + CX * (cz + CZ * cy))
    // Neighbouring chunks share face culling and AO along the border.
    const li = i % CHX
    const lj = j % CHY
    const lk = k % CHZ
    if (li === 0 && cx > 0) this.dirty.add(cx - 1 + CX * (cz + CZ * cy))
    if (li === CHX - 1 && cx < CX - 1) this.dirty.add(cx + 1 + CX * (cz + CZ * cy))
    if (lj === 0 && cy > 0) this.dirty.add(cx + CX * (cz + CZ * (cy - 1)))
    if (lj === CHY - 1 && cy < CY - 1) this.dirty.add(cx + CX * (cz + CZ * (cy + 1)))
    if (lk === 0 && cz > 0) this.dirty.add(cx + CX * (cz - 1 + CZ * cy))
    if (lk === CHZ - 1 && cz < CZ - 1) this.dirty.add(cx + CX * (cz + 1 + CZ * cy))
  }

  buildChunk(c) {
    const cx = c % CX
    const cz = ((c / CX) | 0) % CZ
    const cy = (c / (CX * CZ)) | 0
    const ctx = { q: 0 }
    const types = this.types
    const hp = this.hp
    const i1 = Math.min(NX, (cx + 1) * CHX)
    const j1 = Math.min(NY, (cy + 1) * CHY)
    const k1 = Math.min(NZ, (cz + 1) * CHZ)
    for (let j = cy * CHY; j < j1; j++) {
      for (let k = cz * CHZ; k < k1; k++) {
        let id = cx * CHX + NX * k + LAYER * j
        for (let i = cx * CHX; i < i1; i++, id++) {
          const t = types[id]
          if (!t) continue
          const mh = MAXHP[t]
          const dmg = mh ? Math.round((1 - hp[id] / mh) * 255) : 0
          emitFaces(ctx, i, j, k, t, dmg, this._occ, this._same, 0, 0, 0)
        }
      }
    }
    let mesh = this.meshes[c]
    if (ctx.q === 0) {
      if (mesh) mesh.visible = false
      return
    }
    if (!mesh) {
      mesh = new Mesh(geometryFromScratch(ctx.q, null), this.material)
      mesh.matrixAutoUpdate = false
      mesh.castShadow = mesh.receiveShadow = this.shadows
      this.meshes[c] = mesh
      this.scene.add(mesh)
    } else {
      const g = geometryFromScratch(ctx.q, mesh.geometry)
      if (g !== mesh.geometry) {
        mesh.geometry.dispose()
        mesh.geometry = g
      }
    }
    if (!mesh.geometry.boundingSphere) {
      const hx = (CHX * S) / 2
      const hy = (CHY * S) / 2
      const hz = (CHZ * S) / 2
      mesh.geometry.boundingSphere = new Sphere(new Vector3(cx * CHX * S + hx, cy * CHY * S + hy, cz * CHZ * S + hz), Math.hypot(hx, hy, hz) + 0.01)
    }
    mesh.visible = true
  }

  // Rebuild what changed (bounded per frame) and drop unsupported pieces.
  update() {
    if (this.pendingIntegrity.length) this.processIntegrity()
    if (!this.dirty.size) return
    let n = 0
    for (const c of this.dirty) {
      this.buildChunk(c)
      this.dirty.delete(c)
      if (++n >= VOXEL.rebuildBudget) break
    }
  }

  // --- Editing ------------------------------------------------------------------
  // amount of hp to remove. Returns 0 nothing, 1 cracked, 2 broke.
  damage(i, j, k, amount, cause = 'bullet') {
    if (i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ) return 0
    const id = i + NX * k + LAYER * j
    const t = this.types[id]
    if (!t) return 0
    const mh = MAXHP[t]
    if (!mh) return 0
    const h = this.hp[id] - amount
    if (h <= 0) {
      this.remove(i, j, k)
      this.onBreak?.(i, j, k, t, cause)
      return 2
    }
    this.hp[id] = h
    this.markDirtyAt(i, j, k)
    return 1
  }

  remove(i, j, k) {
    const id = i + NX * k + LAYER * j
    if (!this.types[id]) return
    this.types[id] = 0
    this.hp[id] = 0
    this.markDirtyAt(i, j, k)
    this.pendingIntegrity.push(id)
    this.version++
  }

  place(i, j, k, t) {
    if (i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ) return false
    const id = i + NX * k + LAYER * j
    if (this.types[id]) return false
    this.types[id] = t
    this.hp[id] = MAXHP[t]
    this.markDirtyAt(i, j, k)
    this.version++
    return true
  }

  // Sphere of damage; returns the number of blocks destroyed.
  explode(x, y, z, radius, power, cause = 'tnt') {
    const r = radius / S
    const ci = x / S
    const cj = y / S
    const ck = z / S
    let broke = 0
    const i0 = Math.max(0, Math.floor(ci - r))
    const i1 = Math.min(NX - 1, Math.ceil(ci + r))
    const j0 = Math.max(0, Math.floor(cj - r))
    const j1 = Math.min(NY - 1, Math.ceil(cj + r))
    const k0 = Math.max(0, Math.floor(ck - r))
    const k1 = Math.min(NZ - 1, Math.ceil(ck + r))
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        for (let i = i0; i <= i1; i++) {
          const dx = i + 0.5 - ci
          const dy = j + 0.5 - cj
          const dz = k + 0.5 - ck
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / r
          if (d > 1) continue
          if (!this.types[i + NX * k + LAYER * j]) continue
          // Ragged edge: the rim takes random partial damage so craters look torn.
          const falloff = 1 - d * d
          const amount = power * falloff * (0.75 + Math.random() * 0.5)
          if (this.damage(i, j, k, Math.min(255, amount), cause) === 2) broke++
        }
      }
    }
    return broke
  }

  // --- Structural integrity -----------------------------------------------------------
  processIntegrity() {
    const seeds = this.pendingIntegrity
    this.pendingIntegrity = []
    const stamp = ++this.stamp
    for (const id of seeds) {
      const i = id % NX
      const k = ((id / NX) | 0) % NZ
      const j = (id / LAYER) | 0
      if (i > 0) this.flood(id - 1, stamp)
      if (i < NX - 1) this.flood(id + 1, stamp)
      if (k > 0) this.flood(id - NX, stamp)
      if (k < NZ - 1) this.flood(id + NX, stamp)
      if (j > 0) this.flood(id - LAYER, stamp)
      if (j < NY - 1) this.flood(id + LAYER, stamp)
    }
  }

  flood(start, stamp) {
    const types = this.types
    const visit = this.visit
    if (!types[start] || visit[start] === stamp) return
    const q = this.queue
    const limit = VOXEL.collapseLimit
    let head = 0
    let tail = 0
    q[tail++] = start
    visit[start] = stamp
    while (head < tail) {
      const id = q[head++]
      const j = (id / LAYER) | 0
      if (j <= FLOOR_J) return // touches the deck: anchored
      const i = id % NX
      const k = ((id / NX) | 0) % NZ
      // Six neighbours, unrolled.
      let n
      if (i > 0 && types[(n = id - 1)] && visit[n] !== stamp) { visit[n] = stamp; q[tail++] = n }
      if (i < NX - 1 && types[(n = id + 1)] && visit[n] !== stamp) { visit[n] = stamp; q[tail++] = n }
      if (k > 0 && types[(n = id - NX)] && visit[n] !== stamp) { visit[n] = stamp; q[tail++] = n }
      if (k < NZ - 1 && types[(n = id + NX)] && visit[n] !== stamp) { visit[n] = stamp; q[tail++] = n }
      if (types[(n = id - LAYER)] && visit[n] !== stamp) { visit[n] = stamp; q[tail++] = n }
      if (j < NY - 1 && types[(n = id + LAYER)] && visit[n] !== stamp) { visit[n] = stamp; q[tail++] = n }
      if (tail >= limit) return // too big to be loose: treat as anchored
    }
    // Floating: lift it out of the grid and hand it to the collapse system.
    const piece = new Array(tail)
    for (let p = 0; p < tail; p++) {
      const id = q[p]
      const i = id % NX
      const k = ((id / NX) | 0) % NZ
      const j = (id / LAYER) | 0
      const t = types[id]
      piece[p] = { i, j, k, t, hp: this.hp[id] }
    }
    for (const v of piece) {
      const id = vidx(v.i, v.j, v.k)
      types[id] = 0
      this.hp[id] = 0
      this.markDirtyAt(v.i, v.j, v.k)
    }
    this.version++
    this.onCollapse?.(piece)
  }

  // --- Queries ------------------------------------------------------------------------
  // Any solid block inside the box (metres)?
  boxSolid(minX, minY, minZ, maxX, maxY, maxZ) {
    const i0 = Math.floor(minX / S)
    const i1 = Math.floor((maxX - 1e-6) / S)
    const j0 = Math.floor(minY / S)
    const j1 = Math.floor((maxY - 1e-6) / S)
    const k0 = Math.floor(minZ / S)
    const k1 = Math.floor((maxZ - 1e-6) / S)
    for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) if (SOLID[this.get(i, j, k)]) return true
    return false
  }

  boxHasType(minX, minY, minZ, maxX, maxY, maxZ, t) {
    const i0 = Math.floor(minX / S)
    const i1 = Math.floor((maxX - 1e-6) / S)
    const j0 = Math.floor(minY / S)
    const j1 = Math.floor((maxY - 1e-6) / S)
    const k0 = Math.floor(minZ / S)
    const k1 = Math.floor((maxZ - 1e-6) / S)
    for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) if (this.get(i, j, k) === t) return true
    return false
  }

  // DDA ray march (metres). mask: BULLET or SOLID table. Fills and returns this.hit.
  raycast(ox, oy, oz, dx, dy, dz, maxDist, mask = BULLET) {
    const h = this.hit
    h.hit = false
    const x = ox / S
    const y = oy / S
    const z = oz / S
    let i = Math.floor(x)
    let j = Math.floor(y)
    let k = Math.floor(z)
    const stepX = dx > 0 ? 1 : -1
    const stepY = dy > 0 ? 1 : -1
    const stepZ = dz > 0 ? 1 : -1
    const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity
    const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity
    const tdz = dz !== 0 ? Math.abs(1 / dz) : Infinity
    let tmx = dx > 0 ? (i + 1 - x) * tdx : dx < 0 ? (x - i) * tdx : Infinity
    let tmy = dy > 0 ? (j + 1 - y) * tdy : dy < 0 ? (y - j) * tdy : Infinity
    let tmz = dz > 0 ? (k + 1 - z) * tdz : dz < 0 ? (z - k) * tdz : Infinity
    const maxT = maxDist / S
    let t = 0
    let axis = -1
    for (let n = 0; n < 1024; n++) {
      if (i >= 0 && j >= 0 && k >= 0 && i < NX && j < NY && k < NZ) {
        const tp = this.types[i + NX * k + LAYER * j]
        if (tp && mask[tp]) {
          h.hit = true
          h.i = i; h.j = j; h.k = k; h.t = tp
          h.dist = t * S
          h.nx = axis === 0 ? -stepX : 0
          h.ny = axis === 1 ? -stepY : 0
          h.nz = axis === 2 ? -stepZ : 0
          h.x = ox + dx * h.dist
          h.y = oy + dy * h.dist
          h.z = oz + dz * h.dist
          return h
        }
      } else if ((i < 0 && stepX < 0) || (i >= NX && stepX > 0) || (k < 0 && stepZ < 0) || (k >= NZ && stepZ > 0) || (j >= NY && stepY > 0)) {
        break // left the grid for good
      }
      if (tmx < tmy && tmx < tmz) {
        t = tmx; tmx += tdx; i += stepX; axis = 0
      } else if (tmy < tmz) {
        t = tmy; tmy += tdy; j += stepY; axis = 1
      } else {
        t = tmz; tmz += tdz; k += stepZ; axis = 2
      }
      if (t > maxT) break
    }
    return h
  }
}

// Builds a standalone mesh for a loose piece (all faces not hidden by the piece itself).
export function buildPieceGeometry(piece) {
  const set = new Map()
  for (const v of piece) set.set(vidx(v.i, v.j, v.k), v.t)
  const occ = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ ? 0 : OPAQUE[set.get(vidx(x, y, z)) || 0])
  const same = (x, y, z, t) => {
    if (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ) return false
    const nt = set.get(vidx(x, y, z)) || 0
    return nt !== 0 && (OPAQUE[nt] === 1 || nt === t)
  }
  const ctx = { q: 0 }
  for (const v of piece) {
    const mh = MAXHP[v.t]
    const dmg = mh ? Math.round((1 - v.hp / mh) * 255) : 0
    emitFaces(ctx, v.i, v.j, v.k, v.t, Math.max(dmg, 40), occ, same, 0, 0, 0)
  }
  return ctx.q ? geometryFromScratch(ctx.q, null) : null
}
