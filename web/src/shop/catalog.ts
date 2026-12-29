// the workshop's shelves: real heads, shafts and grips with the numbers their makers publish. anything a page didn't say is
// left out here, never filled in. read on 2026-12-24, the page each one came from is in `from`

export type Kind = 'driver' | 'fairway' | 'hybrid' | 'iron' | 'wedge' | 'putter';
export const KINDS: { id: Kind; name: string }[] = [
  { id: 'driver', name: 'Driver' }, { id: 'fairway', name: 'Fairway' }, { id: 'hybrid', name: 'Hybrid' }, { id: 'iron', name: 'Irons' }, { id: 'wedge', name: 'Wedge' }, { id: 'putter', name: 'Putter' },
];

// one loft or one iron of a head. degrees, inches, grams
export type Option = { name: string; loft: number; lie?: number; length: number; grams?: number; cc?: number; balance?: string; bounce?: string };
export type Finish = { name: string; tint: string };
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
  // other finishes it's sold in. the tint goes over the steel's own color
  finishes?: readonly Finish[];
  // true when the numbers are from a shop's page because the maker's wasn't open to me
  shop?: true;
};
export type Flex = { name: string; grams: number; torque?: number };
export type Shaft = { id: string; kinds: Kind[]; brand: string; name: string; steel: boolean; color: string; band: string; launch?: string; spin?: string; flexes: Flex[]; from: string };
export type Grip = { id: string; putter?: true; brand: string; name: string; about: string; sizes: { name: string; grams: number }[]; from: string };

const PING = 'https://ping.com/en-us/clubs/';
const CW = 'https://www.callawaygolf.com/golf-clubs/';
const FUJI = 'https://fujikuragolf.com/woods/ventus-tr';

