import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'

const PORT = 3977, dir = mkdtempSync(join(tmpdir(), 'bb-room-')), wait = ms => new Promise(r => setTimeout(r, ms))
let server
test.before(async () => {
  server = spawn(process.execPath, ['server.js'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, PORT, DATA_DIR: dir, DUEL_MINUTES: '0.05' } })
  await new Promise(r => server.stdout.once('data', r))
})
test.after(() => { server.kill('SIGKILL'); rmSync(dir, { recursive: true, force: true }) })

async function person(id) {
  const ws = new WebSocket(`ws://localhost:${PORT}/live`, { origin: `http://localhost:${PORT}` }), last = {}, p = { ws, last, gos: [], say: o => ws.send(JSON.stringify({ id, ...o })) }
  ws.on('message', (d, bin) => { if (bin) return; const m = JSON.parse(d); last[m.t] = m; if (m.t === 'go') p.gos.push(m) })
  await new Promise(r => ws.once('open', r)); return p
}
const until = async (what, f) => { for (let k = 0; k < 100; k++) { if (f()) return; await wait(50) } assert.fail('waited too long for: ' + what) }

test('friends gather in a room with their own cities, and newcomers join the next round', async () => {
  const a = await person('person-aaaa-1'), b = await person('person-bbbb-2'), c = await person('person-cccc-3')
  a.say({ t: 'open', city: 'jamshedpur' }); await until('the room', () => a.last.party)
  const { code } = a.last.party
  assert.match(code, /^[A-Z2-9]{6}$/); assert.equal(a.last.party.host, true)
  a.say({ t: 'begin' }); await wait(150); assert.equal(a.gos.length, 0, 'one city cannot start')

  b.say({ t: 'enter', code }); await until('a look inside', () => b.last.party); assert.equal(b.last.party.you, null)
  assert.deepEqual(a.last.party.cities, [['jamshedpur', 1]], 'looking does not count as joining')
  b.say({ t: 'enter', code, city: 'patna' }); await until('patna', () => a.last.party.cities.length === 2)
  b.say({ t: 'begin' }); b.say({ t: 'extra', city: 'delhi' }); await wait(150)
  assert.equal(b.gos.length, 0, 'only the host starts'); assert.deepEqual(a.last.party.extra, [], 'only the host adds cities')

  a.say({ t: 'begin' }); await until('the start', () => a.gos.length && b.gos.length && a.last.status)
  assert.equal(a.gos[0].key, 'jamshedpur-vs-patna'); assert.equal(b.gos[0].team, 'patna'); await until('both counted', () => String(a.last.status.people) === '1,1')

  c.say({ t: 'enter', code, city: 'kochi' }); await until('kochi waiting', () => c.last.party?.playing)
  assert.equal(c.gos.length, 0)
  const outside = await person('person-dddd-4'); outside.say({ t: 'watch', room: null }); await until('the public list', () => outside.last.live)
  assert.deepEqual(outside.last.live.rooms, [], 'private rooms are not listed')

  await until('the end', () => typeof a.last.status.winner === 'number'); a.say({ t: 'again' }); b.say({ t: 'again' })
  await until('the next round with kochi', () => c.gos.length && a.gos.length === 2)
  assert.equal(c.gos[0].key, 'jamshedpur-vs-kochi-vs-patna'); assert.equal(a.gos[1].key, c.gos[0].key)

  a.ws.close(); await until('a new host', () => b.last.party.host)
  b.say({ t: 'watch', room: null }); await until('kochi hosting', () => c.last.party.host)
  for (const p of [b, c, outside]) p.ws.close()
})

test('six cities is the most, a person replaces a computer city, and unknown rooms are reported', async () => {
  const a = await person('person-eeee-5'), b = await person('person-ffff-6')
  a.say({ t: 'open', city: 'delhi', extra: ['mumbai', 'pune', 'goa', 'kochi', 'surat', 'agra', 'nowhere', 'delhi'] }); await until('the room', () => a.last.party)
  assert.equal(a.last.party.cities.length, 6)
  b.say({ t: 'enter', code: a.last.party.code, city: 'patna' }); await until('patna', () => a.last.party.cities.some(c => c[0] === 'patna'))
  assert.equal(a.last.party.cities.length, 6); assert.equal(a.last.party.extra.length, 4)
  b.say({ t: 'enter', code: 'ZZZZZZ' }); await until('gone', () => b.last.party.gone)
  for (const bad of [{ t: 'enter', code: null }, { t: 'enter', code: '__proto__' }, { t: 'extra', city: {} }, { t: 'open', city: 'atlantis' }]) b.say(bad)
  await wait(200); assert.equal(b.ws.readyState, 1); a.ws.close(); b.ws.close()
})
