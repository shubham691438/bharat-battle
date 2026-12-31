import http from 'node:http'
import { chownSync, mkdirSync } from 'node:fs'
import { readFile, writeFile, rename, mkdir, stat } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { Game } from './game.js'
import { ALL, CITIES, CHEERS as FACES, TITLES, MAX_CITIES, battleKey, citiesIn } from './public/world.js'

const num = (v, d) => v === undefined || v === '' || Number.isNaN(+v) ? d : +v
const PORT = num(process.env.PORT, 3040)
const DATA = process.env.DATA_DIR || fileURLToPath(new URL('./data', import.meta.url))
// Hosts attach disks that belong to the admin user. Take over the folder, then drop to an ordinary user before going online.
if (process.env.RUN_AS && process.getuid?.() === 0) {
  const id = +process.env.RUN_AS
  mkdirSync(DATA, { recursive: true }); chownSync(DATA, id, id)
  process.setgroups([id]); process.setgid(id); process.setuid(id)
}
const MAX_SOCKETS = num(process.env.MAX_SOCKETS, 5000)
const MAX_DUELS = num(process.env.MAX_DUELS, 300)
const MAX_ROOMS = num(process.env.MAX_ROOMS, 2000)
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '')
// The header where your host puts the visitor's address, such as cf-connecting-ip or fly-client-ip.
// Leave it empty if you are not sure: a wrong one would count everybody as the same person.
const IP_HEADER = (process.env.IP_HEADER || '').toLowerCase()
const MAX_PER_IP = num(process.env.MAX_PER_IP, 150) // Generous, because Indian mobile networks share addresses.
const CHEERS = FACES.length
const minutes = n => n * 60000

// Each battle is a room with its own game. All India always exists; one-on-one rooms open when someone joins and close when empty.
const rooms = new Map()
function openRoom(key, id = key) {
  const duel = key !== ALL
  // All India is a war of seven days. WAR_DAY_MINUTES makes the days shorter for testing.
  const game = new Game({ key, roundMs: minutes(num(process.env.DUEL_MINUTES, 3)), dayMs: duel ? 0 : minutes(num(process.env.WAR_DAY_MINUTES, 1440)), seats: 0 })
  // Longer battlefields get more bots, so every match is equally busy.
  game.seats = duel ? Math.round(num(process.env.DUEL_BOTS, 6) * game.board.open.reduce((a, b) => a + b) / game.board.cities.length / 130) : num(process.env.BOT_SEATS, 8)
  const room = { id, key, game, duel, sockets: new Set(), pause: duel ? 12000 : 60000, emptyAt: Date.now(), cheers: 0 }
  game.seatBots(Date.now())
  rooms.set(id, room)
  return room
}
const main = openRoom(ALL)

