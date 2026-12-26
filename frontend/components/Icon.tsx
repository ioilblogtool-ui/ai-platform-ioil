// 화면 아이콘은 모두 여기를 거친다 (Lucide 선 아이콘, 선 굵기 1.5). 이름이 목록에 없으면 아무것도 그리지 않는다.
import {
  Activity, Archive, ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, Baby, Ban, Bell, BookOpen, Box, Boxes, Briefcase,
  Building2, Calculator, ChartColumn, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, Clipboard, Clock, Cloud, Cog, Copy,
  CreditCard, Database, Diamond, Download, Dumbbell, Ellipsis, ExternalLink, File, FileText, Frame, GitBranch, Globe, House, Info,
  Landmark, Layers, LayoutGrid, LayoutTemplate, Lightbulb, List, LogOut, Mail, Menu, MessageSquare, Monitor, Moon, Network, Newspaper, NotebookPen,
  PanelLeft, PanelRight, Pencil, Pill, Pin, Plus, Redo2, RefreshCw, Rocket, Ruler, Scale, Search, Server, Shield, SlidersHorizontal,
  Sparkles, Square, Star, Target, Timer, TrendingDown, TrendingUp, TriangleAlert, Trophy, Undo2, Upload, Wallet, X, Zap, HardDrive, KeyRound,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  activity: Activity, alert: TriangleAlert, archive: Archive, 'arrow-down': ArrowDown, 'arrow-left': ArrowLeft, 'arrow-right': ArrowRight,
  'arrow-up': ArrowUp, baby: Baby, ban: Ban, bank: Landmark, bell: Bell, book: BookOpen, branch: GitBranch, briefcase: Briefcase,
  building: Building2, calculator: Calculator, card: CreditCard, 'caret-down': ChevronDown, 'caret-up': ChevronUp, chart: ChartColumn,
  chat: MessageSquare, check: Check, 'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, clipboard: Clipboard, clock: Clock,
  cloud: Cloud, cluster: Boxes, component: Box, copy: Copy, database: Database, diamond: Diamond, dot: Circle, download: Download,
  dumbbell: Dumbbell, external: ExternalLink, file: FileText, files: File, frame: Frame, globe: Globe, grid: LayoutGrid, home: House,
  idea: Lightbulb, info: Info, key: KeyRound, layers: Layers, list: List, logout: LogOut, mail: Mail, menu: Menu, monitor: Monitor, moon: Moon, more: Ellipsis,
  network: Network, news: Newspaper, note: NotebookPen, 'panel-left': PanelLeft, 'panel-right': PanelRight, pencil: Pencil, pill: Pill,
  pin: Pin, plus: Plus, redo: Redo2, refresh: RefreshCw, rocket: Rocket, ruler: Ruler, scale: Scale, search: Search, server: Server,
  settings: SlidersHorizontal, shield: Shield, sparkles: Sparkles, square: Square, star: Star, storage: HardDrive, swap: ArrowLeftRight,
  target: Target, template: LayoutTemplate, timer: Timer, 'trend-down': TrendingDown, 'trend-up': TrendingUp, trophy: Trophy, undo: Undo2,
  upload: Upload, wallet: Wallet, worker: Cog, x: X, zap: Zap,
};

export function hasIcon(name?: string | null) {
  return !!name && name in ICONS;
}

/** 글자 옆에 두면 글자 높이에 맞춰 가운데 정렬된다. 뜻은 옆 글자나 버튼의 aria-label이 전달한다 */
export default function Icon({ name, size = 16, color, style }: { name?: string | null; size?: number; color?: string; style?: React.CSSProperties }) {
  const Glyph = name ? ICONS[name] : undefined;
  if (!Glyph) return null;
  return <Glyph aria-hidden="true" size={size} strokeWidth={1.5} color={color} style={{ display: 'inline-block', flex: 'none', verticalAlign: '-0.2em', ...style }} />;
}
