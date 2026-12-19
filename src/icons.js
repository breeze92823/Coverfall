// Small canvas-painted icons for the HUD (no image files): hotbar items,
// mission markers, the Gold Brick currency, hub buttons and the scoreboard portraits. Cached as data URLs.
const cache = new Map()

function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')]
}

function poly(g, pts, fill, stroke = 'rgba(0,0,0,0.35)', lw = 2) {
  g.beginPath()
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.closePath()
  g.fillStyle = fill
  g.fill()
  if (stroke) {
    g.lineWidth = lw
    g.strokeStyle = stroke
    g.stroke()
  }
}

function rifle(g) {
  g.save()
  g.translate(64, 64)
  g.rotate(-0.6)
  g.translate(-64, -64)
  poly(g, [[14, 58], [44, 56], [46, 72], [18, 76]], '#9a5a2e') // stock
  poly(g, [[42, 54], [92, 54], [92, 66], [42, 66]], '#2e333b') // receiver
  poly(g, [[60, 64], [70, 64], [74, 88], [64, 90]], '#2e333b') // mag
  poly(g, [[48, 64], [56, 64], [54, 78], [46, 78]], '#7a4522') // grip
  poly(g, [[86, 55], [108, 56], [108, 64], [86, 65]], '#9a5a2e') // handguard
  poly(g, [[106, 57], [124, 57], [124, 61], [106, 61]], '#2e333b') // barrel
  poly(g, [[116, 50], [119, 50], [119, 57], [116, 57]], '#2e333b')
  g.restore()
}

function brick(g) {
  // Isometric toy brick.
  poly(g, [[20, 58], [64, 36], [108, 58], [64, 80]], '#ffe066')
  poly(g, [[20, 58], [64, 80], [64, 108], [20, 86]], '#f2b705')
  poly(g, [[64, 80], [108, 58], [108, 86], [64, 108]], '#d99a00')
  for (const [x, y] of [[48, 52], [64, 44], [64, 60], [80, 52]]) {
    g.beginPath()
    g.ellipse(x, y, 8, 4.5, 0, 0, Math.PI * 2)
    g.fillStyle = '#fff1a6'
    g.fill()
    g.strokeStyle = 'rgba(0,0,0,0.25)'
    g.stroke()
  }
}

function tnt(g) {
  for (const x of [34, 56, 78]) {
    poly(g, [[x, 40], [x + 20, 40], [x + 20, 104], [x, 104]], '#d72a22')
    g.fillStyle = '#ff5b4f'
    g.fillRect(x + 3, 42, 5, 60)
  }
  g.fillStyle = '#efe6c8'
  g.fillRect(30, 60, 72, 18)
  g.fillStyle = '#7a2a1a'
  g.font = '700 15px Fredoka, Arial, sans-serif'
  g.textAlign = 'center'
  g.fillText('TNT', 66, 74)
  g.strokeStyle = '#333'
  g.lineWidth = 3
  g.beginPath()
  g.moveTo(66, 40)
  g.quadraticCurveTo(72, 26, 82, 22)
  g.stroke()
  g.fillStyle = '#ffd34d'
  g.beginPath()
  g.arc(84, 20, 6, 0, Math.PI * 2)
  g.fill()
}

function block(g) {
  poly(g, [[24, 48], [64, 28], [104, 48], [64, 68]], '#c9d2dc')
  poly(g, [[24, 48], [64, 68], [64, 108], [24, 88]], '#8f959e')
  poly(g, [[64, 68], [104, 48], [104, 88], [64, 108]], '#6c727b')
  g.strokeStyle = '#2b2f36'
  g.lineWidth = 3
  g.beginPath()
  g.moveTo(74, 66)
  g.lineTo(84, 78)
  g.lineTo(78, 90)
  g.moveTo(84, 78)
  g.lineTo(96, 76)
  g.stroke()
}

