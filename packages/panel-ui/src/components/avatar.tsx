import { cn } from '../lib/cn';

const PALETTE = [
  'from-amber-400 to-orange-600',
  'from-sky-400 to-blue-700',
  'from-emerald-400 to-teal-700',
  'from-fuchsia-400 to-purple-700',
  'from-rose-400 to-red-700',
  'from-lime-400 to-green-700',
];

function hash(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}

/** Rasm bo'lmasa — ism bosh harflari va barqaror gradient. Muqovalar uchun ham (square). */
export function Avatar({
  name,
  src,
  size = 36,
  square,
  className,
}: {
  name: string;
  src?: string | null;
  size?: number;
  square?: boolean;
  className?: string;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.36) };
  if (src) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        style={style}
        className={cn('shrink-0 object-cover', square ? 'rounded-md' : 'rounded-full', className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      style={style}
      className={cn(
        'inline-flex shrink-0 items-center justify-center bg-gradient-to-br font-bold text-white/95',
        PALETTE[hash(name) % PALETTE.length],
        square ? 'rounded-md' : 'rounded-full',
        className,
      )}
    >
      {initials || '•'}
    </span>
  );
}
