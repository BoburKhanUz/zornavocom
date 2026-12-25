import { useId } from 'react';
import { brand } from '@zornavo/brand';
import { zornavoMark as M, type LogoGradient } from '@zornavo/brand/logo-mark';
import { zornavoWordmark as W } from '@zornavo/brand/logo-wordmark';
import { cn } from '../lib/cn';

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
 * Shakl o'zgartirilmaydi va ichiga boshqa element qo'shilmaydi. Qora/to'q fon uchun.
 */
export function ZornavoMark({ size = 32, className }: { size?: number; className?: string }) {
  // Har nusxaga alohida id: bir sahifada bir nechta belgi bo'lsa gradient/clip to'qnashmasin.
  const p = `zn-${useId().replace(/:/g, '')}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox={M.viewBox}
      className={cn('shrink-0', className)}
      aria-hidden
    >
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
 * Harflar `currentColor` (odatda `text-fg`: to'q fonda oq, yorug' fonda `#09090b`), ʻ belgisi doim oltin.
 * `height` — px dagi balandlik (≈ bosh harf balandligi); 12 px dan kichik qilinmaydi.
 */
export function ZornavoWordmark({
  height = 14,
  className,
}: {
  height?: number;
  className?: string;
}) {
  const h = Math.max(12, height);
  return (
    <svg
      role="img"
      aria-label={brand.name}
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

export function BrandLockup({ product, className }: { product: string; className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <ZornavoMark size={30} />
      <span className="flex items-center gap-2">
        <ZornavoWordmark height={13} />
        <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent">
          {product}
        </span>
      </span>
    </span>
  );
}
