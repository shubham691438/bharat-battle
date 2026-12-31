// The board. The server and the browser both build it from this file, so tile numbers always match.
// The outline is a rough hand-made shape for a game, not a survey map.
const OUTLINE = [
  [68.2,23.7],[68.8,24.35],[71.0,24.35],[70.85,25.2],[70.3,25.7],[70.2,26.5],[69.5,26.95],[70.6,28.0],[71.8,27.9],[72.8,28.95],
  [73.45,29.95],[74.4,31.0],[74.4,31.7],[75.2,32.3],[74.4,32.75],[73.7,33.1],[73.4,34.4],[73.7,34.9],[72.6,36.0],[72.6,36.6],
  [73.7,36.9],[74.6,37.05],[75.4,37.05],[76.2,36.6],[77.0,36.0],[78.3,35.8],[79.6,35.9],[80.3,35.5],[80.2,34.8],[79.5,34.4],
  [79.0,33.6],[79.35,33.1],[79.6,32.75],[79.3,32.45],[78.5,32.6],[78.7,31.5],[80.1,30.95],[81.1,30.2],[80.5,29.7],[80.1,28.8],[81.3,28.15],
  [81.9,27.87],[83.3,27.35],[84.7,27.2],[85.25,26.7],[86.0,26.6],[87.2,26.4],[88.05,26.4],[88.15,26.8],[88.05,27.45],[88.1,27.9],
  [88.7,28.1],[88.8,27.3],[88.85,27.1],[89.75,26.7],[90.4,26.85],[92.0,26.85],[92.05,27.25],[91.65,27.5],[91.65,27.8],[92.5,27.9],[93.4,28.65],
  [94.55,29.3],[95.4,29.05],[96.1,29.45],[96.6,28.85],[97.3,28.3],[97.4,27.9],[97.1,27.1],[96.4,27.25],[95.1,26.55],[95.15,26.0],
  [94.6,25.15],[94.55,24.7],[94.1,23.85],[93.35,24.05],[93.4,23.05],[93.05,22.7],[93.15,22.3],[92.65,22.05],[92.15,23.6],[91.85,23.6],
  [91.75,22.93],[91.2,23.4],[91.18,23.95],[91.45,24.1],[91.9,24.15],[92.4,25.0],[91.8,25.15],[89.9,25.25],[89.8,25.95],[89.35,26.0],[88.55,26.45],
  [88.2,25.75],[88.95,25.25],[88.3,24.85],[88.1,24.5],[88.7,24.25],[88.65,23.6],[88.95,23.1],[88.9,21.65],[88.0,21.55],[87.0,21.5],[87.05,20.75],
  [86.5,20.15],[85.05,19.5],[83.95,18.3],[83.2,17.65],[82.2,17.0],[82.2,16.55],[81.7,16.3],[80.8,15.95],[80.3,15.9],[80.05,15.15],
  [80.25,13.85],[80.3,13.0],[79.85,12.05],[79.85,10.35],[79.35,10.3],[78.95,9.6],[79.4,9.3],[79.2,9.15],[78.3,8.95],[77.95,8.25],[77.55,7.95],
  [76.6,8.9],[76.15,10.3],[75.75,11.3],[75.4,11.8],[74.85,12.75],[74.6,14.0],[74.45,14.6],[73.55,16.0],[73.1,17.95],[72.8,19.2],
  [72.8,20.4],[72.65,21.35],[71.2,20.75],[70.95,20.6],[70.45,20.85],[68.9,22.15],[69.65,22.45],[69.35,22.85]
]
const ISLANDS = [[92.9,13.2],[92.75,12.3],[92.6,11.6],[92.5,10.7],[92.8,9.2],[93.5,8.0],[93.8,7.1],[72.6,10.9],[73.0,10.1],[73.05,8.3]]

