---
translationKey: 'what-premium-means'
lang: 'en'
title: 'What Premium Means'
description: 'Two-year-old Patagonia photos, and ten days of re-editing them with Claude'
---

At the end of November 2024 I came back from Patagonia with five hundred-odd Hasselblad raw files. That December I edited about a hundred and sixty of them in Lightroom, and those are the versions in [the trip post](/posts/springtime-in-patagonia/).

Two years on, something about them kept bothering me, and I could not say what. Last month I handed the whole folder to Claude with one line: photos are in, audit them.

Here is the result first. Left is me in 2024, right is now. The line in the middle drags.

<div class="ba-slider" data-before="2024" data-after="2026" data-before-zh="2024" data-after-zh="2026">
  <img src="https://cdn.theneverless.com/2026/12/winding-road-2024-edit.webp" alt="A road curving toward the snow peaks, the 2024 version" loading="lazy" />
  <img src="https://cdn.theneverless.com/2026/12/winding-road-final.webp" alt="A road curving toward the snow peaks, the current version" loading="lazy" />
</div>

What follows is what happened in those ten days or so.

## Plain

Claude's first pass got three words from me: plain, dull, less natural.

It had done something that sounds perfectly reasonable: matched the colors across the set. So the most vivid frame got pulled down to keep the grayest one company.

I told it what I was after: clear, crisp, the kind of picture where you think nature has no business being this beautiful.

## Too clear

The second pass was clear all right. Black was black, white was white, the haze on the snow was gone. And then I said something I knew was unreasonable even as I said it: clear is OK, but the premium feeling of the original is gone.

What is premium? I admitted I could not define it.

It got less reasonable from there. I said my 2024 version had one thin gray layer over it, which I don't like; and that the version with the gray layer was, somehow, a little more premium. Later the same day I looked again on a bigger screen and reversed my picks on two photos.

The meadow was the worst of it. Claude had made the grass sharp. I said grass should be soft, fluffy, and this felt like knives, and the meadow's mix of yellow, red and green was all gone.

<div class="ba-slider" data-before="2024" data-after="2026" data-before-zh="2024" data-after-zh="2026">
  <img src="https://cdn.theneverless.com/2026/12/river-plain-2024-edit.webp" alt="A river plain and meadow below the massif, the 2024 version" loading="lazy" />
  <img src="https://cdn.theneverless.com/2026/12/river-plain-final.webp" alt="A river plain and meadow below the massif, the current version" loading="lazy" />
</div>

## Just adding a filter

The next sixteen photos it ran through one recipe in a single go, and offered me two strengths to choose from.

I wrote back: you are just casually adding a filter, not actually read, think and then adjust.

After that it worked differently. For each photo it first wrote down what it saw, where the subject was and what was stealing attention from it, and only then touched anything, and only what that one photo needed. A few it barely touched, which is also an answer.

It also started looking at the raw file first. One lake it had turned blue, and I said it looked fake. It went back to the raw and found that the lake had been silver-gray that day all along.

## It was a Mamiya

On one photo Claude pulled the black down, and my warm, brownish black went cold. I asked: film effect, gone?

Only then did it occur to me to mention that in 2024 I had edited the whole set as if it were shot on a Mamiya 67, a medium-format film camera. The lifted black, the held-back white, the muted blues and greens: all on purpose. A fairly important sentence, and I had sat on it for several rounds.

Claude promptly put the gray layer back. I objected again: a film look does not necessarily require a gray layer.

That was the first time premium took any kind of shape. I wanted the tone and color of film, without the gray on top.

<div class="ba-slider" data-before="2024" data-after="2026" data-before-zh="2024" data-after-zh="2026">
  <img src="https://cdn.theneverless.com/2026/12/lago-pehoe-road-2024-edit.webp" alt="The Lago Pehoé road sign below the Cuernos, the 2024 version" loading="lazy" />
  <img src="https://cdn.theneverless.com/2026/12/lago-pehoe-road-final.webp" alt="The Lago Pehoé road sign below the Cuernos, the current version" loading="lazy" />
</div>

## Dirty

Once we were down to seventeen photos, I scrolled through them on my phone and said one word: dirty.

Claude assumed I had zoomed in, and went off to investigate resolution and compression. No. I hadn't zoomed. The photos were half a screen tall, and as I scrolled past them the color felt dirty. Not premium.

