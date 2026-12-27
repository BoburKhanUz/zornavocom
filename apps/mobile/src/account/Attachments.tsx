import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';
import { accountApi, accountKeys, type LocalFile } from './api';
import {
  FALLBACK_LIMITS,
  attachmentIssue,
  attachmentIssueText,
  mb,
  typesLabel,
} from './attachmentRules';
import { useAccountT } from './i18n';
import { pickAttachmentDocument, pickAttachmentImage } from './image';
import { useErrorText } from './ui';

export interface Attached {
  id: string;
  name: string;
}

/**
 * Murojaatga rasm yoki PDF ilova qilish: chegaralar `GET /support/limits` dan (settings), fayl darhol maxfiy
 * bucketga yuklanadi (jarayon foizda ko'rsatiladi), server yuklangan faylning haqiqiy turini tekshiradi.
 */
export function Attachments({
  items,
  onChange,
}: {
  items: Attached[];
  onChange(v: Attached[]): void;
}) {
  const { t } = useAccountT();
  const errorText = useErrorText();
  const limitsQ = useQuery({
    queryKey: accountKeys.supportLimits,
    queryFn: () => accountApi().supportLimits(),
    staleTime: 10 * 60_000,
  });
  const limits = limitsQ.data ?? FALLBACK_LIMITS;
  const [progress, setProgress] = useState<{ name: string; percent: number } | null>(null);
  const images = limits.types.filter((x) => x.startsWith('image/'));
  const docs = limits.types.filter((x) => x === 'application/pdf');
  const full = items.length >= limits.maxCount;

  const upload = async (file: LocalFile) => {
    setProgress({ name: file.name, percent: 0 });
    try {
      const id = await accountApi().uploadAttachment(file, (f) =>
        setProgress({ name: file.name, percent: Math.round(f * 100) }),
      );
      onChange([...items, { id, name: file.name }]);
    } catch (e) {
      toast({ message: errorText(e), tone: 'error' });
    } finally {
      setProgress(null);
    }
  };

  const add = async (kind: 'image' | 'document') => {
    if (full)
      return toast({
        message: attachmentIssueText(t, 'ATTACHMENTS_TOO_MANY', limits),
        tone: 'error',
      });
    const r = kind === 'image' ? await pickAttachmentImage() : await pickAttachmentDocument(docs);
    const issue = attachmentIssue(r, limits, items.length);
    if (issue === 'skip') return;
    if (issue) return toast({ message: attachmentIssueText(t, issue, limits), tone: 'error' });
    if (r.ok) await upload(r.file);
  };

  const busy = progress !== null;
  return (
    <View style={styles.root}>
      <View style={styles.row}>
        {images.length > 0 ? (
          <Button
            title={t('support.attachPhoto')}
            icon="image-outline"
            kind="ghost"
            size="sm"
            disabled={full || busy}
            onPress={() => void add('image')}
            testID="attach-photo"
          />
        ) : null}
        {docs.length > 0 ? (
          <Button
            title={t('support.attachDocument')}
            icon="document-text-outline"
            kind="ghost"
            size="sm"
            disabled={full || busy}
            onPress={() => void add('document')}
            testID="attach-document"
          />
        ) : null}
        {items.map((a) => (
          <View key={a.id} style={styles.chip}>
            <Text variant="caption" numberOfLines={1} style={styles.chipText}>
              {a.name}
            </Text>
            <IconButton
              icon="close"
              size={14}
              box={28}
              label={t('support.removeFile', { name: a.name })}
              onPress={() => onChange(items.filter((x) => x.id !== a.id))}
            />
          </View>
        ))}
      </View>
      {progress ? (
        <View
          style={styles.progressWrap}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: progress.percent }}
          accessibilityLabel={t('support.uploading', progress)}
          testID="attach-progress"
        >
          <View style={styles.track}>
            <View style={[styles.bar, { width: `${progress.percent}%` }]} />
          </View>
          <Text variant="caption">{t('support.uploading', progress)}</Text>
        </View>
      ) : null}
      <Text variant="caption">
        {t('support.attachHint', {
          types: typesLabel(limits.types),
          mb: mb(limits.maxBytes),
          count: limits.maxCount,
        })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: 200,
    borderRadius: 999,
    paddingLeft: 12,
    backgroundColor: colors.surfaceRaised,
  },
  chipText: { flexShrink: 1 },
  progressWrap: { gap: 4, paddingVertical: 4 },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  bar: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
});
