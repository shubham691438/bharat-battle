import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'
import { makeBoard, tiles } from '../public/world.js'

const PORT = 3978, dir = mkdtempSync(join(tmpdir(), 'bb-stats-')), wait = ms => new Promise(r => setTimeout(r, ms))
const day = n => new Date(Date.now() + 19800000 - n * 864e5).toISOString().slice(0, 10)

test('the numbers page counts people who tap again the next day', async t => {
  // Yesterday four people tapped. One of today's three was among them, one was last here a week ago, one is new.
  writeFileSync(join(dir, 'stats.json'), JSON.stringify({ today: day(1), ids: [], days: { [day(1)]: { visits: 9, players: 4, battles: 0, most: 2, tapped: 4 } }, people: [['back-person-1', day(1)], ['week-person-2', day(7)], ['gone-person-9', day(90)]] }))
  const server = spawn(process.execPath, ['server.js'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, PORT, DATA_DIR: dir, STATS_KEY: 'test-only', BOT_SEATS: '0' } })
  t.after(() => { server.kill('SIGKILL'); rmSync(dir, { recursive: true, force: true }) })
  await new Promise(r => server.stdout.once('data', r))
  const B = makeBoard('all'); let n = 0
  for (const [id, taps] of [['back-person-1', 2], ['week-person-2', 1], ['new-person-33', 1], ['only-looks-44', 0], ['back-person-1', 1]]) {
    const ws = new WebSocket(`ws://localhost:${PORT}/live`, { origin: `http://localhost:${PORT}` }); await new Promise(r => ws.once('open', r))
    ws.send(JSON.stringify({ t: 'join', id, room: 'all', team: B.cities[n].id })); await wait(80)
    const own = tiles[B.bases[n]].near.find(j => B.open[j] && !B.base.has(j)); n++
    for (let k = 0; k < taps; k++) for (const i of tiles[own].near) ws.send(JSON.stringify({ t: 'tap', i }))
    await wait(120); ws.close()
  }
  const html = await (await fetch(`http://localhost:${PORT}/stats?key=test-only`)).text(), row = n => html.split('<tr>').find(r => r.startsWith('<td>' + day(n))).split('<td>').slice(2).map(s => s.replace(/<.*?>/g, ''))
  assert.deepEqual(row(0).slice(1, 5), ['4', '3', '1', 'tomorrow'], 'four joined, three tapped, one for the first time')
  assert.equal(row(1)[4], '1 (25%)')
  assert.equal((await fetch(`http://localhost:${PORT}/stats?key=wrong`)).status, 404)
})
