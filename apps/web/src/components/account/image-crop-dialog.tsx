'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { cropRect, panBy, renderCrop, type CropState } from './image-crop';

const VIEWPORT = 280;

/**
 * Kvadrat kesish oynasi: sudrab joylashtirish (sichqoncha, barmoq, strelka tugmalari) va kattalashtirish.
 * Natija — 512 px JPEG `Blob` (`onApply`).
 */
export function ImageCropDialog({
  file,
  round,
  busy,
  onCancel,
  onApply,
}: {
  file: File | null;
  round?: boolean;
  busy?: boolean;
  onCancel(): void;
  onApply(blob: Blob): void;
}) {
  const t = useTranslations('account.profile');
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<CropState>({ zoom: 1, x: 0, y: 0 });
  const preview = useRef<HTMLCanvasElement | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const zoomId = useId();

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setCrop({ zoom: 1, x: 0, y: 0 });
    const el = new Image();
    el.onload = () => setImg(el);
    el.src = url;
    return () => {
      URL.revokeObjectURL(url);
      setImg(null);
    };
  }, [file]);

  const w = img?.naturalWidth ?? 1;
  const h = img?.naturalHeight ?? 1;
  const { sx, sy, size } = cropRect(w, h, crop);

  // Ko'rinish canvas'da: tanlangan fayl havolasi DOM atributiga (`src`) yozilmaydi — faqat piksellari chiziladi.
  useEffect(() => {
    const canvas = preview.current;
    if (!canvas || !img) return;
    const px = Math.round(VIEWPORT * Math.max(1, window.devicePixelRatio || 1));
    canvas.width = px;
    canvas.height = px;
    canvas.getContext('2d')?.drawImage(img, sx, sy, size, size, 0, 0, px, px);
  }, [img, sx, sy, size]);

  const onPointerDown = (e: ReactPointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    if (!drag.current || !img) return;
    const dx = e.clientX - drag.current.x;
    const dy = e.clientY - drag.current.y;
    drag.current = { x: e.clientX, y: e.clientY };
    setCrop((c) => panBy(c, dx, dy, VIEWPORT, w, h));
  };
  const end = () => {
    drag.current = null;
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = 12;
    const d = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }[e.key];
    if (!d || !img) return;
    e.preventDefault();
    setCrop((c) => panBy(c, d[0]!, d[1]!, VIEWPORT, w, h));
  };

  return (
    <Modal
      open={Boolean(file)}
      onClose={onCancel}
      title={t('cropTitle')}
      description={t('cropHint')}
    >
      <div className="mt-5 flex flex-col items-center gap-5">
        <div
          role="img"
          aria-label={t('cropHint')}
          tabIndex={0}
          onKeyDown={onKey}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={end}
          onPointerCancel={end}
          className={`relative cursor-grab touch-none overflow-hidden bg-black/40 ring-2 ring-accent/70 active:cursor-grabbing ${round ? 'rounded-full' : 'rounded-2xl'}`}
          style={{ width: VIEWPORT, height: VIEWPORT }}
        >
          {img && (
            <canvas
              ref={preview}
              aria-hidden
              className="pointer-events-none absolute inset-0 size-full select-none"
            />
          )}
        </div>
        <div className="w-full">
          <label htmlFor={zoomId} className="mb-1.5 block text-sm font-medium text-fg-2">
            {t('zoom')}
          </label>
          <input
            id={zoomId}
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={crop.zoom}
            onChange={(e) => setCrop((c) => ({ ...c, zoom: Number(e.target.value) }))}
            className="w-full accent-[var(--color-accent,#facc15)]"
          />
        </div>
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button
            loading={busy}
            disabled={!img}
            onClick={async () => {
              if (img) onApply(await renderCrop(img, crop));
            }}
          >
            {t('apply')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
