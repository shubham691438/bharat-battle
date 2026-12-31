import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'
import { Game } from '../game.js'
import { RULES, makeBoard, tiles } from '../public/world.js'

test('the crown goes to the person with the most tiles, never to a bot, and has to be passed, not matched', () => {
  const g = new Game({ roundMs: 60000, seats: 3, now: 0 }), a = g.player('a', 1, 0), b = g.player('b', 2, 0)
  g.seatBots(0); g.bots[0][0].won = 99; a.won = RULES.kingAt - 1
  assert.equal(g.king(), null, 'too few tiles'); a.won++; assert.equal(g.king(), a, 'a name is optional'); a.name = 'Asha'
  b.name = 'Bala'; b.won = a.won; assert.equal(g.king(), a); b.won++; assert.equal(g.king(), b)
  const c = g.player('c2', 2, 0); c.won = b.won; let k = g.kings(); assert.equal(k[0].name, 'Asha'); assert.equal(k[1].n, b.n); assert.equal(k[2], null)
  c.won++; assert.equal(g.kings()[1].n, c.n, 'each city has its own king'); c.won = 0; g.kings()
  const h = new Game({ roundMs: 60000, seats: 3, now: 0 }); assert.ok(h.load(JSON.parse(JSON.stringify(g.save())))); assert.equal(h.king().name, 'Bala'); assert.ok(h.player('c', 1, 0).n > b.n)
  g.start(1); assert.equal(g.king(), null, 'a new round has no king'); assert.ok(g.kings().every(x => !x))
})

test('the war remembers who wore the crown at 9pm, then frees it', () => {
  const g = new Game({ dayMs: 864e5, seats: 2, now: 0 }), a = g.player('a', 1, 0); Object.assign(a, { name: 'Asha', title: 1, won: 9 })
  tiles.forEach((_, i) => { if (g.board.open[i] && !g.owner[i] && i % 9 === 0) g.owner[i] = 1 })
  g.award(g.nightAt); assert.deepEqual(g.last.king, { n: a.n, name: 'Asha', title: 1, team: 1, won: 9 }); assert.equal(g.king(), null)
})

test('people see who moved, bots are marked, and bad nicknames are refused', async t => {
  const PORT = 3979, dir = mkdtempSync(join(tmpdir(), 'bb-king-')), wait = ms => new Promise(r => setTimeout(r, ms))
  const server = spawn(process.execPath, ['server.js'], { cwd: new URL('..', import.meta.url), env: { ...process.env, PORT, DATA_DIR: dir } })
  t.after(() => { server.kill('SIGKILL'); rmSync(dir, { recursive: true, force: true }) }); await new Promise(r => server.stdout.once('data', r))
  const key = 'delhi-vs-patna', B = makeBoard(key), person = async (id, team) => {
    const p = { moves: [], names: [], owner: [], ws: new WebSocket(`ws://localhost:${PORT}/live`, { origin: `http://localhost:${PORT}` }) }; p.say = o => p.ws.send(JSON.stringify(o))
    p.ws.on('message', (d, bin) => {
      if (bin) { if (d[0] === 1) for (let i = 0; i < tiles.length; i++) p.owner[i] = d[1 + i * 2]; else for (let k = 1; k < d.length; k += 4) p.owner[d.readUInt16BE(k)] = d[k + 2]; return }
      const m = JSON.parse(d); if (m.t === 'moves') p.moves.push(...m.list); else if (m.t === 'name') p.names.push(m); else p[m.t] = m })
    await new Promise(r => p.ws.once('open', r)); p.say({ t: 'join', id, room: key, team }); return p
  }
  const names = async n => { for (let k = 0; k < 100 && a.names.length < n; k++) await wait(50) }
  const a = await person('person-aaaa-1', 'delhi'); for (let k = 0; k < 80 && !a.moves.length; k++) await wait(50)
  assert.ok(a.moves.length && a.moves.every(m => m[1] < 0 && !m[4]), 'bots play with one person, and are marked as bots')
  const b = await person('person-bbbb-2', 'patna'); await wait(1300); b.moves.length = 0
  for (const name of ['x', 'http://a.co', '9876543210', 'F.u.c.k', 'fu ck', 'Sh1t', '<b>hi</b>', 'a'.repeat(17), null, {}, 'Chai Bot']) a.say({ t: 'name', name }); await names(11)
  assert.equal(a.names.length, 11); assert.ok(a.names.every(n => n.why === 'bad'), JSON.stringify(a.names))
  a.say({ t: 'name', name: ' आशा  Gandhi ', title: 1 }); await names(12); assert.deepEqual(a.names.at(-1), { t: 'name', name: 'आशा Gandhi', title: 1 })
  const team = B.cities.findIndex(c => c.id === 'delhi') + 1
  for (let k = 0; k < 60 && !(b.status.king); k++) { const i = tiles.findIndex((x, n) => B.open[n] && !a.owner[n] && !B.fort.has(n) && x.near.some(j => a.owner[j] === team)); if (i >= 0) a.say({ t: 'tap', i }); await wait(120) }
  await wait(1200)
  assert.equal(b.status.king.name, 'आशा Gandhi'); assert.equal(b.status.king.title, 1)
  assert.ok(b.moves.some(m => m[1] === a.me.n && m[3] === 2 && m[4] === 'आशा Gandhi'), 'the other person sees the move')
  assert.ok(b.moves.every(m => m[1] > 0), 'no bots while two people play'); assert.ok(b.kings.list.some(k => k?.name === 'आशा Gandhi'), 'the king of the city is sent')
  assert.ok(!JSON.stringify([b.moves, b.status]).includes('person-aaaa'), 'private codes are never shared')
  a.ws.close(); b.ws.close()
})

