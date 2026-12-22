import { Share } from 'react-native';

/** Ommaviy havola (universal link) bilan ulashish. */
export function shareLink(path: string, title: string) {
  const url = `https://zornavo.com${path}`;
  return Share.share({ message: `${title}\n${url}`, url, title }).catch(() => undefined);
}
