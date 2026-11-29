// Feature set 1, "For you": daily check-ins, gratitude notes, paced breathing
// and a grounding exercise.

import { lastNDays } from './dates.js';
import { LIMITS, cleanText, makeId } from './store.js';

export const MOODS = Object.freeze([
  { value: 1, label: 'Struggling', emoji: '😣' },
  { value: 2, label: 'Low', emoji: '😔' },
  { value: 3, label: 'Okay', emoji: '😐' },
  { value: 4, label: 'Good', emoji: '🙂' },
  { value: 5, label: 'Great', emoji: '😄' },
]);

// Check-ins at or below this mood show a gentle pointer to support.
export const LOW_MOOD = 2;

export function moodFor(value) {
  return MOODS.find((mood) => mood.value === value) ?? null;
}

export function checkinFor(data, date) {
  return data.checkins.find((checkin) => checkin.date === date) ?? null;
}

// A missed check-in can be filled in for up to this many days, today included.
export const CHECKIN_DAYS = 7;

// The days a check-in can be saved for, newest first.
export function checkinDays(today) {
  return lastNDays(CHECKIN_DAYS, today).reverse();
}

export function canCheckIn(date, today) {
  return checkinDays(today).includes(date);
}

// One check-in per day; saving again replaces that day's check-in.
export function setCheckin(data, { date, mood, note = '' }) {
  const checkin = { date, mood, note: cleanText(note, LIMITS.note) };
  return { ...data, checkins: [...data.checkins.filter((item) => item.date !== date), checkin] };
}

export function gratitudeFor(data, date) {
  return data.gratitude.filter((entry) => entry.date === date);
}

export function canAddGratitude(data, date) {
  return gratitudeFor(data, date).length < LIMITS.gratitudePerDay;
}

export function addGratitude(data, { date, text, id = makeId() }) {
  const clean = cleanText(text, LIMITS.text);
  if (!clean || !canAddGratitude(data, date)) return data;
  return { ...data, gratitude: [...data.gratitude, { id, date, text: clean }] };
}

export function removeGratitude(data, id) {
  return { ...data, gratitude: data.gratitude.filter((entry) => entry.id !== id) };
}

// "in" grows the breathing circle, "out" shrinks it, holds keep it still.
export const BREATHING_PATTERNS = Object.freeze({
  box: {
    id: 'box',
    label: 'Box breathing (4-4-4-4)',
    description: 'Breathe in, hold, breathe out and hold again, for 4 seconds each.',
    phases: [
      { label: 'Breathe in', seconds: 4, motion: 'in' },
      { label: 'Hold', seconds: 4, motion: 'hold-in' },
      { label: 'Breathe out', seconds: 4, motion: 'out' },
      { label: 'Hold', seconds: 4, motion: 'hold-out' },
    ],
  },
  relax: {
    id: 'relax',
    label: '4-7-8 breathing',
    description: 'Breathe in for 4 seconds, hold for 7 and breathe out slowly for 8.',
    phases: [
      { label: 'Breathe in', seconds: 4, motion: 'in' },
      { label: 'Hold', seconds: 7, motion: 'hold-in' },
      { label: 'Breathe out', seconds: 8, motion: 'out' },
    ],
  },
  even: {
    id: 'even',
    label: 'Even breathing (5-5)',
    description: 'Breathe in for 5 seconds and out for 5, about six breaths a minute, with no holds.',
    phases: [
      { label: 'Breathe in', seconds: 5, motion: 'in' },
      { label: 'Breathe out', seconds: 5, motion: 'out' },
    ],
  },
  longer: {
    id: 'longer',
    label: 'Longer out-breath (4-6)',
    description: 'Breathe in for 4 seconds and out for 6. A gentle place to start.',
    phases: [
      { label: 'Breathe in', seconds: 4, motion: 'in' },
      { label: 'Breathe out', seconds: 6, motion: 'out' },
    ],
  },
});

export function cycleSeconds(pattern) {
  return pattern.phases.reduce((total, phase) => total + phase.seconds, 0);
}

// Session lengths in minutes. 0 keeps going until you press Stop.
export const SESSION_MINUTES = Object.freeze([0, 1, 3, 5]);

// A timed session ends after whole rounds, as close to its length as they
// come, and always at least one. Returns 0 for a session with no end.
export function sessionRounds(pattern, minutes) {
  if (!minutes) return 0;
  return Math.max(1, Math.round((minutes * 60) / cycleSeconds(pattern)));
}

// Where a breathing session is after `elapsedMs`, derived from elapsed time
// rather than counted ticks so a slow or throttled timer never drifts.
export function breathingStep(pattern, elapsedMs) {
  const elapsed = Math.max(0, elapsedMs) / 1000;
  const cycle = cycleSeconds(pattern);
  const cycles = Math.floor(elapsed / cycle);
  let offset = elapsed - cycles * cycle;
  for (let index = 0; index < pattern.phases.length; index += 1) {
    const phase = pattern.phases[index];
    if (offset < phase.seconds) {
      return { phase, index, cycles, secondsLeft: Math.ceil(phase.seconds - offset) };
    }
    offset -= phase.seconds;
  }
  // Only reachable through floating-point rounding at a cycle boundary.
  return { phase: pattern.phases[0], index: 0, cycles: cycles + 1, secondsLeft: pattern.phases[0].seconds };
}

// The 5-4-3-2-1 grounding exercise: noticing things with each sense in turn
// can bring your attention back to the here and now when feelings run high.
export const GROUNDING_STEPS = Object.freeze([
  {
    count: 5,
    prompt: 'Look around and name 5 things you can see.',
    hint: 'Notice their colours and shapes, and where the light falls. You can say them out loud or in your head.',
  },
  {
    count: 4,
    prompt: 'Notice 4 things you can feel.',
    hint: 'Your feet on the floor, the weight of your body, the air on your skin, the fabric of your clothes.',
  },
  {
    count: 3,
    prompt: 'Listen for 3 things you can hear.',
    hint: 'Sounds near and far: traffic, birds, a clock ticking, your own breathing.',
  },
  {
    count: 2,
    prompt: 'Find 2 things you can smell.',
    hint: 'If nothing comes, move somewhere else for a moment, or think of two smells you like.',
  },
  {
    count: 1,
    prompt: 'Notice 1 thing you can taste.',
    hint: 'Take a sip of a drink, or simply notice the taste in your mouth.',
  },
]);
