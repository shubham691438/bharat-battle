import { tiles, CITIES, ALL, HEX, RULES, islands, nearest, makeBoard, battleKey, citiesIn, MAX_CITIES, CHEERS, GIFTS, BOTS, TITLES, apart, closest } from '/world.js'
import { play, buzz, toggle, isOn } from '/sound.js'

const $ = id => document.getElementById(id)
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const store = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch {} } }
let id = store.get('bb-id')
if (!/^[\w-]{12,40}$/.test(id || '')) { id = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('bb-id', id) }
const saved = { get: () => { try { return JSON.parse(sessionStorage.getItem('bb-now')) } catch { return null } }, set: v => { try { v ? sessionStorage.setItem('bb-now', JSON.stringify(v)) : sessionStorage.removeItem('bb-now') } catch {} } }

// An invite link names the battle and the side: /?battle=delhi-vs-varanasi&team=delhi
const link = new URLSearchParams(location.search)
let invite = null
// A room link: /?room=ABC234. Friends open it and each picks a city.
let roomCode = /^[A-Z2-9]{6}$/.exec(link.get('room') || '')?.[0] || null, party = null, before_room = null
{ const room = link.get('battle') || ALL, team = link.get('team'); if (citiesIn(room)?.includes(team) || (room !== ALL && citiesIn(room) && !team)) invite = { room, team } }

const owner = new Uint8Array(tiles.length), hp = new Uint8Array(tiles.length).fill(1)
let B = null, me = null, state = null, stateAt = 0, picking = true, cursor = null, ready = false, live = false, asked = null
let box = [0, 0, 1, 1], shade = [], pencil = [], dark = []
let armed = false, streak = 0, streakAt = 0, leader = 0, hover = null
const fx = []
let gifts = new Map(), soon = new Set(), waves = [], stroke = null, pending = 0
let plan = null, zoomed = false, over = null, before = []

/* ---------- The map ---------- */
// The board is drawn on its own layer, so effects can move without redrawing 1,500 tiles every frame.
const canvas = $('map'), top = canvas.getContext('2d'), layer = document.createElement('canvas'), c = layer.getContext('2d')
const view = { x: 0, y: 0, z: 20 }
let wide = 0, tall = 0, dirty = true
const pads = () => {
  // Leave out the message and the emoji row, so the map never moves under your finger when they change.
  const dock = $('dock').hidden ? 8 : $('dock').offsetHeight - $('hint').offsetHeight - ($('faces').hidden ? 0 : $('faces').offsetHeight + 10) + 24 + 24
  const open = [$('join'), $('result')].find(el => !el.hidden), card = open?.getBoundingClientRect()
  if (wide <= 720) return { l: 8, r: 8, t: document.querySelector('.scores').offsetHeight + 8, b: card ? tall - card.top + 8 : dock }
  return { l: card ? card.right + 16 : 304, r: 76, t: 16, b: card ? 16 : dock }
}
const fitZoom = () => { const p = pads(); return Math.min((wide - p.l - p.r) / (box[2] - box[0] + 2 * HEX), (tall - p.t - p.b) / (box[3] - box[1] + 2 * HEX)) }
const centre = () => { const p = pads(); return [(p.l + wide - p.r) / 2, (p.t + tall - p.b) / 2] }
const toScreen = (x, y) => { const [a, b] = centre(); return [(x - view.x) * view.z + a, (y - view.y) * view.z + b] }
const toWorld = (sx, sy) => { const [a, b] = centre(); return [(sx - a) / view.z + view.x, (sy - b) / view.z + view.y] }
function clamp() {
  view.z = Math.max(fitZoom() * .9, Math.min(170, view.z))
  view.x = Math.max(box[0], Math.min(box[2], view.x)); view.y = Math.max(box[1], Math.min(box[3], view.y)); dirty = true
}
function whole() { glide = null; view.x = (box[0] + box[2]) / 2; view.y = (box[1] + box[3]) / 2; view.z = fitZoom(); clamp() }
function resize() {
  const old = wide; wide = innerWidth; tall = innerHeight
  const d = Math.min(devicePixelRatio || 1, 2)
  for (const [k, g] of [[canvas, top], [layer, c]]) { k.width = wide * d; k.height = tall * d; g.setTransform(d, 0, 0, d, 0, 0) }
  if (!old || !$('join').hidden) whole(); else clamp()
}
let glide = null
function go(x, y, z) {
  if (calm) { Object.assign(view, { x, y, z }); return clamp() }
  glide = { from: { ...view }, to: { x, y, z }, at: performance.now() }; dirty = true
}
const goHome = () => { const t = tiles[B.bases[me.team - 1]]; go(t.x, t.y, Math.max(fitZoom() * 1.2, wide <= 720 ? 86 : 72)) }

const mix = (hex, a) => { const n = parseInt(hex.slice(1), 16); return 'rgb(' + [n >> 16, n >> 8 & 255, n & 255].map(v => Math.round(255 + (v - 255) * a)).join() + ')' }
const deep = hex => { const n = parseInt(hex.slice(1), 16); return 'rgb(' + [n >> 16, n >> 8 & 255, n & 255].map(v => Math.round(v * .62)).join() + ')' }
// Pencil strokes, one small repeating picture for each side.
const strokes = (color, n) => {
  const p = document.createElement('canvas'); p.width = p.height = 24
  const k = p.getContext('2d'); k.strokeStyle = color; k.lineCap = 'round'
  for (let i = -24; i < 48; i += 6) { k.globalAlpha = i % 12 ? .34 : .55; k.lineWidth = i % 12 ? 1.6 : 2.4; k.beginPath(); const s = n % 2 ? -1 : 1; k.moveTo(i, s > 0 ? 24 : 0); k.lineTo(i + 24, s > 0 ? 0 : 24); k.stroke() }
  return c.createPattern(p, 'repeat')
}
// Lay out a battlefield. Until the server sends the live one, only the home cities are filled in.
function lay(key) {
  if (B?.key !== key) {
    B = makeBoard(key)
    shade = B.cities.map(t => [0, .3, .42, .56, .72, .88].map(a => mix(t.color, a))); pencil = B.cities.map((t, n) => strokes(t.color, n)); dark = B.cities.map(t => deep(t.color))
    box = tiles.reduce((b, t, i) => B.open[i] ? [Math.min(b[0], t.x), Math.min(b[1], t.y), Math.max(b[2], t.x), Math.max(b[3], t.y)] : b, [9e9, 9e9, -9e9, -9e9])
  }
  owner.fill(0); hp.fill(1); B.bases.forEach((i, n) => { owner[i] = n + 1; hp[i] = 5 })
  landed = false; kings = []; actors.clear(); lastBy.clear(); $('log').replaceChildren(); $('ask').hidden = true
  fx.length = waves.length = 0; gifts.clear(); soon.clear(); stroke = null; cursor = hover = null; armed = false; leader = 0; streak = 0; state = null; live = ready = false; dirty = true
}
const corners = [...Array(6)].map((_, i) => [Math.cos((i * 60 - 30) * Math.PI / 180), Math.sin((i * 60 - 30) * Math.PI / 180)])
function hex(p, x, y, r) { corners.forEach(([a, b], i) => i ? p.lineTo(x + a * r, y + b * r) : p.moveTo(x + a * r, y + b * r)); p.closePath() }

