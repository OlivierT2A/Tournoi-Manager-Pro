#!/usr/bin/env node
/**
 * Décline le logo du club dans tous les formats de l'application.
 *
 * Déposez l'image une seule fois dans `public/brand/logo-source.png` (ou .jpg,
 * .jpeg, .webp), puis :
 *
 *   npm run brand
 *
 * Le script recadre automatiquement l'emblème circulaire (la source peut être
 * une photo sur fond noir), le détoure en cercle et écrit :
 *   - public/brand/logo.png et logo-512.png  (entête et partages)
 *   - public/icons/*                        (PWA, iOS)
 *   - android/.../mipmap-*                  (icône de l'application Android)
 */

import sharp from "sharp";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";

const EXTENSIONS = ["png", "jpg", "jpeg", "webp"];
const source = EXTENSIONS.map((extension) => `public/brand/logo-source.${extension}`).find((path) =>
  existsSync(path),
);
if (!source) {
  console.error(
    "Logo introuvable. Déposez l'image dans public/brand/logo-source.png (ou .jpg / .jpeg / .webp).",
  );
  process.exit(1);
}

/** Bord du fond (photo sur fond noir) : on garde tout ce qui est visible. */
function emblemBox({ data, info }) {
  let minX = info.width;
  let minY = info.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const index = (y * info.width + x) * 4;
      const alpha = data[index + 3];
      const luminance = (data[index] + data[index + 1] + data[index + 2]) / 3;
      if (alpha > 24 && luminance > 26) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { left: 0, top: 0, side: Math.min(info.width, info.height) };
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  // Le carré ne peut pas dépasser l'image : on borne d'abord le côté, ensuite
  // seulement les décalages (sinon `left`/`top` deviennent négatifs).
  const side = Math.round(
    Math.min(Math.max(maxX - minX, maxY - minY) * 1.02, info.width, info.height),
  );
  const clamp = (value, max) => Math.round(Math.min(Math.max(0, value), max));
  return {
    left: clamp(centerX - side / 2, info.width - side),
    top: clamp(centerY - side / 2, info.height - side),
    side,
  };
}

const raw = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const box = emblemBox(raw);
const MASTER = 1024;

/** Emblème carré, recadré sur le cercle du logo. */
const emblem = await sharp(source)
  .extract({ left: box.left, top: box.top, width: box.side, height: box.side })
  .resize(MASTER, MASTER, { fit: "cover" })
  .png()
  .toBuffer();

/** Même emblème, détouré en cercle (transparent hors du médaillon). */
const circleMask = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${MASTER}" height="${MASTER}">
     <circle cx="${MASTER / 2}" cy="${MASTER / 2}" r="${MASTER / 2 - 2}" fill="#fff"/>
   </svg>`,
);
const circular = await sharp(emblem)
  .composite([{ input: circleMask, blend: "dest-in" }])
  .png()
  .toBuffer();

/** Icône carrée : médaillon posé sur un fond uni (ou transparent). */
async function icon(size, { background = null, scale = 0.92 } = {}) {
  const inner = Math.round(size * scale);
  const logo = await sharp(circular).resize(inner, inner, { fit: "cover" }).png().toBuffer();
  const offset = Math.round((size - inner) / 2);
  const base = background
    ? sharp({
        create: { width: size, height: size, channels: 4, background },
      })
    : sharp({
        create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
      });
  return base
    .composite([{ input: logo, left: offset, top: offset }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

mkdirSync("public/brand", { recursive: true });
mkdirSync("public/icons", { recursive: true });

const DEEP = { r: 0x0b, g: 0x3b, b: 0x44, alpha: 1 };
const LIGHT = { r: 0xee, g: 0xf1, b: 0xf4, alpha: 1 };

const web = [
  ["brand/logo.png", 256, { background: null, scale: 1 }],
  ["brand/logo-512.png", 512, { background: null, scale: 1 }],
  ["icons/icon-192.png", 192, { background: null, scale: 1 }],
  ["icons/icon-512.png", 512, { background: null, scale: 1 }],
  ["icons/icon-maskable-512.png", 512, { background: DEEP, scale: 0.78 }],
  ["icons/apple-touch-icon.png", 180, { background: LIGHT, scale: 0.9 }],
];
for (const [path, size, options] of web) {
  const png = await icon(size, options);
  writeFileSync(`public/${path}`, png);
  console.log(`web      public/${path} · ${size}px · ${(png.length / 1024).toFixed(1)} Ko`);
}

/* --------------------------- Icônes de l'app Android ---------------------- */

const RES = "android/app/src/main/res";
if (existsSync(RES)) {
  for (const [density, legacy, foreground] of [
    ["mdpi", 48, 108],
    ["hdpi", 72, 162],
    ["xhdpi", 96, 216],
    ["xxhdpi", 144, 324],
    ["xxxhdpi", 192, 432],
  ]) {
    const directory = `${RES}/mipmap-${density}`;
    if (!existsSync(directory)) continue;
    writeFileSync(`${directory}/ic_launcher.png`, await icon(legacy, { background: DEEP, scale: 0.88 }));
    writeFileSync(`${directory}/ic_launcher_round.png`, await icon(legacy, { background: DEEP, scale: 0.88 }));
    writeFileSync(`${directory}/ic_launcher_foreground.png`, await icon(foreground, { background: null, scale: 0.6 }));
    console.log(`android  mipmap-${density} · ${legacy}px / avant-plan ${foreground}px`);
  }
  writeFileSync(
    `${RES}/values/ic_launcher_background.xml`,
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B3B44</color>\n</resources>\n',
  );
}

for (const density of ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"]) {
  const directory = `${RES}/mipmap-${density}`;
  if (existsSync(directory)) console.log(`android  ${readdirSync(directory).join(", ")} (${density})`);
}
