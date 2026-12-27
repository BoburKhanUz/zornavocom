'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@zornavo/panel-ui';
import { getApi, rowId, type ResourceKey, type Resources, type Row } from './api';

export function useResource<K extends ResourceKey>(k: K) {
  return useQuery({
    queryKey: ['res', k],
    queryFn: () => getApi().list(k) as Promise<Resources[K]>,
  });
}

/** Optimistik yangilash + "Qaytarish" (Undo) tugmali toast. */
export function useUpdateRow<K extends ResourceKey>(k: K) {
  const qc = useQueryClient();
  const api = getApi();
  const m = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Row<K>> }) => api.update(k, id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ['res', k] });
      const prev = qc.getQueryData<Resources[K]>(['res', k]);
      qc.setQueryData<Row<K>[]>(['res', k], (l) =>
        l?.map((r) => (rowId(k, r) === id ? { ...r, ...patch } : r)),
      );
      return { prev };
    },
    onError: (_e, _v, c) => {
      qc.setQueryData(['res', k], c?.prev);
      toast.error('—');
    },
  });
  return (
    id: string,
    patch: Partial<Row<K>>,
    opts?: { message?: string; undoLabel?: string; before?: Partial<Row<K>> },
  ) => {
    m.mutate({ id, patch });
    if (opts?.message) {
      if (opts.before && opts.undoLabel)
        toast.success(opts.message, {
          action: { label: opts.undoLabel, onClick: () => m.mutate({ id, patch: opts.before! }) },
        });
      else toast.success(opts.message);
    }
  };
}

export function useInvalidate() {
  const qc = useQueryClient();
  return (k: ResourceKey) => qc.invalidateQueries({ queryKey: ['res', k] });
}