function draw(now) {
  if (glide) {
    const k = Math.min(1, (now - glide.at) / 600), e = 1 - (1 - k) ** 3
    for (const a of ['x', 'y', 'z']) view[a] = glide.from[a] + (glide.to[a] - glide.from[a]) * e
    if (k === 1) glide = null
    dirty = true
  }
  const choosing = picking && mode !== 'all' && plan, moving = fx.length > 0 || (choosing && !calm) || (gifts.size > 0 && !picking) || actors.size > 0
  if (waves.length) { waves = waves.filter(w => now - w.at < w.len); dirty = true }
  if (dirty) paint(now)
  if (dirty || moving) { top.drawImage(layer, 0, 0, wide, tall); if (choosing) arrows(now); else { presents(now); people(now) } effects(now) }
  dirty = false
  requestAnimationFrame(draw)
}
function paint(now) {
  if (picking && mode !== 'all') return paintIndia()
  c.fillStyle = '#cfe6f2'; c.fillRect(0, 0, wide, tall)
  const r = HEX * view.z, seen = [], land = new Path2D(), rest = new Path2D()
  const pos = tiles.map((t, i) => { const p = toScreen(t.x, t.y); if (p[0] > -r && p[0] < wide + r && p[1] > -r && p[1] < tall + r) { if (B.open[i]) { seen.push(i); hex(land, p[0], p[1], r + 1.5) } else hex(rest, p[0], p[1], r + .7) } return p })
  c.fillStyle = '#e4eff5'; c.fill(rest)
  c.fillStyle = '#5d7486'; c.fill(land)
  const isles = new Path2D(); for (const p of islands) hex(isles, ...toScreen(...p), r * .62)
  c.fillStyle = '#fff'; c.fill(isles); c.strokeStyle = '#5d7486'; c.lineWidth = 1; c.stroke(isles)
  const gap = Math.max(.35, Math.min(1.2, r * .05))
  // Taken tiles stand up from the paper, and stronger ones stand taller. Rows are drawn from the back to the front.
  for (const i of seen) {
    const o = owner[i], up = lift(i, r, now), p = new Path2D(), [x, y] = pos[i]
    if (up > .5) { const side = new Path2D(); hex(side, x, y, r - gap + .4); side.rect(x - r * .866 + gap, y - up - r * .5, r * 1.732 - gap * 2, up + r); c.fillStyle = o ? dark[o - 1] : '#a9bccb'; c.fill(side) }
    pos[i] = [x, y - up]
    hex(p, x, y - up, r - gap + .4)
    c.fillStyle = o ? shade[o - 1][Math.min(5, B.fort.has(i) ? Math.ceil(hp[i] / 2) : hp[i])] : '#fff'; c.fill(p)
    if (o) { pencil[o - 1].setTransform(new DOMMatrix().translate(...toScreen(0, 0))); c.fillStyle = pencil[o - 1]; c.fill(p) }
  }

  // Dark lines where two sides meet.
  const line = new Path2D()
  for (const i of seen) if (owner[i]) for (const j of tiles[i].near) if (B.open[j] && owner[i] !== owner[j]) {
    const [ax, ay] = pos[i], bx = (tiles[j].x - tiles[i].x) * view.z, by = (tiles[j].y - tiles[i].y) * view.z, mx = ax + bx / 2, my = ay + by / 2, dx = by / Math.sqrt(3) / 2, dy = -bx / Math.sqrt(3) / 2
    line.moveTo(mx - dx, my - dy); line.lineTo(mx + dx, my + dy)
  }
  c.strokeStyle = '#1d2b3a'; c.lineWidth = Math.max(.8, r * .08); c.lineCap = 'round'; c.stroke(line)

  c.textAlign = 'center'; c.textBaseline = 'middle'
  for (const i of seen) {
    const [x, y] = pos[i]
    if (B.base.has(i)) flag(x, y, r, B.cities[B.base.get(i) - 1])
    else if (B.fort.has(i)) fort(x, y, r)
  }
  // A dot marks an empty tile you can take with one tap. A number is how many taps a rival's tile or a fort needs.
  if (me && state?.winner === null && r > 6) {
    c.fillStyle = B.cities[me.team - 1].color
    c.font = `800 ${Math.max(11, r * .8)}px "Baloo 2", sans-serif`; c.lineJoin = 'round'; c.lineWidth = Math.max(2.5, r * .16); c.strokeStyle = '#fff'
    for (const i of seen) {
      if (!canTake(i)) continue
      const [x, y] = pos[i]
      if (hp[i] < 2 && !owner[i]) { c.beginPath(); c.arc(x, y, Math.max(1.8, r * .16), 0, 7); c.fill(); continue }
      if (r < 9) continue
      const at = B.fort.has(i) ? [x + r * .62, y - r * .5] : [x, y + r * .06]
      c.fillStyle = '#1d2b3a'; c.strokeText(hp[i], ...at); c.fillText(hp[i], ...at); c.fillStyle = B.cities[me.team - 1].color
    }
  }
  // While you aim a Blast, every tile you can hit glows.
  if (armed && me) { const p = new Path2D(); for (const i of seen) if (canBlast(i)) hex(p, ...pos[i], r * .86); c.fillStyle = 'rgb(255 196 0 / .38)'; c.fill(p); c.strokeStyle = '#c98a00'; c.lineWidth = 1.5; c.stroke(p) }
  if (hover !== null && me && B.open[hover]) {
    const p = new Path2D(), good = armed ? canBlast(hover) : canTake(hover) || owner[hover] === me.team
    for (const i of armed && good ? blastHits(hover) : [hover]) hex(p, ...pos[i], r * .9)
    c.strokeStyle = armed && good ? '#1d2b3a' : good ? '#1d2b3a' : '#9aabb8'; c.lineWidth = armed ? 3.5 : 2.5; c.stroke(p)
  }
  if (cursor !== null) { const p = new Path2D(); hex(p, ...pos[cursor], r * 1.05); c.strokeStyle = '#1d2b3a'; c.lineWidth = 4; c.stroke(p); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke(p) }
  const size = Math.max(11, Math.min(17, r * .8))
  c.font = '700 ' + size + 'px Mukta, sans-serif'; c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = '#fff'; c.fillStyle = '#1d2b3a'
  for (const i of seen) {
    const city = B.cities[B.base.get(i) - 1], text = city ? (r > 24 || B.picked ? city.name : r < 2.6 ? '' : city.tag) : B.fort.has(i) && r > 12 && !(B.picked && B.cities.length > 2) ? B.fort.get(i) + ' fort' : ''
    if (text) { const y = pos[i][1] + Math.max(r, 9) + size * .7; c.strokeText(text, pos[i][0], y); c.fillText(text, pos[i][0], y)
      const k = city && r > 13 && kings[B.base.get(i) - 1]; if (k) { const line = '👑 ' + (me && k.n === me.n ? 'You' : kn(k)); c.strokeText(line, pos[i][0], y + size * 1.15); c.fillText(line, pos[i][0], y + size * 1.15) } }
  }
}
/* The start screen: every city on the map of India. Tap one to add it to the battle. */
const spot = v => { const t = tiles[CITIES.get(v).tile]; return toScreen(t.x, t.y) }
const paintOf = v => plan?.cities.find(t => t.id === v)?.color || '#2f6fde'
function paintIndia() {
  c.fillStyle = '#cfe6f2'; c.fillRect(0, 0, wide, tall)
  const r = HEX * view.z, edge = new Path2D(), land = new Path2D(), field = new Path2D(), under = new Path2D()
  tiles.forEach((t, i) => { const [x, y] = toScreen(t.x, t.y); if (x < -r || x > wide + r || y < -r || y > tall + r) return; hex(edge, x, y, r + 1.5); const on = plan?.open[i]; if (on) hex(under, x, y, r); hex(on ? field : land, x, on ? y - r * .35 : y, r - Math.min(.6, r * .06)) })
  for (const p of islands) { hex(edge, ...toScreen(...p), r * .62 + 1); hex(land, ...toScreen(...p), r * .62) }
  c.fillStyle = '#7d93a4'; c.fill(edge); c.fillStyle = '#f3f7f9'; c.fill(land); c.fillStyle = '#c79a2b'; c.fill(under); c.fillStyle = '#ffe9a6'; c.fill(field)
  // Names that would cover each other are left out until you zoom in. Cities in the battle come first.
  const taken = [], order = [...picks, ...[...CITIES.keys()].filter(v => !picks.includes(v))]
  if (over && !picks.includes(over)) order.splice(order.indexOf(over), 1), order.unshift(over)
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'
  for (const v of [...order].reverse()) {
    const [x, y] = spot(v), at = picks.indexOf(v)
    if (at >= 0) flag(x, y, (at ? 13 : 16) * (wide <= 720 ? .75 : 1), { color: paintOf(v) })
    else { c.beginPath(); c.arc(x, y, v === over ? 8 : Math.max(3.5, Math.min(7, r * .5)), 0, 7); c.fillStyle = v === over ? '#1d2b3a' : '#fff'; c.fill(); c.strokeStyle = '#1d2b3a'; c.lineWidth = 1.8; c.stroke() }
    taken.push([x - 7, y - 7, x + 7, y + 7, v])
  }
  for (const v of order) {
    const on = picks.includes(v), size = on || v === over ? 15 : 12, [x, y] = spot(v), name = CITIES.get(v).name
    c.font = `${on || v === over ? 700 : 600} ${size}px Mukta, sans-serif`
    const w = c.measureText(name).width / 2, h = size / 2, away = on ? 24 : 15
    // Below the pin if there is room, or else above it or to one side.
    const box = [[0, away], [0, -away], [w + 12, 0], [-w - 12, 0]].map(([dx, dy]) => [x + dx - w, y + dy - h, x + dx + w, y + dy + h]).find(b => !taken.some(t => t[4] !== v && t[0] < b[2] && t[2] > b[0] && t[1] < b[3] && t[3] > b[1]))
      || ((on || v === over) && [x - w, y + away - h, x + w, y + away + h])
    if (!box) continue
    const tx = (box[0] + box[2]) / 2, ty = (box[1] + box[3]) / 2
    taken.push([...box, v]); c.lineWidth = 4; c.strokeStyle = '#fff'; c.strokeText(name, tx, ty); c.fillStyle = '#1d2b3a'; c.fillText(name, tx, ty)
  }
  if (cursor !== null) { const p = new Path2D(); hex(p, ...toScreen(tiles[cursor].x, tiles[cursor].y), Math.max(r, 9)); c.strokeStyle = '#1d2b3a'; c.lineWidth = 3; c.stroke(p) }
}
// Moving dashes from your city to each rival.
function arrows(now) {
  const [x, y] = spot(picks[0])
  top.lineWidth = 3; top.lineCap = 'round'; top.setLineDash([9, 9]); top.lineDashOffset = calm ? 0 : -now / 35
  for (const v of picks.slice(1)) {
    const [a, b] = spot(v), d = Math.hypot(a - x, b - y) || 1, k = 20 / d, bow = a < x ? -1 : 1; if (d < 44) continue
    top.strokeStyle = '#1d2b3a'; top.beginPath(); top.moveTo(x + (a - x) * k, y + (b - y) * k); top.quadraticCurveTo((x + a) / 2 + (b - y) * .22 * bow, (y + b) / 2 - (a - x) * .22 * bow, a - (a - x) * k, b - (b - y) * k); top.stroke()
  }
  top.setLineDash([])
}
function cityAt(sx, sy, reach = 26) {
  const [v, d] = [...CITIES.keys()].map(v => { const [x, y] = spot(v); return [v, Math.hypot(x - sx, y - sy)] }).sort((a, b) => a[1] - b[1])[0]
  return d < reach ? v : null
}
function pickCity(v) {
  if (!v) return
  if (mode === 'room') return tapRoom(v)
  const at = picks.indexOf(v)
  if (at === 0) { play('no'); return where(`${CITIES.get(v).name} is your city. Choose another one from the list to move.`) }
  if (at > 0) { picks.splice(at, 1); play('hit') }
  else if (picks.length >= MAX_CITIES) { play('no'); return where(`${MAX_CITIES} cities is the most. Remove one first.`) }
  else { picks.push(v); play('take', picks.length); buzz(12); add('ring', CITIES.get(v).tile, { big: true, len: 600 }) }
  showPicks()
}
// How high a tile stands, with any ripples passing under it.
function lift(i, r, now) {
  let up = owner[i] ? r * (B.base.has(i) ? .42 : B.fort.has(i) ? .4 : .06 + Math.min(5, hp[i]) * .06) : 0
  for (const w of waves) {
    const d = Math.hypot(tiles[i].x - tiles[w.i].x, tiles[i].y - tiles[w.i].y) / HEX / 1.73, t = (now - w.at) / w.len, front = t * w.reach, gap = Math.abs(d - front)
    if (gap < 1.4) up += r * w.high * (1 - t) * Math.cos(gap / 1.4 * Math.PI / 2)
  }
  return r < 5 ? up * .6 : up
}
function wave(i, high = .3, reach = 4, len = 520) { if (!calm && HEX * view.z > 9 && waves.length < 8) { waves.push({ i, high, reach, len, at: performance.now() }); dirty = true } }
// The tile under a point on the screen, allowing for raised tiles.
function tileAt(sx, sy) {
  const n = nearest(...toWorld(sx, sy)), r = HEX * view.z, now = performance.now()
  if (n.d > HEX * 1.4) return null
  return [n.i, ...tiles[n.i].near].map(i => { const [x, y] = toScreen(tiles[i].x, tiles[i].y); return [Math.hypot(x - sx, y - lift(i, r, now) - sy), i] }).sort((a, b) => a[0] - b[0])[0][1]
}
// Gifts bob on their tile and blink before they go.
function presents(now) {
  const r = HEX * view.z
  for (const [i, g] of gifts) {
    const [x, y0] = toScreen(tiles[i].x, tiles[i].y), s = Math.max(r < 5 ? 6 : 9, r * .74), left = g.until - now, y = y0 - lift(i, r, now) - (calm ? 0 : Math.abs(Math.sin(now / 320 + i)) * s * .45)
    if (left < 0 || x < -40 || x > wide + 40 || y < -40 || y > tall + 40) continue
    top.globalAlpha = left < 6000 && !calm ? .55 + .45 * Math.sin(now / 90) : 1
    top.fillStyle = 'rgb(29 43 58 / .25)'; top.beginPath(); top.ellipse(x, y0 + s * .5, s * .8, s * .3, 0, 0, 7); top.fill()
    top.fillStyle = '#ffd34d'; top.beginPath(); top.arc(x, y, s, 0, 7); top.fill(); top.strokeStyle = '#1d2b3a'; top.lineWidth = Math.max(1.5, s * .12); top.stroke()
    top.font = `${s * 1.15}px system-ui, sans-serif`; top.textAlign = 'center'; top.textBaseline = 'middle'; top.fillStyle = '#000'; top.fillText(GIFTS[g.kind].face, x, y + s * .06)
  }
  top.globalAlpha = 1
}
const ours = j => owner[j] === me.team || soon.has(j)
// A Blast reaches one tile further than a tap.
const canBlast = i => B.open[i] && !B.base.has(i) && !ours(i) && tiles[i].near.some(j => ours(j) || (B.open[j] && tiles[j].near.some(ours)))
const blastHits = i => [i, ...tiles[i].near].filter(j => B.open[j] && !B.base.has(j) && !ours(j))
const canTake = i => B.open[i] && !B.base.has(i) && !ours(i) && tiles[i].near.some(ours)

