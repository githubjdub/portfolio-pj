// What a member is closest to earning for their Foo, nearest first: up to three things Cred unlocks and two that come with a badge.
// me: the answer of my_avatar. badgeNear(badge, level): { pct, left } while that level is the next one, else null.
// Used by the avatar page ("Almost yours!") and Foo's line on the Overview.
const { LIST, owns, isReady } = await import(`./catalog.js${new URL(import.meta.url).search}`);
const n = (x) => Number(x || 0).toLocaleString('en-US');

export function closest(me, badgeNear) {
  const open = (type) => LIST.filter(i => i.unlock.type === type && !owns(i, me) && !isReady(i, me)), nearest = (a, b) => b.pct - a.pct;
  const cred = open('cred').filter(i => i.unlock.need > me.cred).sort((a, b) => a.unlock.need - b.unlock.need).slice(0, 3)
    .map(i => ({ i, pct: me.cred / i.unlock.need * 100, left: `${n(i.unlock.need - me.cred)} more Cred` }));
  const badge = open('badge').map(i => ({ i, ...badgeNear?.(i.unlock.badge, i.unlock.need) })).filter(x => x.pct > 0).sort(nearest)
    .filter((x, k, all) => all.findIndex(y => y.i.unlock.badge === x.i.unlock.badge) === k).slice(0, 2);
  return [...cred, ...badge].sort(nearest);
}
