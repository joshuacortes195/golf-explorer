import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { toYards } from '../physics/clubs.ts';
import { partsOf, specsOf, type Build } from '../shop/build.ts';
import { HEADS, KINDS } from '../shop/catalog.ts';
import { CHARTS, FIELDS, fitPlayer, fits, NOBODY, type Field, type Fitting, type Pick, type Player } from '../shop/fit.ts';
import type { Row } from '../shop/sheet.ts';
import { Choices } from './Shop.tsx';

type Typed = Exclude<Field, 'height'> | 'feet' | 'inches';
export type Form = { typed: Partial<Record<Typed, string>>; who: Player; sheet: Row[]; answered: boolean };
export const BLANK: Form = { typed: {}, who: NOBODY, sheet: [], answered: false };

const read = (v: string | undefined) => (v?.trim() ? Number(v.trim().replace(',', '.')) : NaN);
// the typed numbers that make sense, the rest get left out
function playerOf({ typed, who }: Form): Player {
  const p: Player = { ...who };
  for (const k of Object.keys(FIELDS) as Field[]) {
    const v = k === 'height' ? read(typed.feet) * 12 + (typed.inches?.trim() ? read(typed.inches) : 0) : read(typed[k]);
    if (fits(k, v)) p[k] = v;
  }
  return p;
}
const BRANDS = ['', ...new Set(HEADS.map((h) => h.brand))];
const MISSES = ['left', 'none', 'right'] as const, FEELS = ['help', 'middle', 'control'] as const, GROUNDS = ['soft', 'normal', 'firm'] as const;

type Props = { form: Form; setForm: (f: Form) => void; full: boolean; open: (b: Build) => void; fill: (list: Build[]) => void };

// the fitting: numbers in, clubs out. type them, or pull them off a launch monitor's pdf
export function Fit({ form, setForm, full, open, fill }: Props) {
  const top = useRef<HTMLDivElement>(null);
  const player = useMemo(() => playerOf(form), [form]);
  const fitting = useMemo(() => (form.answered ? fitPlayer(player) : null), [form.answered, player]);
  const flip = (answered: boolean) => { setForm({ ...form, answered }); top.current?.parentElement?.scrollTo({ top: 0 }); };
  return (
    <div className="fit" ref={top}>
      {fitting ? <Answer fitting={fitting} full={full} open={open} fill={fill} back={() => flip(false)} /> : <Questions form={form} setForm={setForm} done={() => flip(true)} />}
    </div>
  );
}

// one number to type in. it says so when a number can't be right, and never blocks you
function Number_({ name, unit, field, form, setForm, range }: { name: string; unit: string; field: Typed; form: Form; setForm: (f: Form) => void; range?: readonly [number, number] }) {
  const id = useId(), v = form.typed[field] ?? '';
  const [lo, hi] = range ?? FIELDS[field as Field];
  const odd = v.trim() !== '' && !(read(v) >= lo && read(v) <= hi);
  return (
    <div className="num">
      <label htmlFor={id}>{name}</label>
      <span><input id={id} inputMode="decimal" autoComplete="off" maxLength={7} value={v} aria-invalid={odd} aria-describedby={odd ? `${id}-odd` : undefined}
        onChange={(e) => setForm({ ...form, typed: { ...form.typed, [field]: e.target.value } })} /><i>{unit}</i></span>
      {odd && <small id={`${id}-odd`}>Should be {lo} to {hi}</small>}
    </div>
  );
}

