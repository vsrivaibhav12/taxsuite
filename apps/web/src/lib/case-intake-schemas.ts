import { z } from 'zod';
import { COUNTRY_CODE_MESSAGE } from './case-intake';

export const CLIENT_KIND_VALUES = [
  'INDIVIDUAL',
  'HUF',
  'FIRM',
  'LLP',
  'COMPANY',
  'AOP_BOI',
  'TRUST',
  'LOCAL_AUTHORITY',
  'OTHER',
] as const;

export type ClientKind = (typeof CLIENT_KIND_VALUES)[number];

// The form accepts either case; the create payload upper-cases the PAN before sending it.
const PAN_PATTERN = /^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Empty optional identifiers stay allowed; a supplied one must be well formed. */
const optional = (pattern: RegExp, message: string) =>
  z
    .string()
    .trim()
    .refine((value) => value === '' || pattern.test(value), { message });

export const clientFormSchema = z.object({
  clientKind: z.enum(CLIENT_KIND_VALUES),
  displayName: z
    .string()
    .trim()
    .min(1, { message: "Enter the client's display name." })
    .max(200, { message: 'Keep the display name to 200 characters or fewer.' }),
  legalName: optional(/^.{1,250}$/, 'Keep the legal name to 250 characters or fewer.'),
  pan: optional(PAN_PATTERN, 'PAN must match the format AAAAA9999A.'),
  email: optional(EMAIL_PATTERN, 'Enter a valid email address.'),
  mobile: optional(/^.{1,30}$/, 'Keep the mobile number to 30 characters or fewer.'),
});

export type ClientFormValues = z.infer<typeof clientFormSchema>;

export const profileFormSchema = z.object({
  taxpayerCategory: z
    .string()
    .trim()
    .max(60, { message: 'Keep the category to 60 characters or fewer.' }),
  residentialStatusDefault: z
    .string()
    .trim()
    .max(60, { message: 'Keep the default status to 60 characters or fewer.' }),
  citizenshipCountry: optional(/^[A-Za-z]{2}$/, COUNTRY_CODE_MESSAGE),
  passportCountry: optional(/^[A-Za-z]{2}$/, COUNTRY_CODE_MESSAGE),
  representativeAssessee: z.boolean(),
});

export type ProfileFormValues = z.infer<typeof profileFormSchema>;
