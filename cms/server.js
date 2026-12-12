'use strict';

/* Local editing server for the Christine-Guttmann site.
 *
 * Serves the admin shell, serves the real site into a preview iframe with the
 * editor injected, writes edits back into the .html files and publishes to
 * GitHub. No npm dependencies — plain Node. Binds to localhost only. */

const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const H = require('./lib/html');
const { applyOps, PatchError } = require('./lib/patch');
const git = require('./lib/git');

const ROOT = path.resolve(__dirname, '..');
const UI = path.join(__dirname, 'ui');
const IMG_DIR = path.join(ROOT, 'assets', 'img');
const BACKUP_DIR = path.join(ROOT, '.cms-backups');

const PAGES = [
  { file: 'index.html', title: 'Startseite' },
  { file: 'ausstellungen.html', title: 'Ausstellungen' },
  { file: 'vita.html', title: 'Vita' },
  { file: 'kontakt.html', title: 'Kontakt' },
  { file: 'impressum.html', title: 'Impressum' },
  { file: 'datenschutz.html', title: 'Datenschutz' },
  { file: 'leinwand.html', title: 'Leinwand' },
  { file: 'stickereien.html', title: 'Stickereien' },
];
const PAGE_FILES = new Set(PAGES.map((p) => p.file));

const MAX_UPLOAD = 16 * 1024 * 1024;
const MAX_BODY = 24 * 1024 * 1024;
const KEEP_BACKUPS = 40;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

/* ---------- helpers ---------- */

const send = (res, code, body, headers = {}) => {
  res.writeHead(code, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
};
const sendJson = (res, code, obj) =>
  send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('Anfrage zu groß')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (err) { reject(new Error('Ungültiges JSON')); }
    });
    req.on('error', reject);
  });
}

