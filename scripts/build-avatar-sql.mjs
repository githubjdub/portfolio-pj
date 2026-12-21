// Writes the item rows in the avatars migration from avatar/src/catalog.js, so the site and database can't disagree.
// Run: npm run build:avatars   (then npm run build:sql)
import { readFileSync, writeFileSync } from 'node:fs';
import { LIST } from '../avatar/src/catalog.js';

const file = new URL('../supabase/migrations/20270206000000_avatars.sql', import.meta.url);
const q = (s) => s == null ? 'null' : `'${String(s).replaceAll("'", "''")}'`;
export const itemsSql = () => `-- BEGIN GENERATED ITEMS
insert into public.avatar_items (slot, id, name, unlock, need, badge) values
${LIST.map(i => `  (${[q(i.slot), q(i.id), q(i.name), q(i.unlock.type), i.unlock.need, q(i.unlock.badge)].join(', ')})`).join(',\n')}
on conflict (slot, id) do update set name = excluded.name, unlock = excluded.unlock, need = excluded.need, badge = excluded.badge;
-- END GENERATED ITEMS`;
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const sql = readFileSync(file, 'utf8');
  writeFileSync(file, sql.replace(/-- BEGIN GENERATED ITEMS[\s\S]*?-- END GENERATED ITEMS/, () => itemsSql()));
  console.log(`Wrote ${LIST.length} avatar items into the migration.`);
}