// Visits and players for each day (India time). No names, addresses or locations are kept here.
// A nickname is optional. It stays with the player's score in the game, so the crown survives a restart.
// people holds the last day each browser's random code tapped a tile, to count who comes back.
const stats = { days: {}, today: '', ids: new Set(), people: new Map() }
function today() {
  const day = new Date(Date.now() + 19800000).toISOString().slice(0, 10)
  if (stats.today !== day) { stats.today = day; stats.ids.clear(); const old = dayBefore(day, 60); for (const [id, last] of stats.people) if (last < old) stats.people.delete(id) }
  const d = stats.days[day] ??= { visits: 0, players: 0, battles: 0, most: 0 }
  d.cities ??= {}
  return d
}
const dayBefore = (day, n = 1) => new Date(Date.parse(day) - n * 864e5).toISOString().slice(0, 10)
// Counted at someone's first tap of the day, so a page left open overnight does not look like a return.
function played(id) {
  const d = today(), last = stats.people.get(id); if (last === stats.today) return
  d.tapped = (d.tapped || 0) + 1
  if (!last) d.fresh = (d.fresh || 0) + 1
  const y = stats.days[dayBefore(stats.today)]; if (y && last === dayBefore(stats.today)) y.back = (y.back || 0) + 1
  stats.people.set(id, stats.today)
}
// Today's city ranking: tiles taken by real people. Bots never count.
let ranking = '', rankSent = ''
function rank() { const c = today().cities; return ranking = JSON.stringify({ t: 'rank', list: Object.entries(c).sort((a, b) => b[1] - a[1]) }) }
function tally(g) {
  const c = today().cities
  for (const p of g.players.values()) { const n = p.won - (p.counted || 0); if (n > 0) { const id = g.board.cities[p.team - 1].id; c[id] = (c[id] || 0) + n; p.counted = p.won } }
}
function finish(room) { room.game.finish(); tally(room.game); toRoom(room, rank()) }
function night(room, now) {
  const g = room.game
  tally(g); g.award(now); toRoom(room, rank())
  for (const ws of room.sockets) if (ws.player) { ws.player.night = g.night; send(ws, { t: 'me', ...me(g, ws.player, now) }) }
}
function nextRound(room, now) {
  const g = room.game, want = room.party ? partyCities(room.party) : []
  // Friends who came with a new city are let in now, on a new map.
  if (want.length > 1 && battleKey(...want) !== room.key) return begin(room.party)
  for (const [id, p] of g.players) if (!p.online) g.players.delete(id)
  g.start(now)
  for (const p of g.players.values()) { p.round = g.round; p.again = false }
  toRoom(room, whole(g))
  for (const ws of room.sockets) if (ws.player) send(ws, { t: 'me', ...me(g, ws.player, now) })
}
// People who pressed Play again, out of everyone still here.
const ready = g => { const here = [...g.players.values()].filter(p => p.online); return [here.filter(p => p.again).length, here.length] }
const robots = /bot|crawl|spider|preview|whatsapp|facebookexternalhit|curl|monitor|health/i

