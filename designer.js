// The cutter designer: turns a picture into a cutter outline.
// Load a PNG / JPG / WebP / GIF / SVG, pick how the shape is found, tidy it with the brush, add it to the library.
import {trace, grow} from './trace.js'
import {preview} from './metal.js'

const N = 512, PAD = 24
const $ = id => document.getElementById(id)

let image = null            // the picture, drawn into `work` (N x N, contained, transparent padding)
let rect = null             // where the picture sits inside the work canvas
let edits = new Uint8Array(N * N)   // 0 untouched, 1 painted in, 2 erased
let detected = new Uint8Array(N * N)
let result = null
let callbacks = {}
let name = ''
let timer = 0, preview3d = 0
const work = document.createElement('canvas'); work.width = work.height = N
const wg = work.getContext('2d', {willReadFrequently: true})

const opts = () => ({
  mode: $('dMode').value, sens: +$('dSens').value / 100, smooth: +$('dSmooth').value / 100, grow: +$('dGrow').value,
  largest: $('dLargest').checked, fill: true
})

// --- loading -----------------------------------------------------------------------------------------------

async function rasterise(file) {
  let url
  if (/svg/i.test(file.type) || /\.svg$/i.test(file.name)) {
    let text = await file.text()
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    const svg = doc.documentElement
    if (!svg || svg.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw Error('That SVG could not be read')
    if (!svg.getAttribute('width') || !svg.getAttribute('height') || /%/.test(svg.getAttribute('width') + svg.getAttribute('height'))) {
      const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number)
      const [w, h] = vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? [vb[2], vb[3]] : [512, 512]
      svg.setAttribute('width', w); svg.setAttribute('height', h)
    }
    url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], {type: 'image/svg+xml'}))
  } else url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally { setTimeout(() => URL.revokeObjectURL(url), 2000) }
}

export async function open(file, cb) {
  callbacks = cb
  image = await rasterise(file)
  name = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 28) || 'My cutter'
  $('dName').value = name
  const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height
  if (!iw || !ih) throw Error('That image is empty')
  const k = Math.min((N - 2 * PAD) / iw, (N - 2 * PAD) / ih)
  rect = {w: Math.round(iw * k), h: Math.round(ih * k)}
  rect.x = Math.round((N - rect.w) / 2); rect.y = Math.round((N - rect.h) / 2)
  wg.clearRect(0, 0, N, N)
  wg.imageSmoothingQuality = 'high'
  wg.drawImage(image, rect.x, rect.y, rect.w, rect.h)
  edits = new Uint8Array(N * N)
  $('dMode').value = 'auto'; $('dSens').value = 50; $('dSmooth').value = 25; $('dGrow').value = 0
  $('dLargest').checked = true
  $('designer').hidden = false
  callbacks.shown?.(true)
  detect()
  retrace()
}

export function close() {
  $('designer').hidden = true
  image = null; result = null
  callbacks.shown?.(false)
}

// --- finding the shape -------------------------------------------------------------------------------------

function detect() {
  const {mode, sens} = opts()
  const px = wg.getImageData(0, 0, N, N).data
  let m = mode
  if (m === 'auto') {
    let clear = 0
    for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) if (px[(y * N + x) * 4 + 3] < 250) clear++
    m = clear > .01 * rect.w * rect.h ? 'alpha' : 'background'
  }
  $('dModeUsed').textContent = mode === 'auto' ? ({alpha: 'transparency', background: 'background colour'})[m] : ''
  let bg = [255, 255, 255]
  if (m === 'background') {
    // the average of the four corners of the picture itself
    const acc = [0, 0, 0]; let n = 0
    for (const [cx, cy] of [[rect.x, rect.y], [rect.x + rect.w - 3, rect.y], [rect.x, rect.y + rect.h - 3], [rect.x + rect.w - 3, rect.y + rect.h - 3]])
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
        const i = ((cy + y) * N + cx + x) * 4, a = px[i + 3] / 255
        for (let c = 0; c < 3; c++) acc[c] += px[i + c] * a + 255 * (1 - a)
        n++
      }
    bg = acc.map(v => v / n)
  }
  const tol = 2 + (1 - sens) * 114, lumLimit = 255 * sens, out = new Uint8Array(N * N)
  for (let p = 0; p < N * N; p++) {
    const i = p * 4, a = px[i + 3] / 255
    const r = px[i], g = px[i + 1], b = px[i + 2]
    if (m === 'alpha') out[p] = px[i + 3] > 255 * (1 - sens) ? 1 : 0
    else if (m === 'background') {
      const dr = r * a + bg[0] * (1 - a) - bg[0], dg = g * a + bg[1] * (1 - a) - bg[1], db = b * a + bg[2] * (1 - a) - bg[2]
      out[p] = Math.sqrt((dr * dr + dg * dg + db * db) / 3) > tol ? 1 : 0
    } else if (m === 'dark') out[p] = ((.299 * r + .587 * g + .114 * b) * a + 255 * (1 - a)) < lumLimit ? 1 : 0
    else out[p] = ((.299 * r + .587 * g + .114 * b) * a) > 255 - lumLimit ? 1 : 0   // light shape
  }
  detected = out
}


