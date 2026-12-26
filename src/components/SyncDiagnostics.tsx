import { useState, useSyncExternalStore } from 'react';
import { syncDiagnosticReport } from '../syncDiagnostics';
import type { SyncDiagnosticInput } from '../syncDiagnostics';

const events = ['online', 'offline'];
function listenNetwork(change: () => void) {
  events.forEach(event => window.addEventListener(event, change));
  return () => events.forEach(event => window.removeEventListener(event, change));
}

export default function SyncDiagnostics(props: Omit<SyncDiagnosticInput, 'online'>) {
  const online = useSyncExternalStore(listenNetwork, () => navigator.onLine);
  const report = syncDiagnosticReport({ ...props, online });
  const [notice, setNotice] = useState('');
  return <details className="account-sync-diagnostics" onToggle={() => setNotice('')}>
    <summary>Диагностика синхронизации</summary>
    <pre tabIndex={0}>{report}</pre>
    <button type="button" onClick={async () => {
      try {
        await navigator.clipboard.writeText(report);
        setNotice('Скопировано');
      } catch {
        setNotice('Скопируй текст вручную');
      }
    }}>Скопировать технические сведения</button>
    <span role="status">{notice}</span>
  </details>;
}
