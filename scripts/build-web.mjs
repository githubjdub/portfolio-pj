// Builds what the browser downloads (app/) from the source (src/, avatar/studio.js and index.html):
//   app/core.js                      everything the first page needs, from src/app/*.js in name order
//   app/{tools,arena,member,studio,gifts,month,talk,syndicate,tour}.js  fetched when someone opens them (see src/app/14a-pages.js)
//   app/vendor.js                    supabase-js and the parts of d3 the code uses
//   app/app.css                      src/styles.css and the Tailwind classes found in the source
// and writes each file's version into index.html and at the top of the file, so browsers can keep a file until it changes (sw.js).
//   npm install && npm run build
import { build, transform } from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { sourceHash } from './web-sources.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), OUT = join(ROOT, 'app');
const need = createRequire(import.meta.url);
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10);
const version = (pkg) => JSON.parse(read(`node_modules/${pkg}/package.json`)).version;
const sizes = [];
function write(name, text) {
  writeFileSync(join(OUT, name), text);
  sizes.push(`${name.padEnd(12)} ${String(Math.round(Buffer.byteLength(text) / 1024)).padStart(5)} KB, ${Math.round(gzipSync(text).length / 1024)} KB to download`);
}
const folder = (dir) => readdirSync(join(ROOT, 'src', dir)).filter(f => f.endsWith('.js')).sort().map(f => read(`src/${dir}/${f}`)).join('\n');
// Top-level names are shared between the files, so only local names are shortened. That is esbuild's default for plain scripts.
const minify = async (code, define) => (await transform(code, { minify: true, target: 'es2020', legalComments: 'none', define })).code;

mkdirSync(join(OUT, 'fonts'), { recursive: true });

// Pages first: core carries their versions.
const versions = {};
const LATER = ['tools', 'arena', 'member', 'studio', 'gifts', 'month', 'talk', 'tour', 'syndicate'];
for (const name of LATER) {
  const code = await minify(folder(name));
  versions[name] = hash(code);
  write(`${name}.js`, `if(!folioFile(${JSON.stringify(name)},"${versions[name]}"))throw new Error("Updating Folio");\n${code}`);
}
const core = await minify(folder('app'), { __PAGE_FILES__: JSON.stringify(versions) });
versions.core = hash(core);
write('core.js', `(u=>{u&&u!=="${versions.core}"&&reloadForUpdate("${versions.core}")})(new URL(document.currentScript.src).searchParams.get("v"));\n${core}`);

const used = [...new Set(['app', ...LATER].map(folder).join('').match(/\bd3\.[a-zA-Z]\w*/g))].map(x => x.slice(3)).sort();
const d3 = (await build({
  stdin: { contents: `export { ${used.join(', ')} } from 'd3';`, resolveDir: ROOT }, bundle: true, minify: true, write: false, format: 'iife', globalName: 'd3', target: 'es2020', legalComments: 'none'
})).outputFiles[0].text;
const vendor = `/* d3 ${version('d3')}, Copyright Mike Bostock, ISC License: https://github.com/d3/d3/blob/main/LICENSE\n   supabase-js ${version('@supabase/supabase-js')}, Copyright Supabase, MIT License: https://github.com/supabase/supabase-js/blob/master/LICENSE */\n${d3}\n${read('node_modules/@supabase/supabase-js/dist/umd/supabase.js')}`;
versions.vendor = hash(vendor);
write('vendor.js', `/* ${versions.vendor} */\n${vendor}`);

// The site's own rules come before Tailwind's classes, so a class in the markup always wins.
const postcss = need('postcss'), tailwind = need('tailwindcss');
const css = await postcss([tailwind({ config: join(ROOT, 'src/tailwind.config.cjs') })])
  .process(`@tailwind base;\n@tailwind components;\n${read('src/styles.css')}\n@tailwind utilities;`, { from: undefined });
const cssMin = (await transform(css.css, { loader: 'css', minify: true, target: 'es2020' })).code;
versions.app = hash(cssMin);
write('app.css', `/* ${versions.app} */\n${cssMin}`);
for (const [pkg, file, as] of [['inter', 'inter-latin-wght-normal', 'inter'], ['inter', 'inter-latin-ext-wght-normal', 'inter-ext'], ['jetbrains-mono', 'jetbrains-mono-latin-wght-normal', 'mono']]) {
  copyFileSync(join(ROOT, `node_modules/@fontsource-variable/${pkg}/files/${file}.woff2`), join(OUT, `fonts/${as}.woff2`));
  if (!existsSync(join(OUT, `fonts/${pkg}-LICENSE.txt`))) copyFileSync(join(ROOT, `node_modules/@fontsource-variable/${pkg}/LICENSE`), join(OUT, `fonts/${pkg}-LICENSE.txt`));
}

const html = read('index.html').replace(/(app\/(vendor|core)\.js|app\/(app)\.css)\?v=\w*/g, (_, file, js, sheet) => `${file}?v=${versions[js || sheet]}`);
writeFileSync(join(ROOT, 'index.html'), html);
writeFileSync(join(OUT, 'build.json'), `${JSON.stringify({ source: sourceHash(ROOT), versions }, null, 2)}\n`);
console.log(sizes.join('\n'));