function Questions({ form, setForm, done }: { form: Form; setForm: (f: Form) => void; done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const { who } = form;
  const know = (next: Partial<Player>) => setForm({ ...form, who: { ...who, ...next } });
  const num = (name: string, unit: string, field: Typed, range?: readonly [number, number]) => <Number_ {...{ name, unit, field, range, form, setForm }} />;

  // puts one club from the sheet into the boxes
  const copy = (from: Form, row: Row, as: 'driver' | 'iron'): Form => {
    const t = { ...from.typed }, put = (k: Typed, v?: number) => { if (v !== undefined) t[k] = String(v); };
    if (as === 'driver') { put('driverSpeed', row.values.clubSpeed); put('driverBall', row.values.ballSpeed); put('driverLaunch', row.values.launch); put('driverSpin', row.values.spin); }
    else { put('ironSpeed', row.values.clubSpeed); put('ironAttack', row.values.attack); }
    return { ...from, typed: t, who: as === 'iron' && row.iron ? { ...from.who, iron: row.iron } : from.who };
  };
  const take = async (file: File) => {
    setBusy(true); setNote('');
    try {
      const { readPdf } = await import('../shop/pdf.ts');
      const sheet = await readPdf(file);
      const driver = sheet.find((r) => r.kind === 'driver'), iron = sheet.find((r) => r.kind === 'iron' && r.iron) ?? sheet.find((r) => r.kind === 'iron');
      let next: Form = { ...form, sheet };
      if (driver) next = copy(next, driver, 'driver');
      if (iron) next = copy(next, iron, 'iron');
      setForm(next);
      const got = [driver && 'a driver', iron && 'an iron'].filter(Boolean).join(' and ');
      setNote(!sheet.length ? "I couldn't find launch numbers on that page. Type them in below." : got ? `Found ${got}. Check the numbers against your sheet.` : 'I found numbers but not which club they belong to. Pick one below.');
    } catch (e) { setNote(e instanceof Error ? e.message : "I couldn't read that file."); }
    setBusy(false);
  };

  return (
    <>
      <p className="shop-note">Fill in what you know and leave the rest. Everything stays in this browser.</p>
      <label className="button drop" aria-busy={busy}>
        <input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void take(f); }} />
        {busy ? 'Reading it…' : 'Read a launch monitor PDF'}
      </label>
      <p className="fit-said" role="status">{note}</p>
      {form.sheet.length > 1 && <Sheet rows={form.sheet} pick={(row, as) => setForm(copy(form, row, as))} />}

      <fieldset><legend>You</legend>
        <div className="nums">
          {num('Height', 'ft', 'feet', [5, 6])}{num('and inches', 'in', 'inches', [0, 11.9])}
          {num('Wrist to floor', 'in', 'wrist')}{num('Hand length', 'in', 'hand')}
        </div>
        <p className="shop-note">Wrist to floor: stand straight in your shoes with arms hanging, and measure from the crease of your wrist down. Hand length: that crease to the tip of your longest finger.</p>
        <Choices name="You play" list={['Right handed', 'Left handed']} at={who.lefty ? 1 : 0} pick={(i) => know({ lefty: i === 1 })} />
      </fieldset>
      <fieldset><legend>Your driver</legend>
        <div className="nums">
          {num('Club speed', 'mph', 'driverSpeed')}{num('Ball speed', 'mph', 'driverBall')}
          {num('Launch angle', '°', 'driverLaunch')}{num('Spin', 'rpm', 'driverSpin')}
          {num('Its loft now', '°', 'driverLoft')}
        </div>
        <Choices name="Misses" list={['Left', 'Both or neither', 'Right']} at={MISSES.indexOf(who.miss)} pick={(i) => know({ miss: MISSES[i] })} />
      </fieldset>
      <fieldset><legend>An iron</legend>
        <Choices name="Which" list={['6 iron', '7 iron']} at={who.iron === '6' ? 0 : 1} pick={(i) => know({ iron: i ? '7' : '6' })} />
        <div className="nums">{num('Club speed', 'mph', 'ironSpeed')}{num('Attack angle', '°', 'ironAttack')}</div>
      </fieldset>
      <fieldset><legend>What you like</legend>
        <Choices name="Heads" list={['Easy to hit', 'In between', 'More control']} at={FEELS.indexOf(who.feel)} pick={(i) => know({ feel: FEELS[i] })} />
        <Choices name="Ground" list={['Soft', 'Average', 'Firm']} at={GROUNDS.indexOf(who.ground)} pick={(i) => know({ ground: GROUNDS[i] })} />
        <Choices name="Brand" list={BRANDS.map((b) => b || 'Any')} at={BRANDS.indexOf(who.brand)} pick={(i) => know({ brand: BRANDS[i] })} />
      </fieldset>
      <button type="button" className="button solid" onClick={done}>Show my clubs</button>
    </>
  );
}