Around then I also had two conversations working on the same seventeen photos, and each of them built me its own web page to pick from. I looked at the two pages and asked: what should I do at this moment?

This time I did not let it try things. I said stop testing blindly, figure the theory out first, and analyze them one by one.

It measured every photo in Lab color space. Nine of the seventeen had green in the shadows and magenta in the highlights, two tints fighting inside one picture. The whites were not white, the blacks were not black, and in between sat a large area of colored gray.

It cleaned all of that up. I looked and said: almost too clear, a little bit AI.

Yes. That again.

## One axis

The turn came when Claude went back to the three photos I had never let it touch. They had tints too, and not small ones, but only along the warm-cool axis. Every photo I had agreed to fix was off toward green or magenta.

So the three words got their definitions.

Dirty: green or magenta in the neutrals, a lifted black that carries a color, a dim white that carries one too.

AI: no tint at all, white pushed to the ceiling, both ends stretched.

Film: green and magenta out, one mild warm-cool split left in; white stopping just short of full, black settling softly without hitting dead black; no saturation added, grain kept.

The word I failed to explain for two weeks turned out to be a handful of numbers.

<div class="ba-slider" data-before="2024" data-after="2026" data-before-zh="2024" data-after-zh="2026">
  <img src="https://cdn.theneverless.com/2026/12/torres-estancia-2024-edit.webp" alt="The three towers above an estancia, the 2024 version" loading="lazy" />
  <img src="https://cdn.theneverless.com/2026/12/torres-estancia-final.webp" alt="The three towers above an estancia, the current version" loading="lazy" />
</div>

## Actual film

Later I came across [spektrafilm](https://github.com/andreavolpato/spektrafilm), an open-source film simulator that models real film stocks and print papers. I had Claude run all seventeen through it independently: Portra 400, Ektar 100, Gold 200, Fuji 400H, the cinema stock Vision3 250D, and Velvia slide film.

<div class="ba-slider" data-before="2026" data-after="Velvia" data-before-zh="2026" data-after-zh="Velvia">
  <img src="https://cdn.theneverless.com/2026/12/red-house-final.webp" alt="A red house behind yellow gorse, the current version" loading="lazy" />
  <img src="https://cdn.theneverless.com/2026/12/red-house-velvia.webp" alt="A red house behind yellow gorse, the Velvia version" loading="lazy" />
</div>

I compared every one of them properly. On sixteen I still picked the version we already had.

Only the meadow went to Portra 400, for the color of the grass. Yes, the same grass that used to be knives.

<div class="ba-slider" data-before="2026" data-after="Portra 400" data-before-zh="2026" data-after-zh="Portra 400">
  <img src="https://cdn.theneverless.com/2026/12/river-plain-before-portra.webp" alt="The river plain and meadow before the film stock" loading="lazy" />
  <img src="https://cdn.theneverless.com/2026/12/river-plain-final.webp" alt="The river plain and meadow on Portra 400" loading="lazy" />
</div>

## What we kept

Not much is left once the arguing is over. I had Claude write it down, and landscapes get edited in this order from now on:

1. Select first, edit second. Look at my own crops when selecting; don't crop for me.
2. Open the raw before anything else: what is actually in the shadows, what color the water actually was.
3. Measure, don't guess. Where black, white and the neutrals have each drifted.
4. One smallest move per photo. If it measures fine, leave it alone.
5. Check the cost against the original. If getting clean cost a quarter of the color, or the one color that photo is known for, keep both versions and let me choose.
6. Show me versions in the same spot, flicking back and forth, never side by side. The sliders in this post come from that.

## The tower

Five of the seventeen ended up almost exactly where I had left them in 2024.

The airport control tower is the one I think of as my most film-like. Claude measured it and told me it has tints too: a warm black, a white leaning cyan. Both on the warm-cool axis, so it left the photo alone.

At the end it turned all of these colors into a hundred-odd Lightroom profiles. Because I said that from here, I want to do some fun editing myself.

<div class="ba-slider" data-before="2024" data-after="2026" data-before-zh="2024" data-after-zh="2026">
  <img src="https://cdn.theneverless.com/2026/12/control-tower-2024-edit.webp" alt="The control tower at Puerto Natales airport, the 2024 version" loading="lazy" />
  <img src="https://cdn.theneverless.com/2026/12/control-tower-final.webp" alt="The control tower at Puerto Natales airport, the current version" loading="lazy" />
</div>
