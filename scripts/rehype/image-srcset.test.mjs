import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, pbkdf2Sync } from 'node:crypto';
import { toHtml } from 'hast-util-to-html';
import rehypeImageDimensions from './image-dimensions.mjs';
import rehypeImageGallery from './image-gallery.mjs';
import rehypeImageSrcset, { WIDE_HEADROOM, sizesFor } from './image-srcset.mjs';
import rehypeProtectedContent, { PBKDF2_ITERATIONS } from './protected-content.mjs';

const CDN = 'https://cdn.theneverless.com';
const WIDE = `${CDN}/2026/12/wide.webp`; // 2000x1333 (3:2), 800 + 1200
const WIDE2 = `${CDN}/2026/12/wide2.webp`; // 2000x1333 (3:2), 800 + 1200
const TALL = `${CDN}/2026/12/tall.webp`; // 1500x2000 (3:4), 800 + 1200
const NARROW = `${CDN}/2026/12/narrow.webp`; // 1200x800, 800 only
const PANO = `${CDN}/2026/12/pano.webp`; // 2000x667 (3:1), 800 + 1200
const PLAIN_ONLY = `${CDN}/2026/12/plain.webp`; // 2000x1333, no variants
const AMP = `${CDN}/2026/12/a&b.webp`; // 2000x1333, 800 + 1200
const MISSING = `${CDN}/2026/12/missing.webp`;

const dimensions = {
  [WIDE]: [2000, 1333, [800, 1200]],
  [WIDE2]: [2000, 1333, [800, 1200]],
  [TALL]: [1500, 2000, [800, 1200]],
  [NARROW]: [1200, 800, [800]],
  [PANO]: [2000, 667, [800, 1200]],
  [PLAIN_ONLY]: [2000, 1333],
  [AMP]: [2000, 1333, [800, 1200]],
};

const el = (tagName, properties = {}, children = []) => ({
  type: 'element',
  tagName,
  properties,
  children,
});
const raw = (value) => ({ type: 'raw', value });
const img = (src, extra = {}) => el('img', { src, alt: '', ...extra });
const p = (...children) => el('p', {}, children);
const root = (...children) => ({ type: 'root', children });
const w = (src, width) => src.replace(`${CDN}/`, `${CDN}/w${width}/`);

const PLAIN_SIZES = sizesFor(
  { fraction: 1, gap: 0, factor: 1 },
  { fraction: 1, gap: 0, factor: 1 }
);

function run(tree, { file = { path: 'src/content/posts/x.md' }, map = dimensions } = {}) {
  rehypeImageDimensions({ dimensions: map, warn: () => {} })(tree, file);
  rehypeImageGallery()(tree);
  rehypeImageSrcset({ dimensions: map })(tree, file);
  return toHtml(tree, { allowDangerousHtml: true });
}

// Evaluate a sizes value at one viewport width, as a browser would.
function evaluate(sizes, vw) {
  for (const part of sizes.split(/,\s*(?![^()]*\))/)) {
    const m = part.match(/^\(max-width: (\d+)px\) (.+)$/);
    const length = m ? m[2] : part;
    if (m && vw > Number(m[1])) continue;
    const fixed = length.match(/^(\d+(?:\.\d+)?)px$/);
    if (fixed) return Number(fixed[1]);
    const calc = length.match(/^calc\(\(?100vw - (\d+)px\)?(?: \* ([\d.]+))?\)$/);
    assert.ok(calc, `unparsed length ${length}`);
    return (vw - Number(calc[1])) * Number(calc[2] ?? 1);
  }
  throw new Error('no match');
}

test('sizes constants: plain column bound at each breakpoint, with wide headroom', () => {
  const s = sizesFor({ fraction: 1, gap: 0, factor: 1 }, { fraction: 1, gap: 0, factor: 1 });
  assert.equal(
    s,
    '(max-width: 600px) calc(100vw - 32px), (max-width: 832px) calc((100vw - 48px) * 1.25), 980px'
  );
  assert.equal(evaluate(s, 390), 358);
  assert.equal(evaluate(s, 768), 900);
  assert.equal(evaluate(s, 1280), 980);
});

