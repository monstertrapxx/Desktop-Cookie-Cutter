const test = require('node:test')
const assert = require('node:assert/strict')
const {mask, cut} = require('./capture')
const {createCanvas, loadImage} = require('@napi-rs/canvas')
const fs = require('node:fs')
// the project is CommonJS, its browser modules are ES modules: load them through data URLs (following their imports)
const esm = file => {
  const source = fs.readFileSync(require.resolve(file), 'utf8').replace(/from '\.\/([\w-]+)\.js'/g, (_, name) =>
    `from 'data:text/javascript;base64,${Buffer.from(fs.readFileSync(require.resolve('./' + name + '.js'))).toString('base64')}'`)
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
}

// ---- capture -------------------------------------------------------------------------------------------
const state = {item: {points: [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]}, x: 0, y: 50, size: 40, angle: 0}
const displays = [-100, 0].map((x, i) => ({bounds: {x, y: 0, width: 100, height: 100}, scaleFactor: i + 1}))
const paint = d => {
  const n = 100 * d.scaleFactor, c = createCanvas(n, n), ctx = c.getContext('2d')
  ctx.fillStyle = d.bounds.x ? '#4286ff' : '#f78300'
  ctx.fillRect(0, 0, n, n)
  return c
}
async function result(s) {
  const png = await mask(s, displays, paint)
  const img = await loadImage(png)
  const ctx = createCanvas(img.width, img.height).getContext('2d')
  ctx.drawImage(img, 0, 0)
  return {width: img.width, pixel: (x, y) => [...ctx.getImageData(x, y, 1, 1).data]}
}
test('spans negative origin and 1x / 2x displays', async () => {
  const r = await result(state)
  assert.equal(r.width, 80)
  assert.deepEqual(r.pixel(39, 40), [66, 134, 255, 255])
  assert.deepEqual(r.pixel(40, 40), [247, 131, 0, 255])
})
test('rotation and transparent corners', async () => {
  const r = await result({...state, x: 50, angle: 45})
  assert.equal(r.width, 114)
  assert.equal(r.pixel(0, 0)[3], 0)
  assert.equal(r.pixel(57, 57)[3], 255)
})
test('offscreen region and native scale', async () => {
  const r = await result({...state, x: -99})
  assert.equal(r.width, 40)
  assert.equal(r.pixel(0, 20)[3], 0)
  assert.equal(r.pixel(20, 20)[3], 255)
  await assert.rejects(result({...state, x: 500}))
})
test('cut reports where the piece sits on the desktop, so the animation can put it back', async () => {
  const c = await cut({...state, x: 50, y: 50, angle: 0}, displays, paint)
  assert.equal(c.scale, 2)
  assert.equal(c.x, 30); assert.equal(c.y, 30)
  assert.equal(c.width, 40); assert.equal(c.height, 40)
})

// ---- the cut animation ----------------------------------------------------------------------------------
test('the cutter is pressed straight down from where it sits, then pulls out with the piece inside it', async () => {
  const {wind, strike, hold, release, rest, WIND, STRIKE, RELEASE, HOLD} = await esm('./stamp.js')
  const near = (a, b) => Math.abs(a - b) < 1e-6
  assert.ok(near(strike(0).cutter.lift, 0) && strike(0).cutter.alpha === 1, 'starts exactly at rest, visible: no lift beforehand')
  for (let t = 0; t <= 240; t += 4) assert.ok(strike(t).cutter.lift <= 1e-9, 'never rises before it goes down')
  for (let t = 0; t <= WIND; t += 2) assert.equal(wind(t).cutter.lift, 0, 'the blink-out never lifts either')
  assert.equal(strike(0, true).cutter.alpha, 0, 'after a blink it reappears in place')
  assert.ok(strike(240).sunk > .99 && strike(300).groove > .9 && strike(300).pit > .1, 'fully inserted, screen dented')
  assert.ok(!strike(300).piece.visible, 'the piece is still part of the screen while the cutter is going in')
  const end = strike(STRIKE)
  assert.ok(near(end.cutter.lift, HOLD) && end.piece.visible, 'ends hanging in the air')
  assert.ok(end.piece.lift >= HOLD && end.piece.lift < HOLD + .1, 'piece is carried at the cutter base, inside the walls')
  assert.ok(end.pit > .4, 'pit left behind')
  assert.ok(Math.abs(hold(1234).cutter.lift - HOLD) < .01, 'holds steady while the dialog is open')
  const saved = release(RELEASE, true), cancelled = release(RELEASE, false)
  for (const f of [saved, cancelled]) assert.ok(near(f.cutter.lift, 0) && f.pit < .01 && f.piece.alpha < .01)
  assert.ok(release(300, true).piece.lift > HOLD, 'saved piece floats away')
  assert.ok(release(300, false).piece.lift < HOLD, 'cancelled piece goes back down')
  assert.deepEqual(rest().cutter, {lift: 0, alpha: 1})
})

// ---- tracing images into cutters ------------------------------------------------------------------------
async function trace(...args) { return (await esm('./trace.js')).trace(...args) }
const disc = (w, h, cx, cy, r, m = new Uint8Array(w * h)) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot(x + .5 - cx, y + .5 - cy) <= r) m[y * w + x] = 1; return m }

test('a disc traces to a unit-wide circle', async () => {
  const {points, scale, center} = await trace(disc(200, 200, 100, 100, 60), 200, 200)
  assert.equal(points.length, 800)
  assert.ok(Math.abs(scale - 120) < 2 && Math.abs(center[0] - 100) < 1)
  for (const [x, y] of points) assert.ok(Math.abs(Math.hypot(x, y) - .5) < .012)
})
test('holes are filled and specks ignored: only the outside edge survives', async () => {
  const m = disc(240, 240, 120, 120, 80)
  const hole = disc(240, 240, 120, 120, 30)
  hole.forEach((v, i) => { if (v) m[i] = 0 })
  disc(240, 240, 12, 12, 6, m)                   // a stray speck in the corner
  const {points} = await trace(m, 240, 240)
  for (const [x, y] of points) assert.ok(Math.abs(Math.hypot(x, y) - .5) < .012)
})
test('a rectangle keeps its proportions and is centred', async () => {
  const w = 300, h = 200, m = new Uint8Array(w * h)
  for (let y = 40; y < 160; y++) for (let x = 20; x < 260; x++) m[y * w + x] = 1
  const {points} = await trace(m, w, h, {smoothing: 0})
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  assert.ok(Math.abs(Math.max(...xs) - .5) < .02 && Math.abs(Math.min(...xs) + .5) < .02)
  assert.ok(Math.abs(Math.max(...ys) - .25) < .02 && Math.abs(Math.min(...ys) + .25) < .02)
})
test('a diagonal staircase of pixels still closes into one outline', async () => {
  const w = 60, h = 60, m = new Uint8Array(w * h)
  for (let i = 10; i < 50; i++) for (let k = 0; k < 6; k++) m[i * w + i + k] = 1
  const {points} = await trace(m, w, h)
  assert.equal(points.length, 800)
})
test('an empty mask is refused', async () => {
  await assert.rejects(trace(new Uint8Array(100), 10, 10), /Nothing to cut out/)
})
