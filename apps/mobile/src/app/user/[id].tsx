import { useLocalSearchParams } from 'expo-router';
import { UserProfileView } from '@/social/UserProfile';

/** Ommaviy foydalanuvchi profili: obunachilar, ommaviy pleylistlar, obuna va ulashish. */
export default function UserScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <UserProfileView id={id} />;
}
