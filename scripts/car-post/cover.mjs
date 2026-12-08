#!/usr/bin/env node
/**
 * cover.mjs: a 2400x1260 home-card cover cut from one photo.
 *
 * Usage:
 *   node scripts/car-post/cover.mjs <photo> <out.jpg> [--center 0.71] [--force]
 *
 * EXIF-rotates the photo, takes a full-width band of aspect 2400:1260 whose
 * vertical centre sits at --center (fraction of the height; the band is
 * clamped to stay inside the image), and writes it at exactly 2400x1260,
 * JPEG quality 92 with 4:4:4 chroma (the cover spec in docs/images.md).
 * A photo wider than 2400:1260 gets a full-height band centred horizontally
 * instead. Creates the output folder; refuses to overwrite without --force.
 */

import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';

export const COVER_WIDTH = 2400;
export const COVER_HEIGHT = 1260;

/** The crop box { left, top, width, height } for a w x h image. */
export function coverBand(w, h, center = 0.71) {
  const bandHeight = Math.round((w * COVER_HEIGHT) / COVER_WIDTH);
  if (bandHeight > h) {
    const bandWidth = Math.round((h * COVER_WIDTH) / COVER_HEIGHT);
    return { left: Math.round((w - bandWidth) / 2), top: 0, width: bandWidth, height: h };
  }
  const top = Math.min(h - bandHeight, Math.max(0, Math.round(center * h - bandHeight / 2)));
  return { left: 0, top, width: w, height: bandHeight };
}

export async function makeCover(photo, out, { center = 0.71 } = {}) {
  const { data, info } = await sharp(photo).rotate().raw().toBuffer({ resolveWithObject: true });
  const box = coverBand(info.width, info.height, center);
  mkdirSync(dirname(out), { recursive: true });
  await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
    .extract(box)
    .resize(COVER_WIDTH, COVER_HEIGHT, { fit: 'fill', kernel: 'lanczos3' })
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .toFile(out);
  return { source: { width: info.width, height: info.height }, box };
}

export async function main(argv = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { center: { type: 'string', default: '0.71' }, force: { type: 'boolean' } },
  });
  const center = Number(values.center);
  if (positionals.length !== 2 || !(center >= 0 && center <= 1)) {
    throw new Error(
      'Usage: node scripts/car-post/cover.mjs <photo> <out.jpg> [--center 0.71] [--force]'
    );
  }
  const [photo, out] = positionals.map((p) => resolve(p));
  if (existsSync(out) && !values.force) {
    throw new Error(`${out} already exists; pass --force to overwrite it`);
  }
  const { source, box } = await makeCover(photo, out, { center });
  console.log(
    `${source.width}x${source.height} -> crop ${box.width}x${box.height} at (${box.left}, ${box.top}) -> ${COVER_WIDTH}x${COVER_HEIGHT} ${out}`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`cover: ${error.message}`);
    process.exit(1);
  });
}
