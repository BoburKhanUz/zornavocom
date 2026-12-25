import { BottomSheet } from '@/components/ui/BottomSheet';
import { useRetained } from '@/lib/useRetained';
import { useSheet } from '@/stores/sheet';
import { CreatePlaylistSheet } from './CreatePlaylistSheet';
import { QueueSheet } from './QueueSheet';
import { LanguageSheet, QualitySheet, SleepTimerSheet } from './SettingsSheets';
import { TrackActions } from './TrackActions';

export function SheetHost() {
  const open = useSheet((s) => s.content);
  const openId = useSheet((s) => s.openId);
  const close = useSheet((s) => s.close);
  // Yopilish animatsiyasi davomida oxirgi kontent ko'rinib turadi (bo'sh panel pastga sirg'anmasin).
  const content = useRetained(open);
  return (
    <BottomSheet
      visible={open !== null}
      onClose={close}
      // Trek amallari va navbat o'z ScrollView'iga ega.
      scrollable={content?.kind !== 'track' && content?.kind !== 'queue'}
    >
      {content?.kind === 'track' ? (
        <TrackActions
          key={openId}
          track={content.track}
          queueIndex={content.queueIndex}
          fromPlayer={content.fromPlayer}
          onClose={close}
        />
      ) : null}
      {content?.kind === 'queue' ? <QueueSheet key={openId} /> : null}
      {content?.kind === 'sleep' ? <SleepTimerSheet key={openId} onClose={close} /> : null}
      {content?.kind === 'language' ? <LanguageSheet key={openId} onClose={close} /> : null}
      {content?.kind === 'quality' ? <QualitySheet key={openId} onClose={close} /> : null}
      {content?.kind === 'createPlaylist' ? (
        <CreatePlaylistSheet key={openId} onClose={close} />
      ) : null}
    </BottomSheet>
  );
}
