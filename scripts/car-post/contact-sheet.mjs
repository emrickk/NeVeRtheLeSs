#!/usr/bin/env node
/**
 * contact-sheet.mjs: one JPEG showing every photo in a folder, for picking.
 *
 * Usage:
 *   node scripts/car-post/contact-sheet.mjs <folder> <out.jpg> [--cols 5] [--cell 640]
 *
 * Every .jpg, .jpeg and .png directly in <folder> (not subfolders; empty
 * files skipped), sorted by name, EXIF-rotated and fitted inside a square
 * cell on a white sheet, with its filename printed underneath. Prints how
 * many photos made it onto the sheet.
 */

import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';

const IMAGE_RE = /\.(jpe?g|png)$/i;
const LABEL_HEIGHT = 32;

const escapeXml = (s) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]
  );

/** Image files directly in `folder`, non-empty, sorted by name. */
export function listPhotos(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((d) => d.isFile() && IMAGE_RE.test(d.name) && statSync(join(folder, d.name)).size > 0)
    .map((d) => d.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function label(name, width) {
  const size = Math.max(12, Math.round(width / 32));
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${LABEL_HEIGHT}">` +
      `<text x="6" y="${LABEL_HEIGHT - 10}" font-family="Helvetica, Arial, sans-serif" ` +
      `font-size="${size}" fill="#000">${escapeXml(name)}</text></svg>`
  );
}

export async function buildSheet(folder, out, { cols = 5, cell = 640 } = {}) {
  const cells = [];
  for (const name of listPhotos(folder)) {
    try {
      const { data, info } = await sharp(join(folder, name))
        .rotate()
        .resize(cell, cell, { fit: 'inside' })
        .toBuffer({ resolveWithObject: true });
      cells.push({ name, data, info });
    } catch (error) {
      console.warn(`skip ${name}: ${error.message}`);
    }
  }
  if (cells.length === 0) throw new Error(`no readable .jpg, .jpeg or .png files in ${folder}`);
  const rows = Math.ceil(cells.length / cols);
  const rowHeight = cell + LABEL_HEIGHT;
  const layers = cells.flatMap(({ name, data, info }, i) => {
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * rowHeight;
    return [
      {
        input: data,
        left: x + Math.floor((cell - info.width) / 2),
        top: y + Math.floor((cell - info.height) / 2),
      },
      { input: label(name, cell), left: x, top: y + cell },
    ];
  });
  await sharp({
    create: { width: cols * cell, height: rows * rowHeight, channels: 3, background: '#ffffff' },
  })
    .composite(layers)
    .jpeg({ quality: 85 })
    .toFile(out);
  return cells.length;
}

export async function main(argv = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { cols: { type: 'string', default: '5' }, cell: { type: 'string', default: '640' } },
  });
  const cols = Number(values.cols);
  const cell = Number(values.cell);
  if (positionals.length !== 2 || !(cols >= 1) || !(cell >= 64)) {
    throw new Error(
      'Usage: node scripts/car-post/contact-sheet.mjs <folder> <out.jpg> [--cols 5] [--cell 640]'
    );
  }
  const [folder, out] = positionals.map((p) => resolve(p));
  const count = await buildSheet(folder, out, { cols: Math.floor(cols), cell: Math.floor(cell) });
  console.log(`${count} photos on ${out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`contact-sheet: ${error.message}`);
    process.exit(1);
  });
}
