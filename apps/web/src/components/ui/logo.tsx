import { useId } from 'react';
import { brand } from '@zornavo/brand';
import { zornavoMark as M, type LogoGradient } from '@zornavo/brand/logo-mark';
import { zornavoWordmark as W } from '@zornavo/brand/logo-wordmark';
import { cn } from '@/lib/utils/cn';

function Gradient({ id, g }: { id: string; g: LogoGradient }) {
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2}>
      {g.stops.map(([offset, color]) => (
        <stop key={offset} offset={offset} stopColor={color} />
      ))}
    </linearGradient>
  );
}

/**
 * ZoʻrNavo belgisi: oq lenta "Z" + oltin "Play" (tasdiqlangan logotip, `@zornavo/brand/logo-mark`).
 * Shakl o'zgartirilmaydi, ichiga boshqa element qo'shilmaydi.
 */
export function LogoMark({ className }: { className?: string }) {
  // Har nusxaga alohida id: yashirin (display:none) nusxadagi gradient boshqasini buzmasligi uchun
  const p = `zn-logo-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox={M.viewBox} className={cn('size-9 shrink-0', className)} aria-hidden="true">
      <defs>
        <clipPath id={`${p}-r`}>
          <path fillRule="evenodd" d={M.ribbon.d} />
        </clipPath>
        <clipPath id={`${p}-gc`}>
          <rect x={M.gold.clipX} y={0} width={M.size} height={M.size} />
        </clipPath>
        <Gradient id={`${p}-g`} g={M.gold.gradient} />
        {M.facets.map((f, i) => (
          <Gradient key={i} id={`${p}-f${i}`} g={f.gradient} />
        ))}
      </defs>
      <path clipPath={`url(#${p}-gc)`} fill={`url(#${p}-g)`} d={M.gold.d} />
      <path fill={M.ribbon.fill} fillRule="evenodd" d={M.ribbon.d} />
      <g clipPath={`url(#${p}-r)`}>
        {M.facets.map((f, i) => (
          <path key={i} fill={`url(#${p}-f${i})`} d={f.d} />
        ))}
      </g>
    </svg>
  );
}

/**
 * "ZoʻrNavo" yozuvi — tasdiqlangan maxsus harflar (`@zornavo/brand/logo-wordmark`), harf shakli o'zgartirilmaydi.
 * Harflar `currentColor` (`text-fg`), ʻ belgisi doim oltin. `height` — px (≈ bosh harf balandligi, kamida 12).
 */
export function Wordmark({
  height = 16,
  className,
  decorative = false,
}: {
  height?: number;
  className?: string;
  /** Nom yonidagi element (masalan, `aria-label` li havola) bersa — ekran o'quvchidan yashiriladi. */
  decorative?: boolean;
}) {
  const h = Math.max(12, height);
  return (
    <svg
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': brand.name })}
      viewBox={W.viewBox}
      height={h}
      width={Math.round(((h * W.width) / W.height) * 100) / 100}
      className={cn('shrink-0 text-fg', className)}
    >
      <path fill="currentColor" fillRule="evenodd" d={W.letters} />
      <path fill={W.barColor} d={W.bar} />
    </svg>
  );
}

/** Belgi + "ZoʻrNavo" yozuvi (tasdiqlangan wordmark, ʻ oltin). */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-3', className)}>
      <LogoMark />
      {!compact && <Wordmark height={16} />}
    </span>
  );
}