// black coatings come out near these once they're over the steel
const dark = (name: string, stock: string, tint = '#5b5b5e'): Finish[] => [{ name: stock, tint: '#ffffff' }, { name, tint }];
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
  { id: 'titleist-gts2', kind: 'driver', brand: 'Titleist', name: 'GTS2', type: 'Wider and more forgiving than the GTS3', model: 'driver', carved: 'gts2', usual: true, adjusts: '11 g front, 5 g back, swap them', from: 'https://mediacenter.titleist.com/en-US/265314-titleist-introduces-new-gts-drivers/',
    options: lofts([8, 9, 10, 11], { length: 45.5 }) },
  { id: 'ping-g440-k', kind: 'driver', brand: 'PING', name: 'G440 K', type: 'Biggest and most forgiving', model: 'shopDriverMax', carved: 'g440k', adjusts: 'Loft adjusts 1.5° either way', from: `${PING}drivers/g440-k`,
    options: lofts([9, 10.5, 12], { lie: 58.5, length: 46, grams: 203, cc: 460, balance: 'D3' }) },
  { id: 'callaway-quantum', kind: 'driver', brand: 'Callaway', name: 'Quantum Max', type: 'All round, or set to draw for a slice', model: 'driver', carved: 'quantum-max', adjusts: 'Adjustable hosel, 10 g weight', from: 'https://www.callawaygolf.com/golf-clubs/drivers/spr6081392.html',
    options: lofts([9, 10.5, 12], { lie: 57, length: 45.75, cc: 460 }) },
  { id: 'srixon-zxi-rkt', kind: 'driver', brand: 'Srixon', name: 'ZXi RKT', type: 'All round, heel and toe weights', model: 'driver', carved: 'zxi-rkt', adjusts: '10 g and 4 g weights', from: 'https://us.dunlopsports.com/srixon/clubs/drivers/zxi-rkt-driver/zxi-rkt-driver/MZXIRKTDRV.html',
    options: lofts([9, 10.5], { lie: 59, length: 45.75, cc: 460, balance: 'D3.5' }) },
  { id: 'srixon-zxi-rkt-max', kind: 'driver', brand: 'Srixon', name: 'ZXi RKT Max', type: 'Their most forgiving, weight in the back', model: 'shopDriverMax', carved: 'zxi-rkt-max', adjusts: '14 g weight', from: 'https://us.dunlopsports.com/srixon/clubs/drivers/zxi-rkt-max-driver/zxi-rkt-max-driver/MZXIRKTMAXDRV.html',
    options: lofts([9, 10.5, 12], { lie: 59, length: 45.75, cc: 460, balance: 'D3' }) },
  { id: 'cobra-optm-ls', kind: 'driver', brand: 'Cobra', name: 'OPTM LS', type: 'Low spin, three weights to move', model: 'shopDriverLow', carved: 'optm-ls', lies: '55° to 59°', adjusts: '33 hosel settings', from: 'https://www.cobragolf.com/products/optm-ls-driver',
    options: lofts([9, 10.5], { lie: 57, length: 45.5, cc: 460, balance: 'D4' }) },
  { id: 'mizuno-jpx-one', kind: 'driver', brand: 'Mizuno', name: 'JPX One', type: 'All round, blue face', model: 'driver', carved: 'jpx-one', lies: '59° to 62°', adjusts: 'Loft adjusts 2° either way', from: 'https://mizunogolf.com/us/golf-clubs/jpx-one-series/jpx-one-driver/',
    options: lofts([9, 10.5, 12], { lie: 60.5, length: 45.75, cc: 460 }) },

  { id: 'tm-qi4d-fw', kind: 'fairway', brand: 'TaylorMade', name: 'Qi4D', type: 'All round, one 8 g weight', model: 'wood3', carved: 'qi4d-fairway', lies: '56° to 60.5°', adjusts: '4° sleeve', shop: true, from: 'https://www.golfgalaxy.com/p/taylormade-qi4d-custom-fairway-wood-25tymmq4dfwycstmxspw/25tymmq4dfwycstmxspw',
    options: ([['3 wood', 15, 43.25, 185], ['3 wood HL', 16.5, 43.25, 185], ['5 wood', 18, 42.25, 170], ['7 wood', 21, 41.75, 170]] as const)
      .map(([name, loft, length, cc]) => ({ name, loft, length, cc, balance: 'D3' })) },
  { id: 'callaway-quantum-fw', kind: 'fairway', brand: 'Callaway', name: 'Quantum Max', type: 'All round, stepped sole', model: 'wood3', carved: 'quantum-fairway', adjusts: 'Adjustable hosel on the 3, 3HL and 5', from: 'https://www.callawaygolf.com/golf-clubs/fairway-woods/spr6081825.html',
    options: ([['3 wood', 15, 43.25, 57, 160], ['3 wood HL', 16.5, 43.25, 57, 160], ['5 wood', 18, 42.75, 57.5, 140], ['7 wood', 21, 42.25, 58, 135]] as const)
      .map(([name, loft, length, lie, cc]) => ({ name, loft, length, lie, cc })) },
  { id: 'titleist-gts2-fw', kind: 'fairway', brand: 'Titleist', name: 'GTS2', type: 'Shallow, two weights to swap', model: 'wood3', carved: 'gts2-fairway', usual: true, adjusts: '11 g heel, 5 g toe', from: 'https://mediacenter.titleist.com/en-US/265447-titleist-introduces-new-gts-fairways/',
    options: ([['13.5°', 13.5, 43.25], ['15°', 15, 43.25], ['16.5°', 16.5, 43], ['18°', 18, 42.75], ['21°', 21, 42.25]] as const).map(([name, loft, length]) => ({ name, loft, length })) },

  { id: 'callaway-quantum-hy', kind: 'hybrid', brand: 'Callaway', name: 'Quantum Max', type: 'Replaces a long iron', model: 'hybrid4', carved: 'quantum-hybrid', adjusts: 'Adjustable hosel', from: 'https://www.callawaygolf.com/golf-clubs/hybrids/hybrids-2026-quantum-max.html',
    options: ([['3H', 19, 40.75, 58.75, 105], ['4H', 21, 40.125, 59.375, 106], ['5H', 24, 39.5, 60, 100], ['6H', 27, 38.875, 60.625, 94]] as const)
      .map(([name, loft, length, lie, cc]) => ({ name, loft, length, lie, cc })) },
  { id: 'ping-g440-hy', kind: 'hybrid', brand: 'PING', name: 'G440', type: 'Replaces a long iron', model: 'hybrid4', carved: 'g440-hybrid', adjusts: 'Loft adjusts 1.5° either way', from: `${PING}hybrids/g440`,
    options: row([['2H', 40.75, 17, 57, 'D1'], ['3H', 40.25, 20, 57.5, 'D1'], ['4H', 39.75, 23, 58, 'D1'], ['5H', 39.25, 26, 58.5, 'D1'], ['6H', 38.75, 30, 59, 'D1'], ['7H', 38.25, 34, 59.5, 'D1']]) },
  { id: 'srixon-zxi-rkt-hy', kind: 'hybrid', brand: 'Srixon', name: 'ZXi RKT', type: 'Replaces a long iron', model: 'hybrid4', carved: 'zxi-rkt-hybrid', adjusts: 'Adjustable hosel, 10 g weight', from: 'https://us.dunlopsports.com/srixon/clubs/hybrids/zxi-rkt-hybrid/zxi-rkt-hybrid/MZXIRKTHYB.html',
    options: ([['2H', 17, 41, 58.5, 122], ['3H', 19, 40.5, 59, 120], ['4H', 22, 40, 59.5, 118], ['5H', 25, 39.5, 60, 115], ['6H', 28, 39, 60.5, 113]] as const)
      .map(([name, loft, length, lie, cc]) => ({ name, loft, length, lie, cc, balance: 'D2' })) },

  { id: 'titleist-t100', kind: 'iron', brand: 'Titleist', name: 'T100', type: 'Forged, for good ball strikers', model: 'iron7', carved: 't100', usual: true, finishes: dark('Black Vapor', 'Brushed satin'), from: 'https://mediacenter.titleist.com/en-US/251760-titleist-launches-new-t-series-iron-lineup/',
    options: ([['3', 39, 20], ['4', 38.5, 23], ['5', 38, 26], ['6', 37.5, 29], ['7', 37, 33], ['8', 36.5, 37], ['9', 36, 41], ['PW', 35.75, 45], ['W', 35.5, 49]] as const).map(([name, length, loft]) => ({ name, length, loft })) },
  { id: 'titleist-t150', kind: 'iron', brand: 'Titleist', name: 'T150', type: 'A bit bigger and stronger than the T100', model: 'iron7', carved: 't150', usual: true, finishes: dark('Black Vapor', 'Brushed satin'), from: 'https://mediacenter.titleist.com/en-US/251760-titleist-launches-new-t-series-iron-lineup/',
    options: ([['3', 39, 19], ['4', 38.5, 22], ['5', 38, 25], ['6', 37.5, 28], ['7', 37, 32], ['8', 36.5, 36], ['9', 36, 40], ['PW', 35.75, 44], ['W', 35.5, 48]] as const).map(([name, length, loft]) => ({ name, length, loft })) },
  { id: 'srixon-zxi7', kind: 'iron', brand: 'Srixon', name: 'ZXi7', type: 'Forged, for good ball strikers', model: 'iron7', carved: 'zxi7', from: 'https://us.dunlopsports.com/srixon/clubs/irons/zxi7-irons/zxi7-irons/ZXI7IRN.html',
    options: row([['3', 39.25, 20, 60], ['4', 38.75, 22, 60.5], ['5', 38.25, 25, 61], ['6', 37.75, 28, 61.5], ['7', 37.25, 32, 62], ['8', 36.75, 36, 62.5], ['9', 36.25, 41, 63], ['PW', 35.75, 46, 63.5]]) },
  { id: 'srixon-zxi5', kind: 'iron', brand: 'Srixon', name: 'ZXi5', type: 'Forged, more distance than the ZXi7', model: 'iron7', carved: 'zxi5', from: 'https://us.dunlopsports.com/srixon/clubs/irons/zxi5-irons/zxi5-irons/MZXI5IRN27.html',
    options: row([['3', 39.25, 20, 60, 'D3'], ['4', 38.75, 22, 60.5, 'D3'], ['5', 38.25, 24, 61, 'D3'], ['6', 37.75, 27, 61.5, 'D3'], ['7', 37.25, 31, 62, 'D3'], ['8', 36.75, 35, 62.5, 'D3'], ['9', 36.25, 39, 63, 'D3'], ['PW', 36, 44, 63.5, 'D3'], ['AW', 35.75, 50, 63.5, 'D4'], ['SW', 35.5, 56, 63.5, 'D4']]) },
  { id: 'mizuno-pro-s3', kind: 'iron', brand: 'Mizuno', name: 'Pro S-3', type: 'Forged and compact, a shallow cavity', model: 'iron7', carved: 'mizuno-s3', from: 'https://mizunogolf.com/us/golf-clubs/mp-series/mizuno-pro-s3/',
    options: row([['3', 39.25, 21, 60], ['4', 38.75, 24, 60.5], ['5', 38.25, 27, 61], ['6', 37.75, 30, 61.5], ['7', 37.25, 34, 62], ['8', 36.75, 38, 62.5], ['9', 36.25, 42, 63], ['PW', 35.75, 46, 63.5]]) },
  { id: 'tm-p770', kind: 'iron', brand: 'TaylorMade', name: 'P770 (2024)', type: 'Hollow and compact', model: 'iron7', carved: 'p770', shop: true, from: 'https://www.golfgalaxy.com/p/taylormade-2024-p770-irons-24tymmp77025s4pwxirn/24tymmp77025s4pwxirn',
    options: row([['3', 39, 19, 60.5, 'D2'], ['7', 37, 33, 62.5, 'D2'], ['PW', 35.75, 45, 64, 'D3']]) },
  { id: 'ping-i240', kind: 'iron', brand: 'PING', name: 'i240', type: 'Clean look, some help', model: 'iron7', carved: 'i240', from: `${PING}irons/i240`,
    options: row([['3', 39, 19, 59, 'D1'], ['4', 38.5, 22.5, 59.8, 'D1'], ['5', 38, 26, 60.5, 'D1'], ['6', 37.5, 29.5, 61.3, 'D1'], ['7', 37, 33, 62, 'D1'], ['8', 36.5, 37, 62.8, 'D1'], ['9', 36, 41, 63.5, 'D1.5'], ['PW', 35.5, 45, 64.1, 'D2'], ['UW', 35.5, 50, 64.1, 'D2']]) },
  { id: 'ping-g740', kind: 'iron', brand: 'PING', name: 'G740', type: 'Long, wide and the easiest to launch', model: 'shopIronWide', carved: 'g740', finishes: dark('Midnight', 'Chrome'), from: 'https://ping.com/en-us/golf-clubs/irons/g740-iron',
    options: row([['5', 38.5, 21, 62, 'D0'], ['6', 37.75, 24.5, 62.5, 'D0'], ['7', 37, 28, 63, 'D0'], ['8', 36.5, 32, 63.8, 'D0'], ['9', 36, 36, 64.5, 'D0.5'], ['PW', 35.5, 40, 65, 'D2'], ['UW', 35.5, 45, 65, 'D2']]) },
  { id: 'ping-blueprint-s', kind: 'iron', brand: 'PING', name: 'Blueprint S', type: 'Forged, a little more help than the T', model: 'shopIronBlade', carved: 'blueprint-s', from: 'https://ping.com/en-us/golf-clubs/irons/blueprint-s-iron',
    options: row([['3', 39, 19, 59, 'D2'], ['4', 38.5, 22.5, 59.8, 'D2'], ['5', 38, 26, 60.5, 'D2'], ['6', 37.5, 29.5, 61.3, 'D2'], ['7', 37, 33, 62, 'D2'], ['8', 36.5, 37, 62.8, 'D2'], ['9', 36, 41, 63.5, 'D2'], ['PW', 35.5, 45, 64.1, 'D3']]) },
  { id: 'callaway-quantum-ir', kind: 'iron', brand: 'Callaway', name: 'Quantum Max', type: 'Chunky and easy to hit', model: 'shopIronWide', carved: 'quantum-iron', shop: true, from: 'https://www.scheels.com/p/642331-4N487286N2006',
    options: row([['4', 39.125, 19, 60.375], ['5', 38.5, 22, 61], ['6', 37.875, 25, 61.625], ['7', 37.25, 29, 62.25], ['8', 36.625, 33, 62.875], ['9', 36, 37, 63.5], ['PW', 35.75, 42, 63.75], ['AW', 35.5, 47, 64], ['GW', 35.5, 51, 64], ['SW', 35.25, 55, 64]]) },
  { id: 'ping-blueprint-t', kind: 'iron', brand: 'PING', name: 'Blueprint T', type: 'Small blade, for the best strikers', model: 'shopIronBlade', carved: 'blueprint-t', shop: true, from: 'https://www.golfio.com/products/ping-blueprint-t-iron-set-2024',
    options: row([['3', 38.75, 19, 59, 'D2'], ['7', 36.75, 33, 62], ['PW', 35.5, 45, 64.1, 'D3']]) },
  { id: 'tm-p7cb', kind: 'iron', brand: 'TaylorMade', name: 'P7CB', type: 'Forged, for good ball strikers', model: 'iron7', carved: 'p7cb', shop: true, from: 'https://www.golfgalaxy.com/p/taylormade-p7cb-custom-irons-24tymmp7cb25gphcsspi/24tymmp7cb25gphcsspi',
    options: row([['3', 39, 20, 60.5, 'D3'], ['7', 37, 33, 62.5, 'D3'], ['PW', 35.75, 46, 64, 'D4']]) },
  { id: 'tm-p790', kind: 'iron', brand: 'TaylorMade', name: 'P790 (2025)', type: 'Hollow, clean look, more distance', model: 'iron7', carved: 'p790', shop: true, from: 'https://www.golfgalaxy.com/p/taylormade-p790-custom-irons-24tymmp79025gphcsspi/24tymmp79025gphcsspi',
    options: row([['4', 38.5, 20, 61], ['5', 38, 23, 61.5], ['6', 37.5, 26.5, 62], ['7', 37, 30, 62.5]]) },

  { id: 'vokey-sm11', kind: 'wedge', brand: 'Titleist', name: 'Vokey SM11', type: 'Six grinds: F, S, M, D, K, T', model: 'wedge56', carved: 'sm11', usual: true, finishes: [...dark('Jet Black', 'Tour Chrome'), { name: 'Nickel', tint: '#d8c9b0' }], from: 'https://mediacenter.titleist.com/en-US/259072-titleist-introduces-new-vokey-design-sm11-wedges/',
    options: lofts([44, 46, 48, 50, 52, 54, 56, 58, 60], { length: 35.25 }) },
  { id: 'cleveland-rtz2', kind: 'wedge', brand: 'Cleveland', name: 'RTZ 2', type: 'Plain back, mid grind shown', model: 'wedge56', carved: 'rtz2', usual: true, finishes: dark('Black Satin', 'Tour Satin'), from: 'https://us.dunlopsports.com/cleveland-golf/clubs/wedges/rtz-2/rtz-2-tour-satin-wedge/MRTZ2TS.html',
    options: lofts([46, 48, 50, 52, 54, 56, 58, 60], { length: 35.5, lie: 64, bounce: 'Mid 10°' }) },
  { id: 'tm-mg5', kind: 'wedge', brand: 'TaylorMade', name: 'MG5', type: 'Six grinds: SB, SC, SX, HB, LB, TW', model: 'wedge56', carved: 'mg5', usual: true, shop: true, finishes: dark('Charcoal', 'Satin Chrome', '#86868a'), from: 'https://www.globalgolf.com/golf-clubs/1087426-taylormade-mg5-chrome-sx-wedge/',
    options: lofts([46, 48, 50, 52, 54, 56, 58, 60], { length: 35.25, lie: 64 }) },
  { id: 'ping-s259', kind: 'wedge', brand: 'PING', name: 's259', type: 'Six grinds: S, W, E, H, T, B', model: 'wedge56', carved: 's259', finishes: dark('Midnight', 'Chrome'), from: 'https://ping.com/en-us/golf-clubs/wedges/s259-wedge',
    options: ([[46, 35.5, 64, '12°'], [48, 35.5, 64, '12°'], [50, 35.5, 64, '12° or 14°'], [52, 35.5, 64, '12° or 14°'], [54, 35.25, 64.3, '10°, 12° or 14°'], [56, 35.25, 64.3, '10°, 12° or 14°'], [58, 35, 64.5, '6°, 8°, 10° or 14°'], [60, 35, 64.5, '6°, 8°, 10° or 14°'], [62, 35, 64.5, '6°']] as const).map(([loft, length, lie, bounce]) => ({ name: `${loft}°`, loft, length, lie, bounce })) },
  { id: 'mizuno-pro-t3', kind: 'wedge', brand: 'Mizuno', name: 'Pro T-3', type: 'Forged, a shallow cavity for more help', model: 'wedge56', carved: 'mizuno-t3', finishes: dark('Black Ion', 'White Satin'), from: 'https://mizunogolf.com/us/golf-clubs/mp-series/mizuno-pro-t3/',
    options: ([[46, 35.75, 63.5, 'S 8°'], [48, 35.75, 63.5, 'S 10°'], [50, 35.5, 64, 'S 8°'], [52, 35.5, 64, 'S 10°'], [54, 35.25, 64, 'M 8° or S 12°'], [56, 35.25, 64, 'C 6° or M 10°'], [58, 35.25, 64, 'C 8° or M 12°'], [60, 35.25, 64, 'C 10°']] as const)
      .map(([loft, length, lie, bounce]) => ({ name: `${loft}°`, loft, length, lie, bounce })) },

  { id: 'scotty-newport-2', kind: 'putter', brand: 'Scotty Cameron', name: 'Newport 2', type: 'Blade, medium toe flow', model: 'putter', carved: 'newport2', shop: true, from: 'https://www.golfbox.com.au/clubs/scotty-cameron-super-select-2025-putter-newport-2',
    options: PUTTS.map((length) => ({ name: `${length} in`, loft: 3.5, lie: 70, length })) },
  { id: 'ping-pld-anser', kind: 'putter', brand: 'PING', name: 'PLD Milled Anser', type: 'Blade, for a slight arc', model: 'putter', carved: 'pld-anser', adjusts: '350 g head', from: 'https://ping.com/en-us/golf-clubs/putters/pld/milled/pld-milled-anser-putter',
    options: [{ name: '35 in', loft: 3, lie: 70, length: 35, grams: 350 }] },
  { id: 'tm-spider-tour-x', kind: 'putter', brand: 'TaylorMade', name: 'Spider Tour X', type: 'Mallet, small slant neck', model: 'putter', carved: 'spider-tour-x', shop: true, from: 'https://fairwayjockey.com/collections/custom-putters/products/taylormade-2026-spider-tour-x-small-slant-custom-putter',
    options: PUTTS.map((length) => ({ name: `${length} in`, loft: 3, lie: 70, length })) },
  { id: 'lab-df3', kind: 'putter', brand: 'L.A.B. Golf', name: 'DF3', type: 'Round mallet, shaft in the middle', model: 'putter', carved: 'df3', from: 'https://labgolf.com/shop/putters/df3-stock/',
    options: [34, 35].map((length) => ({ name: `${length} in`, loft: 3, lie: 69, length })) },
];

