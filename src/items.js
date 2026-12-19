// Models for every gun-shop item (config.js ITEMS), built from a few boxes and cylinders so one
// definition serves everything: the first-person viewmodel (same frame as viewmodel.js: metres,
// forward -Z, grip near the origin), the armory's counter displays, the shop's blueprint hologram,
// the wall posters and the list / hotbar icons (rendered once into data URLs).
import {
  AmbientLight, BoxGeometry, BufferAttribute, Color, CylinderGeometry, DirectionalLight, DoubleSide, EdgesGeometry, Group, LineBasicMaterial,
  LineSegments, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { itemById } from './config.js'

// Palette.
const M = '#2b3038' // gun metal
const M2 = '#3d444f'
const DK = '#1f2328'
const S = '#c9ced6' // silver
const W = '#a85d2c' // wood
const W2 = '#7a4522'
const OL = '#4f5a3c' // olive
const TAN = '#8c7a52'
const RED = '#d72a22'
const TAPE = '#efe6c8'
const Y = '#ffcf1a'
const Y2 = '#e9b800'

// B: box [w, h, d] at [x, y, z] (+ rotation x, y, z). C: cylinder radius / length along an axis.
const B = (w, h, d, x, y, z, c, rx = 0, ry = 0, rz = 0) => ({ t: 'b', s: [w, h, d], p: [x, y, z], c, r: [rx, ry, rz] })
const C = (r, len, x, y, z, c, axis = 'z', seg = 12, r2 = r) => ({ t: 'c', s: [r, len, r2], p: [x, y, z], c, axis, seg })

// muzzle: where the flash / projectile leaves (viewmodel frame). spin: display tilt.
const MODELS = {
  rifle: {
    muzzle: [0, 0.012, -0.69],
    parts: [
      B(0.07, 0.085, 0.36, 0, 0, -0.08, M), B(0.066, 0.03, 0.3, 0, 0.055, -0.08, M2), C(0.016, 0.34, 0, 0.012, -0.42, M),
      B(0.078, 0.07, 0.2, 0, 0, -0.33, W), B(0.06, 0.03, 0.18, 0, 0.055, -0.34, W2), B(0.048, 0.048, 0.07, 0, 0.012, -0.62, M),
      B(0.05, 0.11, 0.06, 0, -0.085, 0.05, W2, -0.35), B(0.062, 0.09, 0.26, 0, -0.025, 0.24, W, 0.08), B(0.066, 0.1, 0.03, 0, -0.035, 0.37, M),
      B(0.05, 0.11, 0.075, 0, -0.1, -0.16, M, 0.18), B(0.046, 0.09, 0.072, 0, -0.18, -0.2, M, 0.42),
      B(0.05, 0.02, 0.075, 0, 0.09, -0.12, M2), B(0.069, 0.055, 0.065, 0, 0.125, -0.12, M2),
    ],
  },
  handcannon: {
    muzzle: [0, 0.035, -0.29],
    parts: [
      B(0.05, 0.065, 0.3, 0, 0.035, -0.1, S), B(0.046, 0.04, 0.26, 0, -0.012, -0.08, M2), C(0.013, 0.03, 0, 0.035, -0.265, DK),
      B(0.05, 0.15, 0.07, 0, -0.095, 0.035, M, -0.22), B(0.02, 0.045, 0.055, 0, -0.05, -0.03, M),
      B(0.012, 0.015, 0.012, 0, 0.074, -0.235, DK), B(0.032, 0.015, 0.012, 0, 0.074, 0.035, DK),
      B(0.052, 0.04, 0.008, 0, 0.04, 0.0, M2), B(0.052, 0.04, 0.008, 0, 0.04, 0.02, M2),
      B(0.04, 0.012, 0.18, 0, -0.038, -0.12, DK),
    ],
  },
  burst: {
    muzzle: [0, 0.01, -0.58],
    parts: [
      B(0.07, 0.09, 0.32, 0, 0, -0.06, DK), B(0.066, 0.03, 0.3, 0, 0.055, -0.07, OL), B(0.03, 0.04, 0.16, 0, 0.095, -0.06, DK),
      B(0.02, 0.04, 0.02, 0, 0.075, -0.13, DK), C(0.015, 0.3, 0, 0.01, -0.38, DK), B(0.08, 0.075, 0.22, 0, 0, -0.3, OL),
      B(0.05, 0.12, 0.07, 0, -0.11, -0.12, DK, 0.25), B(0.05, 0.11, 0.06, 0, -0.085, 0.06, OL, -0.35), B(0.06, 0.085, 0.24, 0, -0.02, 0.24, OL, 0.06),
      B(0.04, 0.035, 0.06, 0, 0.012, -0.55, DK),
    ],
  },
  shotgun: {
    muzzle: [0, 0.025, -0.75],
    parts: [
      B(0.06, 0.085, 0.24, 0, 0, 0, M), C(0.018, 0.62, 0, 0.025, -0.43, M), C(0.016, 0.5, 0, -0.016, -0.37, M2),
      B(0.066, 0.062, 0.2, 0, -0.018, -0.36, W), B(0.055, 0.1, 0.14, 0, -0.06, 0.16, W, 0.35), B(0.066, 0.12, 0.24, 0, -0.07, 0.33, W, 0.12),
      B(0.07, 0.13, 0.025, 0, -0.085, 0.46, DK, 0.12), B(0.02, 0.04, 0.06, 0, -0.06, 0.02, M), B(0.01, 0.012, 0.01, 0, 0.047, -0.73, S),
    ],
  },
  sniper: {
    muzzle: [0, 0.012, -0.96],
    parts: [
      B(0.065, 0.08, 0.34, 0, 0, 0, M), C(0.014, 0.72, 0, 0.012, -0.53, M), B(0.04, 0.035, 0.08, 0, 0.012, -0.9, DK),
      C(0.026, 0.3, 0, 0.1, -0.04, DK), C(0.034, 0.06, 0, 0.1, -0.2, DK), C(0.032, 0.05, 0, 0.1, 0.12, DK),
      B(0.02, 0.05, 0.02, 0, 0.06, -0.12, M), B(0.02, 0.05, 0.02, 0, 0.06, 0.05, M),
      B(0.06, 0.1, 0.34, 0, -0.03, 0.32, '#4a5a48', 0.05), B(0.05, 0.04, 0.12, 0, 0.03, 0.3, '#4a5a48'),
      B(0.05, 0.11, 0.06, 0, -0.085, 0.1, '#4a5a48', -0.35), B(0.05, 0.07, 0.07, 0, -0.07, -0.02, M),
      B(0.01, 0.13, 0.01, -0.025, -0.06, -0.5, M, 0, 0, 0.25), B(0.01, 0.13, 0.01, 0.025, -0.06, -0.5, M, 0, 0, -0.25),
    ],
  },
  smg: {
    muzzle: [0, 0.01, -0.34],
    parts: [
      B(0.065, 0.09, 0.32, 0, 0, -0.05, OL), B(0.03, 0.015, 0.22, 0, 0.052, -0.06, M), C(0.016, 0.13, 0, 0.01, -0.27, M),
      B(0.07, 0.07, 0.12, 0, 0, -0.2, M), B(0.04, 0.2, 0.06, 0, -0.14, -0.1, M, 0.08), B(0.05, 0.11, 0.06, 0, -0.085, 0.07, M, -0.3),
      B(0.02, 0.02, 0.24, 0, 0.0, 0.22, M), B(0.02, 0.02, 0.24, 0, -0.07, 0.22, M, -0.2), B(0.04, 0.11, 0.02, 0, -0.04, 0.34, M),
      B(0.02, 0.035, 0.02, 0, 0.07, -0.15, M),
    ],
  },
  grenade: {
    muzzle: [0, 0.02, -0.53],
    parts: [
      C(0.045, 0.42, 0, 0.02, -0.3, DK), C(0.085, 0.14, 0, -0.01, -0.02, M2, 'z', 8), B(0.06, 0.06, 0.3, 0, 0.07, -0.08, DK),
      B(0.05, 0.12, 0.06, 0, -0.1, 0.1, DK, -0.3), B(0.04, 0.1, 0.04, 0, -0.08, -0.33, DK), B(0.05, 0.09, 0.22, 0, 0.0, 0.27, OL),
      B(0.02, 0.04, 0.02, 0, 0.12, -0.25, '#e8732a'), C(0.05, 0.03, 0, 0.02, -0.52, M),
    ],
  },
  brickwall: {
    parts: [
      B(0.24, 0.14, 0.14, 0, 0, 0, Y),
      ...[0, 1, 2, 3].flatMap((i) => [0, 1].map((k) => C(0.026, 0.03, -0.09 + i * 0.06, 0.085, -0.032 + k * 0.064, Y2, 'y'))),
    ],
  },
  bandage: {
    parts: [C(0.08, 0.1, 0, 0, 0, '#f4f1ea', 'x', 16), C(0.03, 0.104, 0, 0, 0, '#bdb7ab', 'x'), B(0.1, 0.012, 0.18, 0, -0.074, 0.08, '#f4f1ea'), B(0.012, 0.04, 0.012, 0.052, 0.0, 0.0, RED), B(0.012, 0.012, 0.04, 0.052, 0.0, 0.0, RED)],
  },
  smoke: {
    parts: [C(0.055, 0.2, 0, 0, 0, '#6b7280', 'y'), C(0.057, 0.04, 0, 0.04, 0, '#4bd65a', 'y'), C(0.03, 0.04, 0, 0.12, 0, M, 'y'), B(0.05, 0.008, 0.012, 0.035, 0.14, 0, S), B(0.012, 0.1, 0.02, 0.06, 0.08, 0, M)],
  },
  dirtblock: { parts: [B(0.3, 0.22, 0.3, 0, 0, 0, '#7a5233'), B(0.304, 0.06, 0.304, 0, 0.085, 0, '#5fb043')] },
  sapling: {
    parts: [B(0.12, 0.08, 0.12, 0, -0.17, 0, '#b05a3a'), B(0.05, 0.2, 0.05, 0, -0.04, 0, '#6e4a2a'), B(0.2, 0.12, 0.2, 0, 0.1, 0, '#4fae3c'), B(0.13, 0.08, 0.13, 0, 0.19, 0, '#5bc248'), B(0.06, 0.05, 0.06, 0, 0.25, 0, '#6ad455')],
  },
  bridge: {
    parts: ['#ff4b4b', '#ff9b2f', '#ffe14a', '#4bd65a', '#3f9bff', '#a35cff'].map((c, i) => {
      const a = -0.9 + i * 0.36
      return B(0.075, 0.03, 0.14, Math.sin(a) * 0.2, Math.cos(a) * 0.12 - 0.06, 0, c, 0, 0, -a)
    }),
  },
  shield: {
    parts: [B(0.3, 0.36, 0.03, 0, 0, 0, '#55e6ff'), B(0.34, 0.03, 0.05, 0, 0.19, 0, M), B(0.34, 0.03, 0.05, 0, -0.19, 0, M), B(0.03, 0.4, 0.05, -0.17, 0, 0, M), B(0.03, 0.4, 0.05, 0.17, 0, 0, M), B(0.1, 0.1, 0.01, 0, 0, -0.02, '#c8f8ff')],
  },
  tnt: {
    parts: [C(0.035, 0.24, -0.04, 0, 0, RED, 'y'), C(0.035, 0.24, 0.04, 0, 0, RED, 'y'), C(0.035, 0.24, 0, 0, -0.06, RED, 'y'), B(0.17, 0.04, 0.14, 0, 0.05, -0.02, TAPE), B(0.17, 0.04, 0.14, 0, -0.06, -0.02, TAPE), B(0.012, 0.08, 0.012, 0, 0.15, -0.02, DK)],
  },
  turret: {
    side: true,
    parts: [
      B(0.02, 0.24, 0.02, 0, 0.0, 0.08, M, 0.35), B(0.02, 0.24, 0.02, -0.07, 0.0, -0.04, M, -0.2, 0, 0.3), B(0.02, 0.24, 0.02, 0.07, 0.0, -0.04, M, -0.2, 0, -0.3),
      B(0.06, 0.06, 0.32, 0, 0.13, 0, W), B(0.34, 0.03, 0.03, 0, 0.14, -0.13, DK), B(0.01, 0.01, 0.26, 0, 0.17, -0.04, S), B(0.03, 0.06, 0.04, 0, 0.1, 0.1, M),
    ],
  },
  c4: {
    parts: [B(0.22, 0.06, 0.14, 0, 0, 0, '#8a8f6a'), B(0.09, 0.022, 0.07, 0, 0.04, 0, DK), B(0.06, 0.006, 0.04, 0, 0.052, 0, '#3dff6a'), B(0.01, 0.012, 0.16, -0.06, 0.036, 0, RED), B(0.01, 0.012, 0.16, 0.06, 0.036, 0, '#3f7bff')],
  },
  rocket: {
    muzzle: [0, 0.02, -0.46],
    parts: [
      C(0.052, 0.8, 0, 0.02, -0.05, '#4f5a3a'), C(0.058, 0.06, 0, 0.02, -0.44, DK), C(0.058, 0.06, 0, 0.02, 0.34, DK), C(0.04, 0.1, 0, 0.02, -0.5, RED, 'z', 10, 0.004),
      B(0.03, 0.11, 0.045, 0, -0.07, 0.06, DK, -0.2), B(0.03, 0.09, 0.04, 0, -0.06, -0.16, DK), B(0.03, 0.05, 0.05, 0.06, 0.07, -0.1, DK),
    ],
  },
  cannon: {
    side: true,
    parts: [
      C(0.09, 0.6, 0, 0.15, -0.05, DK, 'z', 10), C(0.11, 0.05, 0, 0.15, -0.34, DK, 'z', 10), C(0.05, 0.08, 0, 0.15, 0.28, DK, 'z', 8),
      B(0.22, 0.1, 0.42, 0, 0.04, 0.02, '#e8b52a'), B(0.04, 0.1, 0.12, -0.08, 0.12, -0.02, '#e8b52a'), B(0.04, 0.1, 0.12, 0.08, 0.12, -0.02, '#e8b52a'),
      C(0.12, 0.04, -0.14, 0.02, -0.1, '#f2c53d', 'x', 10), C(0.12, 0.04, 0.14, 0.02, -0.1, '#f2c53d', 'x', 10),
      C(0.09, 0.04, -0.14, 0.0, 0.16, '#f2c53d', 'x', 10), C(0.09, 0.04, 0.14, 0.0, 0.16, '#f2c53d', 'x', 10),
    ],
  },
}

export const modelOf = (id) => MODELS[id] ?? MODELS.rifle

// --- Geometry --------------------------------------------------------------------------------------
const geoCache = new Map()
function partGeometry(p) {
  let g
  if (p.t === 'b') {
    g = new BoxGeometry(...p.s)
    g.rotateX(p.r[0])
    g.rotateY(p.r[1])
    g.rotateZ(p.r[2])
  } else {
    g = new CylinderGeometry(p.s[2], p.s[0], p.s[1], p.seg)
    if (p.axis === 'z') g.rotateX(Math.PI / 2)
    else if (p.axis === 'x') g.rotateZ(Math.PI / 2)
  }
  g.translate(...p.p)
  return g.toNonIndexed()
}

// One merged, vertex-coloured geometry per item (cached; shared by every mesh of it).
export function itemGeometry(id) {
  let g = geoCache.get(id)
  if (g) return g
  const geos = modelOf(id).parts.map((p) => {
    const pg = partGeometry(p)
    const c = new Color(p.c)
    const n = pg.attributes.position.count
    const a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      a[i * 3] = c.r
      a[i * 3 + 1] = c.g
      a[i * 3 + 2] = c.b
    }
    pg.setAttribute('color', new BufferAttribute(a, 3))
    pg.deleteAttribute('uv')
    return pg
  })
  g = mergeGeometries(geos)
  for (const x of geos) x.dispose()
  g.computeBoundingBox()
  geoCache.set(id, g)
  return g
}

