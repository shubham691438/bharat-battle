import test from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../game.js'
import { tiles, RULES, CITIES, makeBoard, battleKey, citiesIn, closest, GIFTS, steps } from '../public/world.js'
const { bases, forts, base, cities, fort } = makeBoard('all')

let seed = 7
const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
const make = (o = {}) => new Game({ roundMs: 60000, seats: 5, rand, now: 0, ...o })

test('the board is one connected piece with separate bases and forts', () => {
  const seen = new Set([0]), todo = [0]
  while (todo.length) for (const j of tiles[todo.pop()].near) if (!seen.has(j)) { seen.add(j); todo.push(j) }
  assert.equal(seen.size, tiles.length)
  assert.equal(new Set([...bases, ...forts]).size, cities.length + forts.length)
  for (const [i, t] of tiles.entries()) for (const j of t.near) assert.ok(tiles[j].near.includes(i))
  for (const a of bases) for (const b of bases) if (a !== b) assert.ok(Math.hypot(tiles[a].x - tiles[b].x, tiles[a].y - tiles[b].y) > 1.6)
})

test('an empty tile takes one tap and an enemy tile takes three', () => {
  const g = make(), p = g.player('a', 1, 0)
  const i = tiles.findIndex((t, n) => !g.owner[n] && !fort.has(n) && t.near.some(j => g.owner[j] === 1))
  assert.equal(g.tap(p, i, 0), null)
  assert.equal(g.owner[i], 1); assert.equal(g.hp[i], 3)
  g.owner[i] = 2
  g.tap(p, i, 0); g.tap(p, i, 0); assert.equal(g.owner[i], 2)
  g.tap(p, i, 0); assert.equal(g.owner[i], 1)
  assert.equal(p.energy, RULES.energy - 4)
})

test('far tiles, bases and full tiles are refused and cost nothing', () => {
  const g = make(), p = g.player('a', 1, 0)
  assert.equal(g.tap(p, forts[0], 0), 'far')
  assert.equal(g.tap(p, bases[0], 0), 'full')
  assert.equal(g.tap(p, bases[1], 0), 'base')
  for (const bad of [-1, 1.5, '3', null, 1e9]) assert.equal(g.tap(p, bad, 0), 'bad')
  assert.equal(p.energy, RULES.energy)
})

test('energy runs out, then comes back one at a time up to the limit', () => {
  const g = make(), p = g.player('a', 1, 0)
  let used = 0
  for (const j of tiles[bases[0]].near) while (g.hp[j] < RULES.max && used < 10) { g.tap(p, j, 0); used++ }
  const j = tiles[bases[0]].near.find(k => g.hp[k] < RULES.max)
  assert.equal(g.tap(p, j, RULES.refillMs - 1), 'tired')
  assert.equal(g.tap(p, j, RULES.refillMs), null)
  assert.equal(g.refill(p, 1e6).energy, RULES.energy)
})

test('a player keeps the same city until the round ends', () => {
  const g = make()
  assert.equal(g.player('a', 1, 0).team, 1)
  assert.equal(g.player('a', 2, 0).team, 1)
  g.start(1)
  assert.equal(g.player('a', 2, 1).team, 2)
})

test('bots give up seats to people', () => {
  const g = make(), p = g.player('a', 3, 0)
  g.seatBots(0); assert.equal(g.bots[2].length, 5)
  p.online = 1; g.seatBots(0); assert.equal(g.bots[2].length, 4)
})

test('bots fill the board over a round, and no city is wiped out', () => {
  const g = make({ roundMs: 20 * 60000 })
  g.seatBots(0)
  for (let t = 0; t < 20 * 60000; t += 250) g.runBots(t)
  const s = g.scores(), empty = g.owner.filter(o => !o).length
  console.log('tiles', tiles.length, 'scores after 20 minutes', s.join(' '), 'empty', empty)
  assert.ok(Math.min(...s) > 5)
  assert.ok(empty < tiles.length * 0.1)
})