test('the wide headroom scales only the terms above the phone breakpoint', () => {
  assert.equal(WIDE_HEADROOM, 1.25);
  const slot = { fraction: 0.5, gap: 8, factor: 1.2 };
  const [phone, mid, fixed] = sizesFor(slot, slot).split(/,\s*(?![^()]*\))/);
  // Phone term is the exact bound: (vw - 32 - 8) * 0.5 * 1.2.
  assert.equal(phone, '(max-width: 600px) calc((100vw - 40px) * 0.6)');
  // Wide terms: 0.6 * 1.25 = 0.75; (784 - 8) * 0.6 * 1.25 = 582.
  assert.equal(mid, '(max-width: 832px) calc((100vw - 56px) * 0.75)');
  assert.equal(fixed, '582px');
  for (const vw of [601, 700, 832]) {
    assert.equal(evaluate(sizesFor(slot, slot), vw), (vw - 56) * 0.6 * WIDE_HEADROOM);
  }
  assert.equal(evaluate(sizesFor(slot, slot), 390), (390 - 40) * 0.6);
});

test('an element image with variants gets srcset (original last) and sizes; src is unchanged', () => {
  const a = img(WIDE);
  run(root(p(a)));
  assert.equal(a.properties.src, WIDE);
  assert.equal(a.properties.srcSet, `${w(WIDE, 800)} 800w, ${w(WIDE, 1200)} 1200w, ${WIDE} 2000w`);
  assert.equal(a.properties.sizes, PLAIN_SIZES);
  assert.equal(
    PLAIN_SIZES,
    '(max-width: 600px) calc(100vw - 32px), (max-width: 832px) calc((100vw - 48px) * 1.25), 980px'
  );
});

test('a raw img tag with variants gets srcset and sizes, escaped', () => {
  const html = run(root(raw(`<img src="${WIDE}" alt="a" loading="lazy" />`)));
  const srcset = `${w(WIDE, 800)} 800w, ${w(WIDE, 1200)} 1200w, ${WIDE} 2000w`;
  assert.equal(
    html,
    `<img srcset="${srcset}" sizes="${PLAIN_SIZES}" width="2000" height="1333" src="${WIDE}" alt="a" loading="lazy" />`
  );
});

