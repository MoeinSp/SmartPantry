/*
 * App icons. One consistent set (Lucide), wrapped so every icon shares the
 * same stroke weight and stays hidden from screen readers; the button or link
 * around it carries the accessible name.
 */
import {
  ArrowLeft,
  ArrowLeftRight,
  Lock,
  ShieldCheck,
  Mail,
  Smartphone,
  KeyRound,
  User,
  CalendarDays,
  MessageCircle,
  BookOpen,
  ChefHat,
  Heart,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Star,
  Timer,
  ChevronRight,
  History,
  MapPin,
  Pencil,
  ScanBarcode,
  Check,
  ChevronLeft,
  Clock,
  Download,
  Eye,
  EyeOff,
  Flame,
  House,
  Leaf,
  LogOut,
  Minus,
  Palette,
  Plus,
  Receipt,
  Refrigerator,
  RefreshCw,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  TriangleAlert,
  Type,
  X,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react'

export type IconProps = Omit<LucideProps, 'ref'> & { size?: number }
export type Icon = (props: IconProps) => React.JSX.Element

function wrap(Glyph: LucideIcon): Icon {
  function Wrapped({ size = 20, strokeWidth = 1.75, ...rest }: IconProps) {
    return <Glyph size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" {...rest} />
  }
  Wrapped.displayName = `Icon(${Glyph.displayName ?? 'Lucide'})`
  return Wrapped
}

export const IconHome = wrap(House)
export const IconFridge = wrap(Refrigerator)
export const IconBook = wrap(BookOpen)
export const IconBag = wrap(ShoppingBag)
export const IconGear = wrap(Settings)
export const IconChevronLeft = wrap(ChevronLeft)
export const IconPlus = wrap(Plus)
export const IconMinus = wrap(Minus)
export const IconClock = wrap(Clock)
export const IconFlame = wrap(Flame)
export const IconCheck = wrap(Check)
export const IconAlert = wrap(TriangleAlert)
export const IconSearch = wrap(Search)
export const IconSparkle = wrap(Sparkles)
export const IconLeaf = wrap(Leaf)
export const IconStore = wrap(Store)
export const IconReceipt = wrap(Receipt)
export const IconEye = wrap(Eye)
export const IconEyeOff = wrap(EyeOff)
export const IconLogout = wrap(LogOut)
export const IconPalette = wrap(Palette)
export const IconType = wrap(Type)
export const IconRefresh = wrap(RefreshCw)
export const IconDownload = wrap(Download)
export const IconClose = wrap(X)
export const IconTrash = wrap(Trash2)
export const IconScan = wrap(ScanBarcode)
export const IconMove = wrap(ArrowLeftRight)
export const IconHistory = wrap(History)
export const IconPin = wrap(MapPin)
export const IconEdit = wrap(Pencil)
export const IconChef = wrap(ChefHat)
export const IconHeart = wrap(Heart)
export const IconPause = wrap(Pause)
export const IconPlay = wrap(Play)
export const IconReset = wrap(RotateCcw)
export const IconSliders = wrap(SlidersHorizontal)
export const IconStar = wrap(Star)
export const IconTimer = wrap(Timer)
export const IconChevronRight = wrap(ChevronRight)
export const IconCalendar = wrap(CalendarDays)
export const IconChat = wrap(MessageCircle)
export const IconArrowLeft = wrap(ArrowLeft)
export const IconLock = wrap(Lock)
export const IconShield = wrap(ShieldCheck)
export const IconMail = wrap(Mail)
export const IconUser = wrap(User)
export const IconPhone = wrap(Smartphone)
export const IconKey = wrap(KeyRound)
