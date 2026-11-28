import {
  adjustRest,
  clampRest,
  DEFAULT_REST_S,
  formatRestClock,
  MAX_REST_S,
  MIN_REST_S,
  remainingSeconds,
  REST_PRESETS_S,
  restEndsAt,
  shiftEndsAt,
} from './restTimer';

const T0 = Date.UTC(2026, 10, 28, 10, 0, 0);

describe('rest presets', () => {
  it('offers 30, 60, 90 and 120 seconds and defaults to 60', () => {
    expect(REST_PRESETS_S).toEqual([30, 60, 90, 120]);
    expect(DEFAULT_REST_S).toBe(60);
  });
  it('keeps every preset within the limits', () => {
    for (const p of REST_PRESETS_S) expect(clampRest(p)).toBe(p);
  });
});

describe('clampRest', () => {
  it.each([
    [0, MIN_REST_S],
    [-30, MIN_REST_S],
    [14, MIN_REST_S],
    [15, 15],
    [600, 600],
    [601, MAX_REST_S],
    [10_000, MAX_REST_S],
    [44.6, 45],
  ])('%p becomes %p', (input, expected) => expect(clampRest(input)).toBe(expected));
  it('falls back to the default for a non-number', () => {
    expect(clampRest(Number.NaN)).toBe(DEFAULT_REST_S);
    expect(clampRest(Number.POSITIVE_INFINITY)).toBe(DEFAULT_REST_S);
  });
});

describe('adjustRest', () => {
  it('adds and removes 15 seconds', () => {
    expect(adjustRest(60, 15)).toBe(75);
    expect(adjustRest(60, -15)).toBe(45);
  });
  it('stops at 15 seconds and at 10 minutes', () => {
    expect(adjustRest(15, -15)).toBe(15);
    expect(adjustRest(20, -15)).toBe(15);
    expect(adjustRest(600, 15)).toBe(600);
    expect(adjustRest(590, 15)).toBe(600);
  });
});

describe('restEndsAt', () => {
  it('ends the rest its length after the start', () => {
    expect(restEndsAt(T0, 90)).toBe(T0 + 90_000);
  });
  it('clamps the length', () => {
    expect(restEndsAt(T0, 5)).toBe(T0 + 15_000);
    expect(restEndsAt(T0, 9999)).toBe(T0 + 600_000);
  });
});

describe('remainingSeconds', () => {
  const endsAt = T0 + 60_000;
  it('is the full length at the start', () => expect(remainingSeconds(endsAt, T0)).toBe(60));
  it('rounds up a part of a second', () => {
    expect(remainingSeconds(endsAt, T0 + 1)).toBe(60);
    expect(remainingSeconds(endsAt, T0 + 999)).toBe(60);
    expect(remainingSeconds(endsAt, T0 + 1000)).toBe(59);
    expect(remainingSeconds(endsAt, T0 + 59_001)).toBe(1);
  });
  it('is 0 at the end and after it', () => {
    expect(remainingSeconds(endsAt, endsAt)).toBe(0);
    expect(remainingSeconds(endsAt, endsAt + 5 * 60_000)).toBe(0);
  });
  it('depends only on the clock, so a long gap (app in the background) is counted', () => {
    expect(remainingSeconds(endsAt, T0 + 45_000)).toBe(15);
  });
});

describe('shiftEndsAt', () => {
  const endsAt = T0 + 60_000;
  it('adds or removes time from what is left', () => {
    expect(remainingSeconds(shiftEndsAt(endsAt, T0 + 10_000, 15), T0 + 10_000)).toBe(65);
    expect(remainingSeconds(shiftEndsAt(endsAt, T0 + 10_000, -15), T0 + 10_000)).toBe(35);
  });
  it('never goes below now: removing more than is left ends the rest', () => {
    const now = T0 + 50_000;
    expect(shiftEndsAt(endsAt, now, -15)).toBe(now);
    expect(remainingSeconds(shiftEndsAt(endsAt, now, -15), now)).toBe(0);
  });
  it('never leaves more than the longest rest', () => {
    const long = T0 + 595_000;
    expect(remainingSeconds(shiftEndsAt(long, T0, 15), T0)).toBe(MAX_REST_S);
  });
  it('treats an end already passed as nothing left', () => {
    expect(remainingSeconds(shiftEndsAt(T0, T0 + 30_000, 15), T0 + 30_000)).toBe(15);
  });
});

describe('formatRestClock', () => {
  it.each([
    [0, '00:00'],
    [5, '00:05'],
    [45, '00:45'],
    [60, '01:00'],
    [90, '01:30'],
    [599, '09:59'],
    [600, '10:00'],
    [-3, '00:00'],
    [59.6, '01:00'],
  ])('%p seconds is %p', (input, expected) => expect(formatRestClock(input)).toBe(expected));
});
