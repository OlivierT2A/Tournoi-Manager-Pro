#!/usr/bin/env node
/**
 * Génère les icônes PNG de la PWA sans dépendance : un encodeur PNG minimal
 * (zlib + CRC32) et un rendu par suréchantillonnage. Rejouable :
 *
 *   node scripts/make-icons.mjs
 *
 * Motif : un volant de badminton blanc sur le bleu du club.
 */

import { deflateSync } from "node:zlib";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const ACCENT = [0x2b, 0x4a, 0xd4];
const WHITE = [0xff, 0xff, 0xff];
const SS = 4; // suréchantillonnage

/* ------------------------------- PNG minimal ------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed), 0);
  return Buffer.concat([length, typed, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* --------------------------------- Rendu --------------------------------- */

function insideRoundedSquare(x, y, size, radius) {
  if (x < 0 || y < 0 || x > size || y > size) return false;
  const nearX = Math.min(x, size - x);
  const nearY = Math.min(y, size - y);
  if (nearX >= radius || nearY >= radius) return true;
  const dx = radius - nearX;
  const dy = radius - nearY;
  return dx * dx + dy * dy <= radius * radius;
}

function inCircle(x, y, cx, cy, r) {
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/** Point dans le polygone (ray casting). */
function inPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance d'un point au segment, pour tracer les arêtes du volant. */
function distanceToSegment(x, y, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSquared));
  const px = ax + t * dx;
  const py = ay + t * dy;
  return Math.hypot(x - px, y - py);
}

function render(size, { maskable = false, transparent = false, artScale = null } = {}) {
  const big = size * SS;
  const buffer = Buffer.alloc(big * big * 4);
  const radius = maskable || transparent ? 0 : size * 0.22 * SS;
  const scale = artScale ?? (maskable ? 0.78 : 1);
  const center = big / 2;

  // repère du motif, centré et réduit pour l'icône maskable
  const unit = (value) => center + (value - 0.5) * big * scale;

  const cork = { cx: unit(0.5), cy: unit(0.68), r: big * 0.095 * scale };
  const skirt = [
    [unit(0.395), unit(0.645)],
    [unit(0.605), unit(0.645)],
    [unit(0.675), unit(0.285)],
    [unit(0.325), unit(0.285)],
  ];
  const ribs = [0.28, 0.5, 0.72].map((row) => [
    [unit(0.5 + (row - 0.5) * 0.21), unit(0.64)],
    [unit(0.5 + (row - 0.5) * 0.35), unit(0.3)],
  ]);
  const ribWidth = big * 0.011 * scale;

  for (let y = 0; y < big; y += 1) {
    for (let x = 0; x < big; x += 1) {
      const index = (y * big + x) * 4;
      const inBackground = transparent
        ? false
        : maskable
          ? x >= 0 && y >= 0 && x <= big && y <= big
          : insideRoundedSquare(x, y, big, radius);
      if (!inBackground && !transparent) {
        buffer[index + 3] = 0;
        continue;
      }

      let color = ACCENT;
      const px = x + 0.5;
      const py = y + 0.5;
      const inShuttle =
        inCircle(px, py, cork.cx, cork.cy, cork.r) ||
        inPolygon(px, py, skirt) ||
        ribs.some(([a, b]) => distanceToSegment(px, py, a[0], a[1], b[0], b[1]) <= ribWidth);

      if (!inShuttle) {
        if (transparent) {
          buffer[index + 3] = 0;
          continue;
        }
      } else if (transparent) {
        // Sur fond transparent, les nervures restent bleues pour rappeler le club.
        const isRib =
          !inCircle(px, py, cork.cx, cork.cy, cork.r) &&
          ribs.some(([a, b]) => distanceToSegment(px, py, a[0], a[1], b[0], b[1]) <= ribWidth * 0.85);
        color = isRib ? ACCENT : WHITE;
      } else {
        const isRib =
          !inCircle(px, py, cork.cx, cork.cy, cork.r) &&
          ribs.some(([a, b]) => distanceToSegment(px, py, a[0], a[1], b[0], b[1]) <= ribWidth * 0.85);
        color = isRib ? [...ACCENT, 230] : WHITE;
      }

      if (transparent && inShuttle) {
        buffer[index] = color[0];
        buffer[index + 1] = color[1];
        buffer[index + 2] = color[2];
        buffer[index + 3] = 255;
        continue;
      }

      buffer[index] = color[0];
      buffer[index + 1] = color[1];
      buffer[index + 2] = color[2];
      buffer[index + 3] = 255;
    }
  }

  // réduction par moyenne (anticrénelage)
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const index = ((y * SS + sy) * big + (x * SS + sx)) * 4;
          r += buffer[index];
          g += buffer[index + 1];
          b += buffer[index + 2];
          a += buffer[index + 3];
        }
      }
      const count = SS * SS;
      const target = (y * size + x) * 4;
      out[target] = Math.round(r / count);
      out[target + 1] = Math.round(g / count);
      out[target + 2] = Math.round(b / count);
      out[target + 3] = Math.round(a / count);
    }
  }

  return encodePng(size, size, out);
}

mkdirSync("public/icons", { recursive: true });
for (const [name, size, maskable] of [
  ["icon-192.png", 192, false],
  ["icon-512.png", 512, false],
  ["icon-maskable-512.png", 512, true],
  ["apple-touch-icon.png", 180, true],
]) {
  const png = render(size, { maskable });
  writeFileSync(`public/icons/${name}`, png);
  console.log(`web  ${name} · ${size}px · ${(png.length / 1024).toFixed(1)} Ko`);
}

/* --------------------------- Icônes de l'app Android ---------------------- */

const RES = "android/app/src/main/res";
if (existsSync(RES)) {
  const densities = [
    ["mdpi", 48, 108],
    ["hdpi", 72, 162],
    ["xhdpi", 96, 216],
    ["xxhdpi", 144, 324],
    ["xxxhdpi", 192, 432],
  ];
  for (const [density, legacy, foreground] of densities) {
    const dir = `${RES}/mipmap-${density}`;
    if (!existsSync(dir)) continue;
    writeFileSync(`${dir}/ic_launcher.png`, render(legacy, { maskable: true }));
    writeFileSync(`${dir}/ic_launcher_round.png`, render(legacy, { maskable: true }));
    writeFileSync(
      `${dir}/ic_launcher_foreground.png`,
      render(foreground, { transparent: true, artScale: 0.52 }),
    );
    console.log(`android mipmap-${density} · ${legacy}px / avant-plan ${foreground}px`);
  }
  writeFileSync(
    `${RES}/values/ic_launcher_background.xml`,
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#2B4AD4</color>\n</resources>\n',
  );
  console.log("android couleur de fond de l'icône · #2B4AD4");
}
