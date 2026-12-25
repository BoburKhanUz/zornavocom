import { AlternateLinks } from '@/components/seo/alternate-links';
import { HomeView } from '@/components/views/home-view';

function tashkentGreeting(): 'morning' | 'afternoon' | 'evening' | 'night' {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'Asia/Tashkent',
    }).format(new Date()),
  );
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'night';
}

export default function HomePage() {
  return (
    <>
      <AlternateLinks path="/" />
      <HomeView greeting={tashkentGreeting()} />
    </>
  );
}
