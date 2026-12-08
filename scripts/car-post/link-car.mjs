#!/usr/bin/env node
/**
 * link-car.mjs: point one model-car card at its ownership post.
 *
 * Usage:
 *   node scripts/car-post/link-car.mjs --id <car id> --post /posts/<slug>/
 *   node scripts/car-post/link-car.mjs --id <car id> --post /posts/<slug>/ --file <copy of model-cars.json>
 *
 * Sets `ownershipPost` on the one car whose `id` matches by editing the file
 * text, so every other byte (formatting, key order) stays as it was. An
 * existing `ownershipPost` key is replaced in place; when the car has none,
 * a new line goes right after its `verifiedOn` line (or `scale`). Nothing is
 * written when the id is missing or repeated, the post path is malformed,
 * the post file does not exist (checked only without --file), or the result
 * would not parse.
 *
 * The garage export rebuilds model-cars.json from Life Records, so the same
 * link must also be set there (`details.ownershipPost`).
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..');
export const CARS_JSON = join(REPO, 'src', 'data', 'library', 'model-cars.json');
export const POSTS_DIR = join(REPO, 'src', 'content', 'posts');
export const POST_PATH_RE = /^\/posts\/[a-z0-9-]+\/$/;

// ---------------------------------------------------------------- scanning

/**
 * The objects that are direct elements of the top-level array, each with
 * its direct keys and the text span of each value. Nested values are
 * skipped over, never split.
 */
export function carObjects(text) {
  const objects = [];
  const stack = [];
  const markValue = (frame, pos) => {
    if (frame?.car && frame.current && frame.current.valueStart === undefined) {
      frame.current.valueStart = pos;
    }
  };
  const finishEntry = (frame, pos) => {
    if (!frame?.car || !frame.current) return;
    let end = pos;
    while (end > 0 && /\s/.test(text[end - 1])) end -= 1;
    frame.current.valueEnd = end;
    frame.entries.push(frame.current);
    frame.current = null;
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const top = stack[stack.length - 1];
    if (c === '"') {
      const start = i;
      i += 1;
      while (text[i] !== '"') {
        if (text[i] === '\\') i += 1;
        i += 1;
        if (i >= text.length) throw new Error('unterminated string in JSON text');
      }
      i += 1;
      if (top?.type === 'object' && top.expectKey) {
        top.expectKey = false;
        if (top.car) top.current = { key: JSON.parse(text.slice(start, i)), keyStart: start };
      } else {
        markValue(top, start);
      }
      continue;
    }
    if (c === '{' || c === '[') {
      markValue(top, i);
      const frame = { type: c === '{' ? 'object' : 'array', start: i, expectKey: c === '{' };
      if (c === '{' && stack.length === 1 && stack[0].type === 'array') {
        frame.car = true;
        frame.entries = [];
        frame.current = null;
        objects.push(frame);
      }
      stack.push(frame);
      i += 1;
      continue;
    }
    if (c === '}' || c === ']') {
      finishEntry(top, i);
      if (top) top.end = i + 1;
      stack.pop();
      i += 1;
      continue;
    }
    if (c === ',') {
      finishEntry(top, i);
      if (top?.type === 'object') top.expectKey = true;
      i += 1;
      continue;
    }
    if (c !== ':' && !/\s/.test(c)) markValue(top, i);
    i += 1;
  }
  return objects;
}

const valueOf = (text, entry) => JSON.parse(text.slice(entry.valueStart, entry.valueEnd));

// ---------------------------------------------------------------- transform

/**
 * Pure text transform: returns { text, oldValue, newValue, action } with
 * action 'replaced' or 'inserted', or throws with a one-line reason.
 */
