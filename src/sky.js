// Sky dome (gradient shader, also below the horizon since the arena floats),
// a few soft clouds, the sun + hemisphere light, and the crane hook dressing.
import {
  BackSide, BoxGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, Fog, Group, HemisphereLight, Mesh,
  MeshLambertMaterial, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace,
} from 'three'
import { GROUND_Y, MAP, SKY } from './config.js'
import { CRANE_HOOKS } from './mapgen.js'

export function createSky(scene) {
  scene.fog = new Fog(SKY.fogColor, SKY.fogNear, SKY.fogFar)
  scene.background = new Color(SKY.horizon)

  const dome = new Mesh(
    new SphereGeometry(300, 24, 16),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new Color(SKY.zenith) },
        uHorizon: { value: new Color(SKY.horizon) },
        uBelow: { value: new Color(SKY.below) },
      },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }',
      fragmentShader:
        'uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBelow; varying vec3 vDir; void main(){ float h = vDir.y; vec3 c = h > 0.0 ? mix(uHorizon, uTop, pow(clamp(h,0.0,1.0), 0.55)) : mix(uHorizon, uBelow, clamp(-h*3.0,0.0,1.0)); gl_FragColor = vec4(c,1.0); }',
    }),
  )
  dome.renderOrder = -10
  dome.frustumCulled = false
  scene.add(dome)

  // Clouds: soft billboards far out, drifting slowly.
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  for (let i = 0; i < 9; i++) {
    const x = 30 + Math.random() * 68
    const y = 50 + Math.random() * 30
    const r = 18 + Math.random() * 22
    const grd = g.createRadialGradient(x, y, 0, x, y, r)
    grd.addColorStop(0, 'rgba(255,255,255,0.9)')
    grd.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grd
    g.fillRect(0, 0, 128, 128)
  }
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  const clouds = new Group()
  for (let i = 0; i < 14; i++) {
    const s = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0.85 }))
    const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3
    const d = 150 + Math.random() * 90
    s.position.set(Math.cos(a) * d, -20 + Math.random() * 70, Math.sin(a) * d)
    s.scale.set(60 + Math.random() * 50, 26 + Math.random() * 16, 1)
    clouds.add(s)
  }
  clouds.position.set(MAP.width / 2, 0, MAP.length / 2)
  scene.add(clouds)

  const hemi = new HemisphereLight(SKY.hemiSky, SKY.hemiGround, SKY.hemiIntensity)
  scene.add(hemi)
  const sun = new DirectionalLight(SKY.sunColor, SKY.sunIntensity)
  const [sx, sy, sz] = SKY.sunDir
  const cx = MAP.width / 2
  const cz = MAP.length / 2
  sun.position.set(cx + sx * 60, GROUND_Y + sy * 60, cz + sz * 60)
  sun.target.position.set(cx, GROUND_Y, cz)
  scene.add(sun, sun.target)
  const cam = sun.shadow.camera
  cam.left = -46
  cam.right = 46
  cam.top = 46
  cam.bottom = -46
  cam.near = 10
  cam.far = 140
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.03

  // Crane hooks: cable + block, purely decorative.
  const hookMat = new MeshLambertMaterial({ color: '#f6c614' })
  const cableMat = new MeshLambertMaterial({ color: '#2a2a2a' })
  const metal = new MeshLambertMaterial({ color: '#7a8494' })
  const hooks = []
  for (const h of CRANE_HOOKS) {
    const group = new Group()
    scene.add(group)
    hooks.push({ group, x: h.x, y: GROUND_Y + h.top + 0.25, z: h.z })
    const len = h.top - h.bottom
    const cable = new Mesh(new CylinderGeometry(0.03, 0.03, len, 6), cableMat)
    cable.position.set(h.x, GROUND_Y + h.bottom + len / 2, h.z)
    const block = new Mesh(new BoxGeometry(0.9, 0.7, 0.9), hookMat)
    block.position.set(h.x, GROUND_Y + h.bottom, h.z)
    const hook = new Mesh(new BoxGeometry(0.12, 0.5, 0.12), metal)
    hook.position.set(h.x, GROUND_Y + h.bottom - 0.55, h.z)
    const tip = new Mesh(new BoxGeometry(0.3, 0.1, 0.12), metal)
    tip.position.set(h.x + 0.1, GROUND_Y + h.bottom - 0.8, h.z)
    for (const m of [cable, block, hook, tip]) {
      m.castShadow = true
      group.add(m)
    }
  }

  let t = 0
  let hooksOn = true
  return {
    sun,
    // [x, y, z] toward the sun (null = SKY.sunDir). The hub lights its statues from the front.
    setSunDir(dir) {
      const [dx, dy, dz] = dir ?? SKY.sunDir
      sun.position.set(cx + dx * 60, GROUND_Y + dy * 60, cz + dz * 60)
    },
    // Crane hooks belong to the container yard only.
    setHooks(on) {
      hooksOn = on
    },
    setShadows(preset) {
      sun.castShadow = preset.shadows
      sun.shadow.mapSize.set(preset.shadowMap, preset.shadowMap)
      sun.shadow.map?.dispose()
      sun.shadow.map = null
    },
    update(dt, camPos, world) {
      t += dt
      dome.position.copy(camPos)
      clouds.rotation.y = t * 0.004
      // A hook disappears with the cab it hangs from.
      for (const h of hooks) h.group.visible = hooksOn && world.typeAt(h.x, h.y, h.z) !== 0
    },
  }
}
