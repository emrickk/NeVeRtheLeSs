// Several versions of one photo, flicked in place. Authors write raw HTML:
//   <div class="ba-versions"> <img> <img> <img> ... </div>
// with 2 to 8 photos. Each <img> may carry data-label (English, and the
// Chinese fallback), data-label-zh, data-note and data-note-zh. This moves
// the photos into one frame at the first photo's size (the others cover it,
// before-after-versions.css), shows one at a time, and adds a button per
// version, a counter, and the active version's note. A click on the photo
// shows the next version; Left and Right do the same from the keyboard.
// Without scripting the CSS leaves every photo visible, one above the other.

const MIN_VERSIONS = 2;
const MAX_VERSIONS = 8;
// Start loading every version this far before the widget scrolls in, so a
// flick never lands on a half-loaded file.
const PRELOAD_MARGIN = '600px';

const GROUP_NAME = { zh: '照片版本', en: 'Photo versions' };
const FRAME_NAME = { zh: '照片版本，点按看下一版', en: 'Photo versions, select for the next one' };

type Pair = { zh: string; en: string };

// The language the page shows: the head script keeps <html lang> on it.
const pageLang = () => (document.documentElement.lang.startsWith('en') ? 'en' : 'zh');

// Two toggle-aware spans, as LangText renders them (lang.css shows one).
function langSpans(text: Pair) {
  const fragment = document.createDocumentFragment();
  const zh = document.createElement('span');
  zh.className = 'lang lang-zh';
  zh.lang = 'zh-CN';
  zh.setAttribute('data-orig', '');
  zh.textContent = text.zh;
  const en = document.createElement('span');
  en.className = 'lang lang-en';
  en.lang = 'en';
  en.textContent = text.en;
  fragment.append(zh, en);
  return fragment;
}

function pairFrom(img: HTMLImageElement, name: string, fallback: string): Pair {
  const en = img.getAttribute(`data-${name}`)?.trim();
  const zh = img.getAttribute(`data-${name}-zh`)?.trim();
  return { en: en || zh || fallback, zh: zh || en || fallback };
}

// Elements whose accessible name follows the EN·中 toggle.
const named = new Map<HTMLElement, Pair>();

function nameAll() {
  const lang = pageLang();
  named.forEach((name, element) => element.setAttribute('aria-label', name[lang]));
}

function preload(images: HTMLImageElement[]) {
  images.forEach((img) => {
    img.loading = 'eager';
    img.decode().catch(() => {});
  });
}

function enhance(widget: HTMLElement) {
  if (widget.dataset.baReady) return;
  const images = [...widget.querySelectorAll('img')];
  if (images.length < MIN_VERSIONS || images.length > MAX_VERSIONS) {
    widget.dataset.baReady = 'false'; // left stacked, as without scripting
    return;
  }
  widget.dataset.baReady = 'true';

  const frame = document.createElement('div');
  frame.className = 'ba-versions-frame';
  frame.tabIndex = 0;
  frame.setAttribute('role', 'group');
  named.set(frame, FRAME_NAME);
  // A portrait first photo takes the single-photo height cap on the whole
  // frame (before-after-versions.css). The width and height attributes come
  // from the build (image-dimensions), so this needs no loaded file.
  const photoWidth = Number(images[0].getAttribute('width'));
  const photoHeight = Number(images[0].getAttribute('height'));
  if (photoWidth > 0 && photoHeight > photoWidth) {
    const ratio = Math.round((photoWidth / photoHeight) * 10000) / 10000;
    frame.style.setProperty('--ba-ratio', String(ratio));
  }
  images.forEach((img) => {
    img.draggable = false;
  });
  frame.append(...images);

  const count = document.createElement('span');
  count.className = 'ba-versions-count';
  count.setAttribute('aria-hidden', 'true');
  frame.append(count);

  const group = document.createElement('div');
  group.className = 'ba-versions-buttons';
  group.setAttribute('role', 'group');
  named.set(group, GROUP_NAME);
  const buttons = images.map((img, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ba-versions-button';
    button.append(langSpans(pairFrom(img, 'label', String(i + 1))));
    button.addEventListener('click', () => show(i));
    group.append(button);
    return button;
  });

  const notes = images.map((img) => pairFrom(img, 'note', ''));
  let note: HTMLElement | null = null;
  if (notes.some((pair) => pair.en || pair.zh)) {
    note = document.createElement('p');
    note.className = 'ba-versions-note';
    note.setAttribute('aria-live', 'polite');
  }

  // Whatever the author wrapped around the photos (stray <p>, whitespace)
  // is emptied by the move; clear it so it takes no space.
  widget.replaceChildren(frame, group, ...(note ? [note] : []));
  nameAll();

  let active = 0;

  function show(index: number) {
    active = (index + images.length) % images.length;
    images.forEach((img, i) => {
      const on = i === active;
      img.classList.toggle('is-active', on);
      img.toggleAttribute('aria-hidden', !on);
    });
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === active)));
    count.textContent = `${active + 1} / ${images.length}`;
    if (note) note.replaceChildren(langSpans(notes[active]));
  }

  show(0);

  frame.addEventListener('click', () => show(active + 1));

  widget.addEventListener('keydown', (event) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const onFrame = event.target === frame;
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowLeft':
        next = active - 1;
        break;
      case 'ArrowRight':
        next = active + 1;
        break;
      case 'Enter':
      case ' ':
        if (onFrame) next = active + 1;
        break;
    }
    if (next === null) return;
    event.preventDefault();
    show(next);
    if (!onFrame && buttons.includes(event.target as HTMLButtonElement)) {
      buttons[active].focus();
    }
  });

  if (typeof IntersectionObserver === 'undefined') {
    preload(images);
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      preload(images);
    },
    { rootMargin: `${PRELOAD_MARGIN} 0px` }
  );
  observer.observe(widget);
}

function enhanceAll() {
  document.querySelectorAll<HTMLElement>('.prose .ba-versions').forEach(enhance);
}

let mounted = false;

export function mountBeforeAfterVersions() {
  enhanceAll();
  if (mounted) return;
  mounted = true;
  // Protected posts insert their body after decryption.
  document.addEventListener('protected-post:unlocked', enhanceAll);
  // The group names follow the EN·中 toggle through <html lang>.
  new MutationObserver(nameAll).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
}
