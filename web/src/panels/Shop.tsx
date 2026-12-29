import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Game } from '../game/game.ts';
import { gripsOf, headsOf, loadBag, MOST, partsOf, saveBag, shaftsOf, specsOf, startBuild, type Build } from '../shop/build.ts';
import { FERRULES, GRIP_COLORS, KINDS, type Kind } from '../shop/catalog.ts';
import { GlidePill } from '../ui/index.ts';
import { BLANK, Fit, type Form } from './Fit.tsx';
import { Icon } from './icons.tsx';

type Part = 'head' | 'shaft' | 'grip' | 'bag' | 'fit';
const PARTS: { id: Part; name: string }[] = [{ id: 'head', name: 'Head' }, { id: 'shaft', name: 'Shaft' }, { id: 'grip', name: 'Grip' }, { id: 'bag', name: 'My bag' }, { id: 'fit', name: 'Fitting' }];
const grams = (g: number) => `${Math.round(g * 10) / 10} g`;
const inches = (v: number) => `${Math.round(v * 1000) / 1000} in`;
const signed = (v: number, unit: string) => (v === 0 ? 'Standard' : `${v > 0 ? '+' : ''}${v}${unit}`);

// the workshop: pick a head, a shaft and a grip, watch the club change, and keep the ones you like in your bag
export function Shop({ game }: { game: Game }) {
  const [part, setPart] = useState<Part>('head');
  const [build, setBuild] = useState<Build>(() => startBuild('driver'));
  const [bag, setBag] = useState(loadBag);
  const [said, setSaid] = useState('');
  const [over, setOver] = useState(false);
  // the fitting's numbers live here, so they're still there after a look at a club
  const [form, setForm] = useState<Form>(BLANK);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const card = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const s = useMemo(() => specsOf(build), [build]);
  const kind = s.head.kind;

  // takes the focus on the way in and hands it back on the way out
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    close.current?.focus();
    return () => { if (from?.isConnected) from.focus(); };
  }, []);

  // shows the club, and again whenever a part changes
  useEffect(() => {
    void game.stage.showBuild({ head: s.head.model, carved: s.head.carved, steel: s.shaft.steel, shaft: s.shaft.color, band: s.shaft.band, grip: s.color, length: s.length * 0.0254, tint: s.finish.tint, ferrule: s.ferrule });
  }, [game, s.head.model, s.head.carved, s.shaft, s.color, s.length, s.finish, s.ferrule]);

  // upside down only makes sense while you look at the head
  useEffect(() => { game.stage.viewer?.turnOver(over && part === 'head'); }, [game, over, part, kind]);
  // looks at the part being changed
  useEffect(() => { game.stage.viewer?.lookAt(part === 'grip' ? 'grip' : part === 'shaft' ? 'whole' : 'head'); }, [game, part, kind]);

  // tells the studio where the panel is, so the club stays in the middle of the free space
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const tell = () => {
      const box = el.getBoundingClientRect(), side = !matchMedia('(max-width: 900px) and (orientation: portrait)').matches;
      game.stage.viewer?.setCovered(side ? (window.innerWidth - box.left) / window.innerWidth : 0, side ? 0 : (window.innerHeight - box.top) / window.innerHeight);
    };
    tell();
    const watch = new ResizeObserver(tell);
    watch.observe(el);
    window.addEventListener('resize', tell);
    return () => { watch.disconnect(); window.removeEventListener('resize', tell); };
  }, [game]);

  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(''), 2400);
    return () => clearTimeout(t);
  }, [said]);

  const change = (next: Partial<Build>) => setBuild((b) => ({ ...b, ...next }));
  const keep = (list: Build[]) => { setBag(list); saveBag(list); };
  const add = () => {
    if (bag.length >= MOST) { setSaid(`Your bag is full, ${MOST} clubs is the limit`); return; }
    keep([...bag, build]);
    setSaid('Added to your bag');
  };

  // one finger or the mouse spins, two fingers zoom
  const move = (e: ReactPointerEvent) => {
    const was = fingers.current.get(e.pointerId), viewer = game.stage.viewer;
    if (!was || !viewer) return;
    if (fingers.current.size === 2) {
      const other = [...fingers.current].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(was.x - other.x, was.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 10 && after > 10) viewer.zoom(before / after);
    } else viewer.drag(e.clientX - was.x, e.clientY - was.y);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const drop = (e: ReactPointerEvent) => { fingers.current.delete(e.pointerId); };

  return (
    <section className="bag shop" aria-label="Build a club">
      <button
        type="button" data-press="off" className="bag-stage" aria-label={`${s.name} in 3D. Arrow keys turn it, plus and minus zoom`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }}
        onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}
        onWheel={(e) => game.stage.viewer?.zoom(Math.exp(e.deltaY * 0.0014))}
        onKeyDown={(e) => {
          const v = game.stage.viewer;
          const turns: Record<string, () => void> = {
            ArrowLeft: () => v?.drag(-14, 0), ArrowRight: () => v?.drag(14, 0), ArrowUp: () => v?.drag(0, -14), ArrowDown: () => v?.drag(0, 14),
            '+': () => v?.zoom(0.88), '=': () => v?.zoom(0.88), '-': () => v?.zoom(1.14),
          };
          if (e.key in turns) { turns[e.key](); e.preventDefault(); }
        }}
      />
      <button ref={close} type="button" className="button icon bag-close" aria-label="Close the workshop" onClick={() => game.closeBag()}><Icon name="close" /></button>
      <div className="shop-kinds" role="group" aria-label="Kind of club">
        {KINDS.map((k) => <button key={k.id} type="button" aria-pressed={k.id === kind} onClick={() => { if (k.id !== kind) setBuild(startBuild(k.id, undefined, build)); if (part === 'bag' || part === 'fit') setPart('head'); }}>{k.name}</button>)}
      </div>
      {part === 'head' && <button type="button" className="button shop-turn" aria-pressed={over} onClick={() => setOver(!over)}>{over ? 'Turn it back' : 'See the sole'}</button>}
      <div className={part === 'fit' ? 'shop-card fitting' : 'shop-card'} ref={card}>
        <h2>{part === 'fit' ? 'Get fitted' : s.name}</h2>
        <p className="shop-line">{s.shaft.brand} {s.shaft.name}, {s.flex.name}. {s.grip.brand} {s.grip.name}, {s.size.name.toLowerCase()}.</p>
        <dl className="bag-facts">
          <div><dt>Loft</dt><dd>{s.option.loft}°</dd></div>
          <div><dt>Lie</dt><dd>{s.lie === null ? s.head.lies ?? 'Not listed' : `${s.lie}°`}</dd></div>
          <div><dt>Length</dt><dd>{s.head.usual ? 'Not listed' : inches(s.length)}</dd></div>
          {s.option.cc !== undefined && <div><dt>Head size</dt><dd>{s.option.cc} cc</dd></div>}
          {s.option.balance && <div><dt>Swingweight</dt><dd>{s.option.balance}</dd></div>}
          <div><dt>{s.total === null ? 'Shaft + grip' : 'All together'}</dt><dd>{grams(s.total ?? s.shaftAndGrip)}</dd></div>
        </dl>
        <div className="tabs" ref={tabs}>
          <GlidePill hostRef={tabs} activeKey={part} />
          {PARTS.map((p) => <button key={p.id} type="button" aria-pressed={part === p.id} data-press="off" onClick={() => setPart(p.id)}>{p.name}{p.id === 'bag' && bag.length > 0 ? ` ${bag.length}` : ''}</button>)}
        </div>
        <div className="shelf" key={part === 'fit' ? part : `${part} ${kind}`}>
          {part === 'head' && <Heads kind={kind} build={build} change={change} set={setBuild} />}
          {part === 'shaft' && <Shafts kind={kind} build={build} change={change} />}
          {part === 'grip' && <Grips build={build} change={change} />}
          {part === 'fit' && <Fit form={form} setForm={setForm} full={bag.length > 0} open={(b) => { setBuild(b); setPart('head'); }} fill={(list) => { keep(list.slice(0, MOST)); setPart('bag'); setSaid('They\'re in your bag'); }} />}
          {part === 'bag' && <MyBag bag={bag} open={(b) => { setBuild(b); setPart('head'); }} remove={(i) => keep(bag.filter((_, k) => k !== i))} />}
        </div>
        <div className="row between shop-foot">
          <span className="shop-said" role="status">{said}</span>
          {part !== 'fit' && <button type="button" className="button solid" onClick={add}>Add to my bag</button>}
        </div>
      </div>
    </section>
  );
}

