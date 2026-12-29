import { useEffect, useMemo, useState } from 'react';
import { listDeviceSessions, registerDeviceSession, forgetDeviceSession, syncSecurityNotices, type SyncDeviceKind } from '../syncSecurity';

type Props = { ownerId: string; kind: SyncDeviceKind; status: string; online: boolean; queued?: number };
const ago = (time: number) => {
  const minutes = Math.max(0, Math.round((Date.now() - time) / 60000));
  return minutes < 1 ? 'только что' : minutes < 60 ? `${minutes} мин назад` : `${Math.round(minutes / 60)} ч назад`;
};
export default function SyncSecurityPanel({ ownerId, kind, status, online, queued = 0 }: Props) {
  const [current] = useState(() => registerDeviceSession(ownerId, kind));
  const [sessions, setSessions] = useState(() => listDeviceSessions(ownerId, Date.now(), localStorage, current.id));
  useEffect(() => {
    const refresh = () => setSessions(listDeviceSessions(ownerId, Date.now(), localStorage, current.id));
    const timer = window.setInterval(() => { registerDeviceSession(ownerId, kind); refresh(); }, 60000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [ownerId, kind, current.id]);
  const notices = useMemo(() => syncSecurityNotices(status, online, queued), [status, online, queued]);
  return <details className="account-security-panel">
    <summary>Безопасность и устройства</summary>
    <div className="account-security-notices" aria-live="polite">{notices.map(n => <p key={n.id} data-tone={n.tone}>{n.text}</p>)}</div>
    <h3>Активные устройства</h3>
    <ul className="account-device-list">{sessions.map(session => <li key={session.id}><span>{session.label}{session.current ? ' · это устройство' : ''}</span><small>{ago(session.lastSeenAt)}</small>{!session.current && <button type="button" onClick={() => { forgetDeviceSession(ownerId, session.id); setSessions(listDeviceSessions(ownerId, Date.now(), localStorage, current.id)); }}>Удалить запись</button>}</li>)}</ul>
    <small>Список хранится локально и не содержит паролей, токенов или задач. Для полного выхода используйте «Выйти».</small>
    <h3>Вход по ключу доступа</h3>
    <p className="account-passkey-note">{typeof window !== 'undefined' && 'PublicKeyCredential' in window ? 'Этот браузер поддерживает Passkey, но для безопасной регистрации нужен серверный WebAuthn-обработчик. Он не включён автоматически.' : 'Браузер не сообщает о поддержке Passkey. Используйте обычный вход.'}</p>
    <button type="button" disabled title="Требуется серверная регистрация WebAuthn">Настроить Passkey (скоро)</button>
  </details>;
}
