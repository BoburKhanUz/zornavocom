import type { UserMe } from '@zornavo/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { profileApi, uploadImage } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import { waitForImage } from '@/account/waitForImage';
import { UsernameCard } from '@/account/UsernameCard';
import { IMAGE_MAX_BYTES, pickSquareImage } from '@/account/image';
import { AccountScreen, Card, Field, accountStyles, useErrorText } from '@/account/ui';
import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';

const MB = IMAGE_MAX_BYTES / 1024 / 1024;

/**
 * Sovuq startda (deep link `/account/profile`) foydalanuvchi keyinroq yuklanadi: forma shundan keyin ochiladi, aks holda
 * "Ism" maydoni bo'sh qolib ketardi.
 */
export default function ProfileEditScreen() {
  const { t } = useAccountT();
  const user = useAuth((s) => s.user);
  if (!user) return <AccountScreen title={t('profile.edit')}>{null}</AccountScreen>;
  return <ProfileForm key={user.id} user={user} />;
}

/** Profilni tahrirlash: ism va avatar (galereya → 1:1 kesish → 512 px JPEG → `/media/uploads` → `PUT /me/avatar`). */
function ProfileForm({ user }: { user: UserMe }) {
  const { t } = useAccountT();
  const errorText = useErrorText();
  const [name, setName] = useState(user.displayName);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  // Hozirgina tanlangan rasm: server tayyorlab berguncha shu ko'rinadi.
  const [preview, setPreview] = useState<string | null>(null);
  const avatar = user.avatarUrl ?? preview;

  const save = async () => {
    const v = name.trim();
    if (!v) return setError(t('profile.nameRequired'));
    setError(null);
    setSaving(true);
    try {
      useAuth.setState({ user: await api.me.update({ displayName: v }) });
      toast({ message: t('profile.saved'), tone: 'success' });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const changeAvatar = async () => {
    const r = await pickSquareImage('avatar.jpg');
    if (!r.ok) {
      if (r.reason === 'type') toast({ message: t('profile.avatarBadType'), tone: 'error' });
      else if (r.reason === 'size')
        toast({ message: t('profile.avatarTooBig', { mb: MB }), tone: 'error' });
      else if (r.reason === 'failed' || r.reason === 'permission')
        toast({ message: errorText(null), tone: 'error' });
      return;
    }
    setUploading(true);
    try {
      const assetId = await uploadImage(r.file, 'avatar');
      const saved = await profileApi.setAvatar(assetId);
      setPreview(r.file.uri);
      useAuth.setState({ user: saved });
      toast({ message: t('profile.avatarSaved'), tone: 'success' });
      if (!saved.avatarUrl)
        void waitForImage(api.me.get, (u) => u.avatarUrl).then((me) => {
          // Kutish davomida hisobdan chiqilgan yoki almashgan bo'lsa tegilmaydi.
          if (me && useAuth.getState().user?.id === me.id) useAuth.setState({ user: me });
        });
    } catch (e) {
      toast({ message: errorText(e), tone: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const removeAvatar = async () => {
    try {
      setPreview(null);
      useAuth.setState({ user: await profileApi.setAvatar(null) });
      toast({ message: t('profile.avatarRemoved') });
    } catch (e) {
      toast({ message: errorText(e), tone: 'error' });
    }
  };

  const initial = (user.displayName.trim()[0] ?? '?').toUpperCase();
  return (
    <AccountScreen title={t('profile.edit')}>
      <Card>
        <View style={styles.avatarRow}>
          {avatar ? (
            <Cover uri={avatar} size={88} round label={user.displayName} />
          ) : (
            <View style={styles.avatar}>
              <Text variant="title" color={colors.onAccent} maxFontSizeMultiplier={1}>
                {initial}
              </Text>
            </View>
          )}
          <View style={styles.avatarActions}>
            <Button
              title={t('profile.changeAvatar')}
              icon="camera-outline"
              kind="secondary"
              size="sm"
              loading={uploading}
              onPress={() => void changeAvatar()}
              testID="change-avatar"
            />
            {avatar ? (
              <Button
                title={t('profile.removeAvatar')}
                kind="ghost"
                size="sm"
                onPress={() => void removeAvatar()}
              />
            ) : null}
            <Text variant="caption">{t('profile.avatarHint', { mb: MB })}</Text>
          </View>
        </View>
      </Card>
      <Card>
        <Field
          label={t('profile.displayName')}
          hint={t('profile.displayNameHint')}
          error={error}
          value={name}
          onChangeText={setName}
          maxLength={80}
          autoCapitalize="words"
          autoComplete="name"
          returnKeyType="done"
          onSubmitEditing={() => void save()}
          testID="display-name"
        />
        <View style={accountStyles.end}>
          <Button
            title={t('profile.save')}
            loading={saving}
            disabled={!name.trim() || name.trim() === user.displayName}
            onPress={() => void save()}
          />
        </View>
      </Card>
      <UsernameCard />
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  // 320 dp da tugmalar avatar ostiga tushadi (yonida 120 dp ga yozuv sig'maydi).
  avatarRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16 },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarActions: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 180,
    gap: 8,
    alignItems: 'flex-start',
  },
});
