/* ------------------------------------------------------------------
   Your photographs live here. Each roll becomes one film strip.
   - src: path to the image (3:2 landscape works best on the sheet)
   - title / place: shown in the full-size view
   - circled: true puts a grease-pencil circle round it (your picks)
   - firstFrame: the edge-print number of the strip's first frame
   - placeholder: true underlines the roll's text in red so it's easy to
     spot; delete it once you've filled the roll in
   Everything below is placeholder: swap in your own photos and words.
------------------------------------------------------------------- */
const ROLLS = [
  {
    title: "Series one", year: "Year", firstFrame: 13, placeholder: true,
    frames: [
      { src: "images/tide-1.jpg", title: "Photo title", place: "Place" },
      { src: "images/tide-2.jpg", title: "Photo title", place: "Place", circled: true },
      { src: "images/tide-3.jpg", title: "Photo title", place: "Place" },
      { src: "images/tide-4.jpg", title: "Photo title", place: "Place" },
      { src: "images/tide-5.jpg", title: "Photo title", place: "Place", circled: true },
      { src: "images/tide-6.jpg", title: "Photo title", place: "Place" },
    ],
  },
  {
    title: "Series two", year: "Year", firstFrame: 4, placeholder: true,
    frames: [
      { src: "images/salt-1.jpg", title: "Photo title", place: "Place" },
      { src: "images/salt-2.jpg", title: "Photo title", place: "Place" },
      { src: "images/salt-3.jpg", title: "Photo title", place: "Place", circled: true },
      { src: "images/salt-4.jpg", title: "Photo title", place: "Place" },
      { src: "images/salt-5.jpg", title: "Photo title", place: "Place" },
      { src: "images/salt-6.jpg", title: "Photo title", place: "Place", circled: true },
    ],
  },
  {
    title: "Series three", year: "Year", firstFrame: 22, placeholder: true,
    frames: [
      { src: "images/room-1.jpg", title: "Photo title", place: "Place" },
      { src: "images/room-2.jpg", title: "Photo title", place: "Place", circled: true },
      { src: "images/room-3.jpg", title: "Photo title", place: "Place" },
      { src: "images/room-4.jpg", title: "Photo title", place: "Place" },
      { src: "images/room-5.jpg", title: "Photo title", place: "Place" },
      { src: "images/room-6.jpg", title: "Photo title", place: "Place", circled: true },
    ],
  },
  {
    title: "Series four", year: "Year", firstFrame: 30, placeholder: true,
    frames: [
      { src: "images/night-1.jpg", title: "Photo title", place: "Place", circled: true },
      { src: "images/night-2.jpg", title: "Photo title", place: "Place" },
      { src: "images/night-3.jpg", title: "Photo title", place: "Place" },
      { src: "images/night-4.jpg", title: "Photo title", place: "Place" },
      { src: "images/night-5.jpg", title: "Photo title", place: "Place", circled: true },
      { src: "images/night-6.jpg", title: "Photo title", place: "Place" },
    ],
  },
];

/* ------------------------------------------------------------------ */

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const finePointer = matchMedia("(hover: hover) and (pointer: fine) and (min-width: 761px)");
const sheet = document.querySelector("[data-sheet]");
const all = []; // flat list of frames, in sheet order

/* A hand-drawn circle: a little more than one wobbly turn, never closing neatly. */
function scribble(seed) {
  let s = seed * 9301 + 49297;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const cx = 69, cy = 50, turns = 1.12 + rand() * 0.12, n = 26;
  const start = -Math.PI * (0.5 + rand() * 0.6);
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const a = start + t * turns * Math.PI * 2;
    const drift = 1 - t * (0.05 + rand() * 0.03);           // hand spirals in a touch
    const j = 1 + (rand() - 0.5) * 0.06;
    pts.push([cx + Math.cos(a) * 64 * drift * j, cy + Math.sin(a) * 44 * drift * j]);
  }
  // Catmull–Rom to cubic Bézier
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "style") n.style.cssText = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids);
  return n;
}

