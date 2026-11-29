// Your impact: totals across every feature set, how your mood changes over
// time, plus export, import and the validation that keeps an imported file
// from breaking anything.

import { GOALS } from './data/goals.js';
import { currentStreak, lastNDays, longestStreak } from './dates.js';
import { LIMITS, SCHEMA_VERSION, countEntries, normalizeData } from './store.js';
import { moodFor } from './wellbeing.js';
import { goalsTouched, isOwnPledge, pledgeKey } from './world.js';

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const APP_ID = 'heal';

const COLLECTIONS = ['checkins', 'gratitude', 'kindness', 'pledges'];

// To one decimal place, or null when there's nothing to average.
function averageMood(checkins) {
  if (!checkins.length) return null;
  const total = checkins.reduce((sum, checkin) => sum + checkin.mood, 0);
  return Math.round((total / checkins.length) * 10) / 10;
}

export function summarize(data, today) {
  const week = lastNDays(7, today);
  const weekStart = week[0];
  const inWeek = (date) => date >= weekStart && date <= today;
  const weekCheckins = data.checkins.filter((checkin) => inWeek(checkin.date));
  const checkinDates = data.checkins.map((checkin) => checkin.date);
  const kindnessDates = data.kindness.map((act) => act.date);

  return {
    checkins: {
      total: data.checkins.length,
      week: weekCheckins.length,
      averageMood: averageMood(weekCheckins),
      streak: currentStreak(checkinDates, today),
      longest: longestStreak(checkinDates),
    },
    gratitude: {
      total: data.gratitude.length,
      week: data.gratitude.filter((entry) => inWeek(entry.date)).length,
    },
    kindness: {
      total: data.kindness.length,
      week: data.kindness.filter((act) => inWeek(act.date)).length,
      streak: currentStreak(kindnessDates, today),
      longest: longestStreak(kindnessDates),
    },
    pledges: {
      active: data.pledges.filter((pledge) => !pledge.doneAt).length,
      done: data.pledges.filter((pledge) => pledge.doneAt).length,
      goals: goalsTouched(data).size,
    },
    days: week.map((date) => ({
      date,
      mood: data.checkins.find((checkin) => checkin.date === date)?.mood ?? null,
      gratitude: data.gratitude.filter((entry) => entry.date === date).length,
      kindness: data.kindness.filter((act) => act.date === date).length,
    })),
  };
}

export function hasAnyData(data) {
  return countEntries(data) > 0;
}

export const TREND_DAYS = 30;
// With fewer days than this on either side, a difference is mostly chance.
export const MIN_COMPARE_DAYS = 3;

// Your mood on each of the last `count` days, oldest first, with null for the
// days you didn't check in.
export function moodTrend(data, today, count = TREND_DAYS) {
  const moods = new Map(data.checkins.map((checkin) => [checkin.date, checkin.mood]));
  const days = lastNDays(count, today).map((date) => ({ date, mood: moods.get(date) ?? null }));
  const checkins = days.filter((day) => day.mood !== null);
  return { days, checkins: checkins.length, averageMood: averageMood(checkins) };
}

function compareMoods(checkins, dates) {
  const on = checkins.filter((checkin) => dates.has(checkin.date));
  const other = checkins.filter((checkin) => !dates.has(checkin.date));
  if (on.length < MIN_COMPARE_DAYS || other.length < MIN_COMPARE_DAYS) return null;
  return {
    on: { days: on.length, averageMood: averageMood(on) },
    other: { days: other.length, averageMood: averageMood(other) },
  };
}

// Your average mood on the days you did something kind or noted a good thing,
// and on the other days you checked in. Each is null until there are enough
// days on both sides to compare.
export function moodComparisons(data) {
  return {
    kindness: compareMoods(data.checkins, new Set(data.kindness.map((act) => act.date))),
    gratitude: compareMoods(data.checkins, new Set(data.gratitude.map((entry) => entry.date))),
  };
}

export function exportPayload(data, now = new Date()) {
  return { app: APP_ID, version: SCHEMA_VERSION, exportedAt: now.toISOString(), data: normalizeData(data) };
}

export function exportFilename(today) {
  return `heal-data-${today}.json`;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function rawCount(source) {
  return COLLECTIONS.reduce((total, name) => total + (Array.isArray(source[name]) ? source[name].length : 0), 0);
}

// Accepts a file made by "Export my data". Returns { ok: true, data, skipped }
// or { ok: false, error } with a message that can be shown as it is.
export function parseImport(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't valid JSON, so it can't be a Heal export." };
  }
  if (!isRecord(parsed) || parsed.app !== APP_ID || !isRecord(parsed.data)) {
    return { ok: false, error: "That file isn't a Heal export." };
  }
  const version = parsed.version ?? parsed.data.version;
  if (!Number.isInteger(version) || version < 1) {
    return { ok: false, error: "That file isn't a Heal export." };
  }
  if (version > SCHEMA_VERSION) {
    return { ok: false, error: 'That file comes from a newer version of Heal. Please reload Heal and try again.' };
  }
  const data = normalizeData(parsed.data);
  return { ok: true, data, skipped: Math.max(0, rawCount(parsed.data) - countEntries(data)) };
}

// Entries from `incoming` that `existing` doesn't already have, by id or by
// what they record.
function newEntries(existing, incoming, keyOf) {
  const ids = new Set(existing.map((item) => item.id));
  const keys = new Set(existing.map(keyOf));
  return incoming.filter((item) => !ids.has(item.id) && !keys.has(keyOf(item)));
}

