// The first step of a run: what it loads, for the steps after it. It runs before anything is installed, so it needs nothing but Node.
import { appendFileSync } from 'node:fs';
import { db as makeDb } from './lib/db.mjs';
import { pick, clockOn } from './lib/pick.mjs';

const env = process.env, { sources, days, clock } = pick({ event: env.EVENT, schedule: env.SCHEDULE, asked: env.ASKED, days: env.DAYS });
const done = Boolean(clock) && await clockOn(clock, makeDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY }).rpc);
console.log(done ? '::notice::Folio’s clock starts this on time, so there’s nothing left to do here.' : `Loading: ${sources}${days ? `, ${days} days back` : ''}`);
appendFileSync(env.GITHUB_OUTPUT, `sources=${sources}\ndays=${days}\ngo=${!done}\n`);
process.exit(0);   // an answer that never came doesn't hold up the run
