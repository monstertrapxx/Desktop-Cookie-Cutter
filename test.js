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

// ---- .cutter files and the folders they fill -----------------------------------------------------------------
const ring = (n = 120, r = .5) => Array.from({length: n}, (_, i) => [r * Math.cos(2 * Math.PI * i / n), r * Math.sin(2 * Math.PI * i / n)])
const sample = (name, key, r) => ({id: 'x', key, name, points: ring(120, r)})
test('a .cutter file round-trips a loose cutter and a pack, and is centred and unit sized when read back', async () => {
  const {build, stringify, parse} = await esm('./cutterfile.js')
  const text = stringify(build({name: 'Mine', cutters: [sample('Dot', 'aaaaaa', .5)], folders: [{name: 'Pack', cutters: [sample('Big', 'bbbbbb', 3), sample('Tiny', 'cccccc', .01)]}]}))
  const r = parse(text)
  assert.equal(r.cutters.length, 1); assert.equal(r.folders.length, 1); assert.equal(r.folders[0].cutters.length, 2)
  assert.equal(r.folders[0].name, 'Pack'); assert.equal(r.cutters[0].key, 'aaaaaa')
  for (const c of [...r.cutters, ...r.folders[0].cutters]) {
    const xs = c.points.map(p => p[0]), ys = c.points.map(p => p[1])
    assert.ok(Math.abs(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) - 1) < 1e-9)
    assert.ok(Math.abs(Math.max(...xs) + Math.min(...xs)) < 1e-9)
  }
})
test('a .cutter file from somewhere else is checked, not trusted', async () => {
  const {parse, build, stringify, FORMAT} = await esm('./cutterfile.js')
  assert.throws(() => parse('hello'), /not a cutter file/)
  assert.throws(() => parse('{"format":"something-else"}'), /not a Desktop Cookie Cutter file/)
  assert.throws(() => parse(JSON.stringify({format: FORMAT, version: 99, cutters: []})), /newer/)
  assert.throws(() => parse(JSON.stringify({format: FORMAT, version: 1, cutters: []})), /no cutters/)
  const good = JSON.parse(stringify(build({cutters: [sample('Ok', 'okokok', .5)]})))
  const bad = [{name: 'nan', pts: good.cutters[0].pts.map(() => 'x')}, {name: 'short', pts: [0, 0, 1, 1]}, {name: 'huge', pts: good.cutters[0].pts.map(v => v * 1e9)},
    {name: 'noise', pts: Array.from({length: 400}, (_, i) => (i % 2 ? 1 : -1) * (i % 7) * 3)}, null, 5]
  const r = parse(JSON.stringify({...good, cutters: [...good.cutters, ...bad]}))
  assert.equal(r.cutters.length, 1); assert.equal(r.skipped, bad.length)
  assert.throws(() => parse(JSON.stringify({...good, cutters: Array.from({length: 501}, () => good.cutters[0])})), /too many/)
  assert.equal(parse(JSON.stringify({...good, name: '<b>' + 'x'.repeat(80) + '</b>'})).name.includes('<'), false)
  assert.equal(parse(JSON.stringify({...good, cutters: [{...good.cutters[0], key: '../../etc'}]})).cutters[0].key.includes('/'), false)
})
test('cutters may share a name and are never nameless; folders stay unique; folders arrange, merge and tidy', async () => {
  const o = await esm('./organize.js')
  const lib = {fixed: [{id: 'heart', name: 'Heart'}], custom: ['A', 'B', 'C', 'D'].map((n, i) => ({id: 'c' + i, key: 'k' + i, name: n, points: []})), folders: []}
  assert.equal(o.renameCutter(lib, 'c0', '  Heart '), 'Heart')           // the same name as another cutter is allowed
  assert.equal(o.renameCutter(lib, 'c0', ''), 'Heart')
  assert.equal(o.renameCutter(lib, 'c1', 'Heart'), 'Heart')
  assert.equal(o.renameCutter(lib, 'c1', 'x'.repeat(60)).length, 28)
  const f = o.addFolder(lib, 'Pets'), g = o.addFolder(lib, 'pets')
  assert.equal(g.name, 'pets 2')
  assert.ok(o.place(lib, 'c2', {folder: f.id})); assert.ok(o.place(lib, 'c3', {folder: f.id, before: 'c2'}))
  assert.deepEqual(f.ids, ['c3', 'c2']); assert.deepEqual(o.loose(lib).map(c => c.id), ['c0', 'c1'])
  assert.ok(o.place(lib, 'c2', {folder: g.id})); assert.deepEqual(f.ids, ['c3']); assert.deepEqual(g.ids, ['c2'])     // moving takes it out of the old folder
  assert.ok(o.place(lib, 'c3', {before: 'c0'})); assert.deepEqual(lib.custom.map(c => c.id).slice(0, 2), ['c3', 'c0']); assert.deepEqual(f.ids, [])
  assert.equal(o.place(lib, 'nope', {folder: f.id}), false); assert.equal(o.place(lib, 'c0', {folder: 'nope'}), false)
  o.removeFolder(lib, g.id); assert.ok(lib.custom.some(c => c.id === 'c2') && o.loose(lib).some(c => c.id === 'c2'))
  o.removeCutter(lib, 'c1'); assert.ok(!lib.custom.some(c => c.id === 'c1'))
  lib.folders[0].ids = ['c3', 'ghost', 'c3']; o.tidy(lib); assert.deepEqual(lib.folders[0].ids, ['c3'])
})
test('importing the same pack twice adds it once, and fills an existing folder of the same name', async () => {
  const o = await esm('./organize.js')
  const lib = {fixed: [], custom: [], folders: []}
  const parsed = {name: 'P', cutters: [{key: 'k1', name: 'One', points: []}], folders: [{name: 'Zoo', cutters: [{key: 'k2', name: 'Cat', points: []}, {key: 'k3', name: 'Dog', points: []}]}]}
  const make = c => ({key: c.key, name: c.name, points: c.points})
  assert.deepEqual(o.merge(lib, parsed, make), {added: 3, had: 0, folders: 1})
  assert.deepEqual(o.merge(lib, parsed, make), {added: 0, had: 3, folders: 0})
  const more = {name: 'P2', cutters: [], folders: [{name: 'ZOO', cutters: [{key: 'k4', name: 'Cat', points: []}]}]}
  assert.deepEqual(o.merge(lib, more, make), {added: 1, had: 0, folders: 0})
  assert.equal(lib.folders.length, 1); assert.equal(lib.folders[0].ids.length, 3)
  assert.equal(new Set(lib.custom.map(c => c.id)).size, lib.custom.length, 'every cutter keeps its own id')
})

