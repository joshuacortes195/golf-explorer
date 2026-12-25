// reads the numbers off a launch monitor sheet. it only gets words and where they sit on the page, so it doesn't care which
// machine printed it: it looks for the names of the numbers and takes what's lined up with them

export type Word = { text: string; x0: number; x1: number; y: number };
export type Value = 'clubSpeed' | 'ballSpeed' | 'launch' | 'spin' | 'attack';
export type Row = { name: string; kind: 'driver' | 'iron' | 'other'; iron?: '6' | '7'; values: Partial<Record<Value, number>> };

const NUMBER = /^[-+−]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?°?$/;
const isNumber = (s: string) => NUMBER.test(s);
const toNumber = (s: string) => Number(s.replace('−', '-').replace(/[,°+]/g, ''));
const mid = (w: Word) => (w.x0 + w.x1) / 2;

// which number a heading is about, or null
export function whichValue(heading: string): Value | null {
  const h = heading.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/horiz|direction|side|swing plane|land|descent|axis|dyn|face|path|height|consist|deviation/.test(h)) return null;
  if (/ball (speed|velocity)/.test(h)) return 'ballSpeed';
  if (/(club ?(head)?|swing|head) speed/.test(h)) return 'clubSpeed';
  if (/attack|\baoa\b/.test(h)) return 'attack';
  if (/spin rate|total spin|back ?spin|^spin( rpm)?$/.test(h)) return 'spin';
  if (/launch (angle|v\b|deg)|vert\w* (launch|angle)|^launch$|\bvla\b/.test(h)) return 'launch';
  return null;
}
// what a real shot could be, anything else was read wrong. mph, degrees, rpm
const REAL: Record<Value, [number, number]> = { clubSpeed: [30, 150], ballSpeed: [30, 225], launch: [-5, 60], spin: [300, 14000], attack: [-15, 15] };
// sheets from other places can be in metres a second or kilometres an hour
function settle(value: Value, n: number, heading: string): number | null {
  const fast = value === 'clubSpeed' || value === 'ballSpeed';
  const v = !fast ? n : /km\/?h|kph/i.test(heading) ? n / 1.609344 : /m\/s|mps/i.test(heading) ? n / 0.44704 : n;
  return v >= REAL[value][0] && v <= REAL[value][1] ? Math.round(v * 100) / 100 : null;
}

// words on the same height go together, left to right
function linesOf(words: readonly Word[]): Word[][] {
  const lines: { y: number; words: Word[] }[] = [];
  for (const w of words.toSorted((a, b) => a.y - b.y)) {
    const last = lines.at(-1);
    if (last && w.y - last.y < 3.5) last.words.push(w); else lines.push({ y: w.y, words: [w] });
  }
  return lines.map((l) => l.words.toSorted((a, b) => a.x0 - b.x0));
}

// a table: headings on top, one club or one shot per line
function readTable(lines: Word[][], page: string): (Row & { shot: boolean })[] {
  const found: (Row & { shot: boolean })[] = [];
  const data = lines.map((l) => l.filter((w) => isNumber(w.text)).length >= 4);
  let columns: { x: number; value: Value; heading: string }[] = [];
  const club = /club\s*:\s*(.+?)(?:\s{2,}|$)/im.exec(page)?.[1].trim() ?? '';
  for (let i = 0; i < lines.length; i++) {
    if (!data[i]) continue;
    // headings can take several short lines, so every word above goes to the number it's closest to
    if (!data[i - 1]) {
      const numbers = lines[i].filter((w) => isNumber(w.text) || /^-{2,}$/.test(w.text)), heads = numbers.map(() => [] as Word[]);
      for (let j = i - 1; j >= 0 && !data[j] && lines[i][0].y - lines[j][0].y < 75; j--) {
        for (const w of lines[j]) {
          let best = 0;
          numbers.forEach((n, k) => { if (Math.abs(mid(n) - mid(w)) < Math.abs(mid(numbers[best]) - mid(w))) best = k; });
          if (Math.abs(mid(numbers[best]) - mid(w)) < 30) heads[best].push(w);
        }
      }
      const next = heads.flatMap((words, k) => {
        const heading = words.toSorted((a, b) => a.y - b.y || a.x0 - b.x0).map((w) => w.text).join(' '), value = whichValue(heading);
        return value ? [{ x: mid(numbers[k]), value, heading }] : [];
      });
      if (next.length >= 2) columns = next;
    }
    if (columns.length < 2) continue;
    const values: Row['values'] = {};
    for (const c of columns) {
      const w = lines[i].filter((n) => Math.abs(mid(n) - c.x) < 14).toSorted((a, b) => Math.abs(mid(a) - c.x) - Math.abs(mid(b) - c.x))[0];
      const n = w && isNumber(w.text) ? settle(c.value, toNumber(w.text), c.heading) : null;
      if (n !== null) values[c.value] ??= n;
    }
    // whatever sits left of the first number we know is the club's name, without the shot count and the ball type
    const edge = Math.min(...columns.map((c) => c.x)) - 16;
    const left = lines[i].filter((w) => w.x1 < edge).map((w) => w.text).join(' ').replace(/^\d+\s+(launch|normal|indoor)?\s*/i, '').trim();
    if (/consist|dev|\bmin\b|\bmax\b/i.test(left) || Object.keys(values).length < 2) continue;
    const average = /^(average|avg|mean)/i.test(left), named = /[a-z]/i.test(left) && !/^(shot|launch|normal)/i.test(left);
    found.push({ ...label(average || !named ? club : left, values), shot: !average && !named });
  }
  return found;
}

