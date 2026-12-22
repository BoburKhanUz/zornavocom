import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Shartli klasslar + Tailwind ziddiyatlarini hal qilish (masalan, `inline-flex` va `hidden`). */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