const solidMat = new MeshLambertMaterial({ vertexColors: true })
const edgeCache = new Map()
function edges(id) {
  let e = edgeCache.get(id)
  if (!e) edgeCache.set(id, (e = new EdgesGeometry(itemGeometry(id), 25)))
  return e
}

// The real-looking model (one draw call).
export function solidItem(id) {
  const m = new Mesh(itemGeometry(id), solidMat)
  m.castShadow = true
  return m
}

// The shop's blueprint hologram: a see-through blue body + bright edges.
const holoMats = {
  body: new MeshBasicMaterial({ color: '#8fc4ff', transparent: true, opacity: 0.3, depthWrite: false, side: DoubleSide }),
  line: new LineBasicMaterial({ color: '#e6f4ff', transparent: true, opacity: 0.85 }),
}
export function holoItem(id) {
  const g = new Group()
  const body = new Mesh(itemGeometry(id), holoMats.body)
  body.renderOrder = 1
  const line = new LineSegments(edges(id), holoMats.line)
  line.renderOrder = 2
  g.add(body, line)
  return g
}

// Centre an object on its bounds and scale it so its largest side is `size`.
export function fitItem(obj, id, size) {
  const b = itemGeometry(id).boundingBox
  const sz = b.getSize(new Vector3())
  const k = size / Math.max(sz.x, sz.y, sz.z)
  const c = b.getCenter(new Vector3())
  const g = new Group()
  obj.position.set(-c.x, -c.y, -c.z)
  g.add(obj)
  g.scale.setScalar(k)
  return g
}

