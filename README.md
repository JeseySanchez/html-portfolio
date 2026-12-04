# Jesey Sanchez — portfolio

A one-page portfolio for portrait and editorial photography. Plain HTML, CSS and JavaScript: no build step.

**The hero:** the page opens on a light table of colour negatives. Scrolling circles one frame in red grease pencil, lifts it off the sheet, burns it out to white paper under the enlarger, and develops it into the full-screen hero portrait. Below it: a sideways reel of six series, an About section, commissions, and contact.

## Run it

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

Then visit http://localhost:8000.

## Files

| Path | What it holds |
|---|---|
| `index.html` | All copy and markup. Lines marked `PLACEHOLDER` are invented details |
| `css/style.css` | Palette and fonts in the first `:root` block; one accent (grease-pencil red) |
| `js/main.js` | One scroll loop (Lenis plus a single `requestAnimationFrame`). The hero's beats are listed as progress windows in `BEATS` at the top of the hero section |
| `vendor/` | Lenis 1.3.11, kept in the repo so the page has no CDN dependency |
| `img/` | Every image the page uses |

## Before you publish

1. **Replace the photographs.** Everything in `img/` is an AI-generated stand-in. Replace each file with your own work, keeping the same name and shape:
   - `hero-d.webp` (3:2 landscape) and `hero-m.webp` (2:3 portrait crop of the same frame, used on phones).
   - `hero-neg-d.webp` / `hero-neg-m.webp`: the same two cuts as colour negatives. Scan the real negative, or invert the positive and multiply it by an orange (`#e9955a`) layer.
   - `img/work/*.webp` (3:4) for the six series, and `studio.webp` (3:2).
   - `img/sheet/*.webp`: small 3:2 negatives (480×320) for the contact sheet. The sheet layout is the `STRIPS` list in `js/main.js`.
2. **Delete the footer line** "Images on this draft are AI-generated stand-ins" once your own photos are in.
3. **Replace every `PLACEHOLDER`** in `index.html`: series names and descriptions, the hero caption and exposure, your city, commission terms (the 20 retouched frames and the 10-working-day turnaround are suggestions), booking season, email address and Instagram handle.
4. Contact is a `mailto:` link. There is no form or backend to set up.

## Accessibility and motion

- With `prefers-reduced-motion`, smooth scrolling is off, reveals show immediately, and the hero still follows the scrollbar without drift.
- Without JavaScript the hero shows the finished photograph and headline, and the reel becomes a horizontally scrollable row.
- Checked for sideways scroll at 390 and 1440 wide.