// Real city centres as [longitude, latitude]. Each city goes on the nearest tile; a tile is about 50 km wide.
const MAIN_CITIES = [
  { id: 'jamshedpur', name: 'Jamshedpur', tag: 'JSR', color: '#2f6fde', at: [86.2, 22.8] },
  { id: 'chennai', name: 'Chennai', tag: 'CHE', color: '#d9a800', at: [80.27, 13.08] },
  { id: 'hyderabad', name: 'Hyderabad', tag: 'HYD', color: '#2a9556', at: [78.49, 17.39] },
  { id: 'bengaluru', name: 'Bengaluru', tag: 'BLR', color: '#dd4238', at: [77.59, 12.97] },
  { id: 'mumbai', name: 'Mumbai', tag: 'MUM', color: '#149c9c', at: [72.88, 19.08] },
  { id: 'delhi', name: 'Delhi', tag: 'DEL', color: '#ee8420', at: [77.21, 28.61] },
  { id: 'kolkata', name: 'Kolkata', tag: 'KOL', color: '#8449c4', at: [88.36, 22.57] },
  { id: 'guwahati', name: 'Guwahati', tag: 'GHY', color: '#7fae1b', at: [91.74, 26.14] },
  { id: 'varanasi', name: 'Varanasi', tag: 'VNS', color: '#8f1d4f', at: [82.97, 25.32] },
  { id: 'jaipur', name: 'Jaipur', tag: 'JAI', color: '#e5559f', at: [75.79, 26.91] },
  { id: 'ahmedabad', name: 'Ahmedabad', tag: 'AMD', color: '#8a5a34', at: [72.57, 23.02] },
  { id: 'kochi', name: 'Kochi', tag: 'COK', color: '#51617d', at: [76.27, 9.93] }
]
const MORE_CITIES = [
  ['pune', 'Pune', 73.86, 18.52],
  ['lucknow', 'Lucknow', 80.95, 26.85],
  ['patna', 'Patna', 85.14, 25.59],
  ['ranchi', 'Ranchi', 85.31, 23.34],
  ['prayagraj', 'Prayagraj', 81.85, 25.44],
  ['nagpur', 'Nagpur', 79.09, 21.15],
  ['indore', 'Indore', 75.86, 22.72],
  ['bhopal', 'Bhopal', 77.41, 23.26],
  ['surat', 'Surat', 72.83, 21.17],
  ['vadodara', 'Vadodara', 73.18, 22.31],
  ['rajkot', 'Rajkot', 70.8, 22.3],
  ['jodhpur', 'Jodhpur', 73.02, 26.24],
  ['udaipur', 'Udaipur', 73.71, 24.58],
  ['chandigarh', 'Chandigarh', 76.78, 30.73],
  ['amritsar', 'Amritsar', 74.87, 31.63],
  ['ludhiana', 'Ludhiana', 75.86, 30.9],
  ['dehradun', 'Dehradun', 78.03, 30.32],
  ['srinagar', 'Srinagar', 74.8, 34.08],
  ['jammu', 'Jammu', 74.86, 32.73],
  ['leh', 'Leh', 77.58, 34.15],
  ['agra', 'Agra', 78.01, 27.18],
  ['gwalior', 'Gwalior', 78.18, 26.22],
  ['raipur', 'Raipur', 81.63, 21.25],
  ['bhubaneswar', 'Bhubaneswar', 85.82, 20.3],
  ['visakhapatnam', 'Visakhapatnam', 83.22, 17.69],
  ['vijayawada', 'Vijayawada', 80.65, 16.51],
  ['tirupati', 'Tirupati', 79.42, 13.63],
  ['coimbatore', 'Coimbatore', 76.96, 11.02],
  ['madurai', 'Madurai', 78.12, 9.93],
  ['thiruvananthapuram', 'Thiruvananthapuram', 76.94, 8.52],
  ['mysuru', 'Mysuru', 76.64, 12.3],
  ['mangaluru', 'Mangaluru', 74.86, 12.91],
  ['goa', 'Goa', 73.83, 15.49],
  ['siliguri', 'Siliguri', 88.43, 26.71],
  ['imphal', 'Imphal', 93.94, 24.8],
  ['agartala', 'Agartala', 91.28, 23.83],
  ['aizawl', 'Aizawl', 92.72, 23.73],
  ['itanagar', 'Itanagar', 93.6, 27.1],
  ['dibrugarh', 'Dibrugarh', 94.9, 27.47],
  ['dhanbad', 'Dhanbad', 86.43, 23.8],
  ['kota', 'Kota', 75.86, 25.18]
]
const FORTS = [['Leh', 77.6, 34.2], ['Amritsar', 75.3, 31.4], ['Lucknow', 80.4, 27.1], ['Patna', 85.1, 25.7], ['Bhopal', 77.4, 23.3],
  ['Nagpur', 79.6, 21.0], ['Pune', 74.6, 17.6], ['Vizag', 82.8, 18.0], ['Imphal', 93.9, 24.8]]

