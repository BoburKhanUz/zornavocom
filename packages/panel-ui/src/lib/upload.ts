/**
 * Fayl yuklash abstraksiyasi: presigned URL -> to'g'ridan-to'g'ri storage'ga PUT (progress bilan) -> complete.
 * Fayl turi va hajmi klientda ham tekshiriladi (API ham qayta tekshiradi).
 */
import {
  UPLOAD_RULES,
  presignUploadResponseSchema,
  studioUploadTicketSchema,
  type UploadKind,
} from '@zornavo/shared';
import type { ApiClient } from './api';

export type FileCheck =
  | { ok: true }
  | { ok: false; reason: 'type' | 'size'; allowed: readonly string[]; maxBytes: number };

export function fileExtension(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function validateFile(
  file: { name: string; type: string; size: number },
  kind: UploadKind,
): FileCheck {
  const rule = UPLOAD_RULES[kind];
  const ext = fileExtension(file.name);
  const typeOk = rule.ext.includes(ext) && (file.type === '' || rule.mime.includes(file.type));
  if (!typeOk) return { ok: false, reason: 'type', allowed: rule.ext, maxBytes: rule.maxBytes };
  if (file.size > rule.maxBytes || file.size === 0)
    return { ok: false, reason: 'size', allowed: rule.ext, maxBytes: rule.maxBytes };
  return { ok: true };
}

export function acceptAttr(kind: UploadKind): string {
  const r = UPLOAD_RULES[kind];
  return [...r.ext.map((e) => `.${e}`), ...r.mime.filter(Boolean)].join(',');
}

export interface UploadParams {
  file: File;
  kind: UploadKind;
  api: ApiClient | null;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

function putWithProgress(
  url: string,
  method: string,
  headers: Record<string, string>,
  file: File,
  onProgress?: (f: number) => void,
  signal?: AbortSignal,
) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`upload ${xhr.status}`));
    xhr.onerror = () => reject(new Error('network'));
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(file);
  });
}

function mockUpload({ file, onProgress, signal }: UploadParams): Promise<{ uploadId: string }> {
  return new Promise((resolve, reject) => {
    const total = Math.min(3500, 900 + file.size / 40000);
    const started = Date.now();
    const shouldFail = /fail|xato/i.test(file.name);
    const timer = setInterval(() => {
      const f = Math.min(1, (Date.now() - started) / total);
      onProgress?.(f);
      if (shouldFail && f > 0.45) {
        clearInterval(timer);
        reject(new Error('network'));
      } else if (f >= 1) {
        clearInterval(timer);
        resolve({ uploadId: `upl_${Math.random().toString(36).slice(2, 10)}` });
      }
    }, 120);
    signal?.addEventListener('abort', () => {
      clearInterval(timer);
      reject(new DOMException('aborted', 'AbortError'));
    });
  });
}

export async function uploadFile(params: UploadParams): Promise<{ uploadId: string }> {
  const { file, kind, api, onProgress, signal } = params;
  if (!api) return mockUpload(params);
  const presign = await api.post(
    '/uploads/presign',
    { kind, fileName: file.name, contentType: file.type, size: file.size },
    { schema: presignUploadResponseSchema, signal },
  );
  await putWithProgress(presign.url, presign.method, presign.headers, file, onProgress, signal);
  await api.post('/uploads/complete', { uploadId: presign.uploadId }, { signal });
  return { uploadId: presign.uploadId };
}

export function readImageSize(file: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image'));
    };
    img.src = url;
  });
}

export function readAudioDuration(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      resolve(Number.isFinite(a.duration) ? a.duration : 0);
      URL.revokeObjectURL(url);
    };
    a.onerror = () => {
      resolve(0);
      URL.revokeObjectURL(url);
    };
    a.src = url;
  });
}

const EXT_MIME: Record<string, string> = {
  wav: 'audio/wav',
  flac: 'audio/flac',
  mp3: 'audio/mpeg',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

/** Brauzer turini aniqlay olmasa (ko'pincha .flac) — kengaytmadan olinadi, aks holda API faylni rad etardi. */
export function uploadContentType(file: { name: string; type: string }): string {
  return file.type || EXT_MIME[fileExtension(file.name)] || 'application/octet-stream';
}

function putPart(
  url: string,
  headers: Record<string, string>,
  body: Blob,
  onProgress?: (loaded: number) => void,
  signal?: AbortSignal,
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve(xhr.getResponseHeader('ETag'))
        : reject(new Error(`upload ${xhr.status}`));
    xhr.onerror = () => reject(new Error('network'));
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(body);
  });
}

/**
 * Bilet orqali yuklash: `POST {basePath}` → storage'ga to'g'ridan-to'g'ri PUT (katta audio/video — multipart, qismlar
 * ketma-ket) → `POST {basePath}/:id/complete`. `basePath`: `/studio/uploads` yoki `/admin/catalog/uploads`.
 * Multipart uchun bucket CORS'ida `ExposeHeaders: ETag` bo'lishi shart (qism ETag'i complete'ga yuboriladi).
 */
export async function ticketUpload(p: UploadParams & { basePath: string }): Promise<{
  uploadId: string;
}> {
  const { file, kind, api: c, onProgress, signal, basePath } = p;
  if (!c) return mockUpload(p);
  const ticket = await c.post(
    basePath,
    { kind, fileName: file.name, contentType: uploadContentType(file), size: file.size },
    { schema: studioUploadTicketSchema, signal },
  );
  try {
    if (ticket.mode === 'single') {
      await putPart(ticket.url!, ticket.headers, file, (l) => onProgress?.(l / file.size), signal);
      await c.post(`${basePath}/${ticket.uploadId}/complete`, {}, { signal });
    } else {
      const partSize = ticket.partSize!;
      const parts: { partNumber: number; etag: string }[] = [];
      let done = 0;
      for (const p of ticket.parts ?? []) {
        const start = (p.partNumber - 1) * partSize;
        const blob = file.slice(start, Math.min(file.size, start + partSize));
        const etag = await putPart(
          p.url,
          {},
          blob,
          (l) => onProgress?.((done + l) / file.size),
          signal,
        );
        if (!etag) throw new Error('etag');
        parts.push({ partNumber: p.partNumber, etag });
        done += blob.size;
      }
      await c.post(`${basePath}/${ticket.uploadId}/complete`, { parts }, { signal });
    }
  } catch (e) {
    // Yarim yuklangan faylni tozalash (xato bo'lsa ham asosiy xatoni qaytaramiz).
    void c.delete(`${basePath}/${ticket.uploadId}`).catch(() => undefined);
    throw e;
  }
  onProgress?.(1);
  return { uploadId: ticket.uploadId };
}
