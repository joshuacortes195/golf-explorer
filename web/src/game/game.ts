import { listCourses, loadCourse, holeLength, type Course, type Hole, type XZ } from '../course/format.ts';
import { greenFrom, hazardsFrom, hazardsOf, middleOf, readGreen, slopeAt, type Hazard } from '../course/guide.ts';
import { Land } from '../course/land.ts';
import { practiceCourse } from '../course/practice.ts';
import { fromLie, humanSwing, landingZone, powerFor, type LandingZone } from '../physics/aim.ts';
import { BAG, isPutter } from '../physics/clubs.ts';
import { SURFACE_NAMES, Surface, type SurfaceId } from '../physics/ground.ts';
import { playShot, puttSpeed } from '../physics/shot.ts';
import type { Vec3 } from '../physics/vec.ts';
import { infos, nearest } from '../render/models.ts';
import { MOODS, type Mood } from '../render/light.ts';
import { Stage } from '../render/stage.ts';
import { Arrival, wantsArrival } from './arrival.ts';
import { readPlace, writePlace, type Place } from './link.ts';
import { getState, saveSettings, setState, type Mode, type State } from './store.ts';
import { far, scoreName, short } from './words.ts';

// a bad lie takes some speed off the ball. game settings, not measurements
const LIE_POWER: Partial<Record<SurfaceId, number>> = { [Surface.Rough]: 0.92, [Surface.Woods]: 0.85, [Surface.Bunker]: 0.8, [Surface.Outside]: 0.92 };
const PUTTER = BAG.length - 1;

// a breath, so the loading screen can redraw before the next heavy step
const pause = () => new Promise((r) => { setTimeout(r, 30); });

// which hole goes behind the start screen, counting from 0. pebble's 7th and torrey's 4th are on the cliffs, chambers' 15th by the sea
const COVER: Record<string, number> = { 'pebble-beach': 6, 'torrey-pines-south': 3, 'chambers-bay': 14 };

// runs everything: loading, the views, playing a hole. panels call these, the stage draws the result
export class Game {
  readonly stage: Stage;
  private land: Land | null = null;
  private course: Course | null = null;
  private ball: Vec3 = [0, 0, 0];
  private heading = 0;
  private zone: LandingZone | null = null;
  private stale = false;
  // the bunkers and water of holes someone already looked at
  private readonly hazards = new WeakMap<Hole, Hazard[]>();
  // bumped when a hole restarts, so a shot still in the air can't finish into the new one
  private round = 0;
  // when the distance to the pin was last shown, ten times a second is plenty while a ball flies
  private told = 0;
  // the address only follows along after the first load, and only when it was the same twice in a row
  private linking = false;
  private linkedAt = 0;
  private nextLink = '';

  constructor(canvas: HTMLCanvasElement, still: boolean) {
    this.stage = new Stage(canvas, still);
    this.stage.rig.onFlown = () => setState({ flying: false, flown: 1 });
    this.stage.onBall = (p) => {
      const h = this.hole, now = performance.now();
      if (!h || now - this.told < 100) return;
      this.told = now;
      setState({ toPin: Math.hypot(p.x - h.pin[0], p.z - h.pin[1]) });
    };
  }

  // how far to the pin along the line of the hole. the line itself ends in the middle of the green
  private alongTo(h: Hole) { return holeLength({ ...h, line: [...h.line.slice(0, -1), h.pin] }); }
  private get hole(): Hole | undefined { return this.course?.info.holes[getState().hole]; }
  private get club() { return BAG[getState().club]; }
  private get wind(): Vec3 {
    const { wind, windWay } = getState();
    return [Math.sin(windWay) * wind, 0, -Math.cos(windWay) * wind];
  }

  // first load: the list of courses, then the first one
  async open() {
    const courses = await listCourses();
    const place = readPlace(location.search);
    const asked = place.course;
    if (!courses.length || asked === 'practice') courses.push({ id: 'practice', name: 'Practice Course', place: 'Made up, not a real place' });
    setState({ courses });
    const known = courses.find((c) => c.id === asked);
    const { still } = this.stage.rig;
    if (getState().light !== 'golden') this.stage.setMood(getState().light);
    const arrive = wantsArrival({ search: location.search, still, hidden: document.hidden, shelf: () => sessionStorage });
    await this.load(known?.id ?? courses[0].id, arrive);
    if (known || !asked) this.goTo(place);
    this.linking = true;
  }

