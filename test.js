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
const paint = (d, region) => {
  const c = createCanvas(Math.max(1, Math.round(region.width * d.scaleFactor)), Math.max(1, Math.round(region.height * d.scaleFactor))), ctx = c.getContext('2d')
  ctx.fillStyle = d.bounds.x ? '#4286ff' : '#f78300'
  ctx.fillRect(0, 0, c.width, c.height)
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
  assert.ok(end.piece.lift >= HOLD + .1 && end.piece.lift < HOLD + .17, 'piece is carried up near the rim, still inside the walls')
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
  assert.ok(points.length >= 400 && points.length <= 4200)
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
  assert.ok(points.length >= 400 && points.length <= 4200)
})
test('an empty mask is refused', async () => {
  await assert.rejects(trace(new Uint8Array(100), 10, 10), /Nothing to cut out/)
})

// ---- cutter outlines: whatever shape comes in (built-in, uploaded, saved earlier), what comes out is clean bent tin ----
const sharpShapes = {
  square: [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]],
  star: Array.from({length: 10}, (_, i) => { const a = i * Math.PI / 5, r = i % 2 ? .22 : .5; return [r * Math.sin(a), -r * Math.cos(a)] }),
  comb: [[-.5, -.2], [-.4, -.5], [-.3, -.2], [-.2, -.5], [-.1, -.2], [0, -.5], [.1, -.2], [.2, -.5], [.3, -.2], [.4, -.5], [.5, -.2], [.5, .3], [-.5, .3]]
}
const turning = p => p.map((b, i) => {
  const a = p[(i + p.length - 1) % p.length], c = p[(i + 1) % p.length]
  const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1]
  return Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2)
})
const crosses = p => {
  const n = p.length
  const hit = (a, b, c, d) => {
    const s = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])
    return s(a, b, c) * s(a, b, d) < 0 && s(c, d, a) * s(c, d, b) < 0
  }
  for (let i = 0; i < n; i += 2) for (let j = i + 3; j < n; j += 2) if (!(i === 0 && j >= n - 2) && hit(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return true
  return false
}
for (const [name, shape] of Object.entries(sharpShapes)) {
  test(`a sharp ${name} comes out as bent tin: unit size, centred, evenly spaced, no tight corners, no crossings`, async () => {
    const {soften, BEND} = await esm('./soften.js')
    const out = soften(shape.flatMap((p, i) => { const q = shape[(i + 1) % shape.length]; return Array.from({length: 60}, (_, k) => [p[0] + (q[0] - p[0]) * k / 60, p[1] + (q[1] - p[1]) * k / 60]) }))
    const xs = out.map(p => p[0]), ys = out.map(p => p[1])
    const width = Math.max(...xs) - Math.min(...xs), height = Math.max(...ys) - Math.min(...ys)
    assert.ok(Math.abs(Math.max(width, height) - 1) < 1e-3, 'longest side is 1')
    assert.ok(Math.abs(Math.max(...xs) + Math.min(...xs)) < 1e-3 && Math.abs(Math.max(...ys) + Math.min(...ys)) < 1e-3, 'centred')
    const gaps = out.map((p, i) => Math.hypot(out[(i + 1) % out.length][0] - p[0], out[(i + 1) % out.length][1] - p[1]))
    const mean = gaps.reduce((a, b) => a + b) / gaps.length
    assert.ok(Math.max(...gaps) < mean * 1.35 && Math.min(...gaps) > mean * .65, 'evenly spaced')
    const sign = Math.sign(turning(out).reduce((a, b) => a + b))
    const tightest = Math.max(...turning(out).map(t => Math.abs(t * sign > 0 ? t : t))) 
    const worstConvex = Math.max(...turning(out).map(t => t * sign)), worstConcave = Math.max(...turning(out).map(t => -t * sign))
    assert.ok(worstConvex < mean / BEND.convex * 1.35, 'no convex corner tighter than the bend radius')
    assert.ok(worstConcave < mean / BEND.concave * 1.35, 'no inside corner tighter than the bend radius')
    assert.ok(tightest > 0)
    assert.ok(!crosses(out), 'the outline never crosses itself')
    const again = soften(out)
    assert.ok(again.every((p, i) => Math.hypot(p[0] - out[i][0], p[1] - out[i][1]) < .004), 'softening twice changes nothing')
  })
}