// An update installed by a copy that is itself running from the program folder (a downloaded update) must become a new
// program version recorded in current.json. Writing it over the running copy's own folder made the app fall back to the original install.
test('updating from a downloaded update installs a new program version', async () => {
  const http = require('node:http'), crypto = require('node:crypto'), os = require('node:os'), path = require('node:path'), fs = require('node:fs')
  const {zipSync, strToU8} = require('fflate')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-up-')), program = path.join(root, 'program'), running = path.join(program, '1.0.0')
  fs.mkdirSync(running, {recursive: true})
  fs.writeFileSync(path.join(running, 'package.json'), '{"name":"desktop-cookie-cutter","version":"1.0.0"}')
  fs.writeFileSync(path.join(program, 'current.json'), JSON.stringify({version: '1.0.0', tries: 0}))
  const zip = Buffer.from(zipSync({'main.js': strToU8('//new'), 'package.json': strToU8('{"name":"desktop-cookie-cutter","version":"1.1.0"}')}))
  const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519')
  const sha = crypto.createHash('sha256').update(zip).digest('hex')
  const sig = {version: '1.1.0', sha256: sha, sig: crypto.sign(null, Buffer.from('desktop-cookie-cutter-update\n1.1.0\n' + sha), privateKey).toString('base64')}
  const server = http.createServer((req, res) => {
    if (req.url === '/update.json') res.end(JSON.stringify({version: '1.1.0', zip: base + '/u.zip', sig: base + '/u.sig'}))
    else if (req.url === '/u.zip') res.end(zip)
    else res.end(JSON.stringify(sig))
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const base = 'http://127.0.0.1:' + server.address().port
  try {
    const up = require('./updater').create({appDir: running, currentVersion: '1.0.0', manifestUrl: base + '/update.json', packaged: false, overlayDir: program,
      allowHttp: true, publicKey: publicKey.export({type: 'spki', format: 'der'}).toString('base64')})
    await up.check()
    const state = await up.apply()
    assert.equal(state.status, 'ready', state.error)
    assert.equal(JSON.parse(fs.readFileSync(path.join(program, 'current.json'), 'utf8')).version, '1.1.0')
    assert.ok(fs.existsSync(path.join(program, '1.1.0', 'main.js')))
    assert.equal(JSON.parse(fs.readFileSync(path.join(running, 'package.json'), 'utf8')).version, '1.0.0')     // the running copy was not overwritten
  } finally { server.close(); fs.rmSync(root, {recursive: true, force: true}) }
})

test('the edge control moves a mask outwards and inwards', async () => {
  const {grow} = await esm('./trace.js')
  const w = 40, h = 40, mask = new Uint8Array(w * h)
  for (let y = 15; y < 25; y++) for (let x = 15; x < 25; x++) mask[y * w + x] = 1
  const box = m => { let x0 = w, x1 = -1, y0 = h, y1 = -1; m.forEach((v, i) => { if (v) { const x = i % w, y = (i - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) } }); return [x0, x1, y0, y1] }
  assert.equal(grow(mask, w, h, 0), mask)
  assert.deepEqual(box(grow(mask, w, h, 3)), [12, 27, 12, 27])
  assert.deepEqual(box(grow(mask, w, h, -3)), [18, 21, 18, 21])
  const round = grow(mask, w, h, 4)
  assert.equal(round[11 * w + 11], 0)                                  // a corner is rounded off, not squared
  assert.equal(round[20 * w + 11], 1)
})
