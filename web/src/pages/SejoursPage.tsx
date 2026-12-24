import { useState } from 'react';
import { CurrentPiaStockPanel } from '../components/CurrentPiaStockPanel';
import { OpsPage } from '../components/OperationsUI';

export default function SejoursPage() {
  const [terminal, setTerminal] = useState<'TOUS' | 'LCT' | 'TOGO'>('TOUS');
  return (
    <OpsPage>
      <CurrentPiaStockPanel terminal={terminal} onTerminalChange={setTerminal} />
    </OpsPage>
  );
}
