import { LegalPage, legalMetadata } from '@/components/legal/legal-page';

export const generateMetadata = () => legalMetadata('copyright');

export default function Page() {
  return <LegalPage slug="copyright" />;
}
