import { useState, useSyncExternalStore } from 'react';
import { syncDiagnosticReport, syncDiagnosticRows } from '../syncDiagnostics';
import type { SyncDiagnosticInput } from '../syncDiagnostics';

function listenNetwork(change: () => void) {
  window.addEventListener('online', change);
  window.addEventListener('offline', change);
  return () => {
    window.removeEventListener('online', change);
    window.removeEventListener('offline', change);
  };
}
const getOnline = () => navigator.onLine;

export default function SyncDiagnostics(props: Omit<SyncDiagnosticInput, 'online'>) {
  const online = useSyncExternalStore(listenNetwork, getOnline);
  const input = { ...props, online };
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(syncDiagnosticReport(input));
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  }

  return (
    <details className="account-sync-diagnostics" onToggle={event => {
      if (!event.currentTarget.open) setCopyState('idle');
    }}>
      <summary>Диагностика синхронизации</summary>
      <dl>
        {syncDiagnosticRows(input).map(([name, value]) => (
          <div key={name}><dt>{name}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <button type="button" onClick={() => void copy()}>Скопировать технические сведения</button>
      {copyState === 'copied' && <p role="status">Скопировано. Почта и данные задач не включены.</p>}
      {copyState === 'manual' && <>
        <p role="status">Автокопирование недоступно. Скопируй текст из поля.</p>
        <textarea readOnly aria-label="Технические сведения о синхронизации" rows={8} value={syncDiagnosticReport(input)} />
      </>}
    </details>
  );
}
