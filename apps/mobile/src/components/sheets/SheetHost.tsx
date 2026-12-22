import { BottomSheet } from '@/components/ui/BottomSheet';
import { useSheet } from '@/stores/sheet';
import { CreatePlaylistSheet } from './CreatePlaylistSheet';
import { QueueSheet } from './QueueSheet';
import { LanguageSheet, QualitySheet, SleepTimerSheet } from './SettingsSheets';
import { TrackActions } from './TrackActions';

export function SheetHost() {
  const content = useSheet((s) => s.content);
  const close = useSheet((s) => s.close);
  return (
    <BottomSheet visible={content !== null} onClose={close}>
      {content?.kind === 'track' ? <TrackActions track={content.track} queueIndex={content.queueIndex} onClose={close} /> : null}
      {content?.kind === 'queue' ? <QueueSheet /> : null}
      {content?.kind === 'sleep' ? <SleepTimerSheet onClose={close} /> : null}
      {content?.kind === 'language' ? <LanguageSheet onClose={close} /> : null}
      {content?.kind === 'quality' ? <QualitySheet onClose={close} /> : null}
      {content?.kind === 'createPlaylist' ? <CreatePlaylistSheet onClose={close} /> : null}
    </BottomSheet>
  );
}
