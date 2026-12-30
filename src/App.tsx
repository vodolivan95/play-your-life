import { FileProvider, SphereFiles, StoragePanel } from './components/AttachmentFiles';
import { inAndroidApp, takeAndroidShare } from './androidBridge';
import { changeJournal, journalDate } from './changeJournal';
import TaskReminders from './components/TaskReminders';
import { NotifyPrompt, PsychologyReminder } from './components/SystemReminders';
import { readOpenRoute } from './systemNotify';
import { backfillTaskCoins } from './coinBackfill';
import { isTaskReviewMode } from './taskReviewMode';
import { dependencyBlockMessage } from './taskDependencies';
import { readGoalRoute, goalRoute } from './goalRoutes';
import { readTaskRoute } from './taskRoutes';
import HomeDashboard from './components/HomeDashboard';
import DashboardHeader from './components/DashboardHeader';
import LyubertsyWeather from './components/LyubertsyWeather';
import WeatherSettings from './components/WeatherSettings';
import { readDeviceSetting, useDeviceSetting } from './components/useDeviceSetting';
import { initialWeatherPlace, isWeatherPlace } from './liveWeather';
import type { WeatherPlace } from './liveWeather';
import footerEmblem from './assets/brand/emblem-128.png';
import AppSidebar from './components/AppSidebar';
import MobileNav from './components/MobileNav';
import { navigation } from './navigation';
import { isOwnerEmail } from './privateAccess';
import { quickPlanningTask } from './planner';
import FutureVision from './components/FutureVision';
import { isOurPage, isPairAccount, lastPageOf, ourRoute, readOurRoute, rememberPage, storedMode } from './ourLife';
import type { LifeMode } from './ourLife';
import { CityAppearanceContext } from './cityAppearanceContext';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction, ReactNode, RefObject } from 'react';
import Icon from './components/Icon';
import './components/Overlay.css';
const compactLandscape = '(max-width: 1023px) and (max-height: 500px) and (orientation: landscape) and (pointer: coarse)';
import { StagePromptContext, useStagePrompts } from './components/useStagePrompts';
const StageCompletion = lazy(() => import('./components/StageCompletion'));
const QuickTaskForm = lazy(() => import('./components/QuickTaskForm'));
const LifeCity = lazy(() => import('./components/LifeCity'));
const OurBackground = lazy(() => import('./components/OurBackground'));
const TaskAlerts = lazy(() => import('./components/TaskAlerts'));
const NotificationSettingsPanel = lazy(() => import('./components/NotificationSettingsPanel'));
const FocusPage = lazy(() => import('./components/FocusPage'));
const FocusBar = import.meta.env.VITE_ANDROID_APP === 'true' ? lazy(() => import('./components/FocusBar')) : null;
// Страницы разделов грузятся по требованию: при первом открытии сайта виден
// только «Главная», остальные разделы не нужны и не должны лежать в главном
// скрипте. «Главная» (HomeDashboard) намеренно остаётся обычным импортом.
const SpheresOverview = lazy(() => import('./components/SpheresOverview'));
const Statistics = lazy(() => import('./components/Statistics'));
const RewardShop = lazy(() => import('./components/RewardShop'));
const KeyResults = lazy(() => import('./components/KeyResults'));
const FinancePage = lazy(() => import('./components/FinancePage'));
const GoalsBoard = lazy(() => import('./components/GoalsBoard'));
const SkillTree = lazy(() => import('./components/SkillTree'));
import UpdateNotice from './components/UpdateNotice';
import ChangeJournal from './components/ChangeJournal';
const PsychologyPage = lazy(() => import('./components/PsychologyPage'));
const KnowledgeBase = lazy(() => import('./components/KnowledgeBase'));
const SphereNotes = lazy(() => import('./components/SphereNotes'));
const AllNotes = lazy(() => import('./components/AllNotes'));
const LifePlanner = lazy(() => import('./components/LifePlanner'));
const QuestBoard = lazy(() => import('./components/QuestBoard'));
const HabitsPage = lazy(() => import('./components/HabitsPage'));
const OurLife = lazy(() => import('./components/OurLife'));
import GameArt from './components/GameArt';
import Avatar from './components/Avatar';
import DataBackup from './components/DataBackup';
import AccountDataControls from './components/AccountDataControls';

import MaintenanceNotice from './components/MaintenanceNotice';
const SharedTasksPanel = lazy(() => import('./components/SharedTasksPanel'));
import { database } from './firebaseClient';
import { stateStorageKey, recoveryStorageKey, adoptBackupOwner } from './backup';
import { SphereProjects } from './components/SphereCity';
import { SphereOverview, SphereQuickView, SphereScene, SphereSkills } from './components/SphereHub';
import type { SphereTab } from './components/SphereHub';
import type { TaskView } from './components/QuestBoard';
import Onboarding, { ProfileEditor } from './components/Onboarding';
import { GoalForm } from './components/PlanningForms';
import { saveGoal } from './planning';
import useTickTick from './useTickTick';
import TickTickConnection from './components/TickTickConnection';
import TickTickInboxDialog from './components/TickTickInboxDialog';
import { TickTickContext, TickTickHabitsContext } from './tickTickContext';
import useTickTickHabits from './useTickTickHabits';
import { matchesTaskStatus } from './taskSummary';
import {
  achievements,
  completeQuest,
  reopenQuest,
  dateKey,
  loadState,
  getStorageProblem,
  clearStorageProblem,
  playerProgress,
  spheres,
  streak,
  streakRewards,
  removeQuest,
  restoreRemovedQuest,
  hasClockTime,
} from './game';
import type { Quest, GameState } from './game';
import type { SearchResult } from './globalSearch';
import TaskWindow from './components/TaskWindow';
import ErrorBoundary from './components/ErrorBoundary';
import QuestWizard from './components/QuestWizard';
import { saveCustomQuest, duplicateQuest, saveHabit } from './personalQuests';
import TaskLabelBadge from './components/TaskLabelBadge';
import { decryptOwnerPlan, hasDuplicatedStageNames, hasImportedPlan, importPlan, parsePlanFile, tidyPlanStageNames } from './planImport';

function Progress({
  value,
  color,
  label = 'Прогресс',
}: {
  value: number;
  color?: string;
  label?: string;
}) {
  const progress = Number.isFinite(value)
    ? Math.min(100, Math.max(0, value))
    : 0;
  return (
    <div
      className="progress"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(progress)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span
        style={{
          width: `${progress}%`,
          background: color,
        }}
      />
    </div>
  );
}

type ScrollTarget = { page: string; top: number };
const taskViews: readonly TaskView[] = ['workspace', 'today', 'inbox', 'list', 'calendar', 'plan', ...(inAndroidApp ? ['stats' as const] : [])];
const isTaskView = (value: unknown): value is TaskView => typeof value === 'string' && taskViews.some(view => view === value);
const isResumePage = (page: string) => isOurPage(page) || navigation.some(item => item.id === page && !item.ownerOnly);
const isScrollPositions = (value: unknown): value is Record<string, number> =>
  !!value && typeof value === 'object' && !Array.isArray(value) &&
  Object.entries(value).every(([section, top]) => isResumePage(section) && Number.isFinite(top) && top >= 0);

