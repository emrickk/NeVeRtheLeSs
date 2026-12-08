#!/usr/bin/env node
/**
 * shots.mjs: full-page screenshots of one post on a local review server.
 *
 * Usage:
 *   node scripts/car-post/shots.mjs --slug <slug> --port <n> --out <dir> [--prefix <name>]
 *
 * Captures http://localhost:<port>/posts/<slug>/?lang=<zh|en> as desktop zh
 * and en (1280x900) and phone zh (390x844 at 2x), saved as
 * <prefix>-desktop-zh.jpg, <prefix>-desktop-en.jpg and <prefix>-phone-zh.jpg
 * (prefix defaults to the slug). Before each shot it scrolls through the page
 * so lazy images load, waits up to 30 s for the visible photos in the post
 * body (warning about any still missing rather than failing), and pins fixed
 * and sticky elements in place so the header is not repeated down the page.
 *
 * Playwright is not a repo dependency: this uses an installed copy (local
 * or the Homebrew global) and the system Chrome.
 */

/* global document, window, getComputedStyle */

import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const GLOBAL_PLAYWRIGHT = '/opt/homebrew/lib/node_modules/playwright';
const PHOTO_TIMEOUT = 30000;

export const VIEWS = [
  { tag: 'desktop-zh', lang: 'zh', width: 1280, height: 900, scale: 1 },
  { tag: 'desktop-en', lang: 'en', width: 1280, height: 900, scale: 1 },
  { tag: 'phone-zh', lang: 'zh', width: 390, height: 844, scale: 2 },
];

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    try {
      return createRequire(import.meta.url)(GLOBAL_PLAYWRIGHT);
    } catch {
      return null;
    }
  }
}

/**
 * The post's own photos that are not loaded yet, as { src, why }. Only the
 * post body counts (`.prose`): related-post cards also sit inside <article>
 * and are not what the review is about. Only visible images count: the
 * hidden language's copies never load.
 */
function pendingPhotos() {
  const body = [...document.querySelectorAll('article .prose img')];
  const imgs = body.length
    ? body
    : [...document.querySelectorAll('article img')].filter(
        (img) => !img.closest('.related-section')
      );
  return imgs
    .filter((img) => img.offsetParent !== null)
    .filter((img) => !(img.complete && img.naturalWidth > 0))
    .map((img) => ({
      src: img.currentSrc || img.src,
      why: img.complete ? 'failed to load (broken URL?)' : 'still loading',
    }));
}

/**
 * Wait up to `timeout` ms for the visible post photos. Lazy images still
 * pending are scrolled into view and switched to eager once. Broken images
 * stop the wait for themselves. Returns whatever is still pending.
 */
export async function waitForPhotos(page, timeout = PHOTO_TIMEOUT) {
  await page.evaluate(() => {
    for (const img of document.querySelectorAll('article img')) {
      if (img.offsetParent !== null && !img.complete) {
        img.loading = 'eager';
        img.scrollIntoView({ block: 'center' });
      }
    }
    window.scrollTo(0, 0);
  });
  const deadline = Date.now() + timeout;
  let pending = await page.evaluate(pendingPhotos);
  while (pending.some((p) => p.why === 'still loading') && Date.now() < deadline) {
    await page.waitForTimeout(250);
    pending = await page.evaluate(pendingPhotos);
  }
  return pending;
}

async function shoot(browser, url, view, path) {
  const page = await browser.newPage({
    viewport: { width: view.width, height: view.height },
    deviceScaleFactor: view.scale,
  });
  try {
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 400) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
      window.scrollTo(0, 0);
    });
    const pending = await waitForPhotos(page);
    for (const { src, why } of pending) {
      console.warn(`warning: ${view.tag}: ${src} ${why}; taking the screenshot anyway`);
    }
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('body *')) {
        const { position } = getComputedStyle(el);
        if (position === 'fixed' || position === 'sticky') el.style.position = 'absolute';
      }
      document.activeElement?.blur();
      window.scrollTo(0, 0);
    });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
    await page.screenshot({ path, fullPage: true, type: 'jpeg', quality: 80 });
  } finally {
    await page.close();
  }
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      slug: { type: 'string' },
      port: { type: 'string' },
      out: { type: 'string' },
      prefix: { type: 'string' },
    },
  });
  const port = Number(values.port);
  if (!values.slug || !/^[a-z0-9-]+$/.test(values.slug) || !Number.isInteger(port) || !values.out) {
    throw new Error(
      'Usage: node scripts/car-post/shots.mjs --slug <slug> --port <n> --out <dir> [--prefix <name>]'
    );
  }
  const base = `http://localhost:${port}/posts/${values.slug}/`;
  try {
    await fetch(base, { method: 'HEAD' });
  } catch {
    throw new Error(`nothing is serving http://localhost:${port}/; start the review server first`);
  }
  const playwright = await loadPlaywright();
  if (!playwright) {
    throw new Error(`Playwright not found (tried 'playwright' and ${GLOBAL_PLAYWRIGHT})`);
  }
  const out = resolve(values.out);
  mkdirSync(out, { recursive: true });
  const prefix = values.prefix ?? values.slug;
  const browser = await playwright.chromium.launch({ channel: 'chrome' });
  try {
    for (const view of VIEWS) {
      const path = join(out, `${prefix}-${view.tag}.jpg`);
      await shoot(browser, `${base}?lang=${view.lang}`, view, path);
      console.log(path);
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`shots: ${error.message.split('\n')[0]}`);
    process.exit(1);
  });
}
