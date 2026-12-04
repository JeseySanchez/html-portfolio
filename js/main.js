/* ------------------------------------------------------------------
   Your work lives here. Everything below is placeholder: swap in your
   own photos and words, and delete `placeholder: true` from a series
   once it's filled in (that removes its red underline).

   - name: the series name, used for the filter tabs
   - photos: src (path to the image), title, place
   - featured: true also puts a photo in the opening slideshow
------------------------------------------------------------------- */
const SERIES = [
  {
    name: "Series one", placeholder: true,
    photos: [
      { src: "images/tide-2.jpg", title: "Photo title", place: "Place", featured: true },
      { src: "images/tide-5.jpg", title: "Photo title", place: "Place" },
      { src: "images/tide-1.jpg", title: "Photo title", place: "Place" },
      { src: "images/tide-3.jpg", title: "Photo title", place: "Place" },
      { src: "images/tide-6.jpg", title: "Photo title", place: "Place" },
    ],
  },
  {
    name: "Series two", placeholder: true,
    photos: [
      { src: "images/room-6.jpg", title: "Photo title", place: "Place", featured: true },
      { src: "images/room-2.jpg", title: "Photo title", place: "Place" },
      { src: "images/room-3.jpg", title: "Photo title", place: "Place" },
      { src: "images/room-4.jpg", title: "Photo title", place: "Place" },
      { src: "images/room-1.jpg", title: "Photo title", place: "Place" },
    ],
  },
  {
    name: "Series three", placeholder: true,
    photos: [
      { src: "images/salt-3.jpg", title: "Photo title", place: "Place", featured: true },
      { src: "images/salt-6.jpg", title: "Photo title", place: "Place" },
      { src: "images/salt-1.jpg", title: "Photo title", place: "Place" },
      { src: "images/salt-5.jpg", title: "Photo title", place: "Place" },
    ],
  },
  {
    name: "Series four", placeholder: true,
    photos: [
      { src: "images/night-5.jpg", title: "Photo title", place: "Place", featured: true },
      { src: "images/night-1.jpg", title: "Photo title", place: "Place" },
      { src: "images/night-3.jpg", title: "Photo title", place: "Place" },
      { src: "images/night-6.jpg", title: "Photo title", place: "Place" },
    ],
  },
];