const FILES = { '/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css', '/world.js': 'world.js', '/sound.js': 'sound.js', '/share.png': 'share.png' }
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png' }
const SAFE = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'geolocation=(self), camera=(), microphone=()',
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' ws: wss:; base-uri 'none'; form-action 'none'"
}
// Files are kept in memory, zipped, and read again only when they change.
const kept = new Map()
async function fileFor(name) {
  const url = new URL('./public/' + name, import.meta.url), { mtimeMs } = await stat(url), old = kept.get(name)
  if (old?.mtimeMs === mtimeMs) return old
  const body = await readFile(url), f = { mtimeMs, body, zipped: name.endsWith('.png') ? null : gzipSync(body), tag: '"' + createHash('sha1').update(body).digest('base64url') + '"' }
  kept.set(name, f); return f
}
// The title and picture WhatsApp and others show for a link. An invite names the cities in it.
function page(html, url, req) {
  const host = /^[\w.-]+(:\d+)?$/.test(req.headers.host || '') ? req.headers.host : 'localhost'
  const site = PUBLIC_URL || (String(req.headers['x-forwarded-proto']).startsWith('https') ? 'https://' : 'http://') + host
  const key = url.searchParams.get('battle'), ids = key && key !== ALL ? citiesIn(key) : null, team = CITIES.get(url.searchParams.get('team'))
  const party = parties.get(url.searchParams.get('room'))
  let title = 'Bharat Battle: fight for your city', text = 'India’s cities are at war on one live map, with medals every night at 9pm. Take tiles for your city. Free, and nothing to install.', path = '/'
  if (ids) {
    const all = ids.map(v => CITIES.get(v).name), on = team && ids.includes(team.id)
    title = all.join(' vs ') + (on ? `: ${team.name} needs you` : ': pick your side')
    text = on ? `Join ${team.name} on a live map of India. Free, and nothing to install.` : 'Your city is in a live battle on the map of India. Come and defend it. Free, and nothing to install.'
    path = '/?battle=' + ids.join('-vs-') + (on ? '&amp;team=' + team.id : '')
  } else if (url.searchParams.has('room')) {
    const host = party && partyCities(party)[0]
    title = host ? `${CITIES.get(host).name} is challenging your city` : 'You’re invited to a Bharat Battle room'
    text = 'Open the room, pick your own city and fight your friends on a live map. Free, and nothing to install.'
    if (party) path = '/?room=' + party.code
  } else if (team) { title = `${team.name} needs you on the India map`; path = '/?team=' + team.id }
  return html.replace('<!--link preview-->', `<title>${title}</title>
<meta name="description" content="${text}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Bharat Battle"><meta property="og:title" content="${title}"><meta property="og:description" content="${text}">
<meta property="og:url" content="${site}${path}"><meta property="og:image" content="${site}/share.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`)
}
const right = key => { const a = createHash('sha256').update(String(key)).digest(), b = createHash('sha256').update(process.env.STATS_KEY).digest(); return timingSafeEqual(a, b) }
function report() {
  today()
  const rows = Object.entries(stats.days).sort((a, b) => b[0].localeCompare(a[0])).map(([day, d]) => `<tr><td>${day}<td>${d.visits}<td>${d.players}<td>${d.tapped ?? '–'}<td>${d.fresh ?? '–'}<td><b>${day === stats.today ? 'tomorrow' : d.tapped ? `${d.back || 0} (${Math.round((d.back || 0) / d.tapped * 100)}%)` : '–'}</b><td>${d.battles}<td>${d.most}`).join('')
  return `<!doctype html><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Bharat Battle numbers</title><style>body{font:16px system-ui;margin:24px}td,th{padding:6px 14px 6px 0;text-align:right}td:first-child,th:first-child{text-align:left}</style><h1>Bharat Battle numbers</h1><p>${online()} online now</p><table><tr><th>Day<th>Page views<th>Joined<th>Tapped a tile<th>First time<th>Came back next day<th>Battles started<th>Most at once${rows}</table><p>“Came back next day” is how many of that day’s tappers tapped again the day after. Aim for 20% or more. Days follow India time.</p>`
}
const online = () => [...rooms.values()].reduce((n, r) => n + r.game.people().reduce((a, b) => a + b), 0)

const server = http.createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
    let url; try { url = new URL(req.url, 'http://x') } catch { return res.writeHead(400).end() }
    if (url.pathname === '/health') return res.end('ok')
    if (url.pathname === '/robots.txt') return res.writeHead(200, { 'content-type': 'text/plain' }).end('User-agent: *\nDisallow: /stats\n')
    if (url.pathname === '/stats' && process.env.STATS_KEY && right(url.searchParams.get('key'))) return res.writeHead(200, { 'content-type': TYPES.html, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }).end(report())
    const name = Object.hasOwn(FILES, url.pathname) ? FILES[url.pathname] : null
    if (!name) return res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found')
    const f = await fileFor(name), zip = /\bgzip\b/.test(req.headers['accept-encoding'] || ''), head = { ...SAFE, 'content-type': TYPES[name.split('.').pop()], vary: 'accept-encoding' }
    if (name === 'index.html') {
      if (req.method === 'GET' && !robots.test(req.headers['user-agent'] || 'bot')) today().visits++
      const body = Buffer.from(page(f.body.toString(), url, req))
      return res.writeHead(200, { ...head, 'cache-control': 'no-cache', ...(zip && { 'content-encoding': 'gzip' }) }).end(zip ? gzipSync(body) : body)
    }
    head.etag = f.tag; head['cache-control'] = name.endsWith('.png') ? 'public, max-age=86400' : 'no-cache'
    if (req.headers['if-none-match'] === f.tag) return res.writeHead(304, head).end()
    if (zip && f.zipped) return res.writeHead(200, { ...head, 'content-encoding': 'gzip' }).end(f.zipped)
    res.writeHead(200, head).end(f.body)
  } catch (e) { console.error('Could not answer a page request:', e.message); if (!res.headersSent) res.writeHead(500); res.end() }
})
server.headersTimeout = 15000; server.requestTimeout = 20000

