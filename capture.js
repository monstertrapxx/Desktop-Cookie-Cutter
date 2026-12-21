const {createCanvas, loadImage, Path2D} = require('@napi-rs/canvas')

// The cutter's outline in screen pixels, plus its bounding box.
function contour({item, x, y, size, angle}, stride = 1) {
  const a = angle * Math.PI / 180, c = Math.cos(a) * size, s = Math.sin(a) * size
  const path = new Path2D()
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  const src = item.points
  for (let i = 0; i < src.length; i += stride) {
    const px = x + c * src[i][0] - s * src[i][1], py = y + s * src[i][0] + c * src[i][1]
    if (i) path.lineTo(px, py); else path.moveTo(px, py)
    if (px < left) left = px; if (px > right) right = px
    if (py < top) top = py; if (py > bottom) bottom = py
  }
  path.closePath()
  return {path, left, top, right, bottom}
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
    const b = d.bounds
    const rx = Math.max(b.x, Math.floor(left)), ry = Math.max(b.y, Math.floor(top))
    const region = {x: rx, y: ry, width: Math.min(b.x + b.width, Math.ceil(right)) - rx, height: Math.min(b.y + b.height, Math.ceil(bottom)) - ry}
    const image = await getImage(d, region)
    if (!image.width || !image.height) throw Error('Screen capture returned no pixels.')
    ctx.drawImage(image, region.x, region.y, region.width, region.height)
  }
  return {png: out.toBuffer('image/png'), x: x / scale, y: y / scale, width: out.width / scale, height: out.height / scale, scale}
}

const mask = async (state, displays, getImage) => (await cut(state, displays, getImage)).png

async function capture(state) {
  const {screen, desktopCapturer} = require('electron')
  const displays = screen.getAllDisplays()
  const extent = k => Math.max(...displays.map(d => Math.ceil(d.bounds[k] * d.scaleFactor)))
  const sources = await desktopCapturer.getSources({types: ['screen'], thumbnailSize: {width: extent('width'), height: extent('height')}})
  return cut(state, displays, async (d, region) => {
    const src = sources.find(s => s.display_id === String(d.id)) || (sources.length === 1 && displays.length === 1 ? sources[0] : null)
    if (!src || src.thumbnail.isEmpty()) throw Error('Display unavailable. Check screen recording access.')
    // only the part of the screen under the cutter is turned into a picture: far quicker than the whole display
    const size = src.thumbnail.getSize(), kx = size.width / d.bounds.width, ky = size.height / d.bounds.height
    const x = Math.max(0, Math.floor((region.x - d.bounds.x) * kx)), y = Math.max(0, Math.floor((region.y - d.bounds.y) * ky))
    const w = Math.min(size.width - x, Math.ceil(region.width * kx)), h = Math.min(size.height - y, Math.ceil(region.height * ky))
    return loadImage(src.thumbnail.crop({x, y, width: Math.max(1, w), height: Math.max(1, h)}).toPNG())
  })
}

module.exports = {capture, cut, mask, contour}
