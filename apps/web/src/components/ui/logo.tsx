import { useId } from 'react';
import { zornavoMark as M, type LogoGradient } from '@zornavo/brand/logo-mark';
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

/** Belgi + "ZoʻrNavo" yozuvi (Inter ExtraBold, ʻ oltin rangda). */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark />
      {!compact && (
        <span className="text-[22px] font-extrabold tracking-tight text-fg">
          Zo<span className="text-accent">ʻ</span>rNavo
        </span>
      )}
    </span>
  );
}
