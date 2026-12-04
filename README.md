# Jesey — photography portfolio

A one-page portfolio laid out like a contact sheet on a light table.

- **Film strips**: each series is a strip with edge-print frame numbers and sprocket holes.
- **Develop**: the first time each strip scrolls into view, its frames come up like paper in the developer tray, then a red grease pencil circles your picks.
- **Loupe**: on desktop, a magnifier follows the pointer over the sheet.
- **Viewer**: select a frame and it lifts off the sheet to full size. Use the arrow keys to move through frames and Esc to close.
- **All / Circled**: a toggle fades out everything except the circled frames.

Reduced-motion settings are respected. On phones each strip scrolls sideways like film.

## Fill in the placeholders

Placeholder text and images have a dashed red underline or outline on the page. In the code they carry a `data-placeholder` attribute (or `placeholder: true` in `js/main.js`). Remove that marker as you replace each one, so you can tell at a glance what's left.

- [ ] **Photos:** the images in `images/` are generated stand-ins. Add yours (landscape 3:2 works best, about 1400px on the long side) and point the `src` entries in `ROLLS` at the top of `js/main.js` to them.
- [ ] **Series:** in `ROLLS`, set each roll's `title` and `year`, and each photo's `title` and `place`. Set `circled: true` on your picks. Add or remove rolls and frames as you need.
- [ ] **Intro line** under your name (`index.html`, `.intro__lead`), plus the matching `<meta name="description">`.
- [ ] **About:** the three paragraphs and `images/portrait.jpg`.
- [ ] **Contact:** the email address (both the `href` and the text), the Instagram link and the print details.
- [ ] **Name:** "Jesey" appears in the title, top bar, hero, portrait alt text and footer. Change it if you'd rather use your full name.

## Run it

It's static HTML, CSS and JavaScript with no build step. Open `index.html`, or serve the folder:

```bash
python3 -m http.server 8000
```
