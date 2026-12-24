import { useState, useSyncExternalStore } from 'react';
import { alarmSetting, androidAlarmSettings, inAndroidApp, listenAndroidAlarms, requestAndroidNotifications } from '../androidBridge';

export default function AlarmSettings({ active }: { active: boolean }) {
  const { permission, overlay, exact, enabled, battery } = useSyncExternalStore(listenAndroidAlarms, androidAlarmSettings);
  const [denied, setDenied] = useState(false);
  if (!inAndroidApp) return <small>Напомним, пока сайт открыт. На телефоне для фоновых напоминаний используй приложение Android.</small>;
  const blocked = permission !== 'granted' || !enabled;
  return <details className="pyl-alarm-settings" open={active && blocked}>
    <summary>Уведомления Android · {blocked ? 'нужно разрешение' : !overlay ? 'показ поверх окон выключен' : 'включены'}</summary>
    {permission !== 'granted' && !denied &&
      <button type="button" onClick={async () => setDenied(!await requestAndroidNotifications())}>Разрешить уведомления</button>}
    {permission !== 'granted' && <p>Для напоминаний при закрытом приложении разреши уведомления Play Your Life в настройках телефона.</p>}
    {permission === 'granted' && !enabled && <p>Включи категорию «Напоминания о задачах» в настройках звука и вибрации.</p>}
    <button type="button" onClick={() => alarmSetting('channel')}>Звук и вибрация</button>
    <p>Чтобы открывать карточку поверх других приложений на разблокированном экране, разреши показ поверх других окон. Без этого разрешения придёт обычное уведомление.</p>
    <button type="button" onClick={() => alarmSetting('overlay')}>Поверх окон · {overlay ? 'включено' : 'настроить'}</button>
    {!exact && <><p>Android может задерживать сигнал в режиме экономии энергии. Для точного времени разреши «Будильники и напоминания».</p>
      <button type="button" onClick={() => alarmSetting('exact')}>Настроить точное время</button></>}
    {!battery && <><p>Энергосбережение может отложить напоминание. Разреши работу приложения без оптимизации батареи для точной доставки.</p>
      <button type="button" onClick={() => alarmSetting('battery')}>Разрешить работу без ограничений</button></>}
  </details>;
}
