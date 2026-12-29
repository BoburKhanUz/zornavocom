'use client';

import { useState } from 'react';
import { Disc3, User } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { coverSrcSet } from '@/lib/utils/cover-variants';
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
  sizes = '180px',
}: CoverImageProps) {
  const url = safeUrl(src);
  // Holat manzilga bog'langan: trek almashganda oldingi rasmning "yuklangan/xato" holati yangisiga o'tmaydi
  // (aks holda bitta xato rasmdan keyin pleyer paneli muqovasi doim bo'sh qolardi).
  const [state, setState] = useState({ url, loaded: false, failed: false, plain: false });
  const current = state.url === url ? state : { url, loaded: false, failed: false, plain: false };
  const { loaded, failed, plain } = current;
  // Kichik asl rasmda kerakli WebP nusxasi bo'lmasligi mumkin — avval asl havolaga qaytamiz, keyingina xato.
  const srcSet = plain ? null : coverSrcSet(url);
  const setLoaded = () => setState({ ...current, loaded: true });
  const setFailed = () =>
    setState(srcSet ? { ...current, plain: true } : { ...current, loaded: false, failed: true });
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
          srcSet={srcSet ?? undefined}
          // Kech yuklanadigan rasmda brauzer haqiqiy kenglikni o'zi oladi (`auto`), qolganida berilgan o'lcham.
          sizes={srcSet ? (priority ? sizes : `auto, ${sizes}`) : undefined}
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
            // Ustuvor rasm serverdan kelgan zahoti ko'rinadi (LCP) — JavaScript'ni kutmaydi.
            loaded || priority ? 'opacity-100 blur-0' : 'scale-105 opacity-0 blur-md',
          )}
        />
      )}
    </div>
  );
}
