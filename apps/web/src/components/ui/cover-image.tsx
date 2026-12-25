'use client';

import { useState } from 'react';
import { Disc3, User } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { safeUrl } from '@/lib/utils/safe-url';

interface CoverImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  rounded?: 'sm' | 'md' | 'lg' | 'full';
  kind?: 'cover' | 'artist';
  priority?: boolean;
  sizes?: string;
}

/**
 * Progressiv yuklanadigan muqova: avval xira fon (skeleton), rasm yuklangach silliq ko'rinadi.
 * URL faqat http(s) yoki nisbiy bo'lishi mumkin (safeUrl).
 */
export function CoverImage({
  src,
  alt,
  className,
  rounded = 'md',
  kind = 'cover',
  priority,
}: CoverImageProps) {
  const url = safeUrl(src);
  // Holat manzilga bog'langan: trek almashganda oldingi rasmning "yuklangan/xato" holati yangisiga o'tmaydi
  // (aks holda bitta xato rasmdan keyin pleyer paneli muqovasi doim bo'sh qolardi).
  const [state, setState] = useState<{ url: string | null; loaded: boolean; failed: boolean }>({
    url,
    loaded: false,
    failed: false,
  });
  const current = state.url === url ? state : { url, loaded: false, failed: false };
  const loaded = current.loaded;
  const failed = current.failed;
  const setLoaded = () => setState({ url, loaded: true, failed: false });
  const setFailed = () => setState({ url, loaded: false, failed: true });
  // Keshdagi rasm (masalan sahifadagi muqova) darhol ko'rinadi — onLoad kutilmaydi.
  const imgRef = (img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth > 0 && !loaded) setLoaded();
  };
  const radius = { sm: 'rounded-sm', md: 'rounded-md', lg: 'rounded-lg', full: 'rounded-full' }[
    rounded
  ];
  const FallbackIcon = kind === 'artist' ? User : Disc3;

  return (
    <div className={cn('relative aspect-square overflow-hidden bg-elevated', radius, className)}>
      {(!loaded || failed || !url) && (
        <div
          className={cn(
            'absolute inset-0 flex items-center justify-center',
            url && !failed && 'skeleton',
          )}
        >
          {(!url || failed) && <FallbackIcon className="size-1/3 text-white/20" aria-hidden />}
        </div>
      )}
      {url && !failed && (
        // eslint-disable-next-line @next/next/no-img-element -- CDN rasmlari, o'lchami konteynerdan
        <img
          src={url}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding="async"
          draggable={false}
          ref={imgRef}
          onLoad={setLoaded}
          onError={setFailed}
          className={cn(
            'absolute inset-0 size-full object-cover transition-[opacity,filter,transform] duration-500 ease-out',
            loaded ? 'opacity-100 blur-0' : 'scale-105 opacity-0 blur-md',
          )}
        />
      )}
    </div>
  );
}