// a row of small choices, like lofts or flexes
export function Choices({ name, list, at, pick }: { name: string; list: readonly string[]; at: number; pick: (i: number) => void }) {
  return (
    <div className="choices" role="group" aria-label={name}>
      <span>{name}</span>
      <div>{list.map((v, i) => <button key={v} type="button" aria-pressed={i === at} onClick={() => pick(i)}>{v}</button>)}</div>
    </div>
  );
}

// a row of colors
function Swatches({ name, list, at, pick }: { name: string; list: readonly { name: string; hex: string }[]; at: number; pick: (i: number) => void }) {
  return (
    <div className="choices" role="group" aria-label={name}>
      <span>{name}</span>
      <div>{list.map((c, i) => <button key={c.name} type="button" className="swatch" aria-label={c.name} aria-pressed={i === at} onClick={() => pick(i)}><i style={{ background: c.hex }} /></button>)}</div>
    </div>
  );
}

// one thing on the shelf: the brand, the name and a few words
function Item({ brand, name, about, on, pick, dot }: { brand: string; name: string; about: string; on: boolean; pick: () => void; dot?: string }) {
  return (
    <li><button type="button" className="item" aria-label={`${brand} ${name}. ${about}`} aria-pressed={on} onClick={pick}>
      {dot && <i style={{ background: dot }} aria-hidden="true" />}
      <span><strong>{brand} {name}</strong><small>{about}</small></span>
    </button></li>
  );
}