  // opens the hole and view a link asked for
  private goTo({ hole, view, at, eye }: Place) {
    if (hole === null || getState().screen !== 'menu' || !this.course?.info.holes[hole]) return;
    if (view === 'play') { this.play(hole); return; }
    this.explore(view, hole);
    const { rig } = this.stage;
    if (view === 'fly' && at !== null) this.scrub(at);
    if (view === 'orbit' && eye) {
      rig.focus.set(eye[0], rig.ground(eye[0], eye[1]), eye[1]);
      [, , rig.yaw, rig.pitch, rig.distance] = eye;
    }
    rig.snap();
  }

  // the address for what's on the screen right now
  private place(): Place {
    const s = getState(), { rig } = this.stage;
    return {
      course: s.course?.id ?? null,
      hole: s.screen === 'explore' || s.screen === 'play' ? s.hole : null,
      view: s.screen === 'play' ? 'play' : s.mode,
      // a flyover that's running or done opens from the start
      at: s.flying || s.flown >= 1 || s.flown === 0 ? null : s.flown,
      eye: [rig.focus.x, rig.focus.z, rig.yaw, rig.pitch, rig.distance],
    };
  }

  // keeps the address and the tab's name up to date. looks twice a second and only writes once the view holds still, browsers
  // stop listening to pages that change it all the time
  private keepLink() {
    const now = performance.now();
    if (!this.linking || now - this.linkedAt < 500) return;
    this.linkedAt = now;
    const s = getState();
    if (s.screen === 'loading') return;
    const next = writePlace(this.place());
    if (next === this.nextLink && next !== location.search) history.replaceState(null, '', next + location.hash);
    this.nextLink = next;
    const title = s.course ? `${s.screen === 'menu' ? '' : `Hole ${s.course.holes[s.hole].number}, `}${s.course.name} | Golf Explorer` : 'Golf Explorer';
    if (document.title !== title) document.title = title;
  }