/** Resolve a URL path inside `base`, refusing anything that escapes it. */
function safeJoin(base, urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const target = path.resolve(base, '.' + path.posix.normalize('/' + decoded));
  const rel = path.relative(base, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return target;
}

async function serveFile(res, file, transform) {
  let data;
  try { data = await fsp.readFile(file); }
  catch { return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' }); }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  if (transform) data = Buffer.from(transform(data.toString('utf8')), 'utf8');
  send(res, 200, data, { 'Content-Type': type });
}

/* ---------- preview injection ---------- */

/* The site's own main.js drives a rotating slider, a lightbox that swallows
 * clicks and a filter that hides items — all of which fight with editing.
 * In preview it is replaced by the editor, which supplies tamer versions. */
function injectEditor(html, pageFile) {
  let out = html.replace(
    /<script src="assets\/js\/main\.js"><\/script>/,
    `<script>window.__CMS_PAGE__=${JSON.stringify(pageFile)}</script>\n<script src="/__cms/editor.js"></script>`
  );
  if (out === html) {
    out = html.replace(
      /<\/body>/i,
      `<script>window.__CMS_PAGE__=${JSON.stringify(pageFile)}</script>\n<script src="/__cms/editor.js"></script>\n</body>`
    );
  }
  return out.replace(/<\/head>/i, '<link rel="stylesheet" href="/__cms/editor.css">\n</head>');
}

/* ---------- page model ---------- */

async function pageModel(file) {
  const src = await fsp.readFile(path.join(ROOT, file), 'utf8');
  const { regions } = H.findRegions(src);
  return {
    file,
    regions: regions.map((r) => ({ id: r.id, kind: r.kind, label: r.label, global: r.global })),
    stickerei: stickereiCount(src),
  };
}

async function listImages() {
  const names = await fsp.readdir(IMG_DIR);
  const out = [];
  for (const name of names) {
    if (!/\.(jpe?g|png|webp|gif)$/i.test(name)) continue;
    const st = await fsp.stat(path.join(IMG_DIR, name));
    out.push({ name, path: `assets/img/${name}`, bytes: st.size, mtime: st.mtimeMs });
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out;
}

/* ---------- writing ---------- */

async function backup(file, contents) {
  await fsp.mkdir(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  await fsp.writeFile(path.join(BACKUP_DIR, `${stamp}__${file}`), contents, 'utf8');

  const all = (await fsp.readdir(BACKUP_DIR)).filter((n) => n.endsWith('.html')).sort();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) {
    await fsp.unlink(path.join(BACKUP_DIR, old)).catch(() => {});
  }
}

/** Write atomically so a crash can never leave a half-written page. */
async function writeAtomic(file, text) {
  const target = path.join(ROOT, file);
  const tmp = `${target}.cms-tmp`;
  await fsp.writeFile(tmp, text, 'utf8');
  await fsp.rename(tmp, target);
}

async function savePage(file, regionOps) {
  if (!PAGE_FILES.has(file)) throw new PatchError(`unknown page "${file}"`);
  const src = await fsp.readFile(path.join(ROOT, file), 'utf8');
  const out = applyOps(src, regionOps);
  if (out === src) return { file, changed: false };
  await backup(file, src);
  await writeAtomic(file, out);
  return { file, changed: true };
}

/** Global regions (footer contact details) live on every page. */
async function saveGlobals(regionOps, originPage) {
  const touched = [];
  for (const { file } of PAGES) {
    if (file === originPage) continue;
    const src = await fsp.readFile(path.join(ROOT, file), 'utf8');
    const { regions } = H.findRegions(src);
    const ids = new Set(regions.filter((r) => r.global).map((r) => r.id));
    const subset = {};
    for (const [id, ops] of Object.entries(regionOps)) if (ids.has(id)) subset[id] = ops;
    if (!Object.keys(subset).length) continue;

    const out = applyOps(src, subset);
    if (out === src) continue;
    await backup(file, src);
    await writeAtomic(file, out);
    touched.push(file);
  }
  return touched;
}

/* ---------- embroidery (Stickerei) ---------- */

/* A visitor exports their stitches on leinwand.html as JSON; the owner imports
 * that file here. It is checked, rebuilt from known fields only, and written
 * into the page as <script type="application/json" id="stickerei-data">,
 * which assets/js/faden.js draws. */

const STICKEREI_RE = /[ \t]*<script type="application\/json" id="stickerei-data">[\s\S]*?<\/script>\r?\n?/;
const MAX_STITCHES = 3000;

function stickereiCount(src) {
  const m = STICKEREI_RE.exec(src);
  if (!m) return 0;
  try {
    const v = JSON.parse(m[0].replace(/^[\s\S]*?>/, '').replace(/<\/script>\s*$/, ''));
    return Array.isArray(v.stitches) ? v.stitches.length : 0;
  } catch { return 0; }
}

function cleanStitches(data) {
  const list = Array.isArray(data) ? data : data && Array.isArray(data.stitches) ? data.stitches : null;
  if (!list) throw new PatchError('Das ist keine Stickerei-Datei (von der Seite „Leinwand“ exportiert).');
  if (!list.length) throw new PatchError('Die Datei enthält keine Stiche.');
  if (list.length > MAX_STITCHES) throw new PatchError(`Zu viele Stiche (höchstens ${MAX_STITCHES}).`);
  const num = (v, lo, hi, dflt) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, +v)) : dflt);
  return list.map((x, n) => {
    if (!x || !Number.isInteger(x.i) || !Number.isInteger(x.j) || Math.abs(x.i) > 5000 || x.j < -500 || x.j > 50000
        || !(x.s >= 4 && x.s <= 40) || !/^#[0-9a-f]{6}$/i.test(x.c)) {
      throw new PatchError(`Stich Nr. ${n + 1} ist ungültig — die Datei ist beschädigt.`);
    }
    return {
      i: x.i, j: x.j, s: +x.s, c: x.c.toLowerCase(),
      w: num(x.w, 0.5, 6, 2), l: num(x.l, 20, 400, 195),
      seed: Number.isInteger(x.seed) ? x.seed | 0 : (Math.random() * 2 ** 31) | 0,
    };
  });
}

/** Put embroidery into a page (replacing any already there), or take it out (data = null). */
async function setStickerei(file, data) {
  if (!PAGE_FILES.has(file)) throw new PatchError(`unknown page "${file}"`);
  const src = await fsp.readFile(path.join(ROOT, file), 'utf8');
  let out = src.replace(STICKEREI_RE, '');
  let count = 0;
  if (data !== null) {
    const stitches = cleanStitches(data);
    count = stitches.length;
    const json = JSON.stringify({ format: 'christineguttmann-stickerei', version: 1, stitches }).replace(/</g, '\\u003c');
    const tag = `<script type="application/json" id="stickerei-data">${json}</script>\n`;
    const at = out.indexOf('<script src="assets/js/main.js"></script>');
    const end = out.search(/<\/body>/i);
    if (at >= 0) out = out.slice(0, at) + tag + out.slice(at);
    else if (end >= 0) out = out.slice(0, end) + tag + out.slice(end);
    else throw new PatchError('Seite hat kein </body>.');
  }
  if (out === src) return { file, changed: false, count };
  await backup(file, src);
  await writeAtomic(file, out);
  return { file, changed: true, count };
}

