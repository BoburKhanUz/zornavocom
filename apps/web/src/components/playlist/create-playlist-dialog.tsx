'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useCreatePlaylist } from '@/hooks/use-library';
import { useUi } from '@/stores/ui';

export function CreatePlaylistDialog() {
  const t = useTranslations('playlist');
  const tc = useTranslations('common');
  const open = useUi((s) => s.createPlaylistOpen);
  const trackId = useUi((s) => s.createPlaylistTrackId);
  const close = useUi((s) => s.closeCreatePlaylist);
  const [title, setTitle] = useState('');
  const create = useCreatePlaylist();
  const router = useRouter();
  const id = useId();

  return (
    <Modal open={open} onClose={close} title={t('createTitle')}>
      <form
        className="mt-6 space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          const v = title.trim();
          if (!v) return;
          create.mutate(
            { title: v, trackId },
            {
              onSuccess: (p) => {
                close();
                setTitle('');
                if (!trackId) router.push(`/playlist/${p.id}`);
              },
            },
          );
        }}
      >
        <div>
          <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-fg-2">
            {t('name')}
          </label>
          <input
            id={id}
            data-autofocus
            value={title}
            maxLength={100}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('namePlaceholder')}
            className="h-12 w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 text-base outline-none placeholder:text-fg-3 focus:border-accent focus-visible:outline-none"
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            {tc('cancel')}
          </Button>
          <Button type="submit" loading={create.isPending} disabled={!title.trim()}>
            {tc('create')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
