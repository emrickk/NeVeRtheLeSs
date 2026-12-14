# Blog images: setup & daily use

## One-time setup (Cloudflare + DNS)

1. **Cloudflare account**: create/sign in at dash.cloudflare.com.
2. **Enable R2** (R2 -> Overview -> add a payment card; the free tier is $0: 10 GB, zero egress).
3. **Create bucket** named `anping-blog-images`.
4. **Site DNS on Cloudflare:** the `theneverless.com` zone lives in Cloudflare (registration stays at GoDaddy, nameservers point at Cloudflare). The records that serve the site, all **DNS only (grey cloud)**:

   | Type  | Name               | Value               |
   |-------|--------------------|---------------------|
   | A     | `theneverless.com` | `185.199.108.153`   |
   | A     | `theneverless.com` | `185.199.109.153`   |
   | A     | `theneverless.com` | `185.199.110.153`   |
   | A     | `theneverless.com` | `185.199.111.153`   |
   | CNAME | `www`              | `emrickk.github.io` |

   After any DNS change, wait for "Active" and confirm https://theneverless.com still loads.
5. **Connect the custom domain** to the bucket: R2 -> `anping-blog-images` -> Settings -> Custom Domains -> add `cdn.theneverless.com` (Cloudflare auto-creates the DNS record).
6. **Create an API token:** R2 -> Manage API Tokens -> Object Read & Write, scoped to `anping-blog-images`. Copy the Account ID, Access Key ID, Secret.
7. **Local creds:** `cp .env.example .env.local` and fill `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`. Optionally set `NAS_ARCHIVE_PATH` to your mounted SMB share (e.g. `/Volumes/photo/blog-originals`).
8. **Smoke test:** `R2_LIVE=1 npm run test:images`. The R2 live test runs only with `R2_LIVE=1` because it writes and deletes a `_smoketest/` object in the production bucket; without it the test skips.

## Daily use

1. Drop full-size photos into `image-staging/`.
2. `npm run images`: archives originals to the NAS, uploads optimized WebP to R2, prints markdown snippets.
3. Paste the snippets into your post, delete the staged files, commit the post.

### Photo galleries

A markdown list where every item is a bare image renders as a 2-column
gallery with lightbox navigation (2+ images). Legacy runs of 3+ bare
image paragraphs are auto-converted at build time. To keep images
full-width instead, add any text to a list item or between paragraphs.
Linked images never become gallery tiles. Detection lives in
`scripts/rehype/image-gallery.mjs`. For a deliberate side-by-side
pair inside prose (charts, before/after), the manual
`<div class="img-grid">` wrapper is still the right tool: it keeps
original aspect ratios and collapses to one column on phones, while
galleries crop to 16:9 and stay two-up everywhere.

### Image dimensions (layout stability)

Every post and note image gets `width` and `height` attributes at build
time, so the page reserves each photo's box before it arrives and the text
does not jump while images load. The sizes come from
`src/data/image-dimensions.json` (CDN URL to `[width, height]`), which is
committed; the build never contacts the CDN. `npm run images` adds an entry
for every image it uploads, so commit that file together with the post
(with `npm run ship`, pass `--include src/data/image-dimensions.json`).
Portrait images also get an inline `--img-ratio` (width divided by height)
from `scripts/rehype/image-dimensions.mjs`. No stylesheet reads it for plain
photos now: the screen-height cap on single portraits was removed on
2026-12-13, so every single photo fills the text column. For portraits,
prefer two side by side in an `img-grid` over one alone
(see [completion criteria](completion-criteria.md)).

- `npm run images:dimensions -- --check` lists referenced images missing
  from the map (no network).
- `npm run images:dimensions` probes the missing ones on the CDN (ranged
  reads of the file header, read-only) and adds them.

A missing entry never fails the build: the image renders without
dimensions and the build prints an `[image-dimensions]` warning naming the
file. The plugin is `scripts/rehype/image-dimensions.mjs`; it also sizes
`<img>` tags inside raw HTML such as `img-grid` blocks, and leaves alone any
image that already has a width or height, or an inline style that sets one.
A change to the map changes Astro's config digest, so the cached rendered
Markdown is rebuilt automatically.

