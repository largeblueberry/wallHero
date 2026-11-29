// 앱 아이콘(PNG) 생성 스크립트. 외부 라이브러리 없이 픽셀을 직접 찍어 PNG로 저장한다.
// 실행: node scripts/make-icons.mjs  → public/icon-192.png, public/icon-512.png
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// u, v: 0~1 좌표 → 색상. 중요한 그림은 가운데 80% 안에 (마스커블 아이콘 안전 영역)
function pixel(u, v) {
  const inCircle = (cx, cy, r) => (u - cx) ** 2 + (v - cy) ** 2 < r * r;
  if (inCircle(0.5, 0.6, 0.075)) return hex('#4aa3ff'); // 영웅
  if (v > 0.64 && v < 0.78) return hex('#8a8a99'); // 성벽
  if (v > 0.58 && v <= 0.64 && Math.floor(u * 12) % 2 === 0) return hex('#a5a5b5'); // 성벽 톱니
  if (v >= 0.78) return hex('#14141c');
  if (v > 0.18 && v < 0.4 && Math.abs(u - 0.5) < (0.4 - v) * 1.3) return hex('#d9433b'); // 드래곤
  if (inCircle(0.27, 0.46, 0.04) || inCircle(0.73, 0.43, 0.04)) return hex('#6fbf5a'); // 좀비
  if (inCircle(0.38, 0.5, 0.03) || inCircle(0.63, 0.52, 0.03)) return hex('#e0b040'); // 고블린
  return hex('#1f2a1b');
}

function png(size) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel((x + 0.5) / size, (y + 0.5) / size);
      const o = y * stride + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [192, 512]) {
  writeFileSync(new URL(`../public/icon-${size}.png`, import.meta.url), png(size));
  console.log(`public/icon-${size}.png`);
}