function SectionArrival({ page, targetRef, mainRef }: {
  page: string; targetRef: RefObject<ScrollTarget | null>; mainRef: RefObject<HTMLElement | null>;
}) {
  useLayoutEffect(() => {
    if (targetRef.current?.page !== page) return;
    const { top } = targetRef.current;
    targetRef.current = null;
    window.scrollTo({ top, behavior: 'instant' });
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const animation = mainRef.current?.animate?.([{ opacity: .9 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    return () => animation?.cancel();
  }, [page, targetRef, mainRef]);
  return null;
}

export default function App({ state: suppliedState, onChange, userId, userEmail, accountTools, accountStatus, accountToken, pendingTaskIds }: {
  state?: GameState; onChange?: Dispatch<SetStateAction<GameState>>; userId?: string; userEmail?: string | null; accountTools?: ReactNode; accountStatus?: string; pendingTaskIds?: ReadonlySet<string>; accountToken?: () => Promise<string>;
} = {}) {
  const [localState, setLocalState] = useState(() => suppliedState ?? loadState());
  const state = suppliedState ?? localState;
  const ownerId = userId ?? 'local';
  const scrollKey = `pyl-navigation-scroll:${ownerId}`;
  const [weatherPlace, setWeatherPlace] = useDeviceSetting<WeatherPlace | false>(`pyl-weather:${userId ?? 'local'}`, initialWeatherPlace, isWeatherPlace);
  const setState = onChange ?? setLocalState;
  const stagePrompts = useStagePrompts(state);
  const tickTick = useTickTick(state, setState, userId, accountToken);
  // Разделы владельца (сейчас «Психология») видны только в его аккаунте.
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    let alive = true;
    void isOwnerEmail(userEmail).then((ok) => { if (alive) setOwner(ok); });
    return () => { alive = false; };
  }, [userEmail]);
  // 0.89.11: личный план владельца загружается в его аккаунт автоматически один раз (зашифрован, см. ownerPlan.ts).
  const planAttempted = useRef(false);
  useEffect(() => {
    if (owner && hasDuplicatedStageNames(state)) setState((current) => tidyPlanStageNames(current));
  }, [owner, state, setState]);
  useEffect(() => {
    if (!owner || !userEmail || !userId || planAttempted.current || hasImportedPlan(state)) return;
    planAttempted.current = true;
    void decryptOwnerPlan(userEmail, Object.keys(state.spheres)).then((plan) => {
      if (!plan) return;
      let summary: { projects: number; tasks: number; completed: number } | null = null;
      setState((current) => {
        if (hasImportedPlan(current)) return current;
        const result = importPlan(current, plan, userId);
        summary = result;
        return result.state;
      });
      setTimeout(() => { if (summary) notify(`Личный план загружен: проектов ${summary.projects}, задач ${summary.tasks}, закрыто выполненных ${summary.completed}.`); }, 0);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- импорт запускается один раз, уведомление относится к исходному разделу
  }, [owner, userEmail, userId, state, setState]);
  // 0.90.7: лайфкоины за ранее закрытые задачи без награды — один раз; открытым задачам — награда по умолчанию.
  useEffect(() => {
    if (!userId || !state.profile.onboardingComplete) return;
    let result: ReturnType<typeof backfillTaskCoins>;
    try { result = backfillTaskCoins(state, userId); } catch { return; }
    if (result.state === state) return;
    setState(result.state);
    if (result.coins) setTimeout(() => notify(`🪙 Начислено ${result.coins} лайфкоинов за ${result.tasks} закрытых задач`), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- проверяем при изменении задач
  }, [userId, state.quests, state.profile.onboardingComplete]);
  const [page, setPage] = useState(() => {
    if (location.hash.startsWith('#zenmoney=')) return 'budget';
    const opened = readOpenRoute(location.hash) ?? readOurRoute(location.hash)?.page;
    if (opened && isResumePage(opened)) return opened;
    if (readTaskRoute()) return 'tasks';
    if (readGoalRoute() || location.hash === '#goals') return 'goals';
    if (location.hash === '#city') return 'city';
    if (location.hash === '#focus') return 'focus';
    if (location.hash.startsWith('#ticktick=') || location.hash === '#profile') return 'profile';
    const saved = lastPageOf(storedMode(ownerId), ownerId);
    return isResumePage(saved) ? saved : 'home';
  });
  /** Код приглашения из ссылки `#our/join/КОД` (ТЗ 4.3). */
  const [joinCode, setJoinCode] = useState(() => readOurRoute(location.hash)?.joinCode ?? null);
  useEffect(() => { if (isResumePage(page)) rememberPage(page, ownerId); }, [page, ownerId]);
  const [goalOrigin, setGoalOrigin] = useState<string | null>(null);
  const [today, setToday] = useState(dateKey);
  const todayTaskCount = useMemo(() => state.quests.filter(q => (!q.ownerId || q.ownerId === (userId ?? 'local')) && matchesTaskStatus(q, 'today', today)).length, [state.quests, today, userId]);
  const tickTickHabits = useTickTickHabits(tickTick, state, setState, userId ?? 'local', today);
  const [focusedGoalId, setFocusedGoalId] = useState<string | null>(() => readGoalRoute()?.goalId ?? null);
  const [goalLocation, setGoalLocation] = useState(readGoalRoute);
  /** Задача из прямой ссылки `#/tasks/<id>` (пункт «Копировать ссылку» в меню «⋯» задачи). */
  const [pendingTask, setPendingTask] = useState<string | null>(() => readTaskRoute());
  const [pendingHabit, setPendingHabit] = useState<string>();
  const [selected, setSelected] = useState<string | null>(null);
  const [profileTipDismissed, setProfileTipDismissed] = useState(false);
  const [newGoalPersistent, setNewGoalPersistent] = useState(false);
  const [modal, setModal] = useState<
    'quest' | 'quick-task' | 'goal' | 'streak' | 'start' | 'profile' | null
  >(() => (state.profile.onboardingComplete || (!userId && isTaskReviewMode()) ? null : 'start'));
  useEffect(() => {
    if (userId && state.profile.onboardingComplete)
      queueMicrotask(() => setModal(current => current === 'start' ? null : current));
  }, [userId, state.profile.onboardingComplete]);
  useEffect(() => {
    const changed = () => {
      // «#open=<раздел>» — переход из системного уведомления.
      const opened = readOpenRoute(location.hash);
      if (opened) { window.history.replaceState(null, '', location.pathname + location.search); setPage(opened); return; }
      const our = readOurRoute(location.hash);
      if (our) { setPage(our.page); if (our.joinCode) setJoinCode(our.joinCode); return; }
      const taskId = readTaskRoute();
      if (taskId) { setPendingTask(taskId); setFocusedGoalId(null); setGoalLocation(null); setPage('tasks'); return; }
      const route = readGoalRoute(); setGoalLocation(route);
      if (route || location.hash === '#goals') { setPage('goals'); setFocusedGoalId(route?.goalId ?? null); }
      else { setFocusedGoalId(null); setPage(location.hash === '#city' ? 'city' : location.hash === '#focus' ? 'focus' : location.hash.startsWith('#ticktick=') || location.hash === '#profile' ? 'profile' : 'home'); }
    };
    window.addEventListener('hashchange', changed); window.addEventListener('popstate', changed);
    return () => { window.removeEventListener('hashchange', changed); window.removeEventListener('popstate', changed); };
  }, []);
  const [achievementFilter, setAchievementFilter] = useState('all');
  const [sphereTab, setSphereTab] = useState('overview');
  const [taskView, setTaskView] = useDeviceSetting<TaskView>(`pyl-task-view:${ownerId}`, 'list', isTaskView);
  const mainRef = useRef<HTMLElement>(null);
  const [initialScroll] = useState(() => readDeviceSetting<Record<string, number>>(scrollKey, {}, isScrollPositions));
  const sectionScroll = useRef(new Map<string, number>(Object.entries(initialScroll)));
  const sectionHistory = useRef<string[]>([]);
  const [initialTarget] = useState<ScrollTarget | null>(() => {
    const hash = location.hash;
    const our = readOurRoute(hash);
    const section = !hash || hash === '#profile' || hash === '#city' || hash === '#goals' || (our && !our.joinCode);
    const lastPage = lastPageOf(storedMode(ownerId), ownerId);
    return section && lastPage === page && initialScroll[page] ? { page, top: initialScroll[page] } : null;
  });
  const scrollTarget = useRef(initialTarget);
  const [quickSphere, setQuickSphere] = useState<string | null>(null);
  const [cityEnter, setCityEnter] = useState<string | null>(null);
  const [questSphere, setQuestSphere] = useState('english');
  const quickDraft = useRef<{ task: Partial<Quest>; clear: () => void } | null>(null);
  const [questTemplate, setQuestTemplate] = useState<Partial<Quest> | null>(null);
  useEffect(() => {
    if (!inAndroidApp || modal || !state.profile.onboardingComplete) return;
    const openShare = () => {
      const shared = takeAndroidShare();
      if (!shared) return;
      const name = (shared.subject.trim() || shared.text.trim().split(/\n/, 1)[0] || 'Из меню «Поделиться»').slice(0, 100);
      setQuestTemplate({ name, notes: shared.text });
      setQuestSphere('tasks');
      setModal('quest');
    };
    openShare();
    window.addEventListener('pyl-android-share', openShare);
    return () => window.removeEventListener('pyl-android-share', openShare);
  }, [modal, state.profile.onboardingComplete]);
  const [toast, setToast] = useState<{ page: string; message: string; action?: { label: string; run: () => void } } | null>(null);
  const [storageError, setStorageError] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [planTaskId, setPlanTaskId] = useState<string | null>(null);
  const [sphereTaskId, setSphereTaskId] = useState<string | null>(null);
  const [inboxSphereId, setInboxSphereId] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const inSectionDetail = selected !== null || focusedGoalId !== null || goalLocation !== null || pendingTask !== null;
  useEffect(() => {
    if (inSectionDetail || !isResumePage(page)) return;
    let timer: ReturnType<typeof setTimeout>;
    const save = () => {
      if (scrollTarget.current?.page === page) return;
      sectionScroll.current.set(page, window.scrollY);
      try { localStorage.setItem(scrollKey, JSON.stringify(Object.fromEntries(sectionScroll.current))); } catch { /* Позиция доступна в этой сессии. */ }
    };
    const scroll = () => { clearTimeout(timer); timer = setTimeout(save, 120); };
    const hidden = () => { if (document.hidden) save(); };
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', scroll);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [page, inSectionDetail, scrollKey]);
  useEffect(() => {
    if (userId || getStorageProblem()) return;
    try {
      localStorage.setItem(stateStorageKey, JSON.stringify(state));
      queueMicrotask(() => setStorageError(false));
    } catch {
      queueMicrotask(() => setStorageError(true));
    }
  }, [state, userId]);
  useEffect(() => {
    const timer = setInterval(() => setToday(dateKey()), 30000);
    const visible = () => setToday(dateKey());
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  useEffect(() => {
    if (modal && modal !== 'quest' && modal !== 'quick-task') dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );
  function notify(message: string, action?: { label: string; run: () => void }) {
    setToast({ page, message, action });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), action ? 6500 : 3200);
  }
  function openGoal(id: string | null, stageId?: string) {
    setFocusedGoalId(id); setGoalLocation(id ? { goalId: id, stageId } : null);
    window.location.hash = id ? goalRoute(id, stageId) : 'goals';
  }
  const [documentHit, setDocumentHit] = useState<(SearchResult & { key: string })>();
  function openSearchResult(result: SearchResult) {
    switch (result.kind) {
      case 'article':
      case 'note':
        navigate(result.kind === 'article' ? 'knowledge' : 'notes');
        setDocumentHit({ ...result, key: crypto.randomUUID() });
        return;
      case 'task':
        setPendingTask(result.id);
        navigate('tasks');
        return;
      case 'goal':
        navigate('goals');
        openGoal(result.id);
        return;
      case 'sphere':
        navigate('spheres');
        setSelected(result.id);
        setSphereTab('overview');
        return;
      case 'city':
        if (result.id) setCityEnter(result.id);
        navigate('city');
        return;
      case 'achievement':
        navigate('achievements');
        return;
    }
  }
  /** Задача из «Нашей жизни» (решение собрания, задача от второго участника) → «Мои задачи». */
  function addTaskFromOur(title: string, day?: string): boolean {
    try { setState(quickPlanningTask(state, title.slice(0, 120), userId ?? 'local', day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined)); return true; } catch { return false; }
  }
  function switchMode(mode: LifeMode) {
    navigate(lastPageOf(mode, ownerId));
  }
  function navigate(id: string, restoreScroll = false, remember = true) {
    const isDetail = selected !== null || focusedGoalId !== null || goalLocation !== null || pendingTask !== null;
    if (id === page && restoreScroll && !isDetail) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (remember && id !== page) sectionHistory.current = [...sectionHistory.current, page].slice(-30);
    if (id !== page && !isDetail && scrollTarget.current?.page !== page && isResumePage(page)) {
      sectionScroll.current.set(page, window.scrollY);
    }
    if (id !== page) scrollTarget.current = { page: id, top: restoreScroll ? sectionScroll.current.get(id) ?? 0 : 0 };
    else window.scrollTo({ top: 0, behavior: 'instant' });
    if (isOurPage(id)) { if (location.hash !== ourRoute(id)) window.history.pushState(null, '', location.pathname + location.search + ourRoute(id)); }
    else if (id === 'focus') { if (location.hash !== '#focus') window.history.pushState(null, '', location.pathname + location.search + '#focus'); }
    else if (location.hash.startsWith('#our/')) window.history.pushState(null, '', location.pathname + location.search + (id === 'profile' ? '#profile' : id === 'city' ? '#city' : ''));
    else if (id === 'profile') window.history.pushState(null, '', location.pathname + location.search + '#profile');
    else if (readGoalRoute() || readTaskRoute() || location.hash === '#goals' || location.hash === '#profile' || location.hash === '#focus' || location.hash.startsWith('#ticktick=')) window.history.pushState(null, '', location.pathname + location.search + (id === 'city' ? '#city' : ''));
    setDocumentHit(undefined);
    setGoalLocation(null);
    setPage(id);
    setPendingHabit(undefined);
    setSelected(null);
    setSphereTab('overview');
    setFocusedGoalId(null);
    setGoalOrigin(null);
  }
  useEffect(() => {
    function back(event: Event) {
      const activeDialog = [...document.querySelectorAll<HTMLDialogElement>('dialog:modal')].at(-1);
      if (activeDialog) {
        event.preventDefault();
        if (activeDialog.classList.contains('task-editor-draft')) {
          activeDialog.querySelector('.twin')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        } else if (activeDialog.dispatchEvent(new Event('cancel', { cancelable: true }))) activeDialog.close();
        return;
      }
      const taskDialog = document.querySelector('.twin[role="dialog"]');
      if (taskDialog || document.querySelector('.pyl-more, .cal-popover, .tcal-grid[data-expanded]')) {
        event.preventDefault();
        (taskDialog ?? window).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        return;
      }
      const closeCalendarTools = document.querySelector<HTMLButtonElement>('.ct-panel > button:last-child');
      if (closeCalendarTools) {
        event.preventDefault();
        closeCalendarTools.click();
        return;
      }
      if (readGoalRoute() || readTaskRoute()) return;
      const prev = sectionHistory.current.pop();
      if (prev) { event.preventDefault(); navigate(prev, true, false); }
    }
    window.addEventListener('pyl-android-back', back);
    return () => window.removeEventListener('pyl-android-back', back);
  });
  function finish(q: Quest) {
    if (q.done) return;
    const dependencyProblem = dependencyBlockMessage(state.quests, q);
    if (dependencyProblem) { notify(dependencyProblem); return dependencyProblem; }
    const next = completeQuest(state, q.id);
    if (next === state) {
      const reason = 'Пока нельзя завершить задачу. Проверь этап и время начала.';
      notify(reason);
      return reason;
    }
    setState(next);
    notify(q.rewardClaimed
      ? 'Задача отмечена выполненной. Награда уже была получена и повторно не начислена.'
      : `+${next.xp - state.xp} XP · Отличная работа!`, { label: 'Отменить', run: () => undoFinish(q) });
  }
  function undoFinish(q: Quest) {
    setState(current => reopenQuest(current, q.id));
    notify('Отметка выполнения снята. Полученная награда остаётся и повторно не начислится.');
  }
  const unlocked = achievements.filter((a) => a.unlocked(state)).length;
  const active = state.quests.filter((q) => !q.done);
  const {
    level: currentLevel,
    progress: levelProgress,
    maxed: playerMaxed,
    title: levelTitle,
  } = playerProgress(state);
  function openSharedTasks() {
    setQuickSphere(null);
    setSelected('together');
    setSphereTab('quests');
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.shared-new-task input, .shared-setup button')?.focus());
  }
  function newQuest() {
    if (userId && selected === 'together') return openSharedTasks();
    setQuestTemplate(null);
    setQuestSphere(selected || 'english');
    setModal('quest');
  }
  function closeModal() {
    quickDraft.current = null;
    if (!state.profile.onboardingComplete && modal === 'start') return;
    setModal(null);
  }
  const sphere = spheres.find((s) => s.id === selected);
  const sharedPanel = userId && (
    <Suspense fallback={<p role="status">Загружаем совместную сферу…</p>}>
      <SharedTasksPanel key={userId} database={database} userId={userId} userName={state.profile.name}
        savedId={state.profile.sharedTaskSpaceId}
        projectSource={{ goals: state.goals, quests: state.quests }}
        onLink={id => setState(current => ({ ...current, profile: { ...current.profile, sharedTaskSpaceId: id } }))} />
    </Suspense>
  );
  function QuestRow({
    quest,
    removable = false,
    onOpen,
  }: {
    quest: Quest;
    removable?: boolean;
    onOpen?: () => void;
  }) {
    const info = spheres.find((s) => s.id === quest.sphere)!;
    const boundary = quest.deadlineAt ?? quest.dueAt ?? quest.startsAt;
    const overdue = matchesTaskStatus(quest, 'overdue', today);
    const taskInfo = <>
      <strong>{quest.name}</strong>
      <TaskLabelBadge labelId={quest.labelId} labels={state.taskLabels} />
      <small>{info.name}</small>
      {boundary && (
        <small
          className={`quest-deadline ${overdue ? 'is-overdue' : ''}`}
        >
          {overdue ? 'Срок прошёл · ' : ''}
          {new Date(
            boundary.length === 10 ? `${boundary}T12:00:00` : boundary,
          ).toLocaleString('ru-RU', {
            day: 'numeric',
            month: 'short',
            ...(hasClockTime(boundary)
              ? { hour: '2-digit', minute: '2-digit' }
              : {}),
          })}
        </small>
      )}
    </>;
    return (
      <div className={`quest-row ${quest.done ? 'completed' : ''}`}>
        <span className="quest-icon" style={{ background: `${info.color}15` }}>
          <GameArt kind={info.id} />
        </span>
        <div className="quest-info">
          {onOpen
            ? <button type="button" className="quest-info-open" aria-label={`Открыть задачу: ${quest.name}`} onClick={onOpen}>{taskInfo}</button>
            : taskInfo}
        </div>
        <span className="xp-tag">+{quest.xp} XP</span>
        <button
          className={`check-button ${quest.done ? 'checked' : ''}`}
          onClick={() => quest.done ? undoFinish(quest) : finish(quest)}
          aria-label={`${quest.done ? 'Отменить выполнение' : 'Выполнить'}: ${quest.name}`}
          title={quest.done ? 'Отменить выполнение' : 'Выполнить'}
        >
          <Icon name="check" size={18} />
        </button>
        {removable && (
          <button
            className="icon-button delete"
            aria-label={`Удалить: ${quest.name}`}
            onClick={() => {
              setState(s => removeQuest(s, quest.id));
              notify('Задача удалена', { label: 'Отменить', run: () => setState(s => restoreRemovedQuest(s, quest)) });
            }}
          >
            <Icon name="trash" size={17} />
          </button>
        )}
      </div>
    );
  }
  const [shortLandscape, setShortLandscape] = useState(() => window.matchMedia(compactLandscape).matches);
  useEffect(() => {
    const query = window.matchMedia(compactLandscape);
    const update = () => setShortLandscape(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const weatherBelowGreeting = page === 'home' && shortLandscape;
  const [focusCreated, setFocusCreated] = useState('');
  const [focusRest, setFocusRest] = useState(false);
  const [quickScope,setQuickScope] = useState<Pick<Quest,'sphere'|'goalId'|'stageId'>>();
  const openQuickTask = () => { setQuickScope(undefined); setModal('quick-task'); };
  return (
    <FileProvider key={ownerId} uid={ownerId} state={state}>
    <TickTickContext.Provider value={tickTick}>
      <TickTickHabitsContext.Provider value={tickTickHabits}>
      <StagePromptContext.Provider value={stagePrompts.open}>
      <CityAppearanceContext.Provider value={state.city}>
      <div
        className={`app-shell pyl-shell app-page-${page} ${modal === 'quest' ? 'quest-dialog-open' : ''}`}
      >
        <MaintenanceNotice />
        <AppSidebar owner={owner} page={page} state={state} questCount={todayTaskCount} onNavigate={navigate} onMode={switchMode} />
        <div className="main-wrap">
          <header className="topbar"><DashboardHeader ownerId={userId ?? 'local'} state={state} weatherPlace={weatherBelowGreeting ? false : weatherPlace} accountStatus={accountStatus ?? (userId ? undefined : 'На устройстве')} onProfile={() => navigate('profile')} onQuests={() => navigate('tasks')} onSearchResult={openSearchResult} /></header>
          <main
            ref={mainRef}
            className={`screen-${page} ${sphere ? 'screen-sphere-detail' : ''}`}
          >
            {page !== 'tasks' && page !== 'calendar' && page !== 'focus' && page !== 'goals' && <div className="app-quick-task-bar"><button type="button" className="secondary-button app-quick-task" aria-label="Быстрая задача" onClick={openQuickTask}>＋ Задача</button></div>}
            <div className="page-heading">
              <div>
                <div className="eyebrow">ТВОЯ ЖИЗНЬ. ТВОИ ПРАВИЛА.</div>
                <h1>
                  {sphere ? (
                    <>
                      <GameArt kind={sphere.id} />
                      <span>{sphere.name}</span>
                    </>
                  ) : page === 'home' ? (
                    `Привет, ${state.profile.name}`
                  ) : (
                    page === 'calendar' ? 'Календарь' : page === 'focus' ? 'Фокус' : navigation.find((n) => n.id === page)?.label ?? (page === 'monthly' ? 'Итоги месяца' : undefined)
                  )}
                  <span className="heading-dot">.</span>
                </h1>
                <p>
                  {page === 'home'
                    ? 'Каждый маленький шаг приближает тебя к большому проекту.'
                    : sphere
                      ? 'Развивай свою ветку. Замечай каждый шаг вперёд.'
                      : 'Твой следующий уровень начинается с одного действия.'}
                </p>
              </div>
              <span className="date-label">
                {new Date().toLocaleDateString('ru-RU', {
                  day: 'numeric',
                  month: 'long',
                  weekday: 'short',
                })}
              </span>
              {page === 'budget' && <button type="button" className="secondary-button app-quick-task pyl-inline-quick-task" aria-label="Быстрая задача" onClick={openQuickTask}>＋ Задача</button>}
            </div>
            {!userId && getStorageProblem() && (
              <div className="storage-warning" role="alert">
                {getStorageProblem()}{' '}
                <button
                  className="text-button"
                  onClick={() => navigate('profile')}
                >
                  Открыть восстановление
                </button>
              </div>
            )}
            {storageError && (
              <div className="storage-warning">
                Браузер не разрешает сохранять данные. Прогресс доступен до
                закрытия страницы.
              </div>
            )}
            <ErrorBoundary resetKey={`${page}:${sphere?.id ?? ''}`}>
            <Suspense fallback={<p role="status">Загружаем раздел…</p>}>
            {page === 'monthly' && (
              <KeyResults
                state={state}
                onChange={setState}
                ownerId={userId ?? 'local'}
                notify={notify}
              />
            )}
            {page === 'home' && <HomeDashboard state={state} ownerId={userId ?? 'local'} onChange={setState} onSphere={(id) => { navigate('spheres'); setSelected(id); }} onQuests={() => { navigate('tasks'); setTaskView('today'); }} onTaskList={() => { navigate('tasks'); setTaskView('list'); }} onIntegration={() => navigate('profile')} onCreate={newQuest} onQuickTask={openQuickTask} mobileWeather={weatherBelowGreeting && weatherPlace ? <LyubertsyWeather key={`${weatherPlace.lat}:${weatherPlace.lon}`} place={weatherPlace} /> : null} onStart={() => setModal('start')} onNavigate={navigate} onOpenTask={id => { navigate('tasks'); setPendingTask(id); }} onOpenHabit={id => { navigate('quests'); setPendingHabit(id); }} renderQuest={q => <QuestRow key={q.id} quest={q} onOpen={() => setSphereTaskId(q.id)} />} />}
            {page === 'spheres' && !sphere && <SpheresOverview state={state} onSelect={(id) => { setSelected(id); setSphereTab('overview'); window.scrollTo({ top: 0 }); }} onQuick={setQuickSphere} onQuest={(id) => { if (userId && id === 'together') return openSharedTasks(); setQuestTemplate(null); setQuestSphere(id); setModal('quest'); }} onQuests={() => navigate('tasks')} renderQuest={(q) => <QuestRow key={q.id} quest={q} />} onAddRecommendation={(idea) => { setState(current => current.goals.some(g => g.sphere === idea.sphereId && g.name === idea.title && g.current < g.target) ? current : saveGoal(current, { name: idea.title, description: idea.description, sphere: idea.sphereId, target: 100, reward: 100, progressMode: 'tasks' })); notify('Проект добавлен в план. Открой его и добавь этапы и задачи.'); }} />}
            {sphere && (
              <>
                <SphereScene
                  state={state}
                  id={sphere.id}
                  tab={sphereTab as SphereTab}
                  onTab={setSphereTab}
                  onBack={() => setSelected(null)}
                  onQuest={newQuest}
                  onCity={() => { setCityEnter(sphere.id); navigate('city'); }}
                  onInbox={() => setInboxSphereId(sphere.id)}
                />
                {sphereTab === 'overview' && <SphereFiles sphere={sphere.id} />}
                {sphere.id === 'together' && (sphereTab === 'overview' || sphereTab === 'quests') && (
                  sharedPanel || <p className="panel">Войди в аккаунт, чтобы пригласить второго участника и синхронизировать совместные задачи.</p>
                )}
                {sphereTab === 'overview' && (
                  <SphereOverview
                    state={state}
                    id={sphere.id}
                    renderQuest={(q) => <QuestRow key={q.id} quest={q} onOpen={() => setSphereTaskId(q.id)} />}
                    onOpenGoal={(goal) => { navigate('goals'); openGoal(goal.id); setGoalOrigin(sphere.id); }}
                    onProjects={() => setSphereTab('projects')}
                    onNewProject={() => setModal('goal')}
                    onQuest={newQuest}
                    onTree={() => navigate('tree')}
                    onStatistics={() => setSphereTab('statistics')}
                  />
                )}
                {sphereTab === 'skills' && <SphereSkills state={state} id={sphere.id} onTree={() => navigate('tree')} />}
                {sphereTab === 'knowledge' && (
                  <Suspense fallback={<p role="status">Загружаем базу знаний…</p>}>
                    <KnowledgeBase ownerId={userId ?? 'local'} author={state.profile.name || 'Игрок'} photo={state.profile.photo} spheres={spheres} sphereId={sphere.id} notify={notify} />
                  </Suspense>
                )}
                {sphereTab === 'notes' && (
                  <Suspense fallback={<p role="status">Загружаем заметки…</p>}>
                    <SphereNotes ownerId={userId ?? 'local'} sphereId={sphere.id} sphereName={sphere.name} author={state.profile.name || 'Игрок'} notify={notify} />
                  </Suspense>
                )}
                {sphereTab === 'projects' && (
                  <SphereProjects
                    onMap={() => navigate('city')}
                    state={state}
                    id={sphere.id}
                    onNew={() => setModal('goal')}
                    onOpen={(goal) => {
                      navigate('goals');
                      openGoal(goal.id);
                      setGoalOrigin(sphere.id);
                    }}
                  />
                )}
                <section
                  className="panel section-gap"
                  hidden={sphereTab !== 'quests'}
                >
                  <div className="section-heading">
                    <h2>{sphere.id === 'together' && userId ? 'Личные задачи в этой сфере' : 'Активные задачи'}</h2>
                    {!(sphere.id === 'together' && userId) && <button className="text-button" onClick={newQuest}>+ Добавить</button>}
                  </div>
                  {active
                    .filter((q) => q.sphere === sphere.id)
                    .map((q) => (
                      <QuestRow key={q.id} quest={q} onOpen={() => setSphereTaskId(q.id)} />
                    ))}
                  {!active.some((q) => q.sphere === sphere.id) && (
                    <p className="muted">
                      Все задачи выполнены. Можно начать новый!
                    </p>
                  )}
                </section>
                <section
                  className="panel section-gap"
                  hidden={sphereTab !== 'history'}
                >
                  <h2>История прогресса и последние действия</h2>
                  {state.events
                    .filter((e) => e.sphere === sphere.id)
                    .map((e) => (
                      <div className="history-row" key={e.id}>
                        <span className="history-dot" />
                        <div>
                          <strong>{e.title}</strong>
                          <small>
                            {new Date(e.date).toLocaleString('ru-RU')}
                          </small>
                        </div>
                        <span className="xp-tag">+{e.xp} XP</span>
                      </div>
                    ))}
                  {!state.events.some((e) => e.sphere === sphere.id) && (
                    <p className="muted">
                      Здесь появятся выполненные действия и изменения Life
                      Score.
                    </p>
                  )}
                </section>
              </>
            )}
            {sphere && sphereTab === 'statistics' && (
              <Statistics
                state={{
                  ...state,
                  events: state.events.filter((e) => e.sphere === sphere.id),
                }}
              />
            )}
            {page === 'city' && (
              <Suspense fallback={<p role="status">Загружаем город…</p>}>
                <LifeCity
                  enter={cityEnter}
                  onEntered={() => setCityEnter(null)}
                  onChange={setState}
                  notify={notify}
                  state={state}
                  onOpen={(id) => {
                    setSelected(id);
                    setPage('spheres');
                    setSphereTab('overview');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                />
              </Suspense>
            )}
            {page === 'shop' && (
              <RewardShop state={state} onChange={setState} notify={notify} />
            )}
            {page === 'psychology' && owner && (
              <Suspense fallback={<p role="status">Загружаем «Психологию»…</p>}>
                <PsychologyPage />
              </Suspense>
            )}
            {page === 'future' && <FutureVision state={state} />}
            {page === 'notes' && (
              <Suspense fallback={<p role="status">Загружаем заметки…</p>}>
                <AllNotes key={documentHit?.key} initialNote={documentHit?.kind === 'note' && documentHit.sphereId ? { sphere: documentHit.sphereId, note: documentHit.id } : null} ownerId={userId ?? 'local'} author={state.profile.name || 'Игрок'} spheres={spheres} notify={notify} />
              </Suspense>
            )}
            {page === 'knowledge' && (
              <Suspense fallback={<p role="status">Загружаем базу знаний…</p>}>
                <KnowledgeBase ownerId={userId ?? 'local'} author={state.profile.name || 'Игрок'} photo={state.profile.photo} spheres={spheres} start="spaces" key={documentHit?.key} articleId={documentHit?.kind === 'article' ? documentHit.id : undefined} notify={notify} />
              </Suspense>
            )}
            {page === 'statistics' && (
              <KeyResults
                state={state}
                onChange={setState}
                ownerId={userId ?? 'local'}
                notify={notify}
              />
            )}
            {isOurPage(page) && <OurLife page={page} userId={userId} userEmail={userEmail ?? undefined} userName={state.profile.name} userPhoto={state.profile.photo} userAvatar={state.profile.avatar} joinCode={joinCode} onJoined={() => setJoinCode(null)} onNavigate={navigate} onAddTask={(title, day) => { const ok = addTaskFromOur(title, day); if (ok) notify('Задача добавлена в «Мои задачи»'); return ok; }} />}
            {page === 'budget' && (
              <FinancePage key={ownerId} onProject={id => { navigate('goals'); openGoal(id); }} state={state} onChange={setState} notify={notify} accountToken={accountToken} ownerId={ownerId} />
            )}
            {page === 'profile' && (
              <div className="profile-page">
                <StoragePanel />
                <AccountDataControls state={state} ownerId={ownerId} />
                {accountTools && <section className="panel profile-account" aria-label="Аккаунт и сохранение">{accountTools}</section>}
                {sharedPanel}
                <WeatherSettings place={weatherPlace} onChange={setWeatherPlace} />
                <section className="panel profile-hero">
                  <span className="player-avatar">
                    <Avatar
                      value={state.profile.avatar}
                      photo={state.profile.photo}
                      frame={state.shop?.equippedFrame}
                    />
                  </span>
                  <div>
                    <h2>{state.profile.name}</h2>
                    <strong>{levelTitle}</strong>
                    <small>
                      LEVEL {currentLevel} · {state.xp} XP
                    </small>
                    <Progress
                      value={levelProgress}
                      label={playerMaxed ? 'Максимальный уровень 100' : 'XP до следующего уровня'}
                    />
                  </div>
                  <div className="player-rewards profile-rewards">
                  <span>
                    <b>
                      <GameArt kind="coin" /> {state.coins}
                    </b>
                    <small>Монеты</small>
                  </span>
                  <button onClick={() => setModal('streak')}>
                    <b>
                      <GameArt kind="fire" /> {streak(state.activeDates)}
                    </b>
                    <small>Серия</small>
                    <span className="streak-dots" aria-hidden="true">
                      {Array.from({ length: 7 }, (_, i) => {
                        const d = new Date();
                        d.setDate(d.getDate() - (6 - i));
                        const active = state.activeDates.includes(dateKey(d));
                        return <span key={i} className={active ? 'streak-dot active' : 'streak-dot'} />;
                      })}
                    </span>
                  </button>
                  <button onClick={() => navigate('achievements')}>
                    <b>
                      <GameArt kind="trophy" /> {unlocked}
                    </b>
                    <small>Достижения</small>
                  </button>
                </div>
                  <button
                    className="icon-button"
                    aria-label="Изменить профиль"
                    onClick={() => setModal('profile')}
                  >
                    <Icon name="settings" />
                  </button>
                </section>
                {state.xp === 0 && !profileTipDismissed && (
                  <section className="panel profile-tip">
                    <span className="profile-tip-icon">
                      <Icon name="bolt" size={18} />
                    </span>
                    <p>Выполни первое задание — получи первые XP и лайфкоины.</p>
                    <button
                      type="button"
                      className="icon-button profile-tip-dismiss"
                      aria-label="Скрыть подсказку"
                      onClick={() => setProfileTipDismissed(true)}
                    >
                      <Icon name="close" size={14} />
                    </button>
                  </section>
                )}
                <div className="profile-section">
                  <section className="panel profile-menu profile-settings">
                    <button onClick={() => setModal('profile')}>
                      <Icon name="settings" />
                      <strong>Настройки персонажа</strong>
                      <Icon name="arrow" size={17} />
                    </button>
                    {owner && (
                      <label className="profile-plan-import">
                        <Icon name="plus" />
                        <strong>Загрузить план: проекты и задачи из файла</strong>
                        <Icon name="arrow" size={17} />
                        <input
                          type="file"
                          accept=".json,application/json"
                          aria-label="Загрузить план из файла"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const plan = parsePlanFile(await file.text(), Object.keys(state.spheres));
                              let result = { projects: 0, tasks: 0, completed: 0 };
                              setState((current) => { const r = importPlan(current, plan, userId ?? 'local'); result = r; return r.state; });
                              await Promise.resolve();
                              notify(result.tasks || result.projects
                                ? `План загружен: проектов ${result.projects}, задач ${result.tasks}, закрыто выполненных ${result.completed}.`
                                : 'Этот план уже загружен — новых проектов и задач нет.');
                            } catch (error) {
                              notify(error instanceof Error ? error.message : 'Не удалось загрузить план.');
                            }
                          }}
                        />
                      </label>
                    )}
                  </section>
                </div>
                <div className="profile-section">
                  <span className="profile-section-label">Журнал изменений</span>
                  <ChangeJournal />
                </div>
                {(() => {
                  const byId = (id: string) => navigation.find((n) => n.id === id)!;
                  const quickIds = ['tasks', 'quests', 'goals', 'spheres'];
                  const progressIds = ['tree', 'achievements', 'statistics'];
                  const systemIds = ['shop', 'city'];
                  return (
                    <>
                      <div className="profile-section">
                        <span className="profile-section-label">Быстрый доступ</span>
                        <div className="profile-quick-grid">
                          {quickIds.map((id) => {
                            const n = byId(id);
                            return (
                              <button key={id} className="profile-quick-tile" onClick={() => navigate(n.id)}>
                                <Icon name={n.icon} />
                                <span>{n.label}</span>
                                {id === 'tasks' && todayTaskCount > 0 && (
                                  <span className="profile-quick-badge">{todayTaskCount}</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="profile-section">
                        <span className="profile-section-label">Прогресс</span>
                        <section className="panel profile-menu">
                          {progressIds.map((id) => {
                            const n = byId(id);
                            return (
                              <button key={id} onClick={() => navigate(n.id)}>
                                <Icon name={n.icon} />
                                <strong>{n.label}</strong>
                                <Icon name="arrow" size={17} />
                              </button>
                            );
                          })}
                        </section>
                      </div>
                      <div className="profile-section">
                        <span className="profile-section-label">Система</span>
                        <section className="panel profile-menu">
                          {systemIds.map((id) => {
                            const n = byId(id);
                            return (
                              <button key={id} onClick={() => navigate(n.id)}>
                                <Icon name={n.icon} />
                                <strong>{n.label}</strong>
                                <Icon name="arrow" size={17} />
                              </button>
                            );
                          })}
                        </section>
                      </div>
                    </>
                  );
                })()}
                <section className="panel profile-notifications"><NotificationSettingsPanel /></section>
                <section className="panel profile-ticktick"><TickTickConnection demo={state.profile.mode === 'demo'} /></section>
                <DataBackup
                  state={state}
                  connected={tickTick.restoreBlocked}
                  userId={userId}
                  onNotify={notify}
                  onRestore={(restored) => {
                    const next = userId ? adoptBackupOwner(restored, userId) : restored;
                    if (tickTick.restoreBlocked)
                      throw new Error('Сначала отключи TickTick');
                    if (userId && next.profile.mode !== 'personal') throw new Error('В аккаунт можно восстановить только личную игру.');
                    const storageKey = userId ? `play-your-life-account:${userId}:manual-backup` : stateStorageKey;
                    const restoreKey = userId ? `play-your-life-account:${userId}:recovery` : recoveryStorageKey;
                    const current = userId ? JSON.stringify(state) : localStorage.getItem(storageKey);
                    if (current)
                      localStorage.setItem(restoreKey, current);
                    if (!userId) localStorage.setItem(storageKey, JSON.stringify(next));
                    clearStorageProblem();
                    setState(next);
                    setStorageError(false);
                    navigate('home');
                  }}
                />
              </div>
            )}
            {page === 'quests' && <HabitsPage state={state} onChange={setState} ownerId={userId ?? 'local'} today={today} notify={notify} initialHabitId={pendingHabit} />}
            {(page === 'focus' || state.focusSession || focusRest) && (
              <Suspense fallback={page === 'focus' ? <p role="status">Загрузка таймера…</p> : null}><FocusPage key={ownerId} visible={page === 'focus'} onRest={setFocusRest} created={focusCreated} state={state} onChange={setState} notify={notify} onCreate={scope => { setQuickScope(scope); setModal('quick-task'); }} ownerId={ownerId}
                onSphere={id => { navigate('spheres'); setSelected(id); }}
                onProject={(goalId, stageId) => {
                  navigate('goals');
                  setFocusedGoalId(goalId);
                  setGoalLocation({goalId, stageId});
                  location.hash = goalRoute(goalId, stageId);
                }} /></Suspense>
            )}
            {FocusBar && state.focusSession && page !== 'focus' && (
              <Suspense fallback={null}><FocusBar state={state} onChange={setState} onOpen={setSphereTaskId} /></Suspense>
            )}
            {(page === 'tasks' || page === 'calendar') && <QuestBoard
              key={page}
              mode={page === 'calendar' ? 'calendar' : taskView === 'calendar' ? 'list' : taskView}
              pendingTaskIds={pendingTaskIds}
              onQuickTask={openQuickTask}
              onMode={setTaskView}
              initialTaskId={pendingTask}
              onInitialTaskOpened={() => setPendingTask(null)}
              state={state}
              onChange={setState}
              ownerId={userId ?? 'local'}
              today={today}
              notify={notify}
              onCreate={(q, clearDraft) => {
                if (q && clearDraft) quickDraft.current = {task:q, clear:clearDraft};
                setQuestTemplate(q ?? null);
                setQuestSphere(q?.sphere ?? (clearDraft?'tasks':'health'));
                setModal('quest');
              }}
              planContent={<LifePlanner
                state={state}
                onChange={setState}
                onGoal={(id) => { navigate('goals'); openGoal(id); }}
                onNewGoal={() => setModal('goal')}
                onNotify={notify}
              />}
            />}
            {page === 'goals' && (
              <GoalsBoard
                ownerId={userId ?? 'local'}
                state={state}
                onChange={setState}
                selectedId={focusedGoalId}
                stageId={goalLocation?.goalId === focusedGoalId ? goalLocation.stageId : undefined}
                onSphere={(id) => { navigate('spheres'); setSelected(id); setSphereTab('overview'); }}
                backLabel={
                  goalOrigin
                    ? `← Проекты: ${spheres.find((s) => s.id === goalOrigin)?.name}`
                    : undefined
                }
                onSelect={(id, stageId) => {
                  if (id === null && goalOrigin) {
                    const origin = goalOrigin;
                    navigate('spheres');
                    setSelected(origin);
                  } else openGoal(id, stageId);
                }}
                onNewTask={openQuickTask}
                onNew={(persistent = false) => {
                  setNewGoalPersistent(persistent);
                  setModal('goal');
                }}
                onNotify={notify}
              />
            )}
            {page === 'tree' && (
              <SkillTree
                state={state}
                onOpenSphere={(id) => {
                  setSelected(id);
                  setPage('spheres');
                }}
              />
            )}
            {page === 'achievements' && (
              <>
                <div className="balance-banner">
                  <span>🏆</span>
                  <div>
                    <h2>
                      {unlocked} из {achievements.length} достижений
                    </h2>
                    <p>Каждая награда — часть твоей истории.</p>
                  </div>
                </div>
                <div className="tabs achievement-tabs">
                  {[
                    ['all', 'Все'],
                    ['open', 'Открытые'],
                    ['locked', 'В процессе'],
                  ].map(([id, name]) => (
                    <button
                      key={id}
                      className={achievementFilter === id ? 'selected' : ''}
                      onClick={() => setAchievementFilter(id)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                {Array.from(new Set(achievements.map((a) => a.category ?? 'Достижения'))).map(
                  (category) => {
                    const items = achievements.filter(
                      (a) =>
                        (a.category ?? 'Достижения') === category &&
                        (achievementFilter === 'all' ||
                          (achievementFilter === 'open'
                            ? a.unlocked(state)
                            : !a.unlocked(state))),
                    ).sort((a, b) => Number(b.unlocked(state)) - Number(a.unlocked(state)));
                    if (!items.length) return null;
                    return (
                      <div key={category}>
                        <div className="section-heading">
                          <h2>{category}</h2>
                        </div>
                        <div className="achievement-grid">
                          {items.map((a) => (
                            <section
                              className={`panel achievement achievement-${a.tier ?? 'bronze'} ${a.unlocked(state) ? 'unlocked' : ''}`}
                              key={a.name}
                            >
                              <span className="achievement-icon">{a.icon}</span>
                              <span className="mini-pill">
                                {a.unlocked(state) ? 'Получено ✓' : 'Впереди'}
                              </span>
                              <h2>{a.name}</h2>
                              <p>{a.description}</p>
                              <div className="achievement-progress">
                                <Progress
                                  label={`Достижение: ${a.name}`}
                                  value={
                                    a.unlocked(state)
                                      ? 100
                                      : Math.round(a.progress(state) * 100)
                                  }
                                />
                                <small>
                                  {a.unlocked(state)
                                    ? '✓'
                                    : `${Math.round(a.progress(state) * 100)}%`}
                                </small>
                              </div>
                            </section>
                          ))}
                        </div>
                      </div>
                    );
                  },
                )}
              </>
            )}
            <SectionArrival page={page} targetRef={scrollTarget} mainRef={mainRef} />
            </Suspense>
            </ErrorBoundary>
          {page === 'home' && <footer className="footer">
              <img className="footer-logo" src={footerEmblem} width={28} height={28} alt="" aria-hidden="true" draggable={false} />
              <b className="footer-name">PLAY YOUR LIFE 2.0</b>
              <span className="footer-sep">✦</span><span className="footer-tagline">Маленькие шаги делают большую жизнь.</span>
              <span className="footer-sep">✦</span><span className="footer-meta">Версия {changeJournal[0].version} <span>·</span> Последнее обновление {journalDate(changeJournal[0].at)}</span>
              <div className="footer-rights">© 2026 Play Your Life. Все права защищены. Правообладатель: Водолазко Иван Вячеславович.</div>
            </footer>}
          </main>
        </div>
        <MobileNav today={today} owner={owner} ownerId={userId ?? 'local'} page={page} state={state} todayTaskCount={todayTaskCount} onNavigate={id => navigate(id, true)} onMode={switchMode} />
        {modal === 'quick-task' && <Suspense fallback={null}><QuickTaskForm labels={state.taskLabels} ownerId={userId ?? 'local'} onClose={closeModal}
          onSave={(task, again) => {
            const id = crypto.randomUUID();
            setState(current => saveCustomQuest(current, { ...task, sphere: selected ?? 'tasks', ...quickScope, difficulty: 'Simple' }, userId ?? 'local', id));
            if (page === 'focus') setFocusCreated(id);
            if (!again) setModal(null);
            notify(task.dueAt ? 'Задача добавлена в календарь' : 'Задача добавлена без даты', { label: 'Открыть задачу', run: () => setSphereTaskId(id) });
          }}
          onAdvanced={(task, clear) => { quickDraft.current = { task, clear }; setQuestTemplate(task); setQuestSphere(quickScope?.sphere ?? selected ?? 'tasks'); setModal('quest'); }} /></Suspense>}
        <Suspense fallback={null}><TaskAlerts key={ownerId} owner={ownerId} state={state} onChange={setState} onOpen={(id, planning) => { setPlanTaskId(planning ? id : null); setSphereTaskId(id); }} onFinish={finish} notify={notify} /></Suspense>
        <TaskReminders key={ownerId} ownerId={ownerId} habits={state.habits ?? []} history={state.habitCompletions ?? []} onOpenHabit={() => navigate('quests')} />
        {userId && isPairAccount(userEmail) && <Suspense fallback={null}><OurBackground userId={userId} userEmail={userEmail!} userName={state.profile.name} onAddTask={addTaskFromOur} onNotify={notify} /></Suspense>}
        {owner && <PsychologyReminder onOpen={() => navigate('psychology')} />}
        {userId && <NotifyPrompt owner={owner} />}
        {inboxSphereId && <TickTickInboxDialog state={state} onChange={setState} scope={{ sphereId: inboxSphereId }} onClose={() => setInboxSphereId(null)} />}
        {sphereTaskId && (
          <TaskWindow
            taskId={sphereTaskId}
            revealDates={planTaskId === sphereTaskId}
            pendingSync={pendingTaskIds?.has(sphereTaskId)}
            state={state}
            today={today}
            onChange={setState}
            onClose={() => { setPlanTaskId(null); setSphereTaskId(null); }}
            onAdvanced={(q) => {
              setQuestTemplate(q);
              setQuestSphere(q.sphere);
              setModal('quest');
            }}
            onUndo={undoFinish}
            onComplete={finish}
            onDuplicate={(q) => {
              try {
                duplicateQuest(state, q.id, userId ?? "local");
              } catch (error) {
                notify(
                  error instanceof Error
                    ? error.message
                    : "Не удалось дублировать задачу.",
                );
                return;
              }
              setState((current) => {
                try {
                  return duplicateQuest(current, q.id, userId ?? "local");
                } catch {
                  return current;
                }
              });
              notify("Задача продублирована.");
            }}
            onDelete={(q) => {
              if (window.confirm('Удалить задачу? Уже заработанные награды и история сохранятся.')) {
                setState((current) => removeQuest(current, q.id));
                setSphereTaskId(null);
                notify('Задача удалена.');
              }
            }}
            notify={notify}
          />
        )}
        <dialog
          aria-label={
            modal === 'quest'
              ? 'Создание задачи'
              : modal === 'goal'
                ? 'Создание проекта'
                : modal === 'profile'
                  ? 'Настройки персонажа'
                  : modal === 'streak'
                    ? 'Награды за активность'
                    : 'Начало личной игры'
          }
          className={modal === 'quest' ? 'quest-creation-dialog' : undefined}
          ref={dialog}
          onCancel={(event) => {
            event.preventDefault();
            closeModal();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="dialog-content">
            {(state.profile.onboardingComplete || modal !== 'start') && (
              <button
                className="icon-button modal-close"
                aria-label="Закрыть"
                onClick={closeModal}
              >
                <Icon name={modal === 'quest' ? 'back' : 'close'} />
              </button>
            )}
            {modal === 'start' ? (
              <Onboarding
                key="start"
                profile={state.profile}
                accountMode={!!userId}
                onComplete={(next) => {
                  setState(current => userId && current.profile.onboardingComplete ? current : next);
                  setModal(null);
                  navigate('home');
                  notify('Твоя игра началась. Первый шаг — за тобой!');
                }}
                onDemo={() => {
                  setState((s) => ({
                    ...s,
                    profile: { ...s.profile, onboardingComplete: true },
                  }));
                  setModal(null);
                }}
              />
            ) : modal === 'profile' ? (
              <ProfileEditor
                key="profile"
                profile={state.profile}
                onSave={(profile) => {
                  setState((s) => ({ ...s, profile }));
                  setModal(null);
                  notify('Профиль сохранён');
                }}
                onStart={() => setModal('start')}
              />
            ) : modal === 'goal' ? (
              <GoalForm
                sphereId={selected || 'english'}
                persistent={newGoalPersistent}
                onSave={(input) => {
                  const next = saveGoal(state, input);
                  const created = next.goals.find(goal => !state.goals.some(existing => existing.id === goal.id));
                  setState(next);
                  setModal(null);
                  notify('Проект добавлен в твой план', created ? {
                    label: 'Добавить первую задачу',
                    run: () => { setQuestTemplate({ goalId: created.id }); setQuestSphere(created.sphere); setModal('quest'); },
                  } : undefined);
                }}
              />
            ) : modal === 'streak' ? (
              <>
                <span className="streak-hero">🔥</span>
                <h2>В твоём ритме</h2>
                <p>
                  Текущая серия: <b>{streak(state.activeDates)} дней</b>
                </p>
                <p className="muted">
                  Выполняй хотя бы одну задачу в день. За каждый рубеж серии
                  получай бонус XP.
                </p>
                <div className="streak-rewards">
                  {Object.entries(streakRewards).map(([days, xp]) => (
                    <div key={days}>
                      <span>{days} дней</span>
                      <b>+{xp} XP</b>
                    </div>
                  ))}
                </div>
                <p className="score-note">
                  Новый день начинается в полночь по времени устройства.
                  Пропущенный день начинает новую серию.
                </p>
              </>
            ) : null}
          </div>
        </dialog>
        {modal === 'quest' && <QuestWizard state={state} initial={{ sphere: questSphere, ...questTemplate }} draftKey={questTemplate ? undefined : `pyl-task-draft:${userId ?? 'local'}`} taskLabels={state.taskLabels ?? []} onClose={closeModal} onQuest={(q, labels) => { const id = crypto.randomUUID(); if (page === 'focus') setFocusCreated(id); setState(current => saveCustomQuest({ ...current, taskLabels: labels ?? current.taskLabels }, page === 'focus' && quickScope?.sphere === q.sphere ? {...q,...quickScope} : q, userId ?? 'local', id)); if (quickDraft.current?.task === questTemplate) quickDraft.current.clear(); notify('Новая задача готова. Вперёд!'); }} onHabit={h => setState(saveHabit(state, h, userId ?? 'local'))} />}
        {quickSphere && (
          <SphereQuickView
            state={state}
            id={quickSphere}
            onClose={() => setQuickSphere(null)}
            onOpen={() => { setPage('spheres'); setSelected(quickSphere); setSphereTab('overview'); setQuickSphere(null); window.scrollTo({ top: 0 }); }}
            onQuest={() => { if (userId && quickSphere === 'together') return openSharedTasks(); setQuestTemplate(null); setQuestSphere(quickSphere); setQuickSphere(null); setModal('quest'); }}
            onCity={() => { setCityEnter(quickSphere); setQuickSphere(null); navigate('city'); }}
            onIdea={(name, description) => { setState((current) => current.goals.some((g) => g.sphere === quickSphere && g.name === name) ? current : saveGoal(current, { name, description, sphere: quickSphere, target: 100, reward: 100, progressMode: 'tasks' })); notify('Проект добавлен. Открой его, чтобы настроить этапы и задачи.'); }}
          />
        )}
        <UpdateNotice />
        {toast && (toast.action || toast.page === page) && (
          <div className="toast" role="status">
            <span>✦</span>
            {toast.message}
            {toast.action && <button className="text-button" onClick={() => { setToast(null); toast.action?.run(); }}>{toast.action.label}</button>}
          </div>
        )}
      </div>
    </CityAppearanceContext.Provider>
      {stagePrompts.active && <Suspense fallback={null}>
        <StageCompletion key={JSON.stringify(stagePrompts.active)} target={stagePrompts.active}
          state={state} ownerId={ownerId} onChange={setState} close={stagePrompts.close} notify={notify}
          go={(id, stage) => {
            setSphereTaskId(null); setQuickSphere(null); setPendingTask(null); setInboxSphereId(null);
            navigate('goals');
            setFocusedGoalId(id);
            setGoalLocation({ goalId: id, stageId: stage });
            location.hash = goalRoute(id, stage);
          }} />
      </Suspense>}
      </StagePromptContext.Provider>
      </TickTickHabitsContext.Provider>
    </TickTickContext.Provider>
    </FileProvider>
  );
}
