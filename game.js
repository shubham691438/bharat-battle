import { tiles, RULES, GIFTS, makeBoard } from './public/world.js'

export class Game {
  // With dayMs, the round is a war of seven days with medals every night. The real nights end at 9pm in India.
  constructor({ key = 'all', roundMs, seats, rand = Math.random, now = Date.now(), dayMs = 0 }) {
    Object.assign(this, { board: makeBoard(key), roundMs, seats, rand, dayMs, night: 0 })
    this.round = 0; this.rush = false
    // Short matches fill energy faster, so there is less waiting.
    this.refillMs = dayMs ? RULES.warRefillMs : this.board.picked ? RULES.duelRefillMs : RULES.refillMs
    this.players = new Map()
    // Every player and bot has a number, so the screen can show who made each move. moves waits here until the server sends it.
    this.nextN = 1; this.crown = 0; this.crowns = []; this.moves = []; this.falls = []
    this.bots = this.board.cities.map(() => [])
    this.goal = this.board.cities.map(() => ({ tile: 0, until: 0 }))
    this.start(now)
  }

  holdOf(i) { return this.board.fort.has(i) ? RULES.fortHold : RULES.hold }
  maxOf(i) { return this.board.fort.has(i) ? RULES.fortMax : RULES.max }

  start(now) {
    const { forts, bases, open } = this.board
    this.round++
    this.ends = this.dayMs ? this.nightAfter(now, true) : now + this.roundMs
    if (this.dayMs) { this.nightAt = this.nightAfter(now); this.season = this.board.cities.map(() => 0); this.night = (this.night || 0) + 1; this.last ??= null }
    this.winner = null; this.rush = false; this.crown = 0; this.crowns = []
    this.boost = this.board.cities.map(() => false); this.slow = this.board.cities.map(() => 1)
    this.owner = new Uint8Array(tiles.length)
    this.hp = new Uint8Array(tiles.length).fill(1)
    forts.forEach(i => { this.hp[i] = RULES.fortHold })
    bases.forEach((i, n) => {
      this.owner[i] = n + 1; this.hp[i] = RULES.max
      // A tile next to two home cities starts empty.
      for (const j of tiles[i].near) if (open[j] && !this.board.base.has(j) && !bases.some(b => b !== i && tiles[b].near.includes(j))) { this.owner[j] = n + 1; this.hp[j] = this.holdOf(j) }
    })
    this.home = this.scores()
    this.changed = new Set()
    this.gifts = new Map(); this.taken = []; this.nextGift = now + 4000
    this.goal.forEach(g => { g.until = 0 })
    for (const p of [...this.players.values(), ...this.bots.flat()]) Object.assign(p, { energy: RULES.energy, at: now, taps: 0, won: 0, counted: 0, charge: 0, ms: this.refillMs })
  }

  // The next 9pm in India (15:30 UTC), or the next one that is a Sunday.
  nightAfter(now, sunday) {
    const first = 55800000 % this.dayMs, n = Math.floor((now - first) / this.dayMs) + 1
    return first + (sunday ? n + (((3 - n) % 7) + 7) % 7 : n) * this.dayMs
  }
  // Which day of the war it is, 1 to 7.
  day() { return Math.max(1, 8 - Math.ceil((this.ends - this.nightAt) / this.dayMs + 1)) }

  // Every night the top three cities win medals and 3, 2 or 1 points for the week. Level cities share a place.
  award(now) {
    const s = this.scores(), medals = []
    // A city that has not grown since the start wins nothing.
    s.forEach((n, t) => { const place = 1 + s.filter(v => v > n).length; if (place <= 3 && n > this.home[t]) { this.season[t] += RULES.medals[place - 1]; medals.push([this.board.cities[t].id, place, n]) } })
    this.last = medals.length ? { n: this.night, round: this.round, day: this.day(), medals: medals.sort((a, b) => a[1] - b[1]), king: this.kingCard() } : null
    this.night++; this.nightAt = this.nightAfter(now)
    // The day's own counts start again, the crown is free, and people may change city.
    this.crown = 0; this.crowns = []
    for (const p of [...this.players.values(), ...this.bots.flat()]) Object.assign(p, { taps: 0, won: 0, counted: 0 })
  }

