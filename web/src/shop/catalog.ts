// the workshop's shelves: real heads, shafts and grips with the numbers their makers publish. anything a page didn't say is
// left out here, never filled in. read on 2026-12-24, the page each one came from is in `from`

export type Kind = 'driver' | 'fairway' | 'hybrid' | 'iron' | 'wedge' | 'putter';
export const KINDS: { id: Kind; name: string }[] = [
  { id: 'driver', name: 'Driver' }, { id: 'fairway', name: 'Fairway' }, { id: 'hybrid', name: 'Hybrid' }, { id: 'iron', name: 'Irons' }, { id: 'wedge', name: 'Wedge' }, { id: 'putter', name: 'Putter' },
];

// one loft or one iron of a head. degrees, inches, grams
export type Option = { name: string; loft: number; lie?: number; length: number; grams?: number; cc?: number; balance?: string; bounce?: string };
export type Head = {
  id: string; kind: Kind; brand: string; name: string;
  // what kind of head it is, in a few words, and which of my own models shows it
  type: string; model: string;
  // the carved model of this very head, when I've made one
  carved?: string;
  // the maker's page doesn't list a length, so it's drawn with the usual one for that club
  usual?: true;
  options: Option[];
  // a lie you can change with the hosel, as the shop pages write it
  lies?: string;
  adjusts?: string;
  from: string;
  // true when the numbers are from a shop's page because the maker's wasn't open to me
  shop?: true;
};
export type Flex = { name: string; grams: number; torque?: number };
export type Shaft = { id: string; kinds: Kind[]; brand: string; name: string; steel: boolean; color: string; band: string; launch?: string; spin?: string; flexes: Flex[]; from: string };
export type Grip = { id: string; putter?: true; brand: string; name: string; about: string; sizes: { name: string; grams: number }[]; from: string };

const PING = 'https://ping.com/en-us/clubs/';
const CW = 'https://www.callawaygolf.com/golf-clubs/';
const FUJI = 'https://fujikuragolf.com/woods/ventus-tr';

const lofts = (list: number[], rest: Omit<Option, 'name' | 'loft'>): Option[] => list.map((l) => ({ name: `${l}°`, loft: l, ...rest }));
// name, length, loft, lie, balance
const row = (list: [string, number, number, number, string?][]): Option[] => list.map(([name, length, loft, lie, balance]) => ({ name, length, loft, lie, balance }));

// both putters come in the same three lengths
const PUTTS = [33, 34, 35];

