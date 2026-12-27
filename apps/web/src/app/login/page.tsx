import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LoginView } from '@/components/views/login-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth'))('login'), robots: { index: false } };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; next?: string }>;
}) {
  const { mode, next } = await searchParams;
  return <LoginView mode={mode === 'register' ? 'register' : 'login'} next={next} />;
}
