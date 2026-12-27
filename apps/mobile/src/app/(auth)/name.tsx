import { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AuthScaffold } from '@/components/AuthScaffold';
import { Button } from '@/components/ui/Button';
import { closeAuth } from '@/features/authNavigation';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, radius, noOutline } from '@/theme';

export default function NameScreen() {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const updateName = useAuth((s) => s.updateName);

  const save = async () => {
    const v = name.trim();
    if (!v) return;
    setBusy(true);
    try {
      await updateName(v);
      toast({ message: t('toast.welcome', { name: v.split(' ')[0] }), tone: 'success' });
      closeAuth();
    } catch {
      toast({ message: t('errors.generic'), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthScaffold brand title={t('auth.nameTitle')} subtitle={t('auth.nameSubtitle')} back="none">
      <TextInput
        testID="name-input"
        value={name}
        onChangeText={setName}
        placeholder={t('auth.namePlaceholder')}
        placeholderTextColor={colors.textMuted}
        autoFocus
        autoCapitalize="words"
        textContentType="givenName"
        autoComplete="name-given"
        maxLength={60}
        returnKeyType="done"
        onSubmitEditing={() => void save()}
        style={styles.input}
        accessibilityLabel={t('auth.namePlaceholder')}
      />
      <Button
        testID="name-submit"
        title={t('common.continue')}
        size="lg"
        fullWidth
        disabled={!name.trim()}
        loading={busy}
        onPress={() => void save()}
      />
      <Button title={t('auth.skip')} kind="ghost" fullWidth onPress={closeAuth} />
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  input: {
    ...noOutline,
    minHeight: 60,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1.5,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 16,
    fontSize: 20,
    fontFamily: 'Inter_600SemiBold',
  },
});
