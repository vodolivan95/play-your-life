import { useEffect, useRef, useState } from "react";
import { dateKey } from "../game";
import {
  manualFocusVersion,
  removeManualFocus,
  saveManualFocus,
} from "../manualFocus";
import type { Dispatch, SetStateAction } from "react";
import type { GameState, Quest } from "../game";
import {
  discardFocus,
  extendFocus,
  finishFocus,
  FOCUS_CUSTOM_MINUTES,
  FOCUS_EXTENSIONS,
  dayFocus,
  focusModeLabel,
  focusModeName,
  focusSnapshot,
  formatClock,
  formatFocus,
  pauseFocus,
  resumeFocus,
  startFocus,
  startStopwatch,
  taskFocusHistory,
  taskFocusSeconds,
} from "../focusSessions";
import { FOCUS_FIRST_ACTION_MAX, FOCUS_RESULT_MAX } from "../planningData";
import { useNow } from "../useNow";
import Icon from "./Icon";
import BrandLogo from "./BrandLogo";

import "./FocusSection.css";

type Way = "timer" | "stopwatch";
const statusText = {
  active: "Идёт",
  paused: "На паузе",
  expired: "Время вышло",
} as const;

/**
 * Блок «Фокус» в окне задачи (ТЗ «Этап 4.1», разделы 3 и 5): суммарное время и история сессий
 * задачи, запуск таймера или секундомера, управление текущей сессией. Таймер и секундомер —
 * два способа работы; время обоих сохраняется одной и той же записью (src/focusSessions.ts).
 */
