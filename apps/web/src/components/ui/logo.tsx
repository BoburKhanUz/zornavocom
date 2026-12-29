import { brand } from '@zornavo/brand';
import { zornavoWordmark as W } from '@zornavo/brand/logo-wordmark';
import { cn } from '@/lib/utils/cn';

/**
 * ZoʻrNavo belgisi: oq lenta "Z" + oltin "Play" (tasdiqlangan logotip). Shakl o'zgartirilmaydi, ichiga boshqa
 * element qo'shilmaydi. Fayl `packages/brand/assets/logo/mark.svg` nusxasi (test tengligini tekshiradi): vektor
 * 39 KB — har sahifa HTML'iga ikki martadan yozish o'rniga brauzer uni bir marta yuklab keshlaydi.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- statik SVG, optimizatsiya kerak emas
    <img
      src="/brand/logo-mark.svg"
      alt=""
      width={36}
      height={36}
      draggable={false}
      className={cn('size-9 shrink-0', className)}
    />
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