function trophy(g) {
  poly(g, [[36, 30], [92, 30], [86, 66], [64, 78], [42, 66]], '#ffcc33')
  poly(g, [[58, 76], [70, 76], [72, 94], [56, 94]], '#e0a800')
  poly(g, [[42, 94], [86, 94], [90, 106], [38, 106]], '#b88600')
  g.strokeStyle = '#ffcc33'
  g.lineWidth = 6
  g.beginPath()
  g.arc(34, 44, 12, Math.PI * 0.5, Math.PI * 1.5)
  g.stroke()
  g.beginPath()
  g.arc(94, 44, 12, -Math.PI * 0.5, Math.PI * 0.5)
  g.stroke()
}

// The currency: a gold brick (isometric bar) with a sparkle.
function coin(g) {
  poly(g, [[14, 70], [70, 44], [114, 62], [58, 90]], '#ffe27a', 'rgba(120,70,0,0.55)', 3)
  poly(g, [[14, 70], [58, 90], [58, 108], [14, 88]], '#f2b41c', 'rgba(120,70,0,0.55)', 3)
  poly(g, [[58, 90], [114, 62], [114, 80], [58, 108]], '#d99208', 'rgba(120,70,0,0.55)', 3)
  poly(g, [[30, 70], [70, 52], [98, 63], [58, 82]], '#fff0a8', null)
  sparkle(g, 98, 30, 13)
}

function sparkle(g, x, y, r) {
  g.fillStyle = '#ffe14a'
  g.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    const d = i % 2 ? r * 0.35 : r
    g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d)
  }
  g.closePath()
  g.fill()
}

function clipboard(g) {
  g.save()
  g.translate(64, 64)
  g.rotate(-0.08)
  g.translate(-64, -64)
  poly(g, [[26, 18], [102, 18], [102, 118], [26, 118]], '#e9eef5', 'rgba(40,60,90,0.6)', 3)
  poly(g, [[32, 26], [96, 26], [96, 112], [32, 112]], '#ffffff', null)
  poly(g, [[46, 8], [82, 8], [86, 26], [42, 26]], '#8aa4c8', 'rgba(40,60,90,0.6)', 3)
  for (let i = 0; i < 4; i++) {
    const y = 42 + i * 18
    g.strokeStyle = '#f2b41c'
    g.lineWidth = 6
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(38, y)
    g.lineTo(43, y + 5)
    g.lineTo(52, y - 5)
    g.stroke()
    g.fillStyle = '#b9c6d8'
    g.fillRect(58, y - 3, 30, 6)
  }
  g.restore()
}

function loadout(g) {
  g.save()
  g.translate(20, 6)
  g.scale(0.8, 0.8)
  rifle(g)
  g.restore()
  g.save()
  g.translate(56, 54)
  g.scale(0.56, 0.56)
  g.rotate(0.35)
  tnt(g)
  g.restore()
}

function gift(g) {
  poly(g, [[22, 52], [106, 52], [106, 116], [22, 116]], '#f4f6fa', 'rgba(0,0,0,0.3)', 3)
  poly(g, [[16, 38], [112, 38], [112, 56], [16, 56]], '#ffffff', 'rgba(0,0,0,0.3)', 3)
  g.fillStyle = '#f2b41c'
  g.fillRect(56, 38, 16, 78)
  g.fillRect(22, 74, 84, 12)
  g.strokeStyle = '#f2b41c'
  g.lineWidth = 9
  g.beginPath()
  g.ellipse(48, 28, 15, 10, -0.4, 0, Math.PI * 2)
  g.ellipse(80, 28, 15, 10, 0.4, 0, Math.PI * 2)
  g.stroke()
}

function gear(g) {
  g.fillStyle = '#ffffff'
  g.beginPath()
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    const r = i % 2 ? 46 : 56
    const a2 = a + Math.PI / 16
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r)
    g.lineTo(64 + Math.cos(a2) * r, 64 + Math.sin(a2) * r)
  }
  g.closePath()
  g.fill()
  g.globalCompositeOperation = 'destination-out'
  g.beginPath()
  g.arc(64, 64, 20, 0, Math.PI * 2)
  g.fill()
  g.globalCompositeOperation = 'source-over'
}