const f = (...list: [string, number, number?][]): Flex[] => list.map(([name, grams, torque]) => ({ name, grams, torque }));
const WOODS: Kind[] = ['driver'];
const IRONS: Kind[] = ['iron', 'wedge'];
const DR = `${PING}drivers/g440-max`, FW = `${PING}fairways/g440-max`, HY = `${PING}hybrids/g440`, IR = `${PING}irons/i240`;

const SPECS = 'https://fujikuragolf.com/shaft-specs/';
// the shop catalog the putter shafts and most grips are weighed in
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
  { id: 'ventus-black-6', kinds: WOODS, brand: 'Fujikura', name: 'Ventus Black 6', steel: false, color: '#0b0c10', band: '#c9ccd1', launch: 'low', spin: 'low', flexes: f(['S', 66, 3.2], ['X', 66.5, 3]), from: SPECS },
  { id: 'ventus-blue-6', kinds: WOODS, brand: 'Fujikura', name: 'Ventus Blue 6', steel: false, color: '#15479f', band: '#c9ccd1', launch: 'mid', spin: 'low', flexes: f(['R', 65, 3.4], ['S', 65.5, 3.3], ['X', 66, 3.1], ['TX', 66.5, 3.1]), from: SPECS },
  { id: 'ventus-red-5', kinds: WOODS, brand: 'Fujikura', name: 'Ventus Red 5', steel: false, color: '#a5161f', band: '#c9ccd1', launch: 'mid to high', spin: 'mid', flexes: f(['R2', 59, 3.8], ['R', 59.5, 3.6], ['S', 59.5, 3.4]), from: SPECS },
  { id: 'tensei-1k-white-65', kinds: WOODS, brand: 'Mitsubishi', name: 'Tensei 1K White 65', steel: false, color: '#e9e9e6', band: '#17181a', launch: 'low', flexes: f(['S', 66, 3.6], ['X', 70, 3.5], ['TX', 71, 3.4]), from: 'https://mitsubishigolf.com/cdn/shop/files/MCA-MCA_SellSheet_TENSEI_1K_White_2026_-v1.1.pdf' },
  { id: 'tensei-1k-blue-65', kinds: WOODS, brand: 'Mitsubishi', name: 'Tensei 1K Blue 65', steel: false, color: '#1c55b0', band: '#17181a', flexes: f(['R', 66, 4.4], ['S', 67, 3.9], ['X', 69, 3.7], ['TX', 70, 3.6]), from: 'https://mitsubishigolf.com/cdn/shop/files/MCA-MCA_SellSheet_TENSEI_1K_Blue_2026_-v1.1.pdf' },
  { id: 'denali-frost-blue', kinds: WOODS, brand: 'Project X', name: 'Denali Frost Blue', steel: false, color: '#4f86bd', band: '#e7e9ec', launch: 'mid', flexes: f(['5.0', 57, 5.4], ['5.5', 57, 5.1], ['6.0', 58, 5]), from: WORKS },
  { id: 'denali-frost-black', kinds: WOODS, brand: 'Project X', name: 'Denali Frost Black', steel: false, color: '#2a2d31', band: '#e7e9ec', launch: 'low', flexes: f(['6.0', 66, 3.6], ['6.5', 67, 3.5]), from: WORKS },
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
  { id: 'ventus-blue-7', kinds: ['fairway'], brand: 'Fujikura', name: 'Ventus Blue 7', steel: false, color: '#15479f', band: '#c9ccd1', launch: 'mid', spin: 'low', flexes: f(['S', 75.5, 3], ['X', 76, 2.9], ['TX', 77, 2.9]), from: SPECS },
  { id: 'ventus-black-7', kinds: ['fairway'], brand: 'Fujikura', name: 'Ventus Black 7', steel: false, color: '#0b0c10', band: '#c9ccd1', launch: 'low', spin: 'low', flexes: f(['S', 75, 3], ['X', 75.5, 2.9]), from: SPECS },
  { id: 'tensei-1k-white-75', kinds: ['fairway'], brand: 'Mitsubishi', name: 'Tensei 1K White 75', steel: false, color: '#e9e9e6', band: '#17181a', launch: 'low', flexes: f(['S', 75, 3.2], ['X', 78, 3.1], ['TX', 79, 2.9]), from: 'https://mitsubishigolf.com/cdn/shop/files/MCA-MCA_SellSheet_TENSEI_1K_White_2026_-v1.1.pdf' },

  { id: 'alta-cb-blue-70', kinds: ['hybrid'], brand: 'PING', name: 'ALTA CB Blue 70', steel: false, color: '#1b4fa3', band: '#0b0c10', flexes: f(['Soft regular', 69], ['Regular', 73], ['Stiff', 76]), from: HY },
  { id: 'ping-tour-chrome-85', kinds: ['hybrid'], brand: 'PING', name: 'Tour 2.0 Chrome 85', steel: false, color: '#8d939b', band: '#0b0c10', flexes: f(['Regular', 73], ['Stiff', 82], ['X-Stiff', 87]), from: HY },
  { id: 'tensei-1k-black-85', kinds: ['hybrid'], brand: 'Mitsubishi', name: 'Tensei 1K Black 85', steel: false, color: '#0b0c10', band: '#c9ccd1', flexes: f(['Stiff', 77], ['X-Stiff', 78]), from: HY },
  { id: 'denali-red-80', kinds: ['hybrid'], brand: 'Project X', name: 'Denali Red 80', steel: false, color: '#a01a1f', band: '#e7e2d6', flexes: f(['6.0', 74], ['6.5', 76]), from: HY },
  { id: 'ventus-blue-hb-7', kinds: ['hybrid'], brand: 'Fujikura', name: 'Ventus Blue HB 7', steel: false, color: '#15479f', band: '#c9ccd1', launch: 'mid', flexes: f(['R', 74, 2.8], ['S', 75, 2.6]), from: SPECS },
  { id: 'ventus-blue-hb-8', kinds: ['hybrid'], brand: 'Fujikura', name: 'Ventus Blue HB 8', steel: false, color: '#15479f', band: '#c9ccd1', launch: 'mid', spin: 'low', flexes: f(['S', 86, 2.4], ['X', 86, 2.2]), from: SPECS },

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
  { id: 'steelfiber-80', kinds: IRONS, brand: 'Aerotech', name: 'SteelFiber 80', steel: false, color: '#2b2d31', band: '#c9ccd1', launch: 'mid', flexes: f(['Regular', 85], ['Stiff', 85]), from: WORKS },
  { id: 'steelfiber-95', kinds: IRONS, brand: 'Aerotech', name: 'SteelFiber 95', steel: false, color: '#2b2d31', band: '#c9ccd1', launch: 'low to mid', flexes: f(['Regular', 95], ['Stiff', 95]), from: WORKS },
  { id: 'axiom-75', kinds: IRONS, brand: 'Fujikura', name: 'Axiom 75', steel: false, color: '#101114', band: '#b98a3c', launch: 'mid', spin: 'mid', flexes: f(['R2', 75], ['R', 78], ['S', 78]), from: SPECS },
  { id: 'axiom-105', kinds: IRONS, brand: 'Fujikura', name: 'Axiom 105', steel: false, color: '#101114', band: '#b98a3c', launch: 'low to mid', spin: 'low to mid', flexes: f(['S', 105], ['X', 105]), from: SPECS },
];

