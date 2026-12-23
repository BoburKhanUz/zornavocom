import { SUPPORT_LIMITS } from '@zornavo/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';
import { accountApi } from './api';
import { useAccountT } from './i18n';
import { pickAttachmentImage } from './image';
import { useErrorText } from './ui';

export interface Attached {
  id: string;
  name: string;
}
const MB = SUPPORT_LIMITS.attachmentMaxBytes / 1024 / 1024;

/** Murojaatga rasm ilova qilish (darhol maxfiy bucketga yuklanadi). */
export function Attachments({ items, onChange }: { items: Attached[]; onChange(v: Attached[]): void }) {
  const { t } = useAccountT();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (items.length >= SUPPORT_LIMITS.attachmentsMax) return toast({ message: t('support.attachLimit', { count: SUPPORT_LIMITS.attachmentsMax }), tone: 'error' });
    const r = await pickAttachmentImage();
    if (!r.ok) {
      if (r.reason === 'type') toast({ message: t('support.attachBadType'), tone: 'error' });
      else if (r.reason === 'size') toast({ message: t('support.attachTooBig', { mb: MB }), tone: 'error' });
      return;
    }
    setBusy(true);
    try {
      const id = await accountApi().uploadAttachment(r.file);
      onChange([...items, { id, name: r.file.name }]);
    } catch (e) {
      toast({ message: errorText(e), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.root}>
      <View style={styles.row}>
        <Button title={t('support.attach')} icon="attach" kind="ghost" size="sm" loading={busy} disabled={items.length >= SUPPORT_LIMITS.attachmentsMax} onPress={() => void add()} />
        {items.map((a) => (
          <View key={a.id} style={styles.chip}>
            <Text variant="caption" numberOfLines={1} style={styles.chipText}>
              {a.name}
            </Text>
            <IconButton icon="close" size={14} box={28} label={t('support.removeFile', { name: a.name })} onPress={() => onChange(items.filter((x) => x.id !== a.id))} />
          </View>
        ))}
      </View>
      <Text variant="caption">{t('support.attachHint', { mb: MB, count: SUPPORT_LIMITS.attachmentsMax })}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', maxWidth: 200, borderRadius: 999, paddingLeft: 12, backgroundColor: colors.surfaceRaised },
  chipText: { flexShrink: 1 },
});