  player(id, team, now) {
    let p = this.players.get(id)
    // A city is for the whole round (or the whole day, in the war), so nobody can swap to the winning side.
    if (!p) this.players.set(id, p = { n: this.nextN++, team, energy: RULES.energy, at: now, taps: 0, won: 0, charge: 0, round: this.round, night: this.night, online: 0 })
    else if (p.round !== this.round || p.night !== this.night) Object.assign(p, { team, round: this.round, night: this.night })
    p.seen = now
    return p
  }

  // Twice as fast for a city far behind, twice as fast for everyone at the end, three times for both.
  // In the war, a city with more than its fair share of India slows down, so one keen player cannot take the whole map.
  speed(team) { return (1 + this.boost[team - 1] + this.rush) / this.slow[team - 1] }

  refill(p, now) {
    const old = p.ms || this.refillMs, ms = this.refillMs / this.speed(p.team), n = Math.floor((now - p.at) / old)
    if (n > 0) { p.energy = Math.min(RULES.energy, p.energy + n); p.at += n * old }
    if (p.energy >= RULES.energy) p.at = now
    // Keep the part already filled when the speed changes.
    if (ms !== old) p.at = now - (now - p.at) * ms / old
    p.ms = ms
    return p
  }

  // Returns null when the tap worked, or a short reason.
  tap(p, i, now) {
    p.seen = now
    // A gift on your own tile is free to pick up.
    if (this.winner === null && this.gifts.has(i) && this.owner[i] === p.team) { this.refill(p, now); this.collect(p, i); return null }
    const no = this.refuse(p, i); if (no) return no
    this.refill(p, now)
    if (p.energy < 1) return 'tired'
    p.energy--; p.taps++
    if (this.owner[i] === p.team) { this.hp[i]++; this.changed.add(i); this.note(p, i, 0) } else { this.hit(p, i, 1); this.note(p, i, this.owner[i] === p.team ? 2 : 1) }
    return null
  }

  // Taking 8 tiles charges a Blast: it hits a tile and everything around it that isn't yours.
  blast(p, i) {
    const no = this.refuse(p, i); if (no && no !== 'full' && no !== 'far') return no
    if (this.owner[i] === p.team) return 'own'
    // A Blast can jump one tile past the edge of your land, so all seven tiles can be new ones.
    if (no === 'far' && !tiles[i].near.some(j => this.board.open[j] && tiles[j].near.some(k => this.owner[k] === p.team))) return 'farblast'
    if (p.charge < RULES.blastAt) return 'charge'
    p.charge = 0; p.taps++
    for (const j of [i, ...tiles[i].near]) if (this.board.open[j] && !this.board.base.has(j) && this.owner[j] !== p.team) this.hit(p, j, RULES.blastHit, true)
    this.note(p, i, 3)
    return null
  }

  // Remembers who touched a tile: 0 made it stronger, 1 hit it, 2 took it, 3 used a Blast.
  note(p, i, kind) { if (this.moves.length < 200) this.moves.push({ p, i, kind }) }

  // The real person who has taken the most tiles wears the crown, with or without a nickname. Bots never can.
  // Someone has to pass the king, not just draw level.
  king() {
    let best = null
    for (const p of this.players.values()) if (p.won >= RULES.kingAt && (!best || p.won > best.won || (p.won === best.won && p.n === this.crown))) best = p
    this.crown = best ? best.n : 0
    return best
  }
  // Every city has its own king too, by the same rule among the people playing for it.
  kings() {
    const best = this.board.cities.map(() => null)
    for (const p of this.players.values()) { const t = p.team - 1, b = best[t]; if (p.won >= RULES.kingAt && (!b || p.won > b.won || (p.won === b.won && p.n === this.crowns[t]))) best[t] = p }
    this.crowns = best.map(p => p ? p.n : 0)
    return best.map(p => p && { n: p.n, name: p.name, title: p.title || 0, won: p.won })
  }
  kingCard() { const k = this.king(); return k && { n: k.n, name: k.name, title: k.title || 0, team: k.team, won: k.won } }

