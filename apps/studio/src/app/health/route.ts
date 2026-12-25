/** Konteyner sog'lig'ini tekshirish uchun yengil endpoint (autentifikatsiyasiz). */
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(
    { status: 'ok', service: 'studio' },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