### Smaller copies for phones

Post images on the CDN are at most 2000 px wide. Wide ones also get smaller
copies ("variants") at 800 and 1200 px, so phones and small screens
download less; the build offers them through `srcset`. A width is made only
when the original is at least 1.2 times wider (a 2000 px photo gets both, a
1000 px one gets 800 only, a 900 px one gets none). Each copy is the same
frame as the original, resized from the exact full-size WebP on the CDN
(watermark and copyright EXIF included), WebP quality 80.

A copy lives under a width prefix in front of the unchanged key:
`2026/12/a.webp` has `w800/2026/12/a.webp` and `w1200/2026/12/a.webp`. The
key scheme is in `scripts/images/variant-urls.mjs`, shared by the upload
scripts and the build.

The build side is `scripts/rehype/image-srcset.mjs`. `src` stays the
full-size file, and the enlarged view always shows it. `sizes` is an upper
bound on the width a photo is drawn at; above 600 px it is multiplied by
1.25, so laptops and tablets only get a copy with clearly more pixels than
they draw, while phones get the exact fit. A photo in a layout the plugin
cannot bound (a post with its own `<style>`, author-sized images) keeps the
full-size file. The layout numbers are constants that cite the CSS rules
they come from: update them when that CSS changes.

The record of which copies exist is the optional third element of an entry
in `src/data/image-dimensions.json`: `"url": [2000, 1333, [800, 1200]]`. A
width is recorded only after its copy answers on the CDN as `image/webp`
with the expected size, so it travels with the same
`--include src/data/image-dimensions.json` as the dimensions themselves.

`npm run images` makes, uploads, verifies and records the copies of each new
upload. If that step fails, the original is still uploaded and recorded; the
run prints a `!` line with the command to finish it. For existing images:

- `npm run images:variants` is a dry run: it downloads the originals that
  lack a copy, encodes the missing ones and prints the sizes, without
  credentials or writes (`-- --out-dir <dir>` also saves the encodes).
- `npm run images:variants -- --upload` uploads the missing copies (never
  replacing an object), verifies each on the CDN and records it. It skips
  images already complete, so an interrupted run can be started again.
- `npm run images:variants -- --verify` checks every recorded copy on the
  CDN.

All three take `-- --only <part of the URL>` (repeatable or comma
separated) and `-- --limit <n>`. Release-check `--full` (check 10) also
checks the recorded copies of every image on the site.

To remove the copies: delete the `w800/` and `w1200/` prefixes from the
bucket and remove the third elements from the map, then rebuild.

### Hero covers (`src/assets/hero/`)

Hero covers live in the repo (not on R2) and feed three surfaces at once:
the post page (784px column), the og:image, and the home cards. The home
cards crop covers with `object-fit: cover` into tall boxes, so a cover
needs enough pixel height, not just width, to stay sharp on retina
screens.

Minimum spec for a new cover:

- At least 2400x1260 for wide covers (keep 1.91:1 if it should look good
  as an og:image), or 1600x1600 for square ones. The binding constraint
  is roughly 1200px of image height for the big home-grid card.
- Export lightly compressed (JPEG quality 90+ or WebP quality 90+). Astro
  re-encodes at build time, so an already-crunchy source compounds into
  visible mush.
- Undersized or over-compressed covers will render blurry in the large
  home-grid slot; this exact bug was fixed in July 2026 by regenerating
  two covers and making the cards' `sizes` attributes account for the
  cover crop (see `src/components/FeaturedPostGrid.astro`).

### Model-car display images