test('raw attribute values with & are HTML-escaped', () => {
  const encoded = AMP.replace('&', '&amp;');
  const html = run(root(raw(`<img src="${encoded}" alt="x">`)));
  assert.match(html, new RegExp(`srcset="${CDN}/w800/2026/12/a&amp;b\\.webp 800w, `));
  assert.match(html, /a&amp;b\.webp 2000w"/);
  assert.ok(!/a&b/.test(html));
  // Element images are escaped by the serializer.
  const elHtml = run(root(p(img(AMP))));
  assert.match(elHtml, /srcset="[^"]*w800\/2026\/12\/a&#x26;b\.webp 800w/);
});

test('no recorded variants: untouched', () => {
  const a = img(PLAIN_ONLY);
  const html = run(root(p(a), raw(`<img src="${PLAIN_ONLY}">`), p(img(MISSING))));
  assert.equal(a.properties.srcSet, undefined);
  assert.equal(a.properties.sizes, undefined);
  assert.ok(!/srcset|sizes/.test(html));
});

test('an original narrower than 1440 gets only the 800 copy', () => {
  const a = img(NARROW);
  run(root(p(a)));
  assert.equal(a.properties.srcSet, `${w(NARROW, 800)} 800w, ${NARROW} 1200w`);
  assert.equal(
    a.properties.sizes,
    sizesFor({ fraction: 1, gap: 0, factor: 1 }, { fraction: 1, gap: 0, factor: 1 })
  );
});

test('existing srcset or sizes is left alone', () => {
  const a = img(WIDE, { srcSet: 'x.webp 1x' });
  const b = img(WIDE2, { sizes: '100px' });
  const html = run(
    root(
      p(a),
      p(b),
      raw(`<img src="${WIDE}" srcset="y.webp 1x">`),
      raw(`<img src="${WIDE}" sizes="10px">`)
    )
  );
  assert.equal(a.properties.srcSet, 'x.webp 1x');
  assert.equal(a.properties.sizes, undefined);
  assert.equal(b.properties.srcSet, undefined);
  assert.equal(b.properties.sizes, '100px');
  assert.equal((html.match(/srcset=/g) ?? []).length, 2);
  assert.equal((html.match(/sizes=/g) ?? []).length, 2);
});

test('author-sized images are left alone; map-added width and height are not author sizing', () => {
  const sized = img(WIDE, { width: 600 });
  const styled = img(WIDE2, { style: 'width: 50%' });
  const cropped = img(WIDE, { style: 'width: 100%; aspect-ratio: 9 / 1; object-fit: cover;' });
  const auto = img(WIDE2, { style: 'height: auto;' });
  const html = run(
    root(
      p(sized),
      p(styled),
      p(cropped),
      p(auto, { type: 'text', value: ' caption' }),
      raw(`<img src="${WIDE}" height="10">`),
      raw(`<img src="${WIDE}" style="max-width:none">`)
    )
  );
  for (const image of [sized, styled, cropped]) assert.equal(image.properties.srcSet, undefined);
  assert.equal(auto.properties.sizes, PLAIN_SIZES);
  assert.equal(auto.properties.width, 2000);
  assert.equal((html.match(/srcset=/g) ?? []).length, 1);
});

test('portraits keep their srcset next to --img-ratio; other custom properties do not count', () => {
  const portrait = img(TALL);
  const styled = img(WIDE, { style: 'height: auto; --img-ratio: 0.75' });
  const other = img(WIDE2, { style: '--zoom: 2' });
  const html = run(
    root(
      p(portrait),
      p(styled, { type: 'text', value: ' caption' }),
      p(other),
      raw(`<img src="${TALL}" style="height: auto;">`)
    )
  );
  assert.equal(portrait.properties.style, '--img-ratio: 0.75');
  assert.equal(portrait.properties.sizes, PLAIN_SIZES);
  assert.equal(styled.properties.sizes, PLAIN_SIZES);
  assert.equal(other.properties.srcSet, undefined);
  assert.match(
    html,
    /<img srcset="[^"]+" sizes="[^"]+" width="1500" height="2000" src="[^"]+tall\.webp" style="height: auto; --img-ratio: 0\.75">/
  );
});

test('an image inside a link still gets srcset; one inside a table does not', () => {
  const linked = img(WIDE);
  const inTable = img(WIDE2);
  run(
    root(
      p(el('a', { href: '/x' }, [linked])),
      el('table', {}, [el('tr', {}, [el('td', {}, [inTable])])])
    )
  );
  assert.equal(linked.properties.sizes, PLAIN_SIZES);
  assert.equal(inTable.properties.srcSet, undefined);
});

const grid = (...srcs) =>
  raw(
    `<div class="img-grid">\n${srcs.map((s) => `<img src="${s}" alt="" loading="lazy" />`).join('\n')}\n</div>`
  );
const sizesOf = (html) => [...html.matchAll(/ sizes="([^"]*)"/g)].map((m) => m[1]);

test('img-grid pair of two landscapes: half column, factor 1', () => {
  const html = run(root(grid(WIDE, WIDE2)));
  const expected = sizesFor(
    { fraction: 1, gap: 0, factor: 1 },
    { fraction: 0.5, gap: 12, factor: 1 }
  );
  assert.deepEqual(sizesOf(html), [expected, expected]);
  // 386 px cell: (784 - 12) / 2; (vw - 48 - 12) / 2 between the breakpoints;
  // both times the 1.25 headroom (482.5 rounds up to 483).
  assert.equal(
    expected,
    '(max-width: 600px) calc(100vw - 32px), (max-width: 832px) calc((100vw - 60px) * 0.625), 483px'
  );
});

