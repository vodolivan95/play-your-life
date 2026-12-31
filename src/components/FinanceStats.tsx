import { useState } from 'react';
import { spheres } from '../game';
import type { FinanceKind, FinanceTransaction as Row } from '../finance';
import { categoryBreakdown, payments, totals } from '../finance';
import { balance, cents, previous, series, sumParts, pendingCents } from '../financeBook';
import { Sheet, Switcher, Navigator } from './FinanceKit';
import type { Context } from './FinanceKit';
type Inspect = (title: string, rows: Row[]) => void;
type Props = { c: Context; period: string; inspect: Inspect };
const colors = ['#08b8ff', '#b586ff', '#ffbf4a', '#29e1ba', '#fe6ca8', '#7d9dff', '#ff9261'];
const monthName = (month: string) => new Date(month + '-01T12:00').toLocaleDateString('ru-RU', { month: 'long' });
function change(value: number, base: number) {
  return base
    ? ((value / base - 1) * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1, signDisplay: 'exceptZero' }) + '%'
    : '—';
}
export function BalanceTrend({ c, period, inspect }: Props) {
  const { book, rows, today } = c;
  const end = new Date(Date.UTC(+period.slice(0, 4), +period.slice(5, 7), 0)).toISOString().slice(0, 10);
  const days = Array.from({ length: +end.slice(-2) }, (_, i) => period + '-' + String(i + 1).padStart(2, '0'));
  const values = days.map(
    (date) => balance(book, rows, date) - (date > today ? pendingCents(payments(c.state), today, date) : 0),
  );
  const floor = Math.min(...values),
    range = Math.max(...values) - floor;
  const points = values.map((v, i) => [(i * 320) / (days.length - 1), range ? 75 - (70 * (v - floor)) / range : 40]);
  const index = Math.max(0, days.filter((d) => d <= today).length - 1);
  return (
    <section className="fw-card">
      <h3>Баланс по дням</h3>
      {book.accounts.length ? (
        <>
          <div className="fw-plot">
            <svg className="fw-trend" viewBox="-4 0 328 84" aria-hidden="true">
              <polyline
                points={points.slice(0, index + 1).join(' ')}
                fill="none"
                stroke="#38d0ff"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              <polyline
                points={points.slice(index).join(' ')}
                fill="none"
                stroke="#a2c3ff"
                strokeWidth="2"
                strokeDasharray="4 4"
              />
              <circle cx={points[index][0]} cy={points[index][1]} r="4" fill="white" stroke="#13acff" strokeWidth="2" />
            </svg>
            <div className="fw-line">
              {[0, 9, 19, days.length - 1].map((i) => (
                <small key={i}>{i + 1}</small>
              ))}
            </div>
            <div className="fw-days">
              {days.map((d, i) => (
                <button
                  key={d}
                  aria-label={d + ' · ' + c.money(values[i])}
                  onClick={() =>
                    inspect(
                      d + ' · ' + c.money(values[i]),
                      rows.filter((t) => t.date === d),
                    )
                  }
                />
              ))}
            </div>
          </div>
          {end > today && <small>Пунктир учитывает ближайшие платежи с известной суммой.</small>}
        </>
      ) : (
        <small>Добавьте счёт с начальным остатком для графика.</small>
      )}
    </section>
  );
}
export function Breakdown({ c, period, inspect, compact = false }: { compact?: boolean } & Props) {
  const [kind, pick] = useState<FinanceKind>('expense');
  const [more, expand] = useState(false);
  const list = c.rows.filter((t) => t.date.startsWith(period) && t.type === kind);
  const thisAmount = totals(list)[kind];
  const base = period.length === 4 ? String(+period - 1) : previous(period);
  const prev = totals(c.rows.filter((t) => t.date.startsWith(base)))[kind];
  const splits = categoryBreakdown(c.state, list, kind);

  const gradient = splits
    .map(({ share }, i) => {
      const start = splits.slice(0, i).reduce((s, x) => s + x.share, 0);
      const cursor = start + share;
      return colors[i % colors.length] + ' ' + start + '% ' + cursor + '%';
    })
    .join(',');
  return (
    <section className={'fw-card fw-break ' + kind}>
      <Switcher
        label="Структура"
        items={['Доходы', 'Расходы']}
        value={kind === 'income' ? 0 : 1}
        pick={(v) => pick(v ? 'expense' : 'income')}
      />
      <button className="fw-line" onClick={() => inspect(kind === 'income' ? 'Поступления' : 'Расходы', list)}>
        <span className="fw-stack">
          {kind === 'income' ? 'Поступило' : 'Потрачено'} за {period.length === 4 ? 'год' : 'месяц'}
          <strong className={kind === 'income' ? 'fw-positive' : 'fw-negative'}>{c.money(cents(thisAmount))}</strong>
          <small>
            {prev
              ? change(thisAmount, prev) + ' к прошлому ' + (base.length === 4 ? 'году' : 'месяцу')
              : 'Нет данных для сравнения'}
          </small>
        </span>
        <span
          className="fw-donut"
          style={{ background: gradient ? 'conic-gradient(' + gradient + ')' : '#7385a933' }}
        />
      </button>
      <button className="fw-line" aria-expanded={more} onClick={() => expand(!more)}>
        <b>{kind === 'expense' ? 'Категории расходов' : 'Источники дохода'}</b>
        <span>
          {compact && splits.slice(0, 3).map((x) => x.category.icon)} {more ? '⌃' : 'Все ›'}
        </span>
      </button>
      {(!compact || more) &&
        splits.slice(0, more ? splits.length : 5).map(({ category, amount, share }, i) => (
          <button
            key={category.id}
            className="fw-line"
            onClick={() =>
              inspect(
                category.name,
                list.filter((t) => t.categoryId === category.id),
              )
            }
          >
            <span>
              <i style={{ color: colors[i % colors.length] }}>●</i> {category.name}
            </span>
            <small>{share.toFixed(1)}%</small>
            <b>{c.money(cents(amount))} ›</b>
          </button>
        ))}
      {!splits.length && more && <small>За этот период записей нет.</small>}
    </section>
  );
}
export function DetailStats({ c, rows }: { c: Context; rows: Row[] }) {
  const amounts = new Map<string, number>(),
    data = new Map(c.book.details.map((d) => [d.id, d]));
  let unmatched = 0;
  for (const t of rows) {
    const d = data.get(t.id);
    if (!d?.parts.length || sumParts(d.parts) !== cents(t.amount)) {
      unmatched += cents(t.amount);
      continue;
    }
    for (const p of d.parts) amounts.set(p.name, (amounts.get(p.name) ?? 0) + p.cents);
  }
  return amounts.size ? (
    <div className="fw-card">
      <h3>Подкатегории</h3>
      {[...amounts].map(([n, v]) => (
        <div key={n} className="fw-line">
          {n}
          <b>{c.money(v)}</b>
        </div>
      ))}
      {unmatched > 0 && <small>Без разбивки · {c.money(unmatched)}</small>}
    </div>
  ) : null;
}
export function LifeStats({ c, period, inspect, initial = 0 }: Props & { initial?: number }) {
  const rows = c.rows.filter((t) => t.date.startsWith(period) && t.type === 'expense');
  const [view, set] = useState(initial);
  const options = [spheres, c.state.goals, c.state.goals.flatMap((x) => x.stages ?? [])][view];
  const map = new Map(c.book.details.map((d) => [d.id, d]));
  const buckets = new Map<string, Row[]>();
  for (const row of rows) {
    const item = map.get(row.id) ?? c.subscriptionLinks.get(row.id);
    const id = item?.[(['sphere', 'goal', 'stage'] as const)[view]] || '';
    const bucket = buckets.get(id) ?? [];
    bucket.push(row);
    buckets.set(id, bucket);
  }
  return (
    <section className="fw-card">
      <h3>Расходы · {period}</h3>
      <Switcher items={['Сферы', 'Проекты', 'Этапы']} value={view} pick={set} label="Группировка" />
      {[...buckets].map(([id, items]) => {
        const title = options.find((x) => x.id === id)?.name || 'Без связи';
        return (
          <button key={id} className="fw-line" onClick={() => inspect(title, items)}>
            {title}
            <b>{c.money(cents(totals(items).expense))} ›</b>
          </button>
        );
      })}
      {!rows.length && <small>Пока нет расходов</small>}
    </section>
  );
}
function Compare({ c, inspect, period }: Props) {
  const [a, setA] = useState(previous(period)),
    [b, setB] = useState(period),
    [pct, format] = useState(false);
  const [type, kind] = useState(1);
  const field = type ? 'expense' : 'income';
  const first = c.rows.filter((x) => x.date.startsWith(a) && x.type === field),
    second = c.rows.filter((x) => x.date.startsWith(b) && x.type === field);
  const val = (rows: Row[]) => cents(totals(rows)[field]);
  const left = val(first),
    right = val(second);
  return (
    <section className="fw-card">
      <h3>Сравнение месяцев</h3>
      <Switcher label="Вид" items={['Доходы', 'Расходы']} value={type} pick={kind} />
      <Navigator value={a} change={setA} />
      <button className="fw-line" onClick={() => inspect(a, first)}>
        Первый период<b>{c.money(left)} ›</b>
      </button>
      <Navigator value={b} change={setB} />
      <button className="fw-line" onClick={() => inspect(b, second)}>
        Второй период<b>{c.money(right)} ›</b>
      </button>
      <div className="fw-line">
        <strong>{c.money(right - left)}</strong>
        <b>{change(right, left)}</b>
      </div>
      <Switcher label="Единицы" items={['В рублях', 'В процентах']} value={Number(pct)} pick={(v) => format(!!v)} />
      {c.categories
        .filter((k) => k.type === field)
        .map((k) => {
          const f = first.filter((x) => x.categoryId === k.id),
            s = second.filter((x) => x.categoryId === k.id);
          const x = val(f),
            y = val(s);
          return x || y ? (
            <button className="fw-line" key={k.id} onClick={() => inspect(k.name, s)}>
              {k.icon} {k.name}
              <b>{pct ? change(y, x) : c.money(y - x)} ›</b>
            </button>
          ) : null;
        })}
    </section>
  );
}
export function FinanceStats({
  c,
  period,
  inspect,
  compare,
  yearCompare,
  choose,
}: { compare: boolean; yearCompare: () => void; choose: (month: string) => void } & Props) {
  const [all, setAll] = useState(false);
  const [life, show] = useState(false);
  const annual = period.length === 4;
  const list = c.rows.filter((x) => x.date.startsWith(period));
  const { income, expense, net } = totals(list);
  const months = series(
    c.rows,
    Array.from({ length: annual ? 12 : 6 }, (_, i) =>
      annual ? period + '-' + String(i + 1).padStart(2, '0') : previous(period, i - 5),
    ),
  );
  const active = months.filter((m) => m.income || m.expense).sort((a, b) => b.net - a.net);
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));
  const n = period === c.today.slice(0, 4) ? Number(c.today.slice(5, 7)) : 12;
  const out = list.filter((t) => t.type === 'expense');
  function report() {
    const csv = [
      'Месяц;Доходы;Расходы;Остаток',
      ...months.map((p) =>
        [p.key, ...[p.income, p.expense, p.net].map((v) => (v / 100).toFixed(2).replace('.', ','))].join(';'),
      ),
    ].join('\r\n');
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
    link.href = url;
    link.download = 'Finance-' + period + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  if (compare)
    return (
      <>
        <Compare c={c} inspect={inspect} period={period} />
        <button className="fw-link" onClick={yearCompare}>
          Сравнить годы ›
        </button>
      </>
    );
  return (
    <>
      <section className="fw-card">
        <div className="fw-cols">
          {(['income', 'expense'] as const).map((field) => (
            <button
              key={field}
              onClick={() =>
                inspect(
                  field === 'expense' ? 'Расходы' : 'Доходы',
                  list.filter((x) => x.type === field),
                )
              }
            >
              {field === 'expense' ? 'Расходы' : 'Доходы'} за {annual ? 'год' : 'месяц'}
              <b className={field === 'expense' ? 'fw-negative' : 'fw-positive'}>
                {c.money(cents(field === 'expense' ? expense : income))}
              </b>
            </button>
          ))}
        </div>
        <div className={'fw-bars ' + (annual ? 'fw-year' : '')}>
          {months.map((x) => (
            <button key={x.key} aria-label={monthName(x.key) + ' ' + x.key.slice(0, 4)} onClick={() => choose(x.key)}>
              <span>
                <i style={{ height: (100 * x.income) / max + '%' }} />
                <i style={{ height: (100 * x.expense) / max + '%' }} />
              </span>
              {monthName(x.key).slice(0, 3)}
            </button>
          ))}
        </div>
        <div className="fw-cols">
          <span>
            Остаток<b>{c.money(cents(net))}</b>
          </span>
          <span>
            Доля сбережений
            <b className={net < 0 ? 'fw-negative' : 'fw-positive'}>
              {income ? (net / income).toLocaleString('ru-RU', { style: 'percent', maximumFractionDigits: 1 }) : '—'}
            </b>
          </span>
        </div>
      </section>
      {annual && (
        <>
          <section className="fw-card">
            <h3>В среднем за месяц</h3>
            <div className="fw-cols">
              {[income, expense, net].map((v, i) => (
                <span key={i}>
                  {['Доходы', 'Расходы', 'Остаток'][i]}
                  <strong>{c.money(Math.round(cents(v) / n))}</strong>
                </span>
              ))}
            </div>
          </section>
          <section className="fw-card">
            <button className="fw-line" onClick={() => setAll(!all)}>
              <strong>Итоги по месяцам</strong>
              {all ? 'Свернуть' : 'Все 12 ›'}
            </button>
            {(all ? months : active.filter((_, i) => !i || i === active.length - 1)).map((x) => (
              <button key={x.key} className="fw-line" onClick={() => choose(x.key)}>
                <span>
                  {monthName(x.key)}
                  <small>
                    {all || active.length < 2
                      ? ''
                      : x === active[0]
                        ? ' · лучший результат'
                        : ' · наименьший результат'}
                  </small>
                </span>
                <b className={x.net < 0 ? 'fw-negative' : 'fw-positive'}>{c.money(x.net)} ›</b>
              </button>
            ))}
          </section>
          <button className="fw-primary" disabled={c.hidden} onClick={report}>
            ⇩ Скачать отчёт за год · CSV
          </button>
        </>
      )}
      <Breakdown c={c} period={period} inspect={inspect} />
      <button className="fw-card fw-line" onClick={() => inspect('Расходы', out)}>
        Средний чек <b>{out.length ? c.money(Math.round(cents(expense) / out.length)) : '—'} ›</b>
      </button>
      <button className="fw-card fw-line" onClick={() => show(true)}>
        📚 Сферы жизни и проекты <b>›</b>
      </button>
      {life && (
        <Sheet title="Сферы жизни и проекты" close={() => show(false)}>
          <LifeStats c={c} period={period} inspect={inspect} />
        </Sheet>
      )}
    </>
  );
}
