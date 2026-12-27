/**
 * Studio fayl yuklash: `POST /studio/uploads` → storage'ga to'g'ridan-to'g'ri PUT (katta audio — multipart,
 * qismlar ketma-ket, progress bilan) → `POST /studio/uploads/:id/complete`. Mock rejimda panel-ui taqlidi.
 * Multipart uchun bucket CORS'ida `ExposeHeaders: ETag` bo'lishi shart (qism ETag'i complete'ga yuboriladi).
 */
import { studioUploadTicketSchema, type UploadKind } from '@zornavo/shared';
import { createApiClient, publicEnv, uploadFile, type ApiClient } from '@zornavo/panel-ui';

export interface StudioUploadParams {
  file: File;
  kind: UploadKind;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

let client: ApiClient | null = null;
function api(): ApiClient | null {
  if (publicEnv.useMocks) return null;
  client ??= createApiClient({ baseUrl: publicEnv.apiUrl });
  return client;
}

function put(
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

export async function studioUpload({
  file,
  kind,
  onProgress,
  signal,
}: StudioUploadParams): Promise<{ uploadId: string }> {
  const c = api();
  if (!c) return uploadFile({ file, kind, api: null, onProgress, signal });
  const contentType = file.type || 'application/octet-stream';
  const ticket = await c.post(
    '/studio/uploads',
    { kind, fileName: file.name, contentType, size: file.size },
    { schema: studioUploadTicketSchema, signal },
  );
  try {
    if (ticket.mode === 'single') {
      await put(ticket.url!, ticket.headers, file, (l) => onProgress?.(l / file.size), signal);
      await c.post(`/studio/uploads/${ticket.uploadId}/complete`, {}, { signal });
    } else {
      const partSize = ticket.partSize!;
      const parts: { partNumber: number; etag: string }[] = [];
      let done = 0;
      for (const p of ticket.parts ?? []) {
        const start = (p.partNumber - 1) * partSize;
        const blob = file.slice(start, Math.min(file.size, start + partSize));
        const etag = await put(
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
      await c.post(`/studio/uploads/${ticket.uploadId}/complete`, { parts }, { signal });
    }
  } catch (e) {
    // Yarim yuklangan faylni tozalash (xato bo'lsa ham asosiy xatoni qaytaramiz).
    void c.delete(`/studio/uploads/${ticket.uploadId}`).catch(() => undefined);
    throw e;
  }
  onProgress?.(1);
  return { uploadId: ticket.uploadId };
}