type Shelf = { build: Build; change: (next: Partial<Build>) => void };
// the whole range on ping's fitting chart, so a fitting always has a button to land on
const LONGER = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5], UPRIGHT = [-4, -3, -2, -1, 0, 1, 2, 3, 4, 5];

function Heads({ kind, build, change, set }: Shelf & { kind: Kind; set: (b: Build) => void }) {
  const { head, option } = partsOf(build);
  return (
    <>
      <Choices name={kind === 'iron' ? 'Iron' : kind === 'fairway' || kind === 'hybrid' ? 'Club' : kind === 'putter' ? 'Length' : 'Loft'} list={head.options.map((o) => o.name)} at={head.options.indexOf(option)} pick={(i) => change({ option: i })} />
      {option.bounce && <p className="shop-note">Grinds and bounce: {option.bounce}</p>}
      {head.finishes && <Choices name="Finish" list={head.finishes.map((x) => x.name)} at={Math.min(build.finish, head.finishes.length - 1)} pick={(i) => change({ finish: i })} />}
      {(kind === 'iron' || kind === 'wedge') && <Swatches name="Ferrule" list={FERRULES} at={build.ferrule} pick={(i) => change({ ferrule: i })} />}
      <ul>{headsOf(kind).map((h) => (
        <Item key={h.id} brand={h.brand} name={h.name} about={[h.type, h.adjusts].filter(Boolean).join('. ')} on={h.id === head.id}
          pick={() => {
            // stays on the same iron or loft when the new head has it
            const same = h.options.findIndex((o) => o.name === option.name);
            set({ ...startBuild(kind, h, build), ...(same >= 0 && { option: same }) });
          }} />
      ))}</ul>
      <p className="shop-note">Numbers are from <a href={head.from} target="_blank" rel="noreferrer">{head.shop ? 'a shop that sells it' : `${head.brand}'s own page`}</a>. {head.carved ? 'I modeled this head from pictures of the real one' : 'The 3D head is my own model of this type of club, not a copy of the real one'}{kind === 'iron' ? ', and it always shows the 7 iron' : head.carved === 'sm11' ? ', and it always shows the 54°' : ''}.{head.usual && ' The maker doesn\'t list a length, so it\'s drawn with a usual one.'}</p>
    </>
  );
}

