'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Toaster as SonnerToaster, toast } from 'sonner';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ShieldCheck, FlaskConical } from 'lucide-react';
import { Dialog, DialogContent } from './dialog';
import { Button } from './button';
import { Input } from './input';
import { StepUpForm, type StepUpEntryMode, type StepUpMethod } from './step-up-form';
import { normalizeRecoveryCode } from './recovery-codes';
import { useI18n } from '../i18n/provider';
import { TooltipProvider } from './menu';
import { setOverloadedHandler, setStepUpHandler } from '../lib/api';
import { apiErrorText } from '../lib/validation-text';

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // 503 OVERLOADED / 429: API klienti Retry-After bo'yicha allaqachon takrorlagan — bu yerda yana urinilmaydi.
            retry: (count, e) =>
              count < 1 &&
              !(
                e instanceof Error &&
                'code' in e &&
                ((e as { code?: string }).code === 'OVERLOADED' ||
                  (e as { status?: number }).status === 429)
              ),
            staleTime: 30_000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>{children}</TooltipProvider>
    </QueryClientProvider>
  );
}

export function Toaster() {
  const { t } = useI18n();
  // API qayta urinishlardan keyin ham band — `apiErrors.OVERLOADED` (4 til); bir nechta so'rov bir vaqtda
  // taslim bo'lsa bitta toast (sonner id bo'yicha almashtiradi).
  useEffect(
    () =>
      setOverloadedHandler(
        () => void toast.error(t('apiErrors.OVERLOADED'), { id: 'api-overloaded' }),
      ),
    [t],
  );
  return (
    <SonnerToaster
      theme="dark"
      position="bottom-right"
      closeButton
      containerAriaLabel={t('common.notifications')}
      toastOptions={{
        closeButtonAriaLabel: t('common.closeToast'),
        classNames: {
          toast: '!bg-bg-overlay !border !border-line-strong !text-fg !rounded-xl !shadow-pop',
          description: '!text-fg-muted',
          actionButton: '!bg-accent !text-accent-fg !font-semibold',
        },
      }}
    />
  );
}

/** Muvaffaqiyat xabari "Qaytarish" tugmasi bilan (tasdiqlash dialogi o'rniga). */
export function toastUndo(message: string, undoLabel: string, onUndo: () => void) {
  toast.success(message, { action: { label: undoLabel, onClick: onUndo }, duration: 6000 });
}
export { toast };

/**
 * Tasdiqlash dialogi. `onConfirm` Promise qaytarsa: bajarilguncha tugma "yuklanmoqda" holatida (ikki marta bosish
 * bo'lmaydi) va rad etilsa (API xatosi) — lokalizatsiya qilingan toast; dialog ochiq qoladi.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  danger = true,
  requireText,
  children,
  loading,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => unknown;
  danger?: boolean;
  requireText?: string;
  children?: ReactNode;
  loading?: boolean;
}) {
  const { t } = useI18n();
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);
  const confirm = async () => {
    if (pending) return;
    const result = onConfirm();
    if (!result || typeof (result as Promise<unknown>).then !== 'function') return;
    setPending(true);
    try {
      await result;
    } catch (e) {
      toast.error(apiErrorText(t as never, e));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={title}
        description={description}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {cancelLabel}
            </Button>
            <Button
              variant={danger ? 'danger' : 'primary'}
              onClick={() => void confirm()}
              loading={loading || pending}
              disabled={!!requireText && typed !== requireText}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        {children}
        {requireText && (
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-label={requireText}
            placeholder={requireText}
            autoComplete="off"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------- Step-up (muhim amal oldidan qayta tasdiqlash) ----------
/** `force` — API `STEP_UP_REQUIRED` qaytarganda: lokal 5 daqiqalik kesh e'tiborga olinmaydi. */
type StepUpFn = (action: string, force?: boolean) => Promise<boolean>;
const StepUpCtx = createContext<StepUpFn | null>(null);

/**
 * Qayta tasdiqlash (step-up) dialogi. `verify` API'da sessiyani qayta tasdiqlaydi (POST /auth/step-up);
 * token qaytmaydi va saqlanmaydi. Provider API klientiga handler sifatida ham ulanadi: server
 * `403 STEP_UP_REQUIRED` qaytarsa dialog ochiladi va asl so'rov tasdiqdan keyin takrorlanadi.
 *
 * `verifyRecovery` berilsa (2FA yoqilgan akkaunt) — "Tiklash kodi bilan tasdiqlash" havolasi: autentifikator/SMS
 * o'rniga bir martalik zaxira kod (`abcd-efgh`, normallashtirilgan holda yuboriladi). API kodni bir marta
 * ishlatadi, audit va xavfsizlik xabarini yozadi (login 2FA bilan bir xil).
 */
