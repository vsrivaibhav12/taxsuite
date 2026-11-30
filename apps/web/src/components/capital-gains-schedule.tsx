'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { useItemAutosave } from '../lib/use-item-autosave';
import { BrokerImportPanel } from './broker-import-panel';
import { RevisionHistory } from './revision-history';
import { problemText } from '../lib/workbench';
import {
  CAPITAL_ASSET_CATEGORIES,
  CAPITAL_TRANSACTION_TYPES,
  EXEMPTION_SECTIONS,
  MANUAL_ENTRY_REFERENCE,
  assetCategoryOf,
  buildCapitalTransactionPayload,
  capitalTransactionFormSchema,
  capitalTransactionPatchForChanges,
  capitalTransactionProvenance,
  formatPaise,
  sumOptionalAmountPaise,
  transactionTypeLabel,
  type CapitalTransactionFormValues,
} from '../lib/capital-gains-schemas';

type CapitalTransaction = components['schemas']['CapitalTransaction'];
type SourceDocument = components['schemas']['SourceDocument'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function detail(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function yesNo(value: unknown): '' | 'true' | 'false' {
  return value === 'true' || value === 'false' ? value : '';
}

function defaultsFor(item: CapitalTransaction | null): CapitalTransactionFormValues {
  const matchedClass = assetCategoryOf(item?.assetClass)?.code ?? 'LISTED_EQUITY';
  return {
    assetClass: matchedClass,
    transactionType: item?.transactionType ?? 'TRANSFER',
    assetDescription: detail(item?.details?.assetDescription) || item?.assetIdentifier || '',
    assetIdentifier: item?.assetIdentifier ?? '',
    acquisitionDate: item?.acquisitionDate ?? '',
    transferDate: item?.transferDate ?? '',
    quantity: item?.quantity ?? '',
    grossConsideration: item?.grossConsideration ?? '',
    acquisitionCost: item?.acquisitionCost ?? '',
    improvementCost: item?.improvementCost ?? '0.00',
    transferExpenses: item?.transferExpenses ?? '0.00',
    sttAmount: item?.sttAmount ?? '0.00',
    fmv31Jan2018: detail(item?.details?.fmv31Jan2018),
    buyerName: detail(item?.details?.buyerName),
    buyerPan: detail(item?.details?.buyerPan),
    buyerSharePercent: detail(item?.details?.buyerSharePercent),
    buyerAddress: detail(item?.details?.buyerAddress),
    buyerPin: detail(item?.details?.buyerPin),
    buyerStateCode: detail(item?.details?.buyerStateCode),
    buyerCountryCode: detail(item?.details?.buyerCountryCode),
    stampDutyValue: detail(item?.details?.stampDutyValue),
    fmv50CA: detail(item?.details?.fmv50CA),
    cgasDepositDate: detail(item?.details?.cgasDepositDate),
    cgasAccountNo: detail(item?.details?.cgasAccountNo),
    cgasIfsc: detail(item?.details?.cgasIfsc),
    usedForAgriculture: yesNo(item?.details?.usedForAgriculture),
    compulsoryAcquisition: yesNo(item?.details?.compulsoryAcquisition),
    usedForIndustry: yesNo(item?.details?.usedForIndustry),
    shiftedFromUrbanArea: yesNo(item?.details?.shiftedFromUrbanArea),
    shiftingExpenses: detail(item?.details?.shiftingExpenses),
    exemptionSection: (['54', '54F', '54EC', '54B', '54D', '54G'].includes(
      detail(item?.details?.exemptionSection),
    )
      ? detail(item?.details?.exemptionSection)
      : '') as CapitalTransactionFormValues['exemptionSection'],
    propertyKind: ([
      'RESIDENTIAL_HOUSE',
      'AGRICULTURAL_LAND',
      'INDUSTRIAL_UNDERTAKING',
      'OTHER',
    ].includes(detail(item?.details?.propertyKind))
      ? detail(item?.details?.propertyKind)
      : '') as CapitalTransactionFormValues['propertyKind'],
    newAssetCost: detail(item?.details?.newAssetCost),
    newAssetDate: detail(item?.details?.newAssetDate),
    newAssetKind: item?.details?.newAssetKind === 'CONSTRUCTION' ? 'CONSTRUCTION' : 'PURCHASE',
    cgasDeposit: detail(item?.details?.cgasDeposit),
    ownsOtherHouse: (['true', 'false'].includes(detail(item?.details?.ownsOtherHouse))
      ? detail(item?.details?.ownsOtherHouse)
      : '') as CapitalTransactionFormValues['ownsOtherHouse'],
    sourceDocumentId: item?.sourceDocumentId ?? '',
    sourceReference: item?.sourceReference ?? MANUAL_ENTRY_REFERENCE,
    note: detail(item?.details?.note),
  };
}

function normalized(values: CapitalTransactionFormValues): CapitalTransactionFormValues {
  return {
    assetClass: values.assetClass,
    transactionType: values.transactionType,
    assetDescription: values.assetDescription.trim(),
    assetIdentifier: values.assetIdentifier.trim(),
    acquisitionDate: values.acquisitionDate.trim(),
    transferDate: values.transferDate.trim(),
    quantity: values.quantity.trim(),
    grossConsideration: values.grossConsideration.trim(),
    acquisitionCost: values.acquisitionCost.trim(),
    improvementCost: values.improvementCost.trim(),
    transferExpenses: values.transferExpenses.trim(),
    sttAmount: values.sttAmount.trim(),
    fmv31Jan2018: values.fmv31Jan2018.trim(),
    buyerName: values.buyerName.trim(),
    buyerPan: values.buyerPan.trim().toUpperCase(),
    buyerSharePercent: values.buyerSharePercent.trim(),
    buyerAddress: values.buyerAddress.trim(),
    buyerPin: values.buyerPin.trim(),
    buyerStateCode: values.buyerStateCode.trim(),
    buyerCountryCode: values.buyerCountryCode.trim(),
    stampDutyValue: values.stampDutyValue.trim(),
    fmv50CA: values.fmv50CA.trim(),
    cgasDepositDate: values.cgasDepositDate.trim(),
    cgasAccountNo: values.cgasAccountNo.trim(),
    cgasIfsc: values.cgasIfsc.trim(),
    exemptionSection: values.exemptionSection,
    usedForAgriculture: values.usedForAgriculture,
    compulsoryAcquisition: values.compulsoryAcquisition,
    usedForIndustry: values.usedForIndustry,
    shiftedFromUrbanArea: values.shiftedFromUrbanArea,
    shiftingExpenses: values.shiftingExpenses.trim(),
    propertyKind: values.propertyKind,
    newAssetCost: values.newAssetCost.trim(),
    newAssetDate: values.newAssetDate.trim(),
    newAssetKind: values.newAssetKind,
    cgasDeposit: values.cgasDeposit.trim(),
    ownsOtherHouse: values.ownsOtherHouse,
    sourceDocumentId: values.sourceDocumentId.trim(),
    sourceReference: values.sourceReference.trim(),
    note: values.note.trim(),
  };
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This capital transaction changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409) {
    return Promise.resolve('This case is locked; capital transactions cannot change.');
  }
  return problemText(response);
}

function YesNoField({
  id,
  label,
  error,
  registration,
}: {
  id: string;
  label: string;
  error: string | undefined;
  registration: ReturnType<ReturnType<typeof useForm<CapitalTransactionFormValues>>['register']>;
}) {
  return (
    <Field id={id} label={label} error={error}>
      <select id={id} {...registration}>
        <option value="">Not stated</option>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    </Field>
  );
}

function Field({
  id,
  label,
  error,
  children,
  wide,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <label className={wide ? 'field field-wide' : 'field'} htmlFor={id}>
      {label}
      {children}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

function CapitalTransactionForm({
  caseId,
  item,
  documents,
  onSaved,
  onAutosaved,
  onCancel,
}: {
  caseId: string;
  item: CapitalTransaction | null;
  documents: SourceDocument[];
  onSaved: (message: string) => void;
  onAutosaved: () => void;
  onCancel: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    getValues,
    formState: { errors },
  } = useForm<CapitalTransactionFormValues>({
    resolver: zodResolver(capitalTransactionFormSchema),
    defaultValues: defaultsFor(item),
  });
  const selectedDocumentId = watch('sourceDocumentId');
  const selectedCategory = assetCategoryOf(watch('assetClass'));
  const itemId = item?.id ?? null;

  const { saveState, saveMessage, version, flush, settle } =
    useItemAutosave<CapitalTransactionFormValues>({
      collectionUrl: `${API}/tax-cases/${caseId}/capital-transactions`,
      itemId,
      initialVersion: item?.version ?? 0,
      initialValues: item ? normalized(defaultsFor(item)) : null,
      getValues: () => getValues(),
      parse: (values) => {
        const parsed = capitalTransactionFormSchema.safeParse(values);
        return parsed.success ? { success: true, data: parsed.data } : { success: false };
      },
      patchFor: capitalTransactionPatchForChanges,
      subscribe: (listener) => {
        const subscription = watch(() => listener());
        return () => subscription.unsubscribe();
      },
      onAutosaved,
      conflictMessage:
        'This capital transaction changed in another session, so the change was not saved.',
      lockedMessage: 'This case is locked; the change was not saved.',
    });

  async function persist(values: CapitalTransactionFormValues): Promise<void> {
    if (itemId) {
      await settle();
      return;
    }
    if (creating) return;
    setCreating(true);
    setServerError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/capital-transactions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildCapitalTransactionPayload(values)),
      });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved('Capital transaction added.');
    } catch (failure) {
      setServerError(textOf(failure));
    } finally {
      setCreating(false);
    }
  }

  async function cancel(): Promise<void> {
    if (!itemId) {
      onCancel();
      return;
    }
    if (await settle()) onCancel();
  }

  return (
    <form
      className="wizard-form income-form"
      onSubmit={handleSubmit(persist)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onCancel();
        }
      }}
      aria-label={item ? 'Edit capital transaction' : 'Add capital transaction'}
    >
      <div className="income-form-grid">
        <Field id="cg-asset-class" label="Asset category" error={errors.assetClass?.message}>
          <select id="cg-asset-class" {...register('assetClass')}>
            {CAPITAL_ASSET_CATEGORIES.map((category) => (
              <option key={category.code} value={category.code}>
                {category.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="cg-tx-type" label="Transaction type" error={errors.transactionType?.message}>
          <select id="cg-tx-type" {...register('transactionType')}>
            {CAPITAL_TRANSACTION_TYPES.map((tx) => (
              <option key={tx.code} value={tx.code}>
                {tx.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="cg-asset-description"
          label="Asset description"
          error={errors.assetDescription?.message}
        >
          <input
            id="cg-asset-description"
            autoFocus
            maxLength={200}
            placeholder="Reliance Industries Ltd / Plot 12, Pune"
            aria-invalid={Boolean(errors.assetDescription)}
            {...register('assetDescription')}
          />
        </Field>
        <Field
          id="cg-asset-identifier"
          label="ISIN / folio / property ref (optional)"
          error={errors.assetIdentifier?.message}
        >
          <input
            id="cg-asset-identifier"
            maxLength={120}
            placeholder="INE002A01018"
            aria-invalid={Boolean(errors.assetIdentifier)}
            {...register('assetIdentifier')}
          />
        </Field>
        <Field
          id="cg-acq-date"
          label="Acquisition date (YYYY-MM-DD)"
          error={errors.acquisitionDate?.message}
        >
          <input
            id="cg-acq-date"
            placeholder="2017-06-15"
            aria-invalid={Boolean(errors.acquisitionDate)}
            {...register('acquisitionDate')}
          />
        </Field>
        <Field
          id="cg-transfer-date"
          label="Transfer date (YYYY-MM-DD)"
          error={errors.transferDate?.message}
        >
          <input
            id="cg-transfer-date"
            placeholder="2025-11-10"
            aria-invalid={Boolean(errors.transferDate)}
            {...register('transferDate')}
          />
        </Field>
        <Field
          id="cg-quantity"
          label="Quantity / units (optional)"
          error={errors.quantity?.message}
        >
          <input
            id="cg-quantity"
            inputMode="decimal"
            placeholder="100.0000"
            aria-invalid={Boolean(errors.quantity)}
            {...register('quantity')}
          />
        </Field>
        <Field
          id="cg-consideration"
          label="Full value of consideration"
          error={errors.grossConsideration?.message}
        >
          <input
            id="cg-consideration"
            inputMode="decimal"
            placeholder="295000.00"
            aria-invalid={Boolean(errors.grossConsideration)}
            {...register('grossConsideration')}
          />
        </Field>
        <Field id="cg-acq-cost" label="Cost of acquisition" error={errors.acquisitionCost?.message}>
          <input
            id="cg-acq-cost"
            inputMode="decimal"
            placeholder="140000.00"
            aria-invalid={Boolean(errors.acquisitionCost)}
            {...register('acquisitionCost')}
          />
        </Field>
        <Field id="cg-imp-cost" label="Cost of improvement" error={errors.improvementCost?.message}>
          <input
            id="cg-imp-cost"
            inputMode="decimal"
            placeholder="0.00"
            aria-invalid={Boolean(errors.improvementCost)}
            {...register('improvementCost')}
          />
        </Field>
        <Field
          id="cg-transfer-expenses"
          label="Transfer / brokerage expenses"
          error={errors.transferExpenses?.message}
        >
          <input
            id="cg-transfer-expenses"
            inputMode="decimal"
            placeholder="0.00"
            aria-invalid={Boolean(errors.transferExpenses)}
            {...register('transferExpenses')}
          />
        </Field>
        <Field id="cg-stt" label="STT paid" error={errors.sttAmount?.message}>
          <input
            id="cg-stt"
            inputMode="decimal"
            placeholder="0.00"
            aria-invalid={Boolean(errors.sttAmount)}
            {...register('sttAmount')}
          />
        </Field>
        {watch('assetClass') === 'UNLISTED_SHARES' ? (
          <Field
            id="cg-fmv-50ca"
            label="Fair market value under s.50CA"
            error={errors.fmv50CA?.message}
          >
            <input
              id="cg-fmv-50ca"
              inputMode="decimal"
              placeholder="0.00"
              aria-invalid={Boolean(errors.fmv50CA)}
              {...register('fmv50CA')}
            />
          </Field>
        ) : null}
        {selectedCategory?.supportsGrandfatheringFmv ? (
          <Field
            id="cg-fmv-2018"
            label="FMV on 31-Jan-2018 (s.55(2)(ac), per unit or total as documented)"
            error={errors.fmv31Jan2018?.message}
          >
            <input
              id="cg-fmv-2018"
              inputMode="decimal"
              placeholder="962.00"
              aria-invalid={Boolean(errors.fmv31Jan2018)}
              {...register('fmv31Jan2018')}
            />
            <span className="small muted">
              Recorded for pre-31-Jan-2018 acquisitions; deemed cost and s.112A exemption await CA
              rule release.
            </span>
          </Field>
        ) : null}
        {watch('assetClass') === 'IMMOVABLE_PROPERTY' ? (
          <Field id="cg-property-kind" label="Property kind" error={errors.propertyKind?.message}>
            <select id="cg-property-kind" {...register('propertyKind')}>
              <option value="">Not stated</option>
              <option value="RESIDENTIAL_HOUSE">Residential house</option>
              <option value="AGRICULTURAL_LAND">Agricultural land</option>
              <option value="INDUSTRIAL_UNDERTAKING">
                Industrial undertaking's land or building
              </option>
              <option value="OTHER">Land or other building</option>
            </select>
          </Field>
        ) : null}
        {watch('assetClass') === 'IMMOVABLE_PROPERTY' ? (
          <>
            <Field id="cg-buyer-name" label="Buyer name" error={errors.buyerName?.message}>
              <input
                id="cg-buyer-name"
                maxLength={120}
                aria-invalid={Boolean(errors.buyerName)}
                {...register('buyerName')}
              />
            </Field>
            <Field id="cg-buyer-pan" label="Buyer PAN (optional)" error={errors.buyerPan?.message}>
              <input
                id="cg-buyer-pan"
                maxLength={10}
                aria-invalid={Boolean(errors.buyerPan)}
                {...register('buyerPan')}
              />
            </Field>
            <Field
              id="cg-buyer-share"
              label="Buyer share of the sale (%)"
              error={errors.buyerSharePercent?.message}
            >
              <input
                id="cg-buyer-share"
                inputMode="decimal"
                placeholder="100"
                aria-invalid={Boolean(errors.buyerSharePercent)}
                {...register('buyerSharePercent')}
              />
            </Field>
            <Field id="cg-buyer-pin" label="Property PIN code" error={errors.buyerPin?.message}>
              <input
                id="cg-buyer-pin"
                inputMode="numeric"
                maxLength={6}
                aria-invalid={Boolean(errors.buyerPin)}
                {...register('buyerPin')}
              />
            </Field>
            <Field id="cg-buyer-state" label="State code" error={errors.buyerStateCode?.message}>
              <input
                id="cg-buyer-state"
                inputMode="numeric"
                maxLength={2}
                aria-invalid={Boolean(errors.buyerStateCode)}
                {...register('buyerStateCode')}
              />
            </Field>
            <Field
              id="cg-buyer-country"
              label="Country code (91 for India)"
              error={errors.buyerCountryCode?.message}
            >
              <input
                id="cg-buyer-country"
                inputMode="numeric"
                maxLength={4}
                aria-invalid={Boolean(errors.buyerCountryCode)}
                {...register('buyerCountryCode')}
              />
            </Field>
            <Field
              id="cg-stamp-value"
              label="Stamp-duty value (s.50C)"
              error={errors.stampDutyValue?.message}
            >
              <input
                id="cg-stamp-value"
                inputMode="decimal"
                placeholder="0.00"
                aria-invalid={Boolean(errors.stampDutyValue)}
                {...register('stampDutyValue')}
              />
            </Field>
            <Field
              id="cg-buyer-address"
              label="Property address"
              error={errors.buyerAddress?.message}
              wide
            >
              <input
                id="cg-buyer-address"
                maxLength={300}
                aria-invalid={Boolean(errors.buyerAddress)}
                {...register('buyerAddress')}
              />
            </Field>
          </>
        ) : null}
        <Field
          id="cg-exemption"
          label="Reinvestment exemption (long-term gains)"
          error={errors.exemptionSection?.message}
          wide
        >
          <select id="cg-exemption" {...register('exemptionSection')}>
            {EXEMPTION_SECTIONS.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="small muted">
            Applied by the engine from an owner-unverified release (A-070 to A-072); lock-in periods
            are not tracked.
          </span>
        </Field>
        {watch('exemptionSection') !== '' ? (
          <>
            <Field
              id="cg-new-cost"
              label={
                watch('exemptionSection') === '54EC'
                  ? 'Amount invested in bonds'
                  : 'Cost of new house'
              }
              error={errors.newAssetCost?.message}
            >
              <input
                id="cg-new-cost"
                inputMode="decimal"
                placeholder="0.00"
                aria-invalid={Boolean(errors.newAssetCost)}
                {...register('newAssetCost')}
              />
            </Field>
            <Field
              id="cg-new-date"
              label={
                watch('exemptionSection') === '54EC'
                  ? 'Date bonds bought'
                  : 'Date bought or completed'
              }
              error={errors.newAssetDate?.message}
            >
              <input
                id="cg-new-date"
                placeholder="YYYY-MM-DD"
                aria-invalid={Boolean(errors.newAssetDate)}
                {...register('newAssetDate')}
              />
            </Field>
            {watch('exemptionSection') === '54B' ? (
              <YesNoField
                id="cg-farmed"
                label="Used for agriculture in the two years before the sale?"
                error={errors.usedForAgriculture?.message}
                registration={register('usedForAgriculture')}
              />
            ) : null}
            {watch('exemptionSection') === '54D' ? (
              <>
                <YesNoField
                  id="cg-compulsory"
                  label="Compulsorily acquired?"
                  error={errors.compulsoryAcquisition?.message}
                  registration={register('compulsoryAcquisition')}
                />
                <YesNoField
                  id="cg-industrial-use"
                  label="Used by the industrial undertaking in the two years before?"
                  error={errors.usedForIndustry?.message}
                  registration={register('usedForIndustry')}
                />
              </>
            ) : null}
            {watch('exemptionSection') === '54G' ? (
              <>
                <YesNoField
                  id="cg-shifted"
                  label="Undertaking shifted out of an urban area?"
                  error={errors.shiftedFromUrbanArea?.message}
                  registration={register('shiftedFromUrbanArea')}
                />
                <Field
                  id="cg-shifting"
                  label="Shifting expenses"
                  error={errors.shiftingExpenses?.message}
                >
                  <input
                    id="cg-shifting"
                    inputMode="decimal"
                    placeholder="0.00"
                    aria-invalid={Boolean(errors.shiftingExpenses)}
                    {...register('shiftingExpenses')}
                  />
                </Field>
              </>
            ) : null}
            {watch('exemptionSection') !== '54EC' ? (
              <>
                {watch('exemptionSection') === '54' || watch('exemptionSection') === '54F' ? (
                  <Field
                    id="cg-new-kind"
                    label="New house acquired by"
                    error={errors.newAssetKind?.message}
                  >
                    <select id="cg-new-kind" {...register('newAssetKind')}>
                      <option value="PURCHASE">Purchase</option>
                      <option value="CONSTRUCTION">Construction</option>
                    </select>
                  </Field>
                ) : null}
                <Field
                  id="cg-cgas"
                  label="Deposit in Capital Gains Account Scheme"
                  error={errors.cgasDeposit?.message}
                >
                  <input
                    id="cg-cgas"
                    inputMode="decimal"
                    placeholder="0.00"
                    aria-invalid={Boolean(errors.cgasDeposit)}
                    {...register('cgasDeposit')}
                  />
                </Field>
                <Field
                  id="cg-cgas-date"
                  label="Deposit date"
                  error={errors.cgasDepositDate?.message}
                >
                  <input
                    id="cg-cgas-date"
                    placeholder="YYYY-MM-DD"
                    aria-invalid={Boolean(errors.cgasDepositDate)}
                    {...register('cgasDepositDate')}
                  />
                </Field>
                <Field
                  id="cg-cgas-account"
                  label="Account number"
                  error={errors.cgasAccountNo?.message}
                >
                  <input
                    id="cg-cgas-account"
                    maxLength={30}
                    aria-invalid={Boolean(errors.cgasAccountNo)}
                    {...register('cgasAccountNo')}
                  />
                </Field>
                <Field id="cg-cgas-ifsc" label="IFSC" error={errors.cgasIfsc?.message}>
                  <input
                    id="cg-cgas-ifsc"
                    maxLength={11}
                    aria-invalid={Boolean(errors.cgasIfsc)}
                    {...register('cgasIfsc')}
                  />
                </Field>
              </>
            ) : null}
            {watch('exemptionSection') === '54F' ? (
              <Field
                id="cg-other-house"
                label="Owns more than one other residential house?"
                error={errors.ownsOtherHouse?.message}
              >
                <select id="cg-other-house" {...register('ownsOtherHouse')}>
                  <option value="">Not stated</option>
                  <option value="false">No</option>
                  <option value="true">Yes</option>
                </select>
              </Field>
            ) : null}
          </>
        ) : null}
        <Field id="cg-document" label="Source document" error={errors.sourceDocumentId?.message}>
          <select id="cg-document" {...register('sourceDocumentId')}>
            <option value="">No source document — manual entry</option>
            {documents.map((document) => (
              <option key={document.id} value={document.id}>
                {document.filename} · {document.documentType} · {document.status}
              </option>
            ))}
          </select>
          <span className="small muted">
            {selectedDocumentId
              ? 'The transaction cites this document; the document is not confirmed here.'
              : 'No document selected: recorded as a manual entry.'}
          </span>
        </Field>
        <Field id="cg-reference" label="Source reference" error={errors.sourceReference?.message}>
          <input
            id="cg-reference"
            maxLength={300}
            aria-invalid={Boolean(errors.sourceReference)}
            {...register('sourceReference')}
          />
        </Field>
        <Field id="cg-note" label="Note" error={errors.note?.message} wide>
          <input
            id="cg-note"
            maxLength={500}
            aria-invalid={Boolean(errors.note)}
            {...register('note')}
          />
        </Field>
      </div>
      <p className="small muted">
        {item
          ? 'Edits save automatically about a second after you stop typing, through the versioned API; Save now forces an immediate save. Gain/loss, indexation, and s.112A exemption are never computed in the browser.'
          : 'Values are recorded as entered. Gain/loss, s.55(2)(ac) deemed cost, and s.112A exemption await an approved CA rule release.'}
      </p>
      {itemId ? (
        <div className="autosave-status">
          {saveState === 'pending' ? (
            <p className="small muted" role="status">
              Changes pending save…
            </p>
          ) : null}
          {saveState === 'saving' ? (
            <p className="small muted" role="status">
              Saving…
            </p>
          ) : null}
          {saveState === 'saved' ? (
            <p className="state state-accepted" role="status">
              All changes saved at version {version}.
            </p>
          ) : null}
          {saveState === 'invalid' ? (
            <p className="problem" role="alert">
              {saveMessage}
            </p>
          ) : null}
          {saveState === 'conflict' ? (
            <p className="problem" role="alert">
              {saveMessage}{' '}
              <button
                type="button"
                className="link"
                onClick={() => {
                  onCancel();
                  onAutosaved();
                }}
              >
                Reload workspace
              </button>
            </p>
          ) : null}
          {saveState === 'error' ? (
            <p className="problem" role="alert">
              {saveMessage}{' '}
              <button type="button" className="link" onClick={() => void flush()}>
                Retry save
              </button>
            </p>
          ) : null}
        </div>
      ) : null}
      {serverError ? (
        <p className="problem" role="alert">
          {serverError}
        </p>
      ) : null}
      <div className="wizard-inline-actions">
        <button type="submit" className="primary" disabled={creating || saveState === 'saving'}>
          {item ? 'Save now' : creating ? 'Adding…' : 'Add transaction'}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => void cancel()}
          disabled={creating}
        >
          {item ? 'Close' : 'Cancel'}
        </button>
      </div>
    </form>
  );
}

export function CapitalGainsSchedule({
  caseId,
  items,
  documents,
  locked,
  onChanged,
  yearStart = 2025,
}: {
  caseId: string;
  items: CapitalTransaction[];
  documents: SourceDocument[];
  locked: boolean;
  onChanged: () => void;
  /** Calendar year the financial year starts in; the broker import keeps only sales inside it. */
  yearStart?: number;
}) {
  const [editor, setEditor] = useState<{ item: CapitalTransaction | null } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const withoutDocument = items.filter((item) => !item.sourceDocumentId);
  const documentName = (id: string | null | undefined) =>
    documents.find((document) => document.id === id)?.filename ?? null;

  async function remove(item: CapitalTransaction): Promise<void> {
    if (deletingId) return;
    setDeletingId(item.id);
    setRowError(null);
    try {
      const response = await apiFetch(
        `${API}/tax-cases/${caseId}/capital-transactions/${item.id}`,
        {
          method: 'DELETE',
          headers: { 'if-match': `"${item.version}"` },
        },
      );
      if (!response.ok) {
        setRowError(await saveError(response.status, response));
        return;
      }
      setConfirmDeleteId(null);
      setNotice('Capital transaction removed.');
      onChanged();
    } catch (failure) {
      setRowError(textOf(failure));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="income-editor">
      <div className="income-editor-head">
        <div>
          <h3>Capital gains schedule</h3>
          <p className="small muted">
            Record each capital asset transaction with dates, full consideration,
            acquisition/improvement costs, transfer expenses, 31-Jan-2018 FMV (where applicable),
            and provenance.
          </p>
        </div>
        {!locked && !editor ? (
          <button type="button" className="secondary" onClick={() => setEditor({ item: null })}>
            Add transaction
          </button>
        ) : null}
      </div>

      <p className="notice" role="note">
        <strong>Computed from an owner-unverified release (A-060 to A-066):</strong> transfers in FY
        2025-26 are classified short- or long-term, s.111A / s.112 / s.112A rates, the ₹1.25L
        exemption, 31 January 2018 grandfathering, indexation for old property and s.70/74 set-off
        and s.115BBH for virtual digital assets are applied by the engine, as are the ss.54, 54B,
        54D, 54EC, 54F and 54G exemptions when an entry's details name the section and the new
        asset. Other exemptions are not computed.
      </p>

      {locked ? (
        <p className="notice">This case is locked; capital transactions are read-only.</p>
      ) : (
        <BrokerImportPanel
          caseId={caseId}
          items={items}
          yearStart={yearStart}
          onChanged={onChanged}
        />
      )}

      {items.length === 0 ? (
        <p className="muted">
          No capital transactions recorded yet. An empty schedule records no transactions rather
          than confirming nil capital gains.
        </p>
      ) : (
        <>
          {withoutDocument.length > 0 ? (
            <p className="notice">
              {withoutDocument.length === 1
                ? 'One capital transaction has no linked document and is recorded as a manual entry.'
                : `${withoutDocument.length} capital transactions have no linked document and are recorded as manual entries.`}
            </p>
          ) : null}
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Asset &amp; category</th>
                  <th scope="col">Type &amp; dates</th>
                  <th scope="col">Consideration</th>
                  <th scope="col">Cost / Imp / Exp</th>
                  <th scope="col">31-Jan-18 FMV</th>
                  <th scope="col">Gain / 112A status</th>
                  <th scope="col">Provenance</th>
                  {!locked ? <th scope="col">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const categoryLabel = assetCategoryOf(item.assetClass)?.label ?? item.assetClass;
                  const description = detail(item.details?.assetDescription);
                  const fmv = detail(item.details?.fmv31Jan2018);
                  return (
                    <tr key={item.id}>
                      <td>
                        <div>{description || item.assetIdentifier || '—'}</div>
                        <div className="small muted">
                          {categoryLabel}
                          {item.assetIdentifier && description ? ` · ${item.assetIdentifier}` : ''}
                        </div>
                      </td>
                      <td>
                        <div>{transactionTypeLabel(item.transactionType)}</div>
                        <div className="small muted">
                          {item.acquisitionDate || '—'} → {item.transferDate || '—'}
                        </div>
                      </td>
                      <td className="numeric">{item.grossConsideration ?? '—'}</td>
                      <td className="numeric">
                        <div>Acq: {item.acquisitionCost ?? '—'}</div>
                        <div className="small muted">
                          Imp: {item.improvementCost} · Exp: {item.transferExpenses}
                        </div>
                      </td>
                      <td className="numeric">{fmv || '—'}</td>
                      <td>Awaiting CA rule release</td>
                      <td>
                        {capitalTransactionProvenance(item)}
                        {documentName(item.sourceDocumentId)
                          ? ` · ${documentName(item.sourceDocumentId)}`
                          : ''}
                      </td>
                      {!locked ? (
                        <td>
                          {confirmDeleteId === item.id ? (
                            <>
                              <button
                                type="button"
                                className="link"
                                onClick={() => void remove(item)}
                                disabled={deletingId === item.id}
                              >
                                {deletingId === item.id ? 'Removing…' : 'Confirm remove'}
                              </button>{' '}
                              <button
                                type="button"
                                className="link"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="link"
                                onClick={() => setHistoryId(historyId === item.id ? null : item.id)}
                                aria-expanded={historyId === item.id}
                              >
                                History
                              </button>{' '}
                              <button
                                type="button"
                                className="link"
                                onClick={() => setEditor({ item })}
                                disabled={editor !== null}
                              >
                                Edit
                              </button>{' '}
                              <button
                                type="button"
                                className="link"
                                onClick={() => setConfirmDeleteId(item.id)}
                                disabled={editor !== null}
                              >
                                Remove
                              </button>
                            </>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul
            className="small muted"
            aria-label="Recorded capital transaction figures (uncomputed)"
          >
            <li>
              Recorded gross consideration:{' '}
              {formatPaise(sumOptionalAmountPaise(items.map((item) => item.grossConsideration)))}{' '}
              across {items.length} {items.length === 1 ? 'transaction' : 'transactions'}
            </li>
            <li>
              Recorded acquisition cost:{' '}
              {formatPaise(sumOptionalAmountPaise(items.map((item) => item.acquisitionCost)))} (gain
              and 112A exemption awaiting CA rule release)
            </li>
          </ul>
        </>
      )}

      {historyId
        ? (() => {
            const historyItem = items.find((entry) => entry.id === historyId);
            return historyItem ? (
              <RevisionHistory
                caseId={caseId}
                entityType="CAPITAL_TRANSACTION"
                entityId={historyItem.id}
                heading={
                  detail(historyItem.details?.assetDescription) ||
                  historyItem.assetIdentifier ||
                  'capital transaction'
                }
                onClose={() => setHistoryId(null)}
              />
            ) : null;
          })()
        : null}

      {notice ? (
        <p className="state state-accepted" role="status">
          {notice}
        </p>
      ) : null}
      {rowError ? (
        <p className="problem" role="alert">
          {rowError}
        </p>
      ) : null}

      {editor ? (
        <CapitalTransactionForm
          key={editor.item?.id ?? 'new'}
          caseId={caseId}
          item={editor.item}
          documents={documents}
          onAutosaved={onChanged}
          onCancel={() => setEditor(null)}
          onSaved={(message) => {
            setEditor(null);
            setNotice(message);
            onChanged();
          }}
        />
      ) : null}

      <div className="wizard-subsection">
        <h3>What this schedule does not compute</h3>
        <ul>
          <li>
            <strong>Holding period &amp; STCG / LTCG split</strong> — asset-class holding thresholds
            and post-Finance-Act-2024 rate cutoffs await an approved Capital Gains rule release.
          </li>
          <li>
            <strong>Grandfathering &amp; s.112A exemption</strong> — s.55(2)(ac) deemed cost and the
            ₹1,25,000 LTCG exemption are never calculated in the browser.
          </li>
          <li>
            <strong>VDA (s.115BBH), exemptions &amp; set-off</strong> — computed by the engine on
            the server, never in the browser.
          </li>
        </ul>
      </div>
    </div>
  );
}
