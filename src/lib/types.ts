import type { DateFormat, ISODate } from './dates'

export const TABLES = [
  // Order matters: parents are always sent to the server before the rows that point at them.
  'user_settings', 'habits', 'daily_records', 'habit_entries', 'prayer_records',
  'priorities', 'journal_entries', 'xp_transactions', 'earned_achievements',
] as const
export type Table = (typeof TABLES)[number]

/** Every stored row. `id` is always derived from what the row is, so the same thing recorded twice is the same row. */
export interface Base {
  id: string
  /** Client time of the last change (ms). The newest change wins when devices disagree. */
  updated_at: number
  deleted: boolean
}

export type HabitKind = 'check' | 'number' | 'auto'
/** min: reach the target. max: stay at or under it. range: land inside it. log: record only, never scored. */
export type TargetMode = 'min' | 'max' | 'range' | 'log'
export type Builtin = 'steps' | 'calories' | 'protein' | 'water' | 'workout' | 'sleep' | 'priorities'

export interface HabitCore {
  name: string
  category: string
  icon: string
  kind: HabitKind
  unit: string
  target: number | null
  target_high: number | null
  target_mode: TargetMode
  /** Offer an optional minutes box beside the tick. */
  minutes: boolean
  frequency: 'daily' | 'weekly'
  times_per_week: number
  optional: boolean
  xp: number
  builtin: Builtin | null
}
export interface Habit extends Base, HabitCore {
  description: string
  /** Days it appears on, 1 = Monday … 7 = Sunday. */
  weekdays: number[]
  streak: boolean
  active: boolean
  sort: number
}
/** A habit exactly as it stood on one day. Frozen once the day is over. */
export interface PlanItem extends HabitCore { id: string }

export interface DailyRecord extends Base { date: ISODate; plan: PlanItem[] }
export interface EntryExtras { type?: string; minutes?: number; notes?: string; quality?: number }
export interface HabitEntry extends Base { date: ISODate; habit_id: string; done: boolean; value: number | null; extras: EntryExtras }
export interface PrayerRecord extends Base { date: ISODate; prayer: PrayerKey; done: boolean }
export interface Priority extends Base { date: ISODate; position: number; title: string; notes: string; done: boolean }
export interface JournalEntry extends Base { date: ISODate; went_well: string; improve: string; achievement: string; notes: string }
/** One line per habit per day. `amount` is what it is worth now; 0 means it was earned and then reversed. */
export interface XpTransaction extends Base { date: ISODate; source: string; amount: number }
export interface EarnedAchievement extends Base { earned_on: ISODate }

export type PrayerKey = 'fajr' | 'zuhr' | 'asr' | 'maghrib' | 'isha' | 'tahajjud'

export interface Category { id: string; name: string; icon: string; builtin: boolean; deleted?: boolean }
export interface Reminder {
  id: string
  kind: 'checklist' | 'evening' | 'outstanding' | 'habit'
  time: string
  on: boolean
  habit_id?: string
}
export type QuoteKind = 'quran' | 'hadith' | 'sufi' | 'stoic' | 'wisdom' | 'drive'
export interface Quote { id: string; kind: QuoteKind; text: string; by: string; source: string; plain?: string }

export interface SettingsData {
  display_name: string
  avatar: string
  timezone: string
  date_format: DateFormat
  theme: 'dark' | 'light' | 'system'
  accent: 'gold' | 'emerald' | 'blue' | 'silver'
  water_unit: 'L' | 'ml'
  categories: Category[]
  /** Category ids left out of the overall percentage. Spiritual is always left out. */
  excluded: string[]
  medals: [number, number, number, number]
  badges: Record<string, number>
  streak_threshold: number
  grace_days: number
  workout_types: string[]
  show_tahajjud: boolean
  show_journal: boolean
  show_quote: boolean
  /** Kinds of quote left out of the daily rotation. */
  quotes_off: QuoteKind[]
  reminders: Reminder[]
}
export interface SettingsRow extends Base { data: SettingsData }

export interface RowOf {
  user_settings: SettingsRow
  habits: Habit
  daily_records: DailyRecord
  habit_entries: HabitEntry
  prayer_records: PrayerRecord
  priorities: Priority
  journal_entries: JournalEntry
  xp_transactions: XpTransaction
  earned_achievements: EarnedAchievement
}
export type AnyRow = RowOf[Table]
