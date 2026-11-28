/**
 * Génère les icônes de l'application à partir du logo du club.
 *
 * Source unique : `public/Logotournoi2.png`. Le script en dérive les
 * fichiers attendus par Expo (icône, icône adaptative Android, écran de
 * démarrage, favicon) et par l'application web (icônes du manifeste PWA).
 *
 * Utilisation, depuis `mobile/` :
 *
 *   bun run assets
 *
 * Le logo est centré sur un fond de la couleur dominante de ses bords : aucune
 * déformation, aucun étirement, et l'icône adaptative Android place le logo
 * dans la zone sûre (66 %) pour résister au rognage des formes de lanceur.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode as decodeJpeg } from "jpeg-js";
import { PNG } from "pngjs";

const here = dirname(fileURLToPath(import.meta.url));
const mobileRoot = join(here, "..");
const projectRoot = join(mobileRoot, "..");
const SOURCE = join(projectRoot, "public", "Logotournoi2.png");

/** Décodage du logo source en RGBA (PNG ou JPEG selon l'extension). */
function loadSource() {
  const bytes = readFileSync(SOURCE);
  if (SOURCE.endsWith(".png")) {
    const png = PNG.sync.read(bytes);
    return { width: png.width, height: png.height, data: png.data };
  }
  const jpeg = decodeJpeg(bytes, { useTArray: true });
  return { width: jpeg.width, height: jpeg.height, data: jpeg.data };
}

/** Moyenne des coins opaques : la couleur de fond du logo. */
function backgroundColor(image) {
  const { width, height, data } = image;
  const samples = [
    [2, 2],
    [width - 3, 2],
    [2, height - 3],
    [width - 3, height - 3],
  ].map(([x, y]) => {
    const index = (y * width + x) * 4;
    return [data[index], data[index + 1], data[index + 2], data[index + 3]];
  });
  // Un logo détouré (fond transparent) n'impose aucune couleur : on retient le
  // blanc, la couleur de fond de l'application et du manifeste.
  const opaque = samples.filter((sample) => sample[3] > 200);
  if (opaque.length === 0) {
    return { rgb: [255, 255, 255], hex: "#ffffff" };
  }
  const average = [0, 1, 2].map((channel) =>
    Math.round(opaque.reduce((sum, px) => sum + px[channel], 0) / opaque.length),
  );
  // Un bord très clair est un fond blanc : on force le blanc pur pour que
  // l'icône se fonde dans les surfaces de l'application.
  const isNearWhite = average.every((value) => value > 240);
  return {
    rgb: isNearWhite ? [255, 255, 255] : average,
    hex: `#${(isNearWhite ? [255, 255, 255] : average)
      .map((value) => value.toString(16).padStart(2, "0"))
      .join("")}`,
  };
}

/**
 * Redimensionnement par filtre boîte : chaque pixel de sortie est la moyenne
 * des pixels source qu'il recouvre. Idéal pour réduire une grande image sans
 * crénelage.
 */
function resize(image, width, height) {
  const out = new Uint8Array(width * height * 4);
  const xRatio = image.width / width;
  const yRatio = image.height / height;
  for (let y = 0; y < height; y += 1) {
    const yStart = Math.floor(y * yRatio);
    const yEnd = Math.min(image.height, Math.max(yStart + 1, Math.floor((y + 1) * yRatio)));
    for (let x = 0; x < width; x += 1) {
      const xStart = Math.floor(x * xRatio);
      const xEnd = Math.min(image.width, Math.max(xStart + 1, Math.floor((x + 1) * xRatio)));
      let r = 0;
      let g = 0;
      let b = 0;
      let weight = 0;
      let alpha = 0;
      let count = 0;
      for (let sy = yStart; sy < yEnd; sy += 1) {
        for (let sx = xStart; sx < xEnd; sx += 1) {
          const index = (sy * image.width + sx) * 4;
          // Les couleurs sont pondérées par leur opacité (produit non
          // pré-multiplié) : un pixel transparent ne tire pas le rouge vers 0.
          const a = image.data[index + 3];
          r += image.data[index] * a;
          g += image.data[index + 1] * a;
          b += image.data[index + 2] * a;
          weight += a;
          alpha += a;
          count += 1;
        }
      }
      const target = (y * width + x) * 4;
      out[target] = weight > 0 ? Math.round(r / weight) : 0;
      out[target + 1] = weight > 0 ? Math.round(g / weight) : 0;
      out[target + 2] = weight > 0 ? Math.round(b / weight) : 0;
      out[target + 3] = Math.round(alpha / count);
    }
  }
  return { width, height, data: out };
}

/**
 * Compose le logo centré sur un carré. `ratio` est la part du côté occupée par
 * le logo ; `background` à `null` laisse la transparence (icône adaptative).
 */