test('a saved game loads back the same', () => {
  const g = make(), h = make()
  g.tap(g.player('a', 1, 0), tiles[bases[0]].near[0], 0)
  assert.ok(h.load(JSON.parse(JSON.stringify(g.save()))))
  assert.deepEqual(h.save(), g.save())
})

test('a game saved on a different board is not loaded', () => {
  const g = make()
  assert.equal(g.load({ ...g.save(), board: 'old' }), false)
})

const ids = [...CITIES.keys()], pairs = ids.flatMap((a, i) => ids.slice(i + 1).map(b => battleKey(a, b)))
test('any two cities get a fair, connected battlefield', () => {
  const close = []
  let small = 9999, big = 0, few = 0
  for (const key of pairs) {
    const b = makeBoard(key), [p, q] = b.bases, seen = new Set([p]), todo = [p]
    if (steps(p)[q] < 2) { close.push(key); continue }
    while (todo.length) for (const j of tiles[todo.pop()].near) if (b.open[j] && !seen.has(j)) { seen.add(j); todo.push(j) }
    const n = b.open.reduce((x, y) => x + y)
    assert.equal(seen.size, n, key); assert.ok(seen.has(q), key)
    const from = steps(p), to = steps(q)
    for (const f of b.forts) { assert.ok(b.open[f]); assert.ok(Math.abs(from[f] - to[f]) <= 1, key) }
    small = Math.min(small, n); big = Math.max(big, n); if (b.forts.length < 2) few++
  }
  console.log('cities', ids.length, 'pairs', pairs.length, 'tiles', small, 'to', big, 'with under two forts', few, 'too close', close.join(' '))
  assert.equal(close.length, 0)
})

test('the same two cities share one battle, and bad names are refused', () => {
  assert.equal(battleKey('varanasi', 'delhi'), battleKey('delhi', 'varanasi'))
  for (const bad of ['delhi', 'varanasi-vs-delhi', 'delhi-vs-delhi', 'delhi-vs-atlantis', '__proto__-vs-delhi', '', null]) assert.equal(citiesIn(bad), null)
})

test('tiles outside a one-on-one battle cannot be tapped', () => {
  const g = make({ key: battleKey('jamshedpur', 'kolkata') }), p = g.player('a', 1, 0)
  assert.equal(g.tap(p, g.board.open.indexOf(0), 0), 'outside')
})

test('one-on-one battles between bots stay close, and level scores are a draw', () => {
  let left = 0, right = 0, worst = 1
  for (let k = 0; k < pairs.length; k += 53) {
    const g = make({ key: pairs[k], roundMs: 180000 }); g.seatBots(0)
    for (let t = 0; t < 180000; t += 250) { if (t % 1000 === 0) g.balance(t); g.runBots(t) }
    const [a, b] = g.scores(); a > b ? left++ : right++; worst = Math.min(worst, Math.min(a, b) / Math.max(a, b))
  }
  console.log('bot battles: first city won', left, 'second won', right, 'most one-sided ratio', worst.toFixed(2))
  assert.ok(left > 4 && right > 4)
  const g = make({ key: 'delhi-vs-varanasi' }); g.owner.fill(0); g.finish(); assert.equal(g.winner, 0)
})

test('battles with 3 to 6 cities are connected, and every city has a fort within reach', () => {
  let small = 9999, big = 0, few = 9
  for (let k = 0; k < 400; k++) {
    const want = 3 + k % 4, set = new Set(); while (set.size < want) set.add(ids[Math.floor(rand() * ids.length)])
    const b = makeBoard(battleKey(...set)), seen = new Set([b.bases[0]]), todo = [b.bases[0]]
    while (todo.length) for (const j of tiles[todo.pop()].near) if (b.open[j] && !seen.has(j)) { seen.add(j); todo.push(j) }
    const n = b.open.reduce((x, y) => x + y)
    assert.equal(seen.size, n, b.key); for (const i of b.bases) assert.ok(seen.has(i), b.key)
    assert.ok(new Set(b.fort.values()).size === b.forts.length)
    small = Math.min(small, n / want); big = Math.max(big, n); few = Math.min(few, b.forts.length)
  }
  console.log('mixed battles: fewest tiles each', Math.round(small), 'biggest', big, 'fewest forts', few)
  assert.equal(citiesIn(battleKey(...ids.slice(0, 7))), null)
})