  hit(p, i, power, blast) {
    this.hp[i] = Math.max(0, this.hp[i] - power)
    if (!this.hp[i]) { this.owner[i] = p.team; this.hp[i] = this.holdOf(i); p.won++; if (!blast) p.charge = Math.min(RULES.blastAt, p.charge + 1); if (this.gifts.has(i)) this.collect(p, i)
      // Whoever lands the final hit on a fort gets full energy and a ready Blast.
      if (this.board.fort.has(i)) { p.energy = RULES.energy; p.charge = RULES.blastAt; if (this.falls.length < 20) this.falls.push({ i, p }) } }
    this.changed.add(i)
  }

  collect(p, i) {
    const { kind } = this.gifts.get(i)
    this.gifts.delete(i); this.taken.push({ i, kind, team: p.team })
    if (kind === 0) p.energy = RULES.energy
    else if (kind === 1) p.charge = RULES.blastAt
    else for (const j of tiles[i].near) if (this.board.open[j] && !this.owner[j] && !this.board.fort.has(j)) this.hit(p, j, 1, true)
  }

  // Gifts land on empty land first, then on tiles where two cities meet, never on a home city or fort.
  dropGifts(now) {
    for (const [i, g] of this.gifts) if (now >= g.until) this.gifts.delete(i)
    if (this.winner !== null || now < this.nextGift) return
    this.nextGift = now + RULES.giftEvery * (this.dayMs ? 3 : 1) * (.7 + this.rand() * .6)
    if (this.gifts.size >= 2 + Math.floor(this.board.cities.length / 3)) return
    let spot = -1, best = 0
    for (let k = 0; k < 60; k++) {
      const i = Math.floor(this.rand() * tiles.length)
      if (!this.board.open[i] || this.board.base.has(i) || this.board.fort.has(i) || this.gifts.has(i)) continue
      const near = tiles[i].near, reach = near.some(j => this.owner[j] && this.owner[j] !== this.owner[i])
      const v = (this.owner[i] ? 0 : 1) + (reach ? 2 : 0) + this.rand()
      if (v > best) { best = v; spot = i }
    }
    if (spot >= 0) this.gifts.set(spot, { kind: Math.floor(this.rand() * GIFTS.length), until: now + RULES.giftStays })
  }

  refuse(p, i) {
    if (this.winner !== null) return 'over'
    if (!Number.isInteger(i) || i < 0 || i >= tiles.length) return 'bad'
    if (!this.board.open[i]) return 'outside'
    const mine = this.owner[i] === p.team
    if (this.board.base.has(i)) return mine ? 'full' : 'base'
    if (mine && this.hp[i] >= this.maxOf(i)) return 'full'
    if (!mine && !tiles[i].near.some(j => this.owner[j] === p.team)) return 'far'
    return null
  }

  // A city with less than half the leader's score fills energy twice as fast until it reaches two thirds.
  // In the last 45 seconds everyone does. Returns the cities whose speed changed.
  balance(now) {
    const s = this.scores(), top = Math.max(...s), changed = []
    s.forEach((n, t) => {
      const want = this.winner === null && n < top * (this.boost[t] ? 2 / 3 : 1 / 2)
      if (want !== this.boost[t]) { this.boost[t] = want; changed.push(t + 1) }
    })
    if (this.dayMs) {
      const held = this.board.cities.map(() => 0); for (const o of this.owner) if (o) held[o - 1]++
      // In steps of a quarter, so it does not change with every tile.
      held.forEach((n, t) => { const slow = Math.max(1, Math.floor(n / tiles.length / RULES.warFair * 4) / 4) ** RULES.warSlow; if (slow !== this.slow[t]) { this.slow[t] = slow; if (!changed.includes(t + 1)) changed.push(t + 1) } })
    }
    // In the war that is the hour before 9pm.
    const rush = this.winner === null && (this.dayMs ? this.nightAt - now <= this.dayMs / 24 : this.roundMs > RULES.rushMs * 2 && this.ends - now <= RULES.rushMs)
    if (rush !== this.rush) { this.rush = rush; changed.splice(0, 99, ...s.map((_, t) => t + 1)) }
    if (changed.length) for (const p of [...this.players.values(), ...this.bots.flat()]) if (changed.includes(p.team)) this.refill(p, now)
    return changed
  }

  scores() {
    const s = this.board.cities.map(() => 0)
    for (let i = 0; i < tiles.length; i++) if (this.owner[i]) s[this.owner[i] - 1] += this.board.fort.has(i) ? RULES.fortPoints : 1
    return s
  }

