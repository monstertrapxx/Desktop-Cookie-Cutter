import {soften} from './soften.js'
import bunny from './bunny.js'
import horse from './horse.js'

// Cutter outlines. Every shape is one closed path; outline() turns it into 800 points,
// centred on the bounding box and scaled so the longest side is exactly 1.
const radial = (count, radius) => Array.from({length: count}, (_, i) => {
  const a = i * 2 * Math.PI / count, r = radius(i, a)
  return (i ? 'L' : 'M') + (90 + r * Math.sin(a)).toFixed(2) + ' ' + (90 - r * Math.cos(a)).toFixed(2)
}).join(' ') + 'Z'


const star = (tips, inner, outer) => radial(tips * 2, i => (i % 2 ? inner : outer) * 88)

const paths = {
  circle: 'M90 16 C131 16 164 49 164 90 C164 131 131 164 90 164 C49 164 16 131 16 90 C16 49 49 16 90 16 Z',
  square: 'M20 20 H160 V160 H20 Z',
  star: star(5, .46, 1),
  gingerbread: 'M500 1449C437 1440 366 1396 335 1347C305 1300 319 1240 366 1209C373 1204 385 1198 419 1182C428 1177 437 1172 440 1170C455 1158 487 1100 517 1030C521 1020 526 1011 526 1010C546 966 561 908 560 882C558 851 542 841 444 812C387 795 369 787 348 770C303 732 301 660 342 618C360 600 385 587 410 582C440 576 468 577 546 588C604 596 616 597 628 591C639 586 638 583 622 566C586 528 572 508 559 473C547 441 546 432 546 388C546 343 547 333 559 301C620 140 821 86 956 195C1045 267 1073 396 1021 498C1009 522 1000 535 975 560C952 584 951 586 961 591C974 597 998 596 1053 587C1138 573 1176 575 1216 596C1289 634 1295 735 1226 781C1210 792 1191 799 1134 816C1096 827 1071 836 1062 840C1051 846 1038 858 1034 867C1021 894 1051 991 1111 1107C1138 1160 1145 1169 1170 1181C1209 1200 1215 1203 1223 1209C1261 1234 1276 1274 1266 1318C1254 1369 1185 1426 1114 1444C1069 1456 1028 1449 995 1424C970 1404 959 1391 898 1300C837 1209 826 1196 810 1188C786 1175 769 1189 723 1255C715 1266 701 1288 690 1304C641 1376 630 1391 612 1409C591 1431 567 1444 544 1447C535 1449 505 1450 500 1449Z',
  heart: 'M90 157 C75 143 24 108 23 67 C22 30 68 25 90 57 C112 25 158 30 157 67 C156 108 105 143 90 157 Z'
}

// The Stock cutters (shown in the Stock folder); anything else comes from the designer (upload a PNG).
const library = [['gingerbread', 'Gingerbread Man', 'Basic'], ['heart', 'Heart', 'Basic'], ['circle', 'Circle', 'Basic'], ['square', 'Square', 'Basic'], ['star', 'Star', 'Basic']]

const SAMPLES = 800

export function outline(d) {
  if (!/^M[^Mm]+[Zz]$/i.test(d.trim()) || d.length > 50000) throw Error('Needs one closed path')
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  p.setAttribute('d', d)
  const length = p.getTotalLength()
  const pts = Array.from({length: SAMPLES}, (_, i) => p.getPointAtLength(length * i / SAMPLES))
  const bounds = ['x', 'y'].map(k => { const a = pts.map(v => v[k]); return [Math.min(...a), Math.max(...a)] })
  const size = Math.max(...bounds.map(([a, b]) => b - a))
  if (!size || length > size * 30) throw Error('Outline is too complicated')
  return pts.map(v => ['x', 'y'].map((k, i) => (v[k] - (bounds[i][0] + bounds[i][1]) / 2) / size))
}

export const collection = [
  ...library.map(([id, name, category]) => ({id, name, category, points: soften(outline(paths[id]))})),
  {id: 'bunny', name: 'Bunny', category: 'Basic', points: bunny},
  {id: 'horse', name: 'Horse', category: 'Basic', points: horse}
]
