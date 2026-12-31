import { useState } from 'react';
import { spheres } from '../game';
import type { FinanceTransaction as Row, FinanceKind } from '../finance';
import { MAX_FINANCE_CATEGORIES, transactions } from '../finance';
import { balance, cents, merchant, isUnsorted, validParts, sumParts, signed } from '../financeBook';
import type { Detail } from '../financeBook';
import { useAttachments } from '../attachments/controller';
import { Amount, Parts, Sheet, Switcher } from './FinanceKit';
import type { Context } from './FinanceKit';

export function FinanceAccounts({ c, close, transfer = false }: { c: Context; close: () => void; transfer?: boolean }) {
  const { book: b, rows, today, money, commit } = c;
  const [name, naming] = useState(''),
    [value, amount] = useState(0),
    [debt, owe] = useState(false);
  const [from, setFrom] = useState(b.accounts[0]?.id || ''),
    [to, setTo] = useState(b.accounts[1]?.id || ''),
    [date, setDate] = useState(today);
  const [edit, setEdit] = useState('');
  const [transferAmount, setTransferAmount] = useState(0);
  const [move, setMove] = useState(transfer && b.accounts.length > 1);
  const wallets = b.accounts;
  return (
    <Sheet title={move ? 'Перевод' : 'Счета'} close={close}>
      <Switcher
        label="Управление счетами"
        items={['Счета', 'Перевод']}
        value={Number(move)}
        pick={(i) => setMove(!!i)}
      />
      {move ? (
        <>
          {wallets.length < 2 ? (
            <button className="fw-link" onClick={() => setMove(false)}>
              Добавьте два счёта для перевода
            </button>
          ) : (
            <>
              {[from, to].map((v, i) => (
                <label key={i}>
                  {i ? 'Куда' : 'Откуда'}
                  <select value={v} onChange={(e) => (i ? setTo : setFrom)(e.target.value)}>
                    {wallets.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <input aria-label="Дата перевода" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              <label className="fw-line">
                Сумма <Amount label="Сумма перевода" value={transferAmount} change={setTransferAmount} />
              </label>
              <small>Перевод меняет только остатки на счетах.</small>
              <button
                className="fw-primary"
                disabled={!date || !(transferAmount > 0) || !from || !to || from === to}
                onClick={() => {
                  if (
                    commit({
                      ...b,
                      transfers: [...b.transfers, { id: crypto.randomUUID(), date, from, to, cents: transferAmount }],
                    })
                  )
                    close();
                }}
              >
                Сохранить перевод
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <p>Начальный остаток указывается до всех записанных операций. Записи без счёта относятся к первому счёту.</p>
          {wallets.map((x) => (
            <div className="fw-line" key={x.id}>
              <label>
                <input
                  type="checkbox"
                  checked={x.included}
                  onChange={() =>
                    commit({ ...b, accounts: wallets.map((a) => (a === x ? { ...a, included: !a.included } : a)) })
                  }
                />{' '}
                {x.name}
              </label>
              <button
                onClick={() => {
                  setEdit(x.id);
                  naming(x.name);
                  amount(Math.abs(x.opening));
                  owe(x.opening < 0);
                }}
              >
                {money(balance(b, rows, today, x.id))} ✎
              </button>
            </div>
          ))}
          {wallets.length > 0 && <small>Галочка включает счёт в доступный баланс.</small>}
          <input placeholder="Название счёта" value={name} onChange={(e) => naming(e.target.value)} maxLength={50} />
          <label className="fw-line">
            Начальный остаток <Amount label="Начальный остаток" value={value} change={amount} />
          </label>
          <label>
            <input type="checkbox" checked={debt} onChange={(e) => owe(e.target.checked)} /> Отрицательный остаток
          </label>
          <button
            className="fw-primary"
            disabled={
              !name.trim() || !Number.isFinite(value) || wallets.some((x) => x.id !== edit && x.name === name.trim())
            }
            onClick={() => {
              const item = {
                id: edit || crypto.randomUUID(),
                name: name.trim(),
                opening: debt ? -value : value,
                included: wallets.find((x) => x.id === edit)?.included ?? true,
              };
              if (
                commit({ ...b, accounts: edit ? wallets.map((a) => (a.id === edit ? item : a)) : [...wallets, item] })
              ) {
                naming('');
                amount(0);
                setEdit('');
                owe(false);
                if (!from) setFrom(item.id);
                else if (!to) setTo(item.id);
              }
            }}
          >
            {edit ? 'Сохранить счёт' : '＋ Добавить счёт'}
          </button>
        </>
      )}
    </Sheet>
  );
}
type Actions = {
  openProject?: (id: string) => void;
  createCategory: (name: string, icon: string, kind: FinanceKind) => void;
  remove: (id: string) => void;
  edit: (t: Row) => void;
};
function Entry({ c, row, close, actions }: { c: Context; row: Row; close: () => void; actions: Actions }) {
  const { book, state, money, commit } = c;
  const { files, jobs, remote } = useAttachments();
  const base = transactions(state).find((x) => x.id === row.id)!;
  const initial = book.details.find((d) => d.id === row.id);
  const [draft, set] = useState<Detail>(
    () =>
      initial ??
      c.subscriptionLinks.get(row.id) ?? {
        id: row.id,
        category: row.categoryId,
        account: '',
        sphere: '',
        goal: '',
        stage: '',
        task: '',
        parts: [],
        comment: '',
        skipDay: false,
      },
  );
  const [original] = useState({ amount: row.amount, type: row.type, category: base.categoryId });
  const changed = original.amount !== row.amount || original.type !== row.type || original.category !== base.categoryId;
  const patch = (x: Partial<Detail>) => set({ ...draft, ...x });
  const imported = row.source === 'zenmoney';
  const key = merchant(base);
  const [remember, keep] = useState(book.rules.some((r) => r.kind === row.type && r.merchant === key));
  const [pick, show] = useState(false),
    [search, find] = useState(''),
    [filter, select] = useState(0);
  const [favorite, fav] = useState(book.favorites);
  const [busy, wait] = useState(false);
  const [split, toggle] = useState(draft.parts.length > 0);
  const category = c.categories.find((x) => x.id === draft.category);
  const selected = state.goals.find((x) => x.id === draft.goal);
  const parts = draft.parts;
  const invalid = !!parts.length && (!validParts(parts) || sumParts(parts) !== cents(row.amount));
  const names = [
    ...new Set([
      ...book.subs.filter((x) => x.category === draft.category).map((x) => x.name),
      ...book.plans.filter((p) => p.category === draft.category).flatMap((p) => p.parts.map((x) => x.name)),
      ...book.details.filter((x) => x.category === draft.category).flatMap((x) => x.parts.map((p) => p.name)),
    ]),
  ];
  const receipt = jobs.find((j) => j.meta.id === draft.receipt)?.meta ?? remote.find((m) => m.id === draft.receipt);
  function save() {
    if (invalid || changed || !category) return;
    const details = book.details.filter((d) => d.id !== row.id);
    const rules = book.rules.filter((x) => x.kind !== row.type || x.merchant !== key);
    if (key && remember) rules.push({ kind: row.type, merchant: key, category: category.id });
    const additions = parts
      .filter(
        (p) =>
          !book.subs.some((x) => x.category === draft.category && x.name.toLowerCase() === p.name.trim().toLowerCase()),
      )
      .map((x) => ({ category: draft.category, name: x.name.trim() }));
    if (
      commit({
        ...book,
        rules,
        subs: [...book.subs, ...additions],
        favorites: favorite,
        details: [...details, { ...draft, parts: parts.map((x) => ({ ...x, name: x.name.trim() })) }],
      })
    )
      close();
  }
  const recent = Array.from(new Set(c.rows.filter((x) => x.type === row.type).map((x) => x.categoryId))).slice(0, 6);
  return (
    <Sheet title={imported ? 'Операция из Дзен-мани' : 'Операция'} close={close}>
      <div className="fw-line">
        <strong>{row.note || category?.name}</strong>
        <b className={row.type === 'expense' ? 'fw-negative' : 'fw-positive'}>{money(signed(row))}</b>
      </div>
      <small>
        {row.date.split('-').reverse().join('.')} ·{' '}
        {imported ? 'Исходная запись Дзен-мани доступна для чтения' : 'Ручная запись'}
      </small>
      {book.accounts.length > 0 && (
        <label>
          Счёт
          <select value={draft.account} onChange={(e) => patch({ account: e.target.value })}>
            <option value="">Основной · {book.accounts[0].name}</option>
            {book.accounts.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <button className="fw-card fw-line" onClick={() => show(!pick)}>
        Категория{' '}
        <b>
          {category?.icon} {category?.name || 'Выбрать'} ⌄
        </b>
      </button>
      {pick && (
        <section className="fw-card">
          <input
            type="search"
            placeholder="Поиск или название категории"
            value={search}
            maxLength={40}
            onChange={(e) => find(e.target.value)}
          />
          <Switcher label="Категории" items={['Все', 'Избранные', 'Недавние']} value={filter} pick={select} />
          {c.categories
            .filter(
              (x) =>
                x.type === row.type &&
                x.name.toLowerCase().includes(search.trim().toLowerCase()) &&
                (!filter || (filter === 1 ? favorite : recent).includes(x.id)),
            )
            .map((x) => (
              <div className="fw-line" key={x.id}>
                <button
                  onClick={() => {
                    patch({ category: x.id });
                    show(false);
                  }}
                >
                  {x.icon} {x.name} {x.id === draft.category ? '✓' : ''}
                </button>
                <button
                  aria-label={'Избранное ' + x.name}
                  onClick={() =>
                    fav(favorite.includes(x.id) ? favorite.filter((f) => f !== x.id) : [...favorite, x.id])
                  }
                >
                  {favorite.includes(x.id) ? '⭐' : '☆'}
                </button>
              </div>
            ))}
          {search.trim() &&
            c.categories.length < MAX_FINANCE_CATEGORIES &&
            !c.categories.some((x) => x.type === row.type && x.name.toLowerCase() === search.trim().toLowerCase()) && (
              <button
                className="fw-link"
                onClick={() => {
                  actions.createCategory(search.trim(), '🏷️', row.type);
                  select(0);
                }}
              >
                ＋ Создать «{search.trim()}»
              </button>
            )}
        </section>
      )}
      {key && (
        <label>
          <input type="checkbox" checked={remember} onChange={(e) => keep(e.target.checked)} /> Запомнить для новых
          записей без категории с таким же названием
        </label>
      )}
      {!split ? (
        <button
          className="fw-link"
          onClick={() => {
            toggle(true);
            patch({ parts: [{ name: '', cents: cents(row.amount) }] });
          }}
        >
          Разделить по подкатегориям
        </button>
      ) : (
        <Parts parts={parts} change={(parts) => patch({ parts })} names={names} limit={cents(row.amount)} />
      )}
      {invalid && <small className="fw-negative">Сверьте разбивку с суммой операции.</small>}
      <section className="fw-card">
        <h3>Связи в Play Your Life</h3>
        <label>
          Сфера
          <select
            value={draft.sphere}
            onChange={(e) => patch({ sphere: e.target.value, goal: '', stage: '', task: '' })}
          >
            <option value="">Без сферы</option>
            {spheres.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Проект
          <select
            value={draft.goal}
            onChange={(e) =>
              patch({
                goal: e.target.value,
                sphere: state.goals.find((g) => g.id === e.target.value)?.sphere || draft.sphere,
                stage: '',
                task: '',
              })
            }
          >
            <option value="">Без проекта</option>
            {state.goals
              .filter((x) => !draft.sphere || x.sphere === draft.sphere)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
          </select>
        </label>
        {!!selected?.stages?.length && (
          <label>
            Этап
            <select value={draft.stage} onChange={(e) => patch({ stage: e.target.value, task: '' })}>
              <option value="">Без этапа</option>
              {selected.stages.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Задача
          <select
            value={draft.task}
            onChange={(e) => {
              const task = state.quests.find((q) => q.id === e.target.value);
              patch({
                task: e.target.value,
                ...(task ? { sphere: task.sphere, goal: task.goalId || '', stage: task.stageId || '' } : {}),
              });
            }}
          >
            <option value="">Без задачи</option>
            {state.quests
              .filter(
                (x) =>
                  (!draft.sphere || x.sphere === draft.sphere) &&
                  (!draft.goal || x.goalId === draft.goal) &&
                  (!draft.stage || x.stageId === draft.stage),
              )
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
          </select>
        </label>
      </section>
      <input
        placeholder="Комментарий"
        value={draft.comment}
        maxLength={300}
        onChange={(e) => patch({ comment: e.target.value })}
      />
      {draft.receipt ? (
        <button
          className="fw-link"
          onClick={() => void files.download(draft.receipt!, receipt?.name || 'Чек').catch((e) => c.notify(e.message))}
        >
          Скачать чек
        </button>
      ) : (
        <label>
          Прикрепить чек · файлы сферы «Финансы»
          <input
            type="file"
            accept="image/*,application/pdf"
            disabled={busy}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              wait(true);
              try {
                const ref = await files.add({ kind: 'sphere', sphere: 'finance', key: 'finance' }, f);
                set((prev) => ({ ...prev, receipt: ref.id }));
              } catch {
                c.notify('Не удалось добавить чек');
              } finally {
                wait(false);
              }
            }}
          />
        </label>
      )}
      {row.type === 'expense' && (
        <label>
          <input type="checkbox" checked={draft.skipDay} onChange={(e) => patch({ skipDay: e.target.checked })} />{' '}
          Исключить из дневного лимита
        </label>
      )}
      <small>
        Разбивка и выбор категории остаются в Play Your Life. Обратная отправка в Дзен-мани пока недоступна.
      </small>
      {changed && <p role="alert">Операция обновилась. Откройте её заново.</p>}
      <button
        className="fw-primary"
        disabled={invalid || changed || busy || category?.type !== row.type}
        onClick={save}
      >
        Сохранить
      </button>
      {!imported && (
        <div className="fw-line">
          <button
            onClick={() => {
              close();
              actions.edit(base);
            }}
          >
            Изменить сумму и дату
          </button>
          <button
            className="fw-negative"
            onClick={() => {
              if (window.confirm('Удалить запись?')) {
                close();
                actions.remove(row.id);
              }
            }}
          >
            Удалить
          </button>
        </div>
      )}
    </Sheet>
  );
}
export function Ledger({ c, list, actions }: { c: Context; list: Row[]; actions: Actions }) {
  const [current, open] = useState('');
  const row = c.rows.find((x) => x.id === current);
  const meta = new Map(c.book.details.map((d) => [d.id, d]));
  return (
    <div className="fin-list">
      {list.map((x) => {
        const d = meta.get(x.id),
          cat = c.categories.find((k) => k.id === x.categoryId);
        const project = c.state.goals.find((g) => g.id === (d?.goal || c.subscriptionLinks.get(x.id)?.goal));
        return (
          <div key={x.id} className="fin-row fw-entry">
            <button
              className="fin-row-main fw-cat"
              onClick={() =>
                c.hidden
                  ? c.notify('Сначала покажите суммы')
                  : x.id.startsWith('subscription:')
                    ? c.subscriptions()
                    : open(x.id)
              }
            >
              <span className="fw-ico">{cat?.icon || '🏷️'}</span>
              <span>
                <b>{c.hidden && x.id.startsWith('subscription:') ? 'Подписка' : x.note || cat?.name || 'Без категории'}</b>
                <small>
                  {isUnsorted(x) ? 'Выбрать категорию' : cat?.name} ·{' '}
                  {x.id.startsWith('subscription:')
                    ? 'Оплата по задаче'
                    : x.source === 'zenmoney'
                      ? 'Дзен-мани'
                      : c.book.accounts.find((a) => a.id === d?.account)?.name || c.book.accounts[0]?.name || 'Вручную'}
                </small>
                {!!d?.parts.length && (
                  <small className="fw-pill">
                    {sumParts(d.parts) !== cents(x.amount) ? 'Сверить разбивку' : 'Подкатегории · ' + d.parts.length}
                  </small>
                )}
              </span>
              <b className={x.type === 'expense' ? 'fw-negative' : 'fw-positive'}>{c.money(signed(x))}</b>
            </button>
            {project && actions.openProject && (
              <button className="fw-link" onClick={() => actions.openProject?.(project.id)}>
                📂 {project.name}
              </button>
            )}
          </div>
        );
      })}
      {row && <Entry key={row.id} c={c} row={row} actions={actions} close={() => open('')} />}
    </div>
  );
}
