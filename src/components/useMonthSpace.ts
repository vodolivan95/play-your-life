import { useLayoutEffect, useRef, useState } from 'react';

/** Измеряем от сетки до верхнего края панели с учётом системных отступов Android. */
export function useMonthSpace(enabled: boolean) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState<{ height: number; dock: HTMLElement | null }>({ height: 480, dock: null });
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!enabled || !grid) return;
    const nav = document.querySelector<HTMLElement>('.pyl-tabbar[data-compact]');
    const measure = () => {
      const dock = nav?.offsetHeight ? nav : null;
      const bottom = dock ? dock.getBoundingClientRect().top : window.innerHeight - 58;
      const top = grid.getBoundingClientRect().top + window.scrollY;
      const height = Math.floor(bottom - top - 4);
      setSpace(prev => prev.height === height && prev.dock === dock ? prev : { height, dock });
    };
    const observer = new ResizeObserver(measure);
    if (nav) observer.observe(nav);
    const calendar = grid.closest('.tcal');
    if (calendar) observer.observe(calendar);
    observer.observe(document.documentElement);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [enabled]);
  return { gridRef, height: space.height, dock: enabled ? space.dock : null };
}
