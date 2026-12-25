// greens that got redone after their course was scanned, by hole number. their slopes are the old green's, so the guide says so.
// only ones i found written up somewhere, there can be others
export const REBUILT: Record<string, { holes: readonly number[]; from: readonly string[] }> = {
  'pebble-beach': {
    holes: [6, 8, 10, 11],
    from: [
      'https://sports.yahoo.com/articles/pebble-beachs-10th-hole-green-160028627.html',
      'https://golftripjunkie.com/news/pebble-beach-golf-links-daring-green-renovation',
      'https://progolfweekly.com/pair-of-iconic-greens-at-pebble-beach-spyglass-being-renovated/',
    ],
  },
};
export const isRebuilt = (course: string | undefined, hole: number) => !!course && !!REBUILT[course]?.holes.includes(hole);
