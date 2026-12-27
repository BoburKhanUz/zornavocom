import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useLibrary } from '@/stores/library';
import { toast } from '@/stores/toast';
import { colors, radius, noOutline } from '@/theme';

export function CreatePlaylistSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const create = useLibrary((s) => s.createPlaylist);
  const submit = () => {
    if (!name.trim()) return;
    const pl = create(name);
    onClose();
    toast({ message: t('toast.playlistCreated', { title: pl.title }), tone: 'success' });
    router.push(`/playlist/${pl.id}`);
  };
  return (
    <View style={styles.wrap}>
      <Text variant="heading" accessibilityRole="header">
        {t('library.createPlaylist')}
      </Text>
      <TextInput
        autoFocus
        value={name}
        onChangeText={setName}
        placeholder={t('library.playlistNamePlaceholder')}
        placeholderTextColor={colors.textMuted}
        style={styles.input}
        maxLength={80}
        returnKeyType="done"
        onSubmitEditing={submit}
        accessibilityLabel={t('library.playlistName')}
      />
      <Button
        title={t('common.save')}
        onPress={submit}
        disabled={!name.trim()}
        fullWidth
        size="lg"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 20, gap: 16, paddingBottom: 8 },
  input: {
    ...noOutline,
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    color: colors.text,
    paddingHorizontal: 16,
    fontSize: 17,
    fontFamily: 'Inter_500Medium',
  },
});