// --- Icons (data URLs): 'color' (owned), 'dark' (locked silhouette), 'lines' (blueprint) -----------
const icons = new Map()
let iconRenderer = null
let iconScene = null
let iconCam = null
const darkMat = new MeshBasicMaterial({ color: '#0d0f14' })
const lineWhite = new LineBasicMaterial({ color: '#ffffff' })

function iconSetup() {
  iconRenderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
  iconRenderer.setPixelRatio(1)
  iconScene = new Scene()
  iconScene.add(new AmbientLight('#ffffff', 1.1))
  const sun = new DirectionalLight('#ffffff', 1.6)
  sun.position.set(0.4, 1, 0.8)
  iconScene.add(sun)
  iconCam = new PerspectiveCamera(30, 1, 0.01, 20)
}

// Renders every item's icons once (call at boot, before the shop or armory need them).
export function bakeIcons(ids) {
  if (!iconRenderer) iconSetup()
  const R = iconRenderer
  for (const id of ids) {
    for (const style of ['color', 'dark', 'lines']) {
      const w = style === 'lines' ? 384 : 160
      const h = style === 'lines' ? 256 : 160
      R.setSize(w, h, false)
      iconCam.aspect = w / h
      const inner = style === 'lines' ? new LineSegments(edges(id), lineWhite) : new Mesh(itemGeometry(id), style === 'dark' ? darkMat : solidMat)
      const obj = fitItem(inner, id, 1)
      // Guns read best side-on and tilted up a little, like the reference posters.
      const gun = !!modelOf(id).muzzle || !!modelOf(id).side
      obj.rotation.set(gun ? 0.15 : 0.45, gun ? Math.PI / 2 + 0.12 : 0.7, gun ? -0.35 : 0)
      iconScene.add(obj)
      iconCam.position.set(0, 0, gun ? 2.15 : 2.6)
      iconCam.lookAt(0, 0, 0)
      iconCam.updateProjectionMatrix()
      R.setClearColor(0x000000, 0)
      R.clear()
      R.render(iconScene, iconCam)
      icons.set(`${id}:${style}`, R.domElement.toDataURL())
      iconScene.remove(obj)
    }
  }
  // One context is plenty; let this one go.
  R.dispose()
  R.forceContextLoss?.()
  iconRenderer = null
}

