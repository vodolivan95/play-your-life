import { useCallback, useState } from 'react';

export function readDeviceSetting<T>(key: string, initial: T, isValid: (value: unknown) => value is T): T {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return isValid(stored) ? stored : initial;
  } catch { return initial; }
}

export function useDeviceSetting<T>(key: string, initial: T, isValid: (value: unknown) => value is T) {
  const [value, setValue] = useState(() => readDeviceSetting(key, initial, isValid));
  const [loadedKey, setLoadedKey] = useState(key);
  if (loadedKey !== key) {
    setLoadedKey(key);
    setValue(readDeviceSetting(key, initial, isValid));
  }
  const update = useCallback((next: T) => {
    setValue(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Настройка действует до закрытия страницы. */ }
  }, [key]);
  return [value, update] as const;
}

export function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}
