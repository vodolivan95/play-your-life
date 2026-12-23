import { useEffect, useState } from 'react';

/** Текущее время, обновляемое раз в секунду, пока `active`. Само время сессии считается от сохранённых моментов, а не этим тиком. */
export function useNow(active: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    const refresh = () => setNow(new Date());
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 1000);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [active]);
  return now;
}