export function itemIcon(id, style = 'color') {
  return icons.get(`${id}:${style}`) ?? ''
}

// A blueprint poster (canvas) for the armory walls: grid, title and the line drawing.
export function posterCanvas(id) {
  const it = itemById(id)
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 340
  const g = c.getContext('2d')
  const bg = g.createLinearGradient(0, 0, 0, c.height)
  bg.addColorStop(0, '#4c6f9e')
  bg.addColorStop(1, '#36557f')
  g.fillStyle = bg
  g.fillRect(0, 0, c.width, c.height)
  g.strokeStyle = 'rgba(220,235,255,0.22)'
  g.lineWidth = 1
  for (let x = 0; x <= c.width; x += 32) {
    g.beginPath()
    g.moveTo(x + 0.5, 0)
    g.lineTo(x + 0.5, c.height)
    g.stroke()
  }
  for (let y = 0; y <= c.height; y += 32) {
    g.beginPath()
    g.moveTo(0, y + 0.5)
    g.lineTo(c.width, y + 0.5)
    g.stroke()
  }
  g.strokeStyle = 'rgba(235,245,255,0.75)'
  g.lineWidth = 6
  g.strokeRect(10, 10, c.width - 20, c.height - 20)
  g.font = `700 34px Fredoka, Arial, sans-serif`
  g.fillStyle = 'rgba(240,248,255,0.9)'
  g.textBaseline = 'top'
  g.fillText((it?.name ?? id).toUpperCase(), 32, 26)
  // Dimension line under the drawing.
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(80, c.height - 46)
  g.lineTo(c.width - 80, c.height - 46)
  g.moveTo(80, c.height - 56)
  g.lineTo(80, c.height - 36)
  g.moveTo(c.width - 80, c.height - 56)
  g.lineTo(c.width - 80, c.height - 36)
  g.stroke()
  const url = itemIcon(id, 'lines')
  const draw = () => g.drawImage(img, 60, 64, 392, 230)
  const img = new Image()
  img.onload = () => {
    draw()
    c.dispatchEvent(new Event('redraw'))
  }
  img.src = url
  return c
}

