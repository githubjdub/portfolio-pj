// Members of Congress (party, state, district, committees) from the public-domain congress-legislators project.
import { parse } from 'yaml';

const BASE = 'https://raw.githubusercontent.com/unitedstates/congress-legislators/main';

/** Fetches and joins legislators and their (full) committee assignments. */
export async function loadMembers(fetchText) {
  const [legs, membership, committees] = await Promise.all(
    ['legislators-current.yaml', 'committee-membership-current.yaml', 'committees-current.yaml'].map(f => fetchText(`${BASE}/${f}`).then(parse)));
  return buildMembers(legs, membership, committees);
}

export function buildMembers(legs, membership, committees) {
  const names = Object.fromEntries((committees || []).map(c => [c.thomas_id, c.name.replace(/^(House|Senate) Committee on (the )?/, '').replace(/^Senate |^House /, '')]));
  const byMember = {};
  for (const [id, list] of Object.entries(membership || {})) {
    if (!names[id]) continue; // subcommittees have longer ids; keep full committees only
    for (const m of list || []) if (m.bioguide) (byMember[m.bioguide] ||= []).push(names[id]);
  }
  return (legs || []).map(l => {
    const term = l.terms[l.terms.length - 1];
    return {
      bioguide: l.id.bioguide,
      name: l.name.official_full || `${l.name.nickname || l.name.first} ${l.name.last}`,
      first_name: l.name.first, last_name: l.name.last, nickname: l.name.nickname || null,
      chamber: term.type === 'sen' ? 'senate' : 'house', state: term.state,
      district: term.type === 'rep' && term.district != null ? String(term.district) : null,
      party: term.party, committees: [...new Set(byMember[l.id.bioguide] || [])]
    };
  });
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

/** House filer (last name, first name, "CA12") to a member. */
export function matchHouse(members, { last, first, stateDst }) {
  const state = String(stateDst || '').slice(0, 2).toUpperCase(), dist = String(Number(String(stateDst || '').slice(2)) || 0);
  const reps = members.filter(m => m.chamber === 'house' && m.state === state);
  return reps.find(m => m.district === dist && norm(m.last_name) === norm(last))
    || reps.find(m => m.district === dist)
    || reps.find(m => norm(m.last_name) === norm(last) && firstMatches(m, first)) || null;
}

/** Senate filer (first and last name as filed) to a senator. */
export function matchSenate(members, { first, last }) {
  const sens = members.filter(m => m.chamber === 'senate');
  const byLast = sens.filter(m => norm(m.last_name) === norm(last) || norm(last).endsWith(norm(m.last_name)) || norm(m.name).endsWith(norm(last)));
  if (byLast.length === 1) return byLast[0];
  return byLast.find(m => firstMatches(m, first)) || null;
}

function firstMatches(m, first) {
  const f = norm(first).split(' ')[0];
  return !!f && [m.first_name, m.nickname, m.name].some(n => norm(n).split(' ').some(w => w === f || (f.length > 2 && w.startsWith(f))));
}
