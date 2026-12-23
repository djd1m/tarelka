import { loadWebConfig } from '../../env';
import { CabinetScreen } from './cabinet-screen';

export const dynamic = 'force-dynamic';

export default function CabinetPage() {
  const config = loadWebConfig();
  return <CabinetScreen priceMinor={config.subscriptionPriceMinor} demo={config.paymentsMode === 'fake'} />;
}