test('a Blast needs 8 captures, hits a tile and its neighbours, and never your own or a home city', () => {
  const g = make({ key: 'delhi-vs-jaipur' }), p = g.player('a', 1, 0)
  const i = tiles.findIndex((t, n) => g.board.open[n] && !g.owner[n] && !g.board.base.has(n) && t.near.some(j => g.owner[j] === 1))
  assert.equal(g.blast(p, i), 'charge')
  p.charge = RULES.blastAt
  assert.equal(g.blast(p, g.board.bases[1]), 'base'); assert.equal(g.blast(p, 0), 'outside')
  const own = tiles[i].near.find(j => g.owner[j] === 1), hp = g.hp[own], energy = p.energy
  assert.equal(g.blast(p, i), null)
  assert.equal(g.owner[i], 1); assert.equal(p.charge, 0); assert.equal(p.energy, energy); assert.equal(g.hp[own], hp)
  for (const [n, b] of g.board.bases.entries()) assert.equal(g.owner[b], n + 1)
})

test('a city far behind fills energy twice as fast, and keeps what it had', () => {
  const g = make({ key: 'delhi-vs-jaipur' }), p = g.player('a', 1, 0)
  p.energy = 0; p.at = 0
  for (let i = 0, n = 0; n < 40; i++) if (g.board.open[i] && !g.owner[i] && !g.board.fort.has(i)) { g.owner[i] = 2; n++ }
  assert.deepEqual(g.balance(1500), [1]); assert.equal(p.energy, 0)
  assert.equal(g.refill(p, 1749).energy, 0); assert.equal(g.refill(p, 1750).energy, 1); assert.equal(g.refill(p, 2750).energy, 2)
  g.owner.forEach((o, i) => { if (o === 2 && !g.board.base.has(i)) g.owner[i] = 1 })
  assert.deepEqual(g.balance(2750), [1, 2]); assert.equal(g.refill(p, 4749).energy, 2); assert.equal(g.refill(p, 4750).energy, 3)
})

test('every city sits on the tile over its real place, and people are matched to their nearest city', () => {
  const far = [...CITIES.values()].map(c => { const t = tiles[c.tile]; return [Math.hypot(t.y - (22.5 - c.at[1]), (t.x - (c.at[0] - 82.5) * .92)) * 111, c.name] }).sort((a, b) => b[0] - a[0])
  console.log('city tile to real place: typical', Math.round(far[26][0]), 'km, most', Math.round(far[0][0]), 'km', far[0][1])
  assert.ok(far[0][0] < 40)
  assert.equal(closest([86.25, 22.77]).city.id, 'jamshedpur'); assert.equal(closest([77.64, 12.91]).city.id, 'bengaluru')
  assert.equal(closest([72.95, 19.2]).city.id, 'mumbai'); assert.equal(closest([77.36, 28.6]).city.id, 'delhi')
  assert.ok(closest([-0.12, 51.5]).km > 5000)
})