export default function FocusSection({
  state,
  task,
  onChange,
  notify,
  onOpenTask, draft, onReturn,
}: {
  state: GameState;
  task: Quest;
  onChange: Dispatch<SetStateAction<GameState>>;
  notify: (text: string) => void;
  draft?: boolean;
  onReturn?: () => void;
  onOpenTask?: (id: string) => void;
}) {
  const session = state.focusSession;
  const mine = session?.taskId === task.id;
  const [rest, setRest] = useState(false);
  const [breakEnd, setBreakEnd] = useState<number>();
  const [paused, setPaused] = useState<number>();
  const [customOpen, setCustomOpen] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);
  const now = useNow(!!session || !!breakEnd);
  const snap = session ? focusSnapshot(session, now) : undefined;
  const [way, setWay] = useState<Way>("timer");
  const [minutes, setMinutes] = useState(25);
  const [custom, setCustom] = useState("");
  const [firstAction, setFirstAction] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [result, setResult] = useState("");
  const [extra, setExtra] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const total = taskFocusSeconds(state, task.id);
  const records = taskFocusHistory(state, task.id);
  const history = historyOpen ? records : records.slice(0, 3);
  const manualSeconds = records
    .filter((r) => r.mode === "manual")
    .reduce((sum, r) => sum + r.seconds, 0);
  const [manual, setManual] = useState<{
    id: string;
    hours: string;
    minutes: string;
    day: string;
    comment: string;
    editing?: boolean;
    expected?: string;
  }>();
  const manualDialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const manualOpen = !!manual;
  useEffect(() => {
    if (manualOpen) manualDialog.current?.showModal();
  }, [manualOpen]);
  function openManual(id?: string) {
    const event = id ? state.events.find((e) => e.id === id) : undefined;
    const value = event?.planningChange;
    const minutes = value?.type === "time" ? value.minutes : 0;
    submitting.current = false;
    setManual({
      id: id ?? crypto.randomUUID(),
      hours: String(Math.floor(minutes / 60)),
      minutes: String(minutes % 60),
      day: event ? dateKey(new Date(event.date)) : dateKey(new Date()),
      comment: value?.type === "time" ? (value.comment ?? "") : "",
      ...(event ? { editing: true, expected: manualFocusVersion(event) } : {}),
    });
  }
  function saveManual() {
    if (!manual || submitting.current) return;
    const hours = Number(manual.hours),
      minutes = Number(manual.minutes);
    if (
      !Number.isInteger(hours) ||
      hours < 0 ||
      hours > 24 ||
      !Number.isInteger(minutes) ||
      minutes < 0 ||
      minutes > 59
    ) {
      notify("Проверьте часы и минуты.");
      return;
    }
    submitting.current = true;
    const at = new Date(),
      auditId = crypto.randomUUID();
    if (
      run((s) =>
        saveManualFocus(
          s,
          { ...manual, taskId: task.id, minutes: hours * 60 + minutes },
          at,
          auditId,
        ),
      )
    ) {
      setManual(undefined);
      notify("Время сохранено и учтено в факте задачи.");
    } else submitting.current = false;
  }
  const chosen = custom ? Number(custom) : minutes;
  const chosenValid =
    Number.isInteger(chosen) &&
    chosen >= FOCUS_CUSTOM_MINUTES.min &&
    chosen <= FOCUS_CUSTOM_MINUTES.max;
  const otherTask =
    session && !mine
      ? state.quests.find((q) => q.id === session.taskId)
      : undefined;
  const today = dayFocus(state, dateKey(now));
  const todayProgress = Math.min(100, Math.floor(today.totalSeconds / 72));
  const cycle = today.sessions % 4 + 1;
  const breakLength = today.sessions && cycle === 1 ? 900 : 300;
  const remaining = breakEnd ? Math.max(0, Math.ceil((breakEnd - now.getTime()) / 1000)) : paused ?? breakLength;
  const stopwatch = snap ? snap.stopwatch : way === "stopwatch";
  const seconds = snap ? (stopwatch ? snap.focusedSeconds : snap.remainingSeconds)
    : rest ? remaining : stopwatch ? 0 : (chosenValid ? chosen : 25) * 60;
  const ratio = snap ? (stopwatch ? seconds % 60 / 60 : snap.focusedSeconds / snap.plannedSeconds)
    : rest ? 1 - remaining / breakLength : 0;
  function resetBreak() {
    setRest(false);
    setBreakEnd(undefined);
    setPaused(undefined);
  }
  function showHistory() {
    setHistoryOpen(true);
    historyRef.current?.scrollIntoView({ block: "center" });
  }
  const androidDial = (
    <div className="focus-android-dial" aria-label="Таймер фокуса">
      <svg viewBox="0 0 300 300" aria-hidden="true">
        <circle cx="150" cy="150" r="140" fill="none" className="focus-android-dial-outer" />
        <circle cx="150" cy="150" r="133" fill="none" className="focus-android-dial-inner" />
        <circle cx="150" cy="150" r="133" fill="none" className="focus-android-dial-progress" pathLength="100" strokeDasharray={`${Math.max(0, Math.min(1, ratio)) * 100} 100`} transform="rotate(-90 150 150)" />
      </svg>
      <div className="focus-android-dial-content">
        <BrandLogo size={96} decorative />
        <strong role="timer" aria-live="off">{formatClock(seconds).padStart(5, "0")}</strong>
        <span>{stopwatch ? "Секундомер" : rest && !session ? "Время перерыва" : "Время фокуса"}</span>
      </div>
    </div>
  );

  /** Пробный запуск на текущем состоянии решает успех; настоящий — на самом свежем (как в TaskPlanningFields). */
  function run(action: (s: GameState) => GameState): boolean {
    try {
      action(state);
    } catch (e) {
      notify(
        e instanceof Error ? e.message : "Не удалось сохранить изменение.",
      );
      return false;
    }
    onChange((s) => {
      try {
        return action(s);
      } catch (e) {
        queueMicrotask(() =>
          notify(
            e instanceof Error ? e.message : "Не удалось сохранить изменение.",
          ),
        );
        return s;
      }
    });
    return true;
  }
  function start() {
    const at = new Date();
    const id = crypto.randomUUID();
    const ok =
      way === "stopwatch"
        ? run((s) =>
            startStopwatch(s, { taskId: task.id, firstAction }, at, id),
          )
        : run((s) =>
            startFocus(
              s,
              { taskId: task.id, minutes: chosen, firstAction },
              at,
              id,
            ),
          );
    if (ok) {
      if (way === "timer") setMinutes(chosen);
      setFirstAction("");
      setCustom("");
    }
  }
  function finish() {
    const at = new Date();
    if (run((s) => finishFocus(s, { result }, at))) {
      setFinishing(false);
      setResult("");
      notify("Сессия сохранена. Время добавлено в фокус задачи.");
    }
  }
  function extend(value: number) {
    const at = new Date();
    if (run((s) => extendFocus(s, value, at))) setExtra("");
  }
  function discard() {
    if (
      window.confirm(
        "Отменить сессию без учёта времени? Отработанное время не сохранится.",
      )
    )
      run((s) => discardFocus(s));
  }

  return (
    <section className="twin-field focus" aria-label="Фокус">
      {!session && <div className="focus-setup">
        <div className="focus-switch" role="group" aria-label="Способ работы">
          <button aria-pressed={way === "timer"} onClick={() => setWay("timer")}><Icon name="timer" size={18} />Помодоро</button>
          <button aria-pressed={way === "stopwatch"} onClick={() => { resetBreak(); setWay("stopwatch"); }}><Icon name="history" size={18} />Секундомер</button>
        </div>
        {!stopwatch && !rest && <>
          <div className="focus-presets" role="group" aria-label="Продолжительность, минуты">
            {[25,45,60].map(value => <button key={value} aria-pressed={!customOpen && minutes === value}
              onClick={() => { setCustomOpen(false); setCustom(""); setMinutes(value); }}>{value} мин</button>)}
            <button aria-label="Своя продолжительность" aria-pressed={customOpen} onClick={() => { setCustomOpen(!customOpen); setCustom(""); }}>＋</button>
          </div>
          {customOpen && <label>Своя продолжительность, мин
            <input autoFocus type="number" inputMode="numeric" min={FOCUS_CUSTOM_MINUTES.min} max={FOCUS_CUSTOM_MINUTES.max}
              value={custom} placeholder={String(minutes)} onChange={e => setCustom(e.target.value)} />
            {!chosenValid && <small>От {FOCUS_CUSTOM_MINUTES.min} до {FOCUS_CUSTOM_MINUTES.max} минут</small>}
          </label>}
        </>}
        {androidDial}
        {!stopwatch && <div className="focus-cycle">
          <button aria-pressed={!rest} onClick={resetBreak}>Фокус</button>
          <button aria-pressed={rest} onClick={() => setRest(true)}>Перерыв</button>
          <span>{cycle} из 4</span>
        </div>}
        <div className="focus-start-row">
          {rest ? <>
            {remaining > 0 && <button aria-pressed="true" onClick={() => {
              if (breakEnd) { setPaused(remaining); setBreakEnd(undefined); }
              else setBreakEnd(Date.now() + remaining * 1000);
            }}>{breakEnd ? "Пауза" : paused ? "Продолжить" : "Начать перерыв"}</button>}
            {(breakEnd || paused) && <button onClick={resetBreak}>Завершить перерыв</button>}
          </> : <button aria-pressed="true" disabled={draft || task.done || (!stopwatch && !chosenValid)} onClick={start}>
            <Icon name="playFill" size={18} />Начать фокус
          </button>}
          <button aria-label="История сессий" onClick={showHistory}><Icon name="history" size={21} /></button>
        </div>
        {draft && <small>Сохраните задачу для запуска фокуса.</small>}
      </div>}

      {session && mine && snap && (
        <div className="focus-box focus-live" data-status={snap.status}>
          {androidDial}
          <div className="focus-clock-row">
            <span className="focus-state">
              <b>{statusText[snap.status]}</b>
              <small>
                {snap.stopwatch
                  ? "Секундомер"
                  : `${focusModeName(session.mode)} · план ${formatFocus(snap.plannedSeconds)} · отработано ${formatFocus(snap.focusedSeconds)}`}
                {snap.pausedSeconds >= 60
                  ? ` · паузы ${formatFocus(snap.pausedSeconds)}`
                  : ""}
              </small>
            </span>
          </div>
          {session.firstAction && (
            <small>Первое действие: {session.firstAction}</small>
          )}
          {finishing ? (
            <>
              <label>
                Что получилось? (необязательно)
                <textarea
                  rows={2}
                  value={result}
                  maxLength={FOCUS_RESULT_MAX}
                  onChange={(e) => setResult(e.target.value)}
                />
              </label>
              <small>
                Будет засчитано {formatFocus(snap.focusedSeconds)} — только
                фактически отработанное время, без пауз.
              </small>
              <div className="twin-inline">
                <button
                  type="button"
                  className="primary-button"
                  onClick={finish}
                >
                  Сохранить сессию
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setFinishing(false)}
                >
                  Назад
                </button>
              </div>
            </>
          ) : (
            <>
              {snap.status === "expired" && (
                <p role="status">
                  {snap.stopwatch
                    ? "Секундомер дошёл до предела в 12 часов."
                    : "Запланированное время закончилось. Продлить сессию или завершить?"}
                </p>
              )}
              <div className="twin-inline">
                {snap.status === "active" && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => {
                      const at = new Date();
                      run((s) => pauseFocus(s, at));
                    }}
                  >
                    Пауза
                  </button>
                )}
                {snap.status === "paused" && (
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      const at = new Date();
                      run((s) => resumeFocus(s, at));
                    }}
                  >
                    Продолжить
                  </button>
                )}
                <button
                  type="button"
                  className={
                    snap.status === "expired"
                      ? "primary-button"
                      : "secondary-button"
                  }
                  onClick={() => setFinishing(true)}
                >
                  Завершить сессию
                </button>
                <button
                  type="button"
                  className="focus-manual-button"
                  onClick={() => openManual()}
                >
                  <Icon name="pencil" size={18} />
                  Записать время
                </button>
                {snap.status !== "active" && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={discard}
                  >
                    Отменить без учёта
                  </button>
                )}
              </div>
              {!snap.stopwatch && (
                <div
                  className="focus-extend"
                  role="group"
                  aria-label="Продлить сессию"
                >
                  <span>Продлить:</span>
                  {FOCUS_EXTENSIONS.map((m) => (
                    <button key={m} type="button" onClick={() => extend(m)}>
                      +{m} мин
                    </button>
                  ))}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={FOCUS_CUSTOM_MINUTES.min}
                    max={FOCUS_CUSTOM_MINUTES.max}
                    step={1}
                    value={extra}
                    aria-label="Другое время продления, мин"
                    placeholder="другое"
                    onChange={(e) => setExtra(e.target.value)}
                  />
                  {extra && (
                    <button type="button" onClick={() => extend(Number(extra))}>
                      Добавить
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {session && !mine && snap && (
        <div className="focus-box" role="status">
          <span>
            Сейчас идёт фокус{" "}
            {otherTask ? `задачи «${otherTask.name}»` : "другой задачи"} —{" "}
            {formatClock(
              snap.stopwatch ? snap.focusedSeconds : snap.remainingSeconds,
            )}
            , {statusText[snap.status].toLowerCase()}. Одновременно может идти
            только одна сессия.
          </span>
          <div className="twin-inline">
            {onOpenTask && otherTask && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => onOpenTask(otherTask.id)}
              >
                Вернуться к текущей
              </button>
            )}
            {otherTask ? (
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  const at = new Date();
                  if (run((s) => finishFocus(s, {}, at)))
                    notify("Текущая сессия завершена и сохранена.");
                }}
              >
                Завершить текущую
              </button>
            ) : (
              <button
                type="button"
                className="secondary-button"
                onClick={discard}
              >
                Отменить ту сессию
              </button>
            )}
          </div>
        </div>
      )}

      <section className="focus-android-today" aria-label="Сегодня">
        <h3><Icon name="statistics" size={20} /> Сегодня</h3>
        <div className="focus-android-metrics">
          <div><strong>{today.sessions}</strong><span>сессии</span></div>
          <div><strong>{Math.floor(today.totalSeconds / 60)}</strong><span>мин</span></div>
          <div><span>Цель</span><strong>{todayProgress}%</strong></div>
        </div>
        <progress value={todayProgress} max={100} aria-label="Дневная цель" />
      </section>
      <div className="focus-top">
        <button onClick={onReturn}>К задаче</button>
        {!draft && !session && <button onClick={() => openManual()}>Записать время</button>}
      </div>
      {!session && !draft && <label>Первое действие (необязательно)
        <input value={firstAction} maxLength={FOCUS_FIRST_ACTION_MAX} placeholder="С чего начну прямо сейчас" onChange={e => setFirstAction(e.target.value)} />
      </label>}
      <div className="focus-summary">
        <h3>
          <Icon name="timer" size={23} /> Фокус
        </h3>
        <div className="focus-plan-fact">
          План:{" "}
          <span>
            {task.estimateMinutes
              ? formatFocus(task.estimateMinutes * 60)
              : "Не задан"}
          </span>
          <span className="focus-divider">|</span>Факт:{" "}
          <strong>{formatFocus(total)}</strong>
        </div>
        <small className="focus-breakdown">
          Таймер: {formatFocus(total - manualSeconds)} · Вручную:{" "}
          {formatFocus(manualSeconds)}
        </small>
      </div>
      <div ref={historyRef}><b>История сессий задачи</b></div>
      {history.length === 0 ? (
        <small>
          Записей пока нет. Запустите таймер или запишите время вручную.
        </small>
      ) : (
        <ul className="focus-history" aria-label="История сессий задачи">
          {history.map((r) => {
            const started = new Date(r.startedAt);
            return (
              <li key={r.id}>
                <span>
                  {started.toLocaleDateString("ru-RU")}
                  {r.mode === "manual"
                    ? ""
                    : ` · ${started.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`}
                </span>
                <span>{focusModeLabel(r.mode)}</span>
                <b>{formatFocus(r.seconds)}</b>
                {r.firstAction && (
                  <small>Первое действие: {r.firstAction}</small>
                )}
                {r.result && (
                  <small>
                    {r.mode === "manual" ? "Комментарий" : "Результат"}:{" "}
                    {r.result}
                  </small>
                )}
                {r.mode === "manual" && (
                  <div className="focus-record-actions">
                    <button
                      type="button"
                      aria-label="Изменить запись времени"
                      onClick={() => openManual(r.id)}
                    >
                      <Icon name="pencil" size={17} />
                    </button>
                    <button
                      type="button"
                      aria-label="Удалить запись времени"
                      onClick={() => {
                        const event = state.events.find((e) => e.id === r.id);
                        if (
                          event &&
                          window.confirm(
                            "Удалить ручную запись? Она перестанет учитываться в факте и отчётах.",
                          )
                        )
                          run((s) =>
                            removeManualFocus(
                              s,
                              task.id,
                              r.id,
                              manualFocusVersion(event),
                            ),
                          );
                      }}
                    >
                      <Icon name="trash" size={17} />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {records.length > 3 && (
        <button
          type="button"
          className="focus-history-toggle"
          aria-expanded={historyOpen}
          onClick={() => setHistoryOpen((v) => !v)}
        >
          {historyOpen ? "Свернуть историю" : `Все записи (${records.length})`}
        </button>
      )}
      {manual && (
        <dialog
          className="focus-manual-dialog"
          ref={manualDialog}
          aria-label={
            manual.editing
              ? "Изменить запись времени"
              : "Записать потраченное время"
          }
          onCancel={(e) => {
            e.preventDefault();
            setManual(undefined);
          }}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveManual();
            }}
          >
            <h3>
              {manual.editing
                ? "Изменить запись времени"
                : "Записать потраченное время"}
            </h3>
            <div className="focus-manual-fields">
              <label>
                Часы
                <input
                  aria-label="Часы"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="24"
                  step="1"
                  required
                  value={manual.hours}
                  onChange={(e) =>
                    setManual({ ...manual, hours: e.target.value })
                  }
                />
              </label>
              <label>
                Минуты
                <input
                  aria-label="Минуты"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="59"
                  step="1"
                  required
                  value={manual.minutes}
                  onChange={(e) =>
                    setManual({ ...manual, minutes: e.target.value })
                  }
                />
              </label>
              <label>
                Дата
                <input
                  aria-label="Дата записи времени"
                  type="date"
                  max={dateKey(new Date())}
                  required
                  value={manual.day}
                  onChange={(e) =>
                    setManual({ ...manual, day: e.target.value })
                  }
                />
              </label>
              <label className="focus-comment">
                Комментарий
                <input
                  aria-label="Комментарий к записи времени"
                  maxLength={300}
                  value={manual.comment}
                  onChange={(e) =>
                    setManual({ ...manual, comment: e.target.value })
                  }
                />
              </label>
            </div>
            <p>
              Время{" "}
              {manual.editing
                ? "будет исправлено без повторного прибавления"
                : "добавится к факту задачи"}
              . План и XP не изменятся.
            </p>
            <div className="focus-manual-footer">
              <button type="button" onClick={() => setManual(undefined)}>
                Отмена
              </button>
              <button type="submit" className="primary-button">
                {manual.editing ? "Сохранить изменения" : "Добавить запись"}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </section>
  );
}
