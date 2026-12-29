'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { useToasts } from '@/stores/toast';

export function Toaster() {
  const t = useTranslations('toast');
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  return (
    <div
      aria-live="polite"
      aria-relevant="additions"
      className="print:hidden pointer-events-none fixed inset-x-0 bottom-[calc(var(--mobile-nav-h)+var(--mini-player-h)+env(safe-area-inset-bottom)+16px)] z-[95] flex flex-col items-center gap-2 px-3 md:bottom-[calc(var(--player-h)+16px)]"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <m.div
            key={toast.id}
            layout
            role={toast.tone === 'error' ? 'alert' : 'status'}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
            transition={{ type: 'spring', stiffness: 500, damping: 36 }}
            className={cn(
              'pointer-events-auto flex min-h-12 w-full max-w-md items-center gap-3 rounded-xl px-4 py-2 text-sm font-medium shadow-pop',
              toast.tone === 'error'
                ? 'bg-[#3b1219] text-white ring-1 ring-danger/40'
                : 'bg-white text-bg',
            )}
          >
            {toast.tone === 'error' ? (
              <AlertCircle className="size-5 shrink-0 text-danger" aria-hidden />
            ) : (
              <CheckCircle2 className="size-5 shrink-0 text-emerald-600" aria-hidden />
            )}
            <span className="min-w-0 flex-1">{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action!.onClick();
                  dismiss(toast.id);
                }}
                className={cn(
                  'shrink-0 rounded-full px-3 py-1.5 text-sm font-bold',
                  toast.tone === 'error'
                    ? 'text-accent hover:bg-white/10'
                    : 'text-bg hover:bg-black/5 underline-offset-2 hover:underline',
                )}
              >
                {toast.action.label}
              </button>
            )}
            <button
              type="button"
              aria-label={t('dismiss')}
              onClick={() => dismiss(toast.id)}
              className="-mr-2 inline-flex size-8 shrink-0 items-center justify-center rounded-full opacity-60 hover:opacity-100"
            >
              <X className="size-4" aria-hidden />
            </button>
          </m.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
