const {createCanvas, loadImage, Path2D} = require('@napi-rs/canvas')

// The cutter's outline in screen pixels, plus its bounding box.
function contour({item, x, y, size, angle}) {
  const a = angle * Math.PI / 180, c = Math.cos(a) * size, s = Math.sin(a) * size
  const pts = item.points.map(([u, v]) => [x + c * u - s * v, y + s * u + c * v])
  const path = new Path2D()
  pts.forEach(([u, v], i) => i ? path.lineTo(u, v) : path.moveTo(u, v))
  path.closePath()
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
  return {path, left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys)}
}

// Cut the shape out of whatever displays it touches. Returns the PNG and where it sits on the desktop
// (in logical pixels), so the overlay can put the piece back exactly where it came from.
async function cut(state, displays, getImage) {
  const {path, left, top, right, bottom} = contour(state)
  const targets = displays.filter(({bounds: b}) => b.x < right && b.y < bottom && b.x + b.width > left && b.y + b.height > top)
  if (!targets.length) throw Error('Move the cutter onto a display.')
  const scale = Math.max(...targets.map(d => d.scaleFactor))
  const x = Math.floor(left * scale), y = Math.floor(top * scale)
  const out = createCanvas(Math.ceil(right * scale) - x, Math.ceil(bottom * scale) - y)
  const ctx = out.getContext('2d')
  ctx.setTransform(scale, 0, 0, scale, -x, -y)
  ctx.clip(path)
  for (const d of targets) {
    const image = await getImage(d), b = d.bounds
    if (!image.width || !image.height) throw Error('Screen capture returned no pixels.')
    ctx.drawImage(image, b.x, b.y, b.width, b.height)
  }
  return {png: out.toBuffer('image/png'), x: x / scale, y: y / scale, width: out.width / scale, height: out.height / scale, scale}
}

const mask = async (state, displays, getImage) => (await cut(state, displays, getImage)).png

async function capture(state) {
  const {screen, desktopCapturer} = require('electron')
  const displays = screen.getAllDisplays()
  const extent = k => Math.max(...displays.map(d => Math.ceil(d.bounds[k] * d.scaleFactor)))
  const sources = await desktopCapturer.getSources({types: ['screen'], thumbnailSize: {width: extent('width'), height: extent('height')}})
  return cut(state, displays, async d => {
    const src = sources.find(s => s.display_id === String(d.id)) || (sources.length === 1 && displays.length === 1 ? sources[0] : null)
    if (!src || src.thumbnail.isEmpty()) throw Error('Display unavailable. Check screen recording access.')
    return loadImage(src.thumbnail.toPNG({scaleFactor: d.scaleFactor}))
  })
}

module.exports = {capture, cut, mask, contour}
