
// the course.json file, written by the pipeline. metres, x east, z south, y up, (0,0) in the middle of the box
export type CourseInfo = {
  id: string;
  name: string;
  place: string;
  origin: { lat: number; lon: number; epsg: number; e0: number; n0: number };
  size: { x: number; z: number };
  height: { file: string; cols: number; rows: number; cell: number; min: number; scale: number };
  error: { file: string; cols: number; rows: number; cell: number; scale: number } | null;
  surface: { file: string; cols: number; rows: number; cell: number };
  // kinds is one byte for the kind of plant and one for its tint, for every tree
  trees: { file: string; count: number; kinds?: string };
  // the real buildings, fences, wires and bridges
  things?: string;
  // the ground's own colors from an aerial photo: the course sharply, and the land up to reach metres past it
  photo?: { file: string; around: string; reach: number; taken: string };
  holes: Hole[];
  // the scorecard's tees, when i have one. cardYear and cardFrom say which card
  tees?: TeeSet[];
  card?: string;
  lidar: { dataset: string; year: number | string; groundPointsPerM2: number; flown?: string[]; note?: string; heldOutRmse?: { course?: number; greens?: number } };
  credits: string[];
  // the real land around the course, coarser and much wider. older course files don't have it
  far?: {
    height: { file: string; cols: number; rows: number; cell: number; min: number; scale: number };
    land: { file: string; cols: number; rows: number; cell: number };
    seaLevel: number | null;
  } | null;
};
export type XZ = [number, number];
// what people built. at is x z x z along its outline or its line, metres
export type Building = { at: number[]; tall: number; roof: [number, number, number]; name?: string; flat?: boolean };
export type Thing = { kind: 'wires' | 'poles' | 'fence' | 'wall' | 'hedge' | 'bridge' | 'tank' | 'net'; at: number[]; tall?: number };
export type Things = { buildings: Building[]; things: Thing[] };
export type Hole = {
  number: number; par: number; line: XZ[]; tee: XZ; pin: XZ; green: XZ[]; pinSlope?: number;
  // where each set of tees is on this hole and the scorecard's yards, in the same order as the course's list
  tees?: ({ at: XZ; yards: number } | null)[];
};
// one set of tees from the scorecard, longest first
export type TeeSet = { name: string; color: string; total: number; rating?: number; slope?: number };

// a course with its grids loaded. made is true for the built in practice course
export type Course = {
  info: CourseInfo;
  heights: Uint16Array;
  surface: Uint8Array;
  error: Uint8Array | null;
  // five numbers a tree: x, z, ground height, height, crown radius
  trees: Float32Array;
  kinds: Uint8Array | null;
  things: Things | null;
  photos: { course: ImageBitmap; around: ImageBitmap } | null;
  // the land around it: heights, and what's on it (0 open, 1 trees, 2 built up, 3 water)
  far: { heights: Uint16Array; land: Uint8Array } | null;
  made: boolean;
};
export type CourseEntry = { id: string; name: string; place: string };

const ROOT = `${import.meta.env.BASE_URL}courses/`;

// checks a number really is one, course files come from another program
const num = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`course file: ${what} is not a number`);
  return v;
};

// the famous ones go first, and the site opens on the first. anything not in here follows in the file's own order
const ORDER = ['pebble-beach', 'torrey-pines-south', 'chambers-bay'];
const rank = (id: string) => { const i = ORDER.indexOf(id); return i < 0 ? ORDER.length : i; };

// the list of courses. an empty list when there's no file yet
export async function listCourses(): Promise<CourseEntry[]> {
  try {
    const res = await fetch(`${ROOT}index.json`);
    // a dev server answers a missing file with the page itself, so check it really is json
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return [];
    const list: unknown = await res.json();
    if (!Array.isArray(list)) return [];
    return list.filter((c): c is CourseEntry => typeof c?.id === 'string' && typeof c?.name === 'string').toSorted((a, b) => rank(a.id) - rank(b.id));
  } catch {
    return [];
  }
}