  people() {
    const c = this.board.cities.map(() => 0)
    for (const p of this.players.values()) if (p.online) c[p.team - 1]++
    return c
  }

  // Bots follow exactly the same rules as people. They leave when real people are playing for two different cities, and come back when
  // only one city has anyone. Friends on the same side keep their bots, so they still have someone to fight.
  // Someone who has not tapped for five minutes does not count. Cities a host gave to the computer (botCities) keep their bots.
  seatBots(now) {
    const together = this.awake(now).filter(Boolean).length >= RULES.botsLeaveAt
    this.people().forEach((n, t) => {
      const want = together && !this.botCities?.has(t + 1) ? 0 : Math.max(0, this.seats - n), b = this.bots[t]
      while (b.length > want) b.pop()
      while (b.length < want) b.push({ bot: true, n: this.nextN++, team: t + 1, energy: Math.floor(this.rand() * RULES.energy), at: now, next: now + this.rand() * 4000, taps: 0, won: 0 })
    })
  }

  // Someone is playing: online, and joined or tapped in the last five minutes.
  awake(now) { const n = this.board.cities.map(() => 0); for (const p of this.players.values()) if (p.online && now - p.seen < RULES.warIdleMs) n[p.team - 1]++; return n }

  // The cities that fight back: every city touching one where people are playing, and the three nearest to it.
  rivals(playing) {
    const { bases } = this.board, hot = new Set()
    playing.forEach((n, t) => {
      if (!n) return
      const from = tiles[bases[t]]
      bases.map((b, k) => [k + 1, dist(tiles[b], from)]).filter(c => c[0] !== t + 1).sort((a, b) => a[1] - b[1]).slice(0, 3).forEach(c => hot.add(c[0]))
      for (let i = 0; i < tiles.length; i++) if (this.owner[i] === t + 1) for (const j of tiles[i].near) if (this.owner[j] && this.owner[j] !== t + 1) hot.add(this.owner[j])
    })
    return hot
  }

  runBots(now) {
    if (this.winner !== null) return
    // In the war, defenders stand still while no real person is playing, and start again one by one.
    if (this.dayMs) {
      const playing = this.awake(now), was = this.hot || new Set()
      if (!playing.some(Boolean)) { this.hot = null; for (const b of this.bots.flat()) b.next = now + this.rand() * RULES.warBotMs; return }
      if (now >= (this.hotAt || 0) || !this.hot || String(playing) !== this.playing) {
        this.hot = this.rivals(playing); this.hotAt = now + 5000; this.playing = String(playing)
        // Rivals join in within seconds, not at their next slow turn.
        for (const t of this.hot) if (!was.has(t)) for (const b of this.bots[t - 1]) b.next = Math.min(b.next, now + this.rand() * RULES.warFightMs)
      }
      this.nowPlaying = playing
    }
    for (const list of this.bots) for (const b of list) {
      if (now < b.next) continue
      b.next = now + (this.dayMs ? (.5 + this.rand()) * (this.hot.has(b.team) || this.nowPlaying[b.team - 1] ? RULES.warFightMs : RULES.warBotMs) : (800 + this.rand() * 7000) * RULES.botRest) / this.speed(b.team)
      if (this.refill(b, now).energy < 1) continue
      const i = this.dayMs ? this.defend(b.team, now, b.spot) : this.chooseFor(b.team, now, b.spot)
      if (i >= 0 && !this.tap(b, i, now)) b.spot = i
    }
  }