`npm run library:car-image -- --id <car-id> --file <absolute path> --label ai-redraw`
uploads one finished car image (png, jpg or webp) to R2 as
`library/model-cars/<id>-<label>-<first 12 hex of sha256>.<ext>`, with the id
lowercased as in the existing keys, then downloads it from the CDN and fails
unless the SHA-256 matches the local file. It never overwrites: a key that
already exists holds the same bytes, so the upload is skipped (and the put is
conditional). It prints one JSON result (`displayImage`, `key`, `sha256`,
`bytes`, `width`, `height`, `contentType`, `uploaded`, `verifiedAt`);
`-- --receipt <path>` also writes it to a file, and `-- --dry-run` computes the
key and URL without credentials or network. It does not edit
`model-cars.json` or any other record; put the printed `displayImage` into the
car record separately, then run `library:car-variants` below. Source:
`scripts/library/car-image.mjs`.

### Model-car variants

The cars page (`/library/cars/`) serves responsive 480w and 800w WebP
variants of each car's `displayImage` through `srcset`; `displayImage` stays
the full-size copy. `npm run library:car-variants` encodes them (same frame,
no crop), uploads them to R2 under content-hashed keys next to the original
in `library/model-cars/`, and records them as `displayImageVariants` in
`src/data/library/model-cars.json`. It never overwrites an existing R2 object
(the upload is conditional) and skips cars whose variants already match their
current image. Run it after every new or replaced car image (`-- --only <id>`
to limit it, `-- --dry-run` to encode without uploading), then
`npm run library:car-variants -- --verify` to check every recorded variant on
the CDN. Source: `scripts/library/car-variants.mjs`.

### Film, book and game poster variants

The film, book and game shelves (and the `/library/` overview rows) can
serve 240, 360 and 480 px wide WebP variants of each poster through
`srcset`. Tiles render 108 to about 205 CSS px wide, so 240 covers 1x
screens, 360 covers the common 2x and 3x tiles (111 px on a 390 px phone,
159 px on a 1280 px desktop) and 480 the widest 2x tiles. A width is skipped
when the source is not wider; film and game covers are 400 px JPEG
thumbnails, so they get 240 and 360 and keep the original as the largest
candidate.

`npm run library:poster-variants` is a dry run by default: it downloads
every poster, encodes the variants and reports bytes, without touching R2
or the repository (`-- --out-dir <dir>` also saves the encodes and a
`report.json`; `-- --shelf books` limits the run). `-- --upload` uploads
missing variants to R2 next to each original under content-hashed keys,
never overwriting an existing object, and only then adds entries to
`src/data/library/poster-variants.json`, keyed by the original URL. Map
entries are only ever added. `-- --verify` checks every recorded file on the
CDN. The map is separate from `movies.json`, `games.json` and `books.json` so
that `build-snapshot.mjs` refreshes keep it; a replaced cover has a new
content-hashed URL and falls back to its plain `src` until the next upload
run. `LibraryPage.astro` renders `srcset`/`sizes` only for posters with an
entry; its `POSTER_SIZES` mirrors the `.library-grid` columns in
`src/styles/pages/library.css` and must change with them. Source:
`scripts/library/poster-variants.mjs`.

## One-time migration of existing images

1. `npm run images:migrate` (dry-run): review the planned uploads/edits.
2. `npm run images:migrate -- --apply`: uploads all `public/uploads` images and rewrites references.
3. Spot-check: open a migrated post locally (`npm run dev`) and confirm images load from `cdn.theneverless.com`.
4. Remove the now-unused files: `git rm -r public/uploads && git commit -m "chore(images): serve uploads from R2"`.
5. (Optional) purge old image blobs from git history with `git filter-repo`: a separate, deliberate step.

## Troubleshooting

- **Images 404 on cdn.theneverless.com:** custom domain not connected, or DNS not yet "Active".
- **`Missing required env vars`:** `.env.local` absent or incomplete.
- **Originals landing in `originals/` instead of the NAS:** `NAS_ARCHIVE_PATH` unset or the SMB share isn't mounted.

Note: Astro caches rendered markdown in `node_modules/.astro` and `.astro`.
Edits to `scripts/rehype/image-gallery.mjs` do NOT invalidate that cache,
so after changing the plugin, delete both cache folders before trusting
`npm run build` output (verified 2026-07-14: a stale cache shipped builds
without a plugin change that the dev server was already showing).
