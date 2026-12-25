'use client';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { CheckCircle2, FileAudio, RotateCcw, UploadCloud, X, AlertCircle } from 'lucide-react';
import { UPLOAD_RULES, type UploadKind } from '@zornavo/shared';
import { acceptAttr, validateFile } from '../lib/upload';
import { formatBytes } from '../lib/format';
import { useI18n } from '../i18n/provider';
import { cn } from '../lib/cn';
import { Button } from './button';
import { Progress } from './card';
import type { UploadStatus } from '../hooks/use-upload';

export function FileDrop({
  kind,
  onFiles,
  multiple,
  title,
  className,
  compact,
  disabled,
  children,
}: {
  kind: UploadKind;
  onFiles: (files: File[]) => void;
  multiple?: boolean;
  title?: ReactNode;
  className?: string;
  compact?: boolean;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rule = UPLOAD_RULES[kind];
  const types = rule.ext.map((e) => e.toUpperCase()).join(', ');

  const handle = (list: FileList | null) => {
    if (!list?.length) return;
    const ok: File[] = [];
    for (const f of Array.from(list)) {
      const c = validateFile(f, kind);
      if (!c.ok) {
        setError(
          c.reason === 'type'
            ? t('upload.invalidType', { types })
            : t('upload.tooLarge', { max: formatBytes(c.maxBytes) }),
        );
        return;
      }
      ok.push(f);
    }
    setError(null);
    onFiles(multiple ? ok : ok.slice(0, 1));
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!disabled) handle(e.dataTransfer.files);
  };

  return (
    <div className={className}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          'relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed text-center transition-colors',
          compact ? 'gap-1 px-4 py-5' : 'gap-2 px-6 py-10',
          over
            ? 'border-accent bg-accent/5'
            : error
              ? 'border-danger/60'
              : 'border-line-strong hover:border-white/25',
          disabled && 'pointer-events-none opacity-50',
        )}
      >
        {children ?? (
          <>
            <UploadCloud
              className={cn('text-fg-subtle', compact ? 'size-6' : 'size-9')}
              aria-hidden
            />
            {title && <p className="text-sm font-semibold text-fg">{title}</p>}
            <p className="text-sm text-fg-muted">
              {t('upload.drop')}{' '}
              <button
                type="button"
                onClick={() => input.current?.click()}
                className="font-semibold text-accent underline-offset-4 hover:underline"
              >
                {t('upload.browse')}
              </button>
            </p>
            <p className="text-xs text-fg-subtle">
              {t('upload.allowed', { types, max: formatBytes(rule.maxBytes) })}
            </p>
          </>
        )}
        <input
          ref={input}
          type="file"
          className="sr-only"
          tabIndex={-1}
          accept={acceptAttr(kind)}
          multiple={multiple}
          onChange={(e) => {
            handle(e.target.files);
            e.target.value = '';
          }}
          aria-label={typeof title === 'string' ? title : t('upload.browse')}
        />
      </div>
      {error && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs text-red-400">
          <AlertCircle className="size-3.5" aria-hidden /> {error}
        </p>
      )}
    </div>
  );
}

export function UploadRow({
  name,
  size,
  status,
  progress,
  onRetry,
  onCancel,
  onRemove,
  icon,
}: {
  name: string;
  size?: number;
  status: UploadStatus;
  progress: number;
  onRetry?: () => void;
  onCancel?: () => void;
  onRemove?: () => void;
  icon?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div
      className={cn(
        'flex items-center gap-3 rounded-lg border px-3 py-2.5',
        status === 'error' ? 'border-danger/40 bg-danger/5' : 'border-line bg-bg-raised',
      )}
    >
      <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-white/5 text-fg-subtle">
        {icon ?? <FileAudio className="size-4" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-medium text-fg">{name}</p>
          <span className="shrink-0 text-xs text-fg-subtle">{size ? formatBytes(size) : ''}</span>
        </div>
        {status === 'uploading' && (
          <div className="mt-1.5 flex items-center gap-2">
            <Progress value={progress} label={name} className="flex-1" />
            <span className="tabular w-10 text-right text-xs text-fg-muted">
              {Math.round(progress * 100)}%
            </span>
          </div>
        )}
        {status === 'done' && (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-emerald-400">
            <CheckCircle2 className="size-3.5" aria-hidden /> {t('upload.done')}
          </p>
        )}
        {status === 'error' && (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-red-400" role="alert">
            <AlertCircle className="size-3.5" aria-hidden /> {t('upload.failed')}
          </p>
        )}
      </div>
      {status === 'error' && onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RotateCcw /> {t('upload.retry')}
        </Button>
      )}
      {status === 'uploading' && onCancel && (
        <Button size="icon-sm" variant="ghost" onClick={onCancel} aria-label={t('upload.cancel')}>
          <X />
        </Button>
      )}
      {status !== 'uploading' && onRemove && (
        <Button size="icon-sm" variant="ghost" onClick={onRemove} aria-label={t('common.remove')}>
          <X />
        </Button>
      )}
    </div>
  );
}