// everything the sheet had, for when the wrong club got picked
function Sheet({ rows, pick }: { rows: Row[]; pick: (row: Row, as: 'driver' | 'iron') => void }) {
  return (
    <ul className="found">{rows.map((r, i) => (
      <li key={i}>
        <span><strong>{r.name || `Club ${i + 1}`}</strong><small>{[r.values.clubSpeed && `${r.values.clubSpeed} mph`, r.values.launch !== undefined && `${r.values.launch}°`, r.values.spin && `${r.values.spin} rpm`].filter(Boolean).join(', ')}</small></span>
        <button type="button" className="button" aria-label={`Use ${r.name || `club ${i + 1}`} as my driver`} onClick={() => pick(r, 'driver')}>Driver</button>
        <button type="button" className="button" aria-label={`Use ${r.name || `club ${i + 1}`} as my iron`} onClick={() => pick(r, 'iron')}>Iron</button>
      </li>
    ))}</ul>
  );
}

const yards = (m: number) => Math.round(toYards(m));
const Chart = ({ of }: { of: keyof typeof CHARTS }): ReactNode => <a href={CHARTS[of].from} target="_blank" rel="noreferrer">{CHARTS[of].name}</a>;

function Answer({ fitting, full, open, fill, back }: { fitting: Fitting; full: boolean; open: (b: Build) => void; fill: (list: Build[]) => void; back: () => void }) {
  const { picks, drive, missing } = fitting, all = picks.flatMap((p) => p.builds);
  const more = drive?.now != null && drive.could != null ? yards(drive.could) - yards(drive.now) : 0;
  return (
    <>
      <div className="row between"><button type="button" className="button" onClick={back}>Change numbers</button><button type="button" className="button solid" onClick={() => fill(all)}>{full ? 'Swap my bag for these' : 'Put these in my bag'}</button></div>
      {missing.length > 0 && <div className="shop-note"><p>It would fit better with:</p><ul className="lacks">{missing.map((m) => <li key={m}>{m}</li>)}</ul></div>}
      {drive && (
        <section className="fit-drive" aria-label="Your drive">
          <dl className="bag-facts">
            <div><dt>Launch for you</dt><dd>{drive.window.launch.join(' to ')}°</dd></div>
            <div><dt>Spin for you</dt><dd>{drive.window.spin.join(' to ')}</dd></div>
          </dl>
          {drive.now !== null && <p>{more > 1 ? `Your numbers carry about ${yards(drive.now)} yards here. With launch and spin in that range, the same ball speed carries about ${yards(drive.could!)}.` : `Your numbers carry about ${yards(drive.now)} yards here, and changing launch or spin wouldn't add much.`}</p>}
        </section>
      )}
      {picks.map((p) => <Suggestion key={p.kind} pick={p} open={open} />)}
      <p className="shop-note">Launch and spin ranges are from <Chart of="launch" />, flex from <Chart of="flex" />, iron length and lie from <Chart of="ping" /> and grip size from <Chart of="grip" />. Shaft weights, wedge steps and which head suits you are my own rules of thumb. It only knows the clubs on my shelves, so take it to a fitter as a starting point.</p>
    </>
  );
}

// one kind of club: what to get, why, and who else makes one like it
function Suggestion({ pick, open }: { pick: Pick; open: (b: Build) => void }) {
  if (!pick.builds.length) return null;
  const { head, shaft, flex, grip, size } = partsOf(pick.builds[0]);
  return (
    <section className="fit-pick">
      <h3>{KINDS.find((k) => k.id === pick.kind)!.name}</h3>
      <p><strong>{head.brand} {head.name}</strong><br />{shaft.brand} {shaft.name}, {flex.name}. {grip.name}, {size.name.toLowerCase()}.</p>
      <div className="fit-clubs">{pick.builds.map((b, i) => { const s = specsOf(b); return <button key={i} type="button" className="button" aria-label={`Look at the ${s.name}`} onClick={() => open(b)}>{s.option.name}</button>; })}</div>
      <ul>{pick.why.map((w) => <li key={w}>{w}</li>)}{pick.grinds?.map((g) => <li key={g}>{g}</li>)}</ul>
      {pick.also.length > 0 && <p className="shop-note">Same type of head: {pick.also.map((h) => `${h.brand} ${h.name}`).join(', ')}.</p>}
    </section>
  );
}
