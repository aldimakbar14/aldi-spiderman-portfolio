# NIGHT-VENOM — Scroll-Driven Portfolio

A single-page, scroll-controlled portfolio for **Andi Aksa / Night-Venom**.
The whole page is driven by scroll-scrubbed video playback, interrupted by
comic-book freeze-frames (halftone, misprint dots, panel cards) that present
each project as a "hero mission."

## Run it

Any static server **with HTTP Range support** works. Python's `http.server`
does **not** support ranges — Chrome then reports the videos as unseekable
and scrubbing silently freezes at frame 0. Use one of:

```bash
npx http-server -p 4173 -c-1
```

## Structure

```
index.html          markup: hero → interlude → missions → contact
css/style.css       comic design system (tokens at the top)
js/main.js          scroll engine (GSAP + ScrollTrigger + Lenis)
assets/video/       *-scrub.mp4 — ALL-INTRA re-encodes used by the site
assets/img/         poster frames
Hero-Section-Video.mp4, All-Sections-Video.mp4   original sources (not loaded by the site)
```

## How the scrubbing works

- The source videos had 2 keyframes each — unusable for seeking. The site
  plays `assets/video/*-scrub.mp4`, re-encoded so **every frame is a
  keyframe** (`ffmpeg … -g 1 -keyint_min 1`). Seeks resolve in ~1 frame.
- `Scrubber` (js/main.js) coalesces `currentTime` writes into GSAP's ticker
  and lerps toward the scroll-derived target, so fast flicks glide.
- Act II's freeze-frames come from `SEGMENTS` in js/main.js — a piecewise
  map from pin progress to video time. Equal `t` values = frozen plateau,
  and the `panel` index says which mission card owns it. **Tune all
  checkpoint timing there, nowhere else.**

## Re-encoding (if you replace the footage)

```bash
ffmpeg -i NEW.mp4 -vf "scale=1600:-2" -an -c:v libx264 -preset fast -crf 22 \
  -pix_fmt yuv420p -g 1 -keyint_min 1 -movflags +faststart assets/video/hero-scrub.mp4
```

Then update `SEGMENTS` / `heroDur` in js/main.js to the new timings.

## Swapping in real projects

The three mission panels in `index.html` carry placeholder copy
(`PHINISI STOREFRONT`, `NUSANTARA TRANSIT`, the arsenal list) — search for
"placeholder" in the file. Keep titles to ~2 short lines for the layout.

## Behavior modes

- **Desktop** — pinned stages, scrubbed video, parallax, freeze-frames.
- **≤820px** — no pinning; sticky video autoplays segment-by-segment as
  each mission scrolls in (`buildMissionsMobile`).
- **prefers-reduced-motion** — no loader, no pin, no scrub: a static,
  fully readable comic layout.