// Messages to the browser: text for people, scores and energy; bytes for tiles.
// First byte 1 = the whole board (owner, health for every tile). 2 = changes (tile number in two bytes, owner, health).
const wss = new WebSocketServer({ server, path: '/live', maxPayload: 256, verifyClient: ({ req }) => {
  // Only this site's own page may connect, so other sites cannot use the server.
  try { const { host } = new URL(req.headers.origin); return host === req.headers.host || (PUBLIC_URL && host === new URL(PUBLIC_URL).host) } catch { return false }
} })
const perIp = new Map()
const send = (ws, o) => ws.readyState === 1 && ws.send(JSON.stringify(o))
const whole = ({ owner, hp }) => {
  const b = Buffer.alloc(1 + owner.length * 2); b[0] = 1
  for (let i = 0; i < owner.length; i++) { b[1 + i * 2] = owner[i]; b[2 + i * 2] = hp[i] }
  return b
}
const me = (g, p, now) => { g.refill(p, now); return { n: p.n, name: p.name, title: p.title, team: p.team, energy: p.energy, next: p.at - now, ms: p.ms, taps: p.taps, won: p.won, charge: p.charge } }
const status = ({ key, game: g, pause }, now) => JSON.stringify({ t: 'status', room: key, round: g.round, left: Math.max(0, g.ends - now), winner: g.winner,
  ...(g.dayMs && { war: { day: g.day(), night: Math.max(0, g.nightAt - now), season: g.season, last: g.last, slow: g.slow } }), scores: g.scores(), boost: g.boost, rush: g.rush, king: g.kingCard(), ...(g.winner !== null && { next: Math.max(0, g.ends + pause - now), ready: ready(g) }), gifts: [...g.gifts].map(([i, v]) => [i, v.kind, Math.ceil((v.until - now) / 1000)]), people: g.people(), bots: g.bots.map(b => b.length) })
