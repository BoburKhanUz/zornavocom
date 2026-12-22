'use client';
import { isMockMode } from '@/lib/api';
import { MockRoyalties } from './mock-royalties';
import { RealRoyalties } from './real-royalties';

export default function RoyaltiesPage() {
  return isMockMode() ? <MockRoyalties /> : <RealRoyalties />;
}