// loose numbers: a name with its number next to it, right under it or right above it
function readTiles(lines: Word[][], page: string): Row[] {
  const values: Row['values'] = {}, all = lines.flat();
  for (const line of lines) for (let i = 0; i < line.length; i++) for (let n = 3; n > 0; n--) {
    const words = line.slice(i, i + n);
    if (words.length < n || words.some((w) => isNumber(w.text)) || words.some((w, k) => k > 0 && w.x0 - words[k - 1].x1 > 14)) continue;
    const heading = words.map((w) => w.text).join(' '), value = whichValue(heading);
    if (!value || values[value] !== undefined) continue;
    const x = (words[0].x0 + words.at(-1)!.x1) / 2, y = words[0].y;
    const beside = line[i + n] && isNumber(line[i + n].text) ? line[i + n] : undefined;
    const near = beside ?? all.filter((w) => isNumber(w.text) && Math.abs(mid(w) - x) < 45 && Math.abs(w.y - y) > 3 && Math.abs(w.y - y) < 48)
      .toSorted((a, b) => Math.abs(a.y - y) + Math.abs(mid(a) - x) * 0.5 - Math.abs(b.y - y) - Math.abs(mid(b) - x) * 0.5)[0];
    if (!near) continue;
    // the unit is often its own word right after the number
    const unit = all.find((w) => Math.abs(w.y - near.y) < 6 && w.x0 >= near.x1 - 1 && w.x0 - near.x1 < 14)?.text ?? '';
    const v = settle(value, toNumber(near.text), `${heading} ${unit}`);
    if (v !== null) values[value] = v;
  }
  if (Object.keys(values).length < 2) return [];
  return [label(/\b(driver|[3-9][ -]?iron)\b/i.exec(page)?.[0] ?? '', values)];
}

// says which kind of club a row is, by its name or else by how the ball flew
function label(name: string, values: Row['values']): Row {
  const iron = /(?:^|\s)([2-9])\s*-?\s*i(?:r|ron|rn)?\b/i.exec(name)?.[1];
  const kind = /driver|\bdr\b|1 ?w(ood)?\b/i.test(name) ? 'driver' : iron ? 'iron' : /wood|hybrid|wedge|\b[3579]w\b|\b[2-7]h\b|\b[psgau]w\b/i.test(name) ? 'other'
    : (values.spin ?? 0) > 4000 && (values.launch ?? 0) > 12 ? 'iron' : (values.spin ?? 9999) < 4000 && (values.ballSpeed ?? values.clubSpeed ?? 0) > 85 ? 'driver' : 'other';
  return { name, kind, ...((iron === '6' || iron === '7') && { iron }), values };
}

// every club found on the sheet, once each
export function readSheet(pages: readonly (readonly Word[])[]): Row[] {
  const rows = pages.flatMap((words) => {
    const lines = linesOf(words), page = lines.map((l) => l.map((w, i) => (i && w.x0 - l[i - 1].x1 > 12 ? '  ' : i ? ' ' : '') + w.text).join('')).join('\n');
    const table = readTable(lines, page);
    return table.length ? table : readTiles(lines, page).map((r) => ({ ...r, shot: false }));
  });
  // single shots only matter when the sheet has no averages, then the middle one of each number stands in
  const whole = rows.filter((r) => !r.shot);
  if (!whole.length && rows.length) {
    const values: Row['values'] = {};
    for (const k of Object.keys(REAL) as Value[]) {
      const list = rows.flatMap((r) => r.values[k] ?? []).toSorted((a, b) => a - b);
      if (list.length) values[k] = list[Math.floor(list.length / 2)];
    }
    return [label(rows[0].name, values)];
  }
  return whole.filter((r, i) => whole.findIndex((o) => o.name === r.name) === i).map(({ name, kind, iron, values }) => ({ name, kind, ...(iron && { iron }), values }));
}