const GP = 'https://golfpride.com/';
export const GRIPS: readonly Grip[] = [
  { id: 'gp-tour-velvet', brand: 'Golf Pride', name: 'Tour Velvet', about: 'All rubber', sizes: [{ name: 'Standard', grams: 49.5 }, { name: 'Midsize', grams: 53 }, { name: 'Jumbo', grams: 61 }], from: 'https://za.dunlopsports.com/on/demandware.static/-/Sites-masterCatalog_DunlopSports/default/dwdb029902/pdf/zxi-series/available_custom_grips.pdf' },
  { id: 'gp-tv-plus4', brand: 'Golf Pride', name: 'Tour Velvet Plus4', about: 'Thicker under the lower hand', sizes: [{ name: 'Standard', grams: 52 }, { name: 'Midsize', grams: 65.5 }], from: GP },
  { id: 'gp-mcc-plus4', brand: 'Golf Pride', name: 'MCC Plus4', about: 'Cord on top, rubber below, thicker lower hand', sizes: [{ name: 'Standard', grams: 52 }, { name: 'Midsize', grams: 66 }, { name: 'Jumbo', grams: 82 }], from: 'https://www.scheels.com/p/golf-pride-mcc-plus4-golf-grip/98659-222.html' },
  { id: 'gp-cp2-wrap', brand: 'Golf Pride', name: 'CP2 Wrap', about: 'Soft and tacky', sizes: [{ name: 'Undersize', grams: 45 }, { name: 'Standard', grams: 51.5 }, { name: 'Midsize', grams: 64 }, { name: 'Jumbo', grams: 81 }], from: 'https://www.grips4less.com/collections/build-grips/products/golf-pride-cp2-wrap-standard-grip' },
  { id: 'lamkin-crossline', brand: 'Lamkin', name: 'Crossline', about: 'All rubber', sizes: [{ name: 'Standard', grams: 50 }], from: `${CW}iron-sets/irons-2025-elyte.html` },
  { id: 'gp-mcc-align', brand: 'Golf Pride', name: 'MCC ALIGN', about: 'Cord on top, a raised ridge down the back', sizes: [{ name: 'Standard', grams: 51 }, { name: 'Midsize', grams: 62 }], from: WORKS },
  { id: 'gp-z-cord', brand: 'Golf Pride', name: 'Z-Grip Cord', about: 'Full cord, deep pattern', sizes: [{ name: 'Standard', grams: 50.5 }, { name: 'Midsize', grams: 57.5 }], from: WORKS },
  { id: 'gp-cp2-pro', brand: 'Golf Pride', name: 'CP2 Pro', about: 'Soft, with a smaller taper', sizes: [{ name: 'Undersize', grams: 45 }, { name: 'Standard', grams: 52 }, { name: 'Midsize', grams: 64 }, { name: 'Jumbo', grams: 78 }], from: WORKS },
  { id: 'ss-crossline-2', brand: 'SuperStroke', name: 'Crossline 2.0', about: 'The old Lamkin pattern, all rubber', sizes: [{ name: 'Undersize', grams: 47.5 }, { name: 'Standard', grams: 49.5 }, { name: 'Midsize', grams: 64 }, { name: 'Jumbo', grams: 81 }], from: WORKS },
  { id: 'ss-revl-player', brand: 'SuperStroke', name: 'REVL Player', about: 'All rubber, X shaped texture', sizes: [{ name: 'Undersize', grams: 47.5 }, { name: 'Standard', grams: 49.5 }, { name: 'Midsize', grams: 53 }], from: WORKS },
  { id: 'winn-dri-tac', brand: 'Winn', name: 'Dri-Tac', about: 'Soft and tacky in the rain', sizes: [{ name: 'Standard', grams: 48 }], from: WORKS },
  { id: 'ss-tour-2', putter: true, brand: 'SuperStroke', name: 'Zenergy Tour 2.0', about: 'Round and thick', sizes: [{ name: 'Standard', grams: 55 }], from: WORKS },
  { id: 'ss-tour-1', putter: true, brand: 'SuperStroke', name: 'Zenergy Tour 1.0', about: 'Round, thinner', sizes: [{ name: 'Standard', grams: 71 }], from: WORKS },
  { id: 'ss-pistol-1', putter: true, brand: 'SuperStroke', name: 'Zenergy Pistol GT 1.0', about: 'Pistol shape', sizes: [{ name: 'Standard', grams: 83 }], from: WORKS },
  { id: 'ss-pistol-tour', putter: true, brand: 'SuperStroke', name: 'Zenergy Pistol GT Tour', about: 'Pistol shape, slimmer', sizes: [{ name: 'Standard', grams: 69 }], from: WORKS },
  { id: 'ss-lock-1', putter: true, brand: 'SuperStroke', name: 'Pistol Lock 1.0', about: 'Pistol shape, heavy', sizes: [{ name: 'Standard', grams: 103 }], from: WORKS },
];

// just for looks, not every grip is sold in every one of these
export const GRIP_COLORS = [{ name: 'Black', hex: '#1b1c1f' }, { name: 'Grey', hex: '#6d7278' }, { name: 'White', hex: '#e4e2da' }, { name: 'Blue', hex: '#1f4fa8' }, { name: 'Red', hex: '#a8202a' }, { name: 'Green', hex: '#1f6a48' }] as const;
// the little collar over the hosel. shops sell them in any color
export const FERRULES = [{ name: 'Black', hex: '#060607' }, { name: 'White', hex: '#dcdad2' }, { name: 'Red', hex: '#a8202a' }, { name: 'Blue', hex: '#1f4fa8' }, { name: 'Green', hex: '#1f6a48' }, { name: 'Gold', hex: '#a9853a' }];