// Nicknames are shown to everyone in the battle, so links, phone numbers and the worst words are refused.
const RUDE = /fuck|bitch|cunt|nigg(a|er)|faggot|madarchod|b(eh|h)enchod|chutiya|bhosd|hitler|porn/, RUDE_WORDS = /^(shit|rape|rapist|sex|sexy|gand|gaand|lund|lauda|randi|harami|nazi|dick|cock|pussy|slut|whore|bot)$/
function nickname(v) {
  if (typeof v !== 'string') return null
  const s = v.normalize('NFKC').replace(/\s+/g, ' ').trim()
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} '_-]{1,15}$/u.test(s) || /\p{M}{4}/u.test(s) || (s.match(/\p{N}/gu) || []).length > 4) return null
  const plain = s.toLowerCase().replace(/[013457@$]/g, k => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' })[k] || k)
  return RUDE.test(plain.replace(/[^\p{L}]/gu, '')) || plain.split(/[ '_-]+/).some(w => RUDE_WORDS.test(w)) ? null : s
}
// Who made the last moves, real people first: tile, player number (below zero for a bot), city, what they did, name.
const SHOWN = 4
function movesOf(g) {
  const list = [...g.moves.filter(m => !m.p.bot), ...g.moves.filter(m => m.p.bot)].slice(0, SHOWN); g.moves.length = 0
  return JSON.stringify({ t: 'moves', list: list.map(({ p, i, kind }) => [i, p.bot ? -p.n : p.n, p.team, kind, ...(p.name ? [p.name] : [])]) })
}
function toRoom(room, data) {
  for (const ws of room.sockets) {
    if (ws.readyState !== 1) continue
    // Someone on a very slow connection is dropped; their browser reconnects and gets a fresh board.
    if (ws.bufferedAmount > 1 << 20) ws.terminate(); else ws.send(data)
  }
}
function leave(ws) {
  if (ws.player) { ws.player.online--; ws.player = null }
  if (ws.room) { ws.room.sockets.delete(ws); if (!ws.room.sockets.size) ws.room.emptyAt = Date.now(); ws.room = null }
}
// Private rooms: friends gather with a link, each picks a city, and the battle uses the cities they brought.
const parties = new Map()
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function newParty() {
  let code; do code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (parties.has(code))
  const p = { code, host: null, members: new Set(), extra: [], room: null, emptyAt: Date.now() }
  parties.set(code, p); return p
}
// Cities people brought come first, then the ones the host added for the computer to defend.
const partyCities = p => [...new Set([...[...p.members].map(w => w.city).filter(Boolean), ...p.extra])].slice(0, MAX_CITIES)
const hostOf = p => { const here = [...p.members].filter(w => w.city); return here.find(w => w.id === p.host) || here[0] }
function tellOne(ws, now = Date.now()) {
  const p = ws.party, g = p.room?.game
  send(ws, { t: 'party', code: p.code, you: ws.city, host: hostOf(p) === ws, extra: p.extra, cities: partyCities(p).map(c => [c, [...p.members].filter(w => w.city === c).length]),
    ...(g && { playing: g.board.cities.map(c => c.id), left: g.winner === null ? Math.max(0, g.ends - now) : 0 }) })
}
const tell = p => { for (const ws of p.members) tellOne(ws) }
function leaveParty(ws) {
  const p = ws.party; if (!p) return
  p.members.delete(ws); ws.party = null; ws.city = null
  if (!p.members.size) p.emptyAt = Date.now()
  tell(p)
}
function begin(p) {
  const ids = partyCities(p), old = p.room
  if (old) { for (const ws of [...old.sockets]) leave(ws); rooms.delete(old.id) }
  const room = p.room = openRoom(battleKey(...ids), 'room:' + p.code); room.party = p; today().battles++
  room.game.botCities = new Set(p.extra.map(c => room.game.board.cities.findIndex(v => v.id === c) + 1))
  for (const ws of p.members) if (ids.includes(ws.city)) seat(ws, room, ws.city)
  tell(p)
}
// Puts someone into a battle and sends them the board.
function seat(ws, room, city) {
  const now = Date.now(), g = room.game, team = g.board.cities.findIndex(c => c.id === city) + 1
  leave(ws); enter(ws, room); ws.peek = null
  if (room.party) send(ws, { t: 'go', key: room.key, team: city })
  ws.player = g.player(ws.id, team, now); if (ws.nick) Object.assign(ws.player, ws.nick)
  if (g.winner !== null) ws.player.team = team // Between rounds anyone may change side.
  ws.player.online++
  const day = today(); if (!stats.ids.has(ws.id)) { stats.ids.add(ws.id); day.players++ }
  day.most = Math.max(day.most, online())
  g.seatBots(now)
  send(ws, { t: 'me', ...me(g, ws.player, now) }); show(ws, now)
}
function enter(ws, room) {
  if (ws.room !== room) { leave(ws); ws.room = room; room.sockets.add(ws) }
}
// The king of each city, sent when someone arrives and whenever it changes.
const kingsOf = r => JSON.stringify({ t: 'kings', room: r.key, list: r.game.kings() })
function show(ws, now) { ws.send(status(ws.room, now)); ws.send(kingsOf(ws.room)); ws.send(whole(ws.room.game)) }

// Battles with real people in them, busiest first, for the start screen.
const count = r => r.game.people().reduce((a, b) => a + b)
const busy = () => JSON.stringify({ t: 'live', rooms: [...rooms.values()].filter(r => r.duel && !r.party).map(r => ({ key: r.key, people: count(r) })).filter(r => r.people).sort((a, b) => b.people - a.people).slice(0, 4) })

// Tells someone on the start screen whether the battle they have picked is already running.
function peek(ws, now) {
  const r = ws.peek && rooms.get(ws.peek), n = r ? count(r) : 0
  if (!n && !ws.peeked) return
  ws.peeked = n > 0; send(ws, { t: 'peek', key: ws.peek, people: n, left: r && r.game.winner === null ? Math.max(0, r.game.ends - now) : 0 })
}

wss.on('connection', (ws, req) => {
  if (wss.clients.size > MAX_SOCKETS) return ws.close(1013, 'full')
  const ip = IP_HEADER && String(req.headers[IP_HEADER] || '')
  if (ip) {
    if ((perIp.get(ip) || 0) >= MAX_PER_IP) return ws.close(1013, 'full')
    perIp.set(ip, (perIp.get(ip) || 0) + 1)
    ws.on('close', () => { const n = perIp.get(ip) - 1; n ? perIp.set(ip, n) : perIp.delete(ip) })
  }
  ws.alive = true; ws.allow = 20; ws.joins = 6; ws.id = null; ws.room = null; ws.player = null; ws.peek = null; ws.peeked = false; ws.party = null; ws.city = null
  ws.on('pong', () => { ws.alive = true })
  ws.on('error', () => {})
  ws.on('close', () => { leave(ws); leaveParty(ws) })
  ws.on('message', (raw, binary) => {
    if (binary || --ws.allow < 0) return
    let m; try { m = JSON.parse(raw) } catch { return }
    if (!m || typeof m !== 'object') return
    const now = Date.now()
    if ((m.t === 'tap' || m.t === 'blast') && ws.player) {
      const g = ws.room.game, why = m.t === 'tap' ? g.tap(ws.player, m.i, now) : g.blast(ws.player, m.i)
      if (!why && ws.playedOn !== stats.today) { played(ws.id); ws.playedOn = stats.today }
      send(ws, { t: 'me', ...me(g, ws.player, now), why, i: m.i })
    } else if (m.t === 'name' && ws.player) {
      // An empty name gives up the crown.
      const name = m.name === '' ? '' : nickname(m.name)
      if (name === null || now - (ws.namedAt || 0) < 1000) return send(ws, { t: 'name', why: name === null ? 'bad' : 'slow' })
      ws.namedAt = now; ws.nick = { name, title: TITLES[m.title] ? +m.title : 0 }; Object.assign(ws.player, ws.nick)
      send(ws, { t: 'name', ...ws.nick }); send(ws, { t: 'me', ...me(ws.room.game, ws.player, now) }); toRoom(ws.room, status(ws.room, now))
    } else if (m.t === 'cheer' && ws.player && CHEERS > m.n && m.n >= 0 && Number.isInteger(m.n)) {
      // One cheer a second for each person, and at most eight a second in a battle.
      const room = ws.room
      if (now - (ws.cheered || 0) < 1000 || room.cheers >= 8) return
      ws.cheered = now; room.cheers++
      toRoom(room, JSON.stringify({ t: 'cheer', team: ws.player.team, n: m.n }))
    } else if (m.t === 'watch') {
      // The start screen: look at the All India battle, or at nothing while a one-on-one is being set up.
      leave(ws); leaveParty(ws)
      if (m.room === ALL) { enter(ws, main); show(ws, now) }
      ws.send(busy()); ws.send(rank())
    } else if (m.t === 'peek' && !ws.player) {
      ws.peek = typeof m.key === 'string' && citiesIn(m.key) ? m.key : null; ws.peeked = true; peek(ws, now)
    } else if (m.t === 'again' && ws.player && ws.room.duel && ws.room.game.winner !== null) {
      ws.player.again = true; toRoom(ws.room, status(ws.room, now))
    } else if (m.t === 'join' && typeof m.id === 'string' && /^[\w-]{12,40}$/.test(m.id)) {
      const ids = typeof m.room === 'string' ? citiesIn(m.room) : null, team = ids ? ids.indexOf(m.team) + 1 : 0
      if (!team) return send(ws, { t: 'no', why: 'unknown' })
      // One player for each connection, and a limit on hopping, so nobody gets fresh energy by joining again and again.
      if ((ws.id ??= m.id) !== m.id) return
      if (--ws.joins < 0) return send(ws, { t: 'no', why: 'slow' })
      if (!rooms.has(m.room) && rooms.size > MAX_DUELS) return send(ws, { t: 'no', why: 'busy' })
      if (!rooms.has(m.room)) today().battles++
      leaveParty(ws); seat(ws, rooms.get(m.room) || openRoom(m.room), m.team)
    } else if (m.t === 'open' && typeof m.id === 'string' && /^[\w-]{12,40}$/.test(m.id) && CITIES.has(m.city)) {
      if ((ws.id ??= m.id) !== m.id) return
      if (--ws.joins < 0) return send(ws, { t: 'no', why: 'slow' })
      if (parties.size >= MAX_ROOMS) return send(ws, { t: 'no', why: 'busy' })
      leave(ws); leaveParty(ws)
      const p = newParty(); p.host = m.id; ws.party = p; ws.city = m.city; p.members.add(ws)
      if (Array.isArray(m.extra)) p.extra = [...new Set(m.extra)].filter(c => CITIES.has(c) && c !== m.city).slice(0, MAX_CITIES - 1)
      tell(p)
    } else if (m.t === 'enter' && typeof m.id === 'string' && /^[\w-]{12,40}$/.test(m.id)) {
      // With no city yet, this only looks into the room.
      const p = parties.get(m.code), city = CITIES.has(m.city) ? m.city : null
      if ((ws.id ??= m.id) !== m.id) return
      if (!p) return send(ws, { t: 'party', gone: true })
      if (city && !partyCities(p).includes(city) && partyCities(p).length >= MAX_CITIES) {
        // A real person takes the place of a city the computer was defending.
        if (partyCities(p).some(c => p.extra.includes(c))) p.extra.pop()
        else if ([...p.members].filter(w => w.city === ws.city).length !== 1 || !ws.city) return send(ws, { t: 'party', full: true })
      }
      if (ws.party !== p) { leave(ws); leaveParty(ws); ws.party = p; p.members.add(ws) }
      if (city) { ws.city = city; p.extra = p.extra.filter(c => c !== city) }
      if (city && !ws.player && p.room?.game.board.cities.some(c => c.id === city)) seat(ws, p.room, city)
      tell(p)
    } else if (m.t === 'extra' && ws.party && hostOf(ws.party) === ws && CITIES.has(m.city)) {
      const p = ws.party
      if (p.extra.includes(m.city)) p.extra = p.extra.filter(c => c !== m.city)
      else if (partyCities(p).length < MAX_CITIES && !partyCities(p).includes(m.city)) p.extra.push(m.city)
      tell(p)
    } else if (m.t === 'begin' && ws.party && !ws.party.room && hostOf(ws.party) === ws && partyCities(ws.party).length > 1) {
      if (rooms.size > MAX_DUELS) return send(ws, { t: 'no', why: 'busy' })
      begin(ws.party)
    }
  })
})

setInterval(() => {
  const now = Date.now()
  for (const room of rooms.values()) {
    const g = room.game
    g.runBots(now)
    for (const v of g.taken) toRoom(room, JSON.stringify({ t: 'gift', ...v }))
    g.taken.length = 0
    for (const { i, p } of g.falls) toRoom(room, JSON.stringify({ t: 'fort', i, team: p.team, n: p.bot ? -p.n : p.n, name: p.name }))
    g.falls.length = 0
    // Sent before the tiles, so the screen knows who changed them.
    if (g.moves.length) { if (room.sockets.size) toRoom(room, movesOf(g)); else g.moves.length = 0 }
    if (!g.changed.size) continue
    const b = Buffer.alloc(1 + g.changed.size * 4); b[0] = 2
    let n = 1
    for (const i of g.changed) { b.writeUInt16BE(i, n); b[n + 2] = g.owner[i]; b[n + 3] = g.hp[i]; n += 4 }
    g.changed.clear(); toRoom(room, b)
  }
}, 100)

setInterval(() => {
  const now = Date.now(), live = busy()
  const news = now % 10000 < 1000 && rank() !== rankSent
  if (news) rankSent = ranking
  for (const ws of wss.clients) { ws.allow = 20; if (ws.readyState === 1 && !ws.player) { ws.send(live); peek(ws, now); if (news) ws.send(ranking) } }
  for (const p of parties.values()) {
    // A link stays good for two hours after everyone has left.
    if (!p.members.size && !p.room && now - p.emptyAt > 7200000) parties.delete(p.code)
    else if (p.room) for (const ws of p.members) if (!ws.player) tellOne(ws, now)
  }
  for (const room of rooms.values()) {
    const g = room.game; room.cheers = 0
    if (room.duel && !room.sockets.size && now - room.emptyAt > 30000) { rooms.delete(room.id); if (room.party) { room.party.room = null; tell(room.party) } continue }
    if (g.dayMs && g.winner === null && now >= g.nightAt) night(room, now)
    if (g.winner === null && now >= g.ends) finish(room)
    else if (g.winner !== null) {
      // The next round starts by itself, or sooner once everyone has pressed Play again.
      const [yes, all] = ready(g)
      if (now >= g.ends + room.pause || (all && yes === all)) nextRound(room, now)
    }
    g.seatBots(now)
    g.dropGifts(now)
    const changed = g.balance(now)
    if (changed.length) for (const ws of room.sockets) if (ws.player && changed.includes(ws.player.team)) send(ws, { t: 'me', ...me(g, ws.player, now) })
    toRoom(room, status(room, now))
    const kings = kingsOf(room); if (kings !== room.kings) { room.kings = kings; toRoom(room, kings) }
  }
}, 1000)

setInterval(() => tally(main.game), 20000)
setInterval(() => { for (const ws of wss.clients) ws.joins = Math.min(6, ws.joins + 1) }, 5000)
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping() } } }, 25000)