test('img-grid landscape + portrait: the landscape is stretched to the portrait row height', () => {
  const html = run(root(grid(WIDE, TALL)));
  const [landscape, portrait] = sizesOf(html);
  // Row height ratio is 2000/1500 = 1.3333; the 3:2 landscape is drawn
  // 1.3333 * 2000 / 1333 = 2.0005 times its cell width.
  const factor = (2000 / 1500) * (2000 / 1333);
  assert.ok(Math.abs(factor - 2.0005) < 1e-4);
  assert.equal(
    landscape,
    sizesFor({ fraction: 1, gap: 0, factor: 1 }, { fraction: 0.5, gap: 12, factor })
  );
  assert.equal(
    sizesFor({ fraction: 1, gap: 0, factor: 1 }, { fraction: 0.5, gap: 12, factor }),
    '(max-width: 600px) calc(100vw - 32px), (max-width: 832px) calc((100vw - 60px) * 1.2504), 966px'
  );
  // The portrait sets the row height: factor 1.
  assert.equal(
    portrait,
    sizesFor({ fraction: 1, gap: 0, factor: 1 }, { fraction: 0.5, gap: 12, factor: 1 })
  );
});

test('img-grid with an image missing from the map: no image in it gets srcset', () => {
  const html = run(root(grid(WIDE, MISSING), grid(WIDE, PLAIN_ONLY)));
  // The second grid's members are all mapped, so WIDE there gets one.
  assert.equal((html.match(/srcset=/g) ?? []).length, 1);
  assert.ok(
    html.startsWith(`<div class="img-grid">\n<img width="2000" height="1333" src="${WIDE}"`)
  );
});

test('img-grid with extra classes, extra content or Markdown images between raw tags is skipped', () => {
  const html = run(
    root(
      raw(
        `<div class="img-grid car-models-pair">\n<img src="${WIDE}">\n<img src="${WIDE2}">\n</div>`
      ),
      raw(`<div class="img-grid">\n<img src="${WIDE}">\n<p>caption</p>\n</div>`),
      raw(`<div class="img-grid">\n<img src="${WIDE}"> text\n</div>`)
    )
  );
  assert.ok(!/srcset/.test(html));
  const md = img(WIDE2);
  const tree = root(
    raw('<div class="img-grid">'),
    p(md),
    raw(`<img src="${WIDE}">\n</div>`),
    p(img(WIDE))
  );
  const out = run(tree);
  assert.equal(md.properties.srcSet, undefined);
  assert.equal((out.match(/srcset=/g) ?? []).length, 1); // only the trailing plain image
});

const slider = (before, after, attrs = '') =>
  raw(
    `<div class="ba-slider"${attrs}>\n  <img src="${before}" alt="before" loading="lazy" />\n` +
      `  <img src="${after}" alt="after" loading="lazy" />\n</div>`
  );

test('ba-slider: both photos get the plain bound, with width, height and --img-ratio', () => {
  const html = run(root(slider(TALL, TALL), slider(WIDE, WIDE2)));
  assert.deepEqual(sizesOf(html), [PLAIN_SIZES, PLAIN_SIZES, PLAIN_SIZES, PLAIN_SIZES]);
  const tags = html.match(/<img\b[^>]*>/g);
  assert.equal(tags.length, 4);
  for (const tag of tags.slice(0, 2)) {
    assert.match(tag, /width="1500" height="2000"/);
    assert.match(tag, /style="--img-ratio: 0\.75"/);
    assert.match(tag, /srcset="[^"]*w800\/2026\/12\/tall\.webp 800w/);
  }
  for (const tag of tags.slice(2)) {
    assert.match(tag, /width="2000" height="1333"/);
    assert.doesNotMatch(tag, /--img-ratio/);
  }
  // The wrapper is kept as written, with the label attributes.
  assert.ok(html.startsWith('<div class="ba-slider">\n  <img '));
});