/* ---------- embroidery gallery (stickereien.html + stickereien/*.html) ---------- */

/* Each published visitor embroidery becomes a static page in stickereien/,
 * built from leinwand.html (same header and page head, so the stitches sit
 * exactly where they were made) with the stitches embedded. The data in those
 * pages is the only record: the gallery list in stickereien.html and every
 * detail page are rebuilt from it after each change, so they always match
 * the current template and footer. */

const GALLERY_DIR = path.join(ROOT, 'stickereien');
const GALLERY_PAGE = 'stickereien.html';
const GALLERY_RE = /(<!-- stickerei-galerie -->)[\s\S]*?(<!-- \/stickerei-galerie -->)/;
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const germanDate = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return m >= 1 && m <= 12 ? `${d}. ${MONTHS[m - 1]} ${y}` : ''; };
const byline = (e) => [e.name && `von ${e.name}`, germanDate(e.date)].filter(Boolean).join(' · ');

async function readGallery() {
  let names = [];
  try { names = (await fsp.readdir(GALLERY_DIR)).filter((n) => /^[a-z0-9-]+\.html$/.test(n)); } catch { return []; }
  const out = [];
  for (const n of names) {
    const m = STICKEREI_RE.exec(await fsp.readFile(path.join(GALLERY_DIR, n), 'utf8'));
    if (!m) continue;
    try {
      const v = JSON.parse(m[0].replace(/^[\s\S]*?>/, '').replace(/<\/script>\s*$/, ''));
      if (!v.meta || !Array.isArray(v.stitches)) continue;
      out.push({ slug: n.slice(0, -5), title: String(v.meta.title || ''), name: String(v.meta.name || ''), date: String(v.meta.date || ''), created: String(v.meta.created || v.meta.date || ''), stitches: v.stitches });
    } catch { /* not ours */ }
  }
  out.sort((a, b) => b.created.localeCompare(a.created) || b.slug.localeCompare(a.slug)); // newest first
  return out;
}

/** Static SVG preview: the crosses only, fitted into the card. */
function thumbnail(stitches) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const st of stitches) {
    x0 = Math.min(x0, st.i * st.s); y0 = Math.min(y0, st.j * st.s);
    x1 = Math.max(x1, (st.i + 1) * st.s); y1 = Math.max(y1, (st.j + 1) * st.s);
  }
  const pad = 12, w = x1 - x0 + 2 * pad, h = y1 - y0 + 2 * pad;
  const f = (n) => +n.toFixed(1);
  const crosses = stitches.map((st) => {
    const cx = (st.i + 0.5) * st.s, cy = (st.j + 0.5) * st.s, k = st.s / 2 - st.s * 0.13;
    return `<path d="M${f(cx - k)} ${f(cy + k)}L${f(cx + k)} ${f(cy - k)}M${f(cx - k)} ${f(cy - k)}L${f(cx + k)} ${f(cy + k)}" stroke="${st.c}" stroke-width="${f(st.s * 0.3 * (st.w / 2))}"/>`;
  }).join('');
  return `<svg viewBox="${f(x0 - pad)} ${f(y0 - pad)} ${f(w)} ${f(h)}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" fill="none" stroke-linecap="round">${crosses}</svg>`;
}

/** Detail page for one embroidery, from leinwand.html one folder down. */
function detailPage(template, e) {
  let out = template
    .replace(STICKEREI_RE, '')
    .replace(/[ \t]*<aside class="faden-panel"[\s\S]*?<\/aside>\r?\n?/, '')
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(e.title)} — Stickereien — Christine Guttmann | Fiber Art</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, `$1${esc(`Stickerei „${e.title}“ ${byline(e)}`)}`)
    .replace(/<div class="page-head">[\s\S]*?<\/div>/, `<div class="page-head">
  <h1>${esc(e.title)}</h1>
  <p>${esc(byline(e))} · <a href="${GALLERY_PAGE}">alle Stickereien</a></p>
</div>`)
    .replace(/ data-cms(?:-[a-z]+)?(?:="[^"]*")?/g, '') // not a CMS page
    .replace(/ class="current"/g, '') // no menu entry is this page
    // one folder down: make relative links and sources relative to the site root
    .replace(/\b(href|src)="(?!https?:|mailto:|tel:|data:|#|\/)([^"]*)"/g, '$1="../$2"');
  const json = JSON.stringify({ format: 'christineguttmann-stickerei', version: 1, meta: { title: e.title, name: e.name, date: e.date, created: e.created }, stitches: e.stitches })
    .replace(/</g, '\\u003c');
  const tag = `<script type="application/json" id="stickerei-data">${json}</script>\n`;
  const at = out.indexOf('<script src="../assets/js/main.js"></script>');
  if (at < 0) throw new PatchError('leinwand.html: main.js-Einbindung nicht gefunden.');
  return out.slice(0, at) + tag + out.slice(at);
}

