import { assetLinks, jsonOr404 } from '@/lib/app-links';

// Android App Links (`autoVerify`): Digital Asset Links fayli.
export const dynamic = 'force-dynamic';

export function GET() {
  return jsonOr404(assetLinks());
}
