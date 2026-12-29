import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { playlistEditApi, sharedPlaylistUrl, uploadImage, type PlaylistPatch } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import { i18n } from '@/i18n';
import { IMAGE_MAX_BYTES, pickSquareImage } from '@/account/image';
import { api } from '@/api';
import { waitForImage } from '@/account/waitForImage';
import { AccountScreen, Card, Choice, Field, accountStyles, useErrorText } from '@/account/ui';
import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { EmptyState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { env } from '@/lib/env';
import { useAuth } from '@/stores/auth';
import { useLibrary } from '@/stores/library';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';

type Visibility = NonNullable<PlaylistPatch['visibility']>;
const VISIBILITIES: Visibility[] = ['public', 'unlisted', 'private'];
const MB = IMAGE_MAX_BYTES / 1024 / 1024;

/** Pleylistni tahrirlash: nom, tavsif, muqova, kim ko'radi, maxfiy havola, o'chirish (ikki bosqichli tasdiq). */
export default function PlaylistEditScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { t } = useAccountT();
  const errorText = useErrorText();
  const authed = useAuth((s) => s.status === 'authed');
  const p = useLibrary((s) => s.playlists.find((x) => x.id === id));
  const apply = useLibrary((s) => s.applyPlaylistMeta);
  const removeLocal = useLibrary((s) => s.deletePlaylist);
  const sync = useLibrary((s) => s.syncPlaylists);
  const [title, setTitle] = useState(p?.title ?? '');
  const [description, setDescription] = useState(p?.description ?? '');
  const [visibility, setVisibility] = useState<Visibility>(p?.visibility ?? 'private');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Hali serverga yetmagan pleylist: avval sinxronlanadi (tahrir server nusxasida bajariladi).
  useEffect(() => {
    if (authed && p && !p.remoteId) void sync();
  }, [authed, p, sync]);

  if (!p)
    return (
      <AccountScreen title={t('playlistEdit.title')} fallback="/library">
        <EmptyState
          icon="musical-notes-outline"
          title={i18n.t('errors.notFound')}
          hint={i18n.t('errors.notFoundHint')}
          actionLabel={i18n.t('tabs.library')}
          onAction={() => router.replace('/library')}
        />
      </AccountScreen>
    );
  const remoteId = p.remoteId;

  const save = async () => {
    const name = title.trim();
    if (!name) return setError(t('playlistEdit.nameRequired'));
    const patch: PlaylistPatch = {};
    if (name !== p.title) patch.title = name;
    if ((description.trim() || null) !== (p.description ?? null))
      patch.description = description.trim() || null;
    if (visibility !== (p.visibility ?? 'private')) patch.visibility = visibility;
    if (!Object.keys(patch).length) return router.back();
    setError(null);
    setSaving(true);
    try {
      if (remoteId) {
        const s = await playlistEditApi.update(remoteId, patch);
        apply(p.id, {
          title: s.title,
          description: s.description,
          visibility: s.visibility ?? visibility,
          shareToken: s.shareToken ?? p.shareToken ?? null,
        });
      } else apply(p.id, { title: name });
      toast({ message: t('playlistEdit.saved'), tone: 'success' });
      router.back();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const changeCover = async () => {
    if (!remoteId) return;
    const r = await pickSquareImage('cover.jpg');
    if (!r.ok) {
      if (r.reason === 'type') toast({ message: t('profile.avatarBadType'), tone: 'error' });
      else if (r.reason === 'size')
        toast({ message: t('profile.avatarTooBig', { mb: MB }), tone: 'error' });
      return;
    }
    setUploading(true);
    try {
      const assetId = await uploadImage(r.file, 'playlist_cover');
      const s = await playlistEditApi.setCover(remoteId, assetId);
      // Server tayyorlab berguncha telefondagi rasm ko'rinadi, keyin CDN havolasiga almashadi.
      apply(p.id, { coverUrl: s.coverUrl ?? r.file.uri });
      if (!s.coverUrl)
        void waitForImage(
          () => api.playlists.get(remoteId),
          (v) => v.coverUrl,
        ).then((v) => apply(p.id, { coverUrl: v?.coverUrl ?? null }));
    } catch (e) {
      toast({ message: errorText(e), tone: 'error' });
    } finally {
      setUploading(false);
    }
  };
  const removeCover = async () => {
    if (!remoteId) return;
    try {
      const s = await playlistEditApi.setCover(remoteId, null);
      apply(p.id, { coverUrl: s.coverUrl });
    } catch (e) {
      toast({ message: errorText(e), tone: 'error' });
    }
  };
  const link = p.shareToken ? sharedPlaylistUrl(env.webUrl, p.shareToken) : null;
  const shareLink = async () => {
    if (link) await Share.share({ message: link, url: link }).catch(() => undefined);
  };
  const rotate = async () => {
    if (!remoteId) return;
    try {
      const s = await playlistEditApi.rotateShareLink(remoteId);
      apply(p.id, { shareToken: s.shareToken ?? null });
      toast({ message: t('playlistEdit.linkReset') });
    } catch (e) {
      toast({ message: errorText(e), tone: 'error' });
    }
  };
  const remove = async () => {
    setSaving(true);
    try {
      // Serverdagi nusxa kutish muddatidan keyin sinxronlashda o'chiriladi (bekor qilish mumkin).
      const removed = removeLocal(p.id);
      router.replace('/library');
      if (removed)
        toast({
          message: i18n.t('playlistEdit.deleted', { title: p.title }),
          actionLabel: i18n.t('common.undo'),
          onAction: () => useLibrary.getState().restorePlaylist(removed.playlist, removed.index),
        });
    } catch (e) {
      setError(errorText(e));
      setSaving(false);
    }
  };

  return (
    <AccountScreen title={t('playlistEdit.title')} fallback="/library">
      <Card>
        <View style={styles.coverRow}>
          <Cover uri={p.coverUrl ?? null} size={112} label={p.title} />
          <View style={styles.coverActions}>
            <Button
              title={t('playlistEdit.changeCover')}
              icon="image-outline"
              kind="secondary"
              size="sm"
              loading={uploading}
              disabled={!remoteId}
              onPress={() => void changeCover()}
            />
            {p.coverUrl && remoteId ? (
              <Button
                title={t('playlistEdit.removeCover')}
                kind="ghost"
                size="sm"
                onPress={() => void removeCover()}
              />
            ) : null}
            <Text variant="caption">{t('playlistEdit.coverHint', { mb: MB })}</Text>
          </View>
        </View>
        <Field
          label={t('playlistEdit.name')}
          value={title}
          onChangeText={setTitle}
          maxLength={200}
          testID="playlist-title"
        />
        <Field
          label={t('playlistEdit.description')}
          placeholder={t('playlistEdit.descriptionPlaceholder')}
          value={description}
          onChangeText={setDescription}
          multiline
          maxLength={1000}
          editable={Boolean(remoteId)}
        />
      </Card>
      <Card>
        <Text variant="label">{t('playlistEdit.visibility')}</Text>
        {VISIBILITIES.map((v) => (
          <Choice
            key={v}
            label={t(`playlistEdit.vis.${v}`)}
            hint={t(`playlistEdit.visHint.${v}`)}
            selected={visibility === v}
            onPress={() => remoteId && setVisibility(v)}
            testID={`vis-${v}`}
          />
        ))}
        {link && visibility !== 'public' ? (
          <View style={accountStyles.gap}>
            <Text variant="bodyStrong">{t('playlistEdit.shareLink')}</Text>
            <Text variant="caption">{t('playlistEdit.shareLinkHint')}</Text>
            <Text variant="caption" selectable numberOfLines={1} style={styles.link}>
              {link}
            </Text>
            <View style={accountStyles.row}>
              <Button
                title={t('playlistEdit.copyLink')}
                icon="share-outline"
                kind="secondary"
                size="sm"
                onPress={() => void shareLink()}
              />
              <Button
                title={t('playlistEdit.resetLink')}
                icon="refresh"
                kind="ghost"
                size="sm"
                onPress={() => void rotate()}
              />
            </View>
          </View>
        ) : null}
      </Card>
      {error ? (
        <Text variant="caption" color={colors.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Button
        title={t('playlistEdit.save')}
        loading={saving && !confirmDelete}
        disabled={!title.trim()}
        onPress={() => void save()}
        testID="playlist-save"
      />
      <Card tone="danger">
        {confirmDelete ? (
          <>
            <Text variant="subheading">{t('playlistEdit.deleteConfirm', { title: p.title })}</Text>
            <Text variant="body">{t('playlistEdit.deleteConfirmHint')}</Text>
            <View style={accountStyles.end}>
              <Button
                title={t('playlistEdit.cancel')}
                kind="ghost"
                onPress={() => setConfirmDelete(false)}
              />
              <Button
                title={t('playlistEdit.deleteAction')}
                kind="danger"
                loading={saving}
                onPress={() => void remove()}
                testID="confirm-delete-playlist"
              />
            </View>
          </>
        ) : (
          <Button
            title={t('playlistEdit.delete')}
            icon="trash-outline"
            kind="danger"
            onPress={() => setConfirmDelete(true)}
            testID="delete-playlist"
          />
        )}
      </Card>
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  coverRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16 },
  coverActions: { flexGrow: 1, flexBasis: 220, gap: 8, alignItems: 'flex-start' },
  link: { padding: 10, borderRadius: 10, backgroundColor: colors.surfaceRaised },
});
