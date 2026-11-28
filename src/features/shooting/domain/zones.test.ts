import { isShotZone, SHOT_ZONES, summarizeByZone, type ZonedShot } from './zones';

const shot = (result: ZonedShot['result'], zone: ZonedShot['zone'] = null): ZonedShot => ({
  result,
  zone,
});

describe('isShotZone', () => {
  it('accepts every zone and nothing else', () => {
    for (const zone of SHOT_ZONES) expect(isShotZone(zone)).toBe(true);
    expect(isShotZone('baseline')).toBe(false);
    expect(isShotZone(null)).toBe(false);
    expect(isShotZone(3)).toBe(false);
  });
});

describe('summarizeByZone', () => {
  it('is empty with no shots, and with shots that have no zone', () => {
    expect(summarizeByZone([])).toEqual([]);
    expect(summarizeByZone([shot('made'), shot('missed')])).toEqual([]);
  });

  it('counts made, missed and FG% per zone', () => {
    expect(
      summarizeByZone([
        shot('made', 'paint'),
        shot('missed', 'paint'),
        shot('made', 'paint'),
        shot('missed', 'corner_three'),
      ]),
    ).toEqual([
      { zone: 'paint', made: 2, missed: 1, attempts: 3, fgPercentage: (2 / 3) * 100 },
      { zone: 'corner_three', made: 0, missed: 1, attempts: 1, fgPercentage: 0 },
    ]);
  });

  it('lists zones in the fixed order, whatever order they were shot in', () => {
    const zones = summarizeByZone([
      shot('made', 'top_three'),
      shot('made', 'free_throw'),
      shot('made', 'wing_three'),
      shot('made', 'paint'),
      shot('made', 'mid_range'),
      shot('made', 'corner_three'),
    ]).map((z) => z.zone);
    expect(zones).toEqual([...SHOT_ZONES]);
  });

  it('leaves out uncertain shots, and a zone that has only uncertain ones', () => {
    expect(
      summarizeByZone([
        shot('uncertain', 'paint'),
        shot('made', 'mid_range'),
        shot('uncertain', 'mid_range'),
      ]),
    ).toEqual([{ zone: 'mid_range', made: 1, missed: 0, attempts: 1, fgPercentage: 100 }]);
  });

  it('adds a last "no zone" entry when zoned and zone-less shots are mixed', () => {
    const stats = summarizeByZone([
      shot('made'),
      shot('missed', 'paint'),
      shot('missed'),
      shot('uncertain'),
    ]);
    expect(stats).toEqual([
      { zone: 'paint', made: 0, missed: 1, attempts: 1, fgPercentage: 0 },
      { zone: null, made: 1, missed: 1, attempts: 2, fgPercentage: 50 },
    ]);
  });

  it('has no "no zone" entry when the zone-less shots are all uncertain', () => {
    expect(summarizeByZone([shot('uncertain'), shot('made', 'paint')]).map((z) => z.zone)).toEqual([
      'paint',
    ]);
  });
});