/* ---------- Everyone else on the map ---------- */
// Each person and bot is a small marker that walks to the tile they touch. Bots always look and sound like bots.
const actors = new Map(), lastBy = new Map()
const whoIs = a => a.bot ? BOTS[a.n % BOTS.length] + ' Bot' : a.name || 'Player'
const kn = k => k.name || 'A player'
let kings = [], landed = false
const STAY = 6000, gapTo = (p, q) => Math.hypot(tiles[p].x - tiles[q].x, tiles[p].y - tiles[q].y)
function onMoves(list) {
  if (!ready || (picking && mode !== 'all')) return
  const now = performance.now()
  for (const [i, num, team, kind, name] of list) {
    const bot = num < 0, n = Math.abs(num); if (me && !bot && n === me.n) continue
    // Until a tile is won, they stand on their own land beside it and lean over to hit it.
    const old = actors.get(n), stand = kind === 1 ? tiles[i].near.filter(j => owner[j] === team).sort((p, q) => old ? gapTo(p, old.stand) - gapTo(q, old.stand) : 0)[0] ?? i : i
    const a = { n, bot, team, name, kind, i, stand, from: old ? old.stand : tiles[i].near.find(j => owner[j] === team) ?? i, at: now, born: old ? old.born : now }
    actors.set(n, a); lastBy.set(i, a)
    if (picking) continue
    const color = B.cities[team - 1].color, was = owner[i], big = HEX * view.z > 8
    if (big && kind === 1) { burst(i, was ? B.cities[was - 1].color : '#54677a', 5); wave(i, .12, 1.5, 240) }
    if (big && kind === 2) { add('pop', i, { color, len: 300 }); burst(i, color, 7) }
    if (big && kind === 3) { burst(i, '#ffb800', 20); wave(i, .6, 6, 700) }
    if (kind) say(a, was, i)
  }
}
let saidAt = -1e9
// A short line for each capture. Real people and anything about your land come first; bots elsewhere wait their turn.
function say(a, was, i) {
  if (!me) return
  const now = performance.now(), hit = was === me.team && a.team !== me.team, land = B.cities[a.team - 1].name
  if (a.kind === 1 && !hit) return
  if (now - saidAt < (a.bot ? hit ? 900 : 1800 : 250)) return
  saidAt = now
  line(`${a.bot ? '🤖' : '🙂'} ${whoIs(a)} ${a.kind === 1 ? 'is breaking your tile!' : a.kind === 3 ? `used a Blast for ${land}!` : hit ? 'took your tile!' : was ? `took a tile from ${B.cities[was - 1].name}` : `took new land for ${land}`}`, a.team, hit)
}
function line(text, team, hot) {
  const li = document.createElement('li'); li.textContent = text; li.style.setProperty('--c', B.cities[team - 1].color); if (hot) li.className = 'hot'
  $('log').append(li); while ($('log').children.length > 2) $('log').firstChild.remove()
  setTimeout(() => li.remove(), 4000)
}
const isKing = a => state?.king?.n === a.n || kings[a.team - 1]?.n === a.n
function people(now) {
  const r = HEX * view.z, p = pads()
  for (const [n, a] of actors) {
    const age = now - a.at; if (age > STAY) { actors.delete(n); dirty = true; continue }
    const k = calm ? 1 : Math.min(1, age / 260), e = 1 - (1 - k) ** 3, f = tiles[a.from], t = tiles[a.stand], to = tiles[a.i], lean = calm ? 0 : age > 260 && age < 760 ? Math.sin((age - 260) / 500 * Math.PI) * .6 : 0
    let [x, y] = toScreen(f.x + (t.x - f.x) * e + (to.x - t.x) * lean, f.y + (t.y - f.y) * e + (to.y - t.y) * lean); y -= lift(a.stand, r, now)
    const mineHit = me && owner[a.i] === me.team && a.team !== me.team, away = x < p.l + 14 || x > wide - p.r - 14 || y < p.t + 24 || y > tall - p.b - 6
    // Off the screen, only real people and attackers are worth pointing at.
    if (away) { if (a.bot && !mineHit || picking) continue; x = Math.max(p.l + 14, Math.min(wide - p.r - 14, x)); y = Math.max(p.t + 34, Math.min(tall - p.b - 10, y)) }
    const s = Math.max(r < 6 ? 6 : 10, Math.min(17, r * .5)), hop = calm || k < 1 || age > 760 || a.kind === 1 ? 0 : Math.abs(Math.sin((age - 260) / 500 * Math.PI)) * s * .7
    const cy = y - s * .45 - hop, color = B.cities[a.team - 1].color
    top.globalAlpha = Math.min(1, (STAY - age) / 900, (now - a.born) / 150 + .2) * (away ? .8 : 1)
    top.fillStyle = 'rgb(29 43 58 / .28)'; top.beginPath(); top.ellipse(x, y + s * .3, s * .7, s * .26, 0, 0, 7); top.fill()
    top.fillStyle = color; top.beginPath(); top.moveTo(x - s * .55, cy + s * .7); top.lineTo(x + s * .55, cy + s * .7); top.lineTo(x, cy + s * 1.35); top.fill()
    top.fillStyle = '#fff'; top.beginPath(); top.arc(x, cy, s, 0, 7); top.fill(); top.strokeStyle = color; top.lineWidth = Math.max(2, s * .22); top.stroke()
    if (s >= 8) { top.font = `${s * 1.25}px system-ui, sans-serif`; top.textAlign = 'center'; top.textBaseline = 'middle'; top.fillStyle = '#000'; top.fillText(a.bot ? '🤖' : '🙂', x, cy + s * .08) }
    if (!a.bot && isKing(a)) { top.font = `${s * 1.3}px system-ui, sans-serif`; top.fillText('👑', x, cy - s * 1.35) }
    // Bot names show for a moment after a move, so a busy border stays readable.
    if (r > 12 && (!a.bot || age < 1700) || away && !a.bot) {
      const text = whoIs(a); top.font = `700 ${a.bot ? 11 : 13}px Mukta, sans-serif`; top.textBaseline = 'middle'; top.textAlign = 'center'; top.lineJoin = 'round'; top.lineWidth = 4; top.strokeStyle = '#fff'; top.fillStyle = '#1d2b3a'
      const half = top.measureText(text).width / 2, tx = Math.max(half + 6, Math.min(wide - half - 6, x)), ty = cy - s - (!a.bot && isKing(a) ? s * 1.4 : 8)
      top.strokeText(text, tx, ty); top.fillText(text, tx, ty)
    }
  }
  top.globalAlpha = 1
}

/* ---------- Effects ---------- */
// Each effect is tied to a tile, so it stays in place while the map moves.
function add(kind, i, more = {}) { if (fx.length < 160) fx.push({ kind, i, at: performance.now(), len: 500, ...more }) }
function burst(i, color, n = 10) { if (!calm) add('bits', i, { color, len: 650, bits: [...Array(n)].map(() => [Math.random() * 6.28, .7 + Math.random() * 1.6, .06 + Math.random() * .1]) }) }
function confetti() { if (!calm) add('rain', 0, { len: 3800, bits: [...Array(110)].map(() => [Math.random(), Math.random() * -.7, .35 + Math.random() * .5, Math.random() * 6, B.cities[Math.floor(Math.random() * B.cities.length)].color]) }) }
function effects(now) {
  const r = HEX * view.z, g = top
  for (let n = fx.length - 1; n >= 0; n--) {
    const f = fx[n], k = (now - f.at) / f.len
    if (k >= 1) { fx.splice(n, 1); if (!fx.length) dirty = true; continue }
    const [x, y0] = toScreen(tiles[f.i].x, tiles[f.i].y), y = y0 - (picking && mode !== 'all' ? 0 : lift(f.i, r, now)), fade = 1 - k
    g.globalAlpha = fade
    if (f.kind === 'ring' && !calm) { const p = new Path2D(); hex(p, x, y, r * (1 + k * (f.big ? 2.6 : .5))); g.strokeStyle = f.color || '#1d2b3a'; g.lineWidth = Math.max(1.5, r * (f.big ? .2 : .12)); g.stroke(p) }
    else if (f.kind === 'pop' && !calm) { const p = new Path2D(); hex(p, x, y, r * (1.45 - .45 * (1 - (1 - k) ** 3))); g.fillStyle = f.color; g.fill(p); g.strokeStyle = '#fff'; g.lineWidth = Math.max(1, r * .1); g.stroke(p) }
    else if (f.kind === 'cheer') {
      const s = Math.max(30, Math.min(44, r * 2)), up = calm ? 30 : 20 + (1 - (1 - k) ** 2) * 80, p = pads()
      g.globalAlpha = Math.min(1, fade * 3); g.font = `${s * (calm ? 1 : Math.min(1, k * 8))}px system-ui, sans-serif`; g.textAlign = 'center'; g.fillStyle = '#000'
      g.fillText(f.text, Math.max(30, Math.min(wide - 90, x + f.side + (calm ? 0 : Math.sin(k * 9) * 8))), Math.max(p.t + 30, Math.min(tall - p.b - 10, y - up)))
    }
    else if (f.kind === 'text') { const s = f.size || Math.max(17, r * .9); g.font = `800 ${s}px "Baloo 2", sans-serif`; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = '#fff'; g.fillStyle = f.color; g.globalAlpha = Math.min(1, fade * 2); const up = calm ? 0 : k * 34; g.strokeText(f.text, x, y - r - up); g.fillText(f.text, x, y - r - up) }
    else if (f.kind === 'bits') { g.fillStyle = f.color; for (const [a, v, s] of f.bits) { const d = r * v * (1 - (1 - k) ** 2) * 1.6; g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d + r * k * k, Math.max(1.5, r * s), 0, 7); g.fill() } }
    else if (f.kind === 'rain') { g.globalAlpha = Math.min(1, fade * 3); for (const [px, py, v, spin, color] of f.bits) { g.save(); g.translate(px * wide + Math.sin(k * 9 + spin) * 16, (py + k * (v + .9)) * tall); g.rotate(spin + k * 11); g.fillStyle = color; g.fillRect(-5, -3, 10, 6); g.restore() } }
  }
  g.globalAlpha = 1
}
function restart(el, name) { el.classList.remove(name); void el.offsetWidth; el.classList.add(name) }

function flag(x, y, r, t) {
  const s = Math.max(r, r < 2.6 ? 5.5 : 9)
  c.fillStyle = t.color; c.beginPath(); c.arc(x, y, s * .92, 0, 7); c.fill(); c.strokeStyle = '#1d2b3a'; c.lineWidth = Math.max(1.5, s * .1); c.stroke()
  c.strokeStyle = '#fff'; c.lineWidth = s * .13; c.beginPath(); c.moveTo(x - s * .3, y + s * .5); c.lineTo(x - s * .3, y - s * .52); c.stroke()
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x - s * .3, y - s * .52); c.lineTo(x + s * .48, y - s * .22); c.lineTo(x - s * .3, y + s * .08); c.fill()
}
function fort(x, y, r) {
  const s = Math.max(r, 7) * .62; c.fillStyle = '#1d2b3a'; c.beginPath()
  const p = [[-1, .8], [-1, -.7], [-.6, -.7], [-.6, -.3], [-.2, -.3], [-.2, -.7], [.2, -.7], [.2, -.3], [.6, -.3], [.6, -.7], [1, -.7], [1, .8]]
  p.forEach(([a, b], i) => i ? c.lineTo(x + a * s, y + b * s) : c.moveTo(x + a * s, y + b * s)); c.fill()
}

