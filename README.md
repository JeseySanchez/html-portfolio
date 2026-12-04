# Jesey Sanchez — portfolio

A one-page portfolio for portrait and editorial photography. Plain HTML, CSS and JavaScript: no build step.

**The hero:** the page opens on a light table with eight prints scattered across it. Scrolling circles one in red grease pencil, then lifts it off the table until it fills the screen as the hero portrait. Below it: a sideways reel of six series, an About section, commissions, and contact.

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
| `js/main.js` | One scroll loop (Lenis plus a single `requestAnimationFrame`). The hero's beats are listed as progress windows in `BEATS`; where each print lies on the table (desktop and phone) is the `PRINTS` list |
| `vendor/` | Lenis 1.3.11, kept in the repo so the page has no CDN dependency |
| `img/` | Every image the page uses |

## Before you publish

1. **Replace the photographs.** Everything in `img/` is an AI-generated stand-in. Replace each file with your own work, keeping the same name and shape:
   - `hero-d.webp` (3:2 landscape) and `hero-m.webp` (2:3 portrait crop of the same frame, used on phones). This is the circled print.
   - `img/work/*.webp` (3:4) for the six series, and `studio.webp` (3:2). These also appear as the other prints on the light table.
2. **Delete the footer line** "Images on this draft are AI-generated stand-ins" once your own photos are in.
3. **Replace every `PLACEHOLDER`** in `index.html`: series names and descriptions, the hero caption and exposure, your city, commission terms (the 20 retouched frames and the 10-working-day turnaround are suggestions), booking season, email address and Instagram handle.
4. Contact is a `mailto:` link. There is no form or backend to set up.

## Accessibility and motion

- With `prefers-reduced-motion`, smooth scrolling is off, reveals show immediately, and the hero still follows the scrollbar without drift.
- Without JavaScript the hero shows the finished photograph and headline, and the reel becomes a horizontally scrollable row.
- Checked for sideways scroll at 390 and 1440 wide.