function finalMask() {
  const m = new Uint8Array(N * N)
  for (let p = 0; p < N * N; p++) m[p] = edits[p] === 1 ? 1 : edits[p] === 2 ? 0 : detected[p]
  return grow(m, N, N, opts().grow)
}

function retrace() {
  const o = opts()
  try {
    result = trace(finalMask(), N, N, {smoothing: o.smooth, fill: o.fill, largest: o.largest})
    $('dError').hidden = true
    $('dBusy').hidden = !result.busy
    $('dAdd').disabled = false
  } catch (e) {
    result = null
    $('dError').textContent = e.message
    $('dError').hidden = false
    $('dBusy').hidden = true
    $('dAdd').disabled = true
  }
  drawSource()
  clearTimeout(preview3d)
  preview3d = setTimeout(() => { $('dPreview').src = result ? preview(result.points, 360) : '' }, 50)
}

function drawSource() {
  const c = $('dSource'), g = c.getContext('2d')
  g.clearRect(0, 0, N, N)
  g.drawImage(work, 0, 0)
  if (!result) return
  const path = new Path2D()
  result.points.forEach(([u, v], i) => {
    const x = result.center[0] + u * result.scale + .5 * 0, y = result.center[1] + v * result.scale
    i ? path.lineTo(x, y) : path.moveTo(x, y)
  })
  path.closePath()
  g.save()
  g.fillStyle = 'rgba(255,60,120,.16)'; g.fill(path)
  g.lineJoin = 'round'
  g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.55)'; g.stroke(path)
  g.lineWidth = 2.2; g.strokeStyle = '#ff3c78'; g.stroke(path)
  g.restore()
}

function schedule(redetect) {
  clearTimeout(timer)
  timer = setTimeout(() => { if (!image) return; if (redetect) detect(); retrace() }, 40)
}

// --- brush ---------------------------------------------------------------------------------------------------

let painting = 0
function paint(e) {
  const c = $('dSource'), r = c.getBoundingClientRect()
  const x = (e.clientX - r.left) / r.width * N, y = (e.clientY - r.top) / r.height * N
  const radius = +$('dBrush').value / 2, value = painting
  const x0 = Math.max(0, Math.floor(x - radius)), x1 = Math.min(N - 1, Math.ceil(x + radius))
  const y0 = Math.max(0, Math.floor(y - radius)), y1 = Math.min(N - 1, Math.ceil(y + radius))
  for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++)
    if ((xx - x) ** 2 + (yy - y) ** 2 <= radius * radius) edits[yy * N + xx] = value
  schedule(false)
}
function cursor(e) {
  const c = $('dCursor'), r = $('dSource').getBoundingClientRect(), host = $('dStage').getBoundingClientRect()
  const d = +$('dBrush').value / N * r.width
  c.style.width = c.style.height = d + 'px'
  c.style.left = e.clientX - host.left - d / 2 + 'px'; c.style.top = e.clientY - host.top - d / 2 + 'px'
  c.hidden = $('dTool').value === 'none'
}

function flip() {
  const copy = document.createElement('canvas'); copy.width = copy.height = N
  copy.getContext('2d').drawImage(work, 0, 0)
  wg.clearRect(0, 0, N, N); wg.save(); wg.translate(N, 0); wg.scale(-1, 1); wg.drawImage(copy, 0, 0); wg.restore()
  const e = new Uint8Array(N * N)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) e[y * N + x] = edits[y * N + N - 1 - x]
  edits = e
  rect.x = N - rect.x - rect.w
  detect(); retrace()
}

function add() {
  if (!result) return
  const label = $('dName').value.trim().slice(0, 28) || 'My cutter'
  const points = result.points
  callbacks.add?.({name: label, points})
}

export function init() {
  for (const id of ['dMode', 'dSens', 'dLargest']) $(id).addEventListener('input', () => schedule(true))
  $('dSmooth').addEventListener('input', () => schedule(false))
  $('dGrow').addEventListener('input', () => schedule(false))
  $('dTool').addEventListener('change', () => { $('dStage').dataset.tool = $('dTool').value })
  $('dFlip').onclick = flip
  $('dReset').onclick = () => { edits = new Uint8Array(N * N); schedule(false) }
  $('dAdd').onclick = add
  $('dCancel').onclick = () => { close(); callbacks.cancel?.() }
  $('dChoose').onclick = () => callbacks.choose?.()
  const s = $('dSource')
  s.addEventListener('pointerdown', e => {
    const t = $('dTool').value
    if (t === 'none') return
    painting = t === 'add' ? 1 : 2
    s.setPointerCapture(e.pointerId); paint(e)
  })
  s.addEventListener('pointermove', e => { cursor(e); if (painting) paint(e) })
  s.addEventListener('pointerup', () => { painting = 0 })
  s.addEventListener('pointerleave', () => { $('dCursor').hidden = true })
  s.addEventListener('pointerenter', e => cursor(e))
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('designer').hidden) { close(); callbacks.cancel?.() } })
}
