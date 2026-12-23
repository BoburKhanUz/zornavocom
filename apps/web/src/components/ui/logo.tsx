import { useId } from 'react';
import { cn } from '@/lib/utils/cn';

/** Zornavo belgisi: oltin kvadrat ichida tovush to'lqini bilan "Z" va "Zornavo." yozuvi. */
export function LogoMark({ className }: { className?: string }) {
  // Har nusxaga alohida id: yashirin (display:none) nusxadagi gradient boshqasini buzmasligi uchun
  const gid = `zn-logo-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 40 40" className={cn('size-9 shrink-0', className)} aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#facc15" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${gid})`} />
      <path
        d="M12 12.5h16l-11.5 15H28"
        fill="none"
        stroke="#09090b"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="29.5" cy="12.5" r="1.9" fill="#09090b" />
    </svg>
  );
}

export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark />
      {!compact && (
        <span className="text-[22px] font-extrabold tracking-tight text-fg">
          ZoʻrNavo<span className="text-accent">.</span>
        </span>
      )}
    </span>
  );
}