  // In the war, defenders near a city where people are playing repair, take empty land and attack that city.
  // They never attack a city with nobody playing, so what people win stays won while they are away.
  defend(team, now, spot) {
    const { open, base } = this.board, hurt = [], empty = [], prey = [], near = this.hot.has(team) || this.nowPlaying[team - 1] > 0
    for (let i = 0; i < tiles.length; i++) {
      if (this.owner[i] !== team) continue
      if (!base.has(i) && this.hp[i] < this.holdOf(i)) hurt.push(i)
      for (const j of tiles[i].near) if (open[j] && !base.has(j)) { const o = this.owner[j]; if (!o) empty.push(j); else if (o !== team && this.nowPlaying[o - 1]) prey.push(j) }
    }
    // A bot works its way along from the tile it touched last, so it does not jump around the map.
    const any = list => {
      if (spot === undefined) return list[Math.floor(this.rand() * list.length)]
      let best = -1, low = Infinity
      for (const i of list) { const cost = dist(tiles[i], tiles[spot]) + this.rand() * .5; if (cost < low) { low = cost; best = i } }
      return best
    }
    if (!near) return hurt.length ? any(hurt) : empty.length && this.rand() < RULES.warSettle ? any(empty) : -1
    // A city's defenders do not attack for it: that is the players' job. More players face more attackers, up to five times.
    const most = Math.min(5, Math.max(...this.nowPlaying)), attack = this.nowPlaying[team - 1] ? 0 : RULES.warAttack * most / this.hot.size
    if (prey.length && this.rand() < attack) { const low = Math.min(...prey.map(j => this.hp[j])); return any(prey.filter(j => this.hp[j] === low)) }
    if (hurt.length && this.rand() < RULES.warRepair) return any(hurt)
    return empty.length && this.rand() < RULES.warTake ? any(empty) : -1
  }

  chooseFor(team, now, spot) {
    const { open, base, bases, forts } = this.board, edge = new Set(), hurt = []
    for (let i = 0; i < tiles.length; i++) {
      if (this.owner[i] !== team) continue
      let front = false
      for (const j of tiles[i].near) if (open[j] && this.owner[j] !== team && !base.has(j)) { edge.add(j); front = true }
      if (front && !base.has(i) && this.hp[i] < this.holdOf(i)) hurt.push(i)
    }
    const close = spot === undefined ? hurt : hurt.filter(i => dist(tiles[i], tiles[spot]) < 1)
    if (close.length && this.rand() < 0.25) return close[Math.floor(this.rand() * close.length)]
    if (!edge.size) return -1
    const g = this.goal[team - 1], from = tiles[bases[team - 1]]
    if (now >= g.until || this.owner[g.tile] === team) {
      const open = forts.filter(i => this.owner[i] !== team).sort((a, b) => dist(tiles[a], from) - dist(tiles[b], from))
      const pool = [...edge]
      g.tile = open.length && this.rand() < 0.6 ? open[Math.floor(this.rand() * Math.min(3, open.length))] : pool[Math.floor(this.rand() * pool.length)]
      g.until = now + 20000 + this.rand() * 40000
    }
    let best = -1, low = Infinity
    for (const i of edge) {
      // Open land first, then enemy tiles that are nearly broken.
      const cost = dist(tiles[i], tiles[g.tile]) * 0.5 + this.hp[i] * 0.5 + (this.owner[i] ? 2 : 0) + this.rand() * 1.6 + (spot === undefined ? 0 : dist(tiles[i], tiles[spot]) * 1.8)
      if (cost < low) { low = cost; best = i }
    }
    return best
  }

  finish() {
    // 0 means a draw.
    const s = this.dayMs ? this.season : this.scores(), top = Math.max(...s)
    this.winner = s.filter(n => n === top).length > 1 ? 0 : s.indexOf(top) + 1
  }

  save() {
    return { board: this.board.sign, round: this.round, ends: this.ends, winner: this.winner, owner: [...this.owner], hp: [...this.hp],
      ...(this.dayMs && { dayMs: this.dayMs, season: this.season, night: this.night, nightAt: this.nightAt, last: this.last }), crown: this.crown, crowns: this.crowns,
      players: [...this.players].map(([id, { online, ...p }]) => [id, p]) }
  }
  load(s) {
    if (s.board !== this.board.sign || (s.dayMs || 0) !== this.dayMs) return false
    if (this.dayMs) Object.assign(this, { season: s.season, night: s.night, nightAt: s.nightAt, last: s.last })
    Object.assign(this, { round: s.round, ends: s.ends, winner: s.winner, owner: Uint8Array.from(s.owner), hp: Uint8Array.from(s.hp) })
    this.players = new Map(s.players.map(([id, p]) => [id, { ...p, n: p.n || this.nextN++, online: 0 }]))
    this.nextN = Math.max(this.nextN, ...[...this.players.values()].map(p => p.n + 1)); this.crown = s.crown || 0; this.crowns = s.crowns || []
    return true
  }
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
