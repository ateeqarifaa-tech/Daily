import type { Builtin, Habit, PrayerKey, SettingsData } from './types'

export const PRAYERS: { key: PrayerKey; name: string }[] = [
  { key: 'fajr', name: 'Fajr' }, { key: 'zuhr', name: 'Zuhr' }, { key: 'asr', name: 'Asr' },
  { key: 'maghrib', name: 'Maghrib' }, { key: 'isha', name: 'Isha' },
]
export const SPIRITUAL = 'spiritual'
export const PRIORITIES = 'priorities'
/** The lowest calorie range the app will score against. Below this it only records. */
export const CALORIE_FLOOR = 1200
export const TOP_THREE = 3

export const BADGES: { key: string; name: string; rule: (n: number) => string; n: number; icon: string }[] = [
  { key: 'xp_first', name: 'First hundred', n: 100, icon: 'Sparkles', rule: n => `Earn ${n.toLocaleString('en-GB')} XP` },
  { key: 'first_week', name: 'Full week', n: 7, icon: 'CalendarCheck', rule: n => `Record something ${n} days in a row` },
  { key: 'streak_7', name: 'Week strong', n: 7, icon: 'Flame', rule: n => `Reach a ${n}-day streak` },
  { key: 'streak_30', name: 'Month strong', n: 30, icon: 'Mountain', rule: n => `Reach a ${n}-day streak` },
  { key: 'habits_100', name: 'Century', n: 100, icon: 'ListChecks', rule: n => `Complete ${n} habits` },
  { key: 'steps_best', name: 'New personal best', n: 7, icon: 'Footprints', rule: n => `Beat your best step count after logging at least ${n} days` },
  { key: 'week_best', name: 'Best week yet', n: 2, icon: 'TrendingUp', rule: n => `Beat your best weekly average after ${n} full weeks` },
  { key: 'tracking_30', name: 'Thirty days in', n: 30, icon: 'Medal', rule: n => `Record ${n} days with no more than your grace days missed` },
  { key: 'workouts_25', name: 'In training', n: 25, icon: 'Dumbbell', rule: n => `Complete ${n} workouts` },
]

/** How far ahead a day can be opened and filled in. */
export const DAYS_AHEAD = 366

export const DEFAULT_SETTINGS: SettingsData = {
  display_name: '',
  avatar: 'Sun',
  timezone: 'Europe/London',
  date_format: 'long',
  theme: 'dark',
  accent: 'gold',
  water_unit: 'L',
  categories: [
    { id: SPIRITUAL, name: 'Spiritual', icon: 'MoonStar', builtin: true },
    { id: 'physical', name: 'Physical health', icon: 'HeartPulse', builtin: true },
    { id: 'environment', name: 'Environment and discipline', icon: 'House', builtin: true },
    { id: 'development', name: 'Personal development', icon: 'BookOpen', builtin: true },
    { id: PRIORITIES, name: 'Today’s top three', icon: 'Target', builtin: true },
  ],
  excluded: [],
  medals: [0, 500, 1000, 2000],
  badges: Object.fromEntries(BADGES.map(b => [b.key, b.n])),
  streak_threshold: 60,
  grace_days: 1,
  workout_types: ['Strength training', 'Cardio', 'Walking', 'Sports', 'Other'],
  show_tahajjud: true,
  show_journal: true,
  show_quote: true,
  quotes_off: [],
  reminders: [
    { id: 'checklist', kind: 'checklist', time: '08:00', on: false },
    { id: 'outstanding', kind: 'outstanding', time: '18:30', on: false },
    { id: 'evening', kind: 'evening', time: '21:30', on: false },
  ],
}

const ALL_WEEK = [1, 2, 3, 4, 5, 6, 7]
export function blankHabit(id: string, over: Partial<Habit> = {}): Habit {
  return {
    id, updated_at: 1, deleted: false,
    name: '', description: '', category: 'development', icon: 'Circle', kind: 'check', unit: '',
    target: null, target_high: null, target_mode: 'min', minutes: false, frequency: 'daily',
    weekdays: ALL_WEEK, times_per_week: 1, optional: false, xp: 10, streak: false, active: true,
    sort: 0, builtin: null, ...over,
  }
}

const num = (b: Builtin, name: string, icon: string, unit: string, target: number, xp: number, over: Partial<Habit> = {}) =>
  blankHabit('h_' + b, { name, icon, unit, target, xp, kind: 'number', category: 'physical', builtin: b, ...over })
const chk = (key: string, name: string, icon: string, category: string, xp: number, over: Partial<Habit> = {}) =>
  blankHabit('h_' + key, { name, icon, category, xp, ...over })

/** Starting habits. Fixed ids and the oldest possible timestamp mean they can never overwrite a customised copy. */
export function defaultHabits(): Habit[] {
  return [
    chk('quran', 'Quran reading', 'BookOpenText', SPIRITUAL, 0, { optional: true }),
    chk('adhkar_am', 'Morning adhkar', 'Sunrise', SPIRITUAL, 0, { optional: true }),
    chk('adhkar_pm', 'Evening adhkar', 'Sunset', SPIRITUAL, 0, { optional: true }),
    chk('sadaqah', 'Daily sadaqah', 'HandHeart', SPIRITUAL, 0, { optional: true }),
    num('steps', 'Steps', 'Footprints', 'steps', 10000, 20),
    num('calories', 'Calories', 'Utensils', 'kcal', 2000, 0, { target_high: 2500, target_mode: 'range' }),
    num('protein', 'Protein', 'Beef', 'g', 170, 10),
    num('water', 'Water', 'Droplet', 'ml', 2500, 10),
    chk('workout', 'Workout', 'Dumbbell', 'physical', 15, { builtin: 'workout', frequency: 'weekly', times_per_week: 4, streak: true }),
    num('sleep', 'Sleep', 'BedDouble', 'hours', 8, 10),
    chk('room', 'Room cleaned', 'Sparkles', 'environment', 10),
    chk('bed', 'Bed made', 'BedSingle', 'environment', 5),
    chk('desk', 'Desk organised', 'LampDesk', 'environment', 5),
    chk('laundry', 'Laundry completed', 'WashingMachine', 'environment', 5, { frequency: 'weekly', times_per_week: 1 }),
    chk('dishes', 'Dishes cleared', 'CookingPot', 'environment', 5),
    chk('hygiene', 'Personal hygiene and skincare', 'Bath', 'environment', 5),
    chk('tidy', 'General tidying', 'Brush', 'environment', 5, { optional: true }),
    chk('read', 'Read for 20 minutes', 'BookOpen', 'development', 10, { minutes: true, streak: true }),
    chk('study', 'Study or learn something new', 'GraduationCap', 'development', 15, { minutes: true }),
    chk('project', 'Work on a personal project', 'Hammer', 'development', 10),
    chk('priorities', 'Complete daily priorities', 'Target', 'development', 15, { kind: 'auto', builtin: 'priorities', optional: true }),
    chk('scrolling', 'Limit unnecessary scrolling', 'Smartphone', 'development', 5),
  ].map((h, i) => ({ ...h, sort: i * 10 }))
}

/** Sensible limits for typed numbers, so a slip of the thumb is caught rather than saved. */
export const LIMITS: Partial<Record<Builtin, { max: number; decimals: number }>> = {
  steps: { max: 200_000, decimals: 0 },
  calories: { max: 20_000, decimals: 0 },
  protein: { max: 1_000, decimals: 1 },
  water: { max: 20_000, decimals: 0 },
  sleep: { max: 24, decimals: 2 },
}
export const GENERIC_LIMIT = { max: 1_000_000, decimals: 2 }