export const HEADS: readonly Head[] = [
  { id: 'tm-qi4d', kind: 'driver', brand: 'TaylorMade', name: 'Qi4D', type: 'All round, four weights to move', model: 'driver', carved: 'qi4d', usual: true, lies: '56° to 60°', adjusts: '4° sleeve', shop: true, from: 'https://www.tgw.com/p/taylormade-qi4d-driver/-/YT0xMDEzMzQx',
    options: lofts([8, 9, 10.5, 12], { length: 45.75, cc: 460 }) },
  { id: 'titleist-gts3', kind: 'driver', brand: 'Titleist', name: 'GTS3', type: 'Compact, with a sliding front weight', model: 'shopDriverLow', carved: 'gts3', usual: true, adjusts: '8 g front track, 5 g back', from: 'https://mediacenter.titleist.com/en-US/265314-titleist-introduces-new-gts-drivers/',
    options: lofts([8, 9, 10, 11], { length: 45.5 }) },
  { id: 'ping-g440-k', kind: 'driver', brand: 'PING', name: 'G440 K', type: 'Biggest and most forgiving', model: 'shopDriverMax', carved: 'g440k', adjusts: 'Loft adjusts 1.5° either way', from: `${PING}drivers/g440-k`,
    options: lofts([9, 10.5, 12], { lie: 58.5, length: 46, grams: 203, cc: 460, balance: 'D3' }) },
  { id: 'callaway-quantum', kind: 'driver', brand: 'Callaway', name: 'Quantum Max', type: 'All round, neutral or draw', model: 'driver', carved: 'quantum-max', adjusts: 'Adjustable hosel, 10 g weight', from: 'https://www.callawaygolf.com/golf-clubs/drivers/spr6081392.html',
    options: lofts([9, 10.5, 12], { lie: 57, length: 45.75, cc: 460 }) },
  { id: 'srixon-zxi-rkt', kind: 'driver', brand: 'Srixon', name: 'ZXi RKT', type: 'All round, heel and toe weights', model: 'driver', carved: 'zxi-rkt', adjusts: '10 g and 4 g weights', from: 'https://us.dunlopsports.com/srixon/clubs/drivers/zxi-rkt-driver/zxi-rkt-driver/MZXIRKTDRV.html',
    options: lofts([9, 10.5], { lie: 59, length: 45.75, cc: 460, balance: 'D3.5' }) },
  { id: 'mizuno-jpx-one', kind: 'driver', brand: 'Mizuno', name: 'JPX One', type: 'All round, blue face', model: 'driver', carved: 'jpx-one', lies: '59° to 62°', adjusts: 'Loft adjusts 2° either way', from: 'https://mizunogolf.com/us/golf-clubs/jpx-one-series/jpx-one-driver/',
    options: lofts([9, 10.5, 12], { lie: 60.5, length: 45.75, cc: 460 }) },
  { id: 'ping-g440-max', kind: 'driver', brand: 'PING', name: 'G440 MAX', type: 'Big and forgiving', model: 'shopDriverMax', adjusts: 'Loft adjusts 1.5° either way', from: `${PING}drivers/g440-max`,
    options: lofts([9, 10.5, 12], { lie: 58.5, length: 46, grams: 203, cc: 460, balance: 'D3' }) },
  { id: 'ping-g440-lst', kind: 'driver', brand: 'PING', name: 'G440 LST', type: 'Smaller, low spin', model: 'shopDriverLow', adjusts: 'Loft adjusts 1.5° either way', from: `${PING}drivers/g440-lst`,
    options: lofts([9, 10.5], { lie: 57, length: 46, grams: 205, cc: 450, balance: 'D4' }) },
  { id: 'ping-g440-sft', kind: 'driver', brand: 'PING', name: 'G440 SFT', type: 'Helps a slice', model: 'shopDriverMax', adjusts: 'Loft adjusts 1.5° either way', from: `${PING}drivers/g440-sft`,
    options: lofts([9, 10.5], { lie: 58.5, length: 46, grams: 199, cc: 460, balance: 'D0' }) },
  { id: 'callaway-elyte', kind: 'driver', brand: 'Callaway', name: 'Elyte', type: 'All round', model: 'driver', adjusts: 'Adjustable hosel', from: `${CW}drivers/drivers-2025-elyte.html`,
    options: lofts([9, 10.5, 12], { lie: 57, length: 45.75, cc: 460 }) },
  { id: 'callaway-elyte-x', kind: 'driver', brand: 'Callaway', name: 'Elyte X', type: 'Big and forgiving', model: 'shopDriverMax', adjusts: 'Adjustable hosel', from: `${CW}drivers/drivers-2025-elyte-x.html`,
    options: lofts([9, 10.5, 12], { lie: 59, length: 45.75, cc: 460 }) },
  { id: 'titleist-gt2', kind: 'driver', brand: 'Titleist', name: 'GT2', type: 'Big and forgiving', model: 'shopDriverMax', shop: true, from: 'https://www.globalgolf.com/golf-clubs/1081512-titleist-gt2-driver/',
    options: lofts([8, 9, 10, 11], { lie: 58.5, length: 45.5, cc: 460 }) },
  { id: 'titleist-gt4', kind: 'driver', brand: 'Titleist', name: 'GT4', type: 'Small, low spin', model: 'shopDriverLow', shop: true, from: 'https://www.2ndswing.com/golf-clubs/drivers/titleist-gt4-driver/',
    options: lofts([8, 9, 10], { lie: 58.5, length: 45.5, cc: 430 }) },
  { id: 'tm-qi35', kind: 'driver', brand: 'TaylorMade', name: 'Qi35', type: 'All round', model: 'driver', lies: '56° to 60°', shop: true, from: 'https://www.golfio.com/products/taylormade-qi35-driver-460cc-25-men',
    options: lofts([9, 10.5, 12], { length: 45.75, cc: 460, balance: 'D3' }) },
  { id: 'tm-qi35-ls', kind: 'driver', brand: 'TaylorMade', name: 'Qi35 LS', type: 'Low spin', model: 'shopDriverLow', lies: '54° to 58°', shop: true, from: 'https://golfio.com/products/taylormade-qi35-ls-driver-460cc-2025',
    options: lofts([8, 9, 10.5], { length: 45.75, cc: 460, balance: 'D4' }) },
  { id: 'tm-qi35-max', kind: 'driver', brand: 'TaylorMade', name: 'Qi35 Max', type: 'Big and forgiving', model: 'shopDriverMax', lies: '58° to 62°', shop: true, from: 'https://www.golfgalaxy.com/p/taylormade-qi35-max-driver-24tymmnvmxdvrrspddrv/24tymmnvmxdvrrspddrv',
    options: lofts([9, 10.5, 12], { length: 45.75, cc: 460, balance: 'D5' }) },

  { id: 'tm-qi4d-fw', kind: 'fairway', brand: 'TaylorMade', name: 'Qi4D', type: 'All round, one 8 g weight', model: 'wood3', carved: 'qi4d-fairway', lies: '56° to 60.5°', adjusts: '4° sleeve', shop: true, from: 'https://www.golfgalaxy.com/p/taylormade-qi4d-custom-fairway-wood-25tymmq4dfwycstmxspw/25tymmq4dfwycstmxspw',
    options: ([['3 wood', 15, 43.25, 185], ['3 wood HL', 16.5, 43.25, 185], ['5 wood', 18, 42.25, 170], ['7 wood', 21, 41.75, 170]] as const)
      .map(([name, loft, length, cc]) => ({ name, loft, length, cc, balance: 'D3' })) },
  { id: 'ping-g440-fw', kind: 'fairway', brand: 'PING', name: 'G440 MAX', type: 'Forgiving', model: 'wood3', adjusts: 'Loft adjusts 1.5° either way', from: `${PING}fairways/g440-max`,
    options: ([['3 wood', 15, 43, 56, 219, 186], ['4 wood', 17, 43, 56, 220.7, 180], ['5 wood', 19, 42.5, 56.5, 223.3, 174], ['7 wood', 21, 42, 57, 227.9, 165], ['9 wood', 24, 41.5, 57.5, 232.6, 157]] as const)
      .map(([name, loft, length, lie, grams, cc]) => ({ name, loft, length, lie, grams, cc, balance: 'D2' })) },
  { id: 'callaway-elyte-fw', kind: 'fairway', brand: 'Callaway', name: 'Elyte', type: 'All round', model: 'wood3', from: `${CW}fairway-woods/fwoods-2025-elyte.html`,
    options: ([['3 wood', 15, 43.25, 56, 169], ['5 wood', 18, 42.75, 56.5, 144], ['Heavenwood', 20, 43, 57, 153], ['7 wood', 21, 42.25, 57, 135], ['9 wood', 24, 41.75, 58, 128], ['11 wood', 27, 41.25, 59, 123]] as const)
      .map(([name, loft, length, lie, cc]) => ({ name, loft, length, lie, cc })) },

  { id: 'callaway-quantum-hy', kind: 'hybrid', brand: 'Callaway', name: 'Quantum Max', type: 'Replaces a long iron', model: 'hybrid4', carved: 'quantum-hybrid', adjusts: 'Adjustable hosel', from: 'https://www.callawaygolf.com/golf-clubs/hybrids/hybrids-2026-quantum-max.html',
    options: ([['3H', 19, 40.75, 58.75, 105], ['4H', 21, 40.125, 59.375, 106], ['5H', 24, 39.5, 60, 100], ['6H', 27, 38.875, 60.625, 94]] as const)
      .map(([name, loft, length, lie, cc]) => ({ name, loft, length, lie, cc })) },
  { id: 'ping-g440-hy', kind: 'hybrid', brand: 'PING', name: 'G440', type: 'Replaces a long iron', model: 'hybrid4', adjusts: 'Loft adjusts 1.5° either way', from: `${PING}hybrids/g440`,
    options: row([['2H', 40.75, 17, 57, 'D1'], ['3H', 40.25, 20, 57.5, 'D1'], ['4H', 39.75, 23, 58, 'D1'], ['5H', 39.25, 26, 58.5, 'D1'], ['6H', 38.75, 30, 59, 'D1'], ['7H', 38.25, 34, 59.5, 'D1']]) },

  { id: 'titleist-t100', kind: 'iron', brand: 'Titleist', name: 'T100', type: 'Forged, for good ball strikers', model: 'iron7', carved: 't100', usual: true, from: 'https://mediacenter.titleist.com/en-US/251760-titleist-launches-new-t-series-iron-lineup/',
    options: ([['3', 39, 20], ['4', 38.5, 23], ['5', 38, 26], ['6', 37.5, 29], ['7', 37, 33], ['8', 36.5, 37], ['9', 36, 41], ['PW', 35.75, 45], ['W', 35.5, 49]] as const).map(([name, length, loft]) => ({ name, length, loft })) },
  { id: 'srixon-zxi7', kind: 'iron', brand: 'Srixon', name: 'ZXi7', type: 'Forged, for good ball strikers', model: 'iron7', carved: 'zxi7', from: 'https://us.dunlopsports.com/srixon/clubs/irons/zxi7-irons/zxi7-irons/ZXI7IRN.html',
    options: row([['3', 39.25, 20, 60], ['4', 38.75, 22, 60.5], ['5', 38.25, 25, 61], ['6', 37.75, 28, 61.5], ['7', 37.25, 32, 62], ['8', 36.75, 36, 62.5], ['9', 36.25, 41, 63], ['PW', 35.75, 46, 63.5]]) },
  { id: 'tm-p770', kind: 'iron', brand: 'TaylorMade', name: 'P770 (2024)', type: 'Hollow and compact', model: 'iron7', carved: 'p770', shop: true, from: 'https://www.golfgalaxy.com/p/taylormade-2024-p770-irons-24tymmp77025s4pwxirn/24tymmp77025s4pwxirn',
    options: row([['3', 39, 19, 60.5, 'D2'], ['7', 37, 33, 62.5, 'D2'], ['PW', 35.75, 45, 64, 'D3']]) },
  { id: 'ping-blueprint-s', kind: 'iron', brand: 'PING', name: 'Blueprint S', type: 'Thin, for good ball strikers', model: 'shopIronBlade', from: `${PING}irons/blueprint-s`,
    options: row([['3', 39, 19, 59, 'D2'], ['4', 38.5, 22.5, 59.8, 'D2'], ['5', 38, 26, 60.5, 'D2'], ['6', 37.5, 29.5, 61.3, 'D2'], ['7', 37, 33, 62, 'D2'], ['8', 36.5, 37, 62.8, 'D2'], ['9', 36, 41, 63.5, 'D2'], ['PW', 35.5, 45, 64.1, 'D3']]) },
  { id: 'ping-i240', kind: 'iron', brand: 'PING', name: 'i240', type: 'Clean look, some help', model: 'iron7', carved: 'i240', from: `${PING}irons/i240`,
    options: row([['3', 39, 19, 59, 'D1'], ['4', 38.5, 22.5, 59.8, 'D1'], ['5', 38, 26, 60.5, 'D1'], ['6', 37.5, 29.5, 61.3, 'D1'], ['7', 37, 33, 62, 'D1'], ['8', 36.5, 37, 62.8, 'D1'], ['9', 36, 41, 63.5, 'D1.5'], ['PW', 35.5, 45, 64.1, 'D2'], ['UW', 35.5, 50, 64.1, 'D2']]) },
  { id: 'callaway-quantum-ir', kind: 'iron', brand: 'Callaway', name: 'Quantum Max', type: 'Chunky and easy to hit', model: 'shopIronWide', carved: 'quantum-iron', shop: true, from: 'https://www.scheels.com/p/642331-4N487286N2006',
    options: row([['4', 39.125, 19, 60.375], ['5', 38.5, 22, 61], ['6', 37.875, 25, 61.625], ['7', 37.25, 29, 62.25], ['8', 36.625, 33, 62.875], ['9', 36, 37, 63.5], ['PW', 35.75, 42, 63.75], ['AW', 35.5, 47, 64], ['GW', 35.5, 51, 64], ['SW', 35.25, 55, 64]]) },
  { id: 'ping-g440-ir', kind: 'iron', brand: 'PING', name: 'G440', type: 'Chunky and easy to hit', model: 'shopIronWide', from: `${PING}irons/g440`,
    options: row([['4', 39.25, 19, 60.5, 'D0'], ['5', 38.5, 22, 61, 'D0'], ['6', 37.75, 25.5, 61.5, 'D0'], ['7', 37, 29, 62, 'D0'], ['8', 36.5, 33, 62.8, 'D0'], ['9', 36, 37, 63.5, 'D0.5'], ['PW', 35.5, 42, 64.1, 'D2'], ['UW', 35.5, 47, 64.1, 'D2'], ['52°', 35.5, 52, 64.1, 'D2'], ['56°', 35.5, 56, 64.4, 'D3']]) },
  { id: 'callaway-apex-pro', kind: 'iron', brand: 'Callaway', name: 'Apex Pro (2024)', type: 'Clean look, some help', model: 'iron7', from: `${CW}iron-sets/irons-2024-apex-pro.html`,
    options: row([['3', 39, 19, 60], ['4', 38.5, 22, 60.5], ['5', 38, 25, 61], ['6', 37.5, 29, 61.5], ['7', 37, 33, 62], ['8', 36.5, 37, 62.5], ['9', 36, 41, 63], ['PW', 35.75, 45, 63.25], ['AW', 35.5, 50, 63.5]]) },
  { id: 'callaway-elyte-ir', kind: 'iron', brand: 'Callaway', name: 'Elyte', type: 'Chunky and easy to hit', model: 'shopIronWide', from: `${CW}iron-sets/irons-2025-elyte.html`,
    options: row([['4', 39.125, 19, 60.625], ['5', 38.5, 22, 61.25], ['6', 37.875, 25, 61.875], ['7', 37.25, 29, 62.5], ['8', 36.625, 33, 63.125], ['9', 36, 37, 63.75], ['PW', 35.75, 42, 64], ['AW', 35.5, 47, 64], ['GW', 35.5, 51, 64], ['SW', 35.5, 55, 64]]) },

  { id: 'vokey-sm11', kind: 'wedge', brand: 'Titleist', name: 'Vokey SM11', type: 'Six grinds: F, S, M, D, K, T', model: 'wedge56', carved: 'sm11', usual: true, from: 'https://mediacenter.titleist.com/en-US/259072-titleist-introduces-new-vokey-design-sm11-wedges/',
    options: lofts([44, 46, 48, 50, 52, 54, 56, 58, 60], { length: 35.25 }) },
  { id: 'cleveland-rtz2', kind: 'wedge', brand: 'Cleveland', name: 'RTZ 2', type: 'Plain back, mid grind shown', model: 'wedge56', carved: 'rtz2', usual: true, from: 'https://us.dunlopsports.com/cleveland-golf/clubs/wedges/rtz-2/rtz-2-tour-satin-wedge/MRTZ2TS.html',
    options: lofts([46, 48, 50, 52, 54, 56, 58, 60], { length: 35.5, lie: 64, bounce: 'Mid 10°' }) },
  { id: 'ping-s259', kind: 'wedge', brand: 'PING', name: 's259', type: 'Six grinds to pick from', model: 'wedge56', from: `${PING}wedges/s259`,
    options: ([[46, 35.5, 64, 'D2', 'S 12°'], [48, 35.5, 64, 'D2', 'S 12°'], [50, 35.5, 64, 'D2', 'S 12°, W 14°'], [52, 35.5, 64, 'D2', 'S 12°, W 14°'], [54, 35.25, 64.3, 'D3', 'H 10°, S 12°, W 14°'], [56, 35.25, 64.3, 'D3', 'H 10°, S 12°, W 14°'],
      [58, 35, 64.5, 'D4', 'T 6°, B E H 8°, S 10°, W 14°'], [60, 35, 64.5, 'D4', 'T 6°, B E H 8°, S 10°, W 14°'], [62, 35, 64.5, 'D4', 'T 6°']] as const)
      .map(([loft, length, lie, balance, bounce]) => ({ name: `${loft}°`, loft, length, lie, balance, bounce })) },

  { id: 'scotty-newport-2', kind: 'putter', brand: 'Scotty Cameron', name: 'Newport 2', type: 'Blade, medium toe flow', model: 'putter', carved: 'newport2', shop: true, from: 'https://www.golfbox.com.au/clubs/scotty-cameron-super-select-2025-putter-newport-2',
    options: PUTTS.map((length) => ({ name: `${length} in`, loft: 3.5, lie: 70, length })) },
  { id: 'tm-spider-tour-x', kind: 'putter', brand: 'TaylorMade', name: 'Spider Tour X', type: 'Mallet, small slant neck', model: 'putter', carved: 'spider-tour-x', shop: true, from: 'https://fairwayjockey.com/collections/custom-putters/products/taylormade-2026-spider-tour-x-small-slant-custom-putter',
    options: PUTTS.map((length) => ({ name: `${length} in`, loft: 3, lie: 70, length })) },
];

