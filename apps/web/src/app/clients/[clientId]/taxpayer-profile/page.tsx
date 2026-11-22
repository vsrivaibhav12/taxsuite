import { TaxpayerProfilePage } from './taxpayer-profile-page';

export default async function ClientTaxpayerProfilePage({
  params,
}: {
  params: Promise<{ clientId: string }>;
}) {
  const { clientId } = await params;
  return <TaxpayerProfilePage clientId={clientId} />;
}
