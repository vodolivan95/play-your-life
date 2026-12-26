import { useEffect, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import App from './App';
import { setAlarmOwner } from './androidBridge';
import { isTaskReviewMode } from './taskReviewMode';
import BrandLogo from './components/BrandLogo';
import GuestTransfer from './components/GuestTransfer';
import AccountConflictFields from './components/AccountConflictFields';
import SyncDiagnostics from './components/SyncDiagnostics';
import { auth, database } from './firebaseClient';
import { firebaseSave } from './firebaseSave';
import { AccountSave } from './accountPersistence';
import { accountStorage } from './accountStorage';
import type { SaveSnapshot } from './accountPersistence';
import { newAccountGame } from './accountGame';
import { backupText, restoreBackup, stateStorageKey } from './backup';
import type { GameState } from './game';
import { taskCloudLabels, taskCloudStatuses } from './taskCloudStatus';
import { TaskCloudStatusContext } from './taskCloudStatusContext';
import './account.css';

function subscribeNetwork(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

function AccountBrand() {
  return <div className="account-brand"><BrandLogo size={44} decorative /><span>PLAY YOUR LIFE 2.0</span></div>;
}

function errorCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error
    ? String(error.code)
    : '';
}
function errorText(error: unknown) {
  const code = errorCode(error);
  if (
    code.includes('invalid-credential') ||
    code.includes('wrong-password') ||
    code.includes('user-not-found')
  )
    return 'Проверьте почту и пароль.';
  if (code.includes('email-already-in-use'))
    return 'Эта почта уже зарегистрирована. Войдите или восстановите пароль.';
  if (code.includes('invalid-email')) return 'Укажите корректный адрес почты.';
  if (code.includes('weak-password')) return 'Выберите более надёжный пароль.';
  if (code.includes('operation-not-allowed'))
    return 'Регистрация ещё не включена в настройках Firebase.';
  if (code.includes('too-many-requests'))
    return 'Слишком много попыток. Попробуйте позже.';
  if (code.includes('network-request-failed'))
    return 'Нет связи с сервером. Проверьте интернет.';
  if (code.includes('unauthorized-domain') || code.includes('unauthorized-continue-uri'))
    return 'Этот адрес сайта не разрешён в настройках входа Firebase.';
  // Код нужен для диагностики; пароль и почта в него не попадают.
  console.warn('Ошибка входа:', code || error);
  return 'Не удалось выполнить действие. Попробуйте снова.';
}
function download(state: GameState, name: string) {
  const url = URL.createObjectURL(
    new Blob([backupText(state)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function AlternateDraftDownloads({ engine }: { engine: AccountSave }) {
  const others = engine.alternateDraftBackups;
  if (!others.length) return null;
  return <details>
    <summary>Другие локальные черновики</summary>
    {others.map(({ state, revision, savedAt }, index) => (
      <button key={index} className="secondary-button" type="button" onClick={() =>
        download(state, `play-your-life-local-draft-${index + 2}.json`)
      }>Скачать черновик №{index + 2} · ревизия {revision} · {new Date(savedAt).toLocaleString('ru-RU')}</button>
    ))}
  </details>;
}
const deviceGameSession = 'pyl-device-game';
function rememberDeviceGame(enabled: boolean) {
  try { sessionStorage.setItem(deviceGameSession, enabled ? '1' : '0'); } catch { /* Режим остаётся доступным в открытой вкладке. */ }
}
function resumeDeviceGameOffline() {
  try { return !navigator.onLine && sessionStorage.getItem(deviceGameSession) === '1'; } catch { return false; }
}
function Login({ onGuest, deviceGame }: { onGuest: () => void; deviceGame: GameState | null }) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [repeat, setRepeat] = useState(''),
    [name, setName] = useState('');
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  function changeMode(next: typeof mode) {
    setMode(next);
    setMessage('');
    setShowPassword(false);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage('');
    if (mode === 'register' && (password !== repeat || !name.trim())) {
      setMessage('Укажите имя и проверьте совпадение паролей.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'reset') {
        try {
          await sendPasswordResetEmail(auth, email.trim());
        } catch (error) {
          // Неизвестную почту не выдаём: ответ одинаков для любого корректного адреса.
          const code = errorCode(error);
          if (!code.includes('user-not-found')) throw error;
        }
        setMessage(
          'Если аккаунт существует, на почту придёт ссылка для смены пароля.',
        );
      } else if (mode === 'login')
        await signInWithEmailAndPassword(auth, email.trim(), password);
      else {
        const result = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password,
        );
        await updateProfile(result.user, { displayName: name.trim() });
      }
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="account-screen">
      <section className="account-card account-login">
        <AccountBrand />
        <h1>
          {mode === 'register'
            ? 'Зарегистрироваться'
            : mode === 'reset'
              ? 'Восстановить пароль'
              : 'Войти в приложение'}
        </h1>
        <p>
          Твои задачи, проекты и прогресс — в одном аккаунте на телефоне и
          компьютере.
        </p>
        <div className="account-tabs">
          <button
            aria-pressed={mode === 'login'}
            disabled={busy}
            onClick={() => changeMode('login')}
          >
            Вход
          </button>
          <button
            aria-pressed={mode === 'register'}
            disabled={busy}
            onClick={() => changeMode('register')}
          >
            Регистрация
          </button>
        </div>
        <form onSubmit={submit}>
          {mode === 'register' && (
            <label>
              Имя
              <input
                required
                maxLength={30}
                autoComplete="nickname"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          <label>
            Почта
            <input
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {mode !== 'reset' && (
            <div className="account-password">
              <label htmlFor="account-password">Пароль</label>
              <div className="account-password-field">
                <input
                  id="account-password"
                  required
                  type={showPassword ? 'text' : 'password'}
                  spellCheck={false}
                  data-spellcheck="off"
                  minLength={mode === 'register' ? 10 : 1}
                  aria-describedby={mode === 'register' ? 'account-password-hint' : undefined}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button type="button" className="account-password-toggle" aria-label="Показывать пароль" aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" /><circle cx="12" cy="12" r="2.5" />
                    {showPassword && <path d="m3 3 18 18" />}
                  </svg>
                </button>
              </div>
              {mode === 'login' && <button type="button" className="text-button account-reset" disabled={busy} onClick={() => changeMode('reset')}>Забыли пароль?</button>}
              {mode === 'register' && <small id="account-password-hint">Не менее 10 символов</small>}
            </div>
          )}
          {mode === 'register' && (
            <label>
                Повторите пароль
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value)}
                />
            </label>
          )}
          {message && <p role="status">{message}</p>}
          <button disabled={busy} className="primary-button" type="submit">
            {busy
              ? 'Подождите…'
              : mode === 'register'
                ? 'Зарегистрироваться'
                : mode === 'reset'
                  ? 'Отправить ссылку'
                  : 'Войти'}
          </button>
        </form>
        {mode === 'register' && <small>Новая игра начинается с 0 XP.</small>}
        {deviceGame && <details>
          <summary>Записи, доступные для переноса</summary>
          <p>После входа сверим этот список с записями аккаунта.</p>
          <ul>
            {deviceGame.quests.filter(task => !task.done && !task.wontDo && !task.planning?.archivedAt).map(task => <li key={`task:${task.id}`}>Задача · {task.name}</li>)}
            {deviceGame.goals.filter(goal => !goal.rewarded).map(goal => <li key={`goal:${goal.id}`}>Проект · {goal.name}</li>)}
            {(deviceGame.habits ?? []).filter(habit => habit.isActive).map(habit => <li key={`habit:${habit.id}`}>Привычка · {habit.title}</li>)}
          </ul>
        </details>}
        <button className="secondary-button account-guest" disabled={busy} onClick={onGuest}>Начать без аккаунта</button>
        <small>Задачи, проекты и прогресс сохраняются в этом браузере или приложении.</small>
      </section>
    </div>
  );
}
function CloudGame({ user, deviceGame, onDismissTransfer }: { user: User; deviceGame: GameState | null; onDismissTransfer: () => void }) {
  const online = useSyncExternalStore(subscribeNetwork, () => navigator.onLine);
  const [unit, setUnit] = useState<{
    engine: AccountSave;
    snapshot: SaveSnapshot;
  } | null>(null);
  const [message, setMessage] = useState(''),
    [syncing, setSyncing] = useState(false),
    [leaving, setLeaving] = useState(false),
    [backup, setBackup] = useState<GameState | null>(null);
  useEffect(() => {
    const engine = new AccountSave(
      user.uid,
      firebaseSave(database, user.uid),
      accountStorage,
    );
    const unsubscribe = engine.subscribe((snapshot) =>
      setUnit({ engine, snapshot }),
    );
    let starting: Promise<void> | null = null;
    const start = () => (starting ??= engine.start(() =>
        newAccountGame(
          user.displayName || user.email?.split('@')[0] || 'Игрок',
        ),
      ).finally(() => { starting = null; }));
    void start();
    const sync = () => {
      if (document.visibilityState === 'hidden' || !navigator.onLine) return;
      if (engine.current.state) void engine.flush();
      else if (engine.current.status === 'error') void engine.synchronize();
    };
    // Свернули вкладку или закрыли страницу: неотправленное уходит сразу, не ожидая паузы.
    const leave = () => {
      if (engine.pending) void engine.flush();
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') leave();
      else sync();
    };
    // Живая подписка: изменение с другого устройства приходит сразу, без ожидания минутного опроса.
    // Свои записи не вызывают лишних чтений: их номер версии движок уже знает.
    // flush(), а не refresh(): если на этом устройстве уже есть несохранённые правки,
    // refresh() их не трогает (молча ничего не делает при dirty) — тогда автослияние
    // с чужой версией ждало бы следующей правки или минутного таймера. flush() сам
    // ведёт себя как refresh(), когда правок нет, и пробует слияние сразу, когда есть.
    const live = onSnapshot(
      doc(database, 'players', user.uid),
      (snap) => {
        if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        const revision = snap.get('revision');
        if (typeof revision === 'number' && revision > engine.knownRevision) {
          if (engine.current.state) void engine.flush();
          else if (engine.current.status === 'error') void engine.synchronize();
        }
      },
      () => {
        /* Нет сети или доступа: сохранение продолжает работать по таймеру и при возврате на вкладку. */
      },
    );
    const timer = setInterval(sync, 60000);
    window.addEventListener('online', sync);
    window.addEventListener('focus', sync);
    window.addEventListener('pyl-app-resume', sync);
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      live();
      clearInterval(timer);
      window.removeEventListener('online', sync);
      window.removeEventListener('focus', sync);
      window.removeEventListener('pyl-app-resume', sync);
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', visibility);
      unsubscribe();
      engine.dispose();
    };
  }, [user]);
  async function logout() {
    setLeaving(true);
    setMessage('');
    if (unit) {
      await unit.engine.flush();
      const current = unit.engine.current;
      if (
        current.status === 'conflict' ||
        (!current.localSaved &&
          current.status !== 'saved' &&
          backup !== current.state)
      ) {
        setLeaving(false);
        setMessage(
          'Сначала сохраните резервную копию и разрешите конфликт версий.',
        );
        return;
      }
    }
    try {
      await signOut(auth);
    } catch (e) {
      setMessage(errorText(e));
      setLeaving(false);
    }
  }
  const pendingRecords = unit?.engine.pendingRecords ?? [];
  const bar = (
    <div className="account-bar">
      <span>{user.email}</span>
      <span>{import.meta.env.VITE_ANDROID_APP === 'true' ? 'Android' : 'Сайт'} · Синхронизация{unit?.engine.knownRevision ? ` · №${unit.engine.knownRevision}` : ''}</span>
      <span
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-save-status={unit?.snapshot.status ?? 'loading'}
      >
        {unit?.snapshot.message || 'Загружаем игру…'}
      </span>
      {unit?.snapshot.syncedAt && <span>Последний обмен · {new Date(unit.snapshot.syncedAt).toLocaleString('ru-RU')}</span>}
      {unit?.snapshot.state && unit.snapshot.status !== 'conflict' && (
        <button type="button" disabled={leaving || syncing || unit.snapshot.status === 'saving'}
          onClick={() => {
            setSyncing(true);
            void unit.engine.synchronize().finally(() => setSyncing(false));
          }}>
          {syncing || unit.snapshot.status === 'saving' ? 'Синхронизация…' :
            unit.engine.pending ? 'Отправить в облако' :
            import.meta.env.VITE_ANDROID_APP === 'true' ? 'Синхронизировать с сайтом' : 'Синхронизировать с приложением'}
        </button>
      )}
      {unit?.snapshot.state && (
        <button
          onClick={() => {
            download(unit.snapshot.state!, 'play-your-life-backup.json');
            setBackup(unit.snapshot.state);
          }}
        >
          Скачать копию
        </button>
      )}
      <button disabled={leaving} onClick={() => void logout()}>
        Выйти
      </button>
      {message && <strong role="alert">{message}</strong>}
      {unit && <SyncDiagnostics
        client={import.meta.env.VITE_ANDROID_APP === 'true' ? 'android' : 'web'}
        status={unit.snapshot.status}
        revision={unit.engine.knownRevision}
        remoteRevision={unit.snapshot.remote?.revision}
        queued={unit.snapshot.status === 'conflict' ? undefined : pendingRecords.length}
        lastSuccessfulAt={unit.snapshot.syncedAt}
        localSaved={unit.snapshot.localSaved}
      />}
      {unit && !unit.snapshot.localSaved && (
        <strong role="alert">
          Браузер не сохраняет изменения. Дождитесь облачного сохранения или
          скачайте копию.
        </strong>
      )}
    </div>
  );
  if (!unit || !unit.snapshot.state)
    return (
      <div className="account-screen">
        <section className="account-card">
          <AccountBrand />
          {bar}
          <h2>
            {unit?.snapshot.status === 'error'
              ? 'Не удалось загрузить игру'
              : 'Загружаем твою игру…'}
          </h2>
          {unit?.snapshot.status === 'error' && (
            <button
              className="primary-button"
              disabled={syncing}
              onClick={() => void unit.engine.synchronize()}
            >
              Загрузить из облака
            </button>
          )}
        </section>
      </div>
    );
  const { engine, snapshot } = unit;
  const taskStatuses = taskCloudStatuses(snapshot.state!.quests, engine.taskSyncEvidence, {
    online, conflictRemote: snapshot.status === 'conflict' ? snapshot.remote?.state.quests : null,
  });
  const conflicts = snapshot.state!.quests.filter(task => taskStatuses.get(task.id) === 'conflict');
  if (snapshot.status === 'conflict')
    return (
      <div className="account-screen">
        <section className="account-card">
          <AccountBrand />
          {bar}
          <h2>Две версии игры</h2>
          <p>{snapshot.message} Автоматическая перезапись остановлена.</p>
          {conflicts.length > 0 && <ul aria-label="Подтверждённые конфликты задач">
            {conflicts.map(task => <li key={task.id}>{task.name} · {taskCloudLabels.conflict}</li>)}
          </ul>}
          <p>
            На устройстве: {snapshot.state!.xp} XP. В облаке:{' '}
            {snapshot.remote?.state.xp ?? 'недоступно'} XP.
          </p>
          <button
            className="secondary-button"
            onClick={() => {
              download(snapshot.state!, 'play-your-life-local.json');
              setBackup(snapshot.state);
            }}
          >
            Скачать версию устройства
          </button>
          <AlternateDraftDownloads engine={engine} />
          {snapshot.remote && (
            <>
              <AccountConflictFields local={snapshot.state!} cloud={snapshot.remote.state} onApply={fields => engine.chooseFields(fields)} />
              <button
                className="secondary-button"
                onClick={() =>
                  download(snapshot.remote!.state, 'play-your-life-cloud.json')
                }
              >
                Скачать облачную версию
              </button>
              <button
                className="primary-button"
                onClick={() =>
                  void engine
                    .chooseRemote(backup === snapshot.state)
                    .catch((e) => setMessage(String(e.message)))
                }
              >
                Продолжить облачную игру
              </button>
              <button
                className="secondary-button"
                onClick={() => {
                  if (
                    window.confirm(
                      'Заменить облачную игру версией этого устройства? Сначала скачайте обе копии, если хотите сохранить их.',
                    )
                  )
                    void engine.chooseLocal();
                }}
              >
                Сохранить версию устройства в облако
              </button>
            </>
          )}
          <button
            className="secondary-button"
            onClick={() => snapshot.remote ? window.location.reload() : void engine.synchronize()}
          >
            Повторить загрузку
          </button>
        </section>
      </div>
    );
  if (deviceGame) return <div className="account-screen"><section className="account-card">
    <AccountBrand />
    <GuestTransfer device={deviceGame} cloud={snapshot.state!} ownerId={user.uid} onImport={next => engine.change(next)} onClose={onDismissTransfer} />
  </section></div>;
  const syncStatus = snapshot.status === 'saved' ? 'Сохранено в аккаунте' : snapshot.status === 'saving' || snapshot.status === 'pending' ? 'Отправляется' : 'На устройстве';
  return (
    <TaskCloudStatusContext.Provider value={taskStatuses}>
    <App
      state={snapshot.state!}
      userId={user.uid}
      userEmail={user.email}
      accountToken={() => user.getIdToken()}
      accountStatus={syncStatus}
      pendingTaskIds={new Set(pendingRecords.filter(record => record.collection === 'quests' && record.action !== 'удаление').map(record => record.id))}
      accountTools={<>{bar}{engine.pending && <details>
        <summary aria-live="polite">Ожидает синхронизации · {pendingRecords.length}</summary>
        {pendingRecords.map(record => <p key={`${record.collection}:${record.id}`}>
          {record.label} · {record.action}{' '}
          <button type="button" className="secondary-button" disabled={snapshot.status === 'saving'} onClick={() => void engine.retryRecord(record)}>Повторить отправку</button>
        </p>)}
        <button type="button" className="secondary-button" disabled={snapshot.status === 'saving'} onClick={() => void engine.flush()}>Синхронизировать все изменения</button>
      </details>}</>}
      onChange={(next) => {
        const state = engine.current.state;
        if (state)
          engine.change(typeof next === 'function' ? next(state) : next);
      }}
    />
    </TaskCloudStatusContext.Provider>
  );
}
export default function AccountRoot() {
  const [user, setUser] = useState<User | null | undefined>(undefined),
    [guest, setGuest] = useState(() => isTaskReviewMode() || resumeDeviceGameOffline());
  const [deviceGame, setDeviceGame] = useState<GameState | null>(null);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    function resumeGuest() {
      if (!user && !guest) { rememberDeviceGame(true); setGuest(true); }
    }
    window.addEventListener('pyl-guest-reminder', resumeGuest);
    if (guest || user !== undefined) setAlarmOwner(guest ? 'local' : user?.uid ?? '');
    return () => window.removeEventListener('pyl-guest-reminder', resumeGuest);
  }, [guest, user]);
  if (!guest && user === undefined)
    return (
      <div className="account-screen">
        <div className="account-startup" role="status"><BrandLogo /><p>Подключаем аккаунт…</p></div>
      </div>
    );
  if (!guest && user) return <CloudGame key={user.uid} user={user} deviceGame={deviceGame} onDismissTransfer={() => setDeviceGame(null)} />;
  if (guest)
    return (
      <App
        accountTools={
          <div className="account-bar">
            <span>{isTaskReviewMode() ? "Проверочный режим · данные только в этом браузере, без аккаунта" : "Игра сохраняется на этом устройстве"}</span>
            <button onClick={() => {
              const url = new URL(location.href);
              url.searchParams.delete('local-preview');
              history.replaceState(null, '', url);
              try {
                const raw = localStorage.getItem(stateStorageKey);
                const local = raw ? restoreBackup(raw) : null;
                setDeviceGame(local?.profile.mode === 'personal' ? local : null);
              } catch { setDeviceGame(null); }
              rememberDeviceGame(false);
              setGuest(false);
            }}>
              Войти / Зарегистрироваться
            </button>
          </div>
        }
      />
    );
  return <Login deviceGame={deviceGame} onGuest={() => { rememberDeviceGame(true); setGuest(true); }} />;
}