function galleryList(entries) {
  if (!entries.length) return '\n  <p class="stickerei-empty">Noch keine Stickereien veröffentlicht.</p>\n  ';
  const items = entries.map((e) => `    <li>
      <a href="stickereien/${e.slug}.html">
        ${thumbnail(e.stitches)}
        <span class="stickerei-title">${esc(e.title)}</span>
        <span class="stickerei-meta">${esc(byline(e))} · ${e.stitches.length} Stiche</span>
      </a>
    </li>`).join('\n');
  return `\n  <ul class="stickerei-gallery">\n${items}\n  </ul>\n  `;
}

/** Rebuild every detail page and the gallery list from the stored data. */
async function rebuildGallery(entries) {
  const template = await fsp.readFile(path.join(ROOT, 'leinwand.html'), 'utf8');
  await fsp.mkdir(GALLERY_DIR, { recursive: true });
  for (const e of entries) {
    const file = path.join(GALLERY_DIR, `${e.slug}.html`);
    const html = detailPage(template, e);
    const old = await fsp.readFile(file, 'utf8').catch(() => null);
    if (old !== html) { await fsp.writeFile(`${file}.cms-tmp`, html, 'utf8'); await fsp.rename(`${file}.cms-tmp`, file); }
  }
  const src = await fsp.readFile(path.join(ROOT, GALLERY_PAGE), 'utf8');
  if (!GALLERY_RE.test(src)) throw new PatchError(`${GALLERY_PAGE}: Galerie-Markierung fehlt.`);
  const out = src.replace(GALLERY_RE, (_, a, b) => a + galleryList(entries) + b);
  if (out !== src) { await backup(GALLERY_PAGE, src); await writeAtomic(GALLERY_PAGE, out); }
}

const galleryInfo = (entries) => entries.map(({ slug, title, name, date, stitches }) => ({ slug, title, name, date, count: stitches.length }));

async function galleryAdd(body) {
  const title = String(body.title || '').trim().slice(0, 80);
  const name = String(body.name || '').trim().slice(0, 60);
  if (!title) throw new PatchError('Bitte einen Titel angeben.');
  const stitches = cleanStitches(body.data);
  const created = new Date().toISOString(), date = created.slice(0, 10);
  const entries = await readGallery();
  const base = `${date}-${slugify(title + '.x').base.toLowerCase()}`.slice(0, 80).replace(/-+$/, '');
  let slug = base, n = 2;
  while (entries.some((e) => e.slug === slug)) slug = `${base}-${n++}`;
  entries.unshift({ slug, title, name, date, created, stitches });
  await rebuildGallery(entries);
  return { slug, count: stitches.length };
}

async function galleryRemove(slug) {
  const entries = await readGallery();
  if (!entries.some((e) => e.slug === slug)) throw new PatchError('Diese Stickerei gibt es nicht (mehr).');
  await fsp.unlink(path.join(GALLERY_DIR, `${slug}.html`));
  await rebuildGallery(entries.filter((e) => e.slug !== slug));
  return { slug };
}

/* ---------- uploads ---------- */

function slugify(name) {
  const ext = (path.extname(name) || '.jpg').toLowerCase();
  const base = path.basename(name, path.extname(name))
    // umlauts first: NFD would otherwise reduce "ä" to a bare "a"
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70) || 'bild';
  return { base, ext: ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg' };
}

async function uniquePath(base, ext) {
  let name = `${base}${ext}`;
  let n = 1;
  while (fs.existsSync(path.join(IMG_DIR, name))) name = `${base}-${n++}${ext}`;
  return name;
}

