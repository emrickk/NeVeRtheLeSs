// Smaller copies ("variants") of post images, for phones and small screens.
//
// The full-size image keeps its key and URL (at most 2000 px wide). Each
// variant is the same frame at a smaller width, stored on R2 under a width
// prefix in front of the unchanged original key:
//
//   2026/12/ferrari-250-lm-front.webp          the original
//   w1200/2026/12/ferrari-250-lm-front.webp    1200 px wide
//   w800/2026/12/ferrari-250-lm-front.webp     800 px wide
//
// A prefix (not a filename suffix) cannot collide with an uploaded photo's
// own name, and the whole set can be listed or removed on its own.
//
// This module is pure and shared by the upload pipeline (scripts/images/)
// and the build (scripts/rehype/image-srcset.mjs). Which variants exist for
// an image is recorded in src/data/image-dimensions.json as an optional
// third element: "url": [width, height, [800, 1200]].

export const CDN_ORIGIN = 'https://cdn.theneverless.com'

/** Widths a full-size image may get copies at, ascending. */
export const VARIANT_WIDTHS = [800, 1200]

// A copy only a little narrower than the original saves almost nothing.
const MIN_SHRINK = 1.2

/** The variant widths worth making for an original of this width. */
export function variantWidthsFor(originalWidth) {
  if (!Number.isInteger(originalWidth) || originalWidth <= 0) return []
  return VARIANT_WIDTHS.filter((width) => originalWidth >= width * MIN_SHRINK)
}

/** R2 key of one variant of the object at `key`. */
export function variantKey(key, width) {
  if (typeof key !== 'string' || !/\.webp$/i.test(key) || key.startsWith('/')) {
    throw new Error(`variants are WebP only, got key ${JSON.stringify(key)}`)
  }
  if (/^w\d+\//.test(key)) throw new Error(`${key} is already a variant key`)
  if (!VARIANT_WIDTHS.includes(width)) throw new Error(`${width} is not a variant width`)
  return `w${width}/${key}`
}

/** R2 key of a CDN image URL, or null when the URL is not a CDN WebP. */
export function keyFromUrl(url) {
  if (typeof url !== 'string' || !url.startsWith(`${CDN_ORIGIN}/`)) return null
  const key = url.slice(CDN_ORIGIN.length + 1)
  if (!/\.webp$/i.test(key) || /[?#]/.test(key) || /^w\d+\//.test(key)) return null
  return key
}

/** Public URL of one variant of the CDN image at `url`. */
export function variantUrl(url, width) {
  const key = keyFromUrl(url)
  if (key === null) throw new Error(`not a CDN WebP URL: ${url}`)
  return `${CDN_ORIGIN}/${variantKey(key, width)}`
}
