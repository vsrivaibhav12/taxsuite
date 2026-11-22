import { z } from 'zod';

/** Two decimal places, no separators; tax amounts are decimal strings, never numbers. */
export const DECIMAL_TWO_PLACES = /^\d+(\.\d{1,2})?$/;

export const requiredAmount = (message: string) =>
  z.string().trim().min(1, { message }).regex(DECIMAL_TWO_PLACES, { message });

export const optionalAmount = (message: string) =>
  z
    .string()
    .trim()
    .refine((value) => value === '' || DECIMAL_TWO_PLACES.test(value), { message });
