/* Christine Guttmann — Fiber Art · Faden und Kreuzstich
   A thread hangs from a needle at the mouse pointer; a click on empty page
   space sets a cross stitch on a grid centred on the page. Stitches are kept
   per page in localStorage. Taken over from the "Faden und Kreuzstich"
   prototype with its default settings; the tuning panel is left out.

   Off inside the CMS editor (window.__CMS_PAGE__), so clicks while editing
   never stitch. The thread is off for touch devices and for
   prefers-reduced-motion; stitches then appear without animation. */

(() => {
  'use strict';

  const S = {
    length: 195,   // thread length, px
    weight: 5,     // gravity
    width: 2,      // thread width, px
    links: true,   // thread from stitch to stitch when they are at most one thread length apart
    stiffness: 0.35, // resistance to bending, 0 (limp) to 1 (wire-like)
    damping: 0.955,  // velocity kept per frame; lower = settles faster, less swing
    grid: 12,      // stitch size, px
    every: 0,      // change colour every n stitches (0 = never)
    needle: true,
    holes: true,
  };
  const PALETTE = ['#a8322d', '#2b3f6b', '#c08a2b', '#5d6b3a', '#5fa9b2', '#3a3a3a'];
  const MAX_STITCHES = 3000;
  const KEY = 'gt-faden-stitches-v1:' + location.pathname.replace(/\/index\.html$/, '/');
  const NO_STITCH = 'a, button, input, select, textarea, label, summary, .site-header, .lightbox, .slider-dots, .filters, [data-no-stitch]';
  const NO_NEEDLE = 'a, button, input, select, textarea, label, summary';

  const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch { return []; } };
  const save = (v) => { try { if (v.length) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* storage blocked */ } };

  function init() {
    if (window.__CMS_PAGE__) return;

    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
    const root = document.documentElement;
    let colorIdx = 0;
    let stitchCount = 0;

    // ---------- layers ----------
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.id = 'stitches';
    svg.setAttribute('aria-hidden', 'true');
    const canvas = document.createElement('canvas');
    canvas.id = 'thread';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(svg, canvas);
    svg.classList.toggle('show-holes', S.holes);
    const ctx = canvas.getContext('2d');

    // ---------- thread (verlet rope on canvas) ----------
    const N = 26;
    let pts = [];
    let dpr = 1, vw = 0, vh = 0;
    const mouse = { x: -999, y: -999, inside: false, overLink: false };
    let pin = null; // {x, y, until}
    let raf = 0;

    const threadActive = () => finePointer.matches && !reduceMotion.matches;
    const hidden = () => document.body.classList.contains('lb-open') || document.body.classList.contains('nav-open');

    function resizeCanvas() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      vw = innerWidth; vh = innerHeight;
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Needle geometry: tip at the cursor hotspot, eye up and to the right.
    const NEEDLE_LEN = 30;
    const U = (() => { const x = 1, y = -1.7, l = Math.hypot(x, y); return { x: x / l, y: y / l }; })();
    const showNeedle = () => S.needle && !mouse.overLink;
    function anchor() {
      if (showNeedle()) return { x: mouse.x + U.x * (NEEDLE_LEN - 4), y: mouse.y + U.y * (NEEDLE_LEN - 4) };
      return { x: mouse.x + 1, y: mouse.y + 1 };
    }
    function resetRope() {
      const a = anchor(), seg = S.length / (N - 1);
      pts = Array.from({ length: N }, (_, i) => ({ x: a.x, y: a.y + i * seg, px: a.x, py: a.y + i * seg }));
    }

    function step() {
      const a = anchor();
      const seg = S.length / (N - 1);
      const g = 0.07 * S.weight;
      const damp = S.damping;
      const p0 = pts[0];
      p0.x = p0.px = a.x; p0.y = p0.py = a.y;
      for (let i = 1; i < N; i++) {
        const p = pts[i];
        const vx = (p.x - p.px) * damp, vy = (p.y - p.py) * damp;
        p.px = p.x; p.py = p.y;
        p.x += vx; p.y += vy + g;
      }
      const pinned = pin && performance.now() < pin.until;
      if (!pinned) pin = null;
      for (let k = 0; k < 18; k++) {
        // length constraints between neighbours
        for (let i = 0; i < N - 1; i++) {
          const p = pts[i], q = pts[i + 1];
          const dx = q.x - p.x, dy = q.y - p.y;
          const d = Math.hypot(dx, dy) || 1e-6;
          const diff = (d - seg) / d;
          if (i === 0) { q.x -= dx * diff; q.y -= dy * diff; }
          else if (pinned && i === N - 2) { p.x += dx * diff; p.y += dy * diff; }
          else { p.x += dx * diff * 0.5; p.y += dy * diff * 0.5; q.x -= dx * diff * 0.5; q.y -= dy * diff * 0.5; }
        }
        // bending: keep points two apart from folding together
        if (S.stiffness > 0) {
          for (let i = 0; i < N - 2; i++) {
            const p = pts[i], r = pts[i + 2];
            const dx = r.x - p.x, dy = r.y - p.y;
            const d = Math.hypot(dx, dy) || 1e-6;
            const rest = seg * 2;
            if (d >= rest) continue;
            const c = (d - rest) / d * S.stiffness;
            if (i === 0) { r.x -= dx * c; r.y -= dy * c; }
            else if (pinned && i === N - 3) { p.x += dx * c; p.y += dy * c; }
            else { p.x += dx * c * 0.5; p.y += dy * c * 0.5; r.x -= dx * c * 0.5; r.y -= dy * c * 0.5; }
          }
        }
        if (pinned) { const e = pts[N - 1]; e.x = pin.x; e.y = pin.y; }
      }
      // No stretch: walk down from the needle and put every point at exactly one
      // segment from the one above. Moving the previous position along with it
      // keeps this correction from adding energy (no rubber-band rebound).
      if (!pinned) {
        for (let i = 1; i < N; i++) {
          const p = pts[i - 1], q = pts[i];
          const dx = q.x - p.x, dy = q.y - p.y;
          const d = Math.hypot(dx, dy) || 1e-6;
          const nx = p.x + dx / d * seg, ny = p.y + dy / d * seg;
          q.px += nx - q.x; q.py += ny - q.y;
          q.x = nx; q.y = ny;
        }
      }
    }

    function tracePath() {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < N - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        ctx.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
      }
      ctx.lineTo(pts[N - 1].x, pts[N - 1].y);
    }

    // The needle itself is a CSS cursor image (see style.css, html.needle-on), so the
    // system draws it without lag; the canvas only draws the thread hanging from its eye.

    let dirty = null; // area drawn last frame, cleared before the next one
    function clearDirty() {
      if (dirty) ctx.clearRect(dirty.x, dirty.y, dirty.w, dirty.h);
      dirty = null;
    }

    function draw() {
      clearDirty();
      if (!mouse.inside || hidden()) return;
      const color = PALETTE[colorIdx];
      const w = S.width;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';

      if (showNeedle()) { // short tail on the far side of the eye
        const a = pts[0];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(a.x + 6, a.y + 2, a.x + 7, a.y + 13);
        ctx.lineWidth = w; ctx.strokeStyle = color; ctx.stroke();
      }

      tracePath();
      ctx.lineWidth = w; ctx.strokeStyle = color; ctx.setLineDash([]); ctx.stroke();
      tracePath(); // twisted-ply highlight
      ctx.lineWidth = Math.max(0.6, w * 0.45);
      ctx.strokeStyle = 'rgba(255,255,255,.38)';
      ctx.setLineDash([w * 1.1, w * 1.7]);
      ctx.stroke();
      ctx.setLineDash([]);
      const e = pts[N - 1]; // knot
      ctx.beginPath(); ctx.arc(e.x, e.y, w * 0.95, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();

      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
      const m = w * 2 + 16; // line width, knot, tail
      dirty = { x: Math.floor(x0 - m), y: Math.floor(y0 - m), w: Math.ceil(x1 - x0 + 2 * m), h: Math.ceil(y1 - y0 + 2 * m) };
    }

    // Stop redrawing once the thread hangs still; the next pointer move restarts it.
    let still = 0;
    function settled() {
      let max = 0;
      for (const p of pts) { const d = Math.abs(p.x - p.px) + Math.abs(p.y - p.py); if (d > max) max = d; }
      still = max < 0.02 && !pin ? still + 1 : 0;
      return still > 20;
    }

    function loop() {
      raf = 0;
      if (!threadActive() || document.hidden || !mouse.inside || hidden()) { clearDirty(); return; }
      step(); draw();
      if (!settled()) raf = requestAnimationFrame(loop);
    }
    function startLoop() { still = 0; if (!raf && threadActive() && !document.hidden) raf = requestAnimationFrame(loop); }

    function applyClasses() { root.classList.toggle('needle-on', S.needle && threadActive()); }

    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const wasOut = !mouse.inside;
      mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true;
      mouse.overLink = !!(e.target.closest && e.target.closest(NO_NEEDLE));
      if (wasOut) resetRope();
      startLoop();
    }, { passive: true });
    root.addEventListener('pointerleave', () => { mouse.inside = false; startLoop(); });
    document.addEventListener('visibilitychange', startLoop);
    addEventListener('resize', () => { resizeCanvas(); dirty = null; startLoop(); });

    // ---------- stitches (SVG in page coordinates, grid centred on the page) ----------
    let stitches = []; // {i, j, s, c, seed}
    const elements = new Map();
    const keyOf = (st) => `${st.s}:${st.i}:${st.j}`;

    function rng(seed) { // mulberry32
      return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    }
    function el(name, attrs) { const n = document.createElementNS(NS, name); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; }

    function leg(g, x1, y1, x2, y2, bend, s, color, delay, animate) {
      const mx = (x1 + x2) / 2 - (y2 - y1) * bend, my = (y1 + y2) / 2 + (x2 - x1) * bend;
      const d = `M${x1.toFixed(2)} ${y1.toFixed(2)} Q${mx.toFixed(2)} ${my.toFixed(2)} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
      const len = Math.hypot(x2 - x1, y2 - y1) * 1.02;
      const w = s * 0.3;
      const base = el('path', { d, fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linecap': 'round' });
      const ply = el('path', { d, fill: 'none', stroke: 'rgba(255,255,255,.34)', 'stroke-width': w * 0.34, 'stroke-linecap': 'round', 'stroke-dasharray': `${(s * 0.15).toFixed(2)} ${(s * 0.2).toFixed(2)}` });
      g.append(base, ply);
      if (animate && base.animate) {
        const dur = 140;
        base.style.strokeDasharray = `${len} ${len + s}`;
        base.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: dur, delay, easing: 'ease-in', fill: 'backwards' });
        ply.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, delay: delay + dur, fill: 'backwards' });
      }
    }

    function renderStitch(st, animate) {
      const s = st.s, cx = (st.i + 0.5) * s, cy = (st.j + 0.5) * s, h = s / 2 - s * 0.13;
      const r = rng(st.seed);
      const jit = () => (r() - 0.5) * s * 0.1;
      const g = el('g', { class: 'st' });
      const holes = el('g', { class: 'holes', fill: 'rgba(0,0,0,.28)' });
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) holes.append(el('circle', { cx: cx + dx * s / 2, cy: cy + dy * s / 2, r: Math.max(0.6, s * 0.055) }));
      g.append(holes);
      // bottom leg "/" first, then top leg "\" as in real cross stitch
      leg(g, cx - h + jit(), cy + h + jit(), cx + h + jit(), cy - h + jit(), (r() - 0.5) * 0.12, s, st.c, 0, animate);
      leg(g, cx - h + jit(), cy - h + jit(), cx + h + jit(), cy + h + jit(), (r() - 0.5) * 0.12, s, st.c, 170, animate);
      svg.append(g);
      elements.set(keyOf(st), g);
    }

    // ---------- thread from stitch to stitch ----------
    // Consecutive stitches no further apart than the thread (S.length) are joined
    // by a thread of that length, hanging as a catenary. Drawn in the stitch SVG
    // (page coordinates, behind the crosses), so scrolling costs nothing; only a
    // freshly made link animates, and only until it has settled.
    const linkLayer = el('g', { class: 'links' });
    svg.prepend(linkLayer);
    const links = new Map(); // "keyA>keyB" -> <g>
    const LINK_PTS = 40;

    const corner = (st, sx) => { const s = st.s, h = s / 2 - s * 0.13; return { x: (st.i + 0.5) * s + sx * h, y: (st.j + 0.5) * s + h }; };
    // out of A where its top leg ends (bottom right), into B where its bottom leg starts (bottom left)
    const linkEnds = (a, b) => [corner(a, 1), corner(b, -1)];

    // Resting shape of a thread of length L between P and Q (screen coords, y down).
    function catenary(P, Q, L) {
      let A = P, B = Q, flip = false;
      if (B.x < A.x) { A = Q; B = P; flip = true; }
      const h = B.x - A.x, v = B.y - A.y, chord = Math.hypot(h, v);
      const pts = [];
      if (L <= chord * 1.0005) { // taut
        for (let i = 0; i < LINK_PTS; i++) { const t = i / (LINK_PTS - 1); pts.push({ x: A.x + h * t, y: A.y + v * t }); }
      } else {
        const s = Math.sqrt(L * L - v * v);
        const r = s / Math.max(h, 1e-6);
        if (h < 1.5 || r > 1e5) { // (almost) vertical: a narrow U
          const bottom = Math.max(A.y, B.y) + (L - Math.abs(v)) / 2;
          const half = LINK_PTS / 2;
          for (let i = 0; i < half; i++) { const t = i / (half - 1); pts.push({ x: A.x + h * 0.5 * t, y: A.y + (bottom - A.y) * t }); }
          for (let i = 0; i < half; i++) { const t = i / (half - 1); pts.push({ x: A.x + h * (0.5 + 0.5 * t), y: bottom + (B.y - bottom) * t }); }
        } else {
          // solve sinh(b)/b = r for b = h / 2a
          let lo = 1e-9, hi = 1;
          while (Math.sinh(hi) / hi < r) hi *= 2;
          for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (Math.sinh(m) / m < r) lo = m; else hi = m; }
          const aa = h / (lo + hi); // = h / (2b)
          const x0 = h / 2 + aa * Math.asinh(v / s); // lowest point, relative to A
          const Y = (x) => -aa * Math.cosh((x - x0) / aa);
          const c = A.y - Y(0);
          for (let i = 0; i < LINK_PTS; i++) { const x = h * i / (LINK_PTS - 1); pts.push({ x: A.x + x, y: Y(x) + c }); }
        }
      }
      return flip ? pts.reverse() : pts;
    }

    function smoothPath(pts) {
      let d = `M${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
      for (let i = 1; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        d += ` Q${p.x.toFixed(2)} ${p.y.toFixed(2)} ${((p.x + q.x) / 2).toFixed(2)} ${((p.y + q.y) / 2).toFixed(2)}`;
      }
      const e = pts[pts.length - 1];
      return d + ` L${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
    }

    function makeLink(a, b, animate) {
      const [P, Q] = linkEnds(a, b);
      const rest = catenary(P, Q, S.length);
      const w = S.width;
      const g = el('g', { class: 'link' });
      const base = el('path', { fill: 'none', stroke: b.c, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      const ply = el('path', { fill: 'none', stroke: 'rgba(255,255,255,.38)', 'stroke-width': Math.max(0.6, w * 0.45), 'stroke-linecap': 'round', 'stroke-dasharray': `${w * 1.1} ${w * 1.7}` });
      g.append(base, ply);
      linkLayer.append(g);
      const set = (pts) => { const d = smoothPath(pts); base.setAttribute('d', d); ply.setAttribute('d', d); };
      if (!animate) { set(rest); return g; }
      // drop from the straight line into the resting sag, with a damped swing
      const straight = rest.map((_, i) => { const t = i / (rest.length - 1); return { x: P.x + (Q.x - P.x) * t, y: P.y + (Q.y - P.y) * t }; });
      const t0 = performance.now() + 250; // after the cross is stitched
      const frame = (now) => {
        if (!g.isConnected) return;
        const t = Math.max(0, now - t0) / 1000;
        const f = 1 - Math.exp(-t / 0.22) * Math.cos(t * Math.PI * 2 / 0.7);
        set(rest.map((p, i) => ({ x: straight[i].x + (p.x - straight[i].x) * f, y: straight[i].y + (p.y - straight[i].y) * f })));
        if (t < 1.6) requestAnimationFrame(frame); else set(rest);
      };
      set(straight);
      requestAnimationFrame(frame);
      return g;
    }

    let animateNewLink = false;
    function syncLinks() {
      const want = new Map();
      if (S.links) {
        for (let k = 1; k < stitches.length; k++) {
          const a = stitches[k - 1], b = stitches[k];
          const [P, Q] = linkEnds(a, b);
          if (Math.hypot(Q.x - P.x, Q.y - P.y) <= S.length) want.set(`${keyOf(a)}>${keyOf(b)}`, [a, b, k === stitches.length - 1]);
        }
      }
      for (const [k, g] of links) if (!want.has(k)) { g.remove(); links.delete(k); }
      for (const [k, [a, b, newest]] of want) if (!links.has(k)) links.set(k, makeLink(a, b, newest && animateNewLink));
      animateNewLink = false;
    }

    function removeStitch(st) { const k = keyOf(st); elements.get(k)?.remove(); elements.delete(k); }

    function addStitch(clientX, clientY) {
      const r = svg.getBoundingClientRect(); // svg sits at left:50%, top:0 of the page
      const s = S.grid;
      const st = {
        i: Math.floor((clientX - r.left) / s), j: Math.floor((clientY - r.top) / s),
        s, c: PALETTE[colorIdx], seed: (Math.random() * 2 ** 31) | 0,
      };
      const k = keyOf(st);
      if (elements.has(k)) { // same cell: replace
        removeStitch(st);
        stitches = stitches.filter((x) => keyOf(x) !== k);
      }
      stitches.push(st);
      if (stitches.length > MAX_STITCHES) removeStitch(stitches.shift());
      renderStitch(st, !reduceMotion.matches);
      animateNewLink = !reduceMotion.matches;

      // thread end dips into the stitch for a moment, like the needle pulling through
      pin = { x: r.left + (st.i + 0.5) * s, y: r.top + (st.j + 0.5) * s, until: performance.now() + 360 };

      stitchCount++;
      if (S.every > 0 && stitchCount % S.every === 0) colorIdx = (colorIdx + 1) % PALETTE.length;
      changed();
    }

    function undo() { const st = stitches.pop(); if (!st) return; removeStitch(st); changed(); }
    function clearAll() { stitches.forEach(removeStitch); stitches = []; changed(); }

    // "Unpick" button fixed to the bottom right, shown only while there are stitches.
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'faden-clear';
    clearBtn.textContent = 'Stiche auftrennen';
    clearBtn.hidden = true;
    clearBtn.addEventListener('click', clearAll);
    document.body.append(clearBtn);
    function changed() {
      save(stitches);
      clearBtn.hidden = !stitches.length;
      syncLinks();
    }

    // A click can set a stitch (thread dips in) or open the lightbox (thread hides): wake the loop.
    document.addEventListener('click', startLoop, true);
    document.addEventListener('click', (e) => {
      if (e.button !== 0 || e.defaultPrevented || hidden()) return;
      if (!e.target.closest || e.target.closest(NO_STITCH)) return;
      if (String(getSelection?.() || '').length) return; // user was selecting text
      addStitch(e.clientX, e.clientY);
    });
    addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && stitches.length
          && !(e.target.closest && e.target.closest('input, textarea, [contenteditable]'))) {
        e.preventDefault(); undo();
      }
    });
    reduceMotion.addEventListener?.('change', () => { applyClasses(); startLoop(); });
    finePointer.addEventListener?.('change', () => { applyClasses(); startLoop(); });

    // ---------- boot ----------
    resizeCanvas();
    resetRope();
    stitches = load().filter((x) => x && Number.isFinite(x.i) && Number.isFinite(x.j) && Number.isFinite(x.s));
    stitches.forEach((st) => renderStitch(st, false));
    applyClasses();
    changed();
  }

  // Deferred so the CMS's injected flag (written after this script) is visible.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
