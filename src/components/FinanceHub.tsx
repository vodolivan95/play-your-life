import { menuIconSrc } from '../menuIcons';
import { useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { dateKey } from '../game';
import type { FinanceTransaction as Row } from '../finance';
import { financeCategories, formatRubles, payments, sortedPayments, transactions } from '../finance';
import { applyCategories, balance, cents, isUnsorted, pendingCents, signed } from '../financeBook';
import { Navigator, Sheet, Switcher } from './FinanceKit';
import type { Context } from './FinanceKit';
import { Ledger, FinanceAccounts } from './FinanceEntries';
import { BudgetNotices, DailyCard, FinancePlans, Editor } from './FinancePlans';
import { BalanceTrend, Breakdown, DetailStats, FinanceStats, LifeStats } from './FinanceStats';
import { subscriptionView } from '../financeSubscriptions';
import FinanceSubscriptions from './FinanceSubscriptions';
import './FinanceHub.css';

type Actions = ComponentProps<typeof Ledger>['actions'];
type Props = Pick<Context, 'state' | 'hidden' | 'book' | 'commit' | 'notify'> & {
  owner: string;
  tab: number;
  page: (t: number) => void;
  update: (state: Context['state']) => void;
  actions: Actions;
  zen: ReactNode;
  month: string;
  change: (v: string) => void;
  hide: () => void;
  add: () => void;
  legacy: (v: 'month' | 'payments' | 'compare' | 'credits') => void;
};
function Operations({ c, month, actions }: { c: Context; month: string; actions: Actions }) {
  const [search, type] = useState(''),
    [kind, set] = useState(0),
    [account, select] = useState(''),
    [cat, pick] = useState(''),
    [source, filter] = useState('');
  const key = search.trim().toLowerCase();
  const { book, rows } = c;
  const details = new Map(book.details.map((d) => [d.id, d]));
  const list = rows.filter((x) => {
    const d = details.get(x.id);
    return (
      x.date.startsWith(month) &&
      (!kind || x.type === (kind === 1 ? 'expense' : 'income')) &&
      (!cat || (cat === '?' ? isUnsorted(x) : x.categoryId === cat)) &&
      (!account || (d?.account || book.accounts[0]?.id) === account) &&
      (!source || source === (x.id.startsWith('subscription:') ? 'subscription' : x.source)) &&
      (!key ||
        [
          x.note,
          d?.comment,
          x.date,
          c.categories.find((y) => y.id === x.categoryId)?.name,
          ...(d?.parts.map((p) => p.name) ?? []),
          c.hidden ? '' : String(x.amount),
        ]
          .join(' ')
          .toLowerCase()
          .includes(key))
    );
  });
  const unsorted = list.filter(isUnsorted).length;
  const groups = new Map<string, Row[]>();
  for (const x of list) {
    const g = groups.get(x.date) ?? [];
    g.push(x);
    groups.set(x.date, g);
  }
  const wallet = (id: string) => book.accounts.find((x) => x.id === id)?.name;
  const transfers = book.transfers.filter(
    (x) =>
      x.date.startsWith(month) &&
      (!account || x.from === account || x.to === account) &&
      [wallet(x.from), wallet(x.to), x.date].join(' ').toLowerCase().includes(key),
  );
  return (
    <>
      <input type="search" placeholder="Поиск по операциям" value={search} onChange={(e) => type(e.target.value)} />
      <Switcher label="Тип операции" items={['Все', 'Расходы', 'Доходы', 'Переводы']} value={kind} pick={set} />
      <details className="fw-card">
        <summary>Фильтры {cat || account || source ? '•' : ''}</summary>
        {kind !== 3 && (
          <>
            <select aria-label="Категория" value={cat} onChange={(e) => pick(e.target.value)}>
              <option value="">Все категории</option>
              <option value="?">Без категории / прочее</option>
              {c.categories.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.icon} {x.name}
                </option>
              ))}
            </select>
            <select aria-label="Источник" value={source} onChange={(e) => filter(e.target.value)}>
              <option value="">Все источники</option>
              <option value="subscription">Из проекта «Подписки»</option>
              <option value="manual">Вручную</option>
              <option value="zenmoney">Дзен-мани</option>
            </select>
          </>
        )}
        <select aria-label="Счёт" value={account} onChange={(e) => select(e.target.value)}>
          <option value="">Все счета</option>
          {book.accounts.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <button
          className="fw-link"
          onClick={() => {
            type('');
            set(0);
            select('');
            pick('');
            filter('');
          }}
        >
          Сбросить фильтры
        </button>
      </details>
      {kind !== 3 && (!cat || cat === '?') && (unsorted > 0 || cat === '?') && (
        <button className="fw-card fw-line" aria-pressed={cat === '?'} onClick={() => pick(cat ? '' : '?')}>
          🏷️ Без категории / прочее · {unsorted} <b>{cat ? 'Сбросить' : '›'}</b>
        </button>
      )}
      {kind === 3 ? (
        <section className="fw-card">
          <h3>Переводы · {transfers.length}</h3>
          {transfers.map((t) => (
            <div key={t.id} className="fw-line">
              <span>
                {wallet(t.from)} → {wallet(t.to)}
                <small>{t.date}</small>
              </span>
              <b>{c.money(t.cents)}</b>
              <button
                aria-label="Удалить перевод"
                onClick={() => {
                  if (window.confirm('Удалить перевод?'))
                    c.commit({ ...book, transfers: book.transfers.filter((x) => x.id !== t.id) });
                }}
              >
                ×
              </button>
            </div>
          ))}
        </section>
      ) : (
        <>
          <div className="fw-line">
            Операций · {list.length}
            <b>{c.money(list.reduce((v, t) => v + signed(t), 0))}</b>
          </div>
          {[...groups].map(([date, items]) => (
            <section className="fw-card" key={date}>
              <div className="fw-line">
                <h3>
                  {date === c.today
                    ? 'Сегодня'
                    : new Date(date + 'T12:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}
                </h3>
                <small>{c.money(items.reduce((v, t) => v + signed(t), 0))}</small>
              </div>
              <Ledger c={c} actions={actions} list={items} />
            </section>
          ))}
          {!list.length && <p>Записей за этот период с выбранными фильтрами нет.</p>}
        </>
      )}
    </>
  );
}

export default function FinanceHub({
  state: original,
  update,
  tab,
  page,
  book,
  commit,
  owner,
  month,
  change,
  hidden,
  hide,
  notify,
  actions,
  zen,
  add,
  legacy,
}: Props) {
  const [daily, dayMode] = useState(false),
    [mode, stats] = useState(0);
  const today = dateKey();
  const [day, date] = useState(today),
    [year, annual] = useState(month.slice(0, 4));
  const zenPanel = useRef<HTMLDivElement>(null);
  const [menu, open] = useState('');
  const closeMenu = () => open('');
  const [detail, details] = useState<{ title: string; ids: Set<string> } | null>(null);
  const inspect = (title: string, list: Row[]) => details({ title, ids: new Set(list.map((x) => x.id)) });
  const money = (n: number) => (hidden ? '••• ₽' : formatRubles(n / 100));
  const view = subscriptionView(original, book, owner, today);
  const { state, links: subscriptionLinks } = view;
  const subscriptions = () => reveal(() => open('subscriptions'));
  const categories = financeCategories(state);
  const rows = applyCategories(transactions(state), book, categories).sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
  const c: Context = {
    state,
    subscriptionLinks,
    subscriptions,
    book,
    commit,
    rows,
    categories,
    today,
    hidden,
    money,
    notify,
  };
  const monthRows = rows.filter((x) => x.date.startsWith(month));
  const isDay = tab === 2 && daily,
    isYear = tab === 3 && mode === 1;
  const period = isDay ? day : isYear ? year : month;
  const pay = sortedPayments(payments(state)).filter((p) => p.nextDate && p.nextDate >= today);
  const current = today.slice(0, 7);
  const due = pendingCents(pay, today, current + '-31');
  const total = balance(book, rows, today);
  const openPayments = () => legacy('payments');
  const selected = detail ? rows.filter((x) => detail.ids.has(x.id)) : [];
  function go(i: number) {
    page(i);
    dayMode(false);
    stats(0);
    annual(month.slice(0, 4));
  }
  function reveal(fn: () => void) {
    if (hidden) {
      notify('Сначала покажите суммы');
      return;
    }
    fn();
  }
  function jump(index: number) {
    go(index);
    open('');
  }
  const shortcuts = [
    ['Счета', 'budget', () => reveal(() => open('accounts'))],
    ['Операции', '⇄', () => jump(1)],
    ['Планы', 'calendar', () => jump(2)],
    ['Платежи', '🔔', openPayments],
    ['Аналитика', 'statistics', () => jump(3)],
    ['Категории', '🏷️', () => open('categories')],
    ['Цели', 'focus', () => reveal(() => open('targets'))],
    ['Кредиты', '🏦', () => legacy('credits')],
    ['Проекты', 'goals', () => open('projects')],
    ['Сферы жизни', 'spheres', () => open('spheres')],
  ] as const;
  return (
    <>
      <div className="fw">
        <BudgetNotices c={c} owner={owner} />
        <div className="fw-line">
          <button onClick={() => open('menu')}>▦ Все разделы</button>
          <button aria-pressed={hidden} onClick={hide}>
            {hidden ? 'Показать' : 'Скрыть'} суммы
          </button>
          <button className="fw-primary" aria-label="Добавить запись" onClick={() => reveal(add)}>
            ＋
          </button>
        </div>
        <Switcher label="Раздел финансов" value={tab} items={['Обзор', 'Операции', 'Планы', 'Аналитика']} pick={go} />
        {tab === 2 && (
          <Switcher
            label="Период плана"
            value={Number(daily)}
            items={['На месяц', 'На день']}
            pick={(i) => {
              dayMode(!!i);
              if (i) date(month === current ? today : month + '-01');
            }}
          />
        )}
        {tab === 3 && <Switcher label="Аналитика" items={['Месяц', 'Год', 'Сравнение']} value={mode} pick={stats} />}
        {!(tab === 3 && mode === 2) && <Navigator value={period} change={isDay ? date : isYear ? annual : change} />}
        {tab === 0 && (
          <div className="fw-grid">
            <div className="fw-stack">
              <button className="fw-card fw-balance" onClick={() => reveal(() => open('accounts'))}>
                <span className="fw-line">
                  На счетах сегодня <b>Счета ›</b>
                </span>
                <strong>{book.accounts.length ? money(total) : '＋ Добавить счёт'}</strong>
                {book.accounts.length > 0 && (
                  <>
                    <span className="fw-line">
                      Платежи до конца месяца<b>{money(due)}</b>
                    </span>
                    <span className="fw-line">
                      Доступно после платежей
                      <b className={total >= due ? 'fw-positive' : 'fw-negative'}>{money(total - due)}</b>
                    </span>
                  </>
                )}
              </button>
              <DailyCard
                c={c}
                period={today}
                edit={() => {
                  page(2);
                  dayMode(true);
                  date(today);
                }}
              />
              <button className="fw-card fw-line" onClick={subscriptions}>
                <span>
                  📅 Подписки <small>{view.list.length ? 'Задачи оплаты в календаре' : 'Добавить задачу оплаты'}</small>
                </span>
                <b>
                  {money(view.list.filter((x) => x.paid && x.day.startsWith(month)).reduce((a, x) => a + x.price, 0))} ›
                </b>
              </button>
              <BalanceTrend c={c} period={month} inspect={inspect} />
              <button className="fw-card" onClick={openPayments}>
                <span className="fw-line">
                  <b>Ближайшие платежи</b>Все ›
                </span>
                {pay.slice(0, 3).map((p) => (
                  <span className="fw-line" key={p.id}>
                    {p.nextDate.slice(5).split('-').reverse().join('.')} · {hidden && p.id.startsWith('subscription:') ? 'Подписка' : p.name}
                    <b>{p.amount === null ? 'Уточнить' : money(cents(p.amount))}</b>
                  </span>
                ))}
              </button>
            </div>
            <div className="fw-stack">
              <Breakdown c={c} period={month} inspect={inspect} compact />
              <section className="fw-card">
                <button className="fw-line" onClick={() => go(1)}>
                  <b>Операции · {monthRows.length}</b>Все ›
                </button>
                <Ledger c={c} actions={actions} list={monthRows.slice(0, 6)} />
                {!monthRows.length && (
                  <button className="fw-link" onClick={() => reveal(add)}>
                    ＋ Добавить первую запись
                  </button>
                )}
              </section>
            </div>
          </div>
        )}
        {tab === 1 && (
          <>
            <div className="fw-line">
              <button className="fw-link" onClick={() => reveal(() => open('transfer'))}>
                ⇄ Перевод
              </button>
              <button className="fw-link" onClick={() => legacy('month')}>
                Импорт отчёта ›
              </button>
            </div>
            <Operations c={c} month={month} actions={actions} />
          </>
        )}
        {tab === 2 &&
          (hidden ? (
            <button onClick={hide}>Показать суммы для работы с планами</button>
          ) : (
            <FinancePlans key={period} c={c} period={period} openPayments={openPayments} />
          ))}
        {tab === 3 && (
          <FinanceStats
            c={c}
            period={period}
            compare={mode === 2}
            yearCompare={() => legacy('compare')}
            choose={(v) => {
              change(v);
              stats(0);
            }}
            inspect={inspect}
          />
        )}
        <small>
          {owner === 'local'
            ? 'Гостевой режим · данные на этом устройстве'
            : 'Планы и подкатегории сохраняются в профиле Play Your Life.'}
        </small>
        {menu === 'subscriptions' && (
          <FinanceSubscriptions
            c={c}
            view={view}
            original={original}
            owner={owner}
            update={update}
            close={closeMenu}
          />
        )}
        {menu === 'menu' && (
          <Sheet title="Все разделы" close={closeMenu}>
            <div className="fw-tiles">
              {shortcuts.map(([title, icon, run]) => (
                <button className="fw-card" key={title} onClick={run}>
                  {icon === '⇄' || icon === '🔔' || icon === '🏷️' || icon === '🏦' ? (
                    <span aria-hidden="true">{icon}</span>
                  ) : (
                    <img alt="" src={menuIconSrc(icon)} />
                  )}
                  {title}
                </button>
              ))}
            </div>
            <button
              className="fw-line"
              onClick={() => {
                jump(0);
                requestAnimationFrame(() => zenPanel.current?.focus());
              }}
            >
              Дзен-мани <b>›</b>
            </button>
            <button onClick={() => jump(0)}>Обзор</button>
            <button onClick={() => reveal(() => open('transfer'))}>Перевод между счетами</button>
            <button onClick={subscriptions}>Подписки в календаре</button>
            <button onClick={() => legacy('month')}>Импорт отчёта и прежний вид</button>
          </Sheet>
        )}
        {menu === 'targets' && <Editor c={c} period={month} id="" goals close={closeMenu} />}
        {menu === 'categories' && (
          <Sheet title="Категории" close={closeMenu}>
            <Navigator value={month} change={change} />
            <Breakdown c={c} period={month} inspect={inspect} />
            <details>
              <summary>Все категории · {categories.length}</summary>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  className="fw-line"
                  onClick={() =>
                    inspect(
                      cat.name,
                      monthRows.filter((x) => x.categoryId === cat.id),
                    )
                  }
                >
                  {cat.icon} {cat.name}
                  <small>{cat.type === 'expense' ? 'Расход' : 'Доход'} ›</small>
                </button>
              ))}
            </details>
          </Sheet>
        )}
        {(menu === 'projects' || menu === 'spheres') && (
          <Sheet title={menu === 'projects' ? 'Проекты' : 'Сферы жизни'} close={closeMenu}>
            <Navigator value={month} change={change} />
            <LifeStats c={c} period={month} inspect={inspect} initial={menu === 'projects' ? 1 : 0} />
          </Sheet>
        )}
        {(menu === 'accounts' || menu === 'transfer') && (
          <FinanceAccounts c={c} transfer={menu === 'transfer'} close={closeMenu} />
        )}
        {detail && (
          <Sheet title={detail.title} close={() => details(null)}>
            <DetailStats c={c} rows={selected} />
            <Ledger c={c} list={selected} actions={actions} />
            {!selected.length && <p>Нет операций.</p>}
          </Sheet>
        )}
      </div>
      <div ref={zenPanel} tabIndex={-1}>
        {zen}
      </div>
    </>
  );
}