/* ---------- Touch, mouse and keys ---------- */
const fingers = new Map(); let moved = 0, pinch = 0
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) moved = 0; else moved = 99; pinch = gapOf(); glide = null; cursor = null; dirty = true; startStroke(e) })
canvas.addEventListener('pointermove', e => {
  const f = fingers.get(e.pointerId)
  if (e.pointerType === 'mouse' && !f && me) { const at = tileAt(e.clientX, e.clientY); if (at !== hover) { hover = at; dirty = true } }
  if (e.pointerType === 'mouse' && !f && picking && mode !== 'all') { const v = cityAt(e.clientX, e.clientY, 18); if (v !== over) { over = v; dirty = true } }
  if (!f) return
  const dx = e.clientX - f[0], dy = e.clientY - f[1]
  moved += Math.abs(dx) + Math.abs(dy); f[0] = e.clientX; f[1] = e.clientY
  if (moved < 9) return
  if (stroke) return swipe(e.clientX, e.clientY)
  zoomed = true
  view.x -= dx / view.z / fingers.size; view.y -= dy / view.z / fingers.size
  if (fingers.size === 2) { const g = gapOf(), [a, b] = [...fingers.values()]; if (pinch) zoom(g / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = g }
  clamp()
})
// Drag from a tile you can take to paint a trail of tiles. Dragging from anywhere else moves the map.
function startStroke(e) {
  stroke = null
  if (fingers.size > 1 || !me || armed || picking || state?.winner !== null || HEX * view.z < 9) return
  const i = tileAt(e.clientX, e.clientY)
  if (i !== null && canTake(i)) stroke = { from: [e.clientX, e.clientY], done: new Set(), start: i }
}
function swipe(x, y) {
  const [a, b] = stroke.from, n = Math.max(1, Math.ceil(Math.hypot(x - a, y - b) / (HEX * view.z * .8)))
  if (!stroke.done.size) { stroke.done.add(stroke.start); if (!paintTile(stroke.start)) return }
  for (let k = 1; k <= n && stroke; k++) {
    const i = tileAt(a + (x - a) * k / n, b + (y - b) * k / n)
    if (i === null || stroke.done.has(i) || !canTake(i)) continue
    stroke.done.add(i); if (!paintTile(i)) return
  }
  if (stroke) stroke.from = [x, y]
}
function paintTile(i) {
  if (energyNow().n - pending < 1) { refuse('tired', i); stroke.over = true; return false }
  if (stroke.over) return false
  const easy = hp[i] <= 1; tap(i)
  if (easy) { soon.add(i); setTimeout(() => { soon.delete(i); dirty = true }, 1500) }
  return true
}
const release = e => { const had = fingers.delete(e.pointerId); stroke = null; if (had && e.type === 'pointerup' && moved < 9 && !fingers.size) press(e.clientX, e.clientY); pinch = 0 }
canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release); canvas.addEventListener('pointerleave', () => { hover = over = null; dirty = true })
const gapOf = () => { const [a, b] = [...fingers.values()]; return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0 }
function zoom(k, sx, sy) { zoomed = true; const [x, y] = toWorld(sx, sy); view.z *= k; clamp(); const [u, v] = toWorld(sx, sy); view.x += x - u; view.y += y - v; clamp() }
canvas.addEventListener('wheel', e => { e.preventDefault(); glide = null; zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016)), e.clientX, e.clientY) }, { passive: false })
$('in').onclick = () => { zoomed = true; go(view.x, view.y, Math.min(170, view.z * 1.6)) }
$('out').onclick = () => go(view.x, view.y, Math.max(fitZoom() * .9, view.z / 1.6))
$('home').onclick = goHome
canvas.addEventListener('keydown', e => {
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
  if (way) {
    e.preventDefault()
    if (cursor === null) cursor = me ? B.bases[me.team - 1] : nearest(view.x, view.y).i
    else { const t = tiles[cursor], n = nearest(t.x + way[0] * HEX * 1.73, t.y + way[1] * HEX * 1.5); cursor = n.i }
    view.x = tiles[cursor].x; view.y = tiles[cursor].y; clamp()
  } else if ((e.key === 'Enter' || e.key === ' ') && cursor !== null) { e.preventDefault(); tap(cursor) }
})
let blasted = null, aimed = null
// The best spot on the screen keeps pulsing: the most tiles in one Blast, then the most points, then the weakest.
function aim() {
  if (!armed || !me) return
  let best = -1; aimed = null
  tiles.forEach((t, i) => {
    if (!canBlast(i)) return
    const [x, y] = toScreen(t.x, t.y), p = pads(); if (x < p.l || x > wide - p.r || y < p.t || y > tall - p.b) return
    const hits = blastHits(i), won = hits.filter(j => hp[j] <= RULES.blastHit), v = won.length * 10 + hits.length + won.filter(j => B.fort.has(j)).length * 40
    if (v > best) { best = v; aimed = i }
  })
  if (aimed !== null) for (const j of blastHits(aimed)) add('ring', j, { len: 880 })
}
setInterval(aim, 900)
function arm(v) { armed = v; $('blast').classList.toggle('armed', v); $('blast-t').textContent = v ? 'Pick a tile' : me?.charge >= RULES.blastAt ? 'Blast!' : `Blast ${me?.charge || 0}/${RULES.blastAt}`; if (v) { hint('Tap a gold tile to hit it and all 6 around it.', 8000); aim() } else aimed = null; dirty = true }
$('blast').onclick = () => { play('strong'); arm(!armed) }
function press(sx, sy) {
  if (picking && mode !== 'all') return pickCity(cityAt(sx, sy))
  const i = tileAt(sx, sy); if (i !== null) tap(i)
}
function tap(i) {
  if (picking && mode !== 'all') return pickCity(cityAt(...toScreen(tiles[i].x, tiles[i].y)))
  if (!me || !state || state.winner !== null) return
  // Zoomed right out, tiles are too small to hit, so the first tap brings you closer.
  if (HEX * view.z < 8) return go(tiles[i].x, tiles[i].y, 62)
  if (armed) { arm(false); if (!canBlast(i)) return refuse(B.base.has(i) ? 'base' : owner[i] === me.team ? 'own' : 'farblast', i); blasted = i; return talk({ t: 'blast', i }) }
  if (gifts.has(i) && owner[i] === me.team) return talk({ t: 'tap', i })
  if (energyNow().n < 1) return refuse('tired', i)
  pending++ // Taps the server has not answered yet.
  // Answer the tap at once. The server's board follows a moment later.
  const color = B.cities[me.team - 1].color
  if (owner[i] === me.team && !B.base.has(i) && hp[i] < (B.fort.has(i) ? RULES.fortMax : RULES.max)) { play('strong'); add('ring', i, { color }); add('text', i, { text: 'Stronger', color, size: 15, len: 600 }) }
  else if (canTake(i)) {
    if (hp[i] > 1) { play('hit'); buzz(8); wave(i, .16, 1.6, 260); burst(i, owner[i] ? B.cities[owner[i] - 1].color : '#54677a', 6); add('ring', i) }
    else {
      const now = performance.now(); streak = now - streakAt < 3500 ? streak + 1 : 1; streakAt = now
      play('take', streak - 1); buzz(14); burst(i, color); add('pop', i, { color, len: 320 }); wave(i, .22, 2.5, 380); add('text', i, { text: '+' + (B.fort.has(i) ? RULES.fortPoints : 1), color, len: 800 })
      if (streak > 2) { $('combo').textContent = streak + ' in a row!'; $('combo').hidden = false; restart($('combo'), 'pop') }
    }
  }
  talk({ t: 'tap', i })
}

/* ---------- Energy and messages ---------- */
const isBig = () => me && state?.war?.slow[me.team - 1] > 1
function energyNow() {
  if (!me) return { n: 0, part: 0, wait: 0 }
  const past = performance.now() - me.at, gained = Math.floor(past / me.ms), n = Math.min(RULES.energy, me.energy + Math.max(0, gained))
  const part = n >= RULES.energy ? 0 : past / me.ms - gained
  return { n, part, wait: Math.ceil((1 - part) * me.ms / 1000) }
}
let hintUntil = 0
function hint(text, ms = 2600) { if ($('hint').textContent !== text) $('hint').textContent = text; hintUntil = performance.now() + ms }
function refuse(why, i) {
  const wait = energyNow().wait
  hint({ far: 'Too far. Tap next to your colour.', farblast: 'Too far for a Blast. Pick a gold tile.', base: 'A city’s home tile can’t be taken.', full: 'That tile is already at full strength.',
    tired: `Out of energy. Next tap in ${wait}s.${isBig() ? ' Big cities fill slower.' : ''}`, over: 'This one is over.', own: 'Aim at a tile that isn’t yours.', charge: 'Take more tiles to charge the Blast.', outside: 'That tile isn’t in this battle.' }[why] || 'That didn’t work. Try another tile.')
  play('no'); if (why === 'tired') restart($('dock'), 'tired')
}
$('energy').innerHTML = '<i></i>'.repeat(RULES.energy)
function showEnergy() {
  if (!me) return
  const e = energyNow()
  ;[...$('energy').children].forEach((el, i) => { el.style.setProperty('--fill', (i < e.n ? 100 : i === e.n ? e.part * 100 : 0) + '%'); el.classList.toggle('spent', i >= e.n) })
  $('energy').setAttribute('aria-label', `${e.n} of ${RULES.energy} energy`)
  if (performance.now() > hintUntil && state?.winner === null) hint(!me.won && e.n >= 1 ? (easyTile() < 0 ? 'Tap a numbered tile until it’s yours.' : 'Tap a tile with a dot, or swipe a few.') : e.n < 1 ? `Out of energy. Next tap in ${e.wait}s.${isBig() ? ' Big cities fill slower.' : ''}` : `${plural(me.won, 'tile', 'tiles')} taken${state.war ? ' today' : ''}. Tap yours to strengthen.`, 0)
}
let newsTimer
function news(text, ms = 4500) { $('news').textContent = text; $('news').hidden = false; clearTimeout(newsTimer); newsTimer = setTimeout(() => { $('news').hidden = true }, ms) }
// Short explanations, each shown once on a device, when the thing first appears. They wait for other news to clear.
const known = new Set((store.get('bb-tips') || '').split(',').filter(Boolean)), queue = []
function tip(key, text) { if (!known.has(key) && !queue.some(t => t[0] === key)) queue.push([key, text]) }
function nextTip() {
  if (!queue.length || !me || state?.winner !== null || !$('news').hidden || !$('intro').hidden) return
  const [key, text] = queue.shift(); known.add(key); store.set('bb-tips', [...known].join()); news(text, 6000)
}
// The easiest tile to start with: an empty one, or -1 if there are none left next to you.
const easyTile = () => tiles.findIndex((_, n) => !owner[n] && !B.fort.has(n) && canTake(n))

/* ---------- Scores, joining and results ---------- */
// With more than three cities, the list shows only the leader and you until it is opened.
let openList = false
$('more').onclick = () => { openList = !openList; showScores() }
const night = () => state?.war ? Math.max(0, state.war.night - (performance.now() - stateAt)) : 0
// From 9pm to midnight, the next medals are tomorrow's.
const when = () => night() > 21 * 36e5 ? 'tomorrow at 9pm' : 'tonight at 9pm'
function shape() {
  const n = openList || B.cities.length <= 3 ? B.cities.length : 2
  document.querySelector('.scores').classList.toggle('open', openList); $('table').classList.toggle('duo', n === 2); $('table').classList.toggle('few', n > 2 && n <= 6)
  $('tug').hidden = B.cities.length > 6
  if ($('tug').dataset.key !== B.key) { $('tug').dataset.key = B.key; $('tug').innerHTML = B.cities.map(t => `<i style="--c:${t.color};width:${100 / n}%"></i>`).join('') }
}
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)
let tick = 0
function showState() {
  if (!state) return
  const left = state.war ? night() : Math.max(0, state.left - (performance.now() - stateAt)), s = Math.ceil(left / 1000)
  if (me && state.winner === null && s <= 10 && s > 0) { if (tick !== s) { tick = s; $('count').textContent = s; $('count').hidden = false; restart($('count'), 'beat'); play('tick') } } else if (!$('count').hidden) { $('count').hidden = true; tick = 0 }
  if (!$('combo').hidden && performance.now() - streakAt > 1300) $('combo').hidden = true
  const h = Math.floor(s / 3600), two = n => String(n).padStart(2, '0')
  $('clock').textContent = state.winner !== null ? 'Finished' : h && state.war ? `${h}h ${two(Math.floor(s / 60) % 60)}m` : (h ? h + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60)
  $('day').hidden = !state.war || state.winner !== null; if (state.war) $('day').textContent = `Day ${state.war.day} of 7. Medals ${when()}.`
  $('clock').classList.toggle('soon', state.winner === null && s <= 60)
  if (state.winner !== null && state.next !== undefined) $('next').textContent = `${state.war ? 'The new week starts' : 'Next round'} in ${Math.ceil(Math.max(0, state.next - (performance.now() - stateAt)) / 1000)}s. ${B.picked ? 'Stay here and you’re in it.' : 'You can change city before it starts.'}`
}
const MEDALS = [['🥇', 'Gold'], ['🥈', 'Silver'], ['🥉', 'Bronze']], placeOf = (n, all = state.scores) => 1 + all.filter(s => s > n).length
function showScores() {
  const list = B.cities.map((t, n) => ({ ...t, n, score: state.scores[n] })).sort((a, b) => b.score - a.score), sum = a => a.reduce((x, y) => x + y, 0)
  shape()
  const all = Math.max(1, sum(state.scores)); B.cities.forEach((t, n) => { $('tug').children[n].style.width = state.scores[n] / all * 100 + '%' })
  const ahead = list[0].score > list[1].score ? list[0].n + 1 : leader
  // The lead swaps every second at first, so stay quiet until there is something to lead.
  if (me && leader && ahead !== leader && state.winner === null && list[0].score > 30) news(ahead === me.team ? `${list[0].name} takes the lead!` : `${list[0].name} is in the lead now.`)
  leader = ahead
  const small = B.cities.length > 3, own = me && list.find(t => t.n === me.team - 1), short = small && !openList
  const rows = !short ? list : own && own !== list[0] ? [list[0], own] : list.slice(0, 2), season = state.war?.season
  $('more').hidden = !small; $('more').textContent = openList ? 'Hide the list' : `See all ${B.cities.length} cities`; $('more').setAttribute('aria-expanded', openList)
  $('bar').hidden = short
  $('table').innerHTML = rows.map(t => `<li class="${me?.team === t.n + 1 ? 'mine' : ''}" style="--c:${t.color}"><i class="dot"></i><span class="name">${small ? `${placeOf(t.score)}. ` : ''}${t.name}</span><span class="tag">${small ? `${placeOf(t.score)}. ` : ''}${t.tag}</span>${!short && season?.[t.n] ? `<span class="stars" title="Points this week">★${season[t.n]}</span>` : ''}${state.boost[t.n] && me?.team === t.n + 1 ? '<em title="Comeback boost: energy fills twice as fast">2×</em>' : ''}<b class="${t.score > (before[t.n] ?? t.score) ? 'up' : ''}">${t.score}</b></li>`).join('')
  before = state.scores
  // Cheers need someone to see them.
  $('cheer').hidden = sum(state.people) < 2; if ($('cheer').hidden) $('faces').hidden = true
  $('crowd').textContent = me && sum(state.people) === 1 ? wide <= 720 ? 'Just you and the bots' : `You lead ${B.cities[me.team - 1].name}’s defenders. Invite a friend!` : sum(state.people) ? `${plural(sum(state.people), 'person', 'people')} playing` : 'No one is playing yet. Be the first!'
  if (!B.picked) B.cities.forEach((t, n) => { $('cities').children[n].querySelector('span').textContent = state.people[n] ? `${plural(state.people[n], 'person', 'people')} playing` : `${nth(placeOf(state.scores[n]))}, ${plural(state.scores[n], 'point', 'points')}` }); showFeed()
  const over = state.winner !== null && me
  if (over) {
    const [yes, all] = state.ready || [0, 1]
    $('again').hidden = !B.picked; $('again').disabled = again; $('again').textContent = again ? (all > 1 ? `Waiting for others (${yes} of ${all})` : 'Starting…') : 'Play again'
  }
  if (over && $('result').hidden) {
    const w = B.cities[state.winner - 1], total = season || state.scores, own = total[me.team - 1], gap = Math.max(...total) - own
    // Cities level on points share a place. In All India the first three places win a medal.
    const place = placeOf(own, total), medal = !B.picked && own > 0 && MEDALS[place - 1], final = B.cities.map((t, n) => ({ ...t, n, score: total[n] })).sort((a, b) => b.score - a.score), above = final.filter(t => t.score > own).at(-1), name = B.cities[me.team - 1].name
    const close = w && me.team !== state.winner && gap <= Math.max(3, Math.max(...total) * .1)
    $('result-h').textContent = medal ? `${medal[0]} ${medal[1]} for ${name}!` : !w ? 'It’s a draw' : me.team === state.winner ? `${w.name} wins. That’s you!` : close ? `So close! ${w.name} wins by ${gap}` : `${w.name} wins ${season ? 'the week' : 'this round'}`
    $('result-p').textContent = `${B.picked ? '' : above ? `${name} came ${nth(place)} of ${B.cities.length}, ${plural(above.score - own, 'point', 'points')} behind ${above.name}. ` : w ? `${name} beat ${B.cities.length - 1} other cities. ` : `${name} shares first place. `}${season ? 'A new week starts in a moment, on an empty map.' : `You took ${plural(me.won, 'tile', 'tiles')} with ${plural(me.taps, 'tap', 'taps')}.`}`
    $('share-result').textContent = 'Share the result'; habit(); showRank()
    $('podium').innerHTML = final.filter((t, n) => (B.picked || t.score > 0) && (n < 3 || (!B.picked && (placeOf(t.score, total) <= 3 || t.n === me.team - 1)))).map(t => `<li value="${placeOf(t.score, total)}" class="${!B.picked && t.n === me.team - 1 ? 'mine' : ''}">${!B.picked && MEDALS[placeOf(t.score, total) - 1] ? MEDALS[placeOf(t.score, total) - 1][0] + ' ' : ''}${t.name}, ${t.score} points</li>`).join('')
    $('result').hidden = false; whole(); arm(false); if (me.team === state.winner || medal) { play('win'); buzz([40, 60, 40, 60, 120]); confetti() } else play('lose')
  }
  $('result').hidden = !over; $('dock').hidden = !me || !!over; $('leave').hidden = !me
}

