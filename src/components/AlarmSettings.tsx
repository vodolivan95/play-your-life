import { useState, useSyncExternalStore } from 'react';
import { alarmSetting, androidAlarmSettings, inAndroidApp, listenAndroidAlarms, requestAndroidNotifications } from '../androidBridge';

export default function AlarmSettings() {
  const { permission, overlay, exact, enabled } = useSyncExternalStore(listenAndroidAlarms, androidAlarmSettings);
  const [denied, setDenied] = useState(false);
  if (!inAndroidApp) return <small>Напомним, пока сайт открыт. На телефоне для фоновых напоминаний используй приложение Android.</small>;
  return <details className="pyl-alarm-settings">
    <summary>Уведомления Android · {permission === 'granted' && enabled ? 'включены' : 'настроить'}</summary>
    {permission !== 'granted' && !denied &&
      <button type="button" onClick={async () => setDenied(!await requestAndroidNotifications())}>Разрешить уведомления</button>}
    {permission !== 'granted' && <p>Для напоминаний при закрытом приложении разреши уведомления Play Your Life в настройках телефона.</p>}
    <button type="button" onClick={() => alarmSetting('channel')}>Звук и вибрация</button>
    <p>Чтобы открывать карточку поверх других приложений на разблокированном экране, разреши показ поверх других окон. Без этого разрешения придёт обычное уведомление.</p>
    <button type="button" onClick={() => alarmSetting('overlay')}>Поверх окон · {overlay ? 'включено' : 'настроить'}</button>
    {!exact && <><p>Android может задерживать сигнал в режиме экономии энергии. Для точного времени разреши «Будильники и напоминания».</p>
      <button type="button" onClick={() => alarmSetting('exact')}>Настроить точное время</button></>}
  </details>;
}
