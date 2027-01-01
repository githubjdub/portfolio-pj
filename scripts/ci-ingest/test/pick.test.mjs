import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';
import { pick, clockOn, SCHEDULE } from '../lib/pick.mjs';
import { SOURCES } from '../lib/health.mjs';

const root = new URL('../../../', import.meta.url), read = (path) => readFileSync(new URL(path, root), 'utf8');
const flows = readdirSync(new URL('.github/workflows/', root)).filter(f => /\.ya?ml$/.test(f)).map(f => [f, parse(read(`.github/workflows/${f}`))]);
const job = parse(read('.github/workflows/congress-insiders.yml')), site = parse(read('.github/workflows/site.yml'));
const clock = read('supabase/migrations/20270402000000_clock.sql');

test('only known sources and a plain number of days reach a command', () => {
  assert.deepEqual(pick({ event: 'workflow_dispatch', asked: ' sec  house\n', days: '5' }), { sources: 'sec house', days: 5, clock: null });
  assert.deepEqual(pick({ event: 'workflow_dispatch', asked: 'arena', days: '' }), { sources: 'arena', days: 0, clock: null });
  for (const asked of ['sec; curl evil', 'sec $(id)', '--backfill-days', 'sec\nhouse=1', 'constructor', '"', '', undefined]) assert.throws(() => pick({ event: 'workflow_dispatch', asked }), /Choose from: sec house/, String(asked));
  for (const days of ['-1', '5 --x', '1e3', '5"; id; "', '1000']) assert.throws(() => pick({ event: 'workflow_dispatch', asked: 'sec', days }), /Not a number of days/, days);
  const run = read('scripts/ci-ingest/ingest.mjs').match(/^const RUN = \{(.*)\};/m)[1];
  assert.deepEqual([...run.matchAll(/(\w+): run/g)].map(m => m[1]).sort(), Object.keys(SOURCES).sort(), 'the list is exactly what ingest.mjs can load');
});
test('no workflow puts typed text into a shell command', () => {
  for (const [file, flow] of flows) for (const [name, j] of Object.entries(flow.jobs)) for (const step of j.steps || []) {
    const put = [...(step.run || '').matchAll(/\$\{\{(.*?)\}\}/gs)].map(m => m[1].trim()).filter(x => /inputs|github\.(event|head_ref|ref_name)|steps\./.test(x));
    assert.deepEqual(put, [], `${file}, ${name}: ${step.name || step.run}`);
  }
});
test('GitHub’s own schedule still loads everything, and each part of it knows its clock', () => {
  assert.deepEqual(job.on.schedule.map(s => s.cron).sort(), Object.keys(SCHEDULE).sort());
  for (const schedule of Object.keys(SCHEDULE)) assert.equal(pick({ event: 'schedule', schedule }).clock, SCHEDULE[schedule].clock);
  assert.deepEqual([...new Set(Object.values(SCHEDULE).flatMap(s => s.sources.split(' ')))].sort(), Object.keys(SOURCES).sort());
  assert.equal(pick({ event: 'schedule', schedule: 'changed on GitHub' }).clock, 'alerts');
  const daily = Object.keys(SCHEDULE).find(s => SCHEDULE[s].clock === 'daily');
  for (const text of [job.concurrency.group, job.jobs.ingest['timeout-minutes']]) assert.ok(text.includes(`== '${daily}'`), 'the daily run has its own line and its own time limit');
});
test('the clock only asks for what the two jobs take', () => {
  const orders = [...clock.matchAll(/'((?:recap|arena)[a-z ]*)'/g)].map(m => m[1]);
  assert.deepEqual(orders.length, 4, 'full, daily, weekend, weekday');
  for (const asked of orders) assert.equal(pick({ event: 'workflow_dispatch', asked }).sources, asked);
  assert.deepEqual(orders.map(o => o.split(' ').sort().join()).sort(), Object.values(SCHEDULE).map(s => s.sources.split(' ').sort().join()).sort(), 'the same work as GitHub’s own schedule');
  assert.ok(job.on.workflow_dispatch.inputs.sources); assert.match(clock, /jsonb_build_object\('sources'/);
  assert.equal(site.on.workflow_dispatch.inputs.quiet.type, 'boolean'); assert.match(clock, /jsonb_build_object\('quiet', 'true'\)/); assert.match(read('.github/workflows/site.yml'), /github\.event\.inputs\.quiet == 'true'/, 'text, whoever starts it');
  for (const file of ['site.yml', 'congress-insiders.yml']) assert.ok(clock.includes(`'${file}'`) && flows.some(f => f[0] === file));
});
test('a run only steps aside when the clock surely did its work', async () => {
  const asked = [];
  assert.equal(await clockOn('full', async (fn, args) => { asked.push(fn, args); return true; }), true);
  assert.deepEqual(asked, ['clock_on', { p_job: 'full' }]);
  for (const answer of [false, null, 'true', 1, {}]) assert.equal(await clockOn('alerts', async () => answer), false);
  assert.equal(await clockOn('alerts', async () => { throw new Error('404'); }), false);
  assert.equal(await clockOn('alerts', () => { throw new Error('no address'); }), false);
  assert.equal(await clockOn('alerts', () => new Promise(() => {}), 20), false, 'no answer in time');
});
