// Build-time responsive candidates for post images. The full-size photo
// (at most 2000 px wide) stays in `src`; when src/data/image-dimensions.json
// records smaller copies for it ("url": [width, height, [800, 1200]]), the
// image gains a `srcset` listing those copies plus the original, and a
// `sizes` that is an UPPER BOUND on the CSS width its pixels are drawn over,
// times WIDE_HEADROOM above the phone breakpoint. Phones then fetch a
// smaller copy, and no screen gets fewer pixels than it shows: when in doubt
// the image is left alone and keeps the full-size file.
//
// Three layout contexts, measured from the CSS (constants below):
// - a plain image in the text column, including the two photos of a
//   before/after slider (<div class="ba-slider">, before-after-slider.css:
//   one box no wider than the column, portraits capped like single ones)
//   and the photos of a versions viewer (<div class="ba-versions">,
//   before-after-versions.css: the same box, the other versions covering
//   the first);
// - an image directly inside <div class="img-grid"> (two columns above
//   600 px, object-fit: cover stretches the shorter image of a row);
// - a gallery tile in <ul class="image-gallery"> (16:9 cover tiles, the odd
//   last tile spans the row).
//
// Runs after rehypeImageGallery (it reads the gallery <ul> structure) and,
// like image-dimensions and image-loading, before rehype-raw, so it handles
// both element images and `<img>` tags inside raw HTML blocks, which it
// edits as text without reparsing them.
//
// An image is skipped (no srcset, no sizes) when its layout width cannot be
// bounded: it already has srcset or sizes; it has width or height attributes
// other than the map's own (rehypeImageDimensions adds those) or an inline
// style beyond a short allowlist; it sits in a container this plugin does
// not model (tables, raw HTML wrappers other than img-grid, ba-slider and
// ba-versions,
// MDX components);
// its img-grid holds anything other than images, an image missing from the
// map, or an author-sized image; or the file carries its own <style> block.
// Notes (src/content/notes) render outside .prose, where every image is a
// block no wider than the column, so all their images use the plain bound.

import { variantUrl } from '../images/variant-urls.mjs';

// Layout numbers, in CSS px. Update these when the CSS they cite changes.
/** Phone breakpoint: post.css `@media (max-width: 600px)` (.post-main
 *  padding) and prose.css `@media (max-width: 600px)` (.img-grid one column). */
export const PHONE_MAX_WIDTH = 600;
/** post.css `.post-main` padding-inline var(--space-4) x 2 at the phone
 *  breakpoint (notes.css `.notes-main` matches). */
export const PHONE_SIDE_PADDING = 32;
/** post.css `.post-main` padding-inline var(--space-6) x 2 above it
 *  (notes.css `.notes-main` matches). */
export const SIDE_PADDING = 48;
/** tokens.css `--max-width-content` (post.css `.prose` max-width). The
 *  .post-main box (`--max-width-wide` 880px minus SIDE_PADDING = 832px) is
 *  wider, so the column stops growing at COLUMN_MAX + SIDE_PADDING. */
export const COLUMN_MAX = 784;
/** Viewport width at which the column reaches COLUMN_MAX. */
export const COLUMN_FULL_AT = COLUMN_MAX + SIDE_PADDING;
/** prose.css `.prose .img-grid` gap var(--space-3). */
export const GRID_GAP = 12;
/** prose.css `.prose ul.image-gallery` gap var(--space-2). */
export const GALLERY_GAP = 8;
/** prose.css `.prose ul.image-gallery img` aspect-ratio 16 / 9. */
export const GALLERY_TILE_RATIO = 16 / 9;
/** Laptops and tablets get a smaller copy only when it has at least 25% more
 *  pixels than the screen draws; phones at PHONE_MAX_WIDTH and below stay
 *  exact because their pixel density hides a near 1:1 resample and the
 *  saving matters most there. Scales the two non-phone terms of `sizes`. */
export const WIDE_HEADROOM = 1.25;

// Inline style declarations that cannot widen an image's drawn pixels
// beyond what the layout model assumes. `--img-ratio` (added by
// image-dimensions.mjs) only feeds a prose.css max-width cap: it narrows.
const SAFE_STYLE_RE =
  /^(?:--img-ratio\s*:\s*\d+(?:\.\d+)?|(?:width|height)\s*:\s*auto|object-fit\s*:\s*(?:contain|cover)|object-position\s*:[^;]*|border(?:-[a-z-]+)?\s*:[^;]*|margin(?:-[a-z-]+)?\s*:[^;]*|display\s*:\s*block)$/i;

