'use client';
import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { Input, cn } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import type { PickOption } from '@/lib/api-ext/gaps';

/**
 * Qidiruv bilan tanlash (artist, trek, leybl). `search` — server qidiruvi (debounce 250 ms).
 * Tanlangan qiymat chip ko'rinishida; × bilan tozalanadi. Klaviatura: ↑/↓, Enter, Escape.
 */
export function EntityPicker({
  kind,
  value,
  onChange,
  search,
  placeholder,
  className,
  exclude,
  label,
}: {
  kind: 'artist' | 'track' | 'album' | 'video' | 'label';
  value: PickOption | null;
  onChange: (v: PickOption | null) => void;
  search: (q: string) => Promise<PickOption[]>;
  placeholder?: string;
  className?: string;
  /** Roʻyxatda koʻrsatilmaydiganlar (allaqachon tanlangan). */
  exclude?: string[];
  /** Ekran oʻquvchi uchun nom (yonida yorligʻi boʻlmasa). */
  label?: string;
}) {
  const { t } = useT();
  const listId = useId();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  useEffect(() => {
    const h = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(h);
  }, [text]);
  const res = useQuery({
    queryKey: ['entity-picker', kind, q],
    queryFn: () => search(q),
    enabled: open && !value,
  });
  const opts = (res.data ?? []).filter((o) => !exclude?.includes(o.id));
  if (value) {
    return (
      <div
        className={cn(
          'flex min-h-11 items-center gap-2 rounded-lg border border-line-strong bg-bg px-3 text-sm',
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate text-fg">
          {value.name}
          {value.hint && <span className="text-fg-subtle"> · {value.hint}</span>}
        </span>
        <button
          type="button"
          className="-mr-2 inline-flex size-8 items-center justify-center [@media(pointer:coarse)]:size-11 rounded-md text-fg-subtle hover:bg-bg-hover hover:text-fg"
          aria-label={t('xGaps.common.clear')}
          onClick={() => {
            onChange(null);
            setText('');
          }}
        >
          <X className="size-4" />
        </button>
      </div>
    );
  }
  const pick = (o: PickOption) => {
    onChange(o);
    setOpen(false);
  };
  return (
    <div className={cn('relative', className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
        aria-hidden
      />
      <Input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={label}
        className="pl-9"
        value={text}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHi((h) => Math.min(opts.length - 1, h + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHi((h) => Math.max(0, h - 1));
          } else if (e.key === 'Enter' && opts[hi]) {
            e.preventDefault();
            pick(opts[hi]!);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-lg border border-line-strong bg-bg-overlay py-1 shadow-pop"
        >
          {res.isLoading && (
            <li className="px-3 py-2 text-sm text-fg-subtle">{t('common.loading')}</li>
          )}
          {!res.isLoading && !opts.length && (
            <li className="px-3 py-2 text-sm text-fg-subtle">{t('common.noResults')}</li>
          )}
          {opts.map((o, i) => (
            <li key={o.id} role="option" aria-selected={i === hi}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                className={cn(
                  'flex w-full min-h-10 [@media(pointer:coarse)]:min-h-11 items-center gap-2 px-3 text-left text-sm',
                  i === hi ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-white/[0.04]',
                )}
              >
                <span className="truncate">{o.name}</span>
                {o.hint && <span className="truncate text-xs text-fg-subtle">{o.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
