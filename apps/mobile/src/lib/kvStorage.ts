import { Directory, File, Paths } from 'expo-file-system';
import type { StateStorage } from 'zustand/middleware';

/**
 * Maxfiy BO'LMAGAN holat (sozlamalar, tinglash tarixi) uchun oddiy JSON fayl ombori.
 * Tokenlar va kalitlar bu yerga yozilmaydi — ular uchun lib/secure.
 */
const dir = () => new Directory(Paths.document, 'state');
const file = (name: string) => new File(dir(), `${name.replace(/[^a-z0-9._-]/gi, '_')}.json`);

export const kvStorage: StateStorage = {
  getItem: async (name) => {
    const f = file(name);
    return f.exists ? f.text() : null;
  },
  setItem: async (name, value) => {
    const d = dir();
    if (!d.exists) d.create({ intermediates: true, idempotent: true });
    const f = file(name);
    if (!f.exists) f.create();
    f.write(value);
  },
  removeItem: async (name) => {
    const f = file(name);
    if (f.exists) f.delete();
  },
};