const f = (...list: [string, number, number?][]): Flex[] => list.map(([name, grams, torque]) => ({ name, grams, torque }));
const WOODS: Kind[] = ['driver'];
const IRONS: Kind[] = ['iron', 'wedge'];
const DR = `${PING}drivers/g440-max`, FW = `${PING}fairways/g440-max`, HY = `${PING}hybrids/g440`, IR = `${PING}irons/i240`;

// the shop catalog the putter shafts and grips are weighed in
const WORKS = 'https://store-k9nvqai7wz.mybigcommerce.com/content/PDFs/GW%202nd%20EDITION%202026.pdf';

export const SHAFTS: readonly Shaft[] = [
  { id: 'ns-putter', kinds: ['putter'], brand: 'Nippon', name: 'N.S.PRO Putter', steel: true, color: '#cfd2d6', band: '#cfd2d6', flexes: f(['120', 120], ['140', 140], ['160', 160]), from: 'https://nipponshaft.com/product/putter/putter2023.php' },
  { id: 'tt-straight-putter', kinds: ['putter'], brand: 'True Temper', name: 'Straight Taper', steel: true, color: '#cfd2d6', band: '#cfd2d6', flexes: f(['Standard', 122]), from: WORKS },
  { id: 'ust-all-in-putter', kinds: ['putter'], brand: 'UST', name: 'All-In', steel: false, color: '#17181a', band: '#8d9094', flexes: f(['Standard', 126]), from: WORKS },
  { id: 'ventus-tr-blue-5', kinds: WOODS, brand: 'Fujikura', name: 'Ventus TR Blue 5', steel: false, color: '#123a8c', band: '#0b0c10', launch: 'mid', spin: 'low', flexes: f(['R', 60, 3.6], ['S', 60, 3.4], ['X', 60, 3.4]), from: FUJI },
  { id: 'ventus-tr-blue-6', kinds: WOODS, brand: 'Fujikura', name: 'Ventus TR Blue 6', steel: false, color: '#123a8c', band: '#0b0c10', launch: 'mid', spin: 'low', flexes: f(['R', 68, 3.3], ['S', 69, 3.1], ['X', 69, 2.9], ['TX', 69, 3]), from: FUJI },
  { id: 'ventus-tr-black-6', kinds: WOODS, brand: 'Fujikura', name: 'Ventus TR Black 6', steel: false, color: '#0b0c10', band: '#8b9098', launch: 'low', spin: 'low', flexes: f(['S', 69, 3.1], ['X', 69, 2.9]), from: FUJI },
  { id: 'ventus-tr-red-5', kinds: WOODS, brand: 'Fujikura', name: 'Ventus TR Red 5', steel: false, color: '#9c1420', band: '#0b0c10', launch: 'mid to high', spin: 'mid to low', flexes: f(['R2', 60, 3.8], ['R', 60, 3.6], ['S', 61, 3.4]), from: FUJI },
  { id: 'ventus-tr-red-6', kinds: WOODS, brand: 'Fujikura', name: 'Ventus TR Red 6', steel: false, color: '#9c1420', band: '#0b0c10', launch: 'mid to high', spin: 'mid to low', flexes: f(['R', 69, 3.4], ['S', 69, 3.2], ['X', 69, 3]), from: FUJI },
  { id: 'tensei-1k-black-65', kinds: WOODS, brand: 'Mitsubishi', name: 'Tensei 1K Black 65', steel: false, color: '#0b0c10', band: '#c9ccd1', launch: 'low to mid', flexes: f(['Stiff', 65], ['X-Stiff', 67]), from: DR },
  { id: 'denali-red-50', kinds: WOODS, brand: 'Project X', name: 'Denali Red 50', steel: false, color: '#a01a1f', band: '#e7e2d6', launch: 'high', flexes: f(['5.5', 49], ['6.0', 49]), from: DR },
  { id: 'denali-red-60', kinds: WOODS, brand: 'Project X', name: 'Denali Red 60', steel: false, color: '#a01a1f', band: '#e7e2d6', launch: 'mid to high', flexes: f(['5.5', 56], ['6.0', 56], ['6.5', 58]), from: DR },
  { id: 'alta-cb-blue-50', kinds: WOODS, brand: 'PING', name: 'ALTA CB Blue 50', steel: false, color: '#1b4fa3', band: '#0b0c10', launch: 'mid to high', flexes: f(['Soft regular', 49], ['Regular', 51], ['Stiff', 55]), from: DR },
  { id: 'ping-tour-chrome-65', kinds: WOODS, brand: 'PING', name: 'Tour 2.0 Chrome 65', steel: false, color: '#8d939b', band: '#0b0c10', launch: 'mid', flexes: f(['Regular', 56], ['Stiff', 61], ['X-Stiff', 66]), from: DR },
  { id: 'ping-tour-black-65', kinds: WOODS, brand: 'PING', name: 'Tour 2.0 Black 65', steel: false, color: '#0b0c10', band: '#8d939b', launch: 'low', flexes: f(['Stiff', 60], ['X-Stiff', 66]), from: DR },

  { id: 'alta-cb-blue-65', kinds: ['fairway'], brand: 'PING', name: 'ALTA CB Blue 65', steel: false, color: '#1b4fa3', band: '#0b0c10', flexes: f(['Soft regular', 56], ['Regular', 58], ['Stiff', 62]), from: FW },
  { id: 'ping-tour-chrome-75', kinds: ['fairway'], brand: 'PING', name: 'Tour 2.0 Chrome 75', steel: false, color: '#8d939b', band: '#0b0c10', flexes: f(['Regular', 63], ['Stiff', 65], ['X-Stiff', 69]), from: FW },
  { id: 'tensei-1k-black-75', kinds: ['fairway'], brand: 'Mitsubishi', name: 'Tensei 1K Black 75', steel: false, color: '#0b0c10', band: '#c9ccd1', flexes: f(['Stiff', 68], ['X-Stiff', 72]), from: FW },
  { id: 'denali-red-70-fw', kinds: ['fairway'], brand: 'Project X', name: 'Denali Red 70', steel: false, color: '#a01a1f', band: '#e7e2d6', flexes: f(['6.0', 62], ['6.5', 62]), from: FW },

  { id: 'alta-cb-blue-70', kinds: ['hybrid'], brand: 'PING', name: 'ALTA CB Blue 70', steel: false, color: '#1b4fa3', band: '#0b0c10', flexes: f(['Soft regular', 69], ['Regular', 73], ['Stiff', 76]), from: HY },
  { id: 'ping-tour-chrome-85', kinds: ['hybrid'], brand: 'PING', name: 'Tour 2.0 Chrome 85', steel: false, color: '#8d939b', band: '#0b0c10', flexes: f(['Regular', 73], ['Stiff', 82], ['X-Stiff', 87]), from: HY },
  { id: 'tensei-1k-black-85', kinds: ['hybrid'], brand: 'Mitsubishi', name: 'Tensei 1K Black 85', steel: false, color: '#0b0c10', band: '#c9ccd1', flexes: f(['Stiff', 77], ['X-Stiff', 78]), from: HY },
  { id: 'denali-red-80', kinds: ['hybrid'], brand: 'Project X', name: 'Denali Red 80', steel: false, color: '#a01a1f', band: '#e7e2d6', flexes: f(['6.0', 74], ['6.5', 76]), from: HY },

  { id: 'dg-120', kinds: IRONS, brand: 'True Temper', name: 'Dynamic Gold 120', steel: true, color: '#cfd2d6', band: '#cfd2d6', flexes: f(['S300', 112], ['X100', 114]), from: IR },
  { id: 'dg', kinds: IRONS, brand: 'True Temper', name: 'Dynamic Gold', steel: true, color: '#cfd2d6', band: '#cfd2d6', flexes: f(['S300', 124], ['X100', 124]), from: IR },
  { id: 'dg-mid-100', kinds: IRONS, brand: 'True Temper', name: 'Dynamic Gold Mid 100', steel: true, color: '#cfd2d6', band: '#cfd2d6', flexes: f(['R300', 105], ['S300', 105]), from: IR },
  { id: 'elevate-95', kinds: IRONS, brand: 'True Temper', name: 'Elevate MPH 95', steel: true, color: '#cfd2d6', band: '#cfd2d6', flexes: f(['Regular', 93], ['Stiff', 94]), from: IR },
  { id: 'kbs-tour', kinds: IRONS, brand: 'KBS', name: 'Tour', steel: true, color: '#cfd2d6', band: '#cfd2d6', flexes: f(['Regular', 104], ['Stiff', 114], ['X-Stiff', 124]), from: IR },
  { id: 'modus-105', kinds: IRONS, brand: 'Nippon', name: 'N.S. Pro Modus3 Tour 105', steel: true, color: '#cfd2d6', band: '#cfd2d6', flexes: f(['Regular', 103], ['Stiff', 106], ['X-Stiff', 112]), from: IR },
  { id: 'modus-115', kinds: IRONS, brand: 'Nippon', name: 'N.S. Pro Modus3 Tour 115', steel: true, color: '#cfd2d6', band: '#cfd2d6', flexes: f(['Regular', 108], ['Stiff', 109], ['X-Stiff', 110]), from: IR },
  { id: 'awt-3', kinds: IRONS, brand: 'PING', name: 'AWT 3.0', steel: true, color: '#cfd2d6', band: '#cfd2d6', flexes: f(['Regular', 96], ['Stiff', 102], ['X-Stiff', 114]), from: IR },
  { id: 'recoil-dart', kinds: IRONS, brand: 'UST', name: 'Recoil Dart', steel: false, color: '#17191d', band: '#c8872c', flexes: f(['65 F2', 61], ['75 F3', 72], ['75 F4', 78]), from: IR },
  { id: 'alta-cb-blue-ir', kinds: IRONS, brand: 'PING', name: 'ALTA CB Blue', steel: false, color: '#1b4fa3', band: '#0b0c10', flexes: f(['Soft regular', 65], ['Regular', 72], ['Stiff', 82]), from: IR },
];

