import { FERRULES, GRIPS, GRIP_COLORS, HEADS, SHAFTS, type Finish, type Flex, type Grip, type Head, type Kind, type Option, type Shaft } from './catalog.ts';

// one club someone put together. it only holds ids and picks, so it saves small and old saves can be checked
export type Build = {
  head: string; option: number;
  shaft: string; flex: number;
  grip: string; size: number; color: number;
  // inches longer or shorter than standard, and degrees more upright (irons and wedges)
  longer: number; upright: number;
  // which finish the head has, and the color of the little collar above it
  finish: number; ferrule: number;
};

export const headsOf = (kind: Kind) => HEADS.filter((h) => h.kind === kind);
export const shaftsOf = (kind: Kind) => SHAFTS.filter((s) => s.kinds.includes(kind));
export const gripsOf = (kind: Kind) => GRIPS.filter((g) => (kind === 'putter') === !!g.putter);
const pick = <T>(list: readonly T[], i: number): T => list[Math.min(list.length - 1, Math.max(0, Math.round(i) || 0))];

export type Parts = { head: Head; option: Option; shaft: Shaft; flex: Flex; grip: Grip; size: Grip['sizes'][number]; color: string; finish: Finish; ferrule: string };
const PLAIN: Finish = { name: 'Stock', tint: '#ffffff' };
// the real parts behind a build
export function partsOf(b: Build): Parts {
  const head = HEADS.find((h) => h.id === b.head) ?? HEADS[0];
  const shaft = shaftsOf(head.kind).find((s) => s.id === b.shaft) ?? shaftsOf(head.kind)[0];
  const grip = gripsOf(head.kind).find((g) => g.id === b.grip) ?? gripsOf(head.kind)[0];
  return { head, option: pick(head.options, b.option), shaft, flex: pick(shaft.flexes, b.flex), grip, size: pick(grip.sizes, b.size), color: pick(GRIP_COLORS, b.color).hex, finish: pick(head.finishes ?? [PLAIN], b.finish), ferrule: pick(FERRULES, b.ferrule).hex };
}

// a sensible first club of a kind: the 7 iron or the middle loft, a stiff shaft, a standard grip
export function startBuild(kind: Kind, head = headsOf(kind)[0], from?: Build): Build {
  const seven = head.options.findIndex((o) => o.name === '7' || o.name === '56°' || o.name === '10.5°' || o.name === '10°' || o.name === '34 in');
  const shaft = (from && shaftsOf(kind).find((s) => s.id === from.shaft)) ?? shaftsOf(kind)[0];
  // putters have their own grips, so one only carries over to a club it fits
  const grip = gripsOf(kind).find((g) => g.id === from?.grip) ?? gripsOf(kind)[0];
  const stiff = shaft.flexes.findIndex((x) => /^s/i.test(x.name) && !/soft/i.test(x.name));
  return {
    head: head.id, option: Math.max(0, seven), shaft: shaft.id, flex: from?.shaft === shaft.id ? from.flex : Math.max(0, stiff),
    grip: grip.id, size: from?.grip === grip.id ? from.size : 0, color: from?.color ?? 0, longer: from?.longer ?? 0, upright: from?.upright ?? 0,
    finish: from?.head === head.id ? from.finish : 0, ferrule: from?.ferrule ?? 0,
  };
}

// what the finished club comes out to. the whole weight only when the maker says what the head weighs
export function specsOf(b: Build) {
  const p = partsOf(b);
  const bends = p.head.kind === 'iron' || p.head.kind === 'wedge';
  const top = p.flex.grams + p.size.grams;
  return {
    ...p, bends, length: p.option.length + b.longer, lie: p.option.lie === undefined ? null : p.option.lie + (bends ? b.upright : 0),
    shaftAndGrip: top, total: p.option.grams === undefined ? null : p.option.grams + top,
    // a putter's options are only lengths, those stay out of its name
    name: p.head.kind === 'putter' ? `${p.head.brand} ${p.head.name}` : `${p.head.brand} ${p.head.name}${/^\d$|^[A-Z]W$/.test(p.option.name) ? ` ${p.option.name}${/^\d$/.test(p.option.name) ? ' iron' : ''}` : ` ${p.option.name}`}`,
  };
}

// reads a saved club back in. anything odd falls back to something that exists, and total nonsense is dropped
export function readBuild(v: unknown): Build | null {
  if (typeof v !== 'object' || !v) return null;
  const o = v as Record<string, unknown>;
  const head = HEADS.find((h) => h.id === o.head);
  if (!head) return null;
  const n = (k: string, lo: number, hi: number) => (typeof o[k] === 'number' && Number.isFinite(o[k]) ? Math.min(hi, Math.max(lo, o[k])) : 0);
  const shaft = shaftsOf(head.kind).find((s) => s.id === o.shaft) ?? shaftsOf(head.kind)[0];
  const grip = gripsOf(head.kind).find((g) => g.id === o.grip) ?? gripsOf(head.kind)[0];
  return {
    head: head.id, option: Math.round(n('option', 0, head.options.length - 1)), shaft: shaft.id, flex: Math.round(n('flex', 0, shaft.flexes.length - 1)),
    grip: grip.id, size: Math.round(n('size', 0, grip.sizes.length - 1)), color: Math.round(n('color', 0, GRIP_COLORS.length - 1)), longer: n('longer', -1.5, 1.5), upright: n('upright', -4, 5),
    finish: Math.round(n('finish', 0, (head.finishes?.length ?? 1) - 1)), ferrule: Math.round(n('ferrule', 0, FERRULES.length - 1)),
  };
}

// your own bag, kept in this browser only. fourteen clubs is the most you can carry
const KEY = 'golf-explorer-bag';
export const MOST = 14;
export function loadBag(): Build[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.map(readBuild).filter((b): b is Build => !!b).slice(0, MOST) : [];
  } catch { return []; }
}
export function saveBag(list: Build[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private windows can't save, the clubs stay until you leave */ }
}