// Days in a row and personal best, kept only in this browser. A round counts once you have tapped in it.
let again = false
const dayNo = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5)
function days() { const [last, n] = (store.get('bb-days') || '0,0').split(',').map(Number); return last >= dayNo() - 1 ? { n, today: last === dayNo() } : { n: 0, today: false } }
function dailyHabit() {
  const d = days(); if (!d.today) store.set('bb-days', dayNo() + ',' + (d.n + 1))
  if (me.won > (+store.get('bb-best-all') || 0)) store.set('bb-best-all', me.won)
}
// Medals at 9pm. Anyone who was away sees them on their next visit.
function showNight() {
  const last = state?.war?.last; if (!last || !me || state.winner !== null) return
  const seen = store.get('bb-night'), key = (last.round ?? state.round) + '-' + last.n; if (seen === key) return
  store.set('bb-night', key); if (!seen) return
  const own = last.medals.find(m => m[0] === mine().id), medal = own && MEDALS[own[1] - 1], firsts = last.medals.filter(m => m[1] === 1).map(m => m[0]), first = `${names(firsts)} ${firsts.length > 1 ? 'share' : 'wins'}`
  $('nightly-h').textContent = medal ? `${medal[0]} ${medal[1]} for ${mine().name}!` : `${first} day ${last.day}`
  $('nightly-p').textContent = medal ? `Day ${last.day} is over, and ${mine().name} earned ${plural(RULES.medals[own[1] - 1], 'point', 'points')} for the week.` : `${mine().name} missed the medals on day ${last.day}. The next three medals are ${when()}.`
  $('nightly-list').innerHTML = last.medals.map(([v, place, n]) => `<li value="${place}" class="${v === mine().id ? 'mine' : ''}">${MEDALS[place - 1][0]} ${CITIES.get(v).name}, ${n} points</li>`).join('')
  const k = last.king; $('nightly-king').hidden = !k; if (k) $('nightly-king').textContent = `👑 ${kn(k)} from ${B.cities[k.team - 1].name} was ${TITLES[k.title]} of India, with ${plural(k.won, 'tile', 'tiles')}. The crown is free again.`
  $('nightly-share').textContent = 'Tell your friends'
  if (!$('nightly').open) $('nightly').showModal()
  if (medal) { play('win'); buzz([40, 60, 40, 60, 120]); confetti() } else play('lose')
}
$('nightly-share').onclick = async () => {
  const last = state.war.last, own = last.medals.find(m => m[0] === mine().id), medal = own && MEDALS[own[1] - 1]
  if (await share(medal ? `${medal[0]} ${mine().name} won ${medal[1].toLowerCase()} on day ${last.day} of the city war. Help us win again ${when()}:` : `${CITIES.get(last.medals[0][0]).name} won day ${last.day} of the city war. ${mine().name} needs you. Next medals ${when()}:`, mine().id)) $('nightly-share').textContent = 'Link copied'
}
// Your city's tiles are remembered in this browser, so a returning player hears what happened to them.
let awayAt = 0
function keepLand(now = Date.now()) {
  if (!me || !state?.war || !ready || !live || now - awayAt < 10000) return
  awayAt = now; store.set('bb-land', JSON.stringify({ round: state.round, team: me.team, at: now, land: owner.reduce((a, o, i) => { if (o === me.team) a.push(i); return a }, []) }))
}
let checked = false
function whileAway() {
  if (checked || !me || !state?.war || !ready || state.winner !== null) return
  checked = true; let was; try { was = JSON.parse(store.get('bb-land')) } catch {}
  if (!was || was.round !== state.round || was.team !== me.team || Date.now() - was.at < 300000) return
  const lost = was.land.filter(i => owner[i] !== me.team), takers = new Map(); for (const i of lost) takers.set(owner[i], (takers.get(owner[i]) || 0) + 1)
  const [who, n] = [...takers].sort((a, b) => b[1] - a[1])[0] || [], gain = state.scores[me.team - 1]
  news(who ? `While you were away, ${B.cities[who - 1].name} took ${plural(n, 'tile', 'tiles')} from ${mine().name}. Win them back!` : `Welcome back! ${mine().name} held all its land and has ${gain} points.`, 7000)
}
function habit() {
  const lines = []
  if (state.war) { $('habit').hidden = true; return }
  if (me.taps) {
    const d = days(), key = B.picked ? 'bb-best' : 'bb-best-all', best = +store.get(key) || 0, n = d.today ? d.n : d.n + 1
    if (!d.today) store.set('bb-days', dayNo() + ',' + n)
    if (me.won > best) { store.set(key, me.won); lines.push(best ? `New personal best, up from ${best}!` : `Your first personal best: ${plural(me.won, 'tile', 'tiles')}.`) } else if (best) lines.push(`Your best is ${plural(best, 'tile', 'tiles')}.`)
    lines.push(n > 1 ? `🔥 ${n} days in a row.` : 'Play tomorrow to start a streak.')
  }
  $('habit').textContent = lines.join(' '); $('habit').hidden = !lines.length
}
// Today's ranking: tiles taken by real people for each city.
let ranks = []
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th')
function showRank() {
  const id = me ? B.cities[me.team - 1].id : picks[0], at = ranks.findIndex(r => r[0] === id), name = CITIES.get(id).name, d = days()
  const text = at >= 0 ? `🏆 ${name} is ${nth(at + 1)} today: ${plural(ranks[at][1], 'tile', 'tiles')} taken by real people` : ranks.length ? `🏆 ${CITIES.get(ranks[0][0]).name} leads today. Put ${name} on the board` : picking && mode === 'all' ? '🏆 No city has scored today. Be the first' : `🏆 No city has scored today. Make ${name} the first`
  $('rank').textContent = text + (picking && d.n > 1 ? `. 🔥 ${d.n} days` : ''); $('result-rank').textContent = text
  $('rank-list').innerHTML = ranks.slice(0, 20).map(([v, n]) => `<li class="${v === id ? 'mine' : ''}"><span>${CITIES.get(v).name}</span><b>${n}</b></li>`).join('')
  $('rank-none').hidden = ranks.length > 0
}
for (const b of ['rank', 'result-rank']) $(b).onclick = () => { showRank(); $('ranks').showModal() }
$('help').onclick = () => $('how').showModal()
for (const d of document.querySelectorAll('dialog')) d.onclick = e => { if (e.target === d || e.target.closest('.close')) d.close() }
$('again').onclick = () => { again = true; play('go'); talk({ t: 'again' }); $('again').disabled = true; $('again').textContent = 'Starting…' }

