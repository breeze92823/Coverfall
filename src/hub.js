// The hub (lobby): the voxel plaza from hubgen.js plus its non-voxel dressing (light beam with
// floating bricks, signs, the Win Streak board, the Free Rewards gift, the armory's glowing door,
// far-off navy towers), the player's avatar walking it in third person, other online players
// standing around, and the trigger zones / tap targets the hub UI (hubui.js) reacts to.
// Everything here lives in one Group that is hidden during matches.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, Object3D, PlaneGeometry, Raycaster, ShaderMaterial, Sprite, SpriteMaterial, SRGBColorSpace, Vector2, Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import * as audio from './audio.js'
import { Body } from './body.js'
import { BLOCKS, CAMERA, COARSE_POINTER, GROUND_Y, HUB, NET } from './config.js'
import { dirFromAngles } from './game.js'
import { buildHub } from './hubgen.js'
import { inputState, setHubMode } from './input.js'
import { PlayerAvatar } from './avatar/playerAvatar.js'
import { fitItem, modelOf, posterCanvas, solidItem } from './items.js'
import { SOLID } from './voxels.js'

const G = GROUND_Y
const FONT = 'Fredoka, Arial, sans-serif'
const _v = new Vector3()
const IDLE = { grounded: true, speed: 0, verticalVelocity: 0, turn: 0 }
const _o = new Object3D()
const angDiff = (a, b) => {
  const d = a - b
  return d - Math.PI * 2 * Math.floor((d + Math.PI) / (Math.PI * 2))
}
const hashStr = (s) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

// --- Canvas helpers ------------------------------------------------------------------------
function canvasTex(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 4
  return { c, g: c.getContext('2d'), tex }
}

function outlinedText(g, text, x, y, size, fill = '#fff', stroke = '#16213a', align = 'center', weight = 700) {
  g.font = `${weight} ${size}px ${FONT}`
  g.textAlign = align
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  g.lineWidth = size * 0.2
  g.strokeStyle = stroke
  g.strokeText(text, x, y)
  g.fillStyle = fill
  g.fillText(text, x, y)
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

function flame(g, x, y, s) {
  g.save()
  g.translate(x, y)
  g.scale(s, s)
  g.fillStyle = '#ff8a1c'
  g.beginPath()
  g.moveTo(0, -12)
  g.bezierCurveTo(9, -3, 10, 4, 0, 10)
  g.bezierCurveTo(-10, 4, -9, -3, -3, -6)
  g.bezierCurveTo(-3, -1, 0, -2, 0, -12)
  g.fill()
  g.fillStyle = '#fff3c4'
  g.beginPath()
  g.moveTo(0, -2)
  g.bezierCurveTo(4, 2, 4, 6, 0, 8)
  g.bezierCurveTo(-4, 6, -4, 2, 0, -2)
  g.fill()
  g.restore()
}

// One merged, vertex-coloured mesh from [geometry, colour] pairs (a single draw call).
function merged(parts, material) {
  const geos = parts.map(([geo, color]) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    const c = new Color(color)
    const n = g.attributes.position.count
    const a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      a[i * 3] = c.r
      a[i * 3 + 1] = c.g
      a[i * 3 + 2] = c.b
    }
    g.setAttribute('color', new BufferAttribute(a, 3))
    if (g.attributes.uv) g.deleteAttribute('uv')
    return g
  })
  const m = new Mesh(mergeGeometries(geos), material)
  for (const g of geos) g.dispose()
  return m
}
const boxAt = (w, h, d, x, y, z) => new BoxGeometry(w, h, d).translate(x, y, z)

// Small brick texture (masonry) for the floating / scattered bricks.
function brickTexture() {
  const { g, tex } = canvasTex(64, 32)
  g.fillStyle = '#d9cfc4'
  g.fillRect(0, 0, 64, 32)
  for (let r = 0; r < 4; r++) {
    for (let col = -1; col < 4; col++) {
      const x = col * 20 + (r % 2) * 10 + 1
      const shade = 150 + ((r * 7 + col * 13) % 5) * 12
      g.fillStyle = `rgb(${shade + 20}, ${Math.round(shade * 0.42)}, ${Math.round(shade * 0.34)})`
      g.fillRect(x, r * 8 + 1, 18, 6)
    }
  }
  return tex
}

// A name tag sprite: level hexagon + name.
function makeTag(name, level) {
  const { c, g, tex } = canvasTex(512, 96)
  const draw = () => {
    g.clearRect(0, 0, 512, 96)
    g.font = `700 44px ${FONT}`
    const tw = Math.min(400, g.measureText(name).width)
    const x0 = 256 - (tw + 64) / 2
    g.save()
    g.translate(x0 + 24, 48)
    g.beginPath()
    for (let i = 0; i < 6; i++) g.lineTo(Math.cos((i / 6) * Math.PI * 2 + Math.PI / 6) * 22, Math.sin((i / 6) * Math.PI * 2 + Math.PI / 6) * 22)
    g.closePath()
    g.fillStyle = '#e9edf4'
    g.fill()
    g.lineWidth = 4
    g.strokeStyle = '#6b7a96'
    g.stroke()
    g.restore()
    outlinedText(g, String(level), x0 + 24, 50, 26, '#3a4766', '#e9edf4', 'center')
    outlinedText(g, name, x0 + 60, 50, 44, '#ffffff', 'rgba(10,16,30,0.85)', 'left')
    tex.needsUpdate = true
  }
  draw()
  const s = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
  s.scale.set(3.2, 0.6, 1)
  s.center.set(0.5, 0)
  s.renderOrder = 30
  s.userData.redraw = draw
  void c
  return s
}

