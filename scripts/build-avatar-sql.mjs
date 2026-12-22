// Writes the item rows in the avatars migration from avatar/src/catalog.js, so the site and database can't disagree.
// Run: npm run build:avatars   (then npm run build:sql)
import { readFileSync, writeFileSync } from 'node:fs';
import { LIST, SEASONS } from '../avatar/src/catalog.js';

const file = new URL('../supabase/migrations/20270206000000_avatars.sql', import.meta.url);
const q = (s) => s == null ? 'null' : `'${String(s).replaceAll("'", "''")}'`;
export const itemsSql = () => `-- BEGIN GENERATED ITEMS
insert into public.avatar_seasons (id, name, starts, ends) values
${Object.entries(SEASONS).map(([id, s]) => `  (${[q(id), q(s.name), s.from[0] * 100 + s.from[1], s.to[0] * 100 + s.to[1]].join(', ')})`).join(',\n')}
on conflict (id) do update set name = excluded.name, starts = excluded.starts, ends = excluded.ends;
insert into public.avatar_items (slot, id, name, unlock, need, badge, season) values
${LIST.map(i => `  (${[q(i.slot), q(i.id), q(i.name), q(i.unlock.type), i.unlock.need, q(i.unlock.badge), q(i.unlock.season)].join(', ')})`).join(',\n')}
on conflict (slot, id) do update set name = excluded.name, unlock = excluded.unlock, need = excluded.need, badge = excluded.badge, season = excluded.season;
-- END GENERATED ITEMS`;
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const sql = readFileSync(file, 'utf8');
  writeFileSync(file, sql.replace(/-- BEGIN GENERATED ITEMS[\s\S]*?-- END GENERATED ITEMS/, () => itemsSql()));
  console.log(`Wrote ${LIST.length} avatar items into the migration.`);
}