function Shafts({ kind, build, change }: Shelf & { kind: Kind }) {
  const { shaft, flex, head } = partsOf(build);
  const bends = head.kind === 'iron' || head.kind === 'wedge';
  const flight = [shaft.launch && `Launch ${shaft.launch}`, shaft.spin && `spin ${shaft.spin}`, flex.torque && `torque ${flex.torque}°`].filter(Boolean).join(', ');
  return (
    <>
      <Choices name={kind === 'putter' ? 'Weight' : 'Flex'} list={shaft.flexes.map((x) => x.name)} at={shaft.flexes.indexOf(flex)} pick={(i) => change({ flex: i })} />
      <Choices name="Length" list={LONGER.map((v) => signed(v, ' in'))} at={LONGER.indexOf(build.longer)} pick={(i) => change({ longer: LONGER[i] })} />
      {bends && <Choices name="Lie" list={UPRIGHT.map((v) => signed(v, '°'))} at={UPRIGHT.indexOf(build.upright)} pick={(i) => change({ upright: UPRIGHT[i] })} />}
      <p className="shop-note">{grams(flex.grams)} before it gets cut to length.{flight && ` ${flight}.`}</p>
      <ul>{shaftsOf(kind).map((x) => (
        <Item key={x.id} brand={x.brand} name={x.name} dot={x.color} on={x.id === shaft.id}
          about={`${x.steel ? 'Steel' : 'Graphite'}, ${range(x.flexes.map((y) => y.grams))}${x.launch ? `, ${x.launch} launch` : ''}`}
          pick={() => {
            const same = x.flexes.findIndex((y) => y.name[0] === flex.name[0]);
            change({ shaft: x.id, flex: Math.max(0, same) });
          }} />
      ))}</ul>
      <p className="shop-note">Weights are from <a href={shaft.from} target="_blank" rel="noreferrer">this page</a>. The paint is my guess from the name.</p>
    </>
  );
}
const range = (list: number[]) => { const a = Math.min(...list), b = Math.max(...list); return a === b ? `${a} g` : `${a} to ${b} g`; };

function Grips({ build, change }: Shelf) {
  const { grip, size, head: { kind } } = partsOf(build);
  return (
    <>
      <Choices name="Size" list={grip.sizes.map((x) => x.name)} at={grip.sizes.indexOf(size)} pick={(i) => change({ size: i })} />
      <Swatches name="Color" list={GRIP_COLORS} at={build.color} pick={(i) => change({ color: i })} />
      <p className="shop-note">{grams(size.grams)}. Colors are just for looks, not every grip comes in all of them.</p>
      <ul>{gripsOf(kind).map((g) => <Item key={g.id} brand={g.brand} name={g.name} about={`${g.about}, ${range(g.sizes.map((x) => x.grams))}`} on={g.id === grip.id} pick={() => change({ grip: g.id, size: Math.max(0, g.sizes.findIndex((x) => x.name === size.name)) })} />)}</ul>
      <p className="shop-note">Weights are from <a href={grip.from} target="_blank" rel="noreferrer">this page</a>.</p>
    </>
  );
}

// the clubs you kept. tap one to open it again
function MyBag({ bag, open, remove }: { bag: Build[]; open: (b: Build) => void; remove: (i: number) => void }) {
  if (!bag.length) return <p className="shop-note">Nothing in it yet. Build a club and add it, you can carry up to {MOST}. It stays in this browser.</p>;
  return (
    <ul>{bag.map((b, i) => {
      const s = specsOf(b);
      return (
        <li key={i} className="kept">
          <button type="button" className="item" aria-label={`Open ${s.name}`} onClick={() => open(b)}><span><strong>{s.name}</strong><small>{s.shaft.name} {s.flex.name}, {inches(s.length)}</small></span></button>
          <button type="button" className="button icon" aria-label={`Take ${s.name} out of the bag`} onClick={() => remove(i)}><Icon name="close" /></button>
        </li>
      );
    })}</ul>
  );
}
