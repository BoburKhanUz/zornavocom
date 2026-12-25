'use client';
import { useState } from 'react';
import { FileText } from 'lucide-react';
import { FileDrop, UploadRow } from '@zornavo/panel-ui';
import { studioUpload } from '@/lib/upload';

interface Doc {
  id: string;
  file: File;
  status: 'uploading' | 'done' | 'error';
  progress: number;
  uploadId?: string;
}

export function useDocs() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const start = async (d: Doc) => {
    setDocs((l) => l.map((x) => (x.id === d.id ? { ...x, status: 'uploading', progress: 0 } : x)));
    try {
      const { uploadId } = await studioUpload({
        file: d.file,
        kind: 'document',
        onProgress: (p) =>
          setDocs((l) => l.map((x) => (x.id === d.id ? { ...x, progress: p } : x))),
      });
      setDocs((l) =>
        l.map((x) => (x.id === d.id ? { ...x, status: 'done', progress: 1, uploadId } : x)),
      );
    } catch {
      setDocs((l) => l.map((x) => (x.id === d.id ? { ...x, status: 'error' } : x)));
    }
  };
  const add = (files: File[]) => {
    const created = files.map((file) => ({
      id: Math.random().toString(36).slice(2),
      file,
      status: 'uploading' as const,
      progress: 0,
    }));
    setDocs((l) => [...l, ...created]);
    created.forEach((d) => void start(d));
  };
  return {
    docs,
    add,
    retry: start,
    remove: (id: string) => setDocs((l) => l.filter((d) => d.id !== id)),
    ids: docs.filter((d) => d.uploadId).map((d) => d.uploadId!),
  };
}

export function Docs({
  hook,
  label,
  hint,
  error,
}: {
  hook: ReturnType<typeof useDocs>;
  label: string;
  hint: string;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium text-fg">{label}</p>
      <p className="text-xs text-fg-subtle">{hint}</p>
      <FileDrop kind="document" multiple compact onFiles={hook.add} />
      {hook.docs.map((d) => (
        <UploadRow
          key={d.id}
          name={d.file.name}
          size={d.file.size}
          status={d.status}
          progress={d.progress}
          icon={<FileText className="size-4" />}
          onRetry={() => hook.retry(d)}
          onRemove={() => hook.remove(d.id)}
        />
      ))}
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
