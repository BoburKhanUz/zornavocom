import { LegalPage, legalMetadata } from '@/components/legal/legal-page';

export const generateMetadata = () => legalMetadata('community-guidelines');

export default function Page() {
  return <LegalPage slug="community-guidelines" />;
}
