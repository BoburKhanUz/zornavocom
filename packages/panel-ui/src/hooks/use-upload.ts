'use client';
import { useCallback, useRef, useState } from 'react';
import type { UploadKind } from '@zornavo/shared';
import { uploadFile } from '../lib/upload';
import type { ApiClient } from '../lib/api';

export type UploadStatus = 'idle' | 'uploading' | 'done' | 'error';
export interface UploadState {
  status: UploadStatus;
  progress: number;
  uploadId: string | null;
  file: File | null;
}

/** Bitta fayl yuklash holati: progress, qayta urinish, bekor qilish. */
export function useUpload(
  kind: UploadKind,
  api: ApiClient | null,
  onDone?: (uploadId: string, file: File) => void,
) {
  const [state, setState] = useState<UploadState>({
    status: 'idle',
    progress: 0,
    uploadId: null,
    file: null,
  });
  const ctrl = useRef<AbortController | null>(null);
  const start = useCallback(
    async (file: File) => {
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      setState({ status: 'uploading', progress: 0, uploadId: null, file });
      try {
        const { uploadId } = await uploadFile({
          file,
          kind,
          api,
          signal: c.signal,
          onProgress: (p) => setState((s) => ({ ...s, progress: p })),
        });
        setState({ status: 'done', progress: 1, uploadId, file });
        onDone?.(uploadId, file);
      } catch (e) {
        if ((e as Error).name === 'AbortError')
          setState({ status: 'idle', progress: 0, uploadId: null, file: null });
        else setState((s) => ({ ...s, status: 'error' }));
      }
    },
    [kind, api, onDone],
  );
  const retry = useCallback(() => state.file && start(state.file), [state.file, start]);
  const cancel = useCallback(() => ctrl.current?.abort(), []);
  const reset = useCallback(
    () => setState({ status: 'idle', progress: 0, uploadId: null, file: null }),
    [],
  );
  return { ...state, start, retry, cancel, reset, setState };
}