export const HEX = 0.262
const W = Math.sqrt(3) * HEX, H = 1.5 * HEX
const project = (lon, lat) => [(lon - 82.5) * 0.92, 22.5 - lat]
const shape = OUTLINE.map(p => project(...p))
function inside(x, y) {
  let hit = false
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [ax, ay] = shape[i], [bx, by] = shape[j]
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit
  }
  return hit
}

export const tiles = []
const index = new Map()
for (let r = -45; r <= 45; r++) for (let q = -45; q <= 45; q++) {
  const x = (q + (r & 1) / 2) * W, y = r * H
  if (inside(x, y)) { index.set(q + ',' + r, tiles.length); tiles.push({ q, r, x, y, near: [] }) }
}
for (const t of tiles) {
  const o = t.r & 1
  for (const [dq, dr] of [[-1,0],[1,0],[o-1,-1],[o,-1],[o-1,1],[o,1]]) {
    const n = index.get((t.q + dq) + ',' + (t.r + dr))
    if (n !== undefined) t.near.push(n)
  }
}
export function nearest(x, y) {
  let best = -1, d = Infinity
  tiles.forEach((t, i) => { const e = (t.x - x) ** 2 + (t.y - y) ** 2; if (e < d) { d = e; best = i } })
  return { i: best, d: Math.sqrt(d) }
}
// Distance in km between two [longitude, latitude] points, and the city closest to one.
export function apart([a, b], [x, y]) {
  const k = Math.PI / 180, h = Math.sin((y - b) * k / 2) ** 2 + Math.cos(b * k) * Math.cos(y * k) * Math.sin((x - a) * k / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}
export const closest = (at, list = [...CITIES.values()]) => list.map(city => ({ city, km: apart(at, city.at) })).sort((a, b) => a.km - b.km)[0]
export const islands = ISLANDS.map(p => project(...p))

export const CITIES = new Map([...MAIN_CITIES, ...MORE_CITIES.map(([id, name, lon, lat]) => ({ id, name, tag: name.slice(0, 3).toUpperCase(), color: '#51617d', at: [lon, lat] }))]
  .map(c => [c.id, { ...c, tile: nearest(...project(...c.at)).i }]))
export const ALL = 'all'
export const MAX_CITIES = 6
const COLORS = ['#2f6fde', '#dd4238', '#2a9556', '#ee8420', '#8449c4', '#149c9c']
const TILES_EACH = n => n === 2 ? 130 : 85

// Steps from one tile to every other tile, walking over land.
export function steps(from) {
  const d = new Int16Array(tiles.length).fill(-1), todo = [from]; d[from] = 0
  for (let k = 0; k < todo.length; k++) for (const j of tiles[todo[k]].near) if (d[j] < 0) { d[j] = d[todo[k]] + 1; todo.push(j) }
  return d
}

// The same cities always share one battle, whoever picks first.
export const battleKey = (...ids) => [...ids].sort().join('-vs-')
export function citiesIn(key) {
  if (key === ALL) return MAIN_CITIES.map(c => c.id)
  const ids = String(key).split('-vs-')
  return ids.length >= 2 && ids.length <= MAX_CITIES && ids.every((id, n) => CITIES.has(id) && (!n || ids[n - 1] < id)) ? ids : null
}

// Everything about one battlefield: who plays, where they start, which tiles are in play, and the forts.
export function makeBoard(key) {
  const ids = citiesIn(key); if (!ids) return null
  const picked = key !== ALL
  const cities = ids.map((id, n) => ({ ...CITIES.get(id), color: picked ? COLORS[n] : CITIES.get(id).color }))
  const bases = cities.map(c => c.tile), base = new Map(bases.map((i, n) => [i, n + 1]))
  const open = new Uint8Array(tiles.length), fort = new Map()
  if (!picked) {
    open.fill(1)
    for (const [name, lon, lat] of FORTS) fort.set(nearest(...project(lon, lat)).i, name)
  } else {
    const away = bases.map(steps)
    // Join the cities by their shortest links, then open the land around those links until there is enough for everyone.
    const linked = new Set([0]), links = []
    while (linked.size < bases.length) {
      let best = null
      for (const a of linked) for (let b = 0; b < bases.length; b++) if (!linked.has(b) && (!best || away[a][bases[b]] < best[2])) best = [a, b, away[a][bases[b]]]
      links.push(best); linked.add(best[1])
    }
    // With three or more cities, land close to a city counts for more, so the map stays around the fighting.
    const extra = tiles.map((_, i) => Math.min(...links.map(([a, b, d]) => away[a][i] + away[b][i] - d)) + (links.length > 1 ? Math.min(...away.map(d => d[i])) * .6 : 0))
    for (const [a, b, d] of links) tiles.forEach((_, i) => { if (away[a][i] + away[b][i] === d) extra[i] = 0 })
    const limit = [...extra].sort((x, y) => x - y)[TILES_EACH(bases.length) * bases.length - 1]
    extra.forEach((e, i) => { if (e <= limit) open[i] = 1 })

    // Forts stand the same number of steps from two rival cities, so neither of them starts closer.
    const place = (a, b, want, name) => {
      const spots = [...tiles.keys()].filter(i => open[i] && Math.abs(away[a][i] - away[b][i]) <= ((away[a][i] + away[b][i]) & 1) && away.every(d => d[i] > 1))
      let best = -1, most = -Infinity
      for (const i of spots) {
        const gap = Math.min(9, ...[...fort.keys()].map(k => Math.hypot(tiles[i].x - tiles[k].x, tiles[i].y - tiles[k].y)))
        if (gap < 1) continue
        const v = want === 'near' ? -(away[a][i] + away[b][i]) : gap
        if (v > most) { most = v; best = i }
      }
      if (best >= 0) fort.set(best, typeof name === 'function' ? name(best) : name)
      return best
    }
    if (bases.length === 2) {
      const m = place(0, 1, 'near', 'Middle')
      const side = i => {
        const dx = tiles[i].x - tiles[m].x, dy = tiles[i].y - tiles[m].y
        const name = Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? 'North' : 'South') : dx < 0 ? 'West' : 'East'
        return [...fort.values()].includes(name) ? 'Far ' + name.toLowerCase() : name
      }
      if (m >= 0) { place(0, 1, 'far', side); place(0, 1, 'far', side) }
    } else {
      // One between each city and its two closest rivals.
      const done = new Set()
      bases.forEach((_, a) => bases.map((i, b) => [away[a][i], b]).filter(([, b]) => b !== a).sort((x, y) => x[0] - y[0]).slice(0, 2).forEach(([, b]) => {
        const k = [a, b].sort().join(); if (done.has(k)) return
        done.add(k); const [x, y] = [Math.min(a, b), Math.max(a, b)]; place(x, y, 'near', cities[x].name + '–' + cities[y].name)
      }))
    }
  }
  return { key, picked, cities, bases, base, open, fort, forts: [...fort.keys()], sign: [tiles.length, ...ids, ...bases, ...fort.keys()].join() }
}