export function StepUpProvider({
  verify,
  verifyRecovery,
  method = 'totp',
  mock,
  onRequest,
  onlyActions,
  children,
}: {
  verify: (code: string, action: string) => Promise<boolean>;
  verifyRecovery?: (code: string, action: string) => Promise<boolean>;
  method?: StepUpMethod;
  /**
   * Berilsa — oldindan faqat shu amallarda so'raladi. Qolganlarida qaror serverniki: u `STEP_UP_REQUIRED` qaytarsa
   * dialog ochiladi va so'rov takrorlanadi.
   */
  onlyActions?: readonly string[];
  mock?: boolean;
  onRequest?: (action: string) => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<StepUpEntryMode>('code');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ action: string; resolve: (ok: boolean) => void } | null>(null);
  const validUntil = useRef(0);
  const recovery = mode === 'recovery' && !!verifyRecovery;

  const require: StepUpFn = useCallback(
    (action, force = false) => {
      if (!force && onlyActions && !onlyActions.includes(action)) return Promise.resolve(true);
      if (!force && Date.now() < validUntil.current) return Promise.resolve(true);
      if (force) validUntil.current = 0;
      // Oldingi ochiq so'rov bo'lsa, u bekor qilinadi (bitta dialog).
      pending.current?.resolve(false);
      return new Promise<boolean>((resolve) => {
        pending.current = { action, resolve };
        onRequest?.(action);
        setCode('');
        setError(null);
        setMode('code');
        setOpen(true);
      });
    },
    [onRequest, onlyActions],
  );

  const switchMode = (next: StepUpEntryMode) => {
    setMode(next);
    setCode('');
    setError(null);
  };

  const submit = async (value = code) => {
    if (!pending.current || busy) return;
    let toSend = value;
    if (recovery) {
      const normalized = normalizeRecoveryCode(value);
      if (!normalized) return setError(t('mfaRecovery.invalidFormat'));
      toSend = normalized;
    } else if (method === 'password' ? !value : value.length !== 6) return;
    setBusy(true);
    const check = recovery ? verifyRecovery : verify;
    const ok = await check(toSend, pending.current.action).catch(() => false);
    setBusy(false);
    if (!ok) {
      setError(
        t(
          recovery
            ? 'stepUp.recoveryFailed'
            : method === 'password'
              ? 'stepUp.passwordFailed'
              : 'stepUp.failed',
        ),
      );
      setCode('');
      return;
    }
    // API step-up oynasi (StepUp() standart 300 s) bilan mos; server baribir o'zi tekshiradi.
    validUntil.current = Date.now() + 4 * 60_000;
    pending.current?.resolve(true);
    pending.current = null;
    setOpen(false);
  };

  useEffect(() => setStepUpHandler(() => require('session', true)), [require]);

  const description = recovery
    ? t('stepUp.descriptionRecovery')
    : method === 'password'
      ? t('stepUp.descriptionPassword')
      : method === 'sms'
        ? t('stepUp.descriptionSms')
        : t('stepUp.description');
  return (
    <StepUpCtx.Provider value={require}>
      {children}
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!o) {
            pending.current?.resolve(false);
            pending.current = null;
          }
          setOpen(o);
        }}
      >
        <DialogContent
          title={
            <span className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-accent" /> {t('stepUp.title')}
            </span>
          }
          description={description}
          footer={
            <Button
              onClick={() => submit()}
              loading={busy}
              disabled={recovery || method === 'password' ? !code.trim() : code.length !== 6}
            >
              {t('stepUp.confirm')}
            </Button>
          }
        >
          <StepUpForm
            method={method}
            mode={mode}
            onModeChange={switchMode}
            code={code}
            onCodeChange={(v) => {
              setCode(v);
              if (recovery || method === 'password') setError(null);
            }}
            onSubmit={(v) => void submit(v)}
            error={error}
            busy={busy}
            mock={mock}
            canUseRecovery={!!verifyRecovery}
          />
        </DialogContent>
      </Dialog>
    </StepUpCtx.Provider>
  );
}

export function useStepUp(): StepUpFn {
  const v = useContext(StepUpCtx);
  if (!v) throw new Error('StepUpProvider topilmadi');
  return v;
}

// ---------- Faolsizlik taymeri ----------
export function IdleTimeout({
  timeoutMs,
  warnMs = 60_000,
  onTimeout,
}: {
  timeoutMs: number;
  warnMs?: number;
  onTimeout: () => void;
}) {
  const { t } = useI18n();
  const last = useRef(Date.now());
  const [remaining, setRemaining] = useState<number | null>(null);
  useEffect(() => {
    const bump = () => {
      if (remaining === null) last.current = Date.now();
    };
    const events = ['mousemove', 'keydown', 'pointerdown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const id = setInterval(() => {
      const idle = Date.now() - last.current;
      if (idle >= timeoutMs) {
        clearInterval(id);
        onTimeout();
      } else if (idle >= timeoutMs - warnMs) setRemaining(Math.ceil((timeoutMs - idle) / 1000));
    }, 1000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(id);
    };
  }, [timeoutMs, warnMs, onTimeout, remaining]);
  return (
    <Dialog open={remaining !== null} onOpenChange={() => undefined}>
      <DialogContent
        hideClose
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        title={t('idle.title')}
        description={t('idle.body', { sec: remaining ?? 0 })}
        footer={
          <>
            <Button variant="secondary" onClick={onTimeout}>
              {t('idle.logout')}
            </Button>
            <Button
              onClick={() => {
                last.current = Date.now();
                setRemaining(null);
              }}
            >
              {t('idle.stay')}
            </Button>
          </>
        }
      />
    </Dialog>
  );
}

export function MockBanner() {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-center gap-2 border-b border-accent/20 bg-accent/[0.07] px-4 py-1.5 text-xs font-medium text-amber-200">
      <FlaskConical className="size-3.5" aria-hidden />
      {t('common.mockBanner')}
    </div>
  );
}
