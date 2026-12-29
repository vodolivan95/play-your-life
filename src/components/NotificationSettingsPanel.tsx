import { useEffect, useState } from 'react';
import { alarmSetting, androidAlarmSettings, inAndroidApp } from '../androidBridge';
import { askNotificationPermission, notificationPermission, showSystemNotification } from '../systemNotify';
import { defaultNotificationSettings, readNotificationSettings, writeNotificationSettings, type NotificationSettings } from '../notificationSettings';

import { spheres } from '../game';
import type { Goal } from '../game';

const reminders = [[0, 'В момент начала'], [15, 'За 15 минут'], [60, 'За 1 час'], [1440, 'За 1 день']] as const;
export default function NotificationSettingsPanel({ projects }: { projects: Pick<Goal, 'id' | 'name'>[] }) {
  const [settings, setSettings] = useState<NotificationSettings>(() => readNotificationSettings());
  const [native, setNative] = useState(androidAlarmSettings());
  useEffect(() => { const refresh = () => { setSettings(readNotificationSettings()); setNative(androidAlarmSettings()); }; window.addEventListener('pyl-notification-settings', refresh); window.addEventListener('pyl-alarms', refresh); return () => { window.removeEventListener('pyl-notification-settings', refresh); window.removeEventListener('pyl-alarms', refresh); }; }, []);
  const patch = (p: Partial<NotificationSettings>) => setSettings(writeNotificationSettings({ ...settings, ...p }));
  const toggleReminder = (n: number) => patch({ defaultReminders: settings.defaultReminders.includes(n) ? settings.defaultReminders.filter(x => x !== n) : [...settings.defaultReminders, n] });
  const [delivery, setDelivery] = useState('');
  const [permission, setPermission] = useState(notificationPermission);
  useEffect(() => {
    const refresh = () => setPermission(notificationPermission());
    window.addEventListener('focus', refresh);
    window.addEventListener('pyl-alarms', refresh);
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('pyl-alarms', refresh); };
  }, []);
  const toggle = (field: 'allowedSpheres' | 'allowedProjects', id: string) => {
    const selected = settings[field];
    patch({ [field]: selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id] });
  };
  return <details className="account-security-panel notification-settings-panel">
    <summary>Уведомления и напоминания</summary>
    <div className="account-security-notices" aria-live="polite"><p data-tone={permission === 'granted' ? 'ok' : 'warn'}>Разрешение: {permission === 'unsupported' ? 'не поддерживается' : permission === 'granted' ? 'включено' : 'нужно включить'}</p>{inAndroidApp && <ul><li>Канал задач: {native.enabled ? 'включён' : 'выключен или недоступен'}</li><li>Точные будильники: {native.exact ? 'разрешены' : 'не разрешены'}</li><li>Ограничения батареи: {native.battery ? 'сняты' : 'действуют'}</li><li>Поверх окон: {native.overlay ? 'разрешено' : 'не разрешено'}</li></ul>}</div>
    <h3>Сигналы по умолчанию</h3>
    <p className="account-passkey-note">Применяются, если в задаче не настроены собственные напоминания.</p>
    <div className="notification-choice-grid">{reminders.map(([n, label]) => <label key={n}><input type="checkbox" checked={settings.defaultReminders.includes(n)} onChange={() => toggleReminder(n)} />{label}</label>)}</div>
    <label>Отсрочка по умолчанию<select value={settings.snoozeMinutes[0] ?? 15} onChange={e => patch({ snoozeMinutes: [Number(e.target.value), ...settings.snoozeMinutes.filter(x => x !== Number(e.target.value))] })}><option value="5">5 минут</option><option value="15">15 минут</option><option value="30">30 минут</option><option value="60">1 час</option></select></label>
    <label><input type="checkbox" disabled={inAndroidApp} checked={settings.repeatUnacknowledged} onChange={e => patch({ repeatUnacknowledged: e.target.checked })} />Повторять уведомление без ответа (на сайте)</label>
    {!inAndroidApp && settings.repeatUnacknowledged && <label>Повтор через, минут<input type="number" min="1" max="1440" value={settings.repeatMinutes} onChange={e => patch({ repeatMinutes: Number(e.target.value) })} /></label>}
    <label><input type="checkbox" checked={settings.overdue} onChange={e => patch({ overdue: e.target.checked })} />Напоминать о просроченных задачах</label>
    <label><input type="checkbox" checked={settings.startOfTask} onChange={e => patch({ startOfTask: e.target.checked })} />Напоминать в момент начала задачи</label>
    <h3>Тихие часы и приватность</h3>
    <label><input type="checkbox" disabled={inAndroidApp} checked={settings.quietEnabled} onChange={e => patch({ quietEnabled: e.target.checked })} />Тихие часы (на сайте)</label>
    {!inAndroidApp && settings.quietEnabled && <div className="notification-time-grid"><label>С <input type="time" value={settings.quietFrom} onChange={e => patch({ quietFrom: e.target.value })} /></label><label>До <input type="time" value={settings.quietTo} onChange={e => patch({ quietTo: e.target.value })} /></label></div>}
    <label>Экран блокировки<select value={settings.lockScreen} onChange={e => patch({ lockScreen: e.target.value as NotificationSettings['lockScreen'] })}><option value="full">Показывать текст</option><option value="title">Только название</option><option value="hidden">Скрывать содержание</option></select></label>
    {inAndroidApp ? <p className="account-passkey-note">Звуком и вибрацией управляет канал Android. Для тихих часов используй системный режим «Не беспокоить».</p>
      : <><label><input type="checkbox" checked={settings.sound} onChange={e => patch({ sound: e.target.checked })} />Звук системного уведомления</label><label><input type="checkbox" checked={settings.vibrate} onChange={e => patch({ vibrate: e.target.checked })} />Вибрация на открытой странице</label></>}
    <details><summary>Фильтр по сферам и проектам</summary>
      <p className="account-passkey-note">Если в списке ничего не выбрано, действуют все значения. При выборе в обоих списках задача должна подходить под оба фильтра.</p>
      <fieldset><legend>Сферы</legend>{spheres.map(({ id, name }) => <label key={id}><input type="checkbox" checked={settings.allowedSpheres.includes(id)} onChange={() => toggle('allowedSpheres', id)} />{name}</label>)}</fieldset>
      <fieldset><legend>Проекты</legend>{projects.length ? projects.map(({ id, name }) => <label key={id}><input type="checkbox" checked={settings.allowedProjects.includes(id)} onChange={() => toggle('allowedProjects', id)} />{name}</label>) : <p>Нет проектов.</p>}</fieldset>
    </details>
    <h3>Проверка доставки</h3>
    <p className="account-passkey-note">Настройки сохраняются на этом устройстве. Сервер и платные сервисы не нужны.</p>
    <div className="notification-actions">
      {permission === 'default' && <button type="button" onClick={async () => { await askNotificationPermission(); setPermission(notificationPermission()); }}>Разрешить уведомления</button>}
      {permission === 'denied' && (inAndroidApp ? <button type="button" onClick={() => alarmSetting('channel')}>Открыть настройки уведомлений</button> : <p>Уведомления заблокированы в настройках сайта в браузере.</p>)}
      <button type="button" onClick={async () => setDelivery(await showSystemNotification('PLAY YOUR LIFE 2.0', 'Проверка системного уведомления', inAndroidApp ? '#open=quests' : '#quests', 'pyl-test-notification') ? 'Запрос отправлен. Проверь шторку уведомлений.' : 'Уведомление не отправлено. Проверь разрешение.')}>Тестовое уведомление</button>
    </div>
    {delivery && <p role="status">{delivery}</p>}
    {inAndroidApp && <div className="notification-actions"><button type="button" onClick={() => alarmSetting('channel')}>Звук и канал</button><button type="button" onClick={() => alarmSetting('exact')}>Точные будильники</button><button type="button" onClick={() => alarmSetting('battery')}>Батарея</button><button type="button" onClick={() => alarmSetting('overlay')}>Поверх окон</button></div>}
    <button type="button" onClick={() => setSettings(writeNotificationSettings(defaultNotificationSettings))}>Сбросить настройки уведомлений</button>
  </details>;
}
