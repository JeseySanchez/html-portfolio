# Jesey — photography portfolio

A clean, professional one-page portfolio.

- **Opening slideshow**: full-screen photos. The first opens like a shutter, then each wipes into the next every 6 seconds, with Prev/Next controls.
- **Selected work**: a grid of wide and narrow tiles with a filter for each series.
- **Viewer**: select a photo and it grows to full size. Use the arrow keys to move through the work and Esc to close.
- **About, Services, Contact**: with a "Book a shoot" button in the header.

Reduced-motion settings are respected, and it works down to phone size.

## Fill in the placeholders

Placeholder text and images have a dashed red underline or outline on the page. In the code they carry a `data-placeholder` attribute (or `placeholder: true` on a series in `js/main.js`). Remove that marker as you replace each one, so you can tell at a glance what's left.

- [ ] **Photos:** the images in `images/` are generated stand-ins. Add yours (landscape 3:2 works best, about 1400px on the long side) and point the `src` entries in `SERIES` at the top of `js/main.js` to them.
- [ ] **Series:** in `SERIES` at the top of `js/main.js`, set each series `name` and each photo's `title` and `place`. Set `featured: true` on the photos for the opening slideshow. Add or remove series and photos as you need.
- [ ] **Intro line** under your name (`index.html`, `.hero__role`), plus the matching `<meta name="description">`.
- [ ] **About:** the two paragraphs, the based-in / clients / published-in list, and `images/portrait.jpg`.
- [ ] **Services:** the three services and their descriptions.
- [ ] **Contact:** the reply-time line, the email address (both the `href` and the text), the Instagram link and the phone number.
- [ ] **Name:** "Jesey" appears in the title, top bar, hero, slideshow, portrait alt text and footer. Change it if you'd rather use your full name.

## Run it

It's static HTML, CSS and JavaScript with no build step. Open `index.html`, or serve the folder:

```bash
python3 -m http.server 8000
```
