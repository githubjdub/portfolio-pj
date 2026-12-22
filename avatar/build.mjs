// Rebuilds everything the site loads for avatars from avatar/src:
//   avatar3d.js        the 3D engine with only the parts of three.js it uses
//   items/looks.webp   one picture per complete look (looks.js)
//   items/<slot>.webp  one sheet of item pictures per slot, in catalogue order
//   items/tabs.webp    the picture on each wardrobe tab
//   foo-*.webp         the standard Foo, so nobody has to load the 3D engine just to see a default avatar
// Tools are not part of the site:  npm i --no-save three@0.188 esbuild playwright   then   node avatar/build.mjs [bundle|pictures [names]]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { availableParallelism } from 'node:os';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { delimiter, join, normalize, sep } from 'node:path';

const HERE = fileURLToPath(new URL('.', import.meta.url)), paths = [process.cwd(), HERE, ...(process.env.NODE_PATH || '').split(delimiter).filter(Boolean)];
const need = (name) => { const r = createRequire(import.meta.url); return r(r.resolve(name, { paths: paths.flatMap(p => [p, join(p, '..')]) })); };
const what = process.argv[2] || 'all';

if (what !== 'pictures') {
  const out = await need('esbuild').build({
    entryPoints: [join(HERE, 'src/engine.js')], bundle: true, minify: true, format: 'esm', target: 'es2022', outfile: join(HERE, 'avatar3d.js'), metafile: true, logLevel: 'error',
    nodePaths: paths.flatMap(p => [p, join(p, 'node_modules')]), legalComments: 'inline',
    banner: { js: '/* Folio avatars. Built from avatar/src by avatar/build.mjs: edit the source, not this file.\n   Includes three.js, Copyright 2010-2026 three.js authors, MIT License: https://github.com/mrdoob/three.js/blob/dev/LICENSE */' }
  });
  console.log('avatar3d.js', Math.round(Object.values(out.metafile.outputs)[0].bytes / 1024), 'KB');
}
if (what !== 'bundle') {
  mkdirSync(join(HERE, 'items'), { recursive: true });
  const srv = createServer((q, r) => {
    const path = normalize(join(HERE, new URL(q.url, 'http://x').pathname));
    if (path === HERE || !path.startsWith(HERE.endsWith(sep) ? HERE : HERE + sep)) { r.setHeader('content-type', 'text/html'); return r.end('<!doctype html><title>build</title>'); }
    try { const b = readFileSync(path); r.setHeader('content-type', path.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); r.end(b); } catch { r.writeHead(404); r.end(); }
  }).listen(0, '127.0.0.1');
  await new Promise(ok => srv.once('listening', ok));
  const browser = await need('playwright').chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const run = async (fn, arg) => { const p = await browser.newPage(); p.on('pageerror', e => console.error(e.message)); await p.goto(url); const v = await p.evaluate(fn, arg); await p.close(); return v; };
  const save = (name, b64) => { const b = Buffer.from(b64, 'base64'); writeFileSync(join(HERE, name), b); console.log(name, Math.round(b.length / 1024), 'KB'); };
  const { SLOTS } = await import('./src/catalog.js'), { LOOKS, LOOK_SHEET } = await import('./src/looks.js'), { TAB_PICTURES } = await import('./src/shelves.js');
  const sheet = async (slot) => save(`items/${slot}.webp`, await run(async (slot) => {
    const E = await import('/avatar3d.js'), list = E.LIST.filter(i => i.slot === slot), S = E.SHEET.size, cols = E.SHEET.cols, pad = 3; // the gap stops a neighbour showing when the sheet is scaled
    const c = document.createElement('canvas'); c.width = S * cols; c.height = S * Math.ceil(list.length / cols); const g = c.getContext('2d');
    list.forEach((it, i) => g.drawImage(E.itemPicture(slot, it.id, S), (i % cols) * S + pad, Math.floor(i / cols) * S + pad, S - pad * 2, S - pad * 2));
    return c.toDataURL('image/webp', .86).split(',')[1];
  }, slot));
  const faces = async () => save('items/face.webp', await run(async () => {   // every face and hair choice, in FACE_OPTIONS order
    const E = await import('/avatar3d.js'), list = Object.entries(E.FACE_OPTIONS).flatMap(([k, v]) => v.map(id => [k, id])), S = E.SHEET.size, cols = E.SHEET.cols, pad = 3; // the gap stops a neighbour showing when the sheet is scaled
    const c = document.createElement('canvas'); c.width = S * cols; c.height = S * Math.ceil(list.length / cols); const g = c.getContext('2d');
    list.forEach(([k, id], i) => g.drawImage(E.facePicture(k, id, S), (i % cols) * S + pad, Math.floor(i / cols) * S + pad, S - pad * 2, S - pad * 2));
    return c.toDataURL('image/webp', .86).split(',')[1];
  }));
  const looks = async () => save('items/looks.webp', await run(async ({ list, S, cols }) => {
    const E = await import('/avatar3d.js'), c = document.createElement('canvas'); c.width = S * cols; c.height = S * Math.ceil(list.length / cols); const g = c.getContext('2d');
    list.forEach((l, i) => g.drawImage(E.drawStill({ ...E.DEFAULT_AVATAR, mouth: 'smile', ...l.look }, { view: 'full', size: S }), (i % cols) * S, Math.floor(i / cols) * S));
    return c.toDataURL('image/webp', .84).split(',')[1];
  }, { list: LOOKS, S: LOOK_SHEET.size, cols: LOOK_SHEET.cols }));
  const tabs = async () => save('items/tabs.webp', await run(async ({ list, S }) => {   // the picture on each wardrobe tab, in TAB_PICTURES order
    const E = await import('/avatar3d.js'), c = document.createElement('canvas'), pad = 2; c.width = S * list.length; c.height = S; const g = c.getContext('2d');
    list.forEach((id, i) => g.drawImage(E.tabPicture(id, S), i * S + pad, pad, S - pad * 2, S - pad * 2));
    return c.toDataURL('image/webp', .88).split(',')[1];
  }, { list: TAB_PICTURES, S: 128 }));
  const foo = async ([name, opts]) => save(name, await run(async (opts) => {
    const E = await import('/avatar3d.js'), b = await E.snapshot(E.DEFAULT_AVATAR, opts), a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const x of a) s += String.fromCharCode(x); return btoa(s);
  }, opts));
  const only = process.argv[3]?.split(',');   // e.g. "pictures tabs,hat" rebuilds just those
  const jobs = [['looks', looks], ['tabs', tabs], ['face', faces], ...SLOTS.map(x => [x.id, () => sheet(x.id)]), ...[['foo.webp', { size: 256 }], ['foo-full.webp', { size: 720, width: 1728, view: 'full' }], ['foo-banner.webp', { size: 416, width: 1536, view: 'full' }]].map(f => [f[0], () => foo(f)])].filter(j => !only || only.includes(j[0]));
  await Promise.all(Array.from({ length: Math.min(6, availableParallelism()) }).map(async () => { while (jobs.length) await jobs.shift()[1](); }));
  await browser.close(); srv.close();
}
