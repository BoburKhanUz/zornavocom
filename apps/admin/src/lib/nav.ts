import type { ComponentType } from 'react';
import {
  Activity,
  BadgeDollarSign,
  Banknote,
  BarChart3,
  BellRing,
  Copy,
  CreditCard,
  FileClock,
  FileSignature,
  FileText,
  Flag,
  Gavel,
  Globe2,
  History,
  Home,
  KeyRound,
  Languages,
  LayoutDashboard,
  Building,
  CirclePlus,
  Clapperboard,
  LifeBuoy,
  ListMusic,
  Plug,
  Lock,
  Megaphone,
  Mic2,
  Music,
  Network,
  Package,
  PlayCircle,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import type { AdminKey } from './i18n';
import type { SectionId } from './permissions';

export interface NavDef {
  id: SectionId;
  href: string;
  icon: ComponentType<{ className?: string }>;
  label: AdminKey;
  keywords?: string;
}
export interface NavGroupDef {
  id: string;
  label?: AdminKey;
  items: NavDef[];
}

export const NAV: NavGroupDef[] = [
  {
    id: 'overview',
    items: [
      { id: 'dashboard', href: '/', icon: LayoutDashboard, label: 'nav.dashboard' },
      {
        id: 'analytics',
        href: '/analytics',
        icon: BarChart3,
        label: 'nav.analytics',
        keywords: 'dau mau retention funnel',
      },
    ],
  },
  {
    id: 'content',
    label: 'nav.groupContent',
    items: [
      {
        id: 'moderation',
        href: '/moderation',
        icon: ShieldCheck,
        label: 'nav.moderation',
        keywords: 'queue approve reject',
      },
      {
        id: 'catalog',
        href: '/catalog',
        icon: Music,
        label: 'nav.catalog',
        keywords: 'artists albums tracks genres',
      },
      {
        id: 'catalogNew',
        href: '/catalog/new',
        icon: CirclePlus,
        label: 'xUpload.nav',
        keywords: 'upload song track release add yuklash',
      },
      {
        id: 'media',
        href: '/catalog/media',
        icon: Clapperboard,
        label: 'xGaps.nav.media',
        keywords: 'video clip youtube ringtone',
      },
      {
        id: 'import',
        href: '/catalog/import',
        icon: UploadCloud,
        label: 'nav.import',
        keywords: 'csv bulk',
      },
      {
        id: 'duplicates',
        href: '/catalog/duplicates',
        icon: Copy,
        label: 'nav.duplicates',
        keywords: 'merge',
      },
      {
        id: 'history',
        href: '/catalog/history',
        icon: History,
        label: 'nav.history',
        keywords: 'diff revert',
      },
    ],
  },
  {
    id: 'editorial',
    label: 'nav.groupEditorial',
    items: [
      { id: 'home', href: '/editorial/home', icon: Home, label: 'nav.home' },
      { id: 'playlists', href: '/editorial/playlists', icon: ListMusic, label: 'nav.playlists' },
      { id: 'premieres', href: '/editorial/premieres', icon: Sparkles, label: 'nav.premieres' },
      { id: 'banners', href: '/editorial/banners', icon: PlayCircle, label: 'nav.banners' },
      {
        id: 'pages',
        href: '/editorial/pages',
        icon: FileText,
        label: 'nav.pages',
        keywords: 'cms terms privacy',
      },
      {
        id: 'translations',
        href: '/editorial/translations',
        icon: Languages,
        label: 'nav.translations',
        keywords: 'i18n',
      },
    ],
  },
  {
    id: 'people',
    label: 'nav.groupPeople',
    items: [
      {
        id: 'users',
        href: '/users',
        icon: Users,
        label: 'nav.users',
        keywords: 'ban block sessions',
      },
      {
        id: 'support',
        href: '/support',
        icon: LifeBuoy,
        label: 'nav.support',
        keywords: 'tickets',
      },
      {
        id: 'privacy',
        href: '/privacy',
        icon: FileClock,
        label: 'nav.privacy',
        keywords: 'gdpr export delete',
      },
    ],
  },
  {
    id: 'artists',
    label: 'nav.groupArtists',
    items: [
      {
        id: 'artists',
        href: '/artists',
        icon: Mic2,
        label: 'nav.artists',
        keywords: 'applications verified claims labels',
      },
      { id: 'contracts', href: '/contracts', icon: FileSignature, label: 'nav.contracts' },
    ],
  },
  {
    id: 'trust',
    label: 'nav.groupTrust',
    items: [
      { id: 'fraud', href: '/fraud', icon: ShieldAlert, label: 'nav.fraud' },
      {
        id: 'copyright',
        href: '/copyright',
        icon: Gavel,
        label: 'nav.copyright',
        keywords: 'takedown dmca',
      },
      {
        id: 'reports',
        href: '/reports',
        icon: Flag,
        label: 'nav.reports',
        keywords: 'flag abuse complaints',
      },
    ],
  },
  {
    id: 'money',
    label: 'nav.groupMoney',
    items: [
      {
        id: 'finance',
        href: '/finance',
        icon: Wallet,
        label: 'nav.finance',
        keywords: 'mrr revenue',
      },
      { id: 'plans', href: '/plans', icon: Package, label: 'nav.plans', keywords: 'promo free' },
      {
        id: 'payments',
        href: '/payments',
        icon: CreditCard,
        label: 'nav.payments',
        keywords: 'click payme uzum refund',
      },
      {
        id: 'presales',
        href: '/presales',
        icon: Sparkles,
        label: 'xPresale.nav',
        keywords: 'presale early access erta tinglash premyera refund',
      },
      {
        id: 'royalties',
        href: '/royalties',
        icon: BadgeDollarSign,
        label: 'nav.royalties',
        keywords: 'payout',
      },
      {
        id: 'payoutRequests',
        href: '/payout-requests',
        icon: Banknote,
        label: 'xPayouts.nav',
        keywords: 'payout withdraw request pul yechish',
      },
    ],
  },
  {
    id: 'growth',
    label: 'nav.groupGrowth',
    items: [
      { id: 'ads', href: '/ads', icon: Megaphone, label: 'nav.ads' },
      {
        id: 'advertisers',
        href: '/ads/advertisers',
        icon: Building,
        label: 'xGaps.nav.advertisers',
        keywords: 'advertiser brand stir',
      },
      {
        id: 'notifications',
        href: '/notifications',
        icon: BellRing,
        label: 'nav.notifications',
        keywords: 'push',
      },
    ],
  },
  {
    id: 'ops',
    label: 'nav.groupOps',
    items: [
      {
        id: 'health',
        href: '/ops/health',
        icon: Activity,
        label: 'nav.health',
        keywords: 'queues sms storage maintenance',
      },
      {
        id: 'flags',
        href: '/ops/flags',
        icon: Flag,
        label: 'nav.flags',
        keywords: 'rollout version',
      },
      {
        id: 'settings',
        href: '/settings',
        icon: Settings,
        label: 'nav.settings',
        keywords: 'skip limit ads sms locales',
      },
    ],
  },
  {
    id: 'security',
    label: 'nav.groupSecurity',
    items: [
      { id: 'admins', href: '/security/admins', icon: UserCog, label: 'nav.admins' },
      {
        id: 'roles',
        href: '/security/roles',
        icon: KeyRound,
        label: 'nav.roles',
        keywords: 'permission matrix',
      },
      {
        id: 'approvals',
        href: '/security/approvals',
        icon: Lock,
        label: 'nav.approvals',
        keywords: 'four eyes',
      },
      { id: 'logins', href: '/security/logins', icon: Globe2, label: 'nav.logins' },
      {
        id: 'ip',
        href: '/security/ip',
        icon: Network,
        label: 'nav.ip',
        keywords: 'allowlist cidr',
      },
      { id: 'audit', href: '/audit', icon: ScrollText, label: 'nav.audit' },
      {
        id: 'integrations',
        href: '/integrations',
        icon: Plug,
        label: 'nav.integrations',
        keywords: 'sms payme click uzum google apple telegram smtp expo turnstile keys secrets',
      },
    ],
  },
];