function buildSheet() {
  const tilts = [-0.28, 0.18, -0.12, 0.3, -0.2];
  const nudges = [-3, 4, 0, -5, 2];
  
  ROLLS.forEach((roll, r) => {
    let m = 0;
    const top = el("div", { class: "edge edge--top", "aria-hidden": "true" });
    const frames = el("ol", { class: "frames" });

    roll.frames.forEach((f, k) => {
      const num = roll.firstFrame + k;
      const index = all.length;
      all.push({ ...f, roll, num });

      top.append(el("span", { class: "edge__cell" }, el("span", {}, String(num)), el("span", {}, `▸${num}A`)));

      const img = el("img", {
        src: f.src, alt: `${f.title}, ${f.place}`, width: "1400", height: "933", decoding: "async",
      });
      const btn = el("button", {
        type: "button", class: "frame", "data-index": String(index),
        "aria-label": `Open frame ${num}: ${f.title}, ${f.place}${f.circled ? " (circled)" : ""}`,
        style: `--i:${k}`,
      }, img);

      if (f.circled) {
        btn.dataset.circled = "";
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("class", "mark");
        svg.setAttribute("viewBox", "0 0 138 100"); // roughly the circle box's real aspect, so the stroke stays even
        svg.setAttribute("preserveAspectRatio", "none");
        svg.setAttribute("aria-hidden", "true");
        svg.style.setProperty("--m", m++);
        const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        p.setAttribute("d", scribble(index + 3));
        p.setAttribute("pathLength", "1");
        svg.append(p);
        btn.append(svg);
      }
      frames.append(el("li", {}, btn));
    });

    const bottom = el("div", { class: "edge edge--bottom", "aria-hidden": "true" },
      el("span", { class: "edge__title", ...(roll.placeholder && { "data-placeholder": "" }) }, roll.title.toUpperCase()),
      el("span", {}, String(roll.year)),
      el("span", {}, `${roll.frames.length} frames`),
    );

    const strip = el("div", {
      class: "strip", role: "group", "aria-label": `${roll.title}, ${roll.year}`,
      style: `--tilt:${tilts[r % tilts.length]}deg;--nudge:${nudges[r % nudges.length]}px`,
    }, top, el("div", { class: "sprockets" }), frames, el("div", { class: "sprockets" }), bottom);

    sheet.append(el("div", { class: "strip-scroll" }, strip));
  });

  document.querySelector('[data-count="all"]').textContent = all.length;
  document.querySelector('[data-count="circled"]').textContent = all.filter(f => f.circled).length;
}

/* ---------- Each strip develops, then gets marked, as it comes into view ---------- */
function develop() {
  if (reduceMotion.matches || !("IntersectionObserver" in window)) return;
  const strips = sheet.querySelectorAll(".strip");
  strips.forEach(s => s.classList.add("is-pending"));
  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const strip = e.target;
      io.unobserve(strip);
      strip.classList.replace("is-pending", "is-developing");
      const marks = strip.querySelectorAll(".mark path");
      const imgs = strip.querySelectorAll(".frame img");
      const last = marks[marks.length - 1] || imgs[imgs.length - 1];
      // once it has run, drop the class so filters and the loupe see the settled strip
      last.addEventListener("animationend", () => {
        strip.classList.remove("is-developing");
        loupe.refresh();
      }, { once: true });
    }
  }, { threshold: 0.2 });
  strips.forEach(s => io.observe(s));
}

/* ---------- All / Circled ---------- */
function setupFilter() {
  const btns = document.querySelectorAll("[data-filter]");
  btns.forEach(b => b.addEventListener("click", () => {
    btns.forEach(o => o.setAttribute("aria-pressed", String(o === b)));
    sheet.classList.toggle("only-circled", b.dataset.filter === "circled");
    loupe.refresh();
  }));
}

/* ---------- Loupe: a magnified clone of the sheet follows the pointer ---------- */
const loupe = (() => {
  const ZOOM = 2.6;
  let node, inner, R = 120, rect, raf = 0, px = 0, py = 0, stale = true;

  function make() {
    node = el("div", { class: "loupe", "aria-hidden": "true" });
    inner = el("div", { class: "loupe__inner" });
    node.append(inner);
    document.body.append(node);
  }
  function refresh() { stale = true; }
  function rebuild() {
    const clone = sheet.cloneNode(true);
    clone.classList.remove("has-loupe");
    clone.querySelectorAll(".strip").forEach(n => n.classList.remove("is-pending", "is-developing"));
    clone.removeAttribute("data-sheet");
    clone.querySelectorAll("[id]").forEach(n => n.removeAttribute("id"));
    clone.querySelectorAll("button").forEach(n => n.setAttribute("tabindex", "-1"));
    clone.style.width = sheet.offsetWidth + "px";
    clone.style.margin = "0";
    inner.replaceChildren(clone);
    R = node.offsetWidth / 2;
    stale = false;
  }
  function paint() {
    raf = 0;
    const x = px - rect.left, y = py - rect.top;
    node.style.transform = `translate(${px - R}px, ${py - R}px)`;
    inner.style.transform = `translate(${R - x * ZOOM}px, ${R - y * ZOOM}px) scale(${ZOOM})`;
  }
  function move(e) {
    px = e.clientX; py = e.clientY;
    rect = sheet.getBoundingClientRect();
    if (!raf) raf = requestAnimationFrame(paint);
  }
  function enter(e) {
    if (!finePointer.matches) return;
    if (stale) rebuild();
    sheet.classList.add("has-loupe");
    move(e);
    paint();
    node.classList.add("is-on");
  }
  function leave() {
    node.classList.remove("is-on");
    sheet.classList.remove("has-loupe");
  }

  function init() {
    make();
    sheet.addEventListener("pointerenter", enter);
    sheet.addEventListener("pointermove", e => { if (node.classList.contains("is-on")) move(e); });
    sheet.addEventListener("pointerleave", leave);
    addEventListener("resize", refresh);
    addEventListener("scroll", () => { if (node.classList.contains("is-on")) { rect = sheet.getBoundingClientRect(); if (!raf) raf = requestAnimationFrame(paint); } }, { passive: true });
  }
  return { init, refresh, hide: leave };
})();

