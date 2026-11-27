import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadItrWalaPin, prepareItrWalaCheckout } from '../src/reference/itr-wala.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspaceRoot = path.resolve(packageRoot, '..', '..');
const pinPath = path.join(packageRoot, 'reference', 'itr-wala.pin.json');

async function main(): Promise<void> {
  const pin = await loadItrWalaPin(pinPath);
  const checkout = await prepareItrWalaCheckout(workspaceRoot, pin);
  console.log(`Pinned ${pin.id} at ${pin.commit}`);
  console.log(`Checkout: ${checkout}`);
  console.log(`Licence: ${pin.license} (${path.join(checkout, pin.licenseFile)})`);
  console.log(pin.attribution);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
