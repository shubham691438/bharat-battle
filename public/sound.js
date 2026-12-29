// Every sound is made here from simple tones, so there are no audio files to download.
let ctx = null, out = null, on = true
try { on = localStorage.getItem('bb-sound') !== 'off' } catch {}
export const isOn = () => on
export function toggle() {
  on = !on
  try { localStorage.setItem('bb-sound', on ? 'on' : 'off') } catch {}
  if (on) { wake(); play('strong') }
  return on
}
// Browsers allow sound only after a tap or key press.
export function wake() {
  if (!on) return
  if (!ctx) {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return
    ctx = new A(); const limit = ctx.createDynamicsCompressor(); out = ctx.createGain(); out.gain.value = .5; out.connect(limit); limit.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') ctx.resume()
}
addEventListener('pointerdown', wake); addEventListener('keydown', wake)
document.addEventListener('visibilitychange', () => { if (ctx) document.hidden ? ctx.suspend() : on && ctx.resume() })

function tone(from, to, len, { type = 'triangle', vol = .3, wait = 0 } = {}) {
  const t = ctx.currentTime + wait, o = ctx.createOscillator(), g = ctx.createGain()
  o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len)
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + len)
  o.connect(g); g.connect(out); o.start(t); o.stop(t + len + .02)
}
function noise(len, low, vol, wait = 0) {
  const t = ctx.currentTime + wait, b = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate), d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
  s.buffer = b; f.type = 'lowpass'; f.frequency.value = low; g.gain.value = vol; s.connect(f); f.connect(g); g.connect(out); s.start(t)
}
const scale = [262, 294, 330, 392, 440, 523, 587, 659, 784, 880, 1047]
const tune = (notes, gap, opt) => notes.forEach((n, i) => tone(n, n, .28, { ...opt, wait: i * gap }))
const sounds = {
  take: k => { const n = scale[Math.min(k, scale.length - 1)]; tone(n, n * 1.01, .2, { vol: .34 }); tone(n * 2, n * 2, .1, { type: 'sine', vol: .12 }) },
  hit: () => { noise(.09, 900, .5); tone(170, 90, .12, { type: 'square', vol: .12 }) },
  strong: () => tone(440, 560, .09, { type: 'sine', vol: .22 }),
  no: () => tone(150, 120, .14, { type: 'square', vol: .1 }),
  ready: () => tune([523, 784], .09, { vol: .25 }),
  blast: () => { noise(.55, 500, 1); tone(140, 38, .5, { type: 'sine', vol: .7 }) },
  fort: () => tune([392, 523, 659, 784], .09, { vol: .32 }),
  lost: () => tune([392, 330, 262], .11, { vol: .22 }),
  tick: () => tone(880, 880, .06, { type: 'sine', vol: .25 }),
  go: () => tune([392, 392, 587], .12, { vol: .3 }),
  win: () => { tune([523, 659, 784, 1047, 784, 1047], .13, { vol: .34 }); tune([262, 262, 392, 523], .195, { type: 'sine', vol: .25 }) },
  lose: () => tune([440, 392, 330], .2, { vol: .25 })
}
const at = {}
export function play(name, arg) {
  if (!on || !ctx || ctx.state !== 'running') return
  const now = performance.now(); if (now - (at[name] || 0) < 45) return
  at[name] = now; sounds[name](arg)
}
export const buzz = ms => { if (on) try { navigator.vibrate?.(ms) } catch {} }