test('ba-slider: label attributes are fine; extra classes or an inline style are not modelled', () => {
  const html = run(
    root(
      slider(WIDE, WIDE2, ' data-before="2024 edit" data-after-zh="之后"'),
      slider(WIDE, WIDE2, ' style="width: 150%"'),
      raw(`<div class="ba-slider wide">\n<img src="${WIDE}">\n<img src="${WIDE2}">\n</div>`)
    )
  );
  assert.deepEqual(sizesOf(html), [PLAIN_SIZES, PLAIN_SIZES]);
});

test('ba-slider: the element form is a plain wrapper too', () => {
  const before = img(TALL);
  const after = img(TALL);
  run(root(el('div', { className: ['ba-slider'] }, [before, after])));
  assert.equal(before.properties.sizes, PLAIN_SIZES);
  assert.equal(after.properties.sizes, PLAIN_SIZES);
  assert.equal(after.properties.style, '--img-ratio: 0.75');
  const styled = img(WIDE);
  run(root(el('div', { className: ['ba-slider'], style: 'width: 150%' }, [styled, img(WIDE2)])));
  assert.equal(styled.properties.srcSet, undefined);
});

const versions = (srcs, attrs = '') =>
  raw(
    `<div class="ba-versions"${attrs}>\n` +
      srcs
        .map(
          (src, i) =>
            `  <img src="${src}" alt="v${i}" data-label="V${i}" data-label-zh="版${i}" ` +
            `data-note="note ${i}" data-note-zh="说明 ${i}" loading="lazy" />\n`
        )
        .join('') +
      '</div>'
  );

test('ba-versions: every photo gets the plain bound, with width, height and --img-ratio', () => {
  const html = run(root(versions([TALL, TALL, TALL]), versions([WIDE, WIDE2, WIDE, WIDE2])));
  assert.deepEqual(sizesOf(html), Array(7).fill(PLAIN_SIZES));
  const tags = html.match(/<img\b[^>]*>/g);
  assert.equal(tags.length, 7);
  for (const tag of tags.slice(0, 3)) {
    assert.match(tag, /width="1500" height="2000"/);
    assert.match(tag, /style="--img-ratio: 0\.75"/);
    assert.match(tag, /srcset="[^"]*w800\/2026\/12\/tall\.webp 800w/);
  }
  for (const tag of tags.slice(3)) {
    assert.match(tag, /width="2000" height="1333"/);
    assert.doesNotMatch(tag, /--img-ratio/);
  }
  // The wrapper and the label and note attributes are kept as written.
  assert.ok(html.startsWith('<div class="ba-versions">\n  <img '));
  assert.match(html, /data-label-zh="版0" data-note="note 0" data-note-zh="说明 0"/);
});

test('ba-versions: extra classes or an inline style are not modelled', () => {
  const html = run(
    root(
      versions([WIDE, WIDE2, WIDE], ' style="width: 150%"'),
      raw(`<div class="ba-versions wide">\n<img src="${WIDE}">\n<img src="${WIDE2}">\n</div>`),
      versions([WIDE, WIDE2, WIDE])
    )
  );
  assert.deepEqual(sizesOf(html), [PLAIN_SIZES, PLAIN_SIZES, PLAIN_SIZES]);
});

test('ba-versions: the element form is a plain wrapper too', () => {
  const first = img(TALL);
  const last = img(TALL);
  run(root(el('div', { className: ['ba-versions'] }, [first, img(TALL), last])));
  assert.equal(first.properties.sizes, PLAIN_SIZES);
  assert.equal(last.properties.sizes, PLAIN_SIZES);
  assert.equal(last.properties.style, '--img-ratio: 0.75');
  const styled = img(WIDE);
  run(root(el('div', { className: ['ba-versions'], style: 'width: 150%' }, [styled, img(WIDE2)])));
  assert.equal(styled.properties.srcSet, undefined);
});

