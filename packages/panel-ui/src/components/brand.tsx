import { cn } from '../lib/cn';

/** Zornavo belgisi: oltin gradientli kvadrat ichida "Z". */
export function ZornavoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={cn('shrink-0', className)} aria-hidden>
      <defs>
        <linearGradient id="zn-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#facc15" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#zn-mark)" />
      <path d="M20 20h24v5L27 39h17v5H20v-5l17-14H20z" fill="#09090b" />
    </svg>
  );
}

export function BrandLockup({ product, className }: { product: string; className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <ZornavoMark size={30} />
      <span className="flex items-baseline gap-1.5">
        <span className="text-[17px] font-extrabold tracking-tight text-fg">ZoʻrNavo</span>
        <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent">{product}</span>
      </span>
    </span>
  );
}