/* ------------------------------------------------------------------ */
{
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const ALL = SERIES.flatMap(s => s.photos.map(p => ({ ...p, series: s })));
  const $ = (sel, root = document) => root.querySelector(sel);

  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === "class") n.className = v;
      else if (k === "style") n.style.cssText = v;
      else n.setAttribute(k, v === true ? "" : v);
    }
    n.append(...kids);
    return n;
  }

  /* ---------- Header turns solid once you're past the slideshow ---------- */
  const head = $("[data-head]");
  const heroEl = $("[data-hero]");
  const setHead = () => head.classList.toggle("is-solid", heroEl.getBoundingClientRect().bottom <= head.offsetHeight + 40);
  addEventListener("scroll", setHead, { passive: true });
  addEventListener("resize", setHead);
  setHead();

  /* ---------- Opening slideshow ---------- */
  (() => {
    const DURATION = 6000;
    const slidesEl = $("[data-slides]");
    const cap = $("[data-hero-caption]");
    const count = $("[data-hero-count]");
    const bar = $("[data-hero-bar]");
    const featured = ALL.filter(p => p.featured);
    let at = 0, timer = 0, busy = false;

    const slides = featured.map((p, i) => {
      const s = el("div", { class: "slide" + (i === 0 ? " is-current" : ""), "aria-hidden": i === 0 ? "false" : "true" },
        el("img", { src: p.src, alt: `${p.title}, ${p.place}`, width: 1400, height: 933, loading: i === 0 ? "eager" : "lazy", fetchpriority: i === 0 ? "high" : null }));
      slidesEl.append(s);
      return s;
    });

    function label() {
      const p = featured[at];
      cap.replaceChildren(`${p.series.name}, ${p.title}`);
      cap.toggleAttribute("data-placeholder", !!p.series.placeholder);
      count.textContent = `${at + 1} / ${featured.length}`;
    }
    function restartBar() {
      bar.classList.remove("is-running");
      if (reduce.matches) return;
      void bar.offsetWidth;
      bar.style.setProperty("--dur", DURATION + "ms");
      bar.classList.add("is-running");
    }
    function schedule() {
      clearTimeout(timer);
      if (reduce.matches || document.hidden) return;
      timer = setTimeout(() => go(at + 1, 1), DURATION);
      restartBar();
    }
    function go(next, dir) {
      if (busy || featured.length < 2) return;
      next = (next + featured.length) % featured.length;
      if (next === at) return;
      const from = slides[at], to = slides[next];
      at = next;
      label();
      if (reduce.matches) {
        from.className = "slide"; to.className = "slide is-current";
        schedule();
        return;
      }
      busy = true;
      from.className = "slide is-leaving";
      to.className = "slide is-entering" + (dir < 0 ? " from-left" : "");
      to.addEventListener("animationend", () => {
        from.className = "slide";
        to.className = "slide is-current";
        busy = false;
      }, { once: true });
      slides.forEach(s => s.setAttribute("aria-hidden", String(s !== to)));
      schedule();
    }

    $("[data-hero-next]").addEventListener("click", () => go(at + 1, 1));
    $("[data-hero-prev]").addEventListener("click", () => go(at - 1, -1));
    document.addEventListener("visibilitychange", () => (document.hidden ? clearTimeout(timer) : schedule()));

    label();
    if (!reduce.matches) {
      heroEl.classList.add("is-opening");
      setTimeout(() => heroEl.classList.remove("is-opening"), 2400);
    }
    schedule();
  })();

  /* ---------- Work grid with series filter ---------- */
  const grid = $("[data-grid]");
  const tabs = $("[data-tabs]");
  let shown = ALL;
  // a repeating rhythm of wide and narrow tiles across a 12-column grid
  const RHYTHM = [
    { span: 7, ratio: "3 / 2" }, { span: 5, ratio: "15 / 14" },
    { span: 5, ratio: "15 / 14" }, { span: 7, ratio: "3 / 2" },
    { span: 4, ratio: "4 / 5" }, { span: 4, ratio: "4 / 5" }, { span: 4, ratio: "4 / 5" },
  ];

  function renderGrid() {
    grid.replaceChildren(...shown.map((p, i) => {
      const r = RHYTHM[i % RHYTHM.length];
      const index = ALL.indexOf(p);
      const img = el("img", { src: p.src, alt: `${p.title}, ${p.place}`, width: 1400, height: 933, loading: "lazy", decoding: "async" });
      return el("li", { class: "tile", style: `--span:${r.span};--ratio:${r.ratio};view-transition-name:t${index}` },
        el("button", { type: "button", "data-index": index, "aria-label": `Open ${p.title}, ${p.place}` },
          el("div", { class: "tile__img" }, img),
          el("div", { class: "tile__cap", "data-placeholder": !!p.series.placeholder },
            el("span", {}, p.title), el("span", {}, p.series.name))));
    }));
  }

  function setFilter(name, btn) {
    tabs.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
    const apply = () => { shown = name ? ALL.filter(p => p.series.name === name) : ALL; renderGrid(); };
    if (document.startViewTransition && !reduce.matches) document.startViewTransition(apply);
    else apply();
  }

  [null, ...SERIES.map(s => s.name)].forEach((name, i) => {
    const b = el("button", { type: "button", "aria-pressed": String(i === 0), "data-placeholder": name && SERIES[i - 1].placeholder },
      name || "All");
    b.addEventListener("click", () => setFilter(name, b));
    tabs.append(b);
  });
  renderGrid();

  /* ---------- Full-size viewer ---------- */
  const dlg = $("[data-viewer]");
  const vImg = $("[data-viewer-img]");
  const vCap = $("[data-caption]");
  let current = -1, busy = false;
  const thumb = i => $(`.tile button[data-index="${i}"] img`, grid);

  function fill(i) {
    const p = ALL[i];
    current = i;
    vImg.src = p.src;
    vImg.alt = `${p.title}, ${p.place}`;
    vCap.replaceChildren(el("b", {}, p.title), el("span", {}, `${p.place}. ${p.series.name}`));
    vCap.toggleAttribute("data-placeholder", !!p.series.placeholder);
  }
  // FLIP from the tile to the full-size image
  function flip(from, to, back) {
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const s = Math.max(from.width / to.width, from.height / to.height);
    const k = [{ transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: back ? 0 : .4 }, { transform: "none", opacity: 1 }];
    return vImg.animate(back ? k.reverse() : k, { duration: back ? 360 : 560, easing: "cubic-bezier(.2,.7,.1,1)", fill: "both" }).finished;
  }
  async function open(i) {
    if (busy) return;
    busy = true;
    fill(i);
    try { await vImg.decode(); } catch (_) {}
    dlg.showModal();
    const t = thumb(i);
    if (t && !reduce.matches) { await flip(t.getBoundingClientRect(), vImg.getBoundingClientRect(), false); vImg.getAnimations().forEach(a => a.cancel()); }
    busy = false;
  }
  async function close() {
    if (busy || !dlg.open) return;
    busy = true;
    const r = thumb(current)?.getBoundingClientRect();
    if (r && r.bottom > 0 && r.top < innerHeight && !reduce.matches) {
      dlg.classList.add("is-closing");
      await flip(r, vImg.getBoundingClientRect(), true);
    }
    dlg.close();
    dlg.classList.remove("is-closing");
    vImg.getAnimations().forEach(a => a.cancel());
    $(`.tile button[data-index="${current}"]`, grid)?.focus({ preventScroll: true });
    busy = false;
  }
  async function step(dir) {
    if (busy) return;
    const list = shown.map(p => ALL.indexOf(p));
    const next = list[(list.indexOf(current) + dir + list.length) % list.length];
    fill(next);
    try { await vImg.decode(); } catch (_) {}
    if (!reduce.matches) vImg.animate([{ opacity: 0, transform: `translateX(${dir * 20}px)` }, { opacity: 1, transform: "none" }], { duration: 320, easing: "cubic-bezier(.2,.7,.1,1)" });
  }

  grid.addEventListener("click", e => { const b = e.target.closest("button[data-index]"); if (b) open(Number(b.dataset.index)); });
  $("[data-close]").addEventListener("click", close);
  $("[data-prev]").addEventListener("click", () => step(-1));
  $("[data-next]").addEventListener("click", () => step(1));
  dlg.addEventListener("cancel", e => { e.preventDefault(); close(); });
  dlg.addEventListener("click", e => { if (e.target === dlg || e.target.classList.contains("viewer__stage")) close(); });
  dlg.addEventListener("keydown", e => { if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); });
}