test('a Blast can jump one tile past your land and win seven tiles, but no further', () => {
  const g = new Game({ roundMs: 60000, seats: 0, now: 0 }), p = g.player('a', 1, 0), near = i => tiles[i].near, mine = i => g.owner[i] === 1, plain = i => g.board.open[i] && !g.owner[i] && !g.board.fort.has(i) && !g.board.base.has(i)
  const gap = tiles.findIndex((_, i) => near(i).length === 6 && [i, ...near(i)].every(plain) && !near(i).some(mine) && near(i).some(j => near(j).some(mine)))
  const far = tiles.findIndex((_, i) => plain(i) && !near(i).some(j => mine(j) || near(j).some(k => mine(k) || near(k).some(mine))))
  p.charge = RULES.blastAt; assert.equal(g.tap(p, gap, 0), 'far', 'an ordinary tap still cannot')
  assert.equal(g.blast(p, far), 'farblast'); assert.equal(p.charge, RULES.blastAt, 'a miss costs nothing')
  assert.equal(g.blast(p, gap), null); assert.equal([gap, ...near(gap)].filter(mine).length, 7)
})

test('whoever lands the final hit on a fort gets full energy and a Blast, and last week’s final winner is remembered', () => {
  const g = new Game({ roundMs: 60000, seats: 0, now: 0 }), p = g.player('a', 1, 0), i = g.board.forts[0]
  g.owner[tiles[i].near.find(j => g.board.open[j])] = 1; g.hp[i] = 2
  g.tap(p, i, 0); assert.equal(p.charge, 0); assert.equal(g.falls.length, 0)
  g.tap(p, i, 0); assert.equal(g.owner[i], 1); assert.equal(p.energy, RULES.energy); assert.equal(p.charge, RULES.blastAt); assert.deepEqual(g.falls, [{ i, p }])
  const w = new Game({ dayMs: 864e5, seats: 0, now: 0 }); tiles.forEach((_, k) => { if (!w.owner[k] && k % 9 === 0) w.owner[k] = 1 }); w.award(w.nightAt); const last = w.last
  w.start(w.ends); assert.equal(w.last, last); assert.equal(last.round, 1)
})

test('bots only touch tiles next to their land, and walk along it instead of jumping about', () => {
  for (const o of [{ key: 'delhi-vs-patna', roundMs: 180000, seats: 6 }, { dayMs: 864e5, seats: 8 }]) {
    let seed = 11; const g = new Game({ ...o, now: 0, rand: () => (seed = seed * 16807 % 2147483647) / 2147483647 }), p = g.player('a', 1, 0), tap = g.tap.bind(g), last = new Map(), hops = []; p.online = 1; g.seatBots(0)
    g.tap = (b, i, now) => {
      const ok = g.owner[i] === b.team || tiles[i].near.some(j => g.owner[j] === b.team), no = tap(b, i, now)
      if (!no) { assert.ok(ok, 'a bot reached too far'); if (last.has(b)) { const t = tiles[last.get(b)]; hops.push(Math.hypot(t.x - tiles[i].x, t.y - tiles[i].y) / .454) } last.set(b, i) }
      return no
    }
    for (let now = 0; now < 170000; now += 100) { p.seen = now; g.runBots(now) }
    hops.sort((a, b) => a - b); assert.ok(hops.length > 50); assert.ok(hops[hops.length >> 1] <= 2, 'usual step ' + hops[hops.length >> 1]); assert.ok(hops.filter(h => h > 4).length / hops.length < .15, 'too many long jumps')
  }
})

test('bots leave when real people play for two cities, stay for friends on one side, and come back', () => {
  for (const o of [{ key: 'delhi-vs-patna', roundMs: 180000, seats: 6 }, { dayMs: 864e5, seats: 8 }]) {
    const g = new Game({ ...o, now: 0 }), n = () => g.bots.flat().length, a = g.player('a', 1, 0), b = g.player('b', 2, 0)
    a.online = 1; g.seatBots(0); assert.equal(n(), g.board.cities.length * o.seats - 1)
    b.online = 1; g.seatBots(0); assert.equal(n(), 0); g.runBots(100)
    a.seen = 400000; g.seatBots(400000); assert.ok(n() > 0, 'someone who left the page open does not keep the bots away')
    b.seen = 400000; g.seatBots(400000); assert.equal(n(), 0); b.online = 0; g.seatBots(400000); assert.ok(n() > 0)
    const c = g.player('c', 1, 400000); c.online = 1; g.seatBots(400000); assert.ok(n() > 0, 'two friends on the same side keep the bots')
    b.online = 1; g.botCities = new Set([2]); g.seatBots(400000); assert.equal(g.bots[0].length, 0); assert.ok(g.bots[1].length > 0, 'a city given to the computer keeps its bots')
  }
})
