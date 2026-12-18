import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// Optional utility to regenerate assets/route-map.png (requires optional peer @napi-rs/canvas)
import { createCanvas } from '@napi-rs/canvas';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const geo = JSON.parse(await fs.readFile(path.join(root, 'assets/world.geojson'), 'utf8'));
const canvas = createCanvas(1500, 230), ctx = canvas.getContext('2d');
ctx.fillStyle = '#edf4f7'; ctx.fillRect(0, 0, 1500, 230);
const point = ([lon, lat]) => [(lon + 20) / 170 * 1500, (60 - lat) / 90 * 230];
ctx.strokeStyle = '#d5e1e6'; ctx.fillStyle = '#dce7e9'; ctx.lineWidth = 0.7;
for (const feature of geo.features) {
  const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.type === 'MultiPolygon' ? feature.geometry.coordinates : [];
  for (const polygon of polygons) {
    ctx.beginPath(); polygon[0].forEach((p, i) => { const [x, y] = point(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
}
const route = [[120.38, 36.06], [114, 19], [96, 5], [70, 4], [43.14, 11.59], [39.12, 8.59]];
ctx.beginPath(); route.forEach((p, i) => { const [x, y] = point(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.strokeStyle = '#297361'; ctx.lineWidth = 3; ctx.stroke();
ctx.font = 'bold 20px sans-serif';
for (const [name, coordinate, dx, dy] of [['QINGDAO', route[0], 14, 4], ['DJIBOUTI', route[4], 18, -10], ['MODJO', route[5], -90, 30]]) {
  const [x, y] = point(coordinate); ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fillStyle = '#116b55'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#35546a'; ctx.fillText(name, x + dx, y + dy);
}
await fs.writeFile(path.join(root, 'assets/route-map.png'), await canvas.encode('png'));
console.log('Rendered route geography bitmap.');