/* ---------- The crown ---------- */
// The real person who takes the most tiles is crowned, in each city and overall. A nickname is optional. The name is kept in this browser and sent when you play.
let nick = store.get('bb-nick') || '', title = +store.get('bb-title') || 0, askedFor = ''
const realm = () => B.picked ? 'this battle' : 'India'
const crowned = k => `${TITLES[k.title]} of ${realm()}`
const others_ = m => m.people.reduce((a, b) => a + b, 0) - 1
function showKing() {
  const k = state?.king, own = k && me && k.n === me.n
  $('king').textContent = k ? `👑 ${own ? 'You' : kn(k)}, ${B.cities.length > 3 ? k.won : plural(k.won, 'tile', 'tiles')}` : '👑 Crown is free'
  $('king').setAttribute('aria-label', k ? `${own ? 'You are' : kn(k) + ' is'} ${crowned(k)} with ${plural(k.won, 'tile', 'tiles')}` : 'No one wears the crown yet'); $('king').disabled = !me
  $('result-king').hidden = !k; if (k) $('result-king').textContent = own ? `👑 You are ${crowned(k)}!` : `👑 ${kn(k)} from ${B.cities[k.team - 1].name} is ${crowned(k)}, with ${plural(k.won, 'tile', 'tiles')}.`
  // Ask once for each round or day: when another real person is here, or when the crown is already within reach.
  const round = B.key + state.round + '-' + (state.war?.day || ''), best = me && kings[me.team - 1]?.n === me.n, company = others_(state) > 0
  if (me && !me.name && !nick && state.winner === null && askedFor !== round && (best || (company && me.won >= 3)) && !$('throne').open) {
    askedFor = round; $('ask').hidden = false; play('ready')
    $('ask-p').textContent = best ? `👑 You rule ${mine().name}! Add your name so everyone can see it.` : `🙂 ${plural(others_(state), 'real player is', 'real players are')} here with you. Want to fight for the crown?`
  }
}
// Someone has taken a fort. The person who landed the final hit gets the prize, and everyone hears who it was.
let prizeTimer
function onFort(m) {
  if (!me || (picking && mode !== 'all')) return
  const city = B.cities[m.team - 1], fort = `${duo() ? B.fort.get(m.i).toLowerCase() : B.fort.get(m.i)} fort`
  if (m.n === me.n) {
    news(`🏰 You took the ${fort}!`)
    $('prize').innerHTML = `<b>🏰 +${RULES.fortPoints} points</b><span>⚡ Full energy</span><span>💣 Blast ready</span>`; $('prize').hidden = true; void $('prize').offsetWidth; $('prize').hidden = false
    clearTimeout(prizeTimer); prizeTimer = setTimeout(() => { $('prize').hidden = true }, 2600)
    confetti(); buzz([40, 40, 40, 40, 120])
  } else {
    const who = whoIs({ bot: m.n < 0, n: Math.abs(m.n), name: m.name })
    add('text', m.i, { text: '🏰 +' + RULES.fortPoints, color: city.color, size: 20, len: 1600 }); news(`🏰 ${m.n < 0 ? '🤖' : '🙂'} ${who} took the ${fort} for ${city.name}!`)
  }
}
// Who won the last day of the war, for the start screen.
function showLast() {
  const last = state?.war?.last; $('last').hidden = !(picking && mode === 'all' && last); if ($('last').hidden) return
  const at = p => last.medals.filter(m => m[1] === p).map(m => m[0]), k = last.king, rows = [`🥇 ${names(at(1))} won the last day${last.day ? ` (day ${last.day})` : ''}`]
  const rest = [2, 3].filter(p => at(p).length).map(p => `${MEDALS[p - 1][0]} ${names(at(p))}`).join('  '); if (rest) rows.push(rest)
  if (k) rows.push(`👑 ${TITLES[k.title]} of India: ${kn(k)}, ${B.cities[k.team - 1].name}`)
  $('last').replaceChildren(...rows.map(text => { const s = document.createElement('span'); s.textContent = text; return s }))
}
function newKing(was, k) {
  if (!me || !k || was?.n === k.n) return
  if (k.n === me.n) { news(`👑 You are ${crowned(k)}! Stay ahead to keep it.`, 6000); play('win'); buzz([40, 60, 120]); confetti() }
  else if (was?.n === me.n) { news(`👑 ${kn(k)} took your crown with ${plural(k.won, 'tile', 'tiles')}. Win it back!`, 6000); play('lost') }
  else { news(`👑 ${kn(k)} from ${B.cities[k.team - 1].name} is ${crowned(k)}!`); play('ready') }
}
// The king of each city: on the city cards, and under the city's name on the map.
function onKings(m) {
  if (m.room !== B.key || (picking && mode !== 'all')) return
  const was = kings; kings = m.list; dirty = true
  if (!B.picked) kings.forEach((k, n) => { const el = $('cities').children[n].querySelector('small'); el.textContent = k ? `👑 ${kn(k)}, ${k.won}` : '👑 No king yet'; if (k) { const i = document.createElement('i'); i.textContent = k.won === 1 ? ' tile' : ' tiles'; el.append(i) } el.className = k ? '' : 'none' })
  if (me && was.length && state) {
    const a = was[me.team - 1], b = kings[me.team - 1]
    // News about the whole battle's crown is bigger, so it goes first.
    if (b && b.n !== a?.n && state.king?.n !== b.n) { if (b.n === me.n) { news(`👑 You are ${TITLES[b.title]} of ${mine().name}!`, 6000); play('win'); confetti() } else news(a?.n === me.n ? `👑 ${kn(b)} is ${TITLES[b.title]} of ${mine().name} now. Win it back!` : `👑 ${kn(b)} is ${TITLES[b.title]} of ${mine().name}!`) }
  }
  if (state) { showKing(); if (picking) showPlay() }
}
function showTitles() { $('titles').innerHTML = TITLES.map((t, n) => `<button data-n="${n}" aria-pressed="${n === title}">${t}</button>`).join('') }
$('titles').onclick = e => { const n = e.target.closest('button')?.dataset.n; if (n !== undefined) { title = +n; showTitles(); $('titles').children[n].focus() } }
const NOTE = 'Everyone in the battle sees it, so a nickname is best.'
function openThrone() {
  if (!me || !state) return
  const k = state.king, own = k?.n === me.n, need = Math.max(RULES.kingAt, (k?.won || 0) + 1) - me.won, c = kings[me.team - 1], cityNeed = Math.max(RULES.kingAt, (c?.won || 0) + 1) - me.won
  $('ask').hidden = true
  $('throne-h').textContent = own ? `You are ${crowned(k)}` : c?.n === me.n ? `You are ${TITLES[c.title]} of ${mine().name}` : 'Wear the crown'
  $('throne-p').textContent = own ? `You have taken ${plural(me.won, 'tile', 'tiles')}. Stay ahead of the other real players to keep the crown.`
    : k && c?.n === k.n && c.n !== me.n ? `${kn(k)} rules both ${mine().name} and ${realm()} with ${plural(k.won, 'tile', 'tiles')}. Take ${plural(Math.max(1, need), 'more tile', 'more tiles')} to win both crowns. Bots can’t win one.`
    : `${c?.n === me.n ? '' : `${c ? `${kn(c)} rules ${mine().name} with ${plural(c.won, 'tile', 'tiles')}.` : `${mine().name} has no king yet.`} Take ${plural(Math.max(1, cityNeed), 'more tile', 'more tiles')} to rule it. `}${k ? `${kn(k)} from ${B.cities[k.team - 1].name} rules ${realm()} with ${plural(k.won, 'tile', 'tiles')}. ` : ''}${c?.n === me.n || k ? `Take ${plural(Math.max(1, need), 'more tile', 'more tiles')} to rule ${realm()}. ` : ''}Bots can’t win a crown.`
  $('nick').value = me.name || nick; $('nick-note').textContent = NOTE; $('nick-note').className = 'small'; $('nick-save').disabled = false
  $('nick-close').textContent = me.name ? 'Remove my name' : 'Play without a name'; showTitles(); $('throne').showModal(); if (!me.name) $('nick').focus()
}
function saveNick() {
  const v = $('nick').value.trim(); if (v.length < 2) return badNick('Use at least 2 letters.')
  $('nick-save').disabled = true; setTimeout(() => { $('nick-save').disabled = false }, 1500); talk({ t: 'name', name: v, title })
}
function badNick(text) { $('nick-note').textContent = text; $('nick-note').className = 'small bad'; $('nick-save').disabled = false; play('no') }
function onName(m) {
  if (m.why) { if ($('throne').open) badNick(m.why === 'slow' ? 'One moment, then try again.' : 'Please pick another name: 2 to 16 letters, with no links or phone numbers.'); else { nick = ''; store.set('bb-nick', '') } return }
  nick = m.name; title = m.title; store.set('bb-nick', nick); store.set('bb-title', title)
  if ($('throne').open) { $('throne').close(); if (nick) hint(`Welcome, ${nick}! Everyone can see your name now.`, 5000) }
}
$('king').onclick = $('ask-yes').onclick = openThrone
$('ask-no').onclick = () => { $('ask').hidden = true }
$('nick-save').onclick = saveNick; $('nick').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); saveNick() } }
$('nick-close').addEventListener('click', () => { if (me?.name) talk({ t: 'name', name: '', title }) })

