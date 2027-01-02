const android = import.meta.env?.VITE_ANDROID_APP === 'true';
const channelName = 'pyl-native-v1';
let port: MessagePort | undefined;
let share: { subject: string; text: string } | undefined;
let permission: NotificationPermission = 'default';
let permissionResponse: ((granted: boolean) => void) | undefined;

if (android) window.addEventListener('message', event => {
  if (event.source !== null || event.data !== channelName || !event.ports[0]) return;
  port?.close();
  port = event.ports[0];
  port.onmessage = event => {
    try {
      const data = JSON.parse(event.data);
      if (data.type === 'share' && typeof data.subject === 'string' && typeof data.text === 'string') {
        share = { subject: data.subject, text: data.text };
        window.dispatchEvent(new Event('pyl-android-share'));
      } else if (data.type === 'permission' && ['default', 'granted', 'denied'].includes(data.value)) {
        permission = data.value;
        settings = { permission, overlay: !!data.overlay, exact: !!data.exact, enabled: !!data.enabled, battery: !!data.battery, headsUp: !!data.headsUp, sound: !!data.sound, vibrate: !!data.vibrate, dnd: !!data.dnd };
        window.dispatchEvent(new Event('pyl-alarms'));
        if (!data.initial) { permissionResponse?.(permission === 'granted'); permissionResponse = undefined; }
      } else if (data.type === 'diagnostics') {
        diagnostics = data;
        window.dispatchEvent(new Event('pyl-android-diagnostics'));
      } else if (data.type === 'guest-reminder' && alarmOwner === '') {
        window.dispatchEvent(new Event('pyl-guest-reminder'));
      } else if (data.type === 'alarms' && data.owner === alarmOwner && Array.isArray(data.active)) {
        alarms = data;
        window.dispatchEvent(new Event('pyl-alarms'));
      }
    } catch { /* Ignore malformed messages. */ }
  };
  if (alarmOwner !== undefined) port.postMessage(JSON.stringify({ type: 'alarm-owner', owner: alarmOwner }));
  if (schedule) port.postMessage(schedule);
});

// Передаём следующий фрагмент только по запросу приложения.
export function androidSaveMaterial(name: string, file: Blob): Promise<void> {
  const bridge = port;
  if (!bridge) return Promise.reject(new Error('Приложение ещё загружается. Попробуйте снова.'));
  const token = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('Не удалось передать файл в Android.')), 60000);
    function finish(error?: Error) {
      clearTimeout(timeout);
      bridge!.removeEventListener('message', receive);
      if (error) reject(error);
      else resolve();
    }
    function receive(event: MessageEvent) {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      if (data?.type !== 'material-next' || data.token !== token ||
          !Number.isInteger(data.offset) || data.offset < 0 || data.offset >= file.size) return;
      const offset = data.offset;
      const part = file.slice(offset, offset + 192 * 1024);
      const reader = new FileReader();
      reader.onerror = () => finish(new Error('Не удалось прочитать файл.'));
      reader.onload = () => {
        bridge!.postMessage(JSON.stringify({type:'material-part', token, offset, data:String(reader.result).split(',')[1]}));
        if (offset + part.size === file.size) finish();
      };
      reader.readAsDataURL(part);
    }
    bridge.addEventListener('message', receive);
    bridge.postMessage(JSON.stringify({type:'material-start', token, name, size:file.size}));
    if (!file.size) finish();
  });
}

export const inAndroidApp = android;

// The approved task editor is shared by the website and the Android app.
// Platform-specific bridges continue to use inAndroidApp below, while the
// editor itself uses this stable visual contract on both surfaces.
export const useUnifiedTaskEditor = true;

export type DriveToken = { access_token: string; scope: string; expires_in: number; refresh_token?: string };
export function androidOneDrive(signal: AbortSignal): Promise<DriveToken> {
  const channel = port;
  if (!channel || signal.aborted) return Promise.reject(new Error('Откройте приложение повторно для входа в Microsoft.'));
  const token = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(cancel, 180000);
    function stop() {
      clearTimeout(timer);
      channel!.removeEventListener('message', receive);
      signal.removeEventListener('abort', cancel);
    }
    function cancel() {
      stop();
      channel!.postMessage(JSON.stringify({ type: 'onedrive-cancel', token }));
      reject(new Error('Вход в Microsoft не завершён. Повторите вход.'));
    }
    function receive(event: MessageEvent) {
      try {
        const reply = JSON.parse(event.data);
        if (reply.type !== 'onedrive-result' || reply.token !== token) return;
        if (!reply.result || signal.aborted) return cancel();
        stop();
        resolve(reply.result);
      } catch { /* Сообщения остальных функций моста не участвуют во входе. */ }
    }
    signal.addEventListener('abort', cancel, { once: true });
    channel.addEventListener('message', receive);
    channel.postMessage(JSON.stringify({ type: 'onedrive-start', token }));
  });
}
export const androidNotificationPermission = () => permission;

