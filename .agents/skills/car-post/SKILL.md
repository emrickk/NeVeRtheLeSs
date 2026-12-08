---
name: car-post
description: Turn one of the owner's Xiaohongshu (Red Note) model-car notes into a finished bilingual blog post with his own photos, a home cover and the garage card link, in one pass. Use when the owner sends a Red Note link or pasted note about a model car, says "do the <car> one", "post the <car>", or asks for a new car post.
---

# Car post

The owner's whole input is one message: a Red Note link (or its pasted text), sometimes with a few dictated lines. Everything else is yours to find and decide. The aim is one preview he can approve with "发布", not a string of questions.

Ask only when something cannot be found or decided: no words for the car anywhere, no photos of it on the photo share, or two cars that both match. Never ask where the photos are, which photos to use, or what date to use before looking.

## The pass

1. **Words.** Open the Red Note link in the browser and read the note as text: title, body, the "Edited at" date, the photo count. Dictated lines in the message are added to it. No words anywhere means stop and ask for them; never write his opinions for him.
2. **Car.** Find the card in `src/data/library/model-cars.json` (brand, model, number, scale). Its `id` is what the garage link needs.
3. **Photos.** Mount the photo share if it is not mounted and find the shoot folder by the car name or a date near the note's date (location and mount command are in the session's private notes, not in this public repo). Copy the small "Phone Version" files locally and build a contact sheet with `node scripts/car-post/contact-sheet.mjs <folder> <out.jpg>`. Look at the sheet yourself.
4. **Pick five to seven.** One photo per angle: front three-quarter, side, head-on, rear three-quarter, then details the note talks about (open doors, engine, packaging). All from one look: same background, light and colour grade, so the post reads as one series. Drop near-duplicates, shots from a visibly different session, and props that are not the subject. If the owner named his picks, use exactly those.
5. **Upload.** Copy only the chosen full-size files into `image-staging/` named `<brand-model>-<angle>.jpg`, run `npm run images`, then delete the staged copies. Never run it with other people's files sitting in the root of `image-staging/`.
6. **Cover.** `node scripts/car-post/cover.mjs <lead photo> src/assets/hero/<yyyy>/<mm>/<slug>-cover.jpg` and look at the result: the whole car must be inside the crop.
7. **Write** `src/content/posts/<slug>.md` and `<slug>.en.md` (rules below).
8. **Garage link.** `node scripts/car-post/link-car.mjs --id <car id> --post /posts/<slug>/`. It sets the card's existing `ownershipPost` key; a second key with the same name is silently overridden by the later one. Tell the owner the link also has to be recorded in Life Records (`details.ownershipPost`), because the next car export rebuilds this file from there.
9. **Preview.** `npm run ship -- --preflight --only src/content/posts/<slug>.md --only src/data/library/model-cars.json --include src/data/image-dimensions.json`, then `--review --no-open --port 4391` with the same flags, then `node scripts/car-post/shots.mjs --slug <slug> --port 4391 --out ../drafts`. Read the screenshots yourself first, stop the review server, and send the owner the phone and desktop shots with the text quoted in the message.
10. **Publish on his word** ("发布", "push", "ship it") with the printed `--yes --digest` command (see the ship-posts skill). Then check the live post in both languages, every image URL, and that the garage card on `/library/cars/` is an `<a>` pointing at the post.

## Writing rules

The note is the post. These came from the owner's corrections; follow them over general writing habits.

- Use his sentences. Drop the hashtags, fix obvious typos and slips silently (a singer called a driver, a wrong character), normalise spacing and punctuation. Do not raise such fixes as questions.
- Do not fact-check his casual figures ("200 马力左右") or soften them. Do not add facts he did not say.
- Do not lead with the price, and do not add scene-setting or filler ("在家拍的", "今天发这么个帖子"). No summary or lesson at the end: stop where he stops.
- Keep his own terms even when another is more standard (he wrote "LW", it stays "LW").
- Dictated lines are composed into readable sentences in his voice and placed where they fit; they do not replace the note.
- English is a natural translation of the same sentences, same paragraphing, same photo order. No em dashes in either language.
- Title follows the note's title, tidied (`CMC 法拉利 250 LM #21`). The description is one short phrase taken from the note. `pubDate` is the Red Note date, not today. Category `Prodigal`.
- Layout: a paragraph, then photos that belong to it. Lead with the front three-quarter as a single image; pair the rest in `<div class="img-grid">` two-ups; put detail shots after the paragraph that mentions them. Every image has alt text describing what is in the frame, in the post's language.

## What not to do

- No AI redraws in a post. The garage card keeps its studio image; the post uses his photographs.
- No private material in the repo: the photo share's address, prices paid, the Red Note share URL with its tracking parameters.
- No publishing before he has seen the preview.
