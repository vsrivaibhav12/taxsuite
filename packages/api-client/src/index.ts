import createClient, { type Client } from 'openapi-fetch';
import type { paths } from './schema.js';

export type { components, paths } from './schema.js';

export type TaxSuiteClient = Client<paths>;

/**
 * Typed client generated from api/openapi.yaml. The contract, not hand-written
 * interfaces, is the source of truth for request and response shapes.
 */
export function createTaxSuiteClient(baseUrl: string): TaxSuiteClient {
  return createClient<paths>({ baseUrl });
}
