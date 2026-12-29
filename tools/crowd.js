// Pretend players for a load test: PEOPLE=2000 SECONDS=30 DUELS=50 npm run crowd. Point it only at your own server.
import WebSocket from 'ws'
import { tiles, CITIES, makeBoard, battleKey } from '../public/world.js'
const URL_ = process.env.URL || 'ws://localhost:3040/live', PEOPLE = +process.env.PEOPLE || 1000, SECONDS = +process.env.SECONDS || 25
const waits = [], stats = { open: 0, failed: 0, dropped: 0, taps: 0, worked: 0, bytes: 0 }
let ending = false
const all = [], ids = [...CITIES.keys()], DUELS = +process.env.DUELS || 0
// Half the people play All India and half play one-on-one, when DUELS is set.
const boards = [makeBoard('all')]
for (let k = 0; k < DUELS; k++) boards.push(makeBoard(battleKey(ids[k % ids.length], ids[(k * 7 + 20 + Math.floor(k / ids.length)) % ids.length])) || boards[0])
const run = 'crowd-' + Date.now()
for (let n = 0; n < PEOPLE; n++) {
  const b = DUELS && n % 2 ? boards[1 + (n >> 1) % DUELS] : boards[0], ws = new WebSocket(URL_, { origin: URL_.replace(/^ws/, 'http').replace('/live', '') }), team = (n >> 1) % b.cities.length, owner = new Uint8Array(tiles.length), hp = new Uint8Array(tiles.length)
  let sent = 0, opened = false
  all.push({ ws, owner, hp, key: b.key })
  ws.on('open', () => {
    opened = true; stats.open++
    ws.send(JSON.stringify({ t: 'join', id: run + '-' + n, room: b.key, team: b.cities[team].id }))
    ws.timer = setInterval(() => {
      if (ending) return
      const mine = []; for (let k = 0; k < 40; k++) { const i = Math.floor(Math.random() * tiles.length); if (owner[i] === team + 1) mine.push(i) }
      const from = mine[0] ?? b.bases[team], next = tiles[from].near.find(j => owner[j] !== team + 1 && b.open[j] && !b.base.has(j)) ?? from
      sent = performance.now(); stats.taps++
      ws.send(JSON.stringify({ t: 'tap', i: next }))
    }, 2000 + Math.random() * 2000)
  })
  ws.on('message', (d, bin) => {
    stats.bytes += d.length
    if (!bin) { const m = JSON.parse(d); if (m.t === 'me' && 'why' in m) { waits.push(performance.now() - sent); if (!m.why) stats.worked++ } return }
    if (d[0] === 1) for (let i = 0; i < tiles.length; i++) { owner[i] = d[1 + i * 2]; hp[i] = d[2 + i * 2] }
    else for (let k = 1; k < d.length; k += 4) { const i = d.readUInt16BE(k); owner[i] = d[k + 2]; hp[i] = d[k + 3] }
  })
  ws.on('error', () => { if (!opened) stats.failed++ })
  ws.on('close', () => { clearInterval(ws.timer); if (opened && !ending) stats.dropped++ })
  if (n % 100 === 99) await new Promise(r => setTimeout(r, 60))
}
await new Promise(r => setTimeout(r, SECONDS * 1000))
ending = true
await new Promise(r => setTimeout(r, 700))
const live = all.filter(a => a.ws.readyState === 1)
// Bots keep playing while we compare, so read every copy in the same instant and allow a few in-flight tiles.
const first = {}
let worst = 0
for (const a of live) { const f = first[a.key] ??= a; let d = 0; for (let i = 0; i < tiles.length; i++) if (a.owner[i] !== f.owner[i] || a.hp[i] !== f.hp[i]) d++; worst = Math.max(worst, d) }
waits.sort((a, b) => a - b)
const at = p => Math.round(waits[Math.floor(waits.length * p)] ?? -1)
console.log({ people: PEOPLE, stillOnline: live.length, ...stats, battles: Object.keys(first).length, replyMs: { half: at(.5), p95: at(.95), p99: at(.99), max: at(.9999) },
  mostTilesDifferent: worst, kbPerPersonPerSec: +(stats.bytes / PEOPLE / SECONDS / 1024).toFixed(2) })
process.exit(0)