export function requestAndroidNotifications(): Promise<boolean> {
  const bridge = port;
  if (!bridge) return Promise.resolve(false);
  return new Promise(resolve => {
    permissionResponse = resolve;
    bridge.postMessage(JSON.stringify({ type: 'request-permission' }));
  });
}

export function androidReminder(title: string, text: string, hash: string, tag?: string) {
  if (!port || permission !== 'granted') return false;
  port.postMessage(JSON.stringify({ type: 'reminder', title, text, hash, tag }));
  return true;
}

export function takeAndroidShare() {
  const item = share;
  if (item) port?.postMessage(JSON.stringify({ type: 'share-accepted' }));
  share = undefined;
  return item;
}

export function androidExport(name: string, text: string, mime: string) {
  if (!port) return false;
  port.postMessage(JSON.stringify({ type: 'export', name, text, mime }));
  return true;
}

export type NativeAlarm = { key: string; token: string; command?: 'open' | 'plan' | 'finish' | 'focus' };
let alarmOwner: string | undefined;
let schedule: string | undefined;
let alarms: { owner: string; active: NativeAlarm[] } | undefined;
let settings = { permission, overlay: false, exact: false, enabled: false, battery: false, headsUp: false, sound: false, vibrate: false, dnd: false } as {
  permission: NotificationPermission; overlay: boolean; exact: boolean; enabled: boolean; battery: boolean; headsUp: boolean; sound: boolean; vibrate: boolean; dnd: boolean;
};

export function setAlarmOwner(owner: string) {
  if (!android || owner === alarmOwner) return;
  alarmOwner = owner;
  schedule = undefined;
  alarms = undefined;
  port?.postMessage(JSON.stringify({ type: 'alarm-owner', owner }));
}
export function syncAndroidAlarms(owner: string, items: import('./taskReminders').TaskAlarm[], preferences: import('./notificationSettings').NotificationSettings) {
  setAlarmOwner(owner);
  const message = JSON.stringify({ type: 'alarm-sync', owner, items: items.map(item => ({ ...item, visibility: preferences.lockScreen,
    quietEnabled: preferences.quietEnabled, quietFrom: preferences.quietFrom, quietTo: preferences.quietTo,
    repeatEnabled: preferences.repeatUnacknowledged, repeatMinutes: preferences.repeatMinutes,
    missedHours: preferences.missedHours ?? 24 })) });
  if (schedule !== message) {
    schedule = message;
    port?.postMessage(message);
  }
}
export function listenAndroidAlarms(listener: () => void) {
  window.addEventListener('pyl-alarms', listener);
  return () => window.removeEventListener('pyl-alarms', listener);
}
export const androidAlarms = () => alarms;
export const androidAlarmSettings = () => settings;
export function alarmSetting(page: 'overlay' | 'exact' | 'channel' | 'battery' | 'probe' | 'diagnostics' | 'important-channel' | 'dnd') {
  port?.postMessage(JSON.stringify({ type: 'alarm-settings', page }));
}
export function resolveAndroidAlarm(token: string, minutes = 0, retry = false) {
  port?.postMessage(JSON.stringify({ type: retry ? 'alarm-retry' : 'alarm-resolve', token, minutes }));
}

// Android показывает системный диалог. Результат — только черновик до явного сохранения.
export function dictateTask(signal: AbortSignal): Promise<string> {
  const bridge = port;
  const unavailable = new Error('Голосовой ввод недоступен. Используй микрофон клавиатуры.');
  if (!bridge) return Promise.reject(unavailable);
  const token = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish('', true), 90000);
    function cancel() { finish(''); }
    function finish(value: string, error = false) {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      bridge!.removeEventListener('message', receive);
      if (error) reject(unavailable);
      else resolve(value);
    }
    function receive(event: MessageEvent) {
      try {
        const r = JSON.parse(event.data);
        if (r.type === 'task-dictation' && r.token === token) finish(String(r.text ?? '').trim(), r.unavailable);
      } catch { /* Другие сообщения обрабатывает основной мост. */ }
    }
    signal.addEventListener('abort', cancel);
    bridge.addEventListener('message', receive);
    bridge.postMessage(JSON.stringify({type: 'task-dictation', token}));
  });
}

export type AlarmDiagnostics = { type: 'diagnostics'; pending: number; nextAt: number; journal: { at: number; event: string }[] };
let diagnostics: AlarmDiagnostics | undefined;
export const androidAlarmDiagnostics = () => diagnostics;