test('gifts land on fair tiles, expire, and work', () => {
  const g = make({ key: 'delhi-vs-jaipur' }), p = g.player('a', 1, 0), edge = () => tiles.findIndex((t, n) => g.board.open[n] && !g.owner[n] && !g.board.fort.has(n) && t.near.some(j => g.owner[j] === 1))
  let seen = 0
  for (let now = 0; now < 300000; now += 1000) { g.dropGifts(now); assert.ok(g.gifts.size <= 2); for (const i of g.gifts.keys()) { seen++; assert.ok(g.board.open[i] && !g.board.base.has(i) && !g.board.fort.has(i)) } }
  assert.ok(seen > 100); g.dropGifts(1e9); g.gifts.clear()
  let i = edge(); g.gifts.set(i, { kind: 0, until: 1e12 }); p.energy = 1; assert.equal(g.tap(p, i, p.at), null); assert.equal(p.energy, RULES.energy)
  i = edge(); g.gifts.set(i, { kind: 1, until: 1e12 }); g.tap(p, i, p.at); assert.equal(p.charge, RULES.blastAt)
  i = edge(); g.gifts.set(i, { kind: 2, until: 1e12 }); g.tap(p, i, p.at)
  for (const j of tiles[i].near) if (g.board.open[j] && !g.board.fort.has(j)) assert.ok(g.owner[j])
  const own = i, e = p.energy; g.hp[own] = RULES.max; g.gifts.set(own, { kind: 1, until: 1e12 }); assert.equal(g.tap(p, own, p.at), null); assert.equal(p.energy, e)
  assert.equal(g.gifts.size, 0); assert.equal(g.taken.length, 4)
})

test('energy fills twice as fast for everyone in the last 45 seconds, and three times for a city far behind', () => {
  const g = make({ key: 'delhi-vs-jaipur', roundMs: 180000 }), p = g.player('a', 1, 0), q = g.player('b', 2, 0)
  assert.deepEqual(g.balance(134999), []); assert.equal(g.rush, false)
  assert.deepEqual(g.balance(135000), [1, 2]); assert.equal(g.refill(p, 135000).ms, RULES.duelRefillMs / 2)
  assert.deepEqual(g.balance(136000), [])
  for (let i = 0, n = 0; n < 40; i++) if (g.board.open[i] && !g.owner[i] && !g.board.fort.has(i)) { g.owner[i] = 2; n++ }
  assert.deepEqual(g.balance(137000), [1]); assert.equal(p.ms, RULES.duelRefillMs / 3); assert.equal(q.ms, RULES.duelRefillMs / 2)
  g.start(180000); assert.equal(g.rush, false); assert.equal(p.ms, RULES.duelRefillMs)
})

const DAY = 864e5, ist = (d, h, m = 0) => Date.UTC(2026, 11, d, h - 5, m - 30) // December 2026, India time
test('the war gives medals at 9pm India time and ends on Sunday', () => {
  const g = make({ dayMs: DAY, now: ist(30, 2) }) // Wednesday, 2am
  assert.equal(g.nightAt, ist(30, 21)); assert.equal(g.ends, Date.UTC(2027, 0, 3, 15, 30)); assert.equal(new Date(g.ends).getUTCDay(), 0)
  assert.equal(g.day(), 3)
  g.balance(ist(30, 19, 59)); assert.equal(g.rush, false); g.balance(ist(30, 20, 1)); assert.equal(g.rush, true)
  g.owner.fill(0); [40, 30, 30, 20].forEach((n, t) => { for (let i = 0, k = 0; k < n; i++) if (!g.owner[i] && !fort.has(i)) { g.owner[i] = t + 1; k++ } })
  const p = g.player('a', 1, 0); p.won = 9
  assert.equal(g.player('a', 2, 0).team, 1, 'no swapping during the day')
  g.award(ist(30, 21))
  assert.deepEqual(g.season.slice(0, 4), [3, 2, 2, 0]); assert.deepEqual(g.last.medals.map(m => m[1]), [1, 2, 2]); assert.equal(g.last.day, 3)
  assert.equal(p.won, 0); assert.equal(g.nightAt, ist(31, 21)); assert.equal(g.day(), 4)
  assert.equal(g.player('a', 2, 0).team, 2, 'a new day, a new choice')
  const h = make({ dayMs: DAY, now: ist(31, 1) }); assert.ok(h.load(JSON.parse(JSON.stringify(g.save())))); assert.deepEqual(h.season, g.season); assert.equal(h.nightAt, g.nightAt)
  assert.equal(make().load(g.save()), false, 'a war is not loaded as a short round')
  g.finish(); assert.equal(g.winner, 1); g.start(g.ends + 60000); assert.deepEqual(new Set(g.season), new Set([0])); assert.equal(g.day(), 1); assert.equal(g.ends, Date.UTC(2027, 0, 10, 15, 30))
})

