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
        if (!data.initial) { permissionResponse?.(permission === 'granted'); permissionResponse = undefined; }
      }
    } catch { /* Ignore malformed messages. */ }
  };
});

export const inAndroidApp = android;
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
