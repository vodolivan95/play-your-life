import TimeField from './TimeField';
import { useEffect, useState } from 'react';
import { alarmSetting, androidAlarmSettings, androidAlarmDiagnostics, inAndroidApp, requestAndroidNotifications, type AlarmDiagnostics } from '../androidBridge';
import { notificationPermission, showSystemNotification } from '../systemNotify';
import { defaultNotificationSettings, readNotificationSettings, writeNotificationSettings, type NotificationSettings } from '../notificationSettings';

const reminders = [[0, 'В момент начала'], [15, 'За 15 минут'], [60, 'За 1 час'], [1440, 'За 1 день']] as const;
export default function NotificationSettingsPanel() {
  const [settings, setSettings] = useState<NotificationSettings>(() => readNotificationSettings());
  const [native, setNative] = useState(androidAlarmSettings());
  const [status, setStatus] = useState('');
  const [diagnostics, setDiagnostics] = useState<AlarmDiagnostics | undefined>(androidAlarmDiagnostics());
  useEffect(() => {
    if (!inAndroidApp) return;
    const update = () => setDiagnostics(androidAlarmDiagnostics());
    window.addEventListener('pyl-android-diagnostics', update);
    return () => window.removeEventListener('pyl-android-diagnostics', update);
  }, []);
  useEffect(() => { const refresh = () => { setSettings(readNotificationSettings()); setNative(androidAlarmSettings()); }; window.addEventListener('pyl-notification-settings', refresh); window.addEventListener('pyl-alarms', refresh); return () => { window.removeEventListener('pyl-notification-settings', refresh); window.removeEventListener('pyl-alarms', refresh); }; }, []);
  const patch = (p: Partial<NotificationSettings>) => setSettings(writeNotificationSettings({ ...settings, ...p }));
  const toggleReminder = (n: number) => patch({ defaultReminders: settings.defaultReminders.includes(n) ? settings.defaultReminders.filter(x => x !== n) : [...settings.defaultReminders, n] });
  const permission = notificationPermission();
  return <details className="account-security-panel notification-settings-panel">
    <summary>Уведомления и напоминания</summary>
    <div className="account-security-notices" aria-live="polite"><p data-tone={permission === 'granted' ? 'ok' : 'warn'}>Разрешение: {permission === 'unsupported' ? 'не поддерживается' : permission === 'granted' ? 'включено' : 'нужно включить'}</p>{inAndroidApp && <><p>Доставка Android: {native.enabled && native.exact && native.battery ? 'готова к точному времени' : 'нужна настройка разрешений'}</p><p data-tone={native.dnd ? 'ok' : 'warn'}>Режим «Не беспокоить»: {native.dnd ? 'приложению разрешено обходить DND' : 'нужно дать системное разрешение'}</p></>}</div>
    <h3>Значения по умолчанию для новых задач</h3>
    <div className="notification-choice-grid">{reminders.map(([n, label]) => <label key={n}><input type="checkbox" checked={settings.defaultReminders.includes(n)} onChange={() => toggleReminder(n)} />{label}</label>)}</div>
    <label>Отсрочка по умолчанию<select value={settings.snoozeMinutes[0] ?? 15} onChange={e => patch({ snoozeMinutes: [Number(e.target.value), ...settings.snoozeMinutes.filter(x => x !== Number(e.target.value))] })}><option value="5">5 минут</option><option value="15">15 минут</option><option value="30">30 минут</option><option value="60">1 час</option></select></label>
    <label><input type="checkbox" checked={settings.repeatUnacknowledged} onChange={e => patch({ repeatUnacknowledged: e.target.checked })} />Повторять непрочитанное уведомление</label>
    {settings.repeatUnacknowledged && <label>Повтор через, минут<input type="number" min="1" max="1440" value={settings.repeatMinutes} onChange={e => patch({ repeatMinutes: Number(e.target.value) })} /></label>}
    <label><input type="checkbox" checked={settings.overdue} onChange={e => patch({ overdue: e.target.checked })} />Напоминать о просроченных задачах</label>
    <label><input type="checkbox" checked={settings.startOfTask} onChange={e => patch({ startOfTask: e.target.checked })} />Напоминать в момент начала задачи</label>
    <h3>Тихие часы и приватность</h3>
    <label><input type="checkbox" checked={settings.quietEnabled} onChange={e => patch({ quietEnabled: e.target.checked })} />Тихие часы (на сайте)</label>
    {settings.quietEnabled && <div className="notification-time-grid"><label>С <TimeField pickerTitle="Начало тихих часов" type="time" value={settings.quietFrom} onValueChange={newTime => patch({ quietFrom: newTime })} /></label><label>До <TimeField pickerTitle="Конец тихих часов" type="time" value={settings.quietTo} onValueChange={newTime => patch({ quietTo: newTime })} /></label></div>}
    <label>Экран блокировки<select value={settings.lockScreen} onChange={e => patch({ lockScreen: e.target.value as NotificationSettings['lockScreen'] })}><option value="full">Показывать текст</option><option value="title">Только название</option><option value="hidden">Скрывать содержание</option></select></label>
    <label><input type="checkbox" checked={settings.sound} onChange={e => patch({ sound: e.target.checked })} />Звук (сайт)</label><label><input type="checkbox" checked={settings.vibrate} onChange={e => patch({ vibrate: e.target.checked })} />Вибрация (сайт)</label>
    <label>Показывать пропущенные за<select value={settings.missedHours ?? 24} onChange={e => patch({ missedHours: Number(e.target.value) })}>
      <option value="1">1 час</option><option value="6">6 часов</option><option value="24">24 часа</option>
    </select></label>
    <h3>Проверка доставки</h3>
    {inAndroidApp && <div className="account-security-notices" aria-live="polite">
      <p data-tone={native.headsUp ? 'ok' : 'warn'}>Всплывающий показ: {native.headsUp ? 'высокая важность канала' : 'проверьте важность канала Android'}</p>
      <p>Звук канала: {native.sound ? 'включён' : 'выключен'}. Вибрация: {native.vibrate ? 'включена' : 'выключена'}.</p>
      <p>Для баннера и экрана блокировки откройте «Звук и канал» и разрешите всплывающий показ, вибрацию и показ на экране блокировки в настройках Android. Системный режим «Не беспокоить» блокирует сигналы, пока вы не дадите приложению отдельное разрешение ниже.</p>
    </div>}
    <p className="account-passkey-note">Проверяет разрешение, канал Android, точные будильники и работу батареи. Настройки сервера и платные сервисы не требуются.</p>
    <div className="notification-actions">{permission !== 'granted' && <button type="button" onClick={() => void requestAndroidNotifications()}>Разрешить уведомления</button>}<button type="button" onClick={() => { setStatus('Запрос отправлен'); void showSystemNotification('PLAY YOUR LIFE 2.0', 'Тестовое уведомление доставлено ✅', '#quests', 'pyl-test-notification'); }}>Тестовое уведомление</button>{status && <p role="status">{status}</p>}</div>
    {inAndroidApp && <div className="notification-actions"><button type="button" onClick={() => alarmSetting('channel')}>Звук и канал</button><button type="button" onClick={() => alarmSetting('exact')}>Точные будильники</button><button type="button" onClick={() => alarmSetting('battery')}>Батарея</button><button type="button" onClick={() => alarmSetting('overlay')}>Поверх окон</button><button type="button" onClick={() => alarmSetting('dnd')}>Разрешить обход «Не беспокоить»</button></div>}
    {inAndroidApp && <div className="notification-actions">
      <button type="button" onClick={() => { alarmSetting('probe'); setStatus('Проверочный сигнал запланирован через минуту. Заблокируйте экран для проверки.'); }}>Тест через минуту</button>
      <button type="button" onClick={() => alarmSetting('important-channel')}>Канал важных задач</button>
      <button type="button" onClick={() => alarmSetting('diagnostics')}>Журнал доставки</button>
      {diagnostics && <div aria-live="polite">
        <p>Ожидают доставки: {diagnostics.pending}. Следующий сигнал: {diagnostics.nextAt ? new Date(diagnostics.nextAt).toLocaleString('ru-RU') : 'нет'}</p>
        <ol>{diagnostics.journal.slice(-20).reverse().map((entry, i) => <li key={i}>
          {new Date(entry.at).toLocaleString('ru-RU')} · {({ scheduled: 'Запланировано', posted_to_android: 'Передано Android', repeat_posted: 'Повтор', delivery_unavailable: 'Доставка недоступна', expired: 'Устарело', acknowledged: 'Закрыто', snoozed: 'Отложено', summary_unavailable: 'Ошибка сводки' } as Record<string, string>)[entry.event] ?? entry.event}
        </li>)}</ol>
      </div>}
    </div>}
    <button type="button" onClick={() => setSettings(writeNotificationSettings(defaultNotificationSettings))}>Сбросить настройки уведомлений</button>
  </details>;
}