/* ---------- Full-size viewer ---------- */
const viewer = (() => {
  const dlg = document.querySelector("[data-viewer]");
  const img = dlg.querySelector("[data-viewer-img]");
  const cap = dlg.querySelector("[data-caption]");
  let current = -1, busy = false;

  const thumb = i => sheet.querySelector(`.frame[data-index="${i}"] img`);
  const visible = () => all.map((f, i) => i).filter(i => !sheet.classList.contains("only-circled") || all[i].circled);

  function fill(i) {
    const f = all[i];
    current = i;
    img.src = f.src;
    img.alt = `${f.title}, ${f.place}`;
    cap.innerHTML = "";
    cap.append(el("b", {}, f.title), `${f.place}, ${f.roll.year}`, el("span", { class: "num" }, `${f.roll.title}, frame ${f.num}`));
    cap.toggleAttribute("data-placeholder", !!f.roll.placeholder);
  }

  // FLIP: animate from the thumbnail's box to the full-size box
  function flip(from, to, reverse) {
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const s = from.width / to.width;
    const frames = [
      { transform: `translate(${dx}px, ${dy}px) scale(${s})`, boxShadow: "0 0 0 0 rgba(0,0,0,0)" },
      { transform: "none" },
    ];
    return img.animate(reverse ? frames.reverse() : frames, {
      duration: reverse ? 380 : 560, easing: "cubic-bezier(.2,.7,.2,1)", fill: "both",
    }).finished;
  }

  async function open(i) {
    if (busy) return;
    busy = true;
    loupe.hide();
    fill(i);
    try { await img.decode(); } catch (_) {}
    dlg.showModal();
    const t = thumb(i);
    if (!reduceMotion.matches && t) {
      await flip(t.getBoundingClientRect(), img.getBoundingClientRect(), false);
      img.getAnimations().forEach(a => a.cancel());
    }
    busy = false;
  }

  async function close() {
    if (busy || !dlg.open) return;
    busy = true;
    const t = thumb(current);
    const r = t?.getBoundingClientRect();
    const onScreen = r && r.bottom > 0 && r.top < innerHeight;
    if (!reduceMotion.matches && onScreen) {
      dlg.classList.add("is-closing");
      await flip(r, img.getBoundingClientRect(), true);
    }
    dlg.close();
    dlg.classList.remove("is-closing");
    img.getAnimations().forEach(a => a.cancel());
    sheet.querySelector(`.frame[data-index="${current}"]`)?.focus({ preventScroll: true });
    busy = false;
  }

  async function step(dir) {
    if (busy) return;
    const list = visible();
    const at = list.indexOf(current);
    const next = list[(at + dir + list.length) % list.length];
    fill(next);
    try { await img.decode(); } catch (_) {}
    if (!reduceMotion.matches) {
      img.animate([{ opacity: 0, transform: `translateX(${dir * 24}px)` }, { opacity: 1, transform: "none" }],
        { duration: 320, easing: "cubic-bezier(.2,.7,.2,1)" });
    }
  }

  function init() {
    sheet.addEventListener("click", e => {
      const b = e.target.closest(".frame");
      if (b) open(Number(b.dataset.index));
    });
    dlg.querySelector("[data-close]").addEventListener("click", close);
    dlg.querySelector("[data-prev]").addEventListener("click", () => step(-1));
    dlg.querySelector("[data-next]").addEventListener("click", () => step(1));
    dlg.addEventListener("cancel", e => { e.preventDefault(); close(); });
    dlg.addEventListener("click", e => { if (e.target === dlg || e.target.classList.contains("viewer__stage")) close(); });
    dlg.addEventListener("keydown", e => {
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    });
  }
  return { init };
})();

buildSheet();
develop();
setupFilter();
loupe.init();
viewer.init();