  // hands the link to the phone's share sheet, or copies it. says how it went
  async share(): Promise<'shared' | 'copied' | 'failed'> {
    const url = location.origin + location.pathname + writePlace(this.place());
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: document.title, url });
        return 'shared';
      }
      await navigator.clipboard.writeText(url);
      return 'copied';
    } catch (e) {
      // closing the share sheet isn't a problem
      return e instanceof DOMException && e.name === 'AbortError' ? 'shared' : 'failed';
    }
  }

  async load(id: string, arrive = false) {
    this.round++;
    setState({ screen: 'loading', progress: 0, loadingText: 'Getting the course', problem: null, panel: null, errorMap: false });
    try {
      let course: Course;
      if (id === 'practice') {
        await pause();
        course = practiceCourse();
      } else course = await loadCourse(id, (p) => setState({ progress: p * 0.7 }));
      if (!course.info.holes?.length) throw new Error('this course has no holes in its file');
      setState({ progress: 0.72, loadingText: 'Shaping the ground' });
      await pause();
      const land = new Land(course);
      setState({ progress: 0.82, loadingText: 'Planting the trees' });
      await pause();
      await this.stage.setCourse(course, land);
      setState({ specs: Object.fromEntries(await infos()) });
      this.course = course;
      this.land = land;
      setState({
        course: course.info, made: course.made, hole: 0, scores: course.info.holes.map(() => null), hasError: !!course.error,
        progress: 0.92, loadingText: 'Checking how fast your screen can go',
      });
      await pause();
      this.stage.setHole(course.info.holes[0]);
      // warms up and times itself from the first tee, the busiest view there is
      const first = course.info.holes[0];
      this.ball = [first.tee[0], land.height(...first.tee), first.tee[1]];
      this.heading = Math.atan2(first.pin[0] - first.tee[0], first.tee[1] - first.pin[1]);
      const { rig } = this.stage;
      rig.heading = this.heading;
      rig.view = 'aim';
      this.stage.placeBall(this.ball, true);
      rig.snap();
      const arrival = arrive ? this.makeArrival(course) : null;
      await this.stage.warmUp('driver');
      this.stage.measure();
      this.stage.hideBall();
      this.showOff(0);
      const falling = !!arrival && this.startArrival(arrival);
      setState({ progress: 1, screen: 'menu', mode: 'orbit', arriving: falling ? 'high' : null });
      this.stage.start();
      if (!falling) this.prepare(course);
    } catch (e) {
      setState({ problem: e instanceof Error ? e.message : 'something went wrong' });
    }
  }

  // the view behind the start screen: the course's best looking hole when i picked one, or else the hole you're on
  private showOff(hole: number) {
    const holes = this.course?.info.holes, best = holes?.[COVER[this.course!.info.id]];
    if (best) this.stage.setHole(best);
    this.stage.rig.overlook(1.25);
    this.stage.rig.snap();
    // the hole itself doesn't change, only what the camera looks at
    if (best) this.stage.setHole(holes![hole]);
  }

  // sets up the fall through the clouds. the small background jobs wait until it's over, they'd make it stutter
  private makeArrival(course: Course): Arrival | null {
    try {
      const arrival = new Arrival();
      arrival.onWords = () => setState({ arriving: 'low' });
      arrival.onOver = () => {
        this.stage.dropArrival();
        setState({ arriving: null });
        this.prepare(course);
      };
      this.stage.addArrival(arrival);
      return arrival;
    } catch { return null; }
  }

  // lets go of the camera. false when it can't, or when they switched tabs while it loaded. the start screen shows as always then
  private startArrival(arrival: Arrival): boolean {
    const { rig } = this.stage;
    try {
      if (!document.hidden) { arrival.start(rig, window, () => sessionStorage); return true; }
    } catch { rig.away = null; rig.snap(); }
    arrival.dispose();
    this.stage.dropArrival();
    return false;
  }

  // small jobs for while people read the start screen: the club viewer, every club's shaders and the other holes' flyovers. one at a time with gaps
  private prepare(course: Course) {
    const jobs: (() => unknown)[] = [
      () => this.stage.readyStudio('driver'),
      ...Object.values(getState().specs).filter((m) => m?.lie != null && !m.name.startsWith('shop')).map((m) => () => this.stage.readyClub(m!.name)),
      ...course.info.holes.toReversed().map((h) => () => { if (getState().screen === 'menu' && this.course === course) this.stage.setHole(h); }),
    ];
    const next = async () => {
      const job = jobs.shift();
      if (!job || this.course !== course || getState().bag) return;
      await job();
      setTimeout(() => void next(), 60);
    };
    setTimeout(() => void next(), 400);
  }

  // looks at a hole without playing it
  explore(mode: Mode = 'fly', hole = getState().hole) {
    this.round++;
    const h = this.course?.info.holes[hole];
    if (!h) return;
    const { rig } = this.stage;
    const moved = hole !== getState().hole || getState().screen !== 'explore';
    this.stage.setHole(h);
    this.stage.hideBall();
    rig.bottom = 0;
    setState({ screen: 'explore', mode, hole, busy: false, note: null, panel: null, holed: false, toPin: this.alongTo(h) });
    this.measureFrom(null);
    this.stage.showGreen(mode === 'green' ? h : null);
    if (mode === 'fly') {
      rig.fly();
      setState({ flying: rig.playing, flown: rig.flown });
    } else if (mode === 'green') {
      rig.overGreen(h.green, h.line.at(-2) ?? h.tee);
      if (moved) rig.snap();
      setState({ flying: false });
    } else {
      rig.overlook();
      if (moved) rig.snap();
      setState({ flying: false });
    }
  }

  // works out every distance from a spot, or from the tee with null
  measureFrom(spot: XZ | null) {
    const h = this.hole, land = this.land;
    if (!h || !land || !this.course) return;
    const from = spot ?? h.tee;
    let all = this.hazards.get(h);
    if (!all) this.hazards.set(h, all = hazardsOf(land, h, this.course.info.holes));
    const { mode } = getState();
    setState({
      guide: { green: greenFrom(from, h, land), hazards: hazardsFrom(from, all, h) }, moved: !!spot, spot: null,
      read: readGreen(land, h, h.line.at(-2) ?? h.tee), toPin: mode === 'fly' ? this.alongTo(h) : Math.hypot(h.pin[0] - from[0], h.pin[1] - from[1]),
    });
    this.stage.showFrom(mode === 'orbit' ? from : null, middleOf(h.green));
  }

  // how steep it is at a tapped spot
  readSpot(x: number, z: number) {
    if (this.land) setState({ spot: { at: [x, z], slope: slopeAt(this.land, x, z).slope } });
  }

  // stops or carries on the flyover, or starts it over from the end
  togglePlay() {
    const { rig } = this.stage;
    if (rig.flown >= 1) rig.flown = 0;
    rig.playing = !rig.playing;
    setState({ flying: rig.playing });
  }
  scrub(t: number) {
    const { rig } = this.stage;
    rig.flown = t;
    rig.playing = false;
    setState({ flown: t, flying: false });
  }

  // tees up on a hole
  play(hole = getState().hole) {
    const h = this.course?.info.holes[hole];
    if (!h || !this.land) return;
    this.round++;
    this.stage.setHole(h);
    this.stage.showGreen(null);
    this.stage.showFrom(null);
    this.ball = [h.tee[0], this.land.height(...h.tee), h.tee[1]];
    const { windMax } = getState();
    setState({
      screen: 'play', hole, strokes: 0, holed: false, busy: false, note: null, panel: null, lift: false,
      wind: Math.round(windMax * Math.random() * 10) / 10, windWay: Math.random() * Math.PI * 2,
    });
    this.stage.setWind(getState().wind, getState().windWay);
    this.address(true);
    this.stage.rig.snap();
  }

  // gets ready for the next shot from where the ball lies: which way, which club, how hard
  private address(teed = false) {
    const h = this.hole, land = this.land;
    if (!h || !land) return;
    const [x, , z] = this.ball;
    const toPin = Math.hypot(h.pin[0] - x, h.pin[1] - z);
    const under = land.surface(x, z);
    const onGreen = under === Surface.Green;
    // aims at the pin, or down the fairway when the hole bends and the pin is out of reach
    let aim = h.pin;
    if (toPin > 235) {
      // the last point is the middle of the green, the pin takes its place
      const near = h.line.slice(0, -1).map((p) => ({ p, d: Math.hypot(p[0] - h.pin[0], p[1] - h.pin[1]), b: Math.hypot(p[0] - x, p[1] - z) }));
      aim = near.find(({ d, b }) => d < toPin - 60 && b > 110)?.p ?? h.pin;
    }
    this.heading = Math.atan2(aim[0] - x, -(aim[1] - z));
    const reach = Math.hypot(aim[0] - x, aim[1] - z);
    setState({
      lie: teed ? 'Tee' : SURFACE_NAMES[under], toPin, rise: land.height(...h.pin) - this.ball[1], busy: false, lift: false,
    });
    this.stage.rig.heading = this.heading;
    this.stage.rig.view = 'aim';
    this.stage.rig.lift = 0;
    this.stage.placeBall(this.ball, teed);
    if (onGreen) this.pickClub(PUTTER, toPin);
    else {
      // the shortest club that gets there, the wedge for anything short of that
      const list = BAG.slice(0, PUTTER).map((c, i) => ({ i, full: c.carry ?? 96 }));
      const lie = LIE_POWER[under] ?? 1;
      const wanted = aim === h.pin ? reach - 4 : reach;
      const best = list.toReversed().find(({ full }) => full * 0.9144 * lie ** 1.6 >= wanted)?.i ?? (teed ? 0 : 1);
      this.pickClub(best, wanted);
    }
  }

  // changes club. distance sets a good starting power
  pickClub(club: number, distance = Math.min(getState().toPin, 400)) {
    const next = Math.min(PUTTER, Math.max(0, club));
    if (!this.land || getState().busy) return;
    setState({ club: next });
    const c = BAG[next];
    this.stage.rig.putting = isPutter(c);
    const power = isPutter(c)
      ? Math.min(1, (distance + 0.35) / this.maxPutt())
      : Math.max(0.35, Math.round(powerFor(distance, this.ball, c, this.heading, this.land, this.wind) * 100) / 100 / this.lieShare());
    setState({ power: Math.min(1, power) });
    void this.stage.setClub(c.model);
    this.stale = true;
  }

  private lieShare() { return this.land ? LIE_POWER[this.land.surface(this.ball[0], this.ball[2])] ?? 1 : 1; }
  // the longest putt the slider offers, a bit past the hole
  private maxPutt() { return Math.max(4, Math.min(45, getState().toPin * 1.7)); }

  setPower(power: number) { setState({ power }); this.stale = true; }
  turn(by: number) {
    if (getState().busy) return;
    this.heading += by;
    this.stale = true;
  }
  // slides the camera up to look at the landing area, and back
  setLift(lift: number) {
    this.stage.rig.lift = Math.min(1, Math.max(0, lift));
    setState({ lift: this.stage.rig.lift > 0.5 });
  }

  // works out the landing spot again when the aim changed, at most once a frame
  tick() {
    const s = getState();
    const { rig } = this.stage;
    this.keepLink();
    if (s.screen === 'explore' && s.mode === 'fly' && Math.abs(rig.flown - s.flown) > 0.004) setState({ flown: rig.flown });
    if (s.screen !== 'play') return;
    rig.heading = this.heading;
    if (!this.stale || s.busy || !this.land) return;
    this.stale = false;
    const club = this.club;
    const seen = s.windWay - this.heading;
    if (isPutter(club)) {
      const distance = s.power * this.maxPutt();
      this.zone = null;
      this.stage.showZone(null);
      setState({ carry: distance, windSeen: seen });
      const roll = playShot(this.ball, { speed: puttSpeed(distance, s.stimp), launch: 0, spin: 0, heading: this.heading }, this.land, { stimp: s.stimp });
      // just the line to follow, or how the ball will really roll
      const straight = 0.4 * distance;
      const ahead: Vec3 = [this.ball[0] + Math.sin(this.heading) * straight, 0, this.ball[2] - Math.cos(this.heading) * straight];
      ahead[1] = this.land.height(ahead[0], ahead[2]);
      this.stage.showLine(s.puttLine ? roll.path.map((p) => p.pos) : [this.ball, ahead]);
      return;
    }
    this.zone = landingZone(this.ball, club, s.power * this.lieShare(), this.heading, this.land, this.wind);
    this.stage.showZone(this.zone);
    this.stage.showLine(this.zone.path);
    setState({ carry: this.zone.carry, windSeen: seen });
  }

  // hits it, watches it, then works out what happened
  async hit() {
    const s = getState(), land = this.land, h = this.hole;
    if (s.screen !== 'play' || s.busy || s.holed || !land || !h) return;
    const round = this.round;
    this.stale = true;
    this.tick();
    setState({ busy: true, note: null, lift: false, strokes: s.strokes + 1 });
    this.stage.showLine(null);
    this.stage.rig.lift = 0;
    const club = this.club;
    const launch = this.zone && !isPutter(club)
      ? humanSwing(fromLie(club, s.power * this.lieShare(), this.heading, this.ball, land), this.zone, Math.random)
      : { speed: puttSpeed(s.power * this.maxPutt(), s.stimp), launch: 0, spin: 0, heading: this.heading };
    const shot = playShot(this.ball, launch, land, { wind: isPutter(club) ? [0, 0, 0] : this.wind, stimp: s.stimp, hole: h.pin });
    await this.stage.swing(isPutter(club), s.power);
    if (round !== this.round) return;
    this.stage.showZone(null);
    this.stage.showLine(null);
    await this.stage.playShot(shot);
    if (round !== this.round) return;
    await new Promise((r) => { setTimeout(r, shot.end === 'holed' ? 500 : 900); });
    if (round !== this.round) return;

    const { yards } = s;
    if (shot.end === 'holed') {
      const strokes = getState().strokes;
      setState({
        holed: true, busy: false, toPin: 0, scores: getState().scores.map((v, i) => (i === s.hole ? strokes : v)),
        note: { title: scoreName(strokes, h.par), detail: `${strokes} ${strokes === 1 ? 'stroke' : 'strokes'} on a par ${h.par}` },
      });
      return;
    }
    const wet = shot.end === 'water';
    if (wet || shot.end === 'outside') {
      // one stroke, and a drop back on dry, in bounds ground next to where it went
      this.ball = this.dropSpot(shot.lastGood);
      setState({ strokes: getState().strokes + 1, note: { title: wet ? 'In the water' : 'Out of bounds', detail: 'One stroke, and a drop where it was last safe', bad: true } });
    } else {
      this.ball = shot.final;
      const where = SURFACE_NAMES[land.surface(this.ball[0], this.ball[2])];
      const left = Math.hypot(h.pin[0] - this.ball[0], h.pin[1] - this.ball[2]);
      setState({
        note: isPutter(club)
          ? { title: left < 1 ? 'Close' : 'Not in', detail: `${short(left, yards)} left` }
          : { title: where, detail: `${far(shot.carry, yards)} in the air, ${far(shot.total, yards)} in all` },
      });
    }
    this.address();
  }

  skip() { this.stage.skip(); }

  // walks back toward where the shot came from until the ground is fit to play from
  private dropSpot(edge: Vec3): Vec3 {
    const land = this.land!;
    const dx = this.ball[0] - edge[0], dz = this.ball[2] - edge[2];
    const l = Math.hypot(dx, dz) || 1;
    for (let d = 2; d < l; d += 1) {
      const x = edge[0] + (dx / l) * d, z = edge[2] + (dz / l) * d;
      const s = land.surface(x, z);
      // not on a cliff face either
      if (s !== Surface.Water && s !== Surface.Outside && s !== Surface.Bunker && land.normal(x, z)[1] > 0.93) return [x, land.height(x, z), z];
    }
    return this.ball;
  }

  nextHole(by = 1) {
    const { hole, course, screen, mode } = getState();
    const n = course?.holes.length ?? 1;
    const next = (hole + by + n) % n;
    if (screen === 'play') this.play(next);
    else this.explore(mode, next);
  }

  menu() {
    this.round++;
    this.stage.hideBall();
    this.stage.showGreen(null);
    this.stage.showFrom(null);
    this.showOff(getState().hole);
    setState({ screen: 'menu', panel: null, mode: 'orbit', flying: false, busy: false, note: null });
  }

  // the club viewer. opens on a given club, on the one in hand, or on the driver
  openBag(model?: string) {
    const s = getState();
    if (s.busy) return;
    const wanted = model ?? (s.screen === 'play' ? this.club.model : 'driver');
    // a club without its own model opens on the closest one that has one
    const bag = nearest(wanted, (n) => !!s.specs[n]) ?? wanted;
    this.stage.openStudio(bag);
    setState({ bag, panel: null });
  }
  // the workshop, where you put your own clubs together
  openShop() {
    if (getState().busy) return;
    this.stage.openStudio('shop');
    setState({ bag: 'shop', shop: true, panel: null });
  }
  closeBag() {
    this.stage.openStudio(null);
    setState({ bag: null, shop: false });
  }
  // picks the club on show for the next shot
  takeClub(id: string) {
    this.closeBag();
    this.pickClub(BAG.findIndex((c) => c.id === id));
  }

  // changes a setting and saves it
  set(next: Partial<Pick<State, 'yards' | 'stimp' | 'windMax' | 'puttLine' | 'errorMap'>>) {
    setState(next);
    if (next.errorMap !== undefined) this.stage.showError(next.errorMap, (this.land?.errorStats()?.top ?? 40) / 100);
    if (next.windMax !== undefined) setState({ wind: Math.min(getState().wind, next.windMax) });
    this.stale = true;
    saveSettings();
  }

  // a new time of day. the trees get their photos taken again and every shadow is baked again, the round goes on where it was
  async setLight(light: Mood) {
    if (light === getState().light || getState().busy || this.relighting) return;
    this.relighting = true;
    setState({ light });
    saveSettings();
    // a breath first, so the button shows it was pressed
    await pause();
    this.stage.setMood(light);
    this.stale = true;
    this.relighting = false;
  }
  private relighting = false;
  nextLight() { void this.setLight(MOODS[(MOODS.findIndex((m) => m.id === getState().light) + 1) % MOODS.length].id); }

  // small pieces of the course other panels draw from
  get ground() { return this.land; }
  get ballSpot() { return this.ball; }
  get aimHeading() { return this.heading; }
}