// Element ancestors that do not widen an image beyond the text column.
const PLAIN_ANCESTORS = new Set([
  'p',
  'a',
  'em',
  'strong',
  'b',
  'i',
  'del',
  's',
  'span',
  'mark',
  'small',
  'sup',
  'sub',
  'li',
  'ul',
  'ol',
  'blockquote',
]);
// Raw HTML wrappers treated the same way (all inline or narrowing).
const RAW_PLAIN_TAGS = new Set(['p', 'a', 'em', 'strong', 'b', 'i', 'del', 's', 'span']);
// A wrapper div with exactly one of these classes (and no inline style) is
// plain too: before-after-slider.css and before-after-versions.css draw the
// photos at the box width, at most the column.
const PLAIN_WRAPPER_CLASSES = new Set(['ba-slider', 'ba-versions']);
const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const RAW_TOKEN_RE = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>/g;

function attribute(tag, name) {
  const re = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, 'i');
  const match = tag.match(re);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

function hasAttribute(tag, name) {
  return new RegExp(`\\s${name}(?:\\s*=|[\\s/>])`, 'i').test(tag);
}

function decodeEntities(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function escapeAttribute(value) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function classList(value) {
  if (Array.isArray(value)) return value.map(String);
  return typeof value === 'string' ? value.split(/\s+/).filter(Boolean) : [];
}

/** A before/after slider or versions wrapper: exactly the class, no inline style. */
function isPlainWrapper(classes, style) {
  return (
    classes.length === 1 &&
    PLAIN_WRAPPER_CLASSES.has(classes[0]) &&
    (style === undefined || style === null)
  );
}

function styleIsSafe(style) {
  if (style === undefined || style === null) return true;
  if (typeof style !== 'string') return false;
  return style
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .every((part) => SAFE_STYLE_RE.test(part));
}

function entryFor(dimensions, src) {
  if (typeof src !== 'string' || !src) return undefined;
  const entry = dimensions[src] ?? dimensions[src.trim()];
  if (!Array.isArray(entry)) return undefined;
  const [width, height] = entry;
  if (!(width > 0 && height > 0)) return undefined;
  return entry;
}

// Recorded variant widths narrower than the original, ascending, unique.
function variantsOf(entry) {
  const list = entry?.[2];
  if (!Array.isArray(list)) return [];
  const widths = list.filter((w) => Number.isInteger(w) && w > 0 && w < entry[0]);
  return [...new Set(widths)].sort((a, b) => a - b);
}

// Round up to 4 decimals, ignoring float noise just above a round value.
function ceil4(value) {
  return Math.ceil(value * 10000 - 1e-6) / 10000;
}

function vwTerm(subtract, multiplier) {
  const base = `100vw - ${subtract}px`;
  return multiplier === 1 ? `calc(${base})` : `calc((${base}) * ${multiplier})`;
}

/**
 * The `sizes` value for one image. A slot is the share of the column an
 * image's box takes: ((column - gap) * fraction). `factor` is how much wider
 * than its box the image's pixels are drawn (object-fit: cover).
 * @param {{ fraction: number, gap: number, factor: number }} phone
 * @param {{ fraction: number, gap: number, factor: number }} wide
 */
export function sizesFor(phone, wide) {
  const phoneMul = ceil4(phone.fraction * phone.factor);
  const wideMul = ceil4(wide.fraction * wide.factor * WIDE_HEADROOM);
  const fixed = Math.ceil(
    (COLUMN_MAX - wide.gap) * wide.fraction * wide.factor * WIDE_HEADROOM - 1e-6
  );
  return [
    `(max-width: ${PHONE_MAX_WIDTH}px) ${vwTerm(PHONE_SIDE_PADDING + phone.gap, phoneMul)}`,
    `(max-width: ${COLUMN_FULL_AT}px) ${vwTerm(SIDE_PADDING + wide.gap, wideMul)}`,
    `${fixed}px`,
  ].join(', ');
}

const PLAIN = { fraction: 1, gap: 0, factor: 1 };

/**
 * @param {{ dimensions?: Record<string, [number, number] | [number, number, number[]]> }} [options]
 */
export default function rehypeImageSrcset(options = {}) {
  const dimensions = options.dimensions ?? {};

  return (tree, file) => {
    // A post's own <style> block can change any layout rule modelled here.
    let ownStyle = false;
    const scan = (node) => {
      if (node.type === 'raw' && typeof node.value === 'string' && /<style\b/i.test(node.value)) {
        ownStyle = true;
      }
      if (node.type === 'element' && node.tagName === 'style') ownStyle = true;
      for (const child of node.children ?? []) scan(child);
    };
    scan(tree);
    if (ownStyle) return;

    const isNote = /(?:^|[\\/])src[\\/]content[\\/]notes[\\/]/.test(file?.path ?? '');

    /** Every image found, in document order. */
    const images = [];
    const grids = [];
    // Raw HTML tags left open across raw nodes, e.g. a `<div class="img-grid">`
    // block whose images were written as separate Markdown paragraphs.
    const rawStack = [];

    const poisonOpenGrids = () => {
      for (const entry of rawStack) if (entry.grid) entry.grid.poisoned = true;
    };

    const elementContext = (ancestors, node) => {
      if (isNote)
        return ancestors.every((a) => a.type === 'element' || a.type === 'root') ? 'plain' : null;
      let i = ancestors.length - 1;
      if (node) {
        // Gallery tile: ul.image-gallery > li > (p >)? img
        let j = i;
        if (ancestors[j]?.tagName === 'p') j--;
        const li = ancestors[j];
        const ul = ancestors[j - 1];
        if (
          li?.type === 'element' &&
          li.tagName === 'li' &&
          ul?.type === 'element' &&
          ul.tagName === 'ul' &&
          classList(ul.properties?.className).includes('image-gallery')
        ) {
          const items = (ul.children ?? []).filter((c) => c.type === 'element');
          const oddLast = items.length % 2 === 1 && items[items.length - 1] === li;
          const above = ancestors.slice(0, j - 1);
          if (!above.every(isPlainAncestor)) return null;
          return { gallery: true, oddLast };
        }
      }
      for (; i >= 0; i--) if (!isPlainAncestor(ancestors[i])) return null;
      return 'plain';
    };

    const isPlainAncestor = (node) => {
      if (node.type === 'root') return true;
      if (node.type !== 'element') return false;
      const classes = classList(node.properties?.className);
      if (node.tagName === 'div') return isPlainWrapper(classes, node.properties?.style);
      if (!PLAIN_ANCESTORS.has(node.tagName)) return false;
      return !classes.includes('image-gallery');
    };

    const onImage = (node, ancestors) => {
      if (rawStack.length) {
        poisonOpenGrids();
        return;
      }
      const context = elementContext(ancestors, node);
      if (!context) return;
      const props = node.properties ?? {};
      images.push({
        kind: 'element',
        node,
        context,
        src: props.src,
        width: props.width,
        height: props.height,
        style: props.style,
        hasCandidates: props.srcSet !== undefined || props.sizes !== undefined,
      });
    };

    const onRaw = (node, ancestors) => {
      if (typeof node.value !== 'string') return;
      const value = node.value;
      const outer = isNote || ancestors.every(isPlainAncestor);
      let last = 0;
      for (const match of value.matchAll(RAW_TOKEN_RE)) {
        const text = value.slice(last, match.index);
        last = match.index + match[0].length;
        const top = rawStack[rawStack.length - 1];
        if (top?.grid && text.trim()) top.grid.poisoned = true;
        if (!match[2]) continue; // comment
        const closing = match[1] === '/';
        const tag = match[0];
        const name = match[2].toLowerCase();

        if (name === 'img' && !closing) {
          let context = null;
          if (outer && rawStack.every((e) => isNote || e.plain || RAW_PLAIN_TAGS.has(e.name))) {
            context = 'plain';
          } else if (
            outer &&
            top?.grid &&
            rawStack.slice(0, -1).every((e) => RAW_PLAIN_TAGS.has(e.name))
          ) {
            context = { grid: top.grid };
          } else {
            poisonOpenGrids();
          }
          if (!context) continue;
          const src = attribute(tag, 'src');
          const width = attribute(tag, 'width');
          const height = attribute(tag, 'height');
          const style = attribute(tag, 'style');
          const record = {
            kind: 'raw',
            node,
            index: match.index,
            tag,
            context,
            src: src === undefined ? undefined : decodeEntities(src),
            width: width === undefined ? undefined : decodeEntities(width),
            height: height === undefined ? undefined : decodeEntities(height),
            style: style === undefined ? undefined : decodeEntities(style),
            hasCandidates: hasAttribute(tag, 'srcset') || hasAttribute(tag, 'sizes'),
          };
          images.push(record);
          if (context.grid) context.grid.members.push(record);
          continue;
        }
        if (VOID_TAGS.has(name) || /\/>$/.test(tag)) {
          if (top?.grid) top.grid.poisoned = true;
          continue;
        }
        if (closing) {
          const at = rawStack.map((e) => e.name).lastIndexOf(name);
          if (at !== -1) rawStack.length = at;
          continue;
        }
        if (top?.grid) top.grid.poisoned = true;
        let grid = null;
        let plain = false;
        if (name === 'div') {
          const classes = decodeEntities(attribute(tag, 'class') ?? '')
            .split(/\s+/)
            .filter(Boolean);
          const style = attribute(tag, 'style');
          if (classes.length === 1 && classes[0] === 'img-grid' && style === undefined && !isNote) {
            grid = { members: [], poisoned: false };
            grids.push(grid);
          }
          plain = isPlainWrapper(classes, style);
        }
        rawStack.push({ name, grid, plain });
      }
      const tail = value.slice(last);
      const top = rawStack[rawStack.length - 1];
      if (top?.grid && tail.trim()) top.grid.poisoned = true;
    };

    const visit = (node, ancestors) => {
      if (node.type === 'element' && node.tagName === 'img') onImage(node, ancestors);
      else if (node.type === 'raw') onRaw(node, ancestors);
      else if (node.type === 'text' && node.value.trim()) {
        const top = rawStack[rawStack.length - 1];
        if (top?.grid) top.grid.poisoned = true;
      }
      const next = [...ancestors, node];
      for (const child of node.children ?? []) visit(child, next);
    };
    visit(tree, []);

    // Any open raw tag at the end means the structure was not understood.
    for (const entry of rawStack) if (entry.grid) entry.grid.poisoned = true;

    const authorSized = (record, entry) => {
      if (!styleIsSafe(record.style)) return true;
      if (record.width !== undefined && String(record.width) !== String(entry?.[0])) return true;
      if (record.height !== undefined && String(record.height) !== String(entry?.[1])) return true;
      return false;
    };

    // Grid row height: the tallest image's height-to-width ratio (every image
    // of a grid is assumed to share a row with every other, which only
    // over-estimates).
    for (const grid of grids) {
      grid.maxRatio = 0;
      for (const member of grid.members) {
        const entry = entryFor(dimensions, member.src);
        if (!entry || authorSized(member, entry)) {
          grid.poisoned = true;
          break;
        }
        grid.maxRatio = Math.max(grid.maxRatio, entry[1] / entry[0]);
      }
    }

    const rawEdits = new Map();

    for (const record of images) {
      if (record.hasCandidates) continue;
      const entry = entryFor(dimensions, record.src);
      const variants = variantsOf(entry);
      if (!variants.length || authorSized(record, entry)) continue;
      const [width, height] = entry;

      let phone = PLAIN;
      let wide = PLAIN;
      const { context } = record;
      if (context?.grid) {
        if (context.grid.poisoned) continue;
        const factor = Math.max(1, (context.grid.maxRatio * width) / height);
        wide = { fraction: 0.5, gap: GRID_GAP, factor };
      } else if (context?.gallery) {
        const factor = Math.max(1, width / height / GALLERY_TILE_RATIO);
        const slot = context.oddLast
          ? { fraction: 1, gap: 0, factor }
          : { fraction: 0.5, gap: GALLERY_GAP, factor };
        phone = slot;
        wide = slot;
      }

      let urls;
      try {
        urls = variants.map((w) => `${variantUrl(record.src, w)} ${w}w`);
      } catch {
        continue; // not a CDN WebP URL
      }
      const srcset = [...urls, `${record.src} ${width}w`].join(', ');
      const sizes = sizesFor(phone, wide);

      if (record.kind === 'element') {
        record.node.properties.srcSet = srcset;
        record.node.properties.sizes = sizes;
      } else {
        const edits = rawEdits.get(record.node) ?? [];
        edits.push({ index: record.index, tag: record.tag, srcset, sizes });
        rawEdits.set(record.node, edits);
      }
    }

    for (const [node, edits] of rawEdits) {
      let value = node.value;
      for (const edit of edits.sort((a, b) => b.index - a.index)) {
        const tag = edit.tag.replace(
          /^<img\b/i,
          `<img srcset="${escapeAttribute(edit.srcset)}" sizes="${escapeAttribute(edit.sizes)}"`
        );
        value = value.slice(0, edit.index) + tag + value.slice(edit.index + edit.tag.length);
      }
      node.value = value;
    }
  };
}