function players(g) {
  g.fillStyle = '#ffffff'
  g.fillRect(70, 18, 30, 30)
  g.fillRect(62, 54, 46, 44)
  g.fillStyle = '#e9eef5'
  g.fillRect(28, 34, 30, 30)
  g.fillRect(20, 70, 46, 44)
  g.fillStyle = '#2c3a58'
  g.fillRect(76, 28, 6, 6)
  g.fillRect(88, 28, 6, 6)
}

function dice(g) {
  poly(g, [[24, 24], [104, 24], [104, 104], [24, 104]], '#4a5263', null)
  g.fillStyle = '#1a1f2b'
  for (const [x, y] of [[44, 44], [64, 64], [84, 84]]) {
    g.beginPath()
    g.arc(x, y, 9, 0, Math.PI * 2)
    g.fill()
  }
}

// The rifle icon re-coloured with a skin's [metal, metal2, wood, wood2].
function skinnedRifle(g, colors) {
  const [metal, metal2, wood, wood2] = colors
  g.save()
  g.translate(64, 64)
  g.rotate(-0.35)
  g.translate(-64, -64)
  poly(g, [[8, 58], [42, 55], [44, 74], [12, 79]], wood)
  poly(g, [[40, 52], [94, 52], [94, 66], [40, 66]], metal)
  poly(g, [[44, 52], [90, 52], [90, 56], [44, 56]], metal2, null)
  poly(g, [[60, 64], [72, 64], [77, 92], [65, 94]], metal)
  poly(g, [[46, 64], [55, 64], [52, 80], [43, 80]], wood2)
  poly(g, [[88, 53], [112, 54], [112, 65], [88, 66]], wood)
  poly(g, [[110, 56], [126, 56], [126, 61], [110, 61]], metal)
  poly(g, [[62, 46], [80, 46], [80, 52], [62, 52]], metal2)
  g.restore()
}

const DRAW = { rifle, brick, tnt, block, trophy, coin, clipboard, loadout, gift, gear, players, dice }

export function skinIcon(id, colors) {
  const key = `s:${id}`
  if (cache.has(key)) return cache.get(key)
  const [c, g] = canvas(128, 128)
  skinnedRifle(g, colors)
  const url = c.toDataURL()
  cache.set(key, url)
  return url
}

export function icon(kind) {
  const key = `i:${kind}`
  if (cache.has(key)) return cache.get(key)
  const [c, g] = canvas(128, 128)
  DRAW[kind]?.(g)
  const url = c.toDataURL()
  cache.set(key, url)
  return url
}

// Blocky portrait: helmet in team colour, skin + eyes; dead = greyed with an X.
const SKINS = ['#f1c79e', '#d9a47a', '#b87a50', '#8d5a3b', '#ffdcb8']
export function portrait(teamColor, seed, dead) {
  const key = `p:${teamColor}:${seed}:${dead}`
  if (cache.has(key)) return cache.get(key)
  const [c, g] = canvas(64, 64)
  g.fillStyle = SKINS[seed % SKINS.length]
  g.fillRect(14, 20, 36, 34)
  g.fillStyle = teamColor
  g.fillRect(10, 8, 44, 16)
  g.fillStyle = 'rgba(0,0,0,0.25)'
  g.fillRect(10, 22, 44, 4)
  g.fillStyle = '#1a1a1a'
  g.fillRect(22, 34, 6, 7)
  g.fillRect(36, 34, 6, 7)
  if (seed % 3 === 0) {
    g.fillStyle = '#222'
    g.fillRect(19, 32, 26, 6) // shades
  }
  g.fillStyle = '#8b4a3a'
  g.fillRect(27, 46, 10, 3)
  if (dead) {
    const d = g.getImageData(0, 0, 64, 64)
    for (let i = 0; i < d.data.length; i += 4) {
      const v = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v * 0.6
    }
    g.putImageData(d, 0, 0)
    g.strokeStyle = '#ff4040'
    g.lineWidth = 5
    g.beginPath()
    g.moveTo(14, 14)
    g.lineTo(50, 50)
    g.moveTo(50, 14)
    g.lineTo(14, 50)
    g.stroke()
  }
  const url = c.toDataURL()
  cache.set(key, url)
  return url
}
