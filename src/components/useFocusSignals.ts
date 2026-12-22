import { useEffect, useRef } from 'react';

export type Signals = { sound?: boolean; vibrate?: boolean; awake?: boolean; notifications?: boolean };

export function useFocusSignals(prefs: Signals, running: boolean, signal: string, owner: string) {
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => () => { void audio.current?.close(); }, []);
  useEffect(() => {
    if (!prefs.awake || !running || !navigator.wakeLock) return;
    let disposed = false;
    let lock: WakeLockSentinel | undefined;
    async function acquire() {
      if (document.hidden) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (disposed) void next.release();
        else lock = next;
      } catch { /* Устройство может запретить удержание экрана. */ }
    }
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release();
    };
  }, [running, prefs.awake]);
  const last = useRef('');
  useEffect(() => {
    if (!signal || last.current === signal) return;
    last.current = signal;
    const key = 'pyl-focus-signal:' + owner;
    try {
      if (localStorage.getItem(key) === signal) return;
      localStorage.setItem(key,signal);
    } catch { /* Достаточно проверки в памяти. */ }
    const message = signal.startsWith('rest:') ? 'Перерыв окончен' : 'Время фокуса вышло';
    if (prefs.vibrate) navigator.vibrate?.([150,80,150]);
    if (prefs.notifications && 'Notification' in window && Notification.permission === 'granted') {
      try { new Notification(message, { tag:'pyl-focus' }); }
      catch { void navigator.serviceWorker?.getRegistration().then(r=>r?.showNotification(message,{tag:'pyl-focus'})).catch(()=>{}); }
    }
    const ctx = audio.current;
    if (prefs.sound && ctx) {
      const tone = ctx.createOscillator(), gain = ctx.createGain();
      tone.frequency.value = 660;
      gain.gain.setValueAtTime(.14,ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.7);
      tone.connect(gain).connect(ctx.destination);
      tone.start(); tone.stop(ctx.currentTime+.7);
    }
  }, [signal, owner, prefs]);
  return () => {
    if (!('AudioContext' in window)) return;
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(()=>{});
    } catch { /* Звук недоступен. */ }
  };
}