export class Hub {
  // ctx: { scene, camera, world, sky }
  constructor(ctx) {
    Object.assign(this, ctx)
    this.group = new Group()
    this.group.visible = false
    this.scene.add(this.group)
    this.active = false
    this.time = 0
    this.redraws = []
    // Callbacks (main.js / hubui.js).
    this.onZone = null // (name, inside)
    this.onTap = null // (name)
    this.onNear = null // (item id | null): the armory counter the player stands at
    this.near = null
    // Player avatar.
    this.body = new Body(this.world)
    this.yaw = HUB.spawnYaw
    this.camYaw = HUB.spawnYaw
    this.camPitch = HUB.cam.pitch
    this.camDist = HUB.cam.dist
    this.camD = HUB.cam.dist // smoothed (pulled in by walls)
    // The player's Bloxity character (skin, clothes, parts, accessories, proportions).
    this.avatar = new PlayerAvatar()
    this.group.add(this.avatar.holder)
    this.tag = null
    this.name = 'You'
    this.level = 1
    this.stepDist = 0
    this.zonesIn = {}
    this.frozen = false // UI modal open: the avatar stands still
    this.sensitivity = 1
    // Others online.
    this.crowd = [] // { name, avatar, tag }
    this.crowdKey = ''
    this.rosterWanted = []
    // Board.
    this.boardTab = 0
    this.boardT = 0
    this.boardData = null
    this.me = { name: 'You', stats: null }
    this.ray = new Raycaster()
    this.pickables = []

    this.buildProps()
    this.installTaps()
    document.fonts?.load?.(`700 64px Fredoka`).then(() => this.redraws.forEach((f) => f()), () => {})
  }