test('a post with its own <style> block gets no srcset anywhere', () => {
  const a = img(WIDE);
  run(root(p(a), raw('<style>.prose img { width: 200% }</style>')));
  assert.equal(a.properties.srcSet, undefined);
});

const gallery = (...srcs) =>
  el(
    'ul',
    { className: ['image-gallery'], role: 'list' },
    srcs.map((s) => el('li', {}, [img(s)]))
  );

test('gallery tiles: 3:2 factor 1, panorama stretched, odd last tile spans the column', () => {
  const tree = root(gallery(WIDE, PANO, WIDE2));
  run(tree);
  const [a, b, c] = tree.children[0].children.map((li) => li.children[0].properties.sizes);
  const half = (factor) => ({ fraction: 0.5, gap: 8, factor });
  assert.equal(a, sizesFor(half(1), half(1)));
  assert.equal(
    sizesFor(half(1), half(1)),
    '(max-width: 600px) calc((100vw - 40px) * 0.5), (max-width: 832px) calc((100vw - 56px) * 0.625), 485px'
  );
  // 3:1 panorama in a 16:9 tile: drawn (2000/667) / (16/9) = 1.6867 times wider.
  const pano = 2000 / 667 / (16 / 9);
  assert.equal(b, sizesFor(half(pano), half(pano)));
  assert.equal(sizesFor(half(pano), half(pano)).split(', ').pop(), '819px');
  const full = { fraction: 1, gap: 0, factor: 1 };
  assert.equal(c, sizesFor(full, full));
});

test('a Rule B paragraph run becomes gallery tiles; an even gallery has no full-row tile', () => {
  const tree = root(p(img(WIDE)), p(img(WIDE2)), p(img(TALL)), p(img(WIDE)));
  run(tree);
  const ul = tree.children[0];
  assert.equal(ul.tagName, 'ul');
  for (const li of ul.children) assert.match(li.children[0].properties.sizes, /0\.\d+\), \d+px$/);
});

test('notes use the plain bound everywhere', () => {
  const tree = root(gallery(WIDE, PANO, WIDE2));
  run(tree, { file: { path: '/repo/src/content/notes/1.md' } });
  for (const li of tree.children[0].children)
    assert.equal(li.children[0].properties.sizes, PLAIN_SIZES);
  const html = run(root(grid(WIDE, TALL)), { file: { path: '/repo/src/content/notes/1.md' } });
  assert.deepEqual(sizesOf(html), [
    PLAIN_SIZES,
    sizesFor({ fraction: 1, gap: 0, factor: 1 }, { fraction: 1, gap: 0, factor: 1 }),
  ]);
});

test('a 3-element map entry still gives width and height', () => {
  const a = img(WIDE);
  const html = run(root(p(a), raw(`<img src="${TALL}">`)));
  assert.equal(a.properties.width, 2000);
  assert.equal(a.properties.height, 1333);
  assert.match(
    html,
    /<img srcset="[^"]*" sizes="[^"]*" width="1500" height="2000" style="--img-ratio: 0.75" src=/
  );
});

test('srcset and sizes survive protected-post encryption', () => {
  const password = 'test-password';
  const tree = root(p(img(WIDE)), grid(WIDE, WIDE2));
  const file = {
    path: 'src/content/posts/x.md',
    data: { astro: { frontmatter: { protected: true } } },
  };
  run(tree, { file });
  rehypeProtectedContent({ password })(tree, file);
  const props = tree.children[0].properties;
  const salt = Buffer.from(props.dataSalt, 'base64');
  const key = pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, 32, 'sha256');
  const data = Buffer.from(props.dataCt, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(props.dataIv, 'base64'));
  decipher.setAuthTag(data.subarray(-16));
  const html = Buffer.concat([decipher.update(data.subarray(0, -16)), decipher.final()]).toString(
    'utf8'
  );
  assert.equal((html.match(/srcset="/g) ?? []).length, 3);
  assert.equal((html.match(/ sizes="/g) ?? []).length, 3);
});
