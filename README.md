# Jesey — photography portfolio

A one-page portfolio laid out like a contact sheet on a light table.

- **Film strips**: each series is a strip with edge-print frame numbers and sprocket holes.
- **Develop**: the first time each strip scrolls into view, its frames come up like paper in the developer tray, then a red grease pencil circles your picks.
- **Loupe**: on desktop, a magnifier follows the pointer over the sheet.
- **Viewer**: select a frame and it lifts off the sheet to full size. Use the arrow keys to move through frames and Esc to close.
- **All / Circled**: a toggle fades out everything except the circled frames.

Reduced-motion settings are respected. On phones each strip scrolls sideways like film.

## Add your photographs

The images in `images/` are generated stand-ins. Replace them with your own:

1. Put your photos in `images/`. Landscape 3:2 works best, about 1400px on the long side.
2. Edit the `ROLLS` list at the top of `js/main.js`. Each roll is one strip; each frame has `src`, `title`, `place`, and optionally `circled: true`.
3. Replace `images/portrait.jpg`, the email address and the Instagram link in `index.html`.

## Run it

It's static HTML, CSS and JavaScript with no build step. Open `index.html`, or serve the folder:

```bash
python3 -m http.server 8000
```