export function setOwnershipPost(text, id, post) {
  if (typeof post !== 'string' || !POST_PATH_RE.test(post)) {
    throw new Error(`post path must look like /posts/<slug>/ (got ${JSON.stringify(post)})`);
  }
  const cars = carObjects(text).filter((car) =>
    car.entries.some((e) => e.key === 'id' && valueOf(text, e) === id)
  );
  if (cars.length === 0) throw new Error(`no car with id ${JSON.stringify(id)}`);
  if (cars.length > 1) throw new Error(`id ${JSON.stringify(id)} appears ${cars.length} times`);
  const car = cars[0];
  const existing = car.entries.filter((e) => e.key === 'ownershipPost');
  if (existing.length > 1) {
    throw new Error(`car ${id} already has ${existing.length} ownershipPost keys; fix it by hand`);
  }
  const encoded = JSON.stringify(post);
  let out;
  let oldValue = null;
  let action;
  if (existing.length === 1) {
    const entry = existing[0];
    oldValue = valueOf(text, entry);
    out = text.slice(0, entry.valueStart) + encoded + text.slice(entry.valueEnd);
    action = 'replaced';
  } else {
    const anchor =
      car.entries.find((e) => e.key === 'verifiedOn') ?? car.entries.find((e) => e.key === 'scale');
    if (!anchor) throw new Error(`car ${id} has neither verifiedOn nor scale to insert after`);
    const lineStart = text.lastIndexOf('\n', anchor.keyStart) + 1;
    const indent = text.slice(lineStart, anchor.keyStart);
    if (!/^[ \t]*$/.test(indent)) {
      throw new Error(`car ${id}: ${anchor.key} does not start its own line; fix it by hand`);
    }
    const newline = text.indexOf('\n', anchor.valueEnd);
    if (newline === -1) throw new Error(`car ${id}: no line break after ${anchor.key}`);
    const eol = text[newline - 1] === '\r' ? '\r\n' : '\n';
    const lineEnd = eol === '\r\n' ? newline - 1 : newline;
    const anchorHasComma = text.slice(anchor.valueEnd, lineEnd).trim() === ',';
    if (anchorHasComma) {
      out =
        text.slice(0, newline + 1) +
        `${indent}"ownershipPost": ${encoded},${eol}` +
        text.slice(newline + 1);
    } else {
      // The anchor is the last key: it gains a comma and the new key ends the object.
      out =
        text.slice(0, anchor.valueEnd) +
        ',' +
        text.slice(anchor.valueEnd, newline + 1) +
        `${indent}"ownershipPost": ${encoded}${eol}` +
        text.slice(newline + 1);
    }
    action = 'inserted';
  }

  // The result must parse and hold exactly one ownershipPost with the new value.
  try {
    JSON.parse(out);
  } catch (error) {
    throw new Error(`result would not parse: ${error.message}`, { cause: error });
  }
  const after = carObjects(out).find((c) =>
    c.entries.some((e) => e.key === 'id' && valueOf(out, e) === id)
  );
  const keys = after.entries.filter((e) => e.key === 'ownershipPost');
  if (keys.length !== 1) throw new Error(`result would hold ${keys.length} ownershipPost keys`);
  if (valueOf(out, keys[0]) !== post) throw new Error('result does not hold the new value');
  return { text: out, oldValue, newValue: post, action };
}

// ---------------------------------------------------------------- CLI

const USAGE =
  'Usage: node scripts/car-post/link-car.mjs --id <car id> --post /posts/<slug>/ [--file <model-cars.json>]';

export function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: { id: { type: 'string' }, post: { type: 'string' }, file: { type: 'string' } },
  });
  if (!values.id || !values.post) throw new Error(USAGE);
  const file = values.file ? resolve(values.file) : CARS_JSON;
  if (!values.file && POST_PATH_RE.test(values.post)) {
    const slug = values.post.split('/')[2];
    const md = join(POSTS_DIR, `${slug}.md`);
    if (!existsSync(md)) throw new Error(`no post file at src/content/posts/${slug}.md`);
  }
  const before = readFileSync(file, 'utf8');
  const result = setOwnershipPost(before, values.id, values.post);
  writeFileSync(file, result.text);

  const car = JSON.parse(readFileSync(file, 'utf8')).find((c) => c.id === values.id);
  if (car?.ownershipPost !== values.post) {
    writeFileSync(file, before);
    throw new Error('re-read did not show the new value; the original file was restored');
  }
  console.log(`${values.id} ownershipPost (${result.action} in ${file})`);
  console.log(`  old: ${JSON.stringify(result.oldValue)}`);
  console.log(`  new: ${JSON.stringify(result.newValue)}`);
  console.log(
    'Reminder: set details.ownershipPost on this car in Life Records too, or the next car export drops the link.'
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`link-car: ${error.message}`);
    process.exit(1);
  }
}