  // --- Dressing ---------------------------------------------------------------------------------
  buildProps() {
    const grp = this.group
    const lambertV = new MeshLambertMaterial({ vertexColors: true })

    // Light beam: two additive cylinders, soft at the rim, fading upward.
    const [bx, bz] = HUB.beam
    const beamMat = (inner) =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        fog: false,
        uniforms: { uTime: { value: 0 }, uColor: { value: new Color(inner ? '#ffffff' : '#8fd8ff') }, uAmp: { value: inner ? 0.95 : 0.55 } },
        vertexShader:
          'varying vec2 vUv; varying float vF; void main(){ vUv = uv; vec3 n = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vF = abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
        fragmentShader:
          'uniform float uTime; uniform vec3 uColor; uniform float uAmp; varying vec2 vUv; varying float vF; void main(){ float up = pow(1.0 - vUv.y, 0.7); float rim = pow(vF, 2.2); float flick = 0.9 + 0.1 * sin(uTime * 3.0 + vUv.y * 20.0); gl_FragColor = vec4(uColor * uAmp * up * rim * flick, 1.0); }',
      })
    this.beamMats = [beamMat(false), beamMat(true)]
    const outer = new Mesh(new CylinderGeometry(1.35, 1.35, 70, 20, 1, true).translate(0, 35, 0), this.beamMats[0])
    const inner = new Mesh(new CylinderGeometry(0.42, 0.42, 70, 12, 1, true).translate(0, 35, 0), this.beamMats[1])
    for (const m of [outer, inner]) {
      m.position.set(bx, G - 0.4, bz)
      m.renderOrder = 5
      m.frustumCulled = false
      grp.add(m)
    }

    // Floating bricks spiralling up the beam.
    const brickMat = new MeshLambertMaterial({ map: brickTexture() })
    this.floaters = new InstancedMesh(new BoxGeometry(0.95, 0.48, 0.48), brickMat, 10)
    this.floatData = []
    for (let i = 0; i < 10; i++) this.floatData.push({ a: (i / 10) * Math.PI * 2, y: 9 + (i % 5) * 2.6, r: 1.6 + (i % 3) * 0.7, s: 0.3 + (i % 4) * 0.08 })
    grp.add(this.floaters)
    // Loose bricks lying round the gift and the armory door.
    const lying = [[5.2, 69.5], [6.4, 70.2], [10.8, 62.4], [11.6, 63.3], [4.6, 64.8], [30.6, 50.8], [31.8, 49.6], [12.4, 70.6]]
    const loose = new InstancedMesh(new BoxGeometry(0.95, 0.48, 0.48), brickMat, lying.length)
    lying.forEach(([x, z], i) => {
      _o.position.set(x, G + 0.24, z)
      _o.rotation.set(0, (i * 1.7) % Math.PI, 0)
      _o.updateMatrix()
      loose.setMatrixAt(i, _o.matrix)
    })
    grp.add(loose)

    // Signs.
    this.sign('▶ PLAY', 9, 2.2, [24, G + 5.2, 16.1], 0, { size: 160 })
    if (HUB.range) this.sign('FIRING RANGE', 8.4, 1.6, [15.56, G + 5.5, 46], Math.PI / 2, { size: 120, fill: '#ffffff', stroke: '#1a2236' })
    this.sign('LOADOUT', 4.2, 0.9, [32.44, G + 6.05, 46], -Math.PI / 2, { size: 120, fill: '#ffffff', stroke: '#1a2236' })
    this.giftSign = this.sign('Free Rewards', 3.6, 0.8, [8, G + 3.6, 66], null, { size: 110, fill: '#ffffff', stroke: '#1d2a4a' })

    // Armory door: glowing outline round the opening (unlit white = looks emissive).
    const glow = new MeshBasicMaterial({ color: '#f4f8ff' })
    const door = mergeGeometries([
      boxAt(0.12, 5.1, 0.18, 32.95, G + 2.55, 41.85),
      boxAt(0.12, 5.1, 0.18, 32.95, G + 2.55, 50.15),
      boxAt(0.12, 0.18, 8.48, 32.95, G + 5.0, 46),
      boxAt(0.1, 0.12, 6.2, 32.9, G + 4.4, 46),
      boxAt(0.1, 3.3, 0.12, 32.9, G + 2.75, 42.9),
      boxAt(0.1, 3.3, 0.12, 32.9, G + 2.75, 49.1),
    ])
    grp.add(new Mesh(door, glow))

    // TNT bundle on the crates by the dais.
    const tnt = merged(
      [
        [new CylinderGeometry(0.22, 0.22, 1.1, 10).translate(-0.24, 0, 0), '#d72a22'],
        [new CylinderGeometry(0.22, 0.22, 1.1, 10).translate(0.24, 0, 0), '#d72a22'],
        [new CylinderGeometry(0.22, 0.22, 1.1, 10).translate(0, 0, 0.4), '#e2352c'],
        [boxAt(1.05, 0.26, 0.95, 0, 0.05, 0.15), '#efe6c8'],
      ],
      lambertV,
    )
    tnt.rotation.z = Math.PI / 2
    tnt.position.set(9, G + 2.25, 24)
    grp.add(tnt)

    if (HUB.range) {
      // Firing range targets on the back wall + a pair of rifles on the counter.
      const ringTex = (() => {
        const { g, tex } = canvasTex(128, 128)
        for (let i = 0; i < 5; i++) {
          g.beginPath()
          g.arc(64, 64, 62 - i * 12, 0, Math.PI * 2)
          g.fillStyle = i % 2 ? '#ffffff' : '#e23b2e'
          g.fill()
        }
        return tex
      })()
      const targetMat = new MeshLambertMaterial({ map: ringTex, transparent: true })
      for (const z of [43.5, 46, 48.5]) {
        const t = new Mesh(new PlaneGeometry(1.4, 1.4), targetMat)
        t.position.set(3.56, G + 2, z)
        t.rotation.y = Math.PI / 2
        grp.add(t)
      }
      const rifles = merged(
        [
          [boxAt(0.14, 0.18, 1.3, 0, 0, 0), '#2b3038'],
          [boxAt(0.12, 0.16, 0.5, 0, -0.03, 0.85), '#9a5a2e'],
          [boxAt(0.1, 0.3, 0.14, 0, -0.2, -0.1), '#2b3038'],
        ],
        lambertV,
      )
      for (const [z, r] of [[44, 0.3], [48, -0.4]]) {
        const m = rifles.clone()
        m.position.set(9.5, G + 1.62, z)
        m.rotation.set(0, Math.PI / 2 + r, Math.PI / 2)
        grp.add(m)
      }
    }
    this.buildArmory(lambertV)

    // Free Rewards gift (bobs and turns).
    this.gift = merged(
      [
        [boxAt(1.6, 1.3, 1.6, 0, 0.65, 0), '#f4f6fa'],
        [boxAt(1.8, 0.35, 1.8, 0, 1.45, 0), '#ffffff'],
        [boxAt(0.36, 1.64, 1.64, 0, 0.83, 0), '#f2b41c'],
        [boxAt(1.64, 1.64, 0.36, 0, 0.83, 0), '#f2b41c'],
        [boxAt(1.84, 0.39, 0.38, 0, 1.45, 0), '#f2b41c'],
        [boxAt(0.38, 0.39, 1.84, 0, 1.45, 0), '#f2b41c'],
        [boxAt(0.5, 0.45, 0.2, -0.3, 1.85, 0).rotateZ(0.5), '#f6c02a'],
        [boxAt(0.5, 0.45, 0.2, 0.3, 1.85, 0).rotateZ(-0.5), '#f6c02a'],
      ],
      lambertV,
    )
    this.gift.position.set(HUB.gift[0], G + 0.5, HUB.gift[1])
    this.gift.userData.pick = 'gift'
    grp.add(this.gift)
    this.pickables.push(this.gift)

    // Win Streak board on two legs.
    const B = HUB.board
    this.boardCanvas = canvasTex(640, 744)
    const board = new Group()
    board.position.set(B.x, G + B.y, B.z)
    board.rotation.y = B.yaw
    const frame = new Mesh(new BoxGeometry(B.w + 0.4, B.h + 0.4, 0.3), new MeshLambertMaterial({ color: '#1b2440' }))
    frame.position.set(0, B.h / 2, -0.18)
    const face = new Mesh(new PlaneGeometry(B.w, B.h), new MeshBasicMaterial({ map: this.boardCanvas.tex, toneMapped: false }))
    face.position.set(0, B.h / 2, 0)
    face.userData.pick = 'board'
    const legMat = new MeshLambertMaterial({ color: '#2b3654' })
    for (const x of [-B.w * 0.3, B.w * 0.3]) {
      const leg = new Mesh(new BoxGeometry(0.5, B.y + 0.5, 0.5), legMat)
      leg.position.set(x, -B.y / 2 + 0.25, -0.3)
      board.add(leg)
    }
    board.add(frame, face)
    grp.add(board)
    this.pickables.push(face)
    this.drawBoard()
    this.redraws.push(() => this.drawBoard())

    // Invisible tap targets for the doors and the pad.
    const pickMat = new MeshBasicMaterial({ visible: false })
    const pickBox = (name, x0, y0, z0, x1, y1, z1) => {
      const m = new Mesh(boxAt(x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, G + (y0 + y1) / 2, (z0 + z1) / 2), pickMat)
      m.userData.pick = name
      grp.add(m)
      this.pickables.push(m)
    }
    if (HUB.range) pickBox('range', 10, 0, 41, 15.6, 4.5, 51)
    pickBox('pad', 14, 0.5, 16, 34, 1.6, 29)

    // Far-off navy towers and floating slabs round the plaza (one draw call).
    const parts = []
    const towers = [
      [-14, 18, 7, 46], [-20, 46, 6, 36], [-12, 74, 8, 52], [62, 12, 8, 50], [66, 40, 6, 34], [60, 70, 9, 44],
      [24, -18, 10, 40], [6, -12, 6, 28], [40, -14, 7, 32], [24, 100, 9, 42], [-4, 96, 6, 30], [52, 96, 7, 36],
    ]
    for (const [x, z, w, h] of towers) {
      const y0 = G - 26
      parts.push([boxAt(w, h, w, x, y0 + h / 2, z), '#26304a'])
      parts.push([boxAt(w + 0.6, 0.5, w + 0.6, x, y0 + h - 3, z), '#e0662c'])
      parts.push([boxAt(w * 0.6, h * 0.25, w * 0.6, x + w * 0.1, y0 + h + h * 0.125, z - w * 0.1), '#2e3a58'])
    }
    for (const [x, y, z, w] of [[-6, 2, 40, 5], [56, -4, 58, 6], [18, -8, -6, 7], [36, 6, 92, 5]]) parts.push([boxAt(w, 2, w * 0.8, x, G + y, z), '#2b3654'])
    const far = merged(parts, lambertV)
    far.matrixAutoUpdate = false
    grp.add(far)
  }

  // --- Armory (gun shop hall) -------------------------------------------------------------------------
  buildArmory(lambertV) {
    const grp = this.group
    const A = { x0: 34, x1: 45, z0: 35, z1: 57 } // inner faces
    // Pegboard on the three walls (one texture, repeated).
    const peg = canvasTex(128, 128)
    peg.g.fillStyle = '#6f7d93'
    peg.g.fillRect(0, 0, 128, 128)
    peg.g.fillStyle = '#2a3244'
    for (let y = 8; y < 128; y += 16) for (let x = 8; x < 128; x += 16) peg.g.fillRect(x - 2.5, y - 2.5, 5, 5)
    peg.tex.wrapS = peg.tex.wrapT = 1000 // RepeatWrapping
    const pegMat = (w, h) => {
      const t = peg.tex.clone()
      t.repeat.set(w / 1.2, h / 1.2)
      t.needsUpdate = true
      return new MeshLambertMaterial({ map: t })
    }
    const pegH = 4.4
    const pegY = G + 1.5 + pegH / 2
    const north = new Mesh(new PlaneGeometry(A.x1 - A.x0, pegH), pegMat(A.x1 - A.x0, pegH))
    north.position.set((A.x0 + A.x1) / 2, pegY, A.z0 + 0.52)
    const south = new Mesh(new PlaneGeometry(A.x1 - A.x0, pegH), pegMat(A.x1 - A.x0, pegH))
    south.position.set((A.x0 + A.x1) / 2, pegY, A.z1 - 0.02)
    south.rotation.y = Math.PI
    const east = new Mesh(new PlaneGeometry(A.z1 - A.z0, pegH), pegMat(A.z1 - A.z0, pegH))
    east.position.set(A.x1 - 0.02, pegY, (A.z0 + A.z1) / 2)
    east.rotation.y = -Math.PI / 2
    grp.add(north, south, east)

    // Counters: yellow trim along the front, gold stands, the item on display, a blueprint poster.
    const parts = []
    for (const c of HUB.counters) {
      const [fx, fz] = c.face
      const along = fz !== 0
      const front = c.depth / 2 + 0.5
      const tx = c.x + fx * (front + 0.01)
      const tz = c.z + fz * (front + 0.01)
      parts.push([boxAt(along ? c.len : 0.04, 0.08, along ? 0.04 : c.len, tx, G + 1.36, tz), '#ffc531'])
      parts.push([boxAt(along ? c.len - 0.1 : 0.03, 0.05, along ? 0.03 : c.len - 0.1, c.x + fx * (c.depth / 2 + 0.01), G + 0.95, c.z + fz * (c.depth / 2 + 0.01)), '#e9edf4'])
      // Display tray + two gold stands.
      const sx = along ? 1 : 0
      const sz = along ? 0 : 1
      parts.push([boxAt(along ? 2.6 : 1.1, 0.06, along ? 1.1 : 2.6, c.x + fx * 0.1, G + 1.53, c.z + fz * 0.1), '#c9ced8'])
      for (const k of [-0.75, 0.75]) parts.push([boxAt(0.22, 0.14, 0.22, c.x + sx * k + fx * 0.1, G + 1.63, c.z + sz * k + fz * 0.1), '#ffc531'])
      // The item itself.
      const gun = !!modelOf(c.id).muzzle
      const item = fitItem(solidItem(c.id), c.id, gun ? 1.7 : 1.0)
      item.position.set(c.x + fx * 0.1, G + (gun ? 1.95 : 2.0), c.z + fz * 0.1)
      // Guns lie along the counter, tilted up like the reference displays.
      item.rotation.set(0, Math.atan2(fx, fz) + (gun ? Math.PI / 2 : 0.5), gun ? -0.35 : 0, 'YXZ')
      if (gun) item.rotateZ(0.2)
      grp.add(item)
      // Poster on the wall behind.
      const poster = posterCanvas(c.id)
      const ptex = new CanvasTexture(poster)
      ptex.colorSpace = SRGBColorSpace
      poster.addEventListener('redraw', () => (ptex.needsUpdate = true))
      const pm = new Mesh(new PlaneGeometry(3.4, 2.25), new MeshBasicMaterial({ map: ptex, toneMapped: false }))
      pm.position.set(c.x - fx * (c.depth / 2 + 0.05), G + 4.25, c.z - fz * (c.depth / 2 + 0.05))
      if (c.face[0] === -1) pm.position.x = A.x1 - 0.06
      if (c.face[1] === 1) pm.position.z = A.z0 + 0.56
      if (c.face[1] === -1) pm.position.z = A.z1 - 0.06
      pm.rotation.y = Math.atan2(fx, fz)
      grp.add(pm)
      // Tap target: the counter + its display.
      const pick = new Mesh(boxAt(along ? c.len : c.depth + 0.6, 2.4, along ? c.depth + 0.6 : c.len, c.x, G + 1.2, c.z), new MeshBasicMaterial({ visible: false }))
      pick.userData.pick = `shop:${c.id}`
      grp.add(pick)
      this.pickables.push(pick)
    }
    // Ceiling trusses + hanging lights.
    const yT = G + 7.1
    for (const z of [40, 46, 52]) {
      parts.push([boxAt(A.x1 - A.x0, 0.14, 0.14, (A.x0 + A.x1) / 2, yT, z), '#1b2232'])
      parts.push([boxAt(A.x1 - A.x0, 0.12, 0.12, (A.x0 + A.x1) / 2, yT - 0.6, z), '#1b2232'])
      let k = 0
      for (let x = A.x0 + 0.7; x < A.x1; x += 0.9) parts.push([new BoxGeometry(0.07, 0.82, 0.07).rotateZ(k++ % 2 ? 0.75 : -0.75).translate(x, yT - 0.3, z), '#1b2232'])
    }
    for (let z = A.z0 + 1; z < A.z1; z += 5.5) parts.push([boxAt(0.12, 0.12, A.z1 - A.z0, (A.x0 + A.x1) / 2 + 2.5, yT + 0.1, (A.z0 + A.z1) / 2), '#1b2232'])
    const lamps = []
    for (const [x, z] of [[37, 39], [42, 39], [37, 46], [42, 46], [37, 53], [42, 53]]) {
      parts.push([new CylinderGeometry(0.42, 0.5, 0.3, 14).translate(x, G + 6.35, z), '#1c2028'])
      parts.push([new CylinderGeometry(0.03, 0.03, 0.6, 6).translate(x, G + 6.8, z), '#1c2028'])
      lamps.push(new CylinderGeometry(0.4, 0.4, 0.02, 14).translate(x, G + 6.19, z))
    }
    const fittings = merged(parts, lambertV)
    fittings.matrixAutoUpdate = false
    grp.add(fittings)
    grp.add(new Mesh(mergeGeometries(lamps), new MeshBasicMaterial({ color: '#fffbea' })))

    // Vault doors either side of the entrance (inside).
    const vparts = [
      [new CylinderGeometry(1.75, 1.75, 0.3, 24), '#68748a'],
      [new CylinderGeometry(1.35, 1.35, 0.34, 24), '#7f8ba1'],
      [new CylinderGeometry(0.42, 0.42, 0.42, 16), '#9aa6bb'],
      [boxAt(0.18, 0.46, 1.7, 0, 0, 0), '#d6dde8'],
      [boxAt(0.18, 0.46, 1.7, 0, 0, 0).rotateY(Math.PI / 2), '#d6dde8'],
    ]
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      vparts.push([new CylinderGeometry(0.11, 0.11, 0.36, 8).translate(Math.cos(a) * 1.55, 0, Math.sin(a) * 1.55), '#c3cbd8'])
    }
    const vault = merged(vparts, lambertV)
    for (const [x, z] of HUB.vaults) {
      const v = vault.clone()
      v.position.set(x + 0.17, G + 2.45, z)
      v.rotation.z = Math.PI / 2
      grp.add(v)
    }

    // The E / tap prompt that floats by the counter in reach.
    const kc = canvasTex(128, 128)
    const touch = matchMedia?.('(pointer: coarse)').matches
    roundRect(kc.g, 10, 10, 108, 108, 22)
    kc.g.fillStyle = 'rgba(28,32,42,0.92)'
    kc.g.fill()
    kc.g.lineWidth = 6
    kc.g.strokeStyle = 'rgba(255,255,255,0.55)'
    kc.g.stroke()
    roundRect(kc.g, 22, 18, 84, 84, 14)
    kc.g.strokeStyle = 'rgba(255,255,255,0.25)'
    kc.g.lineWidth = 3
    kc.g.stroke()
    outlinedText(kc.g, touch ? 'TAP' : 'E', 64, 62, touch ? 34 : 58, '#ffffff', 'rgba(0,0,0,0.4)')
    this.keycap = new Sprite(new SpriteMaterial({ map: kc.tex, depthTest: false, transparent: true }))
    this.keycap.scale.setScalar(0.62)
    this.keycap.renderOrder = 40
    this.keycap.visible = false
    this.keycap.userData.pick = 'keycap'
    grp.add(this.keycap)
    this.pickables.push(this.keycap)
  }

  // A double-sided text plane (yaw null = a sprite that faces the camera).
  sign(text, w, h, [x, y, z], yaw, { size = 120, fill = '#ffffff', stroke = '#16213a' } = {}) {
    const px = 1024
    const { g, tex } = canvasTex(px, Math.round((px * h) / w))
    const draw = () => {
      g.clearRect(0, 0, g.canvas.width, g.canvas.height)
      outlinedText(g, text, px / 2, g.canvas.height / 2 + size * 0.06, size, fill, stroke)
      tex.needsUpdate = true
    }
    draw()
    this.redraws.push(draw)
    let obj
    if (yaw === null) {
      obj = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
      obj.scale.set(w, h, 1)
    } else {
      obj = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false }))
      obj.rotation.y = yaw
    }
    obj.position.set(x, y, z)
    obj.renderOrder = 6
    this.group.add(obj)
    return obj
  }

  // --- Win Streak board -----------------------------------------------------------------------
  // net: net.state (boards + ranks); me: { name, stats } with this player's lifetime stats.
  setBoard(net, me) {
    this.boardData = net?.boards ? { boards: net.boards, ranks: net.ranks } : null
    this.me = me
    this.drawBoard()
  }

  cycleBoard() {
    this.boardTab = (this.boardTab + 1) % NET.boards.length
    this.boardT = 0
    this.drawBoard()
  }

  drawBoard() {
    const { g, tex } = this.boardCanvas
    const W = 640
    const H = 744
    const spec = NET.boards[this.boardTab]
    const fmt = (v) => (spec.time ? `${Math.floor(v / 3600)}h ${Math.floor((v % 3600) / 60)}m` : Math.round(v).toLocaleString())
    const bg = g.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#1f2b4c')
    bg.addColorStop(1, '#131b31')
    g.fillStyle = bg
    g.fillRect(0, 0, W, H)
    // Title.
    outlinedText(g, spec.title, W / 2, 52, 44, '#ffffff', '#0d1426')
    g.font = `700 44px ${FONT}`
    const tw = g.measureText(spec.title).width
    flame(g, W / 2 - tw / 2 - 30, 52, 1.6)
    flame(g, W / 2 + tw / 2 + 30, 52, 1.6)
    // Rows.
    const rows = this.boardData?.boards?.[spec.stat] ?? []
    const rankCol = ['#ffcf3a', '#cfd8e6', '#e0905a']
    const rowH = 66
    const y0 = 104
    if (!rows.length) {
      outlinedText(g, this.boardData ? 'No scores yet: be the first!' : 'Connect to see the top players', W / 2, y0 + 3 * rowH, 30, '#c9d4ea', '#0d1426', 'center', 600)
    }
    for (let i = 0; i < Math.min(7, rows.length); i++) {
      const r = rows[i]
      const y = y0 + i * rowH + rowH / 2
      if (i % 2 === 0) {
        g.fillStyle = 'rgba(255,255,255,0.04)'
        g.fillRect(14, y - rowH / 2 + 4, W - 28, rowH - 8)
      }
      outlinedText(g, `#${i + 1}`, 52, y, 30, rankCol[i] ?? '#ffffff', '#0d1426')
      const hue = hashStr(r.name) % 360
      g.fillStyle = `hsl(${hue}, 55%, 55%)`
      g.fillRect(96, y - 20, 40, 40)
      g.fillStyle = '#f1c79e'
      g.fillRect(104, y - 10, 24, 22)
      outlinedText(g, r.name.slice(0, 18), 152, y, 32, '#ffffff', '#0d1426', 'left', 600)
      outlinedText(g, fmt(r.value), W - 40, y, 34, '#ffffff', '#0d1426', 'right')
    }
    // This player's row.
    const yMe = y0 + 7 * rowH + 18
    roundRect(g, 20, yMe, W - 40, 64, 14)
    g.fillStyle = '#2f3e66'
    g.fill()
    g.lineWidth = 3
    g.strokeStyle = 'rgba(255,255,255,0.35)'
    g.stroke()
    const rank = this.boardData?.ranks?.[spec.stat]
    const myVal = spec.stat === 'coins' ? this.me.coins ?? 0 : this.me.stats?.[spec.stat] ?? 0
    roundRect(g, 34, yMe + 16, 64, 32, 16)
    g.fillStyle = '#4a5a86'
    g.fill()
    outlinedText(g, rank ? (rank > 50 ? '50+' : `#${rank}`) : '-', 66, yMe + 33, 22, '#ffffff', '#1a2440')
    outlinedText(g, (this.me.name || 'You').slice(0, 18), 112, yMe + 33, 30, '#ffffff', '#0d1426', 'left', 600)
    outlinedText(g, fmt(myVal), W - 44, yMe + 33, 32, '#ffd23f', '#0d1426', 'right')
    // Tabs.
    const tabs = NET.boards
    const tabY = H - 30
    const step = (W - 40) / tabs.length
    tabs.forEach((b, i) => {
      outlinedText(g, b.tab, 20 + step * (i + 0.5), tabY, 20, i === this.boardTab ? '#ffffff' : '#6f7ea3', '#0d1426', 'center', 700)
    })
    g.fillStyle = '#ffffff'
    g.fillRect(20 + step * this.boardTab + 14, tabY + 14, step - 28, 3)
    tex.needsUpdate = true
  }

  // --- Taps on the world (board, gift, doors, pad) ----------------------------------------------
  installTaps() {
    let down = null
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.active || this.paused) return
        const t = e.target
        if (t?.tagName !== 'CANVAS' && !t?.classList?.contains('touch-zone')) return
        down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }
      },
      { capture: true },
    )
    window.addEventListener(
      'pointerup',
      (e) => {
        if (!down || down.id !== e.pointerId) return
        const d = down
        down = null
        if (!this.active || this.paused || performance.now() - d.t > 450) return
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > HUB.tapSlop) return
        this.pick(e.clientX, e.clientY)
      },
      { capture: true },
    )
  }

  pick(x, y) {
    const ndc = new Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1)
    this.ray.setFromCamera(ndc, this.camera)
    const hits = this.ray.intersectObjects(this.pickables, false)
    if (!hits.length) return
    // Something solid in front of the target blocks the tap.
    const h = hits[0]
    const o = this.camera.position
    const d = this.ray.ray.direction
    const wall = this.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, h.distance, SOLID)
    if (wall.hit && wall.dist < h.distance - 0.6) return
    let name = h.object.userData.pick
    if (name === 'keycap') name = this.near ? `shop:${this.near}` : null
    if (!name) return
    if (name === 'board') this.cycleBoard()
    audio.ui('click')
    this.onTap?.(name)
  }

  // --- Player + others -------------------------------------------------------------------------
  // name / level for the tag (the look itself comes from the player's Bloxity avatar).
  setPlayer(name, level) {
    if (name !== this.name || level !== this.level || !this.tag) {
      this.name = name
      this.level = level
      if (this.tag) {
        this.tag.parent?.remove(this.tag)
        this.tag.material.map.dispose()
        this.tag.material.dispose()
      }
      this.tag = makeTag(name, level)
      this.group.add(this.tag)
    }
    this.avatar.setShadows(this.world.shadows)
  }

  // Others in this server room who aren't in a match stand around the spawn, each in their own
  // Bloxity outfit (relayed by the server; guests and unknown looks wear the default character).
  // Only entries whose name or look changed are rebuilt.
  setRoster(list) {
    const max = COARSE_POINTER ? HUB.maxPlayersMobile : HUB.maxPlayers
    const show = list.filter((p) => !p.inMatch).slice(0, max)
    const key = show.map((p) => `${p.name}:${p.lookKey ?? ''}`).join('|')
    if (key === this.crowdKey) return
    this.crowdKey = key
    const old = new Map(this.crowd.map((c) => [`${c.name}:${c.lookKey}`, c]))
    const next = []
    show.forEach((p, i) => {
      const k = `${p.name}:${p.lookKey ?? ''}`
      let c = old.get(k)
      if (c) old.delete(k)
      else c = this.makeOther(p)
      const [x, z, yaw] = HUB.hangouts[i % HUB.hangouts.length]
      c.x = x
      c.z = z
      c.yaw = yaw
      c.avatar.holder.position.set(x, G, z)
      c.tag.position.set(x, G + c.avatar.height + 0.32, z)
      next.push(c)
    })
    for (const c of old.values()) this.disposeOther(c)
    this.crowd = next
  }

  makeOther(p) {
    const h = hashStr(p.name)
    const look = p.look
    const avatar = new PlayerAvatar({ live: false, equipped: () => look?.e ?? {}, proportions: () => look?.p ?? null, skinUrl: () => null })
    avatar.setShadows(this.world.shadows)
    this.group.add(avatar.holder)
    const tag = makeTag(p.name, 1 + (h % 9))
    tag.scale.set(2.6, 0.49, 1)
    this.group.add(tag)
    const c = { name: p.name, lookKey: p.lookKey ?? '', avatar, tag, yaw: 0, x: 0, z: 0, phase: (h % 100) / 16 }
    // The tag rises with a tall avatar once its proportions are in.
    avatar.onChange = () => c.tag.position.set(c.x, G + avatar.height + 0.32, c.z)
    return c
  }

  disposeOther(c) {
    c.avatar.dispose()
    c.tag.parent?.remove(c.tag)
    c.tag.material.map.dispose()
    c.tag.material.dispose()
  }

  // --- Enter / leave -----------------------------------------------------------------------------
  enter() {
    buildHub(this.world)
    this.world.rebuildAll()
    this.sky.setHooks?.(false)
    this.sky.setSunDir?.(HUB.sunDir)
    this.group.visible = true
    this.active = true
    setHubMode(true)
    this.body.reset(HUB.spawn[0], G + 0.01, HUB.spawn[1])
    this.yaw = this.camYaw = HUB.spawnYaw
    this.camPitch = HUB.cam.pitch
    this.camD = this.camDist
    this.zonesIn = {}
    if (Math.abs(this.camera.fov - CAMERA.fov) > 0.01) {
      this.camera.fov = CAMERA.fov
      this.camera.updateProjectionMatrix()
    }
    inputState.look.dx = inputState.look.dy = 0
    inputState.zoom = 0
  }

  exit() {
    this.sky.setSunDir?.(null)
    this.active = false
    this.group.visible = false
    setHubMode(false)
    for (const k of Object.keys(this.zonesIn)) if (this.zonesIn[k]) this.onZone?.(k, false)
    this.zonesIn = {}
  }

  // --- Frame ------------------------------------------------------------------------------------
  update(dt) {
    this.time += dt
    const inp = inputState
    const C = HUB.cam
    // Camera orbit + zoom.
    const sens = CAMERA.lookSensitivity * 1.9 * this.sensitivity
    this.camYaw -= inp.look.dx * sens
    this.camPitch = Math.max(C.minPitch, Math.min(C.maxPitch, this.camPitch - inp.look.dy * sens))
    inp.look.dx = inp.look.dy = 0
    if (inp.zoom) {
      this.camDist = Math.max(C.minDist, Math.min(C.maxDist, this.camDist * Math.pow(C.zoomStep, inp.zoom)))
      inp.zoom = 0
    }
    // Move relative to the camera.
    const b = this.body
    const mx = this.frozen ? 0 : inp.move.x
    const mz = this.frozen ? 0 : inp.move.z
    const sy = Math.sin(this.camYaw)
    const cy = Math.cos(this.camYaw)
    let wx = -sy * mz + cy * mx
    let wz = -cy * mz - sy * mx
    const wl = Math.hypot(wx, wz)
    const speed = inp.sprint ? HUB.sprintSpeed : HUB.walkSpeed
    if (wl > 1) {
      wx /= wl
      wz /= wl
    }
    const subs = dt > 1 / 45 ? 2 : 1
    const jump = !this.frozen && inp.jump && b.grounded
    for (let s = 0; s < subs; s++) b.step(dt / subs, wx * speed, wz * speed, jump && s === 0, 0)
    if (jump) audio.jumpSound()
    inp.jump = false
    if (wl > 0.05) this.yaw += angDiff(Math.atan2(-wx, -wz), this.yaw) * Math.min(1, dt * 12)
    if (b.pos.y < G - 6) b.reset(HUB.spawn[0], G + 0.01, HUB.spawn[1])
    const hs = Math.hypot(b.vel.x, b.vel.z)
    // Footsteps.
    if (b.grounded && hs > 1.5) {
      this.stepDist += hs * dt
      if (this.stepDist > 2.3) {
        this.stepDist = 0
        const under = this.world.typeAt(b.pos.x, b.pos.y - 0.1, b.pos.z)
        audio.footstep(b.pos, BLOCKS[under]?.sound ?? 'concrete', true)
      }
    }
    const h = this.avatar.holder
    h.position.set(b.pos.x, b.pos.y, b.pos.z)
    h.rotation.y = this.yaw + Math.PI // the rig faces +Z; yaw 0 looks toward -Z
    const turn = Math.max(-1, Math.min(1, angDiff(this.yaw, this.lastYaw ?? this.yaw) / Math.max(dt, 1e-3) / 6))
    this.lastYaw = this.yaw
    this.avatar.update(dt, { grounded: b.grounded, speed: hs, verticalVelocity: b.vel.y, turn })
    if (this.tag) this.tag.position.set(b.pos.x, b.pos.y + this.avatar.height + 0.32, b.pos.z)

    // Camera behind the avatar, pulled in by walls.
    const tx = b.pos.x
    const ty = b.pos.y + C.height
    const tz = b.pos.z
    const back = dirFromAngles(this.camYaw, this.camPitch, _v).negate()
    const hit = this.world.raycast(tx, ty, tz, back.x, back.y, back.z, this.camDist, SOLID)
    const want = hit.hit ? Math.max(1.2, hit.dist - 0.35) : this.camDist
    this.camD += (want - this.camD) * Math.min(1, dt * (want < this.camD ? 20 : 5))
    const cam = this.camera
    cam.position.set(tx + back.x * this.camD, ty + back.y * this.camD, tz + back.z * this.camD)
    cam.rotation.set(this.camPitch, this.camYaw, 0, 'YXZ')
    audio.setListener(cam.position.x, cam.position.y, cam.position.z, cam.rotation.y)

    // Armory counters: the nearest one in reach gets the E / tap prompt.
    let near = null
    let nearD = HUB.counterReach
    for (const c of HUB.counters) {
      const fx = c.x + c.face[0] * (c.depth / 2 + 0.5)
      const fz = c.z + c.face[1] * (c.depth / 2 + 0.5)
      const along = c.face[1] !== 0
      // Distance to the counter's front edge segment.
      const ex = along ? Math.max(c.x - c.len / 2, Math.min(c.x + c.len / 2, b.pos.x)) : fx
      const ez = along ? fz : Math.max(c.z - c.len / 2, Math.min(c.z + c.len / 2, b.pos.z))
      const d = Math.hypot(b.pos.x - ex, b.pos.z - ez)
      if (d < nearD) {
        nearD = d
        near = c
      }
    }
    if ((near?.id ?? null) !== this.near) {
      this.near = near?.id ?? null
      this.onNear?.(this.near)
    }
    this.keycap.visible = !!near
    if (near) {
      this.keycap.position.set(near.x + near.face[0] * 0.6, G + 2.75 + Math.sin(this.time * 3) * 0.06, near.z + near.face[1] * 0.6)
    }

    // Zones.
    for (const [name, z] of Object.entries(HUB.zones)) {
      if (name === 'range' && !HUB.range) continue
      const [x0, z0, x1, z1] = z.box
      const inside = b.pos.x > x0 && b.pos.x < x1 && b.pos.z > z0 && b.pos.z < z1 && b.pos.y >= G + (z.minY ?? -1)
      if (inside !== !!this.zonesIn[name]) {
        this.zonesIn[name] = inside
        this.onZone?.(name, inside)
      }
    }

    // Dressing.
    for (const m of this.beamMats) m.uniforms.uTime.value = this.time
    const [bx, bz] = HUB.beam
    this.floatData.forEach((f, i) => {
      const a = f.a + this.time * f.s
      const y = G + f.y + Math.sin(this.time * 0.8 + i) * 0.6
      _o.position.set(bx + Math.cos(a) * f.r, y, bz + Math.sin(a) * f.r)
      _o.rotation.set(this.time * 0.4 + i, a * 1.3, this.time * 0.25)
      _o.updateMatrix()
      this.floaters.setMatrixAt(i, _o.matrix)
    })
    this.floaters.instanceMatrix.needsUpdate = true
    this.gift.position.y = G + 0.5 + Math.sin(this.time * 2) * 0.12
    this.gift.rotation.y = this.time * 0.5
    for (const c of this.crowd) {
      const yaw = c.yaw + Math.sin(this.time * 0.35 + c.phase) * 0.5
      c.avatar.holder.rotation.y = yaw + Math.PI
      c.avatar.update(dt, IDLE)
    }
    this.boardT += dt
    if (this.boardT > NET.boardCycle) this.cycleBoard()
  }
}
