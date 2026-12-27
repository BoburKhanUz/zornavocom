/**
 * Ijro paytida hujjat sarlavhasini "Trek • Artist — ZoʻrNavo" ga almashtiradi va to'xtaganda
 * JORIY sahifa sarlavhasini qaytaradi. Asl sarlavha har safar qayta o'qiladi: navigatsiyadan keyin
 * (Next.js yangi sahifa sarlavhasini qo'ygach) eski sahifa sarlavhasi qaytib kelmasligi uchun;
 * ijro bo'lmagan paytda (navbat/ovoz o'zgarishi) sarlavhaga umuman tegilmaydi.
 */
export function createPlayingTitleSync(doc: { title: string }) {
  let own: string | null = null;
  let base = '';
  return (want: string | null) => {
    if (want) {
      if (doc.title !== own) base = doc.title;
      if (doc.title !== want) doc.title = want;
      own = want;
    } else if (own !== null) {
      if (doc.title === own) doc.title = base;
      own = null;
    }
  };
}
