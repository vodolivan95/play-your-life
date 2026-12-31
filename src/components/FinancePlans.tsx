import { useEffect, useState } from 'react';
import { blankPlan, budget, cents, planAt, previous, savePlan, spent, sumParts, validParts } from '../financeBook';
import { payments } from '../finance';
import type { Plan } from '../financeBook';
import { Amount, Meter, Parts, Sheet } from './FinanceKit';
import type { Context } from './FinanceKit';
type Props = { c: Context; period: string; openPayments: () => void };
export function Editor({
  c,
  period,
  id,
  close,
  goals = false,
}: {
  goals?: boolean;
  c: Context;
  period: string;
  id: string;
  close: () => void;
}) {
  const { rows, state, book, commit, money } = c;
  const pay = payments(state);
  const day = period.length === 10;
  const label = c.categories.find((x) => x.id === id);
  const [p, set] = useState(() => budget(book, rows, pay, period, id).p);
  const edit = (patch: Partial<Plan>) => set({ ...p, ...patch });
  const { limit, used, remaining, carry } = budget(savePlan(book, p), rows, pay, period, id);
  const prev = previous(period);
  const avg = Math.round([1, 2, 3].reduce((v, i) => v + spent(rows, book, previous(period, -i), id), 0) / 3);
  const names = [
    ...new Set([
      ...book.subs.filter((s) => s.category === id).map((s) => s.name),
      ...book.details.filter((d) => d.category === id).flatMap((d) => d.parts.map((x) => x.name)),
    ]),
  ];
  const fields = ['income', 'required', 'reserve', 'target'] as const;
  const hints = ['Плановый доход', 'Обязательные платежи', 'Резерв', 'Накопления'];
  const net = goals
    ? rows
        .filter((x) => x.date.startsWith(period))
        .reduce((n, x) => n + (x.type === 'income' ? 1 : -1) * cents(x.amount), 0)
    : 0;
  const manual = p.mode === 'manual';
  const catIds = new Set(book.plans.filter((x) => x.category && x.category !== id).map((x) => x.category));
  const others = [...catIds].reduce((s, k) => s + budget(book, rows, pay, period, k).limit, 0);
  const master = id ? budget(book, rows, pay, period).limit : limit;
  function splitUsed(name: string) {
    const ids = new Map(
      rows.filter((r) => r.date.startsWith(period) && r.categoryId === id).map((r) => [r.id, cents(r.amount)]),
    );
    return book.details
      .filter((d) => d.category === id && (!day || !d.skipDay) && sumParts(d.parts) === ids.get(d.id))
      .reduce((v, d) => v + (d.parts.find((x) => x.name === name)?.cents ?? 0), 0);
  }
  return (
    <Sheet
      title={goals ? 'Цели' : label ? 'Лимит категории' : day ? 'Бюджет на день' : 'Бюджет на месяц'}
      close={close}
    >
      <h3>
        {label ? label.icon + ' ' + label.name + ' · ' : ''}
        {period.split('-').reverse().join('.')}
      </h3>
      {goals && (
        <section className="fw-card">
          <h3>Накопления за месяц</h3>
          <div className="fw-line">
            Цель<b>{money(p.target)}</b>
          </div>
          <div className="fw-line">
            Доходы минус расходы<b>{money(net)}</b>
          </div>
          {p.target > 0 && <Meter value={Math.max(net, 0)} max={p.target} />}
          <small>
            Задайте лимит расходов и план накоплений. Остаток рассчитан по операциям, деньги не переводятся.
          </small>
        </section>
      )}
      {day && !id && (
        <label>
          Расчёт бюджета
          <select value={p.mode} onChange={(e) => edit({ mode: e.target.value as Plan['mode'], carry: false })}>
            <option value="manual">Вручную</option>
            <option value="auto">Автоматически</option>
            <option value="flex">Гибкий</option>
          </select>
        </label>
      )}
      {manual ? (
        <label className="fw-line">
          Лимит, ₽ <Amount label="Лимит" value={p.limit} change={(limit) => edit({ limit })} />
        </label>
      ) : (
        <p>
          {p.mode === 'auto'
            ? 'Месячный лимит за вычетом обязательных платежей делится на дни месяца.'
            : 'Остаток после расходов, платежей и будущих ручных лимитов делится на оставшиеся дни.'}{' '}
          {limit ? money(limit) : 'Сначала задай месячный бюджет.'}
        </p>
      )}
      {carry > 0 && <small>Перенос · {money(carry)}</small>}
      {limit > 0 && (
        <>
          <Meter value={used} max={limit} />
          <div className="fw-line">
            Потрачено {money(used)}
            <b>
              {remaining < 0 ? 'Сверх лимита' : 'Осталось'} {money(Math.abs(remaining))}
            </b>
          </div>
        </>
      )}
      {master > 0 && others + (id ? limit : 0) > master && (
        <p className="fw-negative">
          Сумма лимитов категорий превышает общий бюджет на {money(others + (id ? limit : 0) - master)}
        </p>
      )}
      {id && (
        <Parts
          parts={p.parts}
          change={(parts) => edit({ parts })}
          names={names}
          limit={p.limit}
          required={false}
          spent={splitUsed}
        />
      )}
      {!id && !day && (
        <details open={goals}>
          <summary>Доходы, обязательства и цели</summary>
          {fields.map((f, i) => (
            <label className="fw-line" key={f}>
              {hints[i]}
              <Amount label={hints[i]} value={p[f]} change={(v) => edit({ [f]: v })} />
            </label>
          ))}
          <small>Доступно на расходы с учётом цели и резерва · {money(p.income - p.target - p.reserve)}</small>
        </details>
      )}
      <label className="fw-line">
        Уведомить при
        <select className="fw-short" value={p.threshold} onChange={(e) => edit({ threshold: +e.target.value })}>
          {[0, 50, 80, 90, 100].map((n) => (
            <option key={n} value={n}>
              {n ? n + '%' : 'Выкл.'}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>Дополнительные параметры</summary>
        <label>
          <input type="checkbox" checked={p.repeat} onChange={(e) => edit({ repeat: e.target.checked })} /> Повторять{' '}
          {day ? 'ежедневно' : 'ежемесячно'}
        </label>
        {!p.repeat && (
          <small>Разовый лимит действует один период. Чтобы остановить повтор, сбросьте лимит с нужной даты.</small>
        )}
        {day && p.repeat && (
          <label>
            <input type="checkbox" checked={!!p.weekday} onChange={(e) => edit({ weekday: e.target.checked })} /> Только
            в этот день недели
          </label>
        )}
        {manual && (
          <label>
            <input type="checkbox" checked={p.carry} onChange={(e) => edit({ carry: e.target.checked })} /> Добавить
            остаток прошлого {day ? 'дня' : 'месяца'}
          </label>
        )}
        <button
          className="fw-link"
          disabled={!planAt(book.plans, prev, id)}
          onClick={() => set({ ...(planAt(book.plans, prev, id) ?? blankPlan(prev, id)), period })}
        >
          Копировать прошлый {day ? 'день' : 'месяц'}
        </button>
        {avg > 0 && (
          <button className="fw-link" onClick={() => edit({ mode: 'manual', limit: avg })}>
            Взять среднее за 3 {day ? 'дня' : 'месяца'} · {money(avg)}
          </button>
        )}
      </details>
      <small>План и подкатегории сохраняются в Play Your Life. Отправка лимита в Дзен-мани пока недоступна.</small>
      <button
        className="fw-primary"
        disabled={
          (manual && !(p.limit > 0)) ||
          !validParts(p.parts) ||
          sumParts(p.parts) > p.limit ||
          !fields.every((f) => Number.isFinite(p[f]))
        }
        onClick={() => {
          if (commit(savePlan(book, { ...p, parts: p.parts.map((x) => ({ ...x, name: x.name.trim() })) }))) close();
        }}
      >
        {goals ? 'Сохранить цель и лимит' : 'Сохранить лимит'}
      </button>
      {planAt(book.plans, period, id) && (
        <button
          className="fw-negative"
          onClick={() => {
            if (window.confirm('Сбросить лимит с этой даты?') && commit(savePlan(book, blankPlan(period, id)))) close();
          }}
        >
          Сбросить лимит
        </button>
      )}
    </Sheet>
  );
}
export function DailyCard({ c, period, edit }: { c: Context; period: string; edit: () => void }) {
  const { limit, used, remaining, p } = budget(c.book, c.rows, payments(c.state), period);
  const day = period.length === 10;
  const { money } = c;
  return (
    <button className="fw-card fw-budget" onClick={edit}>
      <span className="fw-line">
        <strong>{day ? (period === c.today ? 'Бюджет на сегодня' : 'Бюджет на день') : 'Бюджет расходов'}</strong>
        <small>{day ? { manual: 'Вручную', auto: 'Авто', flex: 'Гибкий' }[p.mode] : ''} ✎</small>
      </span>
      <span className="fw-cols">
        <span>
          Потрачено<b>{money(used)}</b>
        </span>
        <span>
          Лимит на {day ? 'день' : 'месяц'}
          <b>{limit ? money(limit) : 'Задать ›'}</b>
        </span>
      </span>
      {limit > 0 && (
        <>
          <Meter value={used} max={limit} />
          <span className="fw-line">
            {remaining < 0 ? 'Перерасход' : day ? 'Можно потратить ещё' : 'Осталось по бюджету'}
            <b className={remaining < 0 ? 'fw-negative' : 'fw-positive'}>{money(Math.abs(remaining))}</b>
          </span>
        </>
      )}
    </button>
  );
}
export function FinancePlans({ c, period, openPayments }: Props) {
  const [editing, set] = useState<string | null>(null);
  const [pick, show] = useState(false);
  const [sort, order] = useState(false);
  const pay = payments(c.state);
  const cats = c.categories
    .filter((x) => x.type === 'expense')
    .map((x) => ({ ...x, ...budget(c.book, c.rows, pay, period, x.id) }));
  const active = cats
    .filter((x) => x.limit || x.used)
    .sort((a, b) => (sort ? b.used / (b.limit || Infinity) - a.used / (a.limit || Infinity) : b.used - a.used));
  return (
    <>
      <DailyCard c={c} period={period} edit={() => set('')} />
      <section className="fw-card">
        <div className="fw-line">
          <h3>Лимиты категорий</h3>
          <button className="fw-link" onClick={() => order(!sort)}>
            {sort ? 'По %' : 'По сумме'} ⇅
          </button>
        </div>
        {active.map((x) => (
          <button className="fw-cat" key={x.id} onClick={() => set(x.id)}>
            <span className="fw-ico">{x.icon}</span>
            <span>
              <span className="fw-line">
                <b>{x.name}</b>{' '}
                <span>
                  {c.money(x.used)} / {x.limit ? c.money(x.limit) : 'Задать'}
                </span>
              </span>
              {x.limit > 0 && <Meter max={x.limit} value={x.used} />}
              {!!x.limit && x.remaining < 0 && (
                <small className="fw-negative">Сверх лимита на {c.money(-x.remaining)}</small>
              )}
            </span>
            ›
          </button>
        ))}
        <button className="fw-link" onClick={() => show(!pick)}>
          ＋ Добавить категорию
        </button>
        {pick && (
          <div className="fw-options">
            {cats.map((x) => (
              <button
                key={x.id}
                onClick={() => {
                  set(x.id);
                  show(false);
                }}
              >
                {x.icon} {x.name}
              </button>
            ))}
          </div>
        )}
      </section>
      <button className="fw-card fw-line" onClick={openPayments}>
        🔔 Ближайшие платежи <b>›</b>
      </button>
      {editing !== null && <Editor c={c} period={period} id={editing} close={() => set(null)} />}
    </>
  );
}
export function BudgetNotices({ c, owner }: { c: Context; owner: string }) {
  const { today, book, rows, state, notify, hidden } = c;
  useEffect(() => {
    if (hidden) return;
    const pay = payments(state);
    const names: string[] = [];
    for (const period of [today.slice(0, 7), today]) {
      const ids = new Set(book.plans.map((p) => p.category));
      for (const id of ids) {
        const { p, used, limit } = budget(book, rows, pay, period, id);
        if (!limit || !p.threshold || used * 100 < limit * p.threshold) continue;
        const level = used > limit ? 101 : used === limit ? 100 : p.threshold;
        const key = ['pyl-fin-alert', owner, period, id, limit, level].join(':');
        try {
          if (localStorage.getItem(key)) continue;
          localStorage.setItem(key, '1');
        } catch {
          continue;
        }
        names.push(
          (c.categories.find((x) => x.id === id)?.name || 'Бюджет') +
            ' за ' +
            (period === today ? 'день' : 'месяц') +
            ' · ' +
            Math.round((used * 100) / limit) +
            '%',
        );
      }
    }
    if (names.length) notify(names.join(', '));
  }, [book, today, rows, owner, state, notify, hidden, c.categories]);
  return null;
}
