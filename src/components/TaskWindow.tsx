import DateField from './DateField';
import TimeField from './TimeField';
import { TASK_LABEL_LIMIT, TASK_LABEL_NAME_LIMIT, validTaskLabels } from '../taskLabels';
import AlarmSettings from './AlarmSettings';
import { reminderPlan } from '../taskReminders';
import TaskSignals from './TaskSignals';
import { targetDay, withDuration } from '../dailyTools';
import RepeatOptions from './RepeatOptions';
import TaskCalendar from './TaskCalendar';
import TaskPeople from './TaskPeople';
import GameArt from './GameArt';
import { toggleTaskChecklist } from '../taskEditor';
import { virtualRewards } from '../personalQuests';
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { difficulties, spheres } from "../game";
import type { GameState, Quest, TaskLabel } from "../game";
import { matchesTaskStatus } from "../taskSummary";
import { taskRoute } from "../taskRoutes";
import { addDays, weekdayOf } from '../habitsView';
import { dependencyBlockers } from '../taskDependencies';
import { goalRoute } from '../goalRoutes';
import {
  canChangeDifficulty,
  difficultyLockReason,
  difficultyLabels,
  repeatLabels,
  taskContribution,
  updateTaskSettings,
} from "../taskSettings";
import type { TaskPatch } from "../taskSettings";
import { inspectQuestPhoto } from "../questPhoto";
import { useAttachments } from '../attachments/controller';
import { isRef, prefix } from '../attachments/queue';
import { FileAction, FileImage } from './AttachmentFiles';
import { inAndroidApp } from "../androidBridge";
import {
  firstDescriptionImage,
  safeWebUrl,
  taskGoalForecast,
  yandexRoute,
} from "../taskDetails";
import { isTaskReviewMode } from "../taskReviewMode";
import type { TaskDetails } from "../taskDetails";
import TaskDescription from "./TaskDescription";
import Icon from "./Icon";
import BrandLogo from "./BrandLogo";
import "./TaskWindow.css";
import "./TaskWindow.light.css";
const FocusSection = lazy(() => import("./FocusSection"));
const editorTabButtons = [
  { label: "Главное", internal: "Основные", icon: "layers" },
  { label: "Чек-листы", internal: "Планирование", icon: "quests" },
  { label: "Фокус", internal: "Фокус", icon: "timer" },
  { label: "Файлы", internal: "Вложения", icon: "attachment" },
  { label: "Ещё", internal: "Ещё", icon: "more" },
] as const;
const extraEditorTabs = [
  ["Описание", "Описание", "document"], ["Заметки", "Заметки", "note"],
  ["История", "История", "history"], ["Место", "Место", "location"],
  ["Теги", "Теги", "tag"], ["Люди", "Участники", "profile"],
  ["Награда", "Награда", "trophy"], ["Комментарии", "Комментарии", "chat"],
  ["Связи", "Связи", "link"], ["Повторение", "Повторение", "repeat"],
  ["Пользовательские поля", "Пользовательские поля", "settings"],
  ["Архив", "Архив", "archive"], ["Дублировать", "Дублировать", "copy"],
] as const;
const androidTabIcon: Record<string, string> = {
  "Главное": "home.svg", "Чек-листы": "tasks.svg", "Фокус": "focus.svg",
  "Файлы": "projects.svg", "Ещё": "more.svg",
};
const moreIcon: Record<string, string> = {
  "Описание": "knowledge.svg", "Заметки": "notes.svg", "История": "quests.svg",
  "Место": "city.svg", "Теги": "spheres.svg", "Люди": "profile.svg",
  "Награда": "achievements.svg", "Комментарии": "psychology.svg", "Связи": "more.svg",
  "Повторение": "focus.svg", "Пользовательские поля": "statistics.svg",
  "Архив": "projects.svg", "Дублировать": "knowledge.svg",
};
type TaskTab = (typeof editorTabButtons)[number]["internal"] | (typeof extraEditorTabs)[number][1];
const planningTabs = ["Планирование", "Место", "Теги", "Участники", "Награда", "Фокус"] as const;
const taskBodyTabs = ["Основные", ...planningTabs, "Связи"] as const;
function localValue(value?: string) {
  if (!value) return "";
  if (value.length === 10) return value + "T00:00";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
function TaskWindowContent({
  taskId,
  revealDates,
  pendingSync,
  state,
  today,
  onChange,
  onClose,
  onAdvanced,
  onProgress,
  onComplete,
  onUndo,
  onDelete,
  onDuplicate,
  onPractice,
  onOpenRelated,
  notify,
  draftMode = false,
  onSaveDraft,
  onDraftText,
  submitLabel,
  notice,
  scopeSphere,
  draftLabels,
  onDraftLabels,
  onNewProject,
  onNewStage,
}: {
  taskId: string;
  revealDates?: boolean;
  pendingSync?: boolean;
  onNewProject?: (title: string) => void;
  onNewStage?: (title: string) => void;
  draftMode?: boolean;
  onSaveDraft?: (q: Quest) => void | Promise<void>;
  onDraftText?: (name: string, notes: string) => void;
  submitLabel?: string;
  notice?: string;
  scopeSphere?: string;
  draftLabels?: TaskLabel[];
  onDraftLabels?: (labels: TaskLabel[]) => void;
  ownerId?: string;
  today: string;
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  onClose: () => void;
  onAdvanced?: (q: Quest) => void;
  onProgress?: (q: Quest) => void;
  onComplete?: (q: Quest) => void;
  onUndo?: (q: Quest) => void;
  onDelete?: (q: Quest) => void;
  onDuplicate?: (q: Quest) => void;
  onPractice?: (q: Quest) => void;
  onOpenRelated?: (id: string) => void;
  notify: (s: string) => void;
}) {
  const { files } = useAttachments();
  const task = state.quests.find((q) => q.id === taskId);
  const taskExists = !!task;
  const [tab, setTab] = useState<TaskTab>(revealDates ? "Планирование" : "Основные");
  const [compact, setCompact] = useState(() => !inAndroidApp && draftMode && !!onDraftText && window.matchMedia('(max-width: 760px)').matches);
  const [name, setName] = useState(task?.name ?? "");
  const [description, setDescription] = useState(task?.notes ?? "");
  const [sub, setSub] = useState("");
  const [addingSub, setAddingSub] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [placeEditing, setPlaceEditing] = useState(false);
  const [tag, setTag] = useState("");
  const [note, setNote] = useState("");
  const [comment, setComment] = useState("");
  const [customFieldKey, setCustomFieldKey] = useState("");
  const [customFieldValue, setCustomFieldValue] = useState("");
  const [editingNote, setEditingNote] = useState<string>();
  const [menu, setMenu] = useState(false);
  const [coverMenu, setCoverMenu] = useState(false);
  const [preview, setPreview] = useState<string>();
  const [filter, setFilter] = useState("Все");
  const [busy, setBusy] = useState(false);
  // The agreed compact five-tab editor is shared by the website and Android.
  const unifiedLayout = true;
  // Keep the agreed task layout compact by default. The icon picker remains
  // available from the explicit "Выбрать по иконке" control, but it must not
  // expand the old long sphere grid as soon as a new task opens.
  const [spherePicker, setSpherePicker] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [motivationEditing, setMotivationEditing] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [scheduleMode, setScheduleMode] = useState<"dayTime" | "interval">("dayTime");
  const coverInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dragId = useRef<string | undefined>(undefined);
  const dialog = useRef<HTMLElement>(null);
  const duplicateGuard = useRef(false);
  const duplicateReset = useRef<number | undefined>(undefined);
  const dirty =
    !!task &&
    (name !== task.name ||
      description !== (task.notes ?? "") ||
      !!sub.trim() ||
      !!note.trim() ||
      !!tag.trim());
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      const unsavedField = Array.from(
        dialog.current?.querySelectorAll<HTMLInputElement>(
          "input:not([type=checkbox]):not([type=file])",
        ) ?? [],
      ).some((field) => field.value !== field.defaultValue);
      if (dirty || unsavedField) event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  useEffect(() => {
    if (!taskExists) return;
    dialog.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      if (duplicateReset.current !== undefined)
        window.clearTimeout(duplicateReset.current);
      duplicateReset.current = undefined;
      duplicateGuard.current = false;
    };
  }, [taskExists]);
  useEffect(() => {
    if (!revealDates || !taskExists) return;
    setTab("Планирование");
    const frame = requestAnimationFrame(() => {
      dialog.current?.querySelector('.twin-dates')?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [revealDates, taskExists, taskId]);
  if (!task) return null;
  const c = taskContribution(state, draftMode ? { ...task, rewardCoins: Number.isSafeInteger(task.rewardCoins) && (task.rewardCoins ?? 0) >= 0 && (task.rewardCoins ?? 0) <= 100 ? task.rewardCoins : 0 } : task);
  const forecast = taskGoalForecast(state, task);
  const locked = task.done;
  const details = task.details ?? {};
  const { base: alarmBase, offsets } = reminderPlan(task);
  const atDueTime = !task.startsAt?.includes('T') && task.dueAt?.includes('T');
  const attachments = details.attachments ?? [];
  const durationMinutes = task.startsAt && task.dueAt
    ? Math.max(0, Math.round((Date.parse(task.dueAt) - Date.parse(task.startsAt)) / 60000))
    : undefined;
  const durationLabel = durationMinutes === undefined
    ? "Не задана"
    : durationMinutes >= 1440
      ? `${Math.floor(durationMinutes / 1440)} дн. ${Math.floor((durationMinutes % 1440) / 60)} ч`
      : durationMinutes >= 60
        ? `${Math.floor(durationMinutes / 60)} ч ${durationMinutes % 60} мин`
        : `${durationMinutes} мин`;
  // Description images remain a local fallback for all tasks, including legacy imports.
  const descriptionImage = firstDescriptionImage(task.notes);
  const cover =
    task.coverImage ??
    (!details.coverHidden
      ? (attachments.find(a => a.id === details.coverAttachmentId && a.type === 'photo')?.url ?? descriptionImage ?? attachments.find((a) => a.type === "photo")?.url)
      : undefined);
  const coverChoices = [
    ...new Set(
      [
        task.coverImage,
        ...attachments.filter((a) => a.type === "photo").map((a) => a.url),
      ].filter((value): value is string => !!value),
    ),
  ];
  function stepCover(direction: number) {
    const index = coverChoices.indexOf(cover ?? "");
    const next =
      index < 0
        ? direction > 0
          ? 0
          : coverChoices.length - 1
        : (index + direction + coverChoices.length) % coverChoices.length;
    chooseCover(coverChoices[next]);
  }
  function chooseCover(url: string) {
    const ref = url.startsWith(prefix);
    patch({ coverImage: ref ? null : url,
      details: { ...details, coverHidden: false, coverAttachmentId: ref ? url.slice(prefix.length) : undefined } });
  }
  const route = yandexRoute(details);
  const workflow =
    task.planning?.workflow === "ready"
      ? "planned"
      : (task.planning?.workflow ?? "planned");
  const events = state.events
    .filter((e) => e.sourceId === task.id)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date));
  function patch(p: TaskPatch | ((current: Quest) => TaskPatch)) {
    const apply = (current: GameState) => {
      const currentTask = current.quests.find((q) => q.id === taskId);
      if (!currentTask) throw new Error("Задача не найдена.");
      const patchValue = typeof p === "function" ? p(currentTask) : p;
      const working = draftMode && !currentTask.name.trim()
        ? { ...current, quests: current.quests.map(q => q.id === taskId ? { ...q, name: 'Новая задача' } : q) } : current;
      const next = updateTaskSettings(working, taskId, patchValue);
      return working !== current && patchValue.name === undefined
        ? { ...next, quests: next.quests.map(q => q.id === taskId ? { ...q, name: currentTask.name } : q) } : next;
    };
    try {
      apply(state);
    } catch (e) {
      notify((e as Error).message);
      return false;
    }
    onChange((current) => {
      try {
        return apply(current);
      } catch (e) {
        queueMicrotask(() => notify((e as Error).message));
        return current;
      }
    });
    return true;
  }
  function updateDetails(
    p: Partial<TaskDetails> | ((current: TaskDetails) => Partial<TaskDetails>),
  ) {
    return patch((current) => {
      const latest = current.details ?? {};
      return {
        details: { ...latest, ...(typeof p === "function" ? p(latest) : p) },
      };
    });
  }
  function close() {
    if (busy) return;
    // Пустой редактор не должен показывать предупреждение о несохранённом тексте.
    // Для черновика предупреждение появляется только после изменения названия,
    // описания или незавершённого текста пункта/метки/заметки.
    if (!dirty || window.confirm(
      "Есть несохранённый текст. Закрыть без сохранения этого текста?",
    )) onClose();
  }
  async function save() {
    if (busy) return;
    if (sub.trim() || tag.trim() || note.trim()) {
      notify(
        "Сначала добавьте или очистите черновик пункта, тега или заметки.",
      );
      return;
    }
    if (locked) {
      onClose();
      return;
    }
    if (onSaveDraft) {
      setBusy(true);
      try {
        const next = updateTaskSettings(state, taskId, { name, notes: description });
        await onSaveDraft(next.quests.find(q => q.id === taskId)!);
      } catch (e) { notify(e instanceof Error ? e.message : 'Не удалось сохранить задачу.'); }
      finally { setBusy(false); }
      return;
    }
    if (patch({ name, notes: description })) {
      notify("Изменения переданы в сохранение");
      onClose();
    }
  }
  function advanced() {
    if (!onAdvanced || busy) return;
    if (!dirty || window.confirm('Перейти без сохранения текста?')) { onClose(); onAdvanced(task!); }
  }
  async function copyLink() {
    const link = `${location.origin}${location.pathname}${location.search}#${taskRoute(task!.id)}`;
    try {
      await navigator.clipboard.writeText(link);
      notify("Ссылка скопирована");
    } catch {
      notify("Ссылка: " + link);
    }
  }
  function duplicate() {
    if (!onDuplicate || duplicateGuard.current) return;
    duplicateGuard.current = true;
    try {
      onDuplicate(task!);
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "Не удалось дублировать задачу.",
      );
    } finally {
      duplicateReset.current = window.setTimeout(() => {
        duplicateGuard.current = false;
        duplicateReset.current = undefined;
      }, 400);
    }
  }
  function remove() {
    // All existing owners confirm deletion before invoking their service.
    onDelete?.(task!);
  }
  function template() {
    const data = {
      name: task!.name,
      sphere: task!.sphere,
      difficulty: task!.difficulty,
      notes: task!.notes,
      estimateMinutes: task!.estimateMinutes,
      subtasks: task!.subtasks?.map((s) => ({ title: s.title, done: false })),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "play-your-life-task-template.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Шаблон сохранён в JSON-файл");
  }
  function addTag() {
    const next = tag.trim();
    if (!next) return;
    if (
      (details.tags ?? []).some((t) => t.toLowerCase() === next.toLowerCase())
    ) {
      setTag("");
      return;
    }
    if (updateDetails({ tags: [...(details.tags ?? []), next] })) {
      setTag("");
      setAddingTag(false);
    }
  }
  function addComment() {
    const text = comment.trim();
    if (!text) return;
    if (updateDetails({ comments: [...(details.comments ?? []), { id: crypto.randomUUID(), text, updatedAt: new Date().toISOString() }] })) setComment("");
  }
  function addCustomField() {
    const key = customFieldKey.trim();
    if (!key) return;
    if (updateDetails({ customFields: [...(details.customFields ?? []).filter((field) => field.key !== key), { id: crypto.randomUUID(), key, value: customFieldValue }] })) {
      setCustomFieldKey("");
      setCustomFieldValue("");
    }
  }
  function addLink() {
    const url = window.prompt("HTTPS-ссылка на файл или страницу");
    if (!url) return;
    if (!safeWebUrl(url)) {
      notify("Введите корректную HTTP(S)-ссылку");
      return;
    }
    updateDetails({
      attachments: [
        ...attachments,
        {
          id: crypto.randomUUID(),
          name: new URL(url).hostname,
          url,
          type: "link",
        },
      ],
    });
  }
  async function upload(file: File | undefined, cover: boolean, photo = true) {
    if (!file || busy || !task) return;
    if (attachments.length >= 10) return notify('До 10 вложений в задаче.');
    setBusy(true);
    try {
      if (photo) {
        await inspectQuestPhoto(file);
        const src = URL.createObjectURL(file);
        try { const image = new Image(); image.src = src; await image.decode(); }
        finally { URL.revokeObjectURL(src); }
      }
      const ref = await files.add({ kind: 'task', key: taskId, sphere: task.sphere }, file);
      const attachment = { ...ref, type: photo ? 'photo' as const : 'file' as const };
      const saved = patch(current => ({
        ...(cover ? { coverImage: null } : {}),
        details: { ...current.details, attachments: [...(current.details?.attachments ?? []), attachment],
          ...(cover ? { coverHidden: false, coverAttachmentId: ref.id } : {}) },
      }));
      if (!saved) await files.control(ref.id, 'discard');
    } catch (e) { notify((e as Error).message); }
    finally { setBusy(false); }
  }
  const rewardBadge = (
    <div
      className="twin-ring"
      style={{ ["--p" as string]: Math.min(100, (c.xp / 80) * 100) }}
      aria-label={`Награда: ${c.xp} XP`}
    >
      <b>+{c.xp}</b>
      <small>XP</small>
    </div>
  );
  const titleFields = (
    <>
      <span className="twin-category">
        {task.goalId ? "✦ Задача проекта" : "✦ Личная задача"}
      </span>
      <textarea
        placeholder="Название задачи"
        aria-label="Название задачи"
        rows={2}
        maxLength={100}
        disabled={locked}
        value={name}
        onChange={(e) => { setName(e.target.value); onDraftText?.(e.target.value, description); }}
      />
    </>
  );
  const editorHeading = draftMode ? (submitLabel === "Принять в игру" ? "Разобрать задачу" : "Новая задача") : "Задача";
  const coverBlock = (
    <div className="twin-cover">
            {cover ? (
              <button
                className="twin-cover-image"
                aria-label="Открыть обложку"
                onClick={() => setPreview(cover)}
              >
                <FileImage url={cover} alt="Обложка задачи" />
              </button>
            ) : (
              <div className="twin-cover-empty">
                <span>▧</span>Обложка задачи
              </div>
            )}
            {cover && coverChoices.length > 1 && (
              <>
                <button
                  className="twin-cover-prev"
                  disabled={locked}
                  aria-label="Предыдущая обложка"
                  onClick={() => stepCover(-1)}
                >
                  <Icon name="back" size={24} />
                </button>
                <button
                  className="twin-cover-next"
                  disabled={locked}
                  aria-label="Следующая обложка"
                  onClick={() => stepCover(1)}
                >
                  <Icon name="arrow" size={24} />
                </button>
              </>
            )}
            <button
              className="twin-cover-edit"
              aria-label="Изменить обложку"
              disabled={locked || busy}
              onClick={() => setCoverMenu(!coverMenu)}
            >
              <Icon name="pencil" size={23} />
            </button>
            {coverMenu && (
              <div className="twin-menu">
                <button onClick={() => coverInput.current?.click()}>
                  Загрузить изображение
                </button>
                <button
                  onClick={() => {
                    setTab("Вложения");
                    setCoverMenu(false);
                  }}
                >
                  Выбрать из вложений
                </button>
                {cover && (
                  <button
                    onClick={() => {
                      patch({
                        coverImage: null,
                        details: { ...details, coverHidden: true, coverAttachmentId: undefined },
                      });
                      setCoverMenu(false);
                    }}
                  >
                    Удалить обложку
                  </button>
                )}
                <small>
                  Доступны изображения из описания и локальных вложений.
                </small>
              </div>
            )}
            <input
              hidden
              ref={coverInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Загрузить обложку"
              onChange={(e) => {
                void upload(e.target.files?.[0], true);
                e.target.value = "";
              }}
            />
          </div>
  );
  const sphereBlock = (
    <section className="twin-card twin-sphere-picker" aria-label="Выбор сферы задачи">
          <h3>Выберите сферу задачи</h3>
          <div className="twin-sphere-grid">{spheres.map(s => <button type="button" key={s.id}
            aria-label={s.name} aria-pressed={task.sphere === s.id}
            disabled={locked || (!!task.goalId && s.id !== task.sphere) || (!!scopeSphere && s.id !== scopeSphere)}
            onClick={() => patch({ sphere: s.id })}><GameArt kind={s.id} /><span>{s.name}</span></button>)}</div>
          {!!task.goalId && <small>Сфера определяется выбранным проектом.</small>}
        </section>
  );
  const androidMainBlock = (
    <div className="twin-android-main-block">
      <div className="twin-android-summary">
        <div className="twin-android-cover">{coverBlock}</div>
        <div className="twin-android-summary-fields">
          <label className="twin-android-summary-field twin-priority" data-priority={task.priority === "high" && task.planning?.urgent ? "critical" : (task.priority ?? "normal")}>
            <Icon name="flag" size={24} />
            <span>Приоритет</span>
            <select aria-label="Приоритет задачи" disabled={locked} value={task.priority === "high" && task.planning?.urgent ? "critical" : (task.priority ?? "normal")} onChange={(e) => patch({ priority: e.target.value === "critical" ? "high" : (e.target.value as Quest["priority"]), planning: { ...task.planning, urgent: e.target.value === "critical" } })}>
              <option value="low">Низкий</option><option value="normal">Средний</option><option value="high">Высокий</option><option value="critical">Критичный</option>
            </select>
          </label>
          <label className="twin-android-summary-field">
            <Icon name="calendar" size={24} />
            <span>Дедлайн</span>
            <TimeField pickerTitle="Дедлайн" aria-label="Дедлайн задачи" type="datetime-local" disabled={locked} value={localValue(task.deadlineAt ?? task.dueAt)} onValueChange={(value) => patch({ deadlineAt: value || null })} />
          </label>
        </div>
      </div>
      <label className="twin-android-description">
        <span><Icon name="document" size={22} />Краткое описание</span>
        <textarea aria-label="Краткое описание задачи" rows={2} maxLength={2000} disabled={locked} value={description} placeholder="Добавьте краткое описание" onChange={(e) => { setDescription(e.target.value); onDraftText?.(name, e.target.value); }} />
      </label>
      <div className="twin-android-relations">
        <label><Icon name="layers" size={21} /><span>Сфера</span><select aria-label="Сфера жизни" disabled={locked || !!task.goalId || !!scopeSphere} value={task.sphere} onChange={(e) => patch({ sphere: e.target.value })}>{Object.keys(state.spheres).map((id) => <option key={id} value={id}>{spheres.find((s) => s.id === id)?.name ?? id}</option>)}</select></label>
        <label><Icon name="home" size={21} /><span>Проект</span><select aria-label="Проект" disabled={locked} value={task.goalId ?? ""} onChange={(e) => patch({ goalId: e.target.value || null })}><option value="">Не выбран</option>{state.goals.filter(g => !scopeSphere || g.sphere === scopeSphere).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
        <label><Icon name="flag" size={21} /><span>Этап</span><select aria-label="Этап" disabled={locked || !c.goal} value={task.stageId ?? ""} onChange={(e) => patch({ stageId: e.target.value || null })}><option value="">Не выбран</option>{c.goal?.stages?.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select></label>
      </div>
    </div>
  );
  const primaryTab = tab === "Основные" ? "Главное" : tab === "Планирование" ? "Чек-листы" : tab === "Фокус" ? "Фокус" : tab === "Вложения" ? "Файлы" : tab === "Ещё" ? "Ещё" : "Ещё";
  const tabStyle = (...visibleTabs: readonly string[]) => visibleTabs.includes(tab) ? undefined : { display: "none" as const };
  const tabNavigation = (
    <nav className="twin-tabs" role="tablist" aria-label="Разделы задачи">
      {editorTabButtons.map((item, i) => (
        <button
          type="button"
          role="tab"
          aria-label={item.label}
          title={item.label}
          aria-selected={primaryTab === item.label}
          aria-controls="task-tab-panel"
          id={`task-tab-${i}`}
          key={item.label}
          style={{
            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
            width: "100%", minWidth: 0, minHeight: 48, padding: "8px 6px", gap: 2,
            ...(primaryTab === item.label ? { color: "#fff", background: "#0876d9", borderColor: "#8feaff" } : {}),
          }}
          onClick={(event) => {
            setTab(item.internal);
            if (item.label === "Ещё") setMenu(false);
            setCoverMenu(false);
            const nav = event.currentTarget.closest("nav");
            requestAnimationFrame(() => nav?.scrollIntoView({ block: "nearest", inline: "nearest" }));
          }}
        >
          <span aria-hidden="true" className="task-glass-icon">
            {inAndroidApp ? <img className="twin-task-tab-image" src={`${import.meta.env.BASE_URL}android-nav/${androidTabIcon[item.label]}`} alt="" /> : item.label === "Фокус" ? <svg viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="#52f2ff" strokeWidth="2" strokeDasharray="56 7" strokeLinecap="round" transform="rotate(-45 12 12)" />
              <path d="M5.5 9.5 9 12l3-6 3 6 3.5-2.5L17 16H7z" fill="#ffdb42" />
            </svg> : item.label === "Ещё" ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              {[3, 14].flatMap(x => [3, 14].map(y => <rect key={x*24+y} x={x} y={y} width="7" height="7" rx="2" />))}
            </svg> : <Icon name={item.icon} size={23} />}
          </span>
          <span className="twin-tab-label">{item.label}</span>
          {item.label === "Файлы" && attachments.length > 0 && <i>{attachments.length}</i>}
        </button>
      ))}
      {primaryTab === "Ещё" && (
        <div className="twin-extra-tabs" role="menu" aria-label="Дополнительные разделы задачи">
          {extraEditorTabs.map(([label, internal, icon]) => (
            <button type="button" role="menuitem" key={label} aria-label={label} onClick={() => internal === "Дублировать" ? duplicate() : internal === "Повторение" ? setTab("Основные") : setTab(internal)}>
              {inAndroidApp ? <img className="twin-more-icon" src={`${import.meta.env.BASE_URL}android-nav/${moreIcon[label]}`} alt="" /> : <Icon name={icon} size={20} />} {label}

            </button>
          ))}
        </div>
      )}
    </nav>
  );
  return (
    <div
      className="pyl-overlay twin-overlay"
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <section
        ref={dialog}
        tabIndex={-1}
        className={`twin${compact ? ' twin-basic' : ''} twin-android${!inAndroidApp ? ' twin-web-modern' : ''}`}
        data-mobile-tab={tab}
        role={draftMode ? undefined : "dialog"}
        aria-modal={draftMode ? undefined : true}
        aria-label={draftMode ? (submitLabel ?? "Создать задачу") : task.name}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            // Commit existing blur-saved fields before the editor can unmount.
            if (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement)
              document.activeElement.blur();
            if (preview) setPreview(undefined);
            else if (menu) setMenu(false);
            else if (coverMenu) setCoverMenu(false);
            else close();
          }
          if (e.key === "Tab") {
            const focusable = Array.from(
              e.currentTarget.querySelectorAll<HTMLElement>(
                'button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
              ),
            ).filter((el) => el.getClientRects().length > 0);
            const first = focusable[0],
              last = focusable.at(-1);
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last?.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        {isTaskReviewMode() && (
          <small className="twin-review-label">
            Проверочный режим · локальная игра, без данных аккаунта
          </small>
        )}
        <h2 className="twin-sr-title">{draftMode ? (submitLabel === "Сохранить задачу" ? "Изменить задачу" : submitLabel ?? "Создать задачу") : task.name}</h2>
        <div className="twin-toolbar">
          <div>
            <button aria-label="Назад" onClick={close}>
              <Icon name="arrowLeft" size={24} />
            </button>
            {inAndroidApp ? (
              <>
                <BrandLogo size={36} className="twin-brand-logo" />
                <div className="twin-brand-heading"><small aria-hidden="true">Play Your Life</small><strong>{editorHeading}</strong></div>
              </>
            ) : <strong>{editorHeading}</strong>}
          </div>
          <div>
            {!draftMode && <button
              className="twin-assistant-button"
              style={{ color: "#075bc8", background: "#edf5ff", border: "1px solid #b8d6ff", borderRadius: 10, padding: "8px 10px", fontWeight: 700, cursor: "pointer" }}
              aria-label="Помощник задачи"
              aria-pressed={assistantOpen}
              onClick={() => setAssistantOpen((open) => !open)}
            >
              <span aria-hidden="true">✦</span> Помощник
            </button>}
            <button
              aria-label="Избранное"
              aria-pressed={!!task.pinned}
              disabled={locked}
              onClick={() => patch({ pinned: !task.pinned })}
            >
              <Icon name="star" size={23} />
            </button>
            {onDuplicate && (
              <button aria-label="Дублировать" onClick={duplicate}>
                <Icon name="copy" size={21} />
              </button>
            )}
            <button disabled={draftMode} title={draftMode ? "Ссылка появится после сохранения" : undefined} aria-label="Копировать ссылку" onClick={copyLink}>
              <Icon name="link" size={21} />
            </button>
            <div className="twin-menu-wrap">
              <button
                aria-label="Дополнительное меню"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <Icon name="more" size={24} />
              </button>
              {menu && (
                <div className="twin-menu">
                  <button
                    onClick={() => {
                      setTab("История");
                      setMenu(false);
                    }}
                  >
                    История задачи
                  </button>
                 {!draftMode && <button onClick={template}>Экспорт шаблона</button>}
                  <button className="twin-mobile-action" disabled={locked} onClick={() => patch({ pinned: !task.pinned })}>{task.pinned ? 'Убрать из избранного' : 'В избранное'}</button>
                  <button className="twin-mobile-action" disabled={draftMode} onClick={copyLink}>Копировать ссылку</button>
                  {onAdvanced && <button className="twin-mobile-action" onClick={advanced}>Расширенные настройки</button>}
                  {onDelete && <button className="twin-mobile-action" onClick={remove}>Удалить</button>}
                  {onDuplicate && <button className="twin-mobile-action" onClick={duplicate}>Дублировать</button>}
                </div>
              )}
            </div>
            <button aria-label="Закрыть" onClick={close}>
              <Icon name="close" size={24} />
            </button>
          </div>
        </div>
        {pendingSync && <p className="score-note" role="status">На устройстве · ждёт отправки</p>}
        {tabNavigation}
        <header className="twin-head">
          {inAndroidApp && rewardBadge}
          <div className="twin-heading">
            {inAndroidApp ? (
              <>
                <div className="twin-android-title">
                  <span className="twin-name-caption">Название задачи</span>
                  {rewardBadge}
                  {titleFields}
                </div>
                {tab === "Основные" && androidMainBlock}
              </>
            ) : (
              <>
                <div className="twin-unified-web-title">{titleFields}</div>
                {tab === "Основные" && androidMainBlock}
              </>
            )}
            {(onNewProject || onNewStage) && <div className="twin-inline">
              {onNewProject && <button type="button" onClick={() => { const title = window.prompt('Название нового проекта'); if (title) { try { onNewProject(title); } catch (e) { notify((e as Error).message); } } }}>＋ Новый проект</button>}
              {onNewStage && <button type="button" onClick={() => { const title = window.prompt('Название нового этапа'); if (title) { try { onNewStage(title); } catch (e) { notify((e as Error).message); } } }}>＋ Новый этап</button>}
            </div>}
            <div className="twin-projects" style={{ display: "none" }}>
              <label>
                <Icon name="home" size={23} />
                <select
                  aria-label="Проект"
                  disabled={locked}
                  value={task.goalId ?? ""}
                  onChange={(e) => patch({ goalId: e.target.value || null })}
                >
                  <option value="">Проект: не выбран</option>
                  {state.goals.filter(g => !scopeSphere || g.sphere === scopeSphere).map((g) => (
                    <option key={g.id} value={g.id}>
                      Проект: {g.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <Icon name="flag" size={22} />
                <select
                  aria-label="Этап"
                  disabled={locked || !c.goal}
                  value={task.stageId ?? ""}
                  onChange={(e) => patch({ stageId: e.target.value || null })}
                >
                  <option value="">Этап: не выбран</option>
                  {c.goal?.stages?.map((s) => (
                    <option key={s.id} value={s.id}>
                      Этап: {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {compact && <label>Дата в плане <input type="date" aria-label="Дата задачи" value={task.dueAt?.slice(0, 10) ?? ''} onChange={event => patch({ dueAt: event.target.value || null })} /></label>}
          </div>
        </header>
        {draftMode && !!onDraftText && <button type="button" className="text-button twin-options" aria-expanded={!compact} onClick={() => setCompact(!compact)}>{compact ? 'Дополнительные поля' : 'Основные поля'}</button>}
        <div className="twin-info" style={tab !== "Основные" ? { display: "none" } : undefined}>
          <div className="twin-card twin-sphere">
            <span className="twin-symbol">
              <Icon name="layers" size={40} />
            </span>
            <span>
              Сфера
              <select
                aria-label="Сфера жизни"
                disabled={locked || !!task.goalId || !!scopeSphere}
                value={task.sphere}
                onChange={(e) => patch({ sphere: e.target.value })}
              >
                {Object.keys(state.spheres).map((id) => (
                  <option key={id} value={id}>
                    {spheres.find((s) => s.id === id)?.name ?? id}
                  </option>
                ))}
              </select>
              {!inAndroidApp && <button type="button" className="twin-sphere-toggle" aria-expanded={spherePicker} onClick={() => setSpherePicker(!spherePicker)}>Выбрать по иконке</button>}
            </span>
          </div>
          <div className="twin-card twin-goal">
            {forecast ? (
              <>
                <div>
                  <span className="twin-symbol">
                    <Icon name="goals" size={42} />
                  </span>
                  <span>
                    Прогресс цели
                    <strong>{Math.round(forecast.progress)}%</strong>
                    <progress max={100} value={forecast.progress} />
                  </span>
                </div>
                <div>
                  <span>
                    Вклад в цель{" "}
                    <button
                      disabled={locked}
                      aria-label="Настроить вес задачи"
                      onClick={() => {
                        const value = window.prompt(
                          "Вес задачи (больше 0, до 1000)",
                          String(task.weight ?? 1),
                        );
                        if (value !== null) patch({ weight: Number(value) });
                      }}
                    >
                      <Icon name="info" size={22} />
                    </button>
                  </span>
                  <strong>+{Math.round(forecast.share)}%</strong>
                  <small>
                    После выполнения: <b>{Math.round(forecast.after)}%</b>
                  </small>
                  {forecast.manual && (
                    <small>Прогресс цели меняется вручную</small>
                  )}
                </div>
              </>
            ) : (
              <p>
                ◎ Нет связанной цели
                <br />
                <small>Выберите проект, чтобы увидеть вклад</small>
              </p>
            )}
          </div>
          <label className="twin-card twin-status">
            <span className="twin-symbol">
              <Icon name="play" size={32} />
            </span>
            <span>
              Статус
              <select
                aria-label="Статус"
                value={task.done ? "completed" : workflow}
                onChange={(e) => {
                  if (e.target.value === "completed") onComplete?.(task);
                  else if (task.done) {
                    const selectedWorkflow = e.target.value as
                      "planned" | "doing" | "waiting";
                    onUndo?.(task);
                    onChange((current) => {
                      if (current.quests.find((q) => q.id === task.id)?.done)
                        return current;
                      try {
                        return updateTaskSettings(current, task.id, {
                          planning: {
                            ...current.quests.find((q) => q.id === task.id)
                              ?.planning,
                            workflow: selectedWorkflow,
                          },
                        });
                      } catch {
                        return current;
                      }
                    });
                  } else
                    patch({
                      planning: {
                        ...task.planning,
                        workflow: e.target.value as
                          "planned" | "doing" | "waiting",
                      },
                    });
                }}
              >
                <option value="planned">Запланирована</option>
                <option value="doing">В работе</option>
                <option value="waiting">На паузе</option>
                <option value="completed" disabled={!onComplete && !task.done}>
                  Выполнена
                </option>
              </select>
              {matchesTaskStatus(task, "overdue", today) && (
                  <small className="twin-overdue">Просрочена</small>
                )}
            </span>
          </label>
        </div>
        {!inAndroidApp && tab === "Основные" && spherePicker && sphereBlock}
        <section className="twin-parameters twin-card" style={inAndroidApp && tab !== "Описание" ? { display: "none" } : undefined}>
          <h3>Параметры задачи</h3>
          <div>
            <label
              className="twin-priority"
              data-priority={
                task.priority === "high" && task.planning?.urgent
                  ? "critical"
                  : (task.priority ?? "normal")
              }
            >
              <Icon name="flag" size={35} />
              <span>Приоритет</span>
              <select
                aria-label="Приоритет задачи"
                disabled={locked}
                value={
                  task.priority === "high" && task.planning?.urgent
                    ? "critical"
                    : (task.priority ?? "normal")
                }
                onChange={(e) =>
                  patch({
                    priority:
                      e.target.value === "critical"
                        ? "high"
                        : (e.target.value as Quest["priority"]),
                    planning: {
                      ...task.planning,
                      urgent: e.target.value === "critical",
                    },
                  })
                }
              >
                <option value="low">Низкий</option>
                <option value="normal">Средний</option>
                <option value="high">Высокий</option>
                <option value="critical">Критичный</option>
              </select>
            </label>
            <label>
              <Icon name="statistics" size={35} />
              <span>Сложность</span>
              <select
                aria-label="Сложность"
                aria-describedby={difficultyLockReason(task) ? "task-difficulty-lock" : undefined}
                disabled={!canChangeDifficulty(task) || locked}
                value={task.difficulty}
                onChange={(e) => patch({ difficulty: e.target.value })}
              >
                {Object.keys(difficulties).map((d) => (
                  <option key={d} value={d}>
                    {difficultyLabels[d] ?? d}
                  </option>
                ))}
              </select>
              {difficultyLockReason(task) && <small id="task-difficulty-lock" className="twin-field-hint">{difficultyLockReason(task)}</small>}
            </label>
            <label>
              <Icon name="calendar" size={35} />
              <span>Дедлайн (физический)</span>
              <TimeField pickerTitle="Физический дедлайн"
                aria-label="Физический дедлайн"
                type="datetime-local"
                disabled={locked}
                value={localValue(task.deadlineAt)}
                onValueChange={newTime => patch({ deadlineAt: newTime || null })}
              />
              <small>Крайний срок. В список «Сегодня» задачу ставит дата из плана.</small>
            </label>
            <label>
              <Icon name="layers" size={35} />
              <span>Оценка времени</span>
              <select
                aria-label="Оценка времени"
                disabled={locked}
                value={task.estimateMinutes ?? ""}
                onChange={(e) => {
                  if (e.target.value === "custom") {
                    const value = window.prompt(
                      "Оценка времени в минутах (1–43200)",
                      String(task.estimateMinutes ?? 60),
                    );
                    if (value !== null)
                      patch({ estimateMinutes: Number(value) });
                  } else
                    patch({
                      estimateMinutes: e.target.value
                        ? Number(e.target.value)
                        : null,
                    });
                }}
              >
                <option value="">Не задана</option>
                {[
                  ...new Set([
                    5,
                    15,
                    30,
                    45,
                    60,
                    90,
                    120,
                    180,
                    240,
                    360,
                    480,
                    ...(task.estimateMinutes ? [task.estimateMinutes] : []),
                  ]),
                ]
                  .sort((a, b) => a - b)
                  .map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes % 60 === 0
                        ? `${minutes / 60} ч`
                        : `${minutes} мин`}
                    </option>
                  ))}
                <option value="custom">Другое время…</option>
              </select>
            </label>
          </div>
        </section>
        {assistantOpen && !draftMode && (
          <aside className="twin-task-assistant" aria-label="Помощник задачи" style={{ margin: "0 16px 12px", padding: 14, border: "1px solid #b8d6ff", borderRadius: 16, background: "#f2f8ff" }}>
            <div className="twin-task-assistant-head" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <div><strong>Помощник задачи</strong><small>Открывается только по твоей кнопке</small></div>
              <button type="button" aria-label="Закрыть помощника" style={{ border: 0, background: "transparent", fontSize: 22, cursor: "pointer" }} onClick={() => setAssistantOpen(false)}>×</button>
            </div>
            <p style={{ margin: "10px 0", color: "#435876" }}>Выбери действие, чтобы быстро перейти к нужной части задачи.</p>
            <div className="twin-task-assistant-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button type="button" style={{ minHeight: 40, border: "1px solid #a9ccf4", borderRadius: 10, padding: "8px 12px", background: "#fff", color: "#075bc8", fontWeight: 700, cursor: "pointer" }} onClick={() => { setTab("Планирование"); setAssistantOpen(false); }}>Разбить на шаги</button>
              <button type="button" style={{ minHeight: 40, border: "1px solid #a9ccf4", borderRadius: 10, padding: "8px 12px", background: "#fff", color: "#075bc8", fontWeight: 700, cursor: "pointer" }} onClick={() => { setTab("Планирование"); setAssistantOpen(false); }}>Поставить срок</button>
              {onPractice && <button type="button" style={{ minHeight: 40, border: "1px solid #a9ccf4", borderRadius: 10, padding: "8px 12px", background: "#fff", color: "#075bc8", fontWeight: 700, cursor: "pointer" }} onClick={() => { setAssistantOpen(false); onPractice(task); }}>Запустить фокус</button>}
            </div>
          </aside>
        )}
        <div
          id="task-tab-panel"
          role="tabpanel"
          aria-labelledby={`task-tab-${editorTabButtons.findIndex(item => item.label === primaryTab)}`}
          className="twin-body"
          style={undefined}
        >
          {taskBodyTabs.includes(tab as typeof taskBodyTabs[number]) && (
            <div className="twin-plan-grid">
              <section className="twin-card twin-mobile-planning" style={tabStyle("Планирование")}>
                {unifiedLayout && <div className="twin-android-checklist-head">
                  <div><span className="twin-section-kicker">Чек-листы</span><strong>Основной список</strong></div>
                  <strong>{task.subtasks?.filter((s) => s.done).length ?? 0} из {task.subtasks?.length ?? 0} ({task.subtasks?.length ? Math.round((task.subtasks.filter((s) => s.done).length / task.subtasks.length) * 100) : 0}%)</strong>
                  <progress max={task.subtasks?.length || 1} value={task.subtasks?.filter((s) => s.done).length ?? 0} aria-label="Прогресс чек-листа" />
                </div>}
                <h3>
                  <Icon name="quests" size={24} /> {unifiedLayout ? "Пункты" : "Чек-лист"}{" "}

                  <i>
                    {task.subtasks?.filter((s) => s.done).length ?? 0}/
                    {task.subtasks?.length ?? 0}
                  </i>
                </h3>
                <ul className="twin-subs">
                  {(task.subtasks ?? []).map((item) => (
                    <li
                      key={item.id}
                      draggable={!locked}
                      onDragStart={() => {
                        dragId.current = item.id;
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const list = [...(task.subtasks ?? [])];
                        const from = list.findIndex(
                            (s) => s.id === dragId.current,
                          ),
                          to = list.findIndex((s) => s.id === item.id);
                        if (from < 0 || to < 0) return;
                        list.splice(to, 0, ...list.splice(from, 1));
                        patch({ subtasks: list });
                      }}
                    >
                      <input
                        aria-label={`Выполнить: ${item.title}`}
                        type="checkbox"
                        disabled={locked || draftMode}
                        checked={item.done}
                        onChange={() => {
                          if (draftMode) { patch({ subtasks: task.subtasks!.map(s => s.id === item.id ? { ...s, done: !s.done } : s) }); return; }
                          if (!item.done && task.subtasks!.every(s => s.id === item.id || s.done) && dirty) {
                            notify('Сначала сохраните название, описание и черновики. Затем отметьте последний пункт.'); return;
                          }
                          try { toggleTaskChecklist(state, task.id, item.id, !item.done); }
                          catch (e) { notify((e as Error).message); return; }
                          onChange(current => {
                            try { return toggleTaskChecklist(current, task.id, item.id, !item.done); }
                            catch (e) { queueMicrotask(() => notify((e as Error).message)); return current; }
                          });
                        }}
                      />
                      <input
                        aria-label="Текст пункта"
                        disabled={locked}
                        className={item.done ? "is-done" : ""}
                        key={item.title}
                        defaultValue={item.title}
                        maxLength={100}
                        onBlur={(e) =>
                          patch({
                            subtasks: task.subtasks!.map((s) =>
                              s.id === item.id
                                ? { ...s, title: e.target.value }
                                : s,
                            ),
                          })
                        }
                      />
                      <button
                        disabled={locked}
                        aria-label={`Переместить вверх: ${item.title}`}
                        onClick={() => {
                          const list = [...task.subtasks!],
                            i = list.findIndex((s) => s.id === item.id);
                          if (i > 0) {
                            [list[i - 1], list[i]] = [list[i], list[i - 1]];
                            patch({ subtasks: list });
                          }
                        }}
                      >
                        <Icon name="grip" size={19} />
                      </button>
                      <button
                        disabled={locked}
                        aria-label={`Удалить пункт: ${item.title}`}
                        onClick={() =>
                          patch({
                            subtasks: task.subtasks!.filter(
                              (s) => s.id !== item.id,
                            ),
                          })
                        }
                      >
                        <Icon name="close" size={24} />
                      </button>
                    </li>
                  ))}
                </ul>
                {!locked &&
                  (!addingSub ? (
                    <button
                      className="twin-add-sub"
                      onClick={() => setAddingSub(true)}
                    >
                      <Icon name="plus" size={23} /> Добавить пункт
                    </button>
                  ) : (
                    <form
                      className="twin-inline"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (
                          sub.trim() &&
                          patch({
                            subtasks: [
                              ...(task.subtasks ?? []),
                              {
                                id: crypto.randomUUID(),
                                title: sub.trim(),
                                done: false,
                              },
                            ],
                          })
                        ) {
                          setSub("");
                          setAddingSub(false);
                        }
                      }}
                    >
                      <input
                        aria-label="Новый пункт"
                        placeholder="Новый пункт"
                        autoFocus
                        value={sub}
                        maxLength={100}
                        onChange={(e) => setSub(e.target.value)}
                      />
                      <button disabled={!sub.trim()}>Добавить</button>
                      <button
                        type="button"
                        aria-label="Отменить добавление пункта"
                        onClick={() => {
                          setSub("");
                          setAddingSub(false);
                        }}
                      >
                        <Icon name="close" size={18} />
                      </button>
                    </form>
                  ))}
                <small className="twin-checklist-hint">Все пункты выполнены — задача завершена. Пункты не создают отдельных задач.{draftMode && " Отмечать пункты можно после сохранения."}</small>
              </section>
              <section className="twin-card twin-mobile-planning twin-time-card" style={tabStyle("Основные", "Планирование")}>
                <h3>
                  <Icon name="calendar" size={24} />
                  {unifiedLayout ? "Время выполнения" : "Сроки и повтор"}
                </h3>
                {unifiedLayout && <div className="twin-android-schedule-mode" role="group" aria-label="Режим времени выполнения">
                  <button type="button" aria-pressed={scheduleMode === "dayTime"} onClick={() => setScheduleMode("dayTime")}><Icon name="calendar" size={20} /> День и час</button>
                  <button type="button" aria-pressed={scheduleMode === "interval"} onClick={() => setScheduleMode("interval")}><Icon name="arrow" size={20} /> Промежуток</button>
                </div>}
                {!locked && <div className="quick-task-actions">
                  {([['Сегодня', today], ['Завтра', addDays(today, 1)], ['Через неделю', addDays(today, 7)], ['На выходных', addDays(today, (6 - weekdayOf(today) + 7) % 7)]] as const).map(([label, day]) => (
                    <button key={label} type="button" className="secondary-button" onClick={() => { const move = targetDay(task, day); if (move) patch(move); }}>{label}</button>
                  ))}
                  <button type="button" className="text-button" onClick={() => patch({ startsAt: null, dueAt: null })}>Без даты</button>
                </div>}
                <div className="twin-dates">
                  <label>
                    Дата начала
                    <DateField
                      label="Дата начала"
                      disabled={locked}
                      value={localValue(task.startsAt).slice(0, 10)}
                      onValueChange={(day) =>
                        patch({
                          startsAt: day
                            ? day +
                              (task.startsAt?.includes("T")
                                ? "T" + localValue(task.startsAt).slice(11)
                                : "")
                            : null,
                        })
                      }
                    />
                  </label>
                  <label>
                    Время начала
                    <TimeField pickerTitle="Время начала"
                      aria-label="Время начала"
                      disabled={locked}
                      type="time"
                      value={
                        task.startsAt?.includes("T")
                          ? localValue(task.startsAt).slice(11)
                          : ""
                      }
                      onValueChange={newTime =>
                        patch({
                          startsAt:
                            (localValue(task.startsAt).slice(0, 10) || today) +
                            (newTime ? "T" + newTime : ""),
                        })
                      }
                    />
                  </label>
                  <label>
                    Дата окончания
                    <DateField
                      label="Дата окончания"
                      disabled={locked}
                      value={localValue(task.dueAt).slice(0, 10)}
                      onValueChange={(day) =>
                        patch({
                          dueAt: day
                            ? day +
                              (task.dueAt?.includes("T")
                                ? "T" + localValue(task.dueAt).slice(11)
                                : "")
                            : null,
                        })
                      }
                    />
                  </label>
                  <label>
                    Время окончания
                    <TimeField pickerTitle="Время окончания"
                      aria-label="Время окончания"
                      disabled={locked}
                      type="time"
                      value={
                        task.dueAt?.includes("T")
                          ? localValue(task.dueAt).slice(11)
                          : ""
                      }
                      onValueChange={newTime =>
                        patch({
                          dueAt:
                            (localValue(task.dueAt).slice(0, 10) || today) +
                            (newTime ? "T" + newTime : ""),
                        })
                      }
                    />
                  </label>
                  <label>
                    <span className="twin-field-caption">
                      <Icon name="repeat" size={20} />
                      Повтор
                    </span>
                    <select
                      aria-label="Повтор"
                      disabled={locked}
                      value={task.repeat ?? ""}
                      onChange={(e) =>
                        patch({
                          repeat: (e.target.value || null) as
                            Quest["repeat"] | null,
                        })
                      }
                    >
                      {repeatLabels.map(([id, label]) => (
                        <option key={label} value={id ?? ""}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {unifiedLayout && <>
                    <label className="twin-android-deadline-field">
                      <span className="twin-field-caption"><Icon name="flag" size={20} /> Дедлайн</span>
                      <TimeField pickerTitle="Дедлайн" aria-label="Дедлайн задачи в плане" type="datetime-local" disabled={locked} value={localValue(task.deadlineAt ?? task.dueAt)} onValueChange={(value) => patch({ deadlineAt: value || null })} />
                    </label>
                    <label className="twin-android-duration-field">
                      <span className="twin-field-caption"><Icon name="timer" size={20} /> Длительность</span>
                      <output>{durationLabel}</output>
                    </label>
                  </>}
                </div>
                {task.repeat && <RepeatOptions task={task} disabled={locked} onChange={rule => patch({ repeatRule: rule })} />}
                {task.repeat && task.repeatParentId && (
                  <small className="task-repeat-note" role="status">
                    Дата меняется только у этого экземпляра. Следующий повтор останется по исходному графику.
                  </small>
                )}
                {!locked && alarmBase?.includes('T') && <div className="daily-length">
                  <small>Длительность от времени начала</small>
                  {[15, 30, 45, 60, 90].map(minutes => <button key={minutes} type="button" onClick={() => patch(current => withDuration(current, minutes))}>{minutes} мин</button>)}
                  {task.estimateMinutes && <button type="button" onClick={() => patch(current => withDuration(current, task.estimateMinutes!))}>По оценке · {task.estimateMinutes} мин</button>}
                </div>}
                <TaskCalendar task={task} disabled={locked} onDate={(field, value) => patch({ [field]: value })} />
                <fieldset className="twin-reminders"><legend>Напоминания</legend>
                  {[...new Set([0, 15, 60, 1440, ...offsets])].map(minutes => <button type="button" key={minutes} disabled={locked || (offsets.length >= 5 && !offsets.includes(minutes))}
                    aria-pressed={offsets.includes(minutes)}
                    onClick={() => patch(current => {
                      const selected = reminderPlan(current).offsets;
                      const reminders = selected.includes(minutes) ? selected.filter(n => n !== minutes) : [...selected, minutes];
                      return { details: { ...current.details, reminders } };
                    })}>
                    {minutes === 0 ? (atDueTime ? 'В момент окончания' : 'В момент начала') : minutes === 15 ? 'За 15 минут' : minutes === 60 ? 'За 1 час' : minutes === 1440 ? 'За 1 день' : 'За ' + minutes + ' мин'}</button>)}
                  <small aria-live="polite">{!alarmBase ? 'Укажи начало или срок задачи, чтобы получить напоминание.'
                    : !offsets.length ? 'Сигнал выключен. Выбери, когда напомнить.'
                    : !alarmBase.includes('T') ? 'Для даты без времени отсчёт идёт от 09:00.'
                    : details.reminders === undefined ? 'Сигнал в ' + localValue(alarmBase).slice(11) + ' включён автоматически. Нажми выбранную кнопку, чтобы отключить.'
                    : atDueTime ? 'Отсчёт от времени окончания.' : 'Отсчёт от времени начала.'} Настройки приложения не меняются.</small>
                  <TaskSignals task={task} disabled={locked} change={reminders => patch(current => {
                    const next = { ...current.details };
                    if (reminders === undefined) delete next.reminders;
                    else next.reminders = reminders;
                    return { details: next };
                  })} />
                  <AlarmSettings active={!!alarmBase && !!offsets.length && !locked} />
                </fieldset>
              </section>
              <section className="twin-card twin-mobile-place" style={tabStyle("Место")}>
                <h3>
                  <Icon name="location" size={24} />
                  Место выполнения
                </h3>
                <div className="twin-place">
                  <button
                    className="twin-place-picker"
                    aria-label="Настроить место выполнения"
                    aria-expanded={placeEditing}
                    aria-controls="task-place-editor"
                    title={details.address || "Указать название и адрес"}
                    onClick={() => setPlaceEditing(!placeEditing)}
                  >
                    <span>
                      {details.place ||
                        details.address ||
                        (Number.isFinite(details.latitude) &&
                        Number.isFinite(details.longitude)
                          ? `${details.latitude}, ${details.longitude}`
                          : "Указать место")}
                    </span>
                    <Icon name="chevronDown" size={19} />
                  </button>
                  {route ? (
                    <a
                      className="twin-map-button"
                      aria-label="Открыть место на карте"
                      href={`https://yandex.ru/maps/?text=${encodeURIComponent(details.address || `${details.latitude},${details.longitude}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Icon name="map" size={25} />
                    </a>
                  ) : (
                    <button
                      className="twin-map-button"
                      aria-label="Открыть место на карте"
                      disabled
                    >
                      <Icon name="map" size={25} />
                    </button>
                  )}
                  {route ? (
                    <a
                      aria-label="Маршрут в Яндекс Картах"
                      className="twin-route"
                      href={route}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Icon name="location" size={30} />
                      <span>
                        Маршрут<small>в Яндекс Картах</small>
                      </span>
                      <Icon name="external" size={18} />
                    </a>
                  ) : (
                    <button
                      className="twin-route"
                      aria-label="Маршрут в Яндекс Картах"
                      disabled
                    >
                      <Icon name="location" size={30} />
                      <span>
                        Маршрут<small>в Яндекс Картах</small>
                      </span>
                      <Icon name="external" size={18} />
                    </button>
                  )}
                </div>
                {route && <div className="twin-map-preview">
                  <button type="button" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>{showMap ? 'Скрыть карту' : 'Показать карту'}</button>
                  {showMap && <iframe title="Место выполнения на Яндекс Картах" loading="lazy" referrerPolicy="no-referrer"
                    src={Number.isFinite(details.latitude) && Number.isFinite(details.longitude)
                      ? `https://yandex.ru/map-widget/v1/?ll=${details.longitude}%2C${details.latitude}&z=16&pt=${details.longitude}%2C${details.latitude}%2Cpm2blm`
                      : `https://yandex.ru/map-widget/v1/?mode=search&text=${encodeURIComponent(details.address ?? '')}`} />}
                </div>}
                {placeEditing && (
                  <div id="task-place-editor" className="twin-place-editor">
                    <label>
                      Название места
                      <input
                        aria-label="Название места"
                        disabled={locked}
                        key={details.place ?? "place"}
                        defaultValue={details.place ?? ""}
                        maxLength={200}
                        onBlur={(e) => updateDetails({ place: e.target.value })}
                      />
                    </label>
                    <label>
                      Адрес
                      <input
                        aria-label="Адрес"
                        disabled={locked}
                        key={details.address ?? "address"}
                        defaultValue={details.address ?? ""}
                        maxLength={500}
                        onBlur={(e) =>
                          updateDetails({
                            address: e.target.value,
                            latitude: undefined,
                            longitude: undefined,
                          })
                        }
                      />
                    </label>
                    <label>
                      Широта
                      <input
                        aria-label="Широта"
                        type="number"
                        min={-90}
                        max={90}
                        step="any"
                        disabled={locked}
                        key={details.latitude ?? "latitude"}
                        defaultValue={details.latitude ?? ""}
                        onBlur={(e) =>
                          updateDetails({
                            latitude: e.target.value
                              ? Number(e.target.value)
                              : undefined,
                          })
                        }
                      />
                    </label>
                    <label>
                      Долгота
                      <input
                        aria-label="Долгота"
                        type="number"
                        min={-180}
                        max={180}
                        step="any"
                        disabled={locked}
                        key={details.longitude ?? "longitude"}
                        defaultValue={details.longitude ?? ""}
                        onBlur={(e) =>
                          updateDetails({
                            longitude: e.target.value
                              ? Number(e.target.value)
                              : undefined,
                          })
                        }
                      />
                    </label>
                    <button onClick={() => setPlaceEditing(false)}>
                      Готово
                    </button>
                  </div>
                )}
              </section>
              <section className="twin-card twin-mobile-tags" style={tabStyle("Теги")}>
                <h3>
                  <Icon name="tag" size={24} />
                  Теги
                </h3>
                <div className="twin-tags">
                  {(details.tags ?? []).map((t) => (
                    <span key={t}>
                      {t}
                      <button
                        disabled={locked}
                        aria-label={`Удалить тег ${t}`}
                        onClick={() =>
                          updateDetails({
                            tags: details.tags!.filter((x) => x !== t),
                          })
                        }
                      >
                        <Icon name="close" size={24} />
                      </button>
                    </span>
                  ))}
                  {!locked && !addingTag && (
                    <button
                      className="twin-tag-add"
                      aria-label="Добавить тег"
                      onClick={() => setAddingTag(true)}
                    >
                      <Icon name="plus" size={27} />
                    </button>
                  )}
                  {!(details.tags ?? []).length && !addingTag && (
                    <small>Тегов пока нет</small>
                  )}
                </div>
                {!locked && addingTag && (
                  <form
                    className="twin-inline"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addTag();
                    }}
                  >
                    <input
                      aria-label="Новый тег"
                      list="task-existing-tags"
                      placeholder="Добавить тег"
                      autoFocus
                      value={tag}
                      maxLength={50}
                      onChange={(e) => setTag(e.target.value)}
                    />
                    <datalist id="task-existing-tags">
                      {[
                        ...new Set(
                          state.quests.flatMap((q) => q.details?.tags ?? []),
                        ),
                      ].map((t) => (
                        <option key={t} value={t} />
                      ))}
                    </datalist>
                    <button aria-label="Добавить тег" disabled={!tag.trim()}>
                      <Icon name="check" size={20} />
                    </button>
                    <button
                      type="button"
                      aria-label="Отменить добавление тега"
                      onClick={() => {
                        setTag("");
                        setAddingTag(false);
                      }}
                    >
                      <Icon name="close" size={18} />
                    </button>
                  </form>
                )}
              </section>
              <section className="twin-card twin-motivation twin-mobile-motivation" style={tabStyle("Основные")}>
                <span className="twin-heart" aria-hidden="true">♡</span>
                <div><h3>Зачем мне эта задача</h3>
                  {motivationEditing ? <textarea autoFocus aria-label="Зачем мне эта задача" disabled={locked}
                    defaultValue={details.motivation ?? ''} maxLength={2000} rows={3}
                    onBlur={e => { if (updateDetails({ motivation: e.target.value.trim() })) setMotivationEditing(false); }} />
                    : <p>{details.motivation || 'Добавьте свою причину — она поможет двигаться.'}</p>}
                </div><button type="button" disabled={locked} aria-label="Изменить причину задачи" onClick={() => setMotivationEditing(true)}><Icon name="pencil" size={22} /></button>
              </section>
              <div className="twin-mobile-people" style={tabStyle("Участники")}><TaskPeople details={details} locked={locked || busy} onUpdate={updateDetails} notify={notify} /></div>
              <section className="twin-card twin-mobile-links" style={tabStyle("Участники", "Связи")}><h3><Icon name="link" size={23} /> Ссылки и материалы</h3>
                {attachments.filter(a => a.type !== 'photo').map(a => isRef(a.url, a.id) ? <div key={a.id}>{a.name}<FileAction id={a.id} name={a.name} /></div> : <p key={a.id}><a href={a.url} download={a.url.startsWith("data:") ? a.name : undefined} target="_blank" rel="noopener noreferrer">{a.name}{a.url.startsWith("data:") ? " · Скачать" : " ↗"}</a></p>)}
                <button type="button" disabled={locked} onClick={addLink}>＋ Добавить ссылку</button>
              </section>
          {tab === "Награда" && !draftMode && (
            <section className="twin-card twin-extra-panel">
              <h3><Icon name="trophy" size={23} /> Награда</h3>
              <label>Лайфкоины
                <input aria-label="Лайфкоины за задачу" type="number" min={0} max={100} step={1} value={task.rewardCoins ?? 0}
                  disabled={!!task.rewardLocked || (task.currentValue ?? 0) > 0 || locked}
                  onChange={(event) => {
                    const value = event.target.valueAsNumber;
                    onChange((current) => ({ ...current, quests: current.quests.map((quest) => quest.id === taskId ? { ...quest, rewardCoins: Number.isFinite(value) ? value : 0 } : quest) }));
                  }}
                />
              </label>
              <label>Дополнительная награда
                <select aria-label="Виртуальная награда" value={task.virtualRewardId ?? ''} disabled={!!task.rewardLocked || (task.currentValue ?? 0) > 0 || locked}
                  onChange={(event) => {
                    const value = event.target.value;
                    onChange((current) => ({ ...current, quests: current.quests.map((quest) => quest.id === taskId ? { ...quest, virtualRewardId: value || undefined } : quest) }));
                  }}
                >
                  <option value="">Без предмета</option>
                  {virtualRewards.map((reward) => <option key={reward.id} value={reward.id}>{reward.name}</option>)}
                </select>
              </label>
              <p className="twin-save-hint">Награда блокируется после первого прогресса задачи.</p>
            </section>
          )}
              {draftMode && <section className="twin-card twin-mobile-reward" style={tabStyle("Награда")}><h3>Награда и метка</h3>
                {task.goalId && <label className="twin-required"><input type="checkbox" checked={task.required !== false}
                  onChange={e => { const required = e.target.checked; onChange(current => ({ ...current, quests: current.quests.map(q => q.id === taskId ? { ...q, required } : q) })); }} />Обязательная задача проекта</label>}
                <label>Лайфкоины<input aria-label="Лайфкоины за задачу" type="number" min={0} max={100} step={1} value={task.rewardCoins ?? 0}
                  disabled={!!task.rewardLocked || (task.currentValue ?? 0) > 0} onChange={e => {
                    const value = e.target.valueAsNumber;
                    onChange(current => ({ ...current, quests: current.quests.map(q => q.id === taskId ? { ...q, rewardCoins: value } : q) }));
                  }} /></label>
                <label>Дополнительная награда<select aria-label="Виртуальная награда" value={task.virtualRewardId ?? ''} disabled={!!task.rewardLocked || (task.currentValue ?? 0) > 0}
                  onChange={e => { const value = e.target.value; onChange(current => ({ ...current, quests: current.quests.map(q => q.id === taskId ? { ...q, virtualRewardId: value || undefined } : q) })); }}>
                  <option value="">Без предмета</option>{virtualRewards.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select></label>
                <label>Метка<select aria-label="Метка задачи" value={task.labelId ?? ''} onChange={e => {
                  const value = e.target.value; onChange(current => ({ ...current, quests: current.quests.map(q => q.id === taskId ? { ...q, labelId: value || undefined } : q) }));
                }}><option value="">Без метки</option>{draftLabels?.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
                <button type="button" onClick={() => {
                  const name = window.prompt('Название новой метки')?.trim();
                  if (!name) return;
                  if (name.length > TASK_LABEL_NAME_LIMIT || (draftLabels?.length ?? 0) >= TASK_LABEL_LIMIT) { notify('Метка — до 40 символов, не более 50 меток.'); return; }
                  const existing = draftLabels?.find(l => l.name.toLocaleLowerCase() === name.toLocaleLowerCase());
                  const label = existing ?? { id: crypto.randomUUID(), name };
                  if (!validTaskLabels([...(draftLabels ?? []), ...(existing ? [] : [label])])) { notify('Проверь название метки.'); return; }
                  if (!existing) onDraftLabels?.([...(draftLabels ?? []), label]);
                  onChange(current => ({ ...current, quests: current.quests.map(q => q.id === taskId ? { ...q, labelId: label.id } : q) }));
                }}>＋ Создать метку</button>
              </section>}
              {!draftMode && <div className="twin-mobile-focus" style={tabStyle("Фокус")}><Suspense fallback={<p>Загрузка фокуса…</p>}>
                <FocusSection
                  state={state}
                  task={task}
                  onChange={onChange}
                  notify={notify}
                  onOpenTask={(id) => {
                    if (onOpenRelated) onOpenRelated(id);
                    else location.hash = taskRoute(id);
                  }}
                />
              </Suspense></div>}
              {draftMode && <section className="twin-card twin-mobile-focus" style={tabStyle("Фокус")}><h3>Фокус</h3><p>Таймер доступен после сохранения задачи.</p></section>}

            </div>
          )}
          {tab === "Описание" && (
            <section className="twin-card">
              <h3>Описание</h3>
              <textarea
                aria-label="Описание задачи"
                rows={8}
                maxLength={2000}
                value={description}
                disabled={locked}
                placeholder="Добавьте описание. Ссылки и изображения: Markdown."
                onChange={(e) => { setDescription(e.target.value); onDraftText?.(name, e.target.value); }}
              />
              <h3>Предпросмотр</h3>
              {description ? (
                <TaskDescription value={description} />
              ) : (
                <p className="twin-empty">Описания пока нет</p>
              )}
            </section>
          )}
          {tab === "Вложения" && (
            <section className="twin-card">
              {unifiedLayout && <>
                <div className="twin-android-files-heading"><img src={`${import.meta.env.BASE_URL}android-nav/projects.svg`} alt="" /><div><h3>Файлы</h3><p>Материалы и вложения по задаче</p></div></div>
                <div className="twin-android-files-cover"><div>{coverBlock}</div><button type="button" onClick={() => setCoverMenu(!coverMenu)}><Icon name="attachment" size={19} /> Сменить обложку</button></div>
              </>}
              <div className="twin-inline">
                {["Все", "Фото", "Файлы", "Ссылки"].map((f) => (
                  <button
                    key={f}
                    aria-pressed={filter === f}
                    onClick={() => setFilter(f)}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="twin-attachments">
                {attachments
                  .filter(
                    (a) =>
                      filter === "Все" ||
                      a.type ===
                        (
                          {
                            Фото: "photo",
                            Файлы: "file",
                            Ссылки: "link",
                          } as Record<string, string>
                        )[filter],
                  )
                  .map((a) => (
                    <article key={a.id}>
                      {a.type === "photo" && (
                        <button
                          aria-label={`Просмотреть ${a.name}`}
                          onClick={() => setPreview(a.url)}
                        >
                          <FileImage url={a.url} alt={a.name} />
                        </button>
                      )}
                      <strong>{a.name}</strong>
                      <small>
                        {a.type === "photo"
                          ? "Фото · сохранённая копия"
                          : a.type === "file" ? "Файл" : "Ссылка"}
                        {a.size !== undefined
                          ? ` · ${Math.ceil(a.size / 1024)} КБ`
                          : ""}
                      </small>
                      {isRef(a.url, a.id) && <FileAction id={a.id} name={a.name} />}
                      {a.type !== "photo" && !isRef(a.url, a.id) && (
                        <a
                          href={a.url}
                          download={a.url.startsWith("data:") ? a.name : undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {a.url.startsWith("data:") ? "Скачать" : "Открыть ↗"}
                        </a>
                      )}
                      {a.type === "photo" && (
                        <>
                          {!isRef(a.url, a.id) && <a href={a.url} download={a.name}>Скачать</a>}
                          <button
                            disabled={locked}
                            onClick={() => chooseCover(a.url)}
                          >
                            Сделать обложкой
                          </button>
                        </>
                      )}
                      <button
                        disabled={locked}
                        onClick={() => {
                          if (window.confirm("Удалить вложение?"))
                            updateDetails({
                              attachments: attachments.filter(
                                (x) => x.id !== a.id,
                              ),
                            });
                        }}
                      >
                        Удалить
                      </button>
                    </article>
                  ))}
              </div>
              {!attachments.length && (
                <p className="twin-empty">Вложений пока нет</p>
              )}
              <div className="twin-inline">
                <button
                  disabled={locked || busy || attachments.length >= 10}
                  onClick={() => photoInput.current?.click()}
                >
                  {busy ? "Подготовка…" : "＋ Добавить фото"}
                </button>
                <button disabled={locked || busy || attachments.length >= 10} onClick={() => fileInput.current?.click()}>＋ Добавить файл</button>
                <input hidden ref={fileInput} type="file" aria-label="Прикрепить файл" onChange={e => { void upload(e.target.files?.[0], false, false); e.target.value = ''; }} />
                <button
                  disabled={locked || attachments.length >= 10}
                  onClick={addLink}
                >
                  ＋ Добавить ссылку
                </button>
              </div>
              <input
                hidden
                ref={photoInput}
                aria-label="Добавить фото"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  void upload(e.target.files?.[0], false);
                  e.target.value = "";
                }}
              />
              <small>
                До 10 вложений. Файлы до 20 МБ, фотографии до 5 МБ. Статус загрузки доступен в профиле.
              </small>
            </section>
          )}
          {tab === "Заметки" && (
            <section className="twin-card">
              <h3>Заметки</h3>
              {(details.notes ?? []).map((n) => (
                <article className="twin-note" key={n.id}>
                  <p>{n.text}</p>
                  <small>{new Date(n.updatedAt).toLocaleString("ru-RU")}</small>
                  <div>
                    <button
                      disabled={locked}
                      onClick={() => {
                        setNote(n.text);
                        setEditingNote(n.id);
                      }}
                    >
                      Редактировать
                    </button>
                    <button
                      disabled={locked}
                      onClick={() =>
                        updateDetails({
                          notes: details.notes!.filter((x) => x.id !== n.id),
                        })
                      }
                    >
                      Удалить
                    </button>
                  </div>
                </article>
              ))}
              {!details.notes?.length && (
                <p className="twin-empty">Заметок пока нет</p>
              )}
              {!locked && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const n = {
                      id: editingNote ?? crypto.randomUUID(),
                      text: note.trim(),
                      updatedAt: new Date().toISOString(),
                    };
                    if (
                      updateDetails({
                        notes: editingNote
                          ? details.notes!.map((x) =>
                              x.id === editingNote ? n : x,
                            )
                          : [...(details.notes ?? []), n],
                      })
                    ) {
                      setNote("");
                      setEditingNote(undefined);
                    }
                  }}
                >
                  <textarea
                    aria-label="Текст заметки"
                    rows={3}
                    maxLength={2000}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <button disabled={!note.trim()}>
                    {editingNote ? "Сохранить заметку" : "Добавить заметку"}
                  </button>
                </form>
              )}
            </section>
          )}
          {tab === "История" && (
            <section className="twin-card">
              <h3>История задачи</h3>
              {task.createdAt && (
                <p>
                  Создана: {new Date(task.createdAt).toLocaleString("ru-RU")}
                </p>
              )}
              {events.length ? (
                <ol className="twin-history">
                  {events.map((e) => (
                    <li key={e.id}>
                      <time>{new Date(e.date).toLocaleString("ru-RU")}</time>
                      <span>{e.title}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="twin-empty">Событий пока нет</p>
              )}
            </section>
          )}
          {tab === "Комментарии" && (
            <section className="twin-card twin-extra-panel">
              <h3><Icon name="chat" size={23} /> Комментарии</h3>
              <div className="twin-comment-list">
                {(details.comments ?? []).map((item) => <article key={item.id}><p>{item.text}</p><small>{new Date(item.updatedAt).toLocaleString("ru-RU")}</small></article>)}
                {!details.comments?.length && <p className="twin-empty">Комментариев пока нет</p>}
              </div>
              {!locked && <div className="twin-inline"><textarea aria-label="Новый комментарий" rows={3} value={comment} placeholder="Добавьте комментарий" onChange={(e) => setComment(e.target.value)} /><button type="button" disabled={!comment.trim()} onClick={addComment}>Добавить</button></div>}
            </section>
          )}
          {tab === "Связи" && (
            <section className="twin-card twin-extra-panel">
              <h3><Icon name="link" size={23} /> Связи</h3>
              <div className="twin-relations">
                <div className="twin-relation-row"><Icon name="home" size={20} /><span>Сфера</span><b>{spheres.find((sphere) => sphere.id === task.sphere)?.name ?? "Не указана"}</b></div>
                {task.goalId && (
                  <div className="twin-relation-row"><Icon name="goals" size={20} /><span>Проект</span><b>{state.goals.find((goal) => goal.id === task.goalId)?.name ?? "Не найден"}</b></div>
                )}
                {task.stageId && (
                  <div className="twin-relation-row"><Icon name="layers" size={20} /><span>Этап</span><b>{state.goals.find((goal) => goal.id === task.goalId)?.stages?.find((stage) => stage.id === task.stageId)?.name ?? "Не найден"}</b></div>
                )}
                {task.subtasks?.length ? <div className="twin-relation-row"><Icon name="quests" size={20} /><span>Чек-листы</span><b>{task.subtasks.length}</b></div> : null}
                {details.participants?.length ? <div className="twin-relation-row"><Icon name="profile" size={20} /><span>Люди</span><b>{details.participants.length}</b></div> : null}
                {attachments.length ? <div className="twin-relation-row"><Icon name="attachment" size={20} /><span>Файлы и ссылки</span><b>{attachments.length}</b></div> : null}
                {dependencyBlockers(state.quests, task).filter((blocker) => !blocker.missing).map((blocker) => (
                  <a className="twin-relation-link" key={blocker.id} href={`#${taskRoute(blocker.id).replace(/^#/, "")}`} onClick={(event) => { if (onOpenRelated) { event.preventDefault(); onOpenRelated(blocker.id); } }}>
                    Сначала выполнить «{blocker.name}»
                  </a>
                ))}
                {!task.goalId && !task.stageId && !task.subtasks?.length && !details.participants?.length && !attachments.length && !dependencyBlockers(state.quests, task).some((blocker) => !blocker.missing) && (
                  <p className="twin-empty">Связей пока нет</p>
                )}
              </div>
            </section>
          )}
          {tab === "Пользовательские поля" && (
            <section className="twin-card twin-extra-panel">
              <h3><Icon name="settings" size={23} /> Пользовательские поля</h3>
              <div className="twin-custom-fields">
                {(details.customFields ?? []).map((field) => <label key={field.id}><span>{field.key}</span><input value={field.value} disabled={locked} onChange={(e) => updateDetails({ customFields: (details.customFields ?? []).map((item) => item.id === field.id ? { ...item, value: e.target.value } : item) })} /></label>)}
                {!details.customFields?.length && <p className="twin-empty">Пользовательских полей пока нет</p>}
              </div>
              {!locked && <div className="twin-inline"><input aria-label="Название пользовательского поля" placeholder="Название поля" value={customFieldKey} onChange={(e) => setCustomFieldKey(e.target.value)} /><input aria-label="Значение пользовательского поля" placeholder="Значение" value={customFieldValue} onChange={(e) => setCustomFieldValue(e.target.value)} /><button type="button" disabled={!customFieldKey.trim()} onClick={addCustomField}>Добавить</button></div>}
            </section>
          )}
          {tab === "Архив" && (
            <section className="twin-card twin-extra-panel">
              <h3><Icon name="archive" size={23} /> Архив</h3>
              <p>{task.planning?.archivedAt ? "Задача находится в архиве." : "Архивирование убирает задачу из активных списков и сохраняет её данные."}</p>
              {!task.planning?.archivedAt && <button type="button" disabled={locked} onClick={() => { patch({ planning: { ...task.planning, archivedAt: new Date().toISOString() } }); notify("Задача перемещена в архив"); }}>Переместить в архив</button>}
            </section>
          )}
        </div>
        {notice && <p className="twin-notice" role="status">{notice}</p>}
        <footer className="twin-foot">
          {onAdvanced && (
            <button
              className="twin-settings"
              aria-label="Расширенные настройки"
              onClick={advanced}
            >
              <Icon name="settings" size={24} /> Расширенные настройки
            </button>
          )}
          {onDelete && (
            <button className="twin-delete" onClick={remove}>
              <Icon name="trash" size={24} /> Удалить
            </button>
          )}
          {onDuplicate && (
            <button onClick={duplicate}>
              <Icon name="copy" size={23} /> Дублировать
            </button>
          )}
          {!draftMode && <button onClick={template}>
            <Icon name="bookmark" size={23} /> Сохранить как шаблон
          </button>}
          {draftMode && <button className="twin-cancel" disabled={busy} onClick={close}>Отмена</button>}
          <button className={draftMode ? 'twin-save twin-complete' : 'twin-save'} disabled={busy} onClick={() => void save()}>
            {busy ? 'Сохранение…' : (submitLabel ?? 'Сохранить')}
          </button>
          {task.done && onUndo && (
            <button className="twin-secondary-action" onClick={() => onUndo(task)}>Вернуть в работу</button>
          )}
          {task.done && onPractice && (
            <button className="twin-secondary-action" onClick={() => onPractice(task)}>Практиковать снова</button>
          )}
          {!task.done && onProgress && (task.targetValue ?? 1) > 1 && (
            <button className="twin-secondary-action" onClick={() => onProgress(task)}>Продолжить</button>
          )}
          {!task.done && onComplete && (
            <button
              className="twin-complete"
              disabled={busy || dirty}
              title={
                dirty
                  ? "Сначала сохраните текст и добавьте черновики пунктов, тегов и заметок"
                  : undefined
              }
              onClick={() => onComplete(task)}
            >
              <Icon name="check" size={26} /> Выполнить
            </button>
          )}
        </footer>
        {!task.done && !draftMode && <div className="twin-save-hint">
          {dependencyBlockers(state.quests, task).filter(blocker => !blocker.missing).map(blocker => (
            <a key={blocker.id} href={`#${taskRoute(blocker.id).replace(/^#/, '')}`} onClick={onOpenRelated ? event => { event.preventDefault(); onOpenRelated(blocker.id); } : undefined}>Сначала выполнить «{blocker.name}»</a>
          ))}
          {task.goalId && task.stageId && state.goals.some(goal => goal.id === task.goalId && goal.stages?.some(stage => stage.id === task.stageId && stage.status !== 'active')) && (
                    <a href={`#${goalRoute(task.goalId, task.stageId)}`}>Проверить этап задачи</a>
          )}
        </div>}
        <small className="twin-save-hint">
          {draftMode ? 'Задача будет добавлена только после подтверждения.' : 'Параметры сохраняются сразу. Название и описание — кнопкой «Сохранить».'}
        </small>
        {preview && (
          <div
            className="twin-preview"
            role="dialog"
            aria-label="Просмотр изображения"
            onClick={() => setPreview(undefined)}
          >
            <button
              aria-label="Закрыть изображение"
              onClick={() => setPreview(undefined)}
            >
              <Icon name="close" size={24} />
            </button>
            <FileImage url={preview} alt="Изображение задачи" />
          </div>
        )}
      </section>
    </div>
  );
}

export default function TaskWindow(
  props: Parameters<typeof TaskWindowContent>[0],
) {
  return <TaskWindowContent key={props.taskId} {...props} />;
}
