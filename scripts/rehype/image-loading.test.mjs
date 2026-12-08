import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toHtml } from 'hast-util-to-html';
import rehypeImageDimensions from './image-dimensions.mjs';
import rehypeImageGallery from './image-gallery.mjs';
import rehypeImageLoading from './image-loading.mjs';

const A = 'https://cdn.theneverless.com/2026/07/a.webp';
const B = 'https://cdn.theneverless.com/2026/07/b.webp';
const C = 'https://cdn.theneverless.com/2026/07/c.webp';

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

function run(tree) {
  rehypeImageLoading()(tree);
  return toHtml(tree, { allowDangerousHtml: true });
}

test('the first markdown image is eager and high priority, later ones lazy', () => {
  const a = img(A);
  const b = img(B);
  const c = img(C);
  run(root(p(a), p(b), p(c)));
  assert.equal(a.properties.loading, 'eager');
  assert.equal(a.properties.fetchPriority, 'high');
  assert.equal(b.properties.loading, 'lazy');
  assert.equal(b.properties.fetchPriority, undefined);
  assert.equal(c.properties.loading, 'lazy');
  for (const image of [a, b, c]) assert.equal(image.properties.decoding, 'async');
});

test('the attributes serialize as loading, fetchpriority and decoding', () => {
  const html = run(root(p(img(A)), p(img(B))));
  assert.match(html, /<img src="[^"]+a\.webp" alt="" loading="eager" fetchpriority="high" decoding="async">/);
  assert.match(html, /<img src="[^"]+b\.webp" alt="" loading="lazy" decoding="async">/);
});

test('an author-written lazy on the first image becomes eager; later values are kept', () => {
  const a = img(A, { loading: 'lazy' });
  const b = img(B, { loading: 'eager', decoding: 'sync' });
  run(root(p(a), p(b)));
  assert.equal(a.properties.loading, 'eager');
  assert.equal(a.properties.fetchPriority, 'high');
  assert.equal(b.properties.loading, 'eager');
  assert.equal(b.properties.decoding, 'sync');
});

test('raw HTML img tags follow document order with element images', () => {
  const tree = root(
    raw(`<div class="img-grid">\n<img src="${A}" alt="a" loading="lazy" />\n<img src="${B}" alt="b" loading="lazy" />\n</div>`),
    p(img(C)),
  );
  const html = run(tree);
  assert.match(html, new RegExp(`<img loading="eager" fetchpriority="high" decoding="async" src="${A}" alt="a" />`));
  assert.match(html, new RegExp(`<img decoding="async" src="${B}" alt="b" loading="lazy" />`));
  assert.equal(tree.children[1].children[0].properties.loading, 'lazy');
  assert.equal(tree.children[1].children[0].properties.fetchPriority, undefined);
});

test('raw img tags without loading gain lazy; their own decoding is kept', () => {
  const html = run(root(p(img(A)), raw(`<img src="${B}" decoding="sync">`)));
  assert.match(html, new RegExp(`<img loading="lazy" src="${B}" decoding="sync">`));
});

test('a raw first image keeps an author fetchpriority and drops only the loading attribute', () => {
  const html = run(root(raw(`<img src="${A}" loading=lazy fetchpriority="low" data-loading="x">`)));
  assert.equal(
    html,
    `<img loading="eager" decoding="async" src="${A}" fetchpriority="low" data-loading="x">`,
  );
});

test('a body with no images is unchanged', () => {
  const tree = root(p({ type: 'text', value: 'text only' }), raw('<div>no image</div>'));
  assert.equal(run(tree), '<p>text only</p><div>no image</div>');
});

test('the full pipeline order keeps sizes and galleries', () => {
  const tree = root(p(img(A)), p(img(B)), p(img(C)), raw(`<img src="${A}">`));
  const dimensions = { [A]: [2000, 1333], [B]: [1500, 2000], [C]: [1200, 800] };
  rehypeImageDimensions({ dimensions, warn: () => {} })(tree, { path: 'x.md' });
  rehypeImageGallery()(tree);
  const html = run(tree);
  assert.match(html, /<ul class="image-gallery"/);
  assert.match(html, /width="2000" height="1333" loading="eager" fetchpriority="high" decoding="async"/);
  assert.equal((html.match(/loading="lazy"/g) ?? []).length, 3);
  assert.match(html, /<img loading="lazy" decoding="async" width="2000" height="1333" src=/);
});