async function handleUpload(body) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,/.exec(body.dataUrl || '');
  if (!m) throw new PatchError('Nur JPG-, PNG- oder WebP-Bilder werden unterstützt.');
  const buf = Buffer.from(body.dataUrl.slice(m[0].length), 'base64');
  if (!buf.length) throw new PatchError('Die Bilddatei ist leer.');
  if (buf.length > MAX_UPLOAD) throw new PatchError('Das Bild ist zu groß (max. 16 MB).');

  const fromMime = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[m[1]];
  const { base } = slugify(body.name || 'bild');
  const name = await uniquePath(base, fromMime);
  await fsp.writeFile(path.join(IMG_DIR, name), buf);
  return { name, path: `assets/img/${name}`, bytes: buf.length };
}

/* ---------- routes ---------- */

async function handleApi(req, res, url) {
  const route = url.pathname.slice('/api/'.length);

  if (req.method === 'GET' && route === 'state') {
    return sendJson(res, 200, {
      pages: await Promise.all(PAGES.map(async (p) => ({ ...p, ...(await pageModel(p.file)) }))),
      galerie: galleryInfo(await readGallery()),
      git: await git.status(),
    });
  }

  if (req.method === 'GET' && route === 'images') {
    return sendJson(res, 200, { images: await listImages() });
  }

  if (req.method === 'GET' && route === 'git') {
    return sendJson(res, 200, await git.status());
  }

  if (req.method === 'POST' && route === 'save') {
    const body = await readBody(req);
    const page = String(body.page || '');
    const ops = body.regions || {};
    const result = await savePage(page, ops);
    const alsoTouched = await saveGlobals(ops, page);
    const galerie = await readGallery();
    if (galerie.length) await rebuildGallery(galerie);
    return sendJson(res, 200, { ok: true, ...result, alsoTouched, git: await git.status() });
  }

  if (req.method === 'POST' && route === 'upload') {
    const body = await readBody(req);
    return sendJson(res, 200, { ok: true, ...(await handleUpload(body)) });
  }

  if (req.method === 'POST' && route === 'stickerei') {
    const body = await readBody(req);
    const result = await setStickerei(String(body.page || ''), body.remove ? null : body.data);
    return sendJson(res, 200, { ok: true, ...result, git: await git.status() });
  }

  if (req.method === 'POST' && route === 'galerie') {
    const body = await readBody(req);
    const result = body.remove ? await galleryRemove(String(body.remove)) : await galleryAdd(body);
    return sendJson(res, 200, { ok: true, ...result, galerie: galleryInfo(await readGallery()), git: await git.status() });
  }

  if (req.method === 'POST' && route === 'publish') {
    const body = await readBody(req);
    const result = await git.publish(body.message);
    return sendJson(res, result.ok ? 200 : 400, result);
  }

  if (req.method === 'POST' && route === 'discard') {
    const result = await git.discardAll();
    return sendJson(res, result.ok ? 200 : 400, { ...result, git: await git.status() });
  }

  return sendJson(res, 404, { error: 'unknown endpoint' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);

    if (url.pathname === '/' || url.pathname === '/index') {
      return serveFile(res, path.join(UI, 'admin.html'));
    }

    if (url.pathname.startsWith('/__cms/')) {
      const file = safeJoin(UI, url.pathname.slice('/__cms'.length));
      return file ? serveFile(res, file) : send(res, 403, 'Forbidden');
    }

    if (url.pathname.startsWith('/preview/')) {
      const rel = url.pathname.slice('/preview'.length) || '/';
      const file = safeJoin(ROOT, rel === '/' ? '/index.html' : rel);
      if (!file) return send(res, 403, 'Forbidden');
      const name = path.basename(file);
      if (PAGE_FILES.has(name)) return serveFile(res, file, (html) => injectEditor(html, name));
      return serveFile(res, file);
    }

    const file = safeJoin(ROOT, url.pathname);
    return file ? serveFile(res, file) : send(res, 403, 'Forbidden');
  } catch (err) {
    const isUserError = err instanceof PatchError || err instanceof H.ParseError;
    if (!isUserError) console.error('[cms]', err);
    return sendJson(res, isUserError ? 400 : 500, { error: err.message || String(err) });
  }
});

function listen(port, attemptsLeft = 12) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attemptsLeft > 0) return listen(port + 1, attemptsLeft - 1);
    console.error('Server konnte nicht gestartet werden:', err.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${server.address().port}/`;
    console.log(`\n  Website-Editor läuft auf ${url}`);
    console.log('  Zum Beenden dieses Fenster schließen oder Strg+C drücken.\n');
    if (process.env.CMS_NO_OPEN !== '1') {
      require('child_process').exec(`start "" "${url}"`, { windowsHide: true });
    }
  });
}

listen(parseInt(process.env.CMS_PORT, 10) || 4321);
