/* Jesey Sanchez — portfolio
   One requestAnimationFrame loop runs the page: Lenis advances first, then each pinned
   section reads its own progress and writes styles directly. No scroll state anywhere else. */
(() => {
  'use strict';

  // ── Scroll math ───────────────────────────────────────────
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  /** Where v sits between a and b, clamped to 0–1. Every beat is written in this unit. */
  const range = (v, a, b) => clamp((v - a) / (b - a));
  const smoothstep = (t) => t * t * (3 - 2 * t);
  const easeOutCubic = (t) => 1 - (1 - t) ** 3;
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── Engine ────────────────────────────────────────────────
  let lenis = null;
  // Smoothing is the only change to how the page scrolls; reduced motion turns it off.
  if (!reduced && typeof window.Lenis === 'function') {
    lenis = new window.Lenis({ lerp: 0.09, smoothWheel: true, wheelMultiplier: 0.9 });
  }
  const subscribers = new Set();
  const loop = (time) => {
    if (lenis) lenis.raf(time);
    subscribers.forEach((fn) => fn(time));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  function pinProgress(el) {
    const rect = el.getBoundingClientRect();
    const vh = window.innerHeight;
    return { p: clamp(-rect.top / Math.max(1, rect.height - vh)), rect, vh };
  }

  /** Run render(p) for a pinned section while it's on screen and its progress moved. */
  function drive(section, render) {
    let last = -1;
    let force = true;
    subscribers.add(() => {
      const { p, rect, vh } = pinProgress(section);
      if (!force && (rect.bottom < 0 || rect.top > vh)) return;
      if (!force && Math.abs(p - last) < 0.00005) return;
      force = false;
      last = p;
      render(p);
    });
    return () => { force = true; };
  }

  // In-page links glide through Lenis.
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href');
    const target = id === '#top' ? 0 : document.querySelector(id);
    if (target == null) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(target, { duration: 1.6 });
    else if (typeof target === 'number') window.scrollTo({ top: 0 });
    else target.scrollIntoView();
    if (typeof target !== 'number') {
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }
  });

  // Nav colour: ink over the light table and the paper band, paper over everything else.
  const nav = document.querySelector('.nav');
  const paperBand = document.getElementById('contact');
  let heroOnPaper = true;
  let navPaper = null;
  subscribers.add(() => {
    const navH = nav.offsetHeight;
    const heroRect = document.getElementById('hero')?.getBoundingClientRect();
    const inHero = heroRect && heroRect.bottom > navH;
    const onBand = paperBand && paperBand.getBoundingClientRect().top < navH * 0.6;
    const paper = (inHero && heroOnPaper) || !!onBand;
    if (paper !== navPaper) {
      navPaper = paper;
      nav.classList.toggle('is-on-paper', paper);
    }
  });

  // ─────────────────────────────────────────────────────────
  // HERO — the light table
  // ─────────────────────────────────────────────────────────
  // 0.00–0.04  hold on the light table
  // 0.03–0.16  the index card slides away
  // 0.04–0.17  the grease pencil circles frame 14A; "this one." is written beside it
  // 0.20–0.27  the circle fades as the frame is picked up
  // 0.18–0.60  the frame lifts off the sheet and grows to fill the screen, still a negative
  // 0.22–0.55  the light table goes dark around it
  // 0.42–0.53  under the enlarger: the negative burns out to white paper
  // 0.50–0.76  in the developer: the print comes up out of the white
  // 0.74–0.88  the headline settles on the finished print
  const BEATS = {
    card: [0.03, 0.16],
    pencil: [0.04, 0.17],
    note: [0.12, 0.18],
    pencilOut: [0.2, 0.27],
    lift: [0.18, 0.6],
    dim: [0.22, 0.55],
    neg: [0.42, 0.53],
    dev: [0.5, 0.76],
    copy: [0.74, 0.88],
  };

  // Seven strips of nine frames, cut from the stand-in sittings. 'S' is the select.
  const STRIPS = [
    ['b1', 'b2', 'b3', 'b1', 'b2', 'b3', 'c1', 'c2', 'c3'],
    ['d1', 'd3', 'd2', 'd1', 'd3', 'e1', 'e3', 'e2', 'e1'],
    ['h1', 'h2', 'h1', 'a1', 'a5', 'a4', 'a2', 'a3', 'a1'],
    ['a5', 'a1', 'a3', 'a2', 'S', 'a4', 'a5', 'a2', 'a3'],
    ['f1', 'f3', 'f2', 'f1', 'f3', 'g1', 'g3', 'g2', 'g1'],
    ['c3', 'c1', 'c2', 'c3', 'c1', 'b3', 'b1', 'b2', 'b3'],
    ['e2', 'e1', 'e3', 'e2', 'g2', 'g1', 'g3', 'd2', 'd1'],
  ];
  // Small hand-laid offsets so the sheet doesn't look generated. The select's strip stays square.
  const STRIP_ROT = [0.5, -0.35, 0.25, 0, -0.45, 0.3, -0.2];
  const STRIP_DX = [-0.2, 0.35, -0.5, 0, 0.25, -0.3, 0.45]; // in frame widths

  const hero = document.getElementById('hero');
  if (hero) {
    const pin = hero.querySelector('.hero__pin');
    const table = hero.querySelector('.hero__table');
    const sheet = hero.querySelector('.sheet');
    const pencil = hero.querySelector('.pencil');
    const pencilPath = pencil.querySelector('path');
    const note = hero.querySelector('.pencil__note');
    const dim = hero.querySelector('.hero__dim');
    const inner = hero.querySelector('.print__inner');
    const neg = hero.querySelector('.print__neg');
    const paper = hero.querySelector('.print__paper');
    const scrim = hero.querySelector('.print__scrim');
    const card = hero.querySelector('.card');
    const copy = hero.querySelector('.hero__copy');
    const caption = hero.querySelector('.hero__caption');
    const hudL = hero.querySelector('[data-hud="left"]');
    const hudR = hero.querySelector('[data-hud="right"]');

    // Build the sheet.
    let select = null;
    const frag = document.createDocumentFragment();
    STRIPS.forEach((row, i) => {
      const strip = document.createElement('div');
      strip.className = 'strip';
      strip.style.setProperty('--r', `${STRIP_ROT[i]}deg`);
      strip.style.setProperty('--dx', `calc(var(--fw) * ${STRIP_DX[i]})`);
      row.forEach((key, j) => {
        const n = ((i * 9 + j - 18 + 36) % 36) + 1; // the select lands on 14
        const cell = document.createElement('div');
        cell.className = 'frame';
        cell.dataset.edge = `▸ ${n}A      ${n}`;
        const img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.src = key === 'S' ? 'img/hero-neg-d.webp' : `img/sheet/${key}.webp`;
        cell.appendChild(img);
        if (key === 'S') {
          cell.classList.add('frame--select');
          select = cell;
        }
        strip.appendChild(cell);
      });
      frag.appendChild(strip);
    });
    sheet.appendChild(frag);

    // Layout, measured on load and on resize.
    const L = { W: 0, H: 0, R: null, s0: 1, win: null, portrait: false };
    function layout() {
      const W = pin.clientWidth;
      const H = pin.clientHeight;
      const portrait = W / H < 1;
      // Centre the select where the eye already is: a little right of centre on a wide screen.
      const cx = portrait ? 0.5 : 0.58;
      const cy = portrait ? 0.34 : 0.4;
      sheet.style.transform = 'none';
      table.style.transform = 'none';
      const sr = sheet.getBoundingClientRect();
      const fr = select.getBoundingClientRect();
      const tx = W * cx - (fr.left - sr.left + fr.width / 2);
      const ty = H * cy - (fr.top - sr.top + fr.height / 2);
      sheet.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;

      // The sheet sits at the pin's top-left, so this is the select's rect inside the pin.
      const R = { x: tx + (fr.left - sr.left), y: ty + (fr.top - sr.top), w: fr.width, h: fr.height };

      // The print layer is full-screen at scale 1. At the start it is scaled down uniformly and
      // clipped to a 3:2 window over the sitter (fx, fy), so the picture never changes its crop.
      const s0 = Math.max(R.w / W, R.h / H);
      const ww = R.w / s0;
      const wh = R.h / s0;
      const fx = portrait ? 0.5 : 0.62;
      const fy = portrait ? 0.27 : 0.45;
      const wx = clamp(fx * W - ww / 2, 0, W - ww);
      const wy = clamp(fy * H - wh / 2, 0, H - wh);
      Object.assign(L, { W, H, R, s0, win: { x: wx, y: wy, w: ww, h: wh }, portrait });

      // Grease pencil around the frame; the note above and to the right of it.
      const px = R.w * 0.24;
      const py = R.h * 0.3;
      Object.assign(pencil.style, {
        left: `${R.x - px}px`,
        top: `${R.y - py}px`,
        width: `${R.w + px * 2}px`,
        height: `${R.h + py * 2}px`,
      });
      const noteW = note.offsetWidth;
      const nx = Math.min(R.x + R.w * (portrait ? 0.55 : 0.92), W - noteW - 12);
      const ny = R.y - py - note.offsetHeight * (portrait ? 0.9 : 0.55);
      note.style.left = `${nx}px`;
      note.style.top = `${ny}px`;
      table.style.transformOrigin = `${R.x + R.w / 2}px ${R.y + R.h / 2}px`;
    }

    let step = -1;
    function setHud(i, devSeconds) {
      if (i === 2) {
        const s = Math.round(devSeconds);
        hudR.textContent = `Dev ${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')} / 01:30`;
      }
      if (i === step) return;
      step = i;
      const states = [
        ['Light table · Roll 214', 'Frame 14A'],
        ['Under the enlarger', 'Exposure 8 s · f/8'],
        ['In the developer', null],
        ['Frame 14A · the select', 'Fibre print · 8×10'],
      ];
      hudL.textContent = states[i][0];
      if (states[i][1]) hudR.textContent = states[i][1];
    }

    function render(p) {
      const { W, H, R, s0, win } = L;
      if (!R) return;

      // Index card
      const c = easeInOutCubic(range(p, ...BEATS.card));
      card.style.opacity = String(1 - c);
      card.style.transform = `translate3d(0, ${c * 14}vh, 0) rotate(${-1.2 - c * 2}deg)`;
      card.style.visibility = c >= 1 ? 'hidden' : '';

      // Grease pencil
      const draw = easeOutCubic(range(p, ...BEATS.pencil));
      const out = range(p, ...BEATS.pencilOut);
      pencilPath.style.strokeDashoffset = String(1 - draw);
      pencil.style.opacity = String(1 - out);
      const nIn = easeOutCubic(range(p, ...BEATS.note));
      note.style.opacity = String(nIn * (1 - out));
      note.style.transform = `translate3d(${(1 - nIn) * -10}px, 0, 0) rotate(-7deg)`;

      // The lift
      const e = smoothstep(range(p, ...BEATS.lift));
      const s = lerp(s0, 1, e);
      const lx = lerp(win.x, 0, e);
      const ly = lerp(win.y, 0, e);
      const lw = lerp(win.w, W, e);
      const lh = lerp(win.h, H, e);
      // Screen position of the window glides from the select's rect to the corner.
      const tx = lerp(R.x, 0, e) - s * lx;
      const ty = lerp(R.y, 0, e) - s * ly;
      inner.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${s})`;
      inner.style.clipPath = e >= 1 ? 'none' : `inset(${ly}px ${W - lx - lw}px ${H - ly - lh}px ${lx}px)`;
      table.style.transform = `scale(${1 + e * 0.06})`;
      const dk = easeInOutCubic(range(p, ...BEATS.dim));
      dim.style.opacity = String(dk * 0.92);
      // Readouts and nav switch to paper once the table has gone more than half dark.


      // Enlarger, then developer
      const n = range(p, ...BEATS.neg);
      const d = range(p, ...BEATS.dev);
      neg.style.opacity = String(1 - n);
      // The print comes up shadows-first: white paper thins out over the image.
      paper.style.opacity = String(n >= 1 ? 1 - easeInOutCubic(d) : n);
      // …except while the screen is mostly blank white paper.
      const paperOp = n >= 1 ? 1 - easeInOutCubic(d) : n;
      const dark = dk > 0.5 && !(paperOp > 0.5 && e > 0.85);
      if (dark === heroOnPaper) {
        heroOnPaper = !dark;
        hero.classList.toggle('is-dark', dark);
      }
      scrim.style.opacity = String(range(p, 0.64, 0.84));

      // Headline
      const t = easeOutCubic(range(p, ...BEATS.copy));
      copy.style.opacity = String(t);
      copy.style.visibility = t > 0 ? 'visible' : 'hidden';
      copy.style.transform = `translate3d(0, ${(1 - t) * 3}vh, 0)`;
      caption.style.opacity = String(range(p, 0.8, 0.92) * 0.9);

      const i = p < 0.2 ? 0 : p < 0.5 ? 1 : p < 0.76 ? 2 : 3;
      setHud(i, d * 90);
    }

    const invalidate = drive(hero, render);
    const relayout = () => {
      layout();
      invalidate();
    };
    relayout();
    hero.classList.add('is-ready');
    addEventListener('resize', relayout);
    document.fonts?.ready.then(relayout);
  }

  // ─────────────────────────────────────────────────────────
  // WORK — the sideways reel
  // ─────────────────────────────────────────────────────────
  const reel = document.getElementById('work');
  if (reel) {
    const track = reel.querySelector('.reel__track');
    const cards = [...reel.querySelectorAll('.reel__card')];
    const imgs = cards.map((c) => c.querySelector('img'));
    const bar = reel.querySelector('.bar > span');
    const now = reel.querySelector('.reel__now');
    let shown = -1;

    const invalidate = drive(reel, (p) => {
      const vw = innerWidth;
      const narrow = vw < 768 || vw / innerHeight < 1;
      const focus = narrow ? 0.5 : 0.62; // focus line, as a fraction of the viewport width
      const k = range(p, 0.04, 0.96);
      // offsetLeft is the untransformed layout position, so it stays stable while the track moves.
      const first = cards[0];
      const last = cards[cards.length - 1];
      const startC = track.offsetLeft + first.offsetLeft + first.offsetWidth / 2;
      const endC = track.offsetLeft + last.offsetLeft + last.offsetWidth / 2;
      // Travel from the first card on the focus line (or where it sits) to the last one on it.
      const from = Math.min(0, vw * focus - startC);
      const to = vw * focus - endC;
      track.style.transform = `translate3d(${lerp(from, to, k)}px, 0, 0)`;

      let nearest = 0;
      let best = Infinity;
      const rects = cards.map((c) => c.getBoundingClientRect()); // read everything, then write
      rects.forEach((r, i) => {
        const off = (r.left + r.width / 2 - vw * focus) / vw;
        const a = clamp(Math.abs(off) * 1.6);
        cards[i].style.opacity = String(1 - a * 0.55);
        cards[i].style.transform = `scale(${1 - a * 0.07})`;
        if (!reduced) imgs[i].style.transform = `translate3d(${off * -60}px, 0, 0) scale(1.12)`;
        if (Math.abs(off) < best) {
          best = Math.abs(off);
          nearest = i;
        }
      });
      bar.style.transform = `scaleX(${k})`;
      if (nearest !== shown) {
        shown = nearest;
        now.textContent = String(nearest + 1).padStart(2, '0');
      }
    });
    addEventListener('resize', invalidate);
  }

  // ─────────────────────────────────────────────────────────
  // Reveals
  // ─────────────────────────────────────────────────────────
  const targets = document.querySelectorAll('[data-reveal]');
  if (!('IntersectionObserver' in window) || reduced) {
    targets.forEach((el) => el.classList.add('is-in'));
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    targets.forEach((el) => io.observe(el));
  }

  // ─────────────────────────────────────────────────────────
  // Footer wordmark: fitted to the width by measurement
  // ─────────────────────────────────────────────────────────
  const mark = document.querySelector('.wordmark');
  if (mark) {
    const parent = mark.parentElement;
    const fit = () => {
      mark.style.fontSize = '100px';
      const natural = mark.offsetWidth;
      if (natural > 0) mark.style.fontSize = `${(100 * parent.clientWidth) / natural}px`;
    };
    fit();
    document.fonts?.ready.then(fit);
    new ResizeObserver(fit).observe(parent);
  }
})();
