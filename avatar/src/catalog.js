// temporary
export const SKINS = [{ c: '#f4f5f7', lip: '#14171c' }, { c: '#1b1e24', ink: '#f4f5f7' }, { c: '#ffe1cc' }, { c: '#f6c7a4' }, { c: '#e0a47a' }, { c: '#bd7c52' }, { c: '#8a5438' }, { c: '#5c3626' }, { c: '#9fe3c4' }, { c: '#a9cdf7' }, { c: '#cbb8f5' }, { c: '#f7b6cc' }, { c: '#f5dd8f' }];
export const HAIR_COLORS = ['#25211f', '#4a2f22', '#7d4a2a', '#b5713a', '#dfb25f', '#c4c0ba', '#f3efe8', '#b83a2e', '#e889ad', '#7d6be0', '#3f8fe0', '#12a071'];
export const DEFAULT_AVATAR = { skin: 0, hairColor: 0, hair: 'none', eyes: 'classic', mouth: 'none', facial: 'none', extra: 'none', hat: null, top: { s: 'blank', p: { a: '#1b1e24', b: '#ffffff' } }, bottom: { s: 'pants', p: { a: '#1b1e24', f: 'matte' } }, shoes: { s: 'sneaker', p: { a: '#ffffff', b: '#1b1e24', d: '#1b1e24' } }, scene: { s: 'plain', p: { a: '#ffffff', b: '#d9dde4' } } };
export const ITEMS = {};
export const normalize = (a) => ({ ...DEFAULT_AVATAR, ...a });
