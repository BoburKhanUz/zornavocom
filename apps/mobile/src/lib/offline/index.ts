import { getRandomBytes } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { nativeOffline } from '../../../modules/zornavo-offline';
import { offlineRecheckMs } from '@/features/offlineLicense';
import { secureStorage } from '../secure/secureStorage';
import { createInstallKeyProvider } from './crypto';
import { createOfflineStore, type OfflineFs } from './store';

/** expo-file-system asosidagi adapter: shifrlangan fayllar `document/`, vaqtinchaliklar `cache/` da. */
const nativeFs: OfflineFs = {
  async write(path, bytes) {
    const f = resolve(path);
    const parent = f.parentDirectory;
    if (!parent.exists) parent.create({ intermediates: true, idempotent: true });
    if (!f.exists) f.create();
    f.write(bytes);
  },
  read: (path) => resolve(path).bytes(),
  exists: (path) => resolve(path).exists,
  remove: (path) => resolve(path).delete(),
  list(dir) {
    const d = new Directory(base(dir), dir);
    return d.exists ? d.list().map((e) => e.name) : [];
  },
  uri: (path) => resolve(path).uri,
};

function base(path: string) {
  return path.startsWith('offline-tmp') ? Paths.cache : Paths.document;
}
function resolve(path: string) {
  return new File(base(path), path);
}

let store: ReturnType<typeof createOfflineStore> | null = null;

export function getOfflineStore() {
  store ??= createOfflineStore({
    fs: nativeFs,
    keys: createInstallKeyProvider(secureStorage, getRandomBytes),
    random: getRandomBytes,
    // Native loopback shifr ochuvchi (dev client / store build); Expo Go'da null — vaqtinchalik nusxa fallback'i.
    native: nativeOffline,
    recheckMs: offlineRecheckMs,
  });
  return store;
}