// downloads one file and says how many bytes have come in so far
async function grab(url: string, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok || !res.body || res.headers.get('content-type')?.includes('text/html')) throw new Error(`could not load ${url}`);
  const parts: Uint8Array[] = [];
  let total = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    total += value.length;
    onBytes(value.length);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all.buffer;
}

// loads a course and reports real progress, 0 to 1, from the bytes that arrived against the bytes the grids must have
export async function loadCourse(id: string, onProgress: (share: number) => void): Promise<Course> {
  const base = `${ROOT}${encodeURIComponent(id)}/`;
  const res = await fetch(`${base}course.json`);
  if (!res.ok) throw new Error(`could not load the course ${id}`);
  const info = (await res.json()) as CourseInfo;
  const { height: h, surface: s, error: e, trees, far } = info;
  const cells = (g: { cols: number; rows: number }, what: string) => num(g?.cols, `${what} cols`) * num(g?.rows, `${what} rows`);
  const sizes = [cells(h, 'height') * 2, cells(s, 'surface'), num(trees?.count ?? 0, 'tree count') * 20, e ? cells(e, 'error') : 0,
    far ? cells(far.height, 'far height') * 2 : 0, far ? cells(far.land, 'far land') : 0];
  const want = sizes.reduce((a, b) => a + b, 0);
  let got = 0;
  const count = (n: number) => { got += n; onProgress(Math.min(1, got / want)); };

  // the error map, the trees and the land around are extras, the course still works without them
  const extra = (file: string | undefined) => (file ? grab(base + file, () => {}).catch(() => null) : null);
  const picture = async (file: string | undefined) => {
    const bytes = await extra(file);
    return bytes ? createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none' }).catch(() => null) : null;
  };
  const [heights, surface, treeBytes, errorBytes, farHeights, farLand, kindBytes, thingBytes, sharp, wide] = await Promise.all([
    grab(base + h.file, count),
    grab(base + s.file, count),
    trees?.count ? grab(base + trees.file, count).catch(() => null) : null,
    e ? grab(base + e.file, count).catch(() => null) : null,
    far ? grab(base + far.height.file, count).catch(() => null) : null,
    far ? grab(base + far.land.file, count).catch(() => null) : null,
    extra(trees?.kinds),
    extra(info.things),
    picture(info.photo?.file),
    picture(info.photo?.around),
  ]);
  if (heights.byteLength !== sizes[0]) throw new Error('course file: the height grid is the wrong size');
  if (surface.byteLength !== sizes[1]) throw new Error('course file: the surface grid is the wrong size');
  let things: Things | null = null;
  try { if (thingBytes) things = JSON.parse(new TextDecoder().decode(thingBytes)) as Things; } catch { /* the course works without them */ }
  return {
    info,
    heights: new Uint16Array(heights),
    surface: new Uint8Array(surface),
    trees: new Float32Array(treeBytes && treeBytes.byteLength % 20 === 0 ? treeBytes : new ArrayBuffer(0)),
    error: errorBytes && errorBytes.byteLength === sizes[3] ? new Uint8Array(errorBytes) : null,
    far: farHeights?.byteLength === sizes[4] && farLand?.byteLength === sizes[5] && far
      ? { heights: new Uint16Array(farHeights), land: new Uint8Array(farLand) } : null,
    kinds: kindBytes && kindBytes.byteLength === (trees?.count ?? 0) * 2 ? new Uint8Array(kindBytes) : null,
    things,
    photos: sharp && wide ? { course: sharp, around: wide } : null,
    made: false,
  };
}

// length of the hole along its line, metres
export function holeLength(hole: Hole): number {
  let d = 0;
  for (let i = 1; i < hole.line.length; i++) {
    d += Math.hypot(hole.line[i][0] - hole.line[i - 1][0], hole.line[i][1] - hole.line[i - 1][1]);
  }
  return d || Math.hypot(hole.pin[0] - hole.tee[0], hole.pin[1] - hole.tee[1]);
}

