// Before/after photo comparison for posts. Authors write raw HTML:
//   <div class="ba-slider"> <img before> <img after> </div>
// with optional data-before / data-after (English, and the Chinese fallback)
// and data-before-zh / data-after-zh labels. The CSS stacks the two photos
// and clips the after photo at --ba-pos; this adds the handle, the corner
// labels, and pointer and keyboard control. Without scripting the CSS leaves
// both photos visible one above the other.

const STEP = 2;
const PAGE_STEP = 10;
// Touch travel (px) before a finger counts as a drag or a scroll.
const TOUCH_SLOP = 6;

const DEFAULT_LABELS = {
  before: { zh: '之前', en: 'Before' },
  after: { zh: '之后', en: 'After' },
};
const SLIDER_NAME = { zh: '前后对比', en: 'Before and after comparison' };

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

function labelText(slider: HTMLElement, side: 'before' | 'after'): Pair {
  const en = slider.getAttribute(`data-${side}`)?.trim();
  const zh = slider.getAttribute(`data-${side}-zh`)?.trim();
  return {
    en: en || DEFAULT_LABELS[side].en,
    zh: zh || en || DEFAULT_LABELS[side].zh,
  };
}

const handles = new Set<HTMLElement>();

function nameHandles() {
  const lang = pageLang();
  handles.forEach((handle) => handle.setAttribute('aria-label', SLIDER_NAME[lang]));
}

function enhance(slider: HTMLElement) {
  if (slider.dataset.baReady === 'true') return;
  const images = slider.querySelectorAll('img');
  if (images.length !== 2) return;
  slider.dataset.baReady = 'true';
  images.forEach((img) => {
    img.draggable = false;
  });
  // A portrait pair takes the single-photo height cap on the whole box
  // (before-after-slider.css). The width and height attributes come from
  // the build (image-dimensions), so this needs no loaded file.
  const photoWidth = Number(images[0].getAttribute('width'));
  const photoHeight = Number(images[0].getAttribute('height'));
  if (photoWidth > 0 && photoHeight > photoWidth) {
    const ratio = Math.round((photoWidth / photoHeight) * 10000) / 10000;
    slider.style.setProperty('--ba-ratio', String(ratio));
  }

  const before = document.createElement('span');
  before.className = 'ba-label ba-label-before';
  before.setAttribute('aria-hidden', 'true');
  before.append(langSpans(labelText(slider, 'before')));
  const after = document.createElement('span');
  after.className = 'ba-label ba-label-after';
  after.setAttribute('aria-hidden', 'true');
  after.append(langSpans(labelText(slider, 'after')));

  const handle = document.createElement('div');
  handle.className = 'ba-handle';
  handle.tabIndex = 0;
  handle.setAttribute('role', 'slider');
  handle.setAttribute('aria-orientation', 'horizontal');
  handle.setAttribute('aria-valuemin', '0');
  handle.setAttribute('aria-valuemax', '100');
  const knob = document.createElement('span');
  knob.className = 'ba-knob';
  handle.append(knob);

  slider.append(before, after, handle);
  handles.add(handle);
  handle.setAttribute('aria-label', SLIDER_NAME[pageLang()]);

  let position = 50;

  const set = (value: number) => {
    position = Math.min(100, Math.max(0, value));
    const rounded = Math.round(position * 10) / 10;
    slider.style.setProperty('--ba-pos', `${rounded}%`);
    handle.setAttribute('aria-valuenow', String(Math.round(position)));
    handle.setAttribute('aria-valuetext', `${Math.round(position)}%`);
    // A label steps aside while the handle passes over it.
    const width = slider.clientWidth;
    if (!width) return;
    const x = (position / 100) * width;
    before.classList.toggle('is-covered', x < before.offsetLeft + before.offsetWidth + 8);
    after.classList.toggle('is-covered', x > after.offsetLeft - 8);
  };

  const setFromPointer = (clientX: number) => {
    const rect = slider.getBoundingClientRect();
    if (rect.width > 0) set(((clientX - rect.left) / rect.width) * 100);
  };

  set(position);
  // Labels are measured against the laid-out box; re-check once it has one.
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => set(position)).observe(slider);
  }

  // Pointer: drag anywhere on the photo. A mouse moves the handle on press.
  // A touch moves it once the finger travels sideways, or on a tap; a mostly
  // vertical swipe is left to the page (touch-action: pan-y), which scrolls
  // and cancels the pointer.
  let activePointer: number | null = null;
  let dragging = false;
  let startX = 0;
  let startY = 0;

  const release = (pointerId: number) => {
    activePointer = null;
    dragging = false;
    slider.classList.remove('is-dragging');
    if (slider.hasPointerCapture(pointerId)) slider.releasePointerCapture(pointerId);
  };

  slider.addEventListener('pointerdown', (event) => {
    if (activePointer !== null || !event.isPrimary) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    activePointer = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    dragging = event.pointerType === 'mouse';
    if (dragging) {
      event.preventDefault(); // no text selection or image drag
      setFromPointer(event.clientX);
      handle.focus({ preventScroll: true });
      slider.classList.add('is-dragging');
    }
    slider.setPointerCapture(event.pointerId);
  });

  slider.addEventListener('pointermove', (event) => {
    if (event.pointerId !== activePointer) return;
    if (!dragging) {
      const dx = Math.abs(event.clientX - startX);
      const dy = Math.abs(event.clientY - startY);
      if (dy > TOUCH_SLOP && dy >= dx) {
        release(event.pointerId); // a scroll, not a drag
        return;
      }
      if (dx <= TOUCH_SLOP || dx < dy) return;
      dragging = true;
      slider.classList.add('is-dragging');
    }
    setFromPointer(event.clientX);
  });

  slider.addEventListener('pointerup', (event) => {
    if (event.pointerId !== activePointer) return;
    const tap =
      !dragging &&
      Math.abs(event.clientX - startX) <= TOUCH_SLOP &&
      Math.abs(event.clientY - startY) <= TOUCH_SLOP;
    if (tap) setFromPointer(event.clientX);
    release(event.pointerId);
  });
  slider.addEventListener('pointercancel', (event) => {
    if (event.pointerId === activePointer) release(event.pointerId);
  });

  handle.addEventListener('keydown', (event) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = position - STEP;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        next = position + STEP;
        break;
      case 'PageDown':
        next = position - PAGE_STEP;
        break;
      case 'PageUp':
        next = position + PAGE_STEP;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = 100;
        break;
    }
    if (next === null) return;
    event.preventDefault();
    set(next);
  });
}

function enhanceAll() {
  document.querySelectorAll<HTMLElement>('.prose .ba-slider').forEach(enhance);
}

let mounted = false;

export function mountBeforeAfterSliders() {
  enhanceAll();
  if (mounted) return;
  mounted = true;
  // Protected posts insert their body after decryption.
  document.addEventListener('protected-post:unlocked', enhanceAll);
  // The slider names follow the EN·中 toggle through <html lang>.
  new MutationObserver(nameHandles).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
}
