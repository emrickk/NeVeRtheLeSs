// Build-time loading hints for post images. Markdown `![]()` images render
// with no loading attribute, so a long photo post downloaded every image on
// first load. In each post body, in document order:
// - the first image is the likely LCP image: loading="eager" (replacing an
//   author-written loading="lazy") and fetchpriority="high" (no high priority
//   when the post shows its hero above the body: the hero already has it);
// - every later image without a loading attribute gains loading="lazy";
// - every image without a decoding attribute gains decoding="async".
//
// Like image-dimensions, this runs before rehype-raw, so it handles both
// element images and the raw HTML blocks that hold `<img>` tags (img-grid
// pairs), which it edits as text without reparsing them.

const RAW_IMG_RE = /<img\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const LOADING_ATTR_RE = /\sloading(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?(?=[\s/>])/i;

function hasAttribute(tag, name) {
  return new RegExp(`\\s${name}(?:\\s*=|[\\s/>])`, 'i').test(tag);
}

function visit(node, onImage, onRaw) {
  if (node.type === 'element' && node.tagName === 'img') onImage(node);
  else if (node.type === 'raw') onRaw(node);
  for (const child of node.children ?? []) visit(child, onImage, onRaw);
}

export default function rehypeImageLoading() {
  return (tree, file) => {
    let seen = 0;
    const heroShown = file?.data?.astro?.frontmatter?.showHero === true;

    const onImage = (node) => {
      const props = (node.properties ??= {});
      if (seen++ === 0) {
        props.loading = 'eager';
        if (!heroShown && props.fetchPriority === undefined) props.fetchPriority = 'high';
      } else if (props.loading === undefined) {
        props.loading = 'lazy';
      }
      if (props.decoding === undefined) props.decoding = 'async';
    };

    const onRaw = (node) => {
      if (typeof node.value !== 'string' || !/<img\b/i.test(node.value)) return;
      node.value = node.value.replace(RAW_IMG_RE, (tag) => {
        const added = [];
        if (seen++ === 0) {
          tag = tag.replace(LOADING_ATTR_RE, '');
          added.push('loading="eager"');
          if (!heroShown && !hasAttribute(tag, 'fetchpriority')) added.push('fetchpriority="high"');
        } else if (!hasAttribute(tag, 'loading')) {
          added.push('loading="lazy"');
        }
        if (!hasAttribute(tag, 'decoding')) added.push('decoding="async"');
        return added.length ? tag.replace(/^<img\b/i, `<img ${added.join(' ')}`) : tag;
      });
    };

    visit(tree, onImage, onRaw);
  };
}
