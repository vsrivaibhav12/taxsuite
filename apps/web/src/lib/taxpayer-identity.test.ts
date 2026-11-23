import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EMPLOYER_CATEGORY_LABELS,
  ITR_STATE_CODES,
  emptyBankRow,
  emptyIdentityForm,
  formFromIdentity,
  identityPayload,
  problemMessages,
} from './taxpayer-identity';

const schemaPath = path.resolve(
  __dirname,
  '../../../../knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1/ITR-1_2026_Main_V1.1.json',
);

type Node = { $ref?: string; enum?: string[]; properties?: Record<string, Node> };

function schemaEnum(...pathParts: string[]): string[] {
  const schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as {
    definitions: Record<string, Node>;
  };
  const resolve = (node: Node | undefined): Node => {
    if (!node) throw new Error('schema path not found');
    return node.$ref ? resolve(schema.definitions[node.$ref.split('/').pop() as string]) : node;
  };
  let node = resolve(schema.definitions.ITR1);
  for (const part of pathParts) node = resolve(node.properties?.[part]);
  return node.enum ?? [];
}

describe('identity form helpers', () => {
  it('keeps the state and employer code lists identical to the pinned schema', () => {
    expect(ITR_STATE_CODES.map(([code]) => code)).toEqual(
      schemaEnum('PersonalInfo', 'Address', 'StateCode'),
    );
    expect([...EMPLOYER_CATEGORY_LABELS.map(([code]) => code)].sort()).toEqual(
      schemaEnum('PersonalInfo', 'EmployerCategory').sort(),
    );
  });

  it('builds a payload that trims text, omits blanks and drops empty bank rows', () => {
    const form = {
      ...emptyIdentityForm(),
      firstName: ' Asha ',
      dateOfBirth: '1985-04-12',
      fatherName: ' Ravi ',
      residenceNo: '12',
      localityOrArea: 'MG Road',
      cityOrTownOrDistrict: 'Bengaluru',
      stateCode: '15',
      pinCode: '560001',
      bankAccounts: [
        emptyBankRow(),
        {
          ifscCode: 'hdfc0001234',
          bankName: 'Bank',
          accountNo: '1234',
          accountType: 'SB',
          useForRefund: true,
        },
      ],
    };
    const payload = identityPayload(form) as {
      firstName?: string;
      middleName?: string;
      fatherName: string;
      address: { residenceName?: string };
      bankAccounts: Array<{ ifscCode: string }>;
    };
    expect(payload.firstName).toBe('Asha');
    expect(payload.middleName).toBeUndefined();
    expect(payload.fatherName).toBe('Ravi');
    expect(payload.bankAccounts).toHaveLength(1);
    expect(payload.bankAccounts[0]?.ifscCode).toBe('HDFC0001234');
    expect(payload.address.residenceName).toBeUndefined();
  });

  it('round-trips a stored identity', () => {
    const payload = identityPayload({
      ...emptyIdentityForm(),
      dateOfBirth: '1990-01-01',
      fatherName: 'F',
      residenceNo: '1',
      localityOrArea: 'L',
      cityOrTownOrDistrict: 'C',
      stateCode: '29',
      pinCode: '600001',
    });
    const form = formFromIdentity(payload as never);
    expect(form.stateCode).toBe('29');
    expect(form.mobileCountryCode).toBe('91');
    expect(identityPayload(form)).toEqual(payload);
  });

  it('prefers per-field errors from a problem response', () => {
    expect(
      problemMessages({
        detail: 'Invalid /x',
        fieldErrors: [{ path: '/pinCode', message: 'pinCode must be six digits' }],
      }),
    ).toEqual(['pinCode must be six digits']);
    expect(problemMessages({ detail: 'Nope' })).toEqual(['Nope']);
    expect(problemMessages(null)).toEqual([]);
  });
});