/* ---------- Choosing a battle ---------- */
const ALL_TEXT = 'Your city is at war all week. Pick it, take land, and win medals every night at 9pm.'
const byName = [...CITIES.values()].sort((a, b) => a.name.localeCompare(b.name))
const options = byName.map(t => `<option value="${t.id}">${t.name}</option>`).join('')
$('mine').innerHTML = options
let touched = !!invite || !!store.get('bb-city')
let picks = [store.get('bb-city') || 'jamshedpur', ...(store.get('bb-rivals') || 'varanasi').split(',')].filter((v, i, a) => CITIES.has(v) && a.indexOf(v) === i).slice(0, MAX_CITIES)
if (picks.length < 2) picks = ['jamshedpur', 'varanasi']
$('cities').innerHTML = makeBoard(ALL).cities.map(t => `<button data-team="${t.id}" style="--c:${t.color}">${t.name}<span></span><small></small></button>`).join('')
let mode = roomCode ? 'room' : invite && invite.room !== ALL ? 'duel' : 'all' // All India is what everyone sees first.
let allInvite = null
function names(ids) { const a = ids.map(v => CITIES.get(v).name); return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a.at(-1) : a[0] }
if (invite) {
  const name = CITIES.get(invite.team)?.name
  if (invite.room === ALL) { mode = 'all'; $('join-p').className = '', $('join-p').textContent = `Your friend is playing for ${name}. Join them, or pick your own city.`; $('cities').querySelector(`[data-team=${invite.team}]`).classList.add('friend'); allInvite = $('join-p').textContent }
  else {
    const all = citiesIn(invite.room); picks = invite.team ? [invite.team, ...all.filter(v => v !== invite.team)] : all
    $('join-p').className = '', $('join-p').textContent = name ? `${name} needs you! Join the battle against ${names(picks.slice(1))}.` : `You’re challenged! ${names(all)} are at war. Pick your side below.`
  }
}
if (mode === 'all' && !invite) $('join-p').textContent = ALL_TEXT
function lobby() {
  document.body.classList.remove('playing'); picking = true; me = null; asked = null; openList = false; checked = false; again = false; queue.length = 0; $('news').hidden = true; saved.set(roomCode ? { code: roomCode, city: party?.you || null } : null)
  $('join').hidden = false; $('result').hidden = $('dock').hidden = $('home').hidden = $('leave').hidden = true
  const duel = mode !== 'all', inRoom = mode === 'room'
  $('live').hidden = true; $('last').hidden = true; $('rank').hidden = inRoom
  $('mode-duel').setAttribute('aria-pressed', duel); $('mode-all').setAttribute('aria-pressed', !duel); $('duel').hidden = !duel; $('cities').hidden = duel; if (duel) $('feed').hidden = true
  if (duel) {
    lay(ALL)
    $('more').hidden = $('day').hidden = true; $('bar').hidden = false; $('clock').textContent = ''; $('crowd').textContent = 'Pick cities to start a battle'; $('table').innerHTML = ''; $('tug').innerHTML = ''; $('tug').dataset.key = ''
    peeked = { key: '', people: 0 }; if (inRoom) showRoom(); else { talk({ t: 'watch', room: null }); showPicks() }
  } else { lay(ALL); talk({ t: 'watch', room: ALL }) }
  $('play').hidden = $('pick').hidden = duel; if (!duel) showPlay()
  zoomed = false; whole()
}
function showPicks() {
  plan = picks.length > 1 ? makeBoard(battleKey(...picks)) : null
  const home = CITIES.get(picks[0])
  $('mine').value = picks[0]; $('mine').style.setProperty('--c', paintOf(picks[0]))
  $('chips').innerHTML = picks.map((v, i) => `<div class="chip${i ? '' : ' you'}" style="--c:${paintOf(v)}"><button data-side="${v}" aria-pressed="${!i}">${CITIES.get(v).name}<small>${i ? Math.round(apart(home.at, CITIES.get(v).at)) + ' km away' : 'You'}</small></button>${i ? `<button class="x" data-x="${v}" aria-label="Remove ${CITIES.get(v).name}">×</button>` : ''}</div>`).join('') +
    (picks.length < MAX_CITIES ? `<select id="add" aria-label="Add a city"><option value="">+ Add a city</option>${byName.filter(t => !picks.includes(t.id)).map(t => `<option value="${t.id}">${t.name}</option>`).join('')}</select>` : '')
  $('start').disabled = !plan
  $('join-h').textContent = 'Fight for your city'; $('vs-t').textContent = 'Who’s fighting'; $('where-t').textContent = 'Tap the map to add or remove'; $('room-btn').textContent = 'Create a room for friends'
  if (plan && plan.key !== peeked.key) { peeked = { key: plan.key, people: 0 }; talk({ t: 'peek', key: plan.key }) }
  showStart(); showRank()
  dirty = true
}
// If people are already in the battle you picked, the button says so.
let peeked = { key: '', people: 0 }
function showStart() {
  const on = plan && peeked.key === plan.key && peeked.people > 0, s = Math.ceil(peeked.left / 1000)
  $('start').innerHTML = !plan ? 'Pick a city to fight' : on ? `Join the battle for ${CITIES.get(picks[0]).name}<small>${plural(peeked.people, 'person', 'people')} playing now, ${s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left` : 'next round starts soon'}</small>`
    : picks.length === 2 ? `Play ${CITIES.get(picks[0]).name} vs ${CITIES.get(picks[1]).name}` : `Start the ${picks.length}-city battle`
}
function where(text) { $('where').textContent = text; $('where').hidden = !text }
// Move to another city. If it is already in the battle, the two swap places.
function liveIn(v) { if (mode === 'room') return setCity(v); const at = picks.indexOf(v); if (at > 0) picks[at] = picks[0]; picks[0] = v; showPicks(); add('ring', CITIES.get(v).tile, { big: true, len: 800 }) }
$('mine').onchange = e => { touched = true; store.set('bb-city', e.target.value); where(''); play('strong'); liveIn(e.target.value) }
$('chips').onclick = e => {
  const b = e.target.closest('button'); if (!b) return
  if (b.dataset.x) return pickCity(b.dataset.x)
  if (mode === 'room') { if (b.dataset.side !== picks[0]) setCity(b.dataset.side); return }
  touched = true; play('strong'); liveIn(b.dataset.side); $('chips').querySelector('[data-side]').focus()
}
$('chips').onchange = e => { if (e.target.value) { pickCity(e.target.value); $('add')?.focus() } }

// Find the player's own city. The position stays in the browser; only the chosen city is ever sent.
const near = v => { for (const b of $('cities').children) b.classList.toggle('near', b.dataset.team === v) }
function nearMain(at) { near(closest(at, makeBoard(ALL).cities).city.id) }
function locate(asked) {
  if (asked) where('Finding your city…')
  navigator.geolocation.getCurrentPosition(p => {
    const at = [p.coords.longitude, p.coords.latitude], { city, km } = closest(at)
    if (km > 500) return where('You seem to be outside India. Pick any city to play for.')
    if (!store.get('bb-main')) { nearMain(at); if (picking) showPlay() }
    if (!asked && touched) return
    touched = true; store.set('bb-city', city.id)
    if (!picking) return
    where(km < 40 ? `You’re in ${city.name}, so you’ll play for it. You can change it any time.` : `${city.name} is your closest city, ${Math.round(km)} km away. You can change it any time.`)
    liveIn(city.id)
  }, e => { if (asked) where(e.code === 1 ? 'Location is turned off for this site. Pick your city from the list.' : 'Your location couldn’t be found. Pick your city from the list.') }, { timeout: 12000, maximumAge: 3600000 })
}
$('locate').onclick = () => locate(true)
if (!isSecureContext || !navigator.geolocation) $('locate').hidden = true
else if (!touched) locate(false)
if (makeBoard(ALL).cities.some(c => c.id === store.get('bb-main'))) near(store.get('bb-main')); else nearMain(CITIES.get(picks[0]).at)
$('mode-duel').onclick = () => { exitRoom(); mode = 'duel'; if (!invite || invite.room === ALL) { $('join-p').className = 'plain'; $('join-p').textContent = 'Grab land for your city. Most points wins.' } lobby() }
$('mode-all').onclick = () => { exitRoom(); mode = 'all'; if (invite?.room !== ALL || $('join-p').textContent !== allInvite) { $('join-p').className = 'plain'; $('join-p').textContent = ALL_TEXT } if (!store.get('bb-main')) nearMain(CITIES.get(picks[0]).at); lobby() }
$('live-list').onclick = e => { const key = e.target.closest('button')?.dataset.key; if (!key) return; picks = citiesIn(key); $('join-p').className = '', $('join-p').textContent = 'Tap a city below to pick your side, then start.'; lobby(); $('start').focus() }
function showLive(rooms) {
  $('live').hidden = !rooms.length || mode === 'room'
  const html = rooms.map(r => { return `<button data-key="${r.key}">${citiesIn(r.key).map(v => CITIES.get(v).name).join(' vs ')}<span>${plural(r.people, 'person', 'people')}</span></button>` }).join('')
  if ($('live-list').innerHTML !== html) $('live-list').innerHTML = html
}
// The names of the cities slam in while the map zooms to the battlefield.
let introTimer
function intro() {
  const t = B.picked ? B.cities.map((v, n) => [v, me ? n === me.team - 1 : v.id === asked.team]) : [[{ name: 'All India', color: '#1d2b3a' }], [CITIES.get(asked.team), true]]
  if (B.picked) t.sort((a, b) => b[1] - a[1])
  $('intro').innerHTML = t.map(([v, you], n) => `<b class="${you ? 'you' : ''}" style="--c:${v.color};animation-delay:${n * .09}s">${v.name}</b>${B.cities.length === 2 && !n ? '<i>vs</i>' : ''}`).join('')
  $('intro').hidden = true; void $('intro').offsetWidth; $('intro').hidden = false
  clearTimeout(introTimer); introTimer = setTimeout(() => { $('intro').hidden = true }, 1900)
}
function join(room, team, fresh) {
  document.body.classList.add('playing'); picking = false; me = null; again = false; asked = { room, team }; saved.set(asked)
  lay(room)
  live = false; $('join').hidden = true; before = []; talk({ t: 'join', id, room, team })
  if (fresh) intro()
}
/* ---------- Rooms: friends join with a link, each with their own city ---------- */
function exitRoom() {
  if (!roomCode) return
  roomCode = party = null; history.replaceState(null, '', '/'); if (before_room) picks = before_room
  before_room = null; mode = 'duel'
  $('join-p').className = 'plain'; $('join-p').textContent = 'Grab land for your city. Most points wins.'; where('')
}
function setCity(v) {
  touched = true; store.set('bb-city', v)
  if (party?.you) talk({ t: 'enter', id, code: roomCode, city: v }); else { picks = [v, ...picks.filter(c => c !== v)]; showRoom() }
}
function tapRoom(v) {
  if (!party) return
  if (!party.you) { play('take'); return setCity(v) }
  if (v === party.you) { play('no'); return where(`${CITIES.get(v).name} is your city. Choose another one from the list to move.`) }
  const there = party.cities.find(c => c[0] === v)
  if (there?.[1]) { play('no'); return where(`A friend is playing for ${CITIES.get(v).name}.`) }
  if (!party.host) { play('no'); return where('Only the person who made the room can add cities.') }
  if (!there && party.cities.length >= MAX_CITIES) { play('no'); return where(`${MAX_CITIES} cities is the most.`) }
  where(''); play(there ? 'hit' : 'take'); talk({ t: 'extra', city: v })
}
function showRoom() {
  if (mode !== 'room' || !picking) return
  const mineNow = party?.you || picks[0], list = party?.cities || [], ids = list.map(c => c[0]), joined = !!party?.you, home = CITIES.get(mineNow)
  // Your own city comes first, then the rest of the room.
  picks = [mineNow, ...ids.filter(v => v !== mineNow)].slice(0, MAX_CITIES)
  plan = picks.length > 1 ? makeBoard(battleKey(...picks)) : null
  const host = ids.length && !party.host ? CITIES.get(ids[0]).name : null, people = list.reduce((n, c) => n + c[1], 0), s = Math.ceil((party?.left || 0) / 1000), left = s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left` : 'finishing'
  $('join-h').textContent = joined ? 'Your room' : 'You’re invited!'
  $('join-p').className = ''; $('join-p').textContent = !party ? 'Opening the room…' : !joined ? `${host ? host + ' is waiting. ' : ''}Pick your own city, then join.` : party.host ? 'Send the link. Friends pick their own city and appear here.' : 'You’re in. The battle starts when the host presses Start.'
  $('mine').value = mineNow; $('mine').style.setProperty('--c', paintOf(mineNow))
  $('vs-t').textContent = 'In this room'; $('where-t').textContent = party?.host ? 'Tap the map to add a city for the computer' : ''
  $('chips').innerHTML = (joined ? picks : ids).map(v => {
    const n = list.find(c => c[0] === v)?.[1] || 0, you = v === party.you, label = you ? (n > 1 ? `You and ${plural(n - 1, 'friend', 'friends')}` : 'You') : n ? plural(n, 'person', 'people') : 'Computer defenders'
    return `<div class="chip${you ? ' you' : ''}" style="--c:${paintOf(v)}"><button data-side="${v}" aria-pressed="${you}">${CITIES.get(v).name}<small>${label}</small></button>${!n && party.host ? `<button class="x" data-x="${v}" aria-label="Remove ${CITIES.get(v).name}">×</button>` : ''}</div>`
  }).join('')
  $('room-btn').textContent = 'Share the room link'
  const wait = joined && party.playing
  $('start').innerHTML = !joined ? `Join as ${home.name}${party?.playing ? `<small>${party.playing.includes(mineNow) ? 'Jump into the battle' : 'You’ll be in the next round'}, ${left}</small>` : ''}`
    : wait ? `You’re in the next round<small>${left}</small>` : party.host ? (ids.length < 2 ? 'Waiting for a friend to join' : `Start with ${ids.length} cities<small>${plural(people, 'person', 'people')} in the room</small>`) : 'Waiting for the host to start'
  $('start').disabled = !party || (joined && (!!wait || !party.host || ids.length < 2))
  dirty = true
}
const shareRoom = () => share(`${CITIES.get(party.you || picks[0]).name} is challenging your city! Open my room, pick your city and fight me on a live map:`)
$('room-btn').onclick = async () => {
  if (mode !== 'room') { before_room = [...picks]; play('go'); store.set('bb-city', picks[0]); return talk({ t: 'open', id, city: picks[0] }) }
  if (await share_(party && shareRoom)) { $('room-btn').textContent = 'Link copied. Paste it in WhatsApp'; setTimeout(() => { if (mode === 'room' && picking) $('room-btn').textContent = 'Share the room link' }, 3000) }
}
const share_ = async f => f && await f()
function onParty(m) {
  if (m.full) { play('no'); return where(`This room already has ${MAX_CITIES} cities. Pick one that is already in it.`) }
  if (m.gone) { exitRoom(); lobby(); $('join-p').className = ''; $('join-p').textContent = 'That room has closed. Create a new one and send your friends the link.'; return }
  const old = party, fresh = mode !== 'room'
  party = m; roomCode = m.code; saved.set({ code: roomCode, city: m.you })
  if (fresh) { mode = 'room'; history.replaceState(null, '', '/?room=' + roomCode); where(''); lobby() }
  if (!picking) { if (old && m.cities.length > old.cities.length) { const v = m.cities.find(c => !old.cities.some(o => o[0] === c[0]))[0]; if (!B.cities.some(t => t.id === v)) news(`${CITIES.get(v).name} has joined the room and plays next round.`) } return }
  if (old?.you && m.cities.length > old.cities.length) { play('take', m.cities.length); buzz(12); const v = m.cities.find(c => !old.cities.some(o => o[0] === c[0]))[0]; add('ring', CITIES.get(v).tile, { big: true, len: 800 }) }
  showRoom()
}
// The room's battle has started, or a new round has begun with different cities.
function onGo(m) {
  document.body.classList.add('playing'); $('result').hidden = $('join').hidden = true; picking = false; me = null; again = false; asked = { room: m.key, team: m.team }
  lay(m.key); before = []; play('go'); intro()
}
$('start').onclick = () => {
  if (mode === 'room') { play('go'); return party.you ? talk({ t: 'begin' }) : talk({ t: 'enter', id, code: roomCode, city: picks[0] }) }
 store.set('bb-city', picks[0]); store.set('bb-rivals', picks.slice(1).join()); play('go'); join(battleKey(...picks), picks[0], true) }
$('cities').onclick = e => { const team = e.target.closest('button')?.dataset.team; if (team) { play('go'); store.set('bb-main', team); near(team); join(ALL, team, true) } }
// On a phone, one button plays for your city, and the full list opens only when you want another.
const myMain = () => $('cities').querySelector('.friend, .near')?.dataset.team || 'jamshedpur'
function showPlay() {
  const id = myMain(), t = B.picked ? -1 : B.cities.findIndex(c => c.id === id), k = kings[t]
  $('play').innerHTML = `Play for ${CITIES.get(id).name}<small></small>`
  if (state && t >= 0) $('play').lastChild.textContent = `${nth(placeOf(state.scores[t]))} with ${plural(state.scores[t], 'point', 'points')}${k ? `. 👑 ${kn(k)}` : ''}`
}
$('play').onclick = () => $('cities').querySelector(`[data-team=${myMain()}]`).click()
$('pick').onclick = () => { const on = $('join').classList.toggle('all'); $('pick').setAttribute('aria-expanded', on); $('pick').textContent = on ? 'Hide the cities' : 'Choose another city' }
$('switch').onclick = $('leave').onclick = $('back').onclick = () => { exitRoom(); lobby() }

// Cheers float up from your city for everyone in the battle.
$('faces').innerHTML = CHEERS.map((v, n) => `<button data-n="${n}" aria-label="Send ${v}">${v}</button>`).join('')
$('cheer').onclick = () => { const v = $('faces').hidden = !$('faces').hidden; $('cheer').setAttribute('aria-expanded', !v); dirty = true }
$('faces').onclick = e => {
  const n = e.target.closest('button')?.dataset.n; if (n === undefined || $('faces').classList.contains('wait')) return
  talk({ t: 'cheer', n: +n }); $('faces').classList.add('wait'); setTimeout(() => $('faces').classList.remove('wait'), 1100)
}

