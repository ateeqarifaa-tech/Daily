import {
  Apple, Bath, BedDouble, BedSingle, Beef, Bike, BookOpen, BookOpenText, Brain, Brush, CalendarCheck, Camera, ChartLine, Circle,
  Code, Coffee, CookingPot, Droplet, Dumbbell, Flame, Flower2, Footprints, GraduationCap, Guitar, Hammer, HandHeart, Heart,
  HeartPulse, House, Languages, LampDesk, Leaf, ListChecks, Medal, MoonStar, Mountain, Palette, PenLine, Phone, PiggyBank, Pill,
  Smartphone, Sparkles, Star, Sun, Sunrise, Sunset, Target, TreePine, TrendingUp, Trophy, Users, Utensils, UtensilsCrossed,
  WashingMachine, Briefcase, type LucideIcon,
} from 'lucide-react'

export const ICONS: Record<string, LucideIcon> = {
  Apple, Bath, BedDouble, BedSingle, Beef, Bike, BookOpen, BookOpenText, Brain, Briefcase, Brush, CalendarCheck, Camera, ChartLine, Circle,
  Code, Coffee, CookingPot, Droplet, Dumbbell, Flame, Flower2, Footprints, GraduationCap, Guitar, Hammer, HandHeart, Heart,
  HeartPulse, House, Languages, LampDesk, Leaf, ListChecks, Medal, MoonStar, Mountain, Palette, PenLine, Phone, PiggyBank, Pill,
  Smartphone, Sparkles, Star, Sun, Sunrise, Sunset, Target, TreePine, TrendingUp, Trophy, Users, Utensils, UtensilsCrossed, WashingMachine,
}
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const I = ICONS[name] ?? Circle
  return <I size={size} strokeWidth={1.75} aria-hidden />
}
export function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="iconpick" role="radiogroup" aria-label="Icon">
      {Object.keys(ICONS).map(n => (
        <button key={n} type="button" role="radio" aria-checked={n === value} aria-label={n.replace(/(?<=[a-z])(?=[A-Z\d])/g, ' ')} onClick={() => onChange(n)}>
          <Icon name={n} />
        </button>
      ))}
    </div>
  )
}
