import { create } from 'zustand';
import type { components } from '@taxsuite/api-client';
import type { CasePurpose, IncomeHead, TaxpayerProfile } from './wizard';

type Client = components['schemas']['Client'];
type TaxPeriod = components['schemas']['TaxPeriod'];

export type ProfileLoadState =
  'idle' | 'loading' | 'ready' | 'saving' | 'saved' | 'skipped' | 'error';

export interface CaseWizardSetup {
  purpose: CasePurpose;
  preparerId: string;
  reviewerId: string;
}

export interface CaseWizardState {
  step: number;
  client: Client | null;
  profile: TaxpayerProfile | null;
  profileEtag: string | null;
  profileState: ProfileLoadState;
  profileError: string | null;
  period: TaxPeriod | null;
  purpose: CasePurpose;
  preparerId: string;
  reviewerId: string;
  categories: IncomeHead[];
  reset: () => void;
  setStep: (step: number) => void;
  selectClient: (client: Client) => void;
  beginProfileLoad: () => void;
  profileLoaded: (profile: TaxpayerProfile, etag: string | null) => void;
  profileFailed: (message: string) => void;
  profileSaving: () => void;
  profileSaved: (profile: TaxpayerProfile, etag: string | null) => void;
  skipProfile: () => void;
  setPeriod: (period: TaxPeriod | null) => void;
  setSetup: (setup: CaseWizardSetup) => void;
  setCategories: (categories: IncomeHead[]) => void;
  toggleCategory: (code: IncomeHead) => void;
}

const INITIAL = {
  step: 0,
  client: null,
  profile: null,
  profileEtag: null,
  profileState: 'idle' as ProfileLoadState,
  profileError: null,
  period: null,
  purpose: 'ORIGINAL' as CasePurpose,
  preparerId: '',
  reviewerId: '',
  categories: [] as IncomeHead[],
};

/**
 * In-progress wizard state for one browser session only. Deliberately has no
 * persist middleware: taxpayer information is never written to browser storage.
 */
export const useCaseWizardStore = create<CaseWizardState>()((set) => ({
  ...INITIAL,
  reset: () => set({ ...INITIAL, categories: [] }),
  setStep: (step) => set({ step }),
  selectClient: (client) =>
    set({
      client,
      profile: null,
      profileEtag: null,
      profileState: 'loading',
      profileError: null,
    }),
  beginProfileLoad: () =>
    set({ profile: null, profileEtag: null, profileState: 'loading', profileError: null }),
  profileLoaded: (profile, etag) =>
    set({ profile, profileEtag: etag, profileState: 'ready', profileError: null }),
  profileFailed: (message) =>
    set({ profile: null, profileEtag: null, profileState: 'error', profileError: message }),
  profileSaving: () => set({ profileState: 'saving', profileError: null }),
  profileSaved: (profile, etag) =>
    set({
      profile,
      ...(etag !== null ? { profileEtag: etag } : {}),
      profileState: 'saved',
      profileError: null,
    }),
  skipProfile: () => set({ profileState: 'skipped', profileError: null }),
  setPeriod: (period) => set({ period }),
  setSetup: ({ purpose, preparerId, reviewerId }) => set({ purpose, preparerId, reviewerId }),
  setCategories: (categories) => set({ categories: [...categories] }),
  toggleCategory: (code) =>
    set((state) => ({
      categories: state.categories.includes(code)
        ? state.categories.filter((item) => item !== code)
        : [...state.categories, code],
    })),
}));
