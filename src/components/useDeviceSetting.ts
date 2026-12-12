import { useState } from 'react';

export function useDeviceSetting<T>(key: string, initial: T, isValid: (value: unknown) => value is T) {
  const [value, setValue] = useState(initial);
  const [loadedKey, setLoadedKey] = useState('');
  if (loadedKey !== key) {
    setLoadedKey(key);
    let stored: unknown;
    try { stored = JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { /* Используем исходное значение. */ }
    setValue(isValid(stored) ? stored : initial);
  }
  function update(next: T) {
    setValue(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Настройка действует до закрытия страницы. */ }
  }
  return [value, update] as const;
}

export function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}