// Pairs each pledge from `incoming` with one of `mine` for the same action or,
// for a pledge in your own words, one for the same goal that says the same
// thing, just as adding it by hand would. A paired pledge counts as done if
// either copy was done; the rest are new. Each of `incoming` pairs with one of
// `mine` at most, so markedDone never counts the same entry twice.
function mergePledges(mine, incoming) {
  const byAction = new Map(mine.map((pledge) => [pledge.actionId, pledge]));
  const byText = new Map();
  for (const pledge of mine) {
    const key = pledgeKey(pledge.goal, pledge.text);
    if (!byText.has(key)) byText.set(key, pledge);
  }
  const merged = new Map();
  const newPledges = [];
  let markedDone = 0;
  for (const theirs of incoming) {
    const match = byAction.get(theirs.actionId) ?? (isOwnPledge(theirs) ? byText.get(pledgeKey(theirs.goal, theirs.text)) : undefined);
    if (!match) {
      newPledges.push(theirs);
      continue;
    }
    const pledge = merged.get(match) ?? match;
    if (!pledge.doneAt && theirs.doneAt) markedDone += 1;
    // The earlier start keeps a done date from either copy valid.
    const createdAt = theirs.createdAt < pledge.createdAt ? theirs.createdAt : pledge.createdAt;
    merged.set(match, { ...pledge, createdAt, doneAt: pledge.doneAt ?? theirs.doneAt });
  }
  return { pledges: mine.map((pledge) => merged.get(pledge) ?? pledge), newPledges, markedDone };
}

// Combines data from two browsers. Everything in `current` is kept and what's
// new in `incoming` is added. Where both have a check-in for the same day, the
// one in `current` wins; the same pledge is kept once, and counts as done if
// it was done in either. Also returns how many entries from `incoming` were
// added, marked a pledge done, were already here, were check-ins left out
// because `current` has a different one for that day, or were left out to
// stay within Heal's limits (such as three good things a day). Together they
// count every entry in `incoming`.
export function mergeData(current, incoming) {
  const base = normalizeData(current);
  const extra = normalizeData(incoming);
  const myCheckins = new Map(base.checkins.map((checkin) => [checkin.date, checkin]));
  const myActions = new Set(base.pledges.map((pledge) => pledge.actionId));
  const { pledges, newPledges, markedDone } = mergePledges(base.pledges, extra.pledges);

  const candidates = {
    checkins: extra.checkins.filter((checkin) => !myCheckins.has(checkin.date)),
    gratitude: newEntries(base.gratitude, extra.gratitude, (entry) => `${entry.date}\n${entry.text}`),
    kindness: newEntries(base.kindness, extra.kindness, (act) => `${act.date}\n${act.ideaId ? `idea:${act.ideaId}` : act.text}`),
    pledges: newPledges,
  };
  const fresh = {};
  let overLimit = 0;
  for (const name of COLLECTIONS) {
    const limit = name === 'pledges' ? LIMITS.pledges : LIMITS.entries;
    const remaining = Math.max(0, limit - base[name].length);
    fresh[name] = candidates[name].slice(0, remaining);
    overLimit += candidates[name].length - fresh[name].length;
  }
  const data = normalizeData({
    checkins: [...base.checkins, ...fresh.checkins],
    gratitude: [...base.gratitude, ...fresh.gratitude],
    kindness: [...base.kindness, ...fresh.kindness],
    pledges: [...pledges, ...fresh.pledges],
  });

  const ids = (list) => new Set(list.map((item) => item.id));
  const [gratitudeIds, kindnessIds] = [ids(base.gratitude), ids(base.kindness)];
  const added =
    data.checkins.filter((checkin) => !myCheckins.has(checkin.date)).length +
    data.gratitude.filter((entry) => !gratitudeIds.has(entry.id)).length +
    data.kindness.filter((act) => !kindnessIds.has(act.id)).length +
    data.pledges.filter((pledge) => !myActions.has(pledge.actionId)).length;
  const differentCheckins = extra.checkins.filter((checkin) => {
    const mine = myCheckins.get(checkin.date);
    return mine && (mine.mood !== checkin.mood || mine.note !== checkin.note);
  }).length;
  return {
    data,
    added,
    markedDone,
    alreadyHere: countEntries(extra) - countEntries(candidates) - markedDone - differentCheckins,
    differentCheckins,
    overLimit: overLimit + countEntries(fresh) - added,
  };
}

const CSV_HEADER = ['Date', 'Type', 'Mood', 'Mood label', 'Text', 'Goal', 'Done on'];

// A spreadsheet may run a cell that starts with one of these as a formula.
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

// One row per entry, oldest first, for reading or charting in a spreadsheet.
// Only the JSON export can be imported back into Heal.
export function toCsv(data) {
  const goalName = (number) => GOALS.find((goal) => goal.number === number)?.name ?? '';
  const rows = [
    ...data.checkins.map((checkin) => [checkin.date, 'Check-in', checkin.mood, moodFor(checkin.mood)?.label, checkin.note, '', '']),
    ...data.gratitude.map((entry) => [entry.date, 'Good thing', '', '', entry.text, '', '']),
    ...data.kindness.map((act) => [act.date, 'Act of kindness', '', '', act.text, '', '']),
    ...data.pledges.map((pledge) => [
      pledge.createdAt,
      'Pledge',
      '',
      '',
      pledge.text,
      `${pledge.goal}: ${goalName(pledge.goal)}`,
      pledge.doneAt,
    ]),
  ];
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  // The byte order mark tells spreadsheet apps the file is UTF-8, so accents and emoji survive.
  return `\uFEFF${[CSV_HEADER, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export function csvFilename(today) {
  return `heal-data-${today}.csv`;
}