const GP = 'https://golfpride.com/';
export const GRIPS: readonly Grip[] = [
  { id: 'gp-tour-velvet', brand: 'Golf Pride', name: 'Tour Velvet', about: 'All rubber', sizes: [{ name: 'Standard', grams: 49.5 }, { name: 'Midsize', grams: 53 }, { name: 'Jumbo', grams: 61 }], from: 'https://za.dunlopsports.com/on/demandware.static/-/Sites-masterCatalog_DunlopSports/default/dwdb029902/pdf/zxi-series/available_custom_grips.pdf' },
  { id: 'gp-tv-plus4', brand: 'Golf Pride', name: 'Tour Velvet Plus4', about: 'Thicker under the lower hand', sizes: [{ name: 'Standard', grams: 52 }, { name: 'Midsize', grams: 65.5 }], from: GP },
  { id: 'gp-mcc-plus4', brand: 'Golf Pride', name: 'MCC Plus4', about: 'Cord on top, rubber below, thicker lower hand', sizes: [{ name: 'Standard', grams: 52 }, { name: 'Midsize', grams: 66 }, { name: 'Jumbo', grams: 82 }], from: 'https://www.scheels.com/p/golf-pride-mcc-plus4-golf-grip/98659-222.html' },
  { id: 'gp-cp2-wrap', brand: 'Golf Pride', name: 'CP2 Wrap', about: 'Soft and tacky', sizes: [{ name: 'Undersize', grams: 45 }, { name: 'Standard', grams: 51.5 }, { name: 'Midsize', grams: 64 }, { name: 'Jumbo', grams: 81 }], from: 'https://www.grips4less.com/collections/build-grips/products/golf-pride-cp2-wrap-standard-grip' },
  { id: 'lamkin-crossline', brand: 'Lamkin', name: 'Crossline', about: 'All rubber', sizes: [{ name: 'Standard', grams: 50 }], from: `${CW}iron-sets/irons-2025-elyte.html` },
  { id: 'ss-tour-2', putter: true, brand: 'SuperStroke', name: 'Zenergy Tour 2.0', about: 'Round and thick', sizes: [{ name: 'Standard', grams: 55 }], from: WORKS },
  { id: 'ss-tour-1', putter: true, brand: 'SuperStroke', name: 'Zenergy Tour 1.0', about: 'Round, thinner', sizes: [{ name: 'Standard', grams: 71 }], from: WORKS },
  { id: 'ss-pistol-1', putter: true, brand: 'SuperStroke', name: 'Zenergy Pistol GT 1.0', about: 'Pistol shape', sizes: [{ name: 'Standard', grams: 83 }], from: WORKS },
  { id: 'ss-pistol-tour', putter: true, brand: 'SuperStroke', name: 'Zenergy Pistol GT Tour', about: 'Pistol shape, slimmer', sizes: [{ name: 'Standard', grams: 69 }], from: WORKS },
  { id: 'ss-lock-1', putter: true, brand: 'SuperStroke', name: 'Pistol Lock 1.0', about: 'Pistol shape, heavy', sizes: [{ name: 'Standard', grams: 103 }], from: WORKS },
];

// just for looks, not every grip is sold in every one of these
export const GRIP_COLORS = [{ name: 'Black', hex: '#1b1c1f' }, { name: 'Grey', hex: '#6d7278' }, { name: 'White', hex: '#e4e2da' }, { name: 'Blue', hex: '#1f4fa8' }, { name: 'Red', hex: '#a8202a' }, { name: 'Green', hex: '#1f6a48' }] as const;
