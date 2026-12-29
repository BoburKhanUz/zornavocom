'use client';

import { UserRound } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils/cn';
import { safeUrl } from '@/lib/utils/safe-url';
import { imageSrc } from './image-crop';

/** Foydalanuvchi rasmi; rasm yo'q yoki yuklanmasa — ism harfi yoki odam belgisi. */
export function Avatar({
  name,
  url: raw,
  size = 96,
  preview,
  className,
}: {
  name: string;
  url: string | null;
  size?: number;
  /** Hozirgina tanlangan rasm (brauzer ichidagi `blob:` havola) — server tayyorlaguncha ko'rinadi. */
  preview?: string | null;
  className?: string;
}) {
  const url = preview ?? imageSrc(raw, safeUrl);
  const [failed, setFailed] = useState<string | null>(null);
  return url && failed !== url ? (
    // eslint-disable-next-line @next/next/no-img-element -- foydalanuvchi rasmi (CDN/imzolangan URL)
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      onError={() => setFailed(url)}
      className={cn('shrink-0 rounded-full object-cover', className)}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent to-accent-deep font-extrabold text-on-accent',
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {/* Ism o'rnida telefon raqami turgan bo'lsa «+» emas, odam belgisi */}
      {/^\p{L}/u.test(name.trim()) ? (
        name.trim()[0]!.toUpperCase()
      ) : (
        <UserRound style={{ width: size * 0.5, height: size * 0.5 }} />
      )}
    </span>
  );
}