async function share(text, team) {
  const url = location.origin + '/?' + new URLSearchParams(roomCode ? { room: roomCode } : B.picked ? (team ? { battle: B.key, team } : { battle: B.key }) : { team })
  if (navigator.share) { try { await navigator.share({ text, url }) } catch {} return }
  try { await navigator.clipboard.writeText(text + ' ' + url); hint('Link copied. Paste it in a group.', 4000); return true }
  catch { hint('Copy this link: ' + url, 15000) }
}
const mine = () => B.cities[me.team - 1], others = () => B.cities.filter((_, n) => n !== me.team - 1), duo = () => B.cities.length === 2
$('invite').onclick = () => {
  if (roomCode) return shareRoom()
  if (B.picked) return share(`I’m playing for ${mine().name} against ${names(others().map(t => t.id))} on a live map. Join my side:`, mine().id)
  // Say how close the next medal is, or how close the city behind is.
  const own = state.scores[me.team - 1], place = placeOf(own), up = B.cities.map((t, n) => [t.name, state.scores[n]]).filter(c => c[1] > own).sort((a, b) => a[1] - b[1])[0]
  share(up ? `${mine().name} is ${nth(place)}, ${plural(up[1] - own, 'point', 'points')} behind ${up[0]}. Medals ${when()}, come and help:` : `${mine().name} is leading all of India! Medals ${when()}, help us hold on:`, mine().id)
}
$('share-result').onclick = async () => {
  const w = B.cities[state.winner - 1], points = [...state.scores].sort((a, b) => b - a)
  const place = placeOf((state.war?.season || state.scores)[me.team - 1], state.war?.season || state.scores), medal = !B.picked && (state.war?.season || state.scores)[me.team - 1] > 0 && MEDALS[place - 1]
  const copied = await share(medal ? `${medal[0]} ${mine().name} won ${medal[1].toLowerCase()} in this week’s city war. The next one is starting:` : !w ? `It’s a draw on the live India map, and ${mine().name} needs you to settle it:` : duo() ? `${w.name} beat ${B.cities[2 - state.winner].name} ${points[0]} to ${points[1]}. Next round is starting:` : `${w.name} won ${B.picked ? `a ${B.cities.length}-city battle` : 'this week’s city war'} on the live map${B.picked ? ` with ${points[0]} points` : ''}. Next round is starting:`, mine().id)
  if (copied) $('share-result').textContent = 'Link copied'
}

/* ---------- Live connection ---------- */
let ws, tries = 0, told = false
const talk = o => { if (ws?.readyState === 1) ws.send(JSON.stringify(o)) }
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/live'); ws.binaryType = 'arraybuffer'
  ws.onopen = () => {
    tries = 0; $('offline').hidden = true
    if (roomCode) {
      // A link opens the room to look inside. After a refresh or a lost connection, you go straight back in.
      const was = party?.you || (saved.get()?.code === roomCode ? saved.get().city : null)
      mode = 'room'; lobby(); return talk({ t: 'enter', id, code: roomCode, city: was })
    }
    const now = asked || (invite ? null : saved.get())
    if (now && citiesIn(now.room)?.includes(now.team)) join(now.room, now.team); else lobby()
  }
  ws.onclose = () => { live = false; $('offline').hidden = false; setTimeout(connect, Math.min(10000, 600 * 2 ** tries++) * (.7 + Math.random() * .6)) }
  ws.onmessage = e => {
    if (typeof e.data !== 'string') return live && board(new DataView(e.data))
    const m = JSON.parse(e.data)
    if (m.t === 'live') { if (picking && mode === 'duel') showLive(m.rooms) }
    else if (m.t === 'party') onParty(m)
    else if (m.t === 'go') onGo(m)
    else if (m.t === 'peek') { if (picking && plan?.key === m.key) { peeked = m; showStart() } }
    else if (m.t === 'rank') { ranks = m.list.filter(r => CITIES.has(r[0])); showRank() }
    else if (m.t === 'moves') onMoves(m.list)
    else if (m.t === 'fort') onFort(m)
    else if (m.t === 'kings') onKings(m)
    else if (m.t === 'name') onName(m)
    else if (m.t === 'gift') {
      gifts.delete(m.i); if (picking && mode !== 'all') return
      const v = GIFTS[m.kind], team = B.cities[m.team - 1], won = me && m.team === me.team
      burst(m.i, '#ffb800', 18); add('text', m.i, { text: v.face + ' ' + team.name, color: team.color, size: 18, len: 1300 }); wave(m.i, .4, 5, 650)
      if (won) { play('ready'); buzz([20, 30, 20]) }
    }
    else if (m.t === 'cheer') { if (me && CHEERS[m.n]) { add('cheer', B.bases[m.team - 1], { text: CHEERS[m.n], len: 1900, side: Math.random() * 50 - 25 }); play('strong') } }
    else if (m.t === 'no') { lobby(); $('join-p').className = '', $('join-p').textContent = m.why === 'slow' ? 'You’re switching battles very quickly. Wait a few seconds, then try again.' : m.why === 'busy' ? 'Too many battles are running right now. Try All India, or try again in a minute.' : 'That battle isn’t available. Pick another one.' }
    else if (m.t === 'status') {
      // Ignore late messages from a battle we have already left.
      if (m.room !== B.key || (picking && mode !== 'all')) return
      if (state && state.round !== m.round) { again = false; news(m.war ? 'A new week has started. Go!' : 'A new round has started. Go!'); if (me) { play('go'); intro(); before = [] } }
      // An update for people watching can arrive just after you press Play, so your own start is the first one that comes once you are in.
      const first = me && !landed, was = first ? null : state; if (first) landed = true
      // Someone real has just arrived.
      if (me && was && was.round === m.round) m.people.forEach((n, t) => { if (n > was.people[t]) { line(`🙂 A real player joined ${B.cities[t].name}!`, t + 1); play('ready') } })
      const boosted = me && m.boost[me.team - 1]
      if (boosted && !state?.boost[me.team - 1]) { play('ready'); news('Comeback boost! Your energy fills twice as fast.') }
      if (me && m.rush && !state?.rush) { play('ready'); news(m.war ? 'Last hour before the medals! Everyone’s energy fills faster.' : 'Final 45 seconds! Everyone’s energy fills faster.') }
      const bots = m => m.bots.reduce((a, b) => a + b, 0)
      if (me && was && was.round === m.round && !bots(m) !== !bots(was)) news(bots(m) ? '🤖 No real rival right now, so the bots are back.' : '🙂 A real rival is here! The bots have left.', 6000)
      if (isBig()) tip('big', `${mine().name} is huge now, so its energy fills slower. Smaller cities can catch up.`)
      if (me && [...B.fort.keys()].some(canTake)) tip('fort', `The castle is a fort. Land the final hit for ${RULES.fortPoints} points, full energy and a Blast.`)
      $('energy').classList.toggle('boost', !!boosted || !!m.rush)
      gifts = new Map(m.gifts.map(([i, kind, s]) => [i, { kind, until: performance.now() + s * 1000 }]))
      for (const i of gifts.keys()) if (state && !state.gifts.some(g => g[0] === i)) { add('ring', i, { big: true, len: 800, color: '#ffb800' }); if (me && !told) { told = true; news('A gift has landed! Take its tile to get it.') } }
      dirty = true
      state = m; stateAt = performance.now(); live = true; showScores(); showState(); showKing(); showLast(); if (picking && mode === 'all') showPlay(); if (was && was.round === m.round) newKing(was.king, m.king); whileAway(); keepLand(); showNight()
      if (first) { if (B.picked && HEX * fitZoom() > (wide <= 720 ? 18 : 12)) go((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, fitZoom()); else goHome() }
    } else if (m.t === 'me' && !picking) {
      if (!me) {
        if (nick) setTimeout(() => talk({ t: 'name', name: nick, title }), 0)
        $('dock').classList.toggle('duo', B.picked); $('leave').textContent = roomCode ? 'Leave room' : 'Change battle'; $('switch').textContent = roomCode ? 'Leave room' : 'New battle'; $('home').hidden = false
        const got = B.cities[m.team - 1]
        if (asked && got.id !== asked.team) { news(`You’re already playing for ${got.name} ${B.picked ? 'this round' : 'today'}.`); asked.team = got.id; saved.set(asked) }
        document.documentElement.style.setProperty('--mine', got.color)
      }
      const full = m.charge >= RULES.blastAt, was = me?.charge >= RULES.blastAt
      if (blasted !== null && m.i === blasted) { if (!m.why) { play('blast'); buzz([30, 30, 90]); restart($('shake'), 'on'); add('ring', m.i, { big: true, len: 700, color: '#c98a00' }); burst(m.i, '#ffb800', 26); wave(m.i, .8, 8, 900) } blasted = null }
      if ('i' in m) pending = Math.max(0, pending - 1); else pending = 0
      me = { ...m, at: performance.now() + m.next }
      $('blast').hidden = !full; $('blast').disabled = !full; $('blast').classList.toggle('ready', full); $('blast').style.setProperty('--charge', m.charge / RULES.blastAt * 100 + '%'); if (!full || !armed) arm(false)
      if (!B.picked && me.taps) dailyHabit()
      if (full && !was) { play('ready'); hint('Blast is ready! Tap it, then pick a tile.', 5000); tip('blast', 'Blast hits a tile and the 6 around it, and can jump a gap of one tile. Every 8 tiles you take fill it again.') }
      dirty = true
      if (m.why) refuse(m.why, m.i); else if ('i' in m) hintUntil = 0
      showEnergy()
    }
  }
}
let raidAt = -1e9, fought = { text: '', at: -1e9 }
// One line on the start screen says what is happening on the map right now, or who is ahead when it is quiet.
function showFeed() {
  const on = picking && mode === 'all' && !B.picked && state && state.winner === null; $('feed').hidden = !on; if (!on) return
  const top = Math.max(...state.scores), first = B.cities.filter((t, n) => state.scores[n] === top).map(t => t.id)
  $('feed').textContent = performance.now() - fought.at < 15000 ? '⚔️ ' + fought.text : first.length > 2 ? '👑 It’s wide open. Take the lead for your city' : `👑 ${names(first)} ${first.length > 1 ? 'share the lead' : 'leads'} with ${top} points. Can you catch up?`
}
function board(d) {
  if (d.getUint8(0) === 1) { for (let i = 0; i < tiles.length; i++) { owner[i] = d.getUint8(1 + i * 2); hp[i] = d.getUint8(2 + i * 2) } ready = true }
  else for (let k = 1; k < d.byteLength; k += 4) {
    const i = d.getUint16(k), o = d.getUint8(k + 2)
    if (o !== owner[i] && ready) {
      const mineNow = me && o === me.team, mineWas = me && owner[i] === me.team
      if (picking && !B.picked && performance.now() - fought.at > 2500) { fought = { text: `${B.cities[o - 1].name} just took ${owner[i] ? 'a tile from ' + B.cities[owner[i] - 1].name : 'new land'}`, at: performance.now() }; showFeed() }
      if (view.z * HEX > 8) add('ring', i, { color: B.cities[o - 1].color })
      if (B.fort.has(i)) wave(i, .5, 6, 750)
      if (B.fort.has(i) && me) { if (mineNow) { play('fort'); burst(i, B.cities[o - 1].color, 24); add('ring', i, { big: true, len: 800, color: B.cities[o - 1].color }) } else if (mineWas) play('lost') }
    }
    // Say who is attacking, at most twice a minute.
    if (ready && me && owner[i] === me.team && o !== me.team && !B.fort.has(i) && state?.winner === null) { play('hit'); if (performance.now() - raidAt > 30000) { raidAt = performance.now(); const a = lastBy.get(i); news(`${a?.team === o ? `${whoIs(a)} from ` : ''}${B.cities[o - 1].name} took one of your tiles!`) } }
    owner[i] = o; hp[i] = d.getUint8(k + 3)
  }
  dirty = true
}
lay(ALL)
const showSound = () => { $('sound').textContent = isOn() ? '🔊' : '🔇'; $('sound').setAttribute('aria-pressed', isOn()) }
$('sound').onclick = () => { toggle(); showSound() }; showSound()
addEventListener('resize', resize); resize()
// The card grows when its text arrives, so fit the map again to whatever space is left.
const fit = new ResizeObserver(() => {
  document.documentElement.style.setProperty('--top', document.querySelector('.scores').offsetHeight + 'px'); if ($('dock').offsetHeight) document.documentElement.style.setProperty('--dock', $('dock').offsetHeight + 'px')
  if (!$('join').hidden && !zoomed) whole()
})
fit.observe($('join')); fit.observe($('dock')); fit.observe(document.querySelector('.scores'))
document.fonts?.ready.then(() => { if (!me) whole(); dirty = true })
setInterval(() => { showEnergy(); showState(); nextTip() }, 200)
// Until the first tap, one good tile keeps pulsing to show where to start.
setInterval(() => {
  if (!me || me.taps || !ready || state?.winner !== null) return
  // On a full map, point at the weakest rival tile instead.
  let i = easyTile()
  if (i < 0) i = tiles.reduce((a, _, n) => canTake(n) && !B.fort.has(n) && (a < 0 || hp[n] < hp[a]) ? n : a, -1)
  if (i >= 0) add('ring', i, { big: true, len: 900, color: B.cities[me.team - 1].color })
}, 1100)
requestAnimationFrame(draw); connect()