function compose(logo, size, ratio, background, cornerRadius = 0) {
  const out = new Uint8Array(size * size * 4);
  if (background) {
    for (let index = 0; index < size * size; index += 1) {
      out[index * 4] = background[0];
      out[index * 4 + 1] = background[1];
      out[index * 4 + 2] = background[2];
      out[index * 4 + 3] = 255;
    }
  }

  const targetWidth = Math.round(size * ratio);
  const targetHeight = Math.round((targetWidth * logo.height) / logo.width);
  const scaled = resize(logo, targetWidth, targetHeight);
  const offsetX = Math.round((size - targetWidth) / 2);
  const offsetY = Math.round((size - targetHeight) / 2);

  const radius = cornerRadius * targetWidth;
  for (let y = 0; y < targetHeight; y += 1) {
    for (let x = 0; x < targetWidth; x += 1) {
      if (radius > 0 && outsideRoundedRect(x, y, targetWidth, targetHeight, radius))
        continue;
      const source = (y * targetWidth + x) * 4;
      const target = ((y + offsetY) * size + x + offsetX) * 4;
      const alpha = scaled.data[source + 3];
      if (alpha === 0) continue;
      if (background) {
        // Composition par-dessus le fond : les bords détourés se fondent
        // proprement au lieu de laisser un pixel semi-transparent.
        const t = alpha / 255;
        out[target] = Math.round(scaled.data[source] * t + background[0] * (1 - t));
        out[target + 1] = Math.round(scaled.data[source + 1] * t + background[1] * (1 - t));
        out[target + 2] = Math.round(scaled.data[source + 2] * t + background[2] * (1 - t));
        out[target + 3] = 255;
      } else {
        out[target] = scaled.data[source];
        out[target + 1] = scaled.data[source + 1];
        out[target + 2] = scaled.data[source + 2];
        out[target + 3] = alpha;
      }
    }
  }
  return { width: size, height: size, data: out };
}

/** Une image unie, pour le fond de l'icône adaptative. */
function solid(size, color) {
  const data = new Uint8Array(size * size * 4);
  for (let index = 0; index < size * size; index += 1) {
    data[index * 4] = color[0];
    data[index * 4 + 1] = color[1];
    data[index * 4 + 2] = color[2];
    data[index * 4 + 3] = 255;
  }
  return { width: size, height: size, data };
}

/** Un pixel est-il hors du rectangle aux coins arrondis ? */
function outsideRoundedRect(x, y, width, height, radius) {
  const innerX = x < radius ? radius - x : x > width - radius ? x - (width - radius) : 0;
  const innerY = y < radius ? radius - y : y > height - radius ? y - (height - radius) : 0;
  if (innerX === 0 || innerY === 0) return false;
  return innerX * innerX + innerY * innerY > radius * radius;
}

function write(path, image) {
  const png = new PNG({ width: image.width, height: image.height });
  png.data = Buffer.from(image.data);
  writeFileSync(path, PNG.sync.write(png));
}

/** Aperçu texte, pour vérifier le cadrage sans ouvrir les fichiers. */
function preview(image, columns = 46, rows = 22) {
  const lines = [];
  for (let row = 0; row < rows; row += 1) {
    let line = "";
    for (let column = 0; column < columns; column += 1) {
      const x = Math.floor(((column + 0.5) * image.width) / columns);
      const y = Math.floor(((row + 0.5) * image.height) / rows);
      const index = (y * image.width + x) * 4;
      const [r, g, b, a] = [
        image.data[index],
        image.data[index + 1],
        image.data[index + 2],
        image.data[index + 3],
      ];
      if (a < 40) {
        line += " ";
        continue;
      }
      const luminance = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      const saturated = Math.max(r, g, b) - Math.min(r, g, b);
      line += saturated > 60 ? (r > b ? "R" : "B") : luminance > 0.85 ? "." : luminance > 0.5 ? "+" : "#";
    }
    lines.push(line);
  }
  return lines.join("\n");
}

const source = loadSource();
const { rgb, hex } = backgroundColor(source);
console.log(`Logo source : ${source.width}×${source.height}, fond détecté ${hex}`);
console.log(preview(resize(source, 460, 220)));

const assets = join(mobileRoot, "assets");
const publicDir = join(projectRoot, "public");

// Icône principale (iOS et Android) : le logo occupe toute la largeur, les
// bandes de cadrage reprennent son propre fond (uni), donc invisibles.
write(join(assets, "icon.png"), compose(source, 1024, 1, rgb));
// Icône adaptative Android : le logo reste dans la zone sûre (le lanceur peut
// rogner jusqu'à 33 % du bord) sur le même fond uni, déclaré dans app.json.
write(join(assets, "android-icon-foreground.png"), compose(source, 1024, 0.72, rgb));
write(join(assets, "android-icon-background.png"), solid(1024, rgb));
// Écran de démarrage : le logo en badge aux coins arrondis, sur fond clair.
write(join(assets, "splash-icon.png"), compose(source, 512, 0.72, null, 0.2));
write(join(assets, "favicon.png"), compose(source, 64, 1, rgb, 0.18));
// Manifeste de l'application web (PWA).
write(join(publicDir, "logo-cbab-192.png"), compose(source, 192, 1, rgb));
write(join(publicDir, "logo-cbab-512.png"), compose(source, 512, 1, rgb));
write(join(publicDir, "logo-cbab-maskable-512.png"), compose(source, 512, 0.62, rgb));
write(join(publicDir, "apple-touch-icon.png"), compose(source, 180, 1, rgb));

console.log(`\nFond retenu pour les icônes : ${hex}`);
console.log("Écrit : mobile/assets/{icon,android-icon-foreground,android-icon-background,splash-icon,favicon}.png");
console.log("Écrit : public/{logo-cbab-192,logo-cbab-512,logo-cbab-maskable-512,apple-touch-icon}.png");