test('in the war, defenders move only while a real person is playing', () => {
  const g = make({ dayMs: DAY, now: ist(30, 2), seats: 8 }); let t = ist(30, 2); g.seatBots(t)
  const run = min => { const from = g.owner.slice(); for (const end = t + min * 60000; t < end; t += 1000) g.runBots(t); return g.owner.reduce((n, o, i) => n + (o !== from[i]), 0) }
  assert.equal(run(600), 0, 'nobody online for ten hours, nothing moves')
  g.award(t); assert.equal(g.last, null, 'and nobody wins a medal'); assert.ok(g.season.every(n => n === 0))
  const p = g.player('a', 1, t); p.online = 1
  assert.ok(run(5) > 0, 'a person arrives and they start')
  run(1); assert.equal(run(120), 0, 'an open page nobody touches does not keep them going')
  g.tap(p, 0, t); assert.ok(run(4) > 0, 'a tap wakes them')
  p.online = 0; assert.equal(run(60), 0, 'the person leaves and they stop')
})

test('in the war, a very big city fills energy slower, and a city match has no such rule', () => {
  const g = make({ dayMs: DAY, now: ist(30, 2) }), t = ist(30, 2), p = g.player('a', 1, t), q = g.player('b', 2, t)
  const give = n => { for (let i = 0, k = 0; k < n; i++) if (!g.board.base.has(i)) { g.owner[i] = 1; k++ } }
  give(Math.floor(tiles.length * .09)); g.balance(t); assert.equal(g.slow[0], 1)
  give(Math.floor(tiles.length * .21)); assert.ok(g.balance(t).includes(1), 'its players are told'); assert.equal(g.slow[0], 4); assert.equal(g.slow[1], 1)
  p.energy = q.energy = 0; p.at = q.at = t
  assert.equal(g.refill(p, t + 20000).energy, 1); assert.ok(g.refill(q, t + 20000).energy >= 4)
  g.owner.fill(0); assert.ok(g.balance(t + 20000).includes(1)); assert.equal(g.slow[0], 1)
  const d = make(); d.owner.fill(1); d.balance(0); assert.equal(d.slow[0], 1)
})

test('in the war, rivals fight cities with players in them and leave the others alone', () => {
  const g = make({ dayMs: DAY, now: ist(30, 2), seats: 8 }); let t = ist(30, 2)
  // A full map: every tile belongs to the nearest city.
  tiles.forEach((v, i) => { if (!g.owner[i]) { g.owner[i] = 1 + g.board.bases.reduce((a, b, n) => (tiles[b].x - v.x) ** 2 + (tiles[b].y - v.y) ** 2 < (tiles[g.board.bases[a]].x - v.x) ** 2 + (tiles[g.board.bases[a]].y - v.y) ** 2 ? n : a, 0); g.hp[i] = g.holdOf(i) } })
  const p = g.player('a', 9, t); p.online = 1; g.seatBots(t)
  const from = g.owner.slice(); for (const end = t + 280000; t < end; t += 250) g.runBots(t)
  const changed = [...g.owner].map((o, i) => [from[i], o]).filter(([a, b]) => a !== b)
  assert.ok(changed.length >= 4, 'the player feels it'); assert.ok(changed.every(([a]) => a === 9), 'only the city being played loses land'); assert.ok(changed.length < 60, 'but it is not a flood')
})