const file = DATA + '/game.json'
let saving = false
async function save() {
  if (saving) return
  saving = true
  try { await mkdir(DATA, { recursive: true }); await writeFile(file + '.new', JSON.stringify(main.game.save())); await rename(file + '.new', file)
    today(); await writeFile(DATA + '/stats.json.new', JSON.stringify({ days: stats.days, today: stats.today, ids: [...stats.ids], people: [...stats.people] })); await rename(DATA + '/stats.json.new', DATA + '/stats.json') }
  catch (e) { console.error('Could not save the game:', e.message) }
  saving = false
}
try { if (!main.game.load(JSON.parse(await readFile(file, 'utf8')))) console.log('The board changed, so a new round starts') }
catch (e) { if (e.code !== 'ENOENT') console.error('Could not load the saved game:', e.message) }
try { const s = JSON.parse(await readFile(DATA + '/stats.json', 'utf8')); stats.days = s.days; stats.today = s.today; stats.ids = new Set(s.ids); stats.people = new Map(s.people || []) }
catch (e) { if (e.code !== 'ENOENT') console.error('Could not load the visit counts:', e.message) }
// The day's numbers also go to the log, in case the host has no lasting disk.
setInterval(() => console.log('Today', JSON.stringify(today()), 'online now', online()), 3600000)
main.game.seatBots(Date.now())
setInterval(save, 10000)
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await save(); process.exit(0) })
server.listen(PORT, () => console.log('Bharat Battle: http://localhost:' + PORT))
