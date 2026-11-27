'use client';

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { apiFetch } from '../lib/api';
import { problemText, utcTimestamp } from '../lib/workbench';
import { profileDraftFrom, profilePayload, type TaxpayerProfile } from '../lib/case-intake';
import { profileFormSchema, type ProfileFormValues } from '../lib/case-intake-schemas';

export interface TaxpayerProfileFormHandle {
  save: () => Promise<boolean>;
}

interface TaxpayerProfileFormProps {
  clientId: string;
  profile: TaxpayerProfile | null;
  etag: string | null;
  onSaved: (profile: TaxpayerProfile, etag: string | null) => void;
  onSavingChange?: (saving: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onReload?: () => void;
  actions?: ReactNode;
  showMeta?: boolean;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toValues(profile: TaxpayerProfile | null): ProfileFormValues {
  const draft = profileDraftFrom(profile);
  return {
    taxpayerCategory: draft.taxpayerCategory,
    residentialStatusDefault: draft.residentialStatusDefault,
    citizenshipCountry: draft.citizenshipCountry,
    passportCountry: draft.passportCountry,
    representativeAssessee: draft.representativeAssessee,
  };
}

/**
 * Shared taxpayer-profile editor. Wizard step and the standalone profile page
 * both use it, so validation and the full-replacement PUT exist once. Extra
 * profileJson fields are preserved untouched.
 */
export const TaxpayerProfileForm = forwardRef<TaxpayerProfileFormHandle, TaxpayerProfileFormProps>(
  function TaxpayerProfileForm(
    {
      clientId,
      profile,
      etag,
      onSaved,
      onSavingChange,
      onDirtyChange,
      onReload,
      actions,
      showMeta = false,
    },
    ref,
  ) {
    const [serverError, setServerError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);
    const profileRef = useRef(profile);
    profileRef.current = profile;

    const form = useForm<ProfileFormValues>({
      resolver: zodResolver(profileFormSchema),
      defaultValues: toValues(profile),
    });
    const {
      register,
      handleSubmit,
      reset,
      formState: { errors, isDirty },
    } = form;

    useEffect(() => {
      onDirtyChange?.(isDirty);
    }, [isDirty, onDirtyChange]);

    const persist = useCallback(
      async (values: ProfileFormValues): Promise<boolean> => {
        if (savingRef.current) return false;
        savingRef.current = true;
        setSaving(true);
        onSavingChange?.(true);
        setServerError(null);
        try {
          const payload = profilePayload({
            ...values,
            profileJson: profileRef.current?.profileJson ?? {},
          });
          const response = await apiFetch(`/api/v1/clients/${clientId}/taxpayer-profile`, {
            method: 'PUT',
            headers: {
              'content-type': 'application/json',
              'if-match': etag ?? '"unrecorded"',
            },
            body: JSON.stringify(payload),
          });
          if (!response.ok) {
            setServerError(
              response.status === 412
                ? 'This client profile changed in another session. Reload the profile before saving again.'
                : await problemText(response),
            );
            return false;
          }
          const body = (await response.json()) as TaxpayerProfile;
          reset(toValues(body));
          onSaved(body, response.headers.get('etag'));
          return true;
        } catch (error) {
          setServerError(messageOf(error));
          return false;
        } finally {
          savingRef.current = false;
          setSaving(false);
          onSavingChange?.(false);
        }
      },
      [clientId, etag, onSaved, onSavingChange, reset],
    );

    useImperativeHandle(
      ref,
      () => ({
        save: async () => {
          let saved = false;
          await handleSubmit(async (values) => {
            saved = await persist(values);
          })();
          return saved;
        },
      }),
      [handleSubmit, persist],
    );

    const disabled = saving;

    return (
      <div className="wizard-form">
        <label className="field" htmlFor="profile-category">
          Taxpayer category
          <input
            id="profile-category"
            maxLength={60}
            aria-invalid={Boolean(errors.taxpayerCategory)}
            {...register('taxpayerCategory')}
          />
          {errors.taxpayerCategory?.message ? (
            <span className="field-error" role="alert">
              {errors.taxpayerCategory.message}
            </span>
          ) : null}
        </label>
        <label className="field" htmlFor="profile-status">
          Default residential status
          <input
            id="profile-status"
            maxLength={60}
            aria-invalid={Boolean(errors.residentialStatusDefault)}
            {...register('residentialStatusDefault')}
          />
          {errors.residentialStatusDefault?.message ? (
            <span className="field-error" role="alert">
              {errors.residentialStatusDefault.message}
            </span>
          ) : null}
        </label>
        <label className="field" htmlFor="profile-citizenship">
          Citizenship country (ISO alpha-2)
          <input
            id="profile-citizenship"
            maxLength={2}
            aria-invalid={Boolean(errors.citizenshipCountry)}
            {...register('citizenshipCountry')}
          />
          {errors.citizenshipCountry?.message ? (
            <span className="field-error" role="alert">
              {errors.citizenshipCountry.message}
            </span>
          ) : null}
        </label>
        <label className="field" htmlFor="profile-passport">
          Passport country (ISO alpha-2, no passport number)
          <input
            id="profile-passport"
            maxLength={2}
            aria-invalid={Boolean(errors.passportCountry)}
            {...register('passportCountry')}
          />
          {errors.passportCountry?.message ? (
            <span className="field-error" role="alert">
              {errors.passportCountry.message}
            </span>
          ) : null}
        </label>
        <label className="checkbox-field" htmlFor="profile-representative">
          <input
            id="profile-representative"
            type="checkbox"
            {...register('representativeAssessee')}
          />
          Representative assessee
        </label>

        {serverError ? (
          <p className="problem" role="alert">
            {serverError}
          </p>
        ) : null}
        {serverError && onReload ? (
          <div className="wizard-subsection">
            <button type="button" className="link" onClick={onReload}>
              Reload profile and discard local edits
            </button>
          </div>
        ) : null}

        {showMeta ? (
          <dl className="detail">
            <dt>Stored</dt>
            <dd>{profile?.updatedAt ? utcTimestamp(profile.updatedAt) : 'Not recorded'}</dd>
            <dt>Verification</dt>
            <dd>
              {profile?.verifiedAt
                ? `${utcTimestamp(profile.verifiedAt)} by ${profile.verifiedBy ?? 'unknown'}`
                : 'Not verified; verification is server-managed'}
            </dd>
            <dt>Extra fields</dt>
            <dd>
              {Object.keys(profile?.profileJson ?? {}).length} stored field
              {Object.keys(profile?.profileJson ?? {}).length === 1 ? '' : 's'} preserved unchanged
            </dd>
          </dl>
        ) : null}

        <div className="wizard-inline-actions">
          <button
            type="button"
            className="primary"
            onClick={() => void handleSubmit(persist)()}
            disabled={disabled}
          >
            {saving ? 'Saving profile…' : 'Save profile'}
          </button>
          {actions}
        </div>
      </div>
    );
  },
);
