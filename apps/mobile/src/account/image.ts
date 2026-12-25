import { supportMimeFromName } from '@zornavo/shared';
import type { LocalFile } from './api';

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_OUTPUT_PX = 512;

/** Tanlangan rasmni tekshirish (tur va hajm). Hajm noma'lum bo'lsa — qayta ishlangandan keyin tekshiriladi. */
export function validateImage(file: {
  type?: string | null;
  size?: number | null;
}): 'type' | 'size' | null {
  if (file.type && !(IMAGE_TYPES as readonly string[]).includes(file.type)) return 'type';
  if (file.size && file.size > IMAGE_MAX_BYTES) return 'size';
  return null;
}

export type PickResult =
  | { ok: true; file: LocalFile }
  | { ok: false; reason: 'cancelled' | 'permission' | 'type' | 'size' | 'failed' };

/**
 * Galereyadan kvadrat rasm tanlash (tizim kesish oynasi, 1:1) va 512 px JPEG'ga kichraytirish.
 * Native modullar faqat chaqirilganda yuklanadi (testlar va web uchun).
 */
export async function pickSquareImage(name: string): Promise<PickResult> {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const ImagePicker = require('expo-image-picker') as typeof import('expo-image-picker');
  const { manipulateAsync, SaveFormat } =
    require('expo-image-manipulator') as typeof import('expo-image-manipulator');
  /* eslint-enable @typescript-eslint/no-require-imports */
  try {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { ok: false, reason: 'permission' };
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 1,
    });
    if (res.canceled || !res.assets[0]) return { ok: false, reason: 'cancelled' };
    const a = res.assets[0];
    const bad = validateImage({ type: a.mimeType, size: a.fileSize });
    if (bad) return { ok: false, reason: bad };
    const side = Math.min(a.width || IMAGE_OUTPUT_PX, a.height || IMAGE_OUTPUT_PX);
    const crop =
      a.width && a.height && a.width !== a.height
        ? [
            {
              crop: {
                originX: (a.width - side) / 2,
                originY: (a.height - side) / 2,
                width: side,
                height: side,
              },
            },
          ]
        : [];
    const out = await manipulateAsync(
      a.uri,
      [...crop, { resize: { width: Math.min(IMAGE_OUTPUT_PX, side) } }],
      { compress: 0.88, format: SaveFormat.JPEG },
    );
    const size = (await fileSize(out.uri)) || a.fileSize || 1;
    if (size > IMAGE_MAX_BYTES) return { ok: false, reason: 'size' };
    return { ok: true, file: { uri: out.uri, name, type: 'image/jpeg', size } };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

async function fileSize(uri: string): Promise<number> {
  try {
    return (await (await fetch(uri)).blob()).size;
  } catch {
    return 0;
  }
}

/** Murojaatga ilova: galereyadan rasm (kesishsiz). PDF — `pickAttachmentDocument`. */
export async function pickAttachmentImage(): Promise<PickResult> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ImagePicker = require('expo-image-picker') as typeof import('expo-image-picker');
  try {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { ok: false, reason: 'permission' };
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (res.canceled || !res.assets[0]) return { ok: false, reason: 'cancelled' };
    const a = res.assets[0];
    const type = a.mimeType ?? 'image/jpeg';
    const bad = validateImage({ type, size: a.fileSize });
    if (bad) return { ok: false, reason: bad };
    const size = a.fileSize || (await fileSize(a.uri)) || 1;
    return {
      ok: true,
      file: { uri: a.uri, name: a.fileName ?? `image.${type.split('/')[1] ?? 'jpg'}`, type, size },
    };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/**
 * Murojaatga ilova: hujjat (PDF) yoki rasm — tizim fayl tanlagichi (`expo-document-picker`). Tur va hajm
 * chaqiruvchida API chegaralari (`GET /support/limits`) bilan tekshiriladi; server faylning haqiqiy turini ham
 * (magic bytes) tekshiradi. MIME noma'lum bo'lsa (`application/octet-stream`) — kengaytmadan aniqlanadi.
 */
export async function pickAttachmentDocument(types: readonly string[]): Promise<PickResult> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
  try {
    const res = await DocumentPicker.getDocumentAsync({
      type: [...types],
      multiple: false,
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return { ok: false, reason: 'cancelled' };
    const a = res.assets[0];
    const name = a.name || 'document.pdf';
    const declared =
      a.mimeType && a.mimeType !== 'application/octet-stream' ? a.mimeType.toLowerCase() : null;
    const type = declared ?? supportMimeFromName(name) ?? 'application/octet-stream';
    const size = a.size || (await fileSize(a.uri)) || 1;
    return { ok: true, file: { uri: a.uri, name, type, size } };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
