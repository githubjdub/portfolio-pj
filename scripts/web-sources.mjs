// The files app/ is built from, and one hash of them all. The tests use it to catch a source change without a new build.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function sourceFiles(root) {
  return [...readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true }).filter(f => f.isFile())
    .map(f => join(f.parentPath ?? f.path, f.name).slice(root.length).replaceAll('\\', '/').replace(/^\//, '')), 'avatar/studio.js', 'avatar/item.js', 'index.html', 'scripts/build-web.mjs', 'package.json'].sort();
}
export function sourceHash(root) {
  const h = createHash('sha256');
  // Versions in index.html are written by the build itself, so they don't count as a change. Neither do line endings.
  for (const f of sourceFiles(root)) h.update(f).update(readFileSync(join(root, f), 'utf8').replaceAll('\r\n', '\n').replace(/\?v=\w*/g, '?v='));
  return h.digest('hex').slice(0, 16);
}
