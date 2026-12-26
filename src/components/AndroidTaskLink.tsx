import { useSyncExternalStore } from 'react';
import { inAndroidApp } from '../androidBridge';
import { nativeTaskIntentHref } from '../nativeTaskLink';

function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify);
  window.addEventListener('popstate', notify);
  return () => {
    window.removeEventListener('hashchange', notify);
    window.removeEventListener('popstate', notify);
  };
}

export default function AndroidTaskLink() {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const href = nativeTaskIntentHref(hash, location.origin, location.pathname, navigator.userAgent, inAndroidApp);
  if (!href) return null;
  return <aside aria-label="Открытие задачи" style={{ textAlign:'center', padding:'0.4rem' }}>
    <a className="text-button" href={href}>Открыть в приложении</a>
  </aside>;
}