export const CHEERS = ['🔥', '💪', '😂', '😱', '👏', '🏏']
// Surprises that drop on the map: full energy, a ready Blast, or paint for every empty tile around.
export const GIFTS = [{ face: '⚡', name: 'full energy' }, { face: '💣', name: 'a Blast' }, { face: '🎨', name: 'a paint splash' }]
export const RULES = { energy: 10, refillMs: 3000, duelRefillMs: 2000, botRest: 1.4, warRefillMs: 5000, warBotMs: 60000, warSettle: .05, warIdleMs: 300000, warFair: .1, warSlow: 2, warFightMs: 10000, warAttack: .4, warRepair: .25, warTake: .18, medals: [3, 2, 1], rushMs: 45000, hold: 3, max: 5, fortHold: 5, fortMax: 10, fortPoints: 20, blastAt: 8, blastHit: 2, giftEvery: 7000, giftStays: 25000, kingAt: 5, botsLeaveAt: 2 } // botsLeaveAt counts cities with a real person in them.
// Computer players get names that say what they are, so nobody takes them for a person.
export const BOTS = ['Chai', 'Dosa', 'Laddu', 'Samosa', 'Jalebi', 'Momo', 'Vada', 'Kulfi', 'Biryani', 'Paratha', 'Rasgulla', 'Lassi', 'Idli', 'Pakora', 'Barfi', 'Poha', 'Chaat', 'Halwa', 'Kachori', 'Rabdi', 'Papad', 'Mishti', 'Bhel', 'Tikki']
export const TITLES = ['King', 'Queen', 'Champion']
