import { TaxpayerIdentityPage } from './taxpayer-identity-page';

export default async function ClientTaxpayerIdentityPage({
  params,
}: {
  params: Promise<{ clientId: string }>;
}) {
  const { clientId } = await params;
  return <TaxpayerIdentityPage clientId={clientId} />;
}
