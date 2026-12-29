import { LegalPage, legalMetadata } from '@/components/legal/legal-page';

export const generateMetadata = () => legalMetadata('advertising-policy');

export default function Page() {
  return <LegalPage slug="advertising-policy" />;
}
