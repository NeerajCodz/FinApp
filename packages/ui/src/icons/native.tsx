import React from 'react';
import {
  ArrowDownRight as LucideArrowDownRight,
  ArrowLeft as LucideArrowLeft,
  ArrowLeftRight as LucideArrowLeftRight,
  ArrowRight as LucideArrowRight,
  ArrowUpRight as LucideArrowUpRight,
  Bell as LucideBell,
  Check as LucideCheck,
  ChartNoAxesCombined as LucideChartLineUp,
  ChartColumn as LucideChartBar,
  MessageCircle as LucideChatCircle,
  Target as LucideTarget,
  Tags as LucideTags,
  Trash2 as LucideTrash2,
  CalendarClock as LucideCalendarClock,
  CalendarDays as LucideCalendarDays,
  Car as LucideCar,
  ChevronRight as LucideCaretRight,
  ContactRound as LucideContactRound,
  CircleDollarSign as LucideCurrencyDollar,
  Coins as LucideCoins,
  Eye as LucideEye,
  EyeOff as LucideEyeOff,
  Settings as LucideGear,
  History as LucideClockCounterClockwise,
  House as LucideHouse,
  Heart as LucideHeart,
  Info as LucideInfo,
  KeyRound as LucideLockKey,
  Filter as LucideFilter,
  Landmark as LucideLandmark,
  List as LucideList,
  ListMusic as LucideListMusic,
  MoreHorizontal as LucideMoreHorizontal,
  LoaderCircle as LucideLoaderCircle,
  Search as LucideMagnifyingGlass,
  NotebookPen as LucideNotePencil,
  Palette as LucidePalette,
  Phone as LucidePhone,
  PiggyBank as LucidePiggyBank,
  Plus as LucidePlus,
  ReceiptText as LucideReceiptText,
  ShoppingBag as LucideShoppingBag,
  ShieldCheck as LucideShieldCheck,
  TrendingDown as LucideTrendDown,
  TrendingUp as LucideTrendUp,
  TriangleAlert as LucideTriangleAlert,
  UserCircle as LucideUserCircle,
  User as LucideUser,
  UsersRound as LucideUsersThree,
  Utensils as LucideUtensils,
  Wallet as LucideWallet,
  X as LucideX,
  type LucideProps,
} from 'lucide-react-native';

type FinappIconProps = LucideProps & { weight?: 'thin' | 'light' | 'regular' | 'bold' | 'fill' };
type IconComponent = React.ComponentType<LucideProps>;

function withWeight(Icon: IconComponent) {
  return function FinappIcon({ weight = 'regular', strokeWidth, ...props }: FinappIconProps) {
    const resolvedStrokeWidth =
      strokeWidth ?? (weight === 'bold' ? 2.2 : weight === 'light' ? 1.4 : 1.8);
    return <Icon {...props} strokeWidth={resolvedStrokeWidth} />;
  };
}

export const ArrowDownRight = withWeight(LucideArrowDownRight);
export const ArrowLeft = withWeight(LucideArrowLeft);
export const ArrowLeftRight = withWeight(LucideArrowLeftRight);
export const ArrowsLeftRight = ArrowLeftRight;
export const ArrowRight = withWeight(LucideArrowRight);
export const ArrowUpRight = withWeight(LucideArrowUpRight);
export const Bell = withWeight(LucideBell);
export const Check = withWeight(LucideCheck);
export const ChartLineUp = withWeight(LucideChartLineUp);
export const Filter = withWeight(LucideFilter);
export const CalendarClock = withWeight(LucideCalendarClock);
export const CalendarDays = withWeight(LucideCalendarDays);
export const Car = withWeight(LucideCar);
export const CaretRight = withWeight(LucideCaretRight);
export const ContactRound = withWeight(LucideContactRound);
export const CurrencyDollar = withWeight(LucideCurrencyDollar);
export const Coins = withWeight(LucideCoins);
export const Gear = withWeight(LucideGear);
export const ClockCounterClockwise = withWeight(LucideClockCounterClockwise);
export const House = withWeight(LucideHouse);
export const Heart = withWeight(LucideHeart);
export const Eye = withWeight(LucideEye);
export const EyeOff = withWeight(LucideEyeOff);
export const Info = withWeight(LucideInfo);
export const LockKey = withWeight(LucideLockKey);
export const LoaderCircle = withWeight(LucideLoaderCircle);
export const MagnifyingGlass = withWeight(LucideMagnifyingGlass);
export const NotePencil = withWeight(LucideNotePencil);
export const Palette = withWeight(LucidePalette);
export const Landmark = withWeight(LucideLandmark);
export const List = withWeight(LucideList);
export const ListMusic = withWeight(LucideListMusic);
export const Phone = withWeight(LucidePhone);
export const PiggyBank = withWeight(LucidePiggyBank);
export const MoreHorizontal = withWeight(LucideMoreHorizontal);
export const Plus = withWeight(LucidePlus);
export const ShieldCheck = withWeight(LucideShieldCheck);
export const TrendDown = withWeight(LucideTrendDown);
export const TrendUp = withWeight(LucideTrendUp);
export const TriangleAlert = withWeight(LucideTriangleAlert);
export const User = withWeight(LucideUser);
export const UserCircle = withWeight(LucideUserCircle);
export const ReceiptText = withWeight(LucideReceiptText);
export const ShoppingBag = withWeight(LucideShoppingBag);
export const UsersThree = withWeight(LucideUsersThree);
export const Wallet = withWeight(LucideWallet);
export const X = withWeight(LucideX);
export const Utensils = withWeight(LucideUtensils);
export const ChartBar = withWeight(LucideChartBar);
export const ChatCircle = withWeight(LucideChatCircle);
export const Target = withWeight(LucideTarget);
export const Tags = withWeight(LucideTags);
export const Trash2 = withWeight(LucideTrash2);
