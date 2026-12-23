import { appleAppSiteAssociation, jsonOr404 } from '@/lib/app-links';

// iOS universal links: Apple fayl kengaytmasiz, `application/json` bilan, yo'naltirishsiz bo'lishini talab qiladi.
export const dynamic = 'force-dynamic';

export function GET() {
  return jsonOr404(appleAppSiteAssociation());
}
