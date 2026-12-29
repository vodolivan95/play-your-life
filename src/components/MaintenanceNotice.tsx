import { useEffect, useState } from 'react';
type Notice = { enabled?: boolean; title?: string; message?: string };
export default function MaintenanceNotice() {
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => { let alive = true; fetch('/maintenance.json', { cache: 'no-store' }).then(r => r.ok ? r.json() as Promise<Notice> : null).then(v => { if (alive && v?.enabled) setNotice(v); }).catch(() => undefined); return () => { alive = false; }; }, []);
  if (!notice) return null;
  return <aside className="maintenance-notice" role="status"><strong>{notice.title || 'Плановые работы'}</strong><span>{notice.message || 'Сайт временно обновляется.'}</span></aside>;
}
