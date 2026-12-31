import { lazy, Suspense, useRef, useState } from 'react';

const FinanceCompare = lazy(() => import('./FinanceCompare'));
import type { Dispatch, SetStateAction } from 'react';
import type { GameState } from '../game';
import {
  MAX_FINANCE_AMOUNT,
  MAX_FINANCE_TRANSACTIONS,
  addCategory,
  addPayment,
  addTransaction,
  categoryBreakdown,
  financeCategories,
  formatRubles as money,
  financeYears,
  isPendingPayment,
  monthTransactions,
  paymentGroupLabels,
  paymentIntervalChoices,
  paymentIntervalLabel,
  payments,
  paymentsDueSoon,
  removePayment,
  removeTransaction,
  sortedPayments,
  daysUntilPayment,
  totals,
  updatePayment,
  updateTransaction,
  importFinanceReport,
  parseFinanceReport,
  yearMonthlySeries,
  yearTransactions,
} from '../finance';
import type {
  FinanceKind,
  FinanceTransaction,
  PaymentEntry,
  PaymentGroup,
  PaymentInput,
  PaymentInterval,
  TransactionInput,
} from '../finance';
import { monthKey, monthLabel, moveMonth, validMonth } from '../monthly';
import { validYear, yearKey, yearLabel } from '../yearReport';
import { matchBrand } from '../brands';
import BrandIcon from '../brandIcons';
import Icon from './Icon';
import ScreenDialog from './ScreenDialog';
import ZenMoneyConnection from './ZenMoneyConnection';
import { isBoolean, useDeviceSetting } from './useDeviceSetting';
import './FinancePage.css';
import { zenDate } from '../zenMoneyProtocol';
import FinanceHub from './FinanceHub';
import { freshBook, validBook, applyCategories } from '../financeBook';
import type { Book } from '../financeBook';

const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
const paymentDayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
function daysLeftLabel(days: number) {
  if (days < 0) return `просрочен на ${Math.abs(days)} ${wordDays(Math.abs(days))}`;
  if (days === 0) return 'сегодня';
  return `через ${days} ${wordDays(days)}`;
}
function wordDays(n: number) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'день';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'дня';
  return 'дней';
}

type View = 'month' | 'year' | 'compare' | 'payments';
const isFinanceView = (value: unknown): value is View => value === 'month' || value === 'year' || value === 'compare' || value === 'payments';
const isFinanceMonth = (value: unknown): value is string => typeof value === 'string' && validMonth(value) && value <= monthKey();
const isFinanceYear = (value: unknown): value is string => typeof value === 'string' && validYear(value) && value <= yearKey();

type FormState = {
  type: FinanceKind;
  amount: string;
  categoryId: string;
  date: string;
  note: string;
};
type FinanceDraft = { id: string | null; form: FormState };
function isFinanceDraft(value: unknown): value is FinanceDraft | null {
  if (value === null) return true;
  if (!value || typeof value !== 'object') return false;
  const draft = value as FinanceDraft;
  const form = draft.form;
  return (draft.id === null || typeof draft.id === 'string') && !!form &&
    (form.type === 'expense' || form.type === 'income') &&
    [form.amount, form.categoryId, form.date, form.note].every(value => typeof value === 'string');
}

function blankForm(type: FinanceKind, date: string, categoryId: string): FormState {
  return { type, amount: '', categoryId, date, note: '' };
}

type PaymentFormState = {
  name: string;
  icon: string;
  amount: string;
  unknown: boolean;
  interval: PaymentInterval;
  nextDate: string;
  group: PaymentGroup;
  autopay: boolean;
  note: string;
};

function blankPaymentForm(date: string): PaymentFormState {
  return { name: '', icon: '💳', amount: '', unknown: false, interval: 1, nextDate: date, group: 'subs', autopay: true, note: '' };
}

const paymentFilterIds: ('all' | PaymentGroup)[] = ['all', 'housing', 'subs', 'credit', 'other'];

/** «Финансы»: личный учёт трат и доходов (реальные деньги). Не связано с лайфкоинами/XP. */
export default function FinancePage({
  state,
  onChange,
  notify,
  accountToken,
  ownerId,
  onProject,
}: {
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  notify: (message: string, action?: { label: string; run: () => void }) => void;
  accountToken?: () => Promise<string>;
  ownerId: string;
  onProject?: (id: string) => void;
}) {
  const [financeTab, setFinanceTab] = useState(0);
  const [classic, setClassic] = useDeviceSetting(`pyl-finance-legacy:${ownerId}`, false, isBoolean);
  const book = state.financeBook ?? freshBook();
  function commit(next: Book) {
    if (!validBook(next)) {
      notify('Проверьте значения и лимиты записей. Изменения не сохранены.');
      return false;
    }
    onChange(current => ({ ...current, financeBook: next }));
    return true;
  }
  const [view, setView] = useDeviceSetting<View>(`pyl-finance-view:${ownerId}`, 'month', isFinanceView);
  const [compareSlot, setCompareSlot] = useState<HTMLDivElement | null>(null);
  const [month, setMonth] = useDeviceSetting(`pyl-finance-month:${ownerId}`, monthKey(), isFinanceMonth);
  const [year, setYear] = useDeviceSetting(`pyl-finance-year:${ownerId}`, yearKey(), isFinanceYear);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [draft, setDraft] = useDeviceSetting<FinanceDraft | null>(`pyl-finance-draft:${ownerId}`, null, isFinanceDraft);
  const [hideAmounts, setHideAmounts] = useDeviceSetting(`pyl-finance-private:${ownerId}`, false, isBoolean);
  const [confirmClose, setConfirmClose] = useState(false);
  const [amountError, setAmountError] = useState('');
  const [readOnly, setReadOnly] = useState<FinanceTransaction>();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const [source, setSource] = useState('');
  const initialForm = useRef<FormState | null>(null);
  const amountField = useRef<HTMLInputElement>(null);
  const ledger = useRef<HTMLElement>(null);
  const displayMoney = (value: number) => hideAmounts ? '••• ₽' : money(value);
  const [newCategoryOpen, setNewCategoryOpen] = useState(false);
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentGroup>('all');
  const [paymentEditId, setPaymentEditId] = useState<string | null>(null);
  const [paymentForm, setPaymentForm] = useState<PaymentFormState | null>(null);

  const categories = financeCategories(state);
  const years = financeYears(state);

  const monthList = monthTransactions(state, month);
  const monthSorted = [...monthList].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt.localeCompare(a.createdAt)));
  const needle = query.trim().toLocaleLowerCase('ru');
  const visibleOperations = monthSorted.filter(transaction =>
    (!kind || transaction.type === kind) &&
    (!category || transaction.categoryId === category) &&
    (!source || (transaction.source === 'zenmoney') === (source === 'zenmoney')) &&
    (!needle || (transaction.note ?? '').toLocaleLowerCase('ru').includes(needle) ||
      (!hideAmounts && (String(transaction.amount).includes(needle.replace(',', '.')) || money(transaction.amount).includes(needle)))),
  );
  const monthTotals = totals(monthList);
  const monthExpenseCount = monthList.filter((t) => t.type === 'expense').length;
  const prevMonthTotals = totals(monthTransactions(state, moveMonth(month, -1)));
  const monthExpenseChange = prevMonthTotals.expense
    ? Math.round(((monthTotals.expense - prevMonthTotals.expense) / prevMonthTotals.expense) * 100)
    : null;
  const monthCategories = categoryBreakdown(state, monthList, 'expense');

  const yearList = yearTransactions(state, year);
  const yearTotals = totals(yearList);
  const yearCategories = categoryBreakdown(state, yearList, 'expense');
  const yearIncomeCategories = categoryBreakdown(state, yearList, 'income');
  const series = yearMonthlySeries(state, year);
  const maxMonthExpense = Math.max(1, ...series.map((m) => m.expense));

  // 0.89.5: дополнительные показатели вкладок «Помесячно», «По году» и «Платежи».
  const savingsRate = (t: { income: number; net: number }) => (t.income > 0 ? `${Math.round((t.net / t.income) * 100)}%` : '—');
  const monthDays = (() => {
    const [y, m] = month.split('-').map(Number);
    const total = new Date(y, m, 0).getDate();
    return month === monthKey() ? new Date().getDate() : total;
  })();
  const monthExpenses = monthList.filter((t) => t.type === 'expense');
  const biggestExpense = monthExpenses.reduce<(typeof monthExpenses)[number] | null>((best, t) => (!best || t.amount > best.amount ? t : best), null);
  const biggestExpenseCategory = biggestExpense ? categories.find((c) => c.id === biggestExpense.categoryId) : undefined;
  const topMonthCategory = monthCategories[0];
  const activeMonths = series.filter((m) => m.expense > 0 || m.income > 0);
  const priciestMonth = activeMonths.reduce<(typeof series)[number] | null>((best, m) => (!best || m.expense > best.expense ? m : best), null);
  const cheapestMonth = activeMonths.filter((m) => m.expense > 0).reduce<(typeof series)[number] | null>((best, m) => (!best || m.expense < best.expense ? m : best), null);
  const plusMonths = activeMonths.filter((m) => m.income - m.expense > 0).length;
  const prevYearTotals = validYear(String(Number(year) - 1)) ? totals(yearTransactions(state, String(Number(year) - 1))) : null;
  const yearExpenseChange = prevYearTotals && prevYearTotals.expense ? Math.round(((yearTotals.expense - prevYearTotals.expense) / prevYearTotals.expense) * 100) : null;
  const avgIncomeMonth = activeMonths.length ? yearTotals.income / activeMonths.length : 0;
  const allPayments = payments(state);
  const filteredPayments = paymentFilter === 'all' ? allPayments : allPayments.filter((p) => p.group === paymentFilter);
  const sortedFilteredPayments = sortedPayments(filteredPayments);
  const dueSoon = paymentsDueSoon(filteredPayments);
  const upcoming = sortedFilteredPayments.find((p) => !isPendingPayment(p));
  const thisMonthPayments = filteredPayments.filter((p) => p.nextDate.slice(0, 7) === monthKey());
  const thisMonthPaymentsTotal = thisMonthPayments.reduce((sum, p) => sum + (p.amount ?? 0), 0);
  const thisMonthPaymentsUnknown = thisMonthPayments.filter((p) => p.amount === null).length;
  const monthlyLoad = filteredPayments.reduce((sum, p) => sum + (p.amount !== null && typeof p.interval === 'number' && p.interval > 0 ? p.amount / p.interval : 0), 0);
  const dueSoonTotal = dueSoon.reduce((sum, p) => sum + (p.amount ?? 0), 0);
  const autopayCount = filteredPayments.filter((p) => p.autopay).length;
  const currentMonthIncome = totals(monthTransactions(state, monthKey())).income;
  const pendingCount = filteredPayments.filter((p) => isPendingPayment(p) || p.amount === null).length;

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function openCreate(type: FinanceKind = 'expense') {
    if (hideAmounts && draft?.id === null) return notify('Сначала покажите суммы');
    const firstOfType = categories.find((c) => c.type === type);
    setEditId(null);
    const today = todayKey();
    const defaultDate = (!classic || view === 'month') && month !== monthKey() ? `${month}-01` : today;
    initialForm.current = blankForm(type, defaultDate, firstOfType?.id ?? '');
    setForm(draft?.id === null ? draft.form : initialForm.current);
  }
  function openEdit(t: FinanceTransaction) {
    if (hideAmounts) return notify('Сначала покажите суммы');
    setEditId(t.id);
    initialForm.current = { type: t.type, amount: String(t.amount), categoryId: t.categoryId, date: t.date, note: t.note ?? '' };
    setForm(draft?.id === t.id ? draft.form : initialForm.current);
  }
  function closeForm() {
    setForm(null);
    setEditId(null);
    setNewCategoryOpen(false);
    setConfirmClose(false);
    setAmountError('');
  }
  function requestClose() {
    if (JSON.stringify(form) !== JSON.stringify(initialForm.current)) setConfirmClose(true);
    else closeForm();
  }
  function save() {
    if (!form) return;
    const amount = Number(form.amount.replace(',', '.'));
    if (!/^\s*\d+(?:[,.]\d{1,2})?\s*$/.test(form.amount) || amount <= 0 || !Number.isFinite(amount) || amount > MAX_FINANCE_AMOUNT) {
      setAmountError('Введите сумму больше нуля, до двух знаков после запятой. Пример — 125,50.');
      amountField.current?.focus();
      return;
    }
    if (!zenDate(form.date) || form.date < '1900-01-01' || form.date > '2200-12-31') {
      setAmountError('Выберите корректную дату.');
      return;
    }
    if (!categories.some(c => c.id === form.categoryId && c.type === form.type)) {
      setAmountError('Выберите категорию.');
      return;
    }
    if (!editId && (state.financeTransactions?.length ?? 0) >= MAX_FINANCE_TRANSACTIONS) {
      setAmountError('Достигнут лимит записей.');
      return;
    }
    const input: TransactionInput = {
      type: form.type,
      amount,
      categoryId: form.categoryId,
      date: form.date,
      note: form.note.trim() || undefined,
    };
    try {
      onChange(current => {
        if (!editId) return addTransaction(current, input);
        const updated = updateTransaction(current, editId, input);
        const saved = updated.financeBook;
        if (!saved || !saved.details.some(d => d.id === editId)) return updated;
        const details = saved.details.map(d => d.id === editId ? { ...d, category: input.categoryId } : d);
        return { ...updated, financeBook: { ...saved, details } };
      });
      if (!classic) { setMonth(input.date.slice(0, 7)); setFinanceTab(1); }
      notify(editId ? 'Запись обновлена' : 'Запись добавлена');
      if (draft?.id === editId) setDraft(null);
      closeForm();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Проверь сумму, категорию и дату.');
    }
  }
  function remove(id: string) {
    const record = (state.financeTransactions ?? []).find(transaction => transaction.id === id);
    if (!record || record.source === 'zenmoney') return;
    const detail = book.details.find(d => d.id === id);
    onChange(current => {
      const updated = removeTransaction(current, id);
      const saved = current.financeBook;
      if (!saved || !detail) return updated;
      return { ...updated, financeBook: { ...saved, details: saved.details.filter(d => d.id !== id) } };
    });
    notify('Запись удалена', {
      label: 'Отменить',
      run: () => {
        onChange(current => {
          const transactions = current.financeTransactions ?? [];
          return transactions.length >= MAX_FINANCE_TRANSACTIONS || transactions.some(transaction => transaction.id === id)
            ? current
            : { ...current, financeTransactions: [...transactions, record],
                ...(detail && current.financeBook && !current.financeBook.details.some(d => d.id === id)
                  ? { financeBook: { ...current.financeBook, details: [...current.financeBook.details, detail] } } : {}) };
        });
      },
    });
    if (editId === id) closeForm();
  }
  function createCategory(name: string, icon: string, type: FinanceKind) {
    if (!name.trim()) return;
    onChange((s) => addCategory(s, { name, icon, type }));
    setNewCategoryOpen(false);
  }

  const recentCategories = Array.from(new Set((state.financeTransactions ?? [])
    .filter(transaction => transaction.type === form?.type)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(transaction => transaction.categoryId)));
  const recency = new Map(recentCategories.slice(0, 5).map((id, index) => [id, index]));
  const formCategories = form ? categories.filter((c) => c.type === form.type)
    .sort((a, b) => (recency.get(a.id) ?? 5) - (recency.get(b.id) ?? 5)) : [];

  function openCreatePayment() {
    setPaymentEditId(null);
    const blank = blankPaymentForm(todayKey());
    setPaymentForm(paymentFilter === 'all' ? blank : { ...blank, group: paymentFilter });
  }
  function openEditPayment(p: PaymentEntry) {
    if (hideAmounts) return notify('Сначала покажите суммы');
    setPaymentEditId(p.id);
    setPaymentForm({
      name: p.name,
      icon: p.icon,
      amount: p.amount === null ? '' : String(p.amount),
      unknown: p.nextDate === '',
      interval: p.interval,
      nextDate: p.nextDate || todayKey(),
      group: p.group,
      autopay: p.autopay,
      note: p.note ?? '',
    });
  }
  function closePaymentForm() {
    setPaymentForm(null);
    setPaymentEditId(null);
  }
  function savePayment() {
    if (!paymentForm) return;
    const input: PaymentInput = {
      name: paymentForm.name,
      icon: paymentForm.icon,
      amount: paymentForm.unknown || !paymentForm.amount ? null : Number(paymentForm.amount.replace(',', '.')),
      interval: paymentForm.unknown ? 'unknown' : paymentForm.interval,
      nextDate: paymentForm.unknown ? '' : paymentForm.nextDate,
      group: paymentForm.group,
      autopay: paymentForm.autopay,
      note: paymentForm.note.trim() || undefined,
    };
    try {
      onChange((s) => (paymentEditId ? updatePayment(s, paymentEditId, input) : addPayment(s, input)));
      notify(paymentEditId ? 'Платёж обновлён' : 'Платёж добавлен в реестр');
      closePaymentForm();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Проверь название, сумму, период и дату.');
    }
  }
  function removePaymentEntry(id: string) {
    onChange((s) => removePayment(s, id));
    notify('Платёж удалён из реестра');
    if (paymentEditId === id) closePaymentForm();
  }

  async function importReport(file: File) {
    try {
      const report = parseFinanceReport(await file.text());
      let added = 0;
      onChange((s) => { const result = importFinanceReport(s, report); added = result.added; return result.state; });
      const years = [...new Set(report.items.map((i) => i.month.slice(0, 4)))].sort();
      setYear(years[years.length - 1]);
      setView('year');
      notify(`Импортировано записей: ${added || report.items.length}. Годы: ${years[0]}–${years[years.length - 1]}.`);
    } catch (e) {
      notify((e as Error).message);
    }
  }

  return (
    <div className="fin">
      {!classic ? (
        <FinanceHub state={state} update={onChange} tab={financeTab} page={setFinanceTab} owner={ownerId} book={book} commit={commit} notify={notify}
          month={month} change={setMonth} hidden={hideAmounts} hide={() => setHideAmounts(!hideAmounts)}
          actions={{ edit: t => openEdit(applyCategories([t], book, categories)[0]), remove, createCategory, openProject: onProject }}
          add={() => openCreate('expense')} legacy={next => {
            setPaymentFilter(next === 'credits' ? 'credit' : 'all');
            setView(next === 'credits' ? 'payments' : next);
            setClassic(true);
          }}
          zen={<ZenMoneyConnection ownerId={ownerId} state={state} onChange={onChange} accountToken={accountToken} hideAmounts={hideAmounts} />}
        />
      ) : <>
      <button className="text-button" onClick={() => { setClassic(false); setFinanceTab(0); }}>← К обзору финансов</button>
      <small>В прежних отчётах показаны исходные категории без разбивки Play Your Life.</small>
      <div className="fin-top">
        <div className="fin-tabs" role="tablist" aria-label="Раздел">
          <button type="button" role="tab" aria-label="Помесячно" aria-selected={view === 'month'} className={view === 'month' ? 'active' : ''} onClick={() => setView('month')}><span className="fin-wide-label">Помесячно</span><span className="fin-short-label">Месяц</span></button>
          <button type="button" role="tab" aria-selected={view === 'year'} className={view === 'year' ? 'active' : ''} onClick={() => setView('year')}>По году</button>
          <button type="button" role="tab" aria-label="Сравнение" aria-selected={view === 'compare'} className={view === 'compare' ? 'active' : ''} onClick={() => setView('compare')}><span className="fin-wide-label">Сравнение</span><span className="fin-short-label">Сравнить</span></button>
          <button type="button" role="tab" aria-selected={view === 'payments'} className={view === 'payments' ? 'active' : ''} onClick={() => setView('payments')}>Платежи</button>
        </div>
        <button type="button" className="text-button fin-privacy" aria-pressed={hideAmounts} onClick={() => setHideAmounts(!hideAmounts)}>{hideAmounts ? 'Показать суммы' : 'Скрыть суммы'}</button>
        {view === 'month' && (
          <div className="fin-nav fin-month-nav">
            <button className="icon-button outlined" aria-label="Предыдущий месяц" onClick={() => setMonth(moveMonth(month, -1))}>←</button>
            <b>{monthLabel(month)}</b>
            <button className="icon-button outlined" aria-label="Следующий месяц" disabled={month >= monthKey()} onClick={() => { const next = moveMonth(month, 1); if (validMonth(next) && next <= monthKey()) setMonth(next); }}>→</button>
          </div>
        )}
        {view === 'compare' && <div className="fin-nav fin-compare-slot" ref={setCompareSlot} />}
        {view === 'year' && (
          <div className="fin-nav">
            <label className="fin-year-select">
              <span>Год</span>
              <select aria-label="Выбрать год" value={year} onChange={(e) => validYear(e.target.value) && setYear(e.target.value)}>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          </div>
        )}
        {view === 'payments' ? (
          <button type="button" className="primary-button fin-add" onClick={openCreatePayment}>
            <Icon name="plus" size={16} /> Добавить платёж
          </button>
        ) : (
          <span className="fin-top-actions">
            <label className="secondary-button fin-import" title="Файл личного отчёта (JSON), подготовленный из таблицы Excel">
              Импорт отчёта
              <input type="file" accept="application/json,.json" className="visually-hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importReport(file); }} />
            </label>
            <button type="button" className="primary-button fin-add" onClick={() => openCreate('expense')}>
              <Icon name="plus" size={16} /> Добавить запись
            </button>
          </span>
        )}
      </div>

      {view === 'month' && (<button type="button" className="text-button fin-jump" onClick={() => {
            ledger.current?.focus({ preventScroll: true });
            ledger.current?.scrollIntoView({ block: 'start' });
          }}>К операциям ↓</button>)}
      <ZenMoneyConnection ownerId={ownerId} state={state} onChange={onChange} accountToken={accountToken} hideAmounts={hideAmounts} />

      {view === 'month' ? (
        <>
          <div className="fin-kpis fin-month-kpis">
            <div className="panel fin-kpi fin-kpi-expense">
              <span>Траты за месяц</span>
              <b>{displayMoney(monthTotals.expense)}</b>
              <em>{monthExpenseChange === null ? 'нет данных за прошлый месяц' : `${monthExpenseChange >= 0 ? '+' : ''}${monthExpenseChange}% к прошлому`}</em>
            </div>
            <div className="panel fin-kpi fin-kpi-income">
              <span>Доход за месяц</span>
              <b>{displayMoney(monthTotals.income)}</b>
              <em>{monthTotals.incomeCount} {wordRecords(monthTotals.incomeCount)}</em>
            </div>
            <div className="panel fin-kpi fin-kpi-net">
              <span>Остаток</span>
              <b className={monthTotals.net < 0 ? 'negative' : ''}>{monthTotals.net >= 0 ? '+' : ''}{displayMoney(monthTotals.net)}</b>
              <em>доход минус траты</em>
            </div>
          </div>

          <section className="panel fin-list" tabIndex={-1} ref={ledger}>
            <div className="section-heading">
              <div><h2>Операции</h2><p>{monthLabel(month)}, последние сверху</p></div>
              <span className="count-chip">{visibleOperations.length}</span>
            </div>
            {monthSorted.length > 0 && <details className="fin-operations-filter">
              <summary>Поиск и фильтры</summary>
              <div>
                <input type="search" aria-label="Поиск операций" placeholder={hideAmounts ? 'Заметка' : 'Заметка или сумма'} value={query} onChange={event => setQuery(event.target.value)} />
                <select aria-label="Категория операций" value={category} onChange={event => setCategory(event.target.value)}><option value="">Все категории</option>{categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select>
                <select aria-label="Вид операций" value={kind} onChange={event => setKind(event.target.value)}><option value="">Все операции</option><option value="expense">Расходы</option><option value="income">Доходы</option></select>
                <select aria-label="Источник операций" value={source} onChange={event => setSource(event.target.value)}><option value="">Все источники</option><option value="manual">Ручные записи</option><option value="zenmoney">Дзен-мани</option></select>
                <button type="button" className="text-button" onClick={() => { setQuery(''); setKind(''); setCategory(''); setSource(''); }}>Сбросить фильтры</button>
              </div>
            </details>}
            {visibleOperations.length === 0 ? (
              <p className="fin-empty">{monthSorted.length ? 'По этим условиям операций нет.' : 'Пока нет записей за этот месяц. Добавь первую трату или доход.'}</p>
            ) : (
              <div className="fin-rows">
                {visibleOperations.map((t) => {
                  const category = categories.find((c) => c.id === t.categoryId);
                  const imported = t.source === 'zenmoney';
                  return (
                    <div className="fin-row fin-operation" key={t.id}>
                      <button className="fin-row-main" type="button" onClick={() => imported ? setReadOnly(t) : openEdit(t)}>
                        <span className="fin-row-icon" aria-hidden="true">{category?.icon ?? '❔'}</span>
                        <span className="fin-row-text">
                          <strong>{category?.name ?? 'Без категории'}</strong>
                          <small>{dayLabel(t.date)}{t.note ? ` · ${t.note}` : ''}{imported ? ' · Дзен-мани' : ''}</small>
                        </span>
                        <span className={t.type === 'expense' ? 'fin-row-amount negative' : 'fin-row-amount positive'}>
                          {t.type === 'expense' ? '−' : '+'}{displayMoney(t.amount)}
                        </span>
                      </button>
                      {!imported && <details className="fin-operation-menu">
                        <summary aria-label={`Действия с записью: ${category?.name ?? 'Без категории'} ${displayMoney(t.amount)}`}>⋯</summary>
                        <button type="button" className="text-button" onClick={event => {
                          event.currentTarget.closest('details')?.removeAttribute('open');
                          remove(t.id);
                        }}>Удалить запись</button>
                      </details>}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <div className="fin-kpis fin-kpis-more">
            <div className="panel fin-kpi fin-kpi-avg"><span>Средняя трата</span><b>{monthExpenseCount ? displayMoney(monthTotals.expense / monthExpenseCount) : '—'}</b><em>{monthExpenseCount ? `по ${monthExpenseCount} ${wordRecords(monthExpenseCount)}` : 'трат пока нет'}</em></div>
            <div className="panel fin-kpi"><span>Норма сбережений</span><b>{savingsRate(monthTotals)}</b><em>какая доля дохода осталась</em></div>
            <div className="panel fin-kpi"><span>Тратишь в день</span><b>{displayMoney(monthTotals.expense / Math.max(1, monthDays))}</b><em>в среднем за {monthDays} {wordDays(monthDays)}</em></div>
            <div className="panel fin-kpi"><span>Крупнейшая трата</span><b>{biggestExpense ? displayMoney(biggestExpense.amount) : '—'}</b><em>{biggestExpense ? `${biggestExpenseCategory?.name ?? 'Без категории'} · ${dayLabel(biggestExpense.date)}` : 'трат пока нет'}</em></div>
            <div className="panel fin-kpi"><span>Главная статья</span><b>{topMonthCategory ? `${topMonthCategory.category.icon} ${Math.round(topMonthCategory.share * 100)}%` : '—'}</b><em>{topMonthCategory ? topMonthCategory.category.name : 'трат пока нет'}</em></div>
          </div>

          <CategoryBreakdown formatAmount={displayMoney} title="На что ушли траты" rows={monthCategories} total={monthTotals.expense} />
        </>
      ) : view === 'compare' ? (
        <Suspense fallback={<p role="status">Считаем сравнение…</p>}>
          <FinanceCompare formatAmount={displayMoney} state={state} slot={compareSlot} />
        </Suspense>
      ) : view === 'year' ? (
        <>
          <div className="fin-kpis">
            <div className="panel fin-kpi fin-kpi-expense">
              <span>Траты за {yearLabel(year)}</span>
              <b>{displayMoney(yearTotals.expense)}</b>
              <em>в среднем {displayMoney(yearTotals.expense / 12)} в месяц</em>
            </div>
            <div className="panel fin-kpi fin-kpi-income">
              <span>Доход за {yearLabel(year)}</span>
              <b>{displayMoney(yearTotals.income)}</b>
              <em>{yearTotals.incomeCount} {wordRecords(yearTotals.incomeCount)}</em>
            </div>
            <div className="panel fin-kpi fin-kpi-net">
              <span>Остаток</span>
              <b className={yearTotals.net < 0 ? 'negative' : ''}>{yearTotals.net >= 0 ? '+' : ''}{displayMoney(yearTotals.net)}</b>
              <em>доход минус траты</em>
            </div>
            <div className="panel fin-kpi fin-kpi-plus"><span>Месяцев в плюсе</span><b>{activeMonths.length ? `${plusMonths} из ${activeMonths.length}` : '—'}</b><em>доход больше трат</em></div>
            <div className="panel fin-kpi fin-kpi-avg"><span>Остаток в среднем</span><b className={activeMonths.length && yearTotals.net < 0 ? 'negative' : ''}>{activeMonths.length ? `${yearTotals.net >= 0 ? '+' : ''}${displayMoney(yearTotals.net / activeMonths.length)}` : '—'}</b><em>{activeMonths.length ? 'в месяц с записями' : 'данных пока нет'}</em></div>
          </div>

          <div className="fin-kpis fin-kpis-more">
            <div className="panel fin-kpi"><span>Норма сбережений</span><b>{savingsRate(yearTotals)}</b><em>доля дохода, оставшаяся за год</em></div>
            <div className="panel fin-kpi"><span>К прошлому году</span><b className={yearExpenseChange !== null && yearExpenseChange > 0 ? 'negative' : ''}>{yearExpenseChange === null ? '—' : `${yearExpenseChange >= 0 ? '+' : ''}${yearExpenseChange}%`}</b><em>{yearExpenseChange === null ? 'нет данных за прошлый год' : 'изменение трат'}</em></div>
            <div className="panel fin-kpi"><span>Самый дорогой месяц</span><b>{priciestMonth ? displayMoney(priciestMonth.expense) : '—'}</b><em>{priciestMonth ? priciestMonth.label : 'данных пока нет'}</em></div>
            <div className="panel fin-kpi"><span>Самый экономный месяц</span><b>{cheapestMonth ? displayMoney(cheapestMonth.expense) : '—'}</b><em>{cheapestMonth ? cheapestMonth.label : 'данных пока нет'}</em></div>
            <div className="panel fin-kpi"><span>Средний доход в месяц</span><b>{activeMonths.length ? displayMoney(avgIncomeMonth) : '—'}</b><em>по {activeMonths.length} {activeMonths.length === 1 ? 'месяцу' : 'месяцам'} с записями</em></div>
          </div>

          <section className="panel fin-chart">
            <div className="section-heading">
              <div><h2>Траты по месяцам</h2><p>{yearLabel(year)}</p></div>
            </div>
            <div className="fin-bars" role="img" aria-label={`Траты по месяцам ${yearLabel(year)}`}>
              {series.map((m) => (
                <button
                  type="button"
                  key={m.month}
                  className={`fin-bar${m.month === month ? ' current' : ''}`}
                  title={`${m.label}: траты ${displayMoney(m.expense)}, доход ${displayMoney(m.income)}`}
                  onClick={() => { setMonth(m.month); setView('month'); }}
                >
                  <span className="fin-bar-track"><i style={{ height: `${(m.expense / maxMonthExpense) * 100}%` }} /></span>
                  <small>{m.label.slice(0, 3)}</small>
                </button>
              ))}
            </div>
          </section>

          <CategoryBreakdown formatAmount={displayMoney} title="На что ушли траты за год" rows={yearCategories} total={yearTotals.expense} />
          <CategoryBreakdown formatAmount={displayMoney} title="Откуда пришли доходы" rows={yearIncomeCategories} total={yearTotals.income} empty="Доходов пока нет." />
        </>
      ) : (
        <>
          {paymentFilter !== 'all' && <h2>{paymentGroupLabels[paymentFilter]}</h2>}
          {dueSoon.length > 0 && (
            <section className="fin-soon">
              <h2>Ближайшие 7 дней</h2>
              <div className="fin-soon-strip">
                {dueSoon.map((p) => (
                  <div className="fin-soon-item" key={p.id}>
                    <span aria-hidden="true">{p.icon}</span>
                    <span className="fin-soon-text">
                      <strong>{p.name}</strong>
                      <small>{p.amount === null ? 'уточнить' : displayMoney(p.amount)} · {daysLeftLabel(daysUntilPayment(p.nextDate))}</small>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="fin-kpis">
            <div className="panel fin-kpi">
              <span>Следующий платёж</span>
              <b>{upcoming ? (upcoming.amount === null ? 'уточнить' : displayMoney(upcoming.amount)) : '—'}</b>
              <em>{upcoming ? `${paymentDayLabel(upcoming.nextDate)} · ${upcoming.name}` : 'реестр пуст'}</em>
            </div>
            <div className="panel fin-kpi">
              <span>Платежи в этом месяце</span>
              <b>{thisMonthPayments.length ? displayMoney(thisMonthPaymentsTotal) : '—'}</b>
              <em>
                {thisMonthPayments.length
                  ? `${thisMonthPayments.length} ${wordRecords(thisMonthPayments.length)}${thisMonthPaymentsUnknown ? `, ${thisMonthPaymentsUnknown} без суммы` : ''}`
                  : 'в этом месяце платежей нет'}
              </em>
            </div>
            <div className="panel fin-kpi">
              <span>Платежей в реестре</span>
              <b>{filteredPayments.length}</b>
              <em>регулярных и разовых</em>
            </div>
            <div className="panel fin-kpi fin-kpi-avg">
              <span>Нагрузка за год</span>
              <b>{monthlyLoad ? displayMoney(monthlyLoad * 12) : '—'}</b>
              <em>{monthlyLoad ? 'регулярные платежи за 12 месяцев' : 'регулярных платежей нет'}</em>
            </div>
          </div>

          <div className="fin-kpis fin-kpis-more">
            <div className="panel fin-kpi"><span>Нагрузка в месяц</span><b>{monthlyLoad ? displayMoney(monthlyLoad) : '—'}</b><em>регулярные платежи в пересчёте на месяц</em></div>
            <div className="panel fin-kpi"><span>Ближайшие 7 дней</span><b>{dueSoon.length ? displayMoney(dueSoonTotal) : '—'}</b><em>{dueSoon.length ? `${dueSoon.length} ${wordRecords(dueSoon.length)}` : 'платежей нет'}</em></div>
            <div className="panel fin-kpi"><span>Доля от дохода</span><b>{currentMonthIncome > 0 && monthlyLoad ? `${Math.round((monthlyLoad / currentMonthIncome) * 100)}%` : '—'}</b><em>{currentMonthIncome > 0 ? 'нагрузка к доходу этого месяца' : 'нет дохода за этот месяц'}</em></div>
            <div className="panel fin-kpi"><span>Автоплатежи</span><b>{filteredPayments.length ? `${autopayCount} из ${filteredPayments.length}` : '—'}</b><em>{pendingCount ? `уточнить: ${pendingCount}` : 'все суммы и даты известны'}</em></div>
          </div>

          <section className="panel fin-list">
            <div className="section-heading">
              <div><h2>Реестр</h2><p>Коммуналка, подписки и другие обязательства</p></div>
              <span className="count-chip">{filteredPayments.length}</span>
            </div>
            <div className="fin-payment-filters">
              {paymentFilterIds.map((id) => (
                <button
                  type="button"
                  key={id}
                  className={paymentFilter === id ? 'active' : ''}
                  onClick={() => setPaymentFilter(id)}
                >
                  {id === 'all' ? 'Все' : paymentGroupLabels[id]}
                </button>
              ))}
            </div>
            {sortedFilteredPayments.length === 0 ? (
              <p className="fin-empty">Пока нет платежей в этой категории. Добавь первый.</p>
            ) : (
              <div className="fin-rows">
                {sortedFilteredPayments.map((p) => {
                  const pending = isPendingPayment(p);
                  const days = daysUntilPayment(p.nextDate);
                  const editing = paymentEditId === p.id && paymentForm;
                  return (
                    <div className="fin-payment-row" key={p.id}>
                      <div className="fin-row">
                        <button type="button" className="fin-row-main" onClick={() => (editing ? closePaymentForm() : openEditPayment(p))}>
                          {matchBrand(p.name) ? (
                            <span className="fin-row-icon fin-brand-icon" aria-hidden="true">
                              <BrandIcon name={p.name} size={17} />
                            </span>
                          ) : (
                            <span className="fin-row-icon" aria-hidden="true">{p.icon}</span>
                          )}
                          <span className="fin-row-text">
                            <strong>{p.name}</strong>
                            <small>
                              {pending
                                ? '⏳ ждёт синхронизации'
                                : `след. платёж ${paymentDayLabel(p.nextDate)} · ${p.autopay ? 'автосписание' : 'вручную'}`}
                            </small>
                          </span>
                          <span className="fin-payment-meta">
                            <span className="fin-payment-meta-top">
                              <span className="fin-payment-badge">{paymentIntervalLabel(p.interval)}</span>
                              <span className={pending ? 'fin-payment-status' : days < 0 ? 'fin-payment-status negative' : 'fin-payment-status'}>
                                {pending ? 'ждёт' : daysLeftLabel(days)}
                              </span>
                            </span>
                            <strong className={p.amount === null ? 'fin-payment-amount unknown' : 'fin-payment-amount'}>
                              {p.amount === null ? 'уточнить' : displayMoney(p.amount)}
                            </strong>
                          </span>
                        </button>
                        <button type="button" className="icon-button" aria-label={`Удалить платёж: ${p.name}`} onClick={() => removePaymentEntry(p.id)}>
                          <Icon name="trash" size={16} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      </>}
      {form && (
        <ScreenDialog className="fin-modal-backdrop" label={editId ? 'Изменить запись' : 'Новая запись'} onClose={requestClose}>
          <section className="panel fin-modal">
            <div className="section-heading">
              <h2>{editId ? 'Изменить запись' : 'Новая запись'}</h2>
              <button type="button" className="icon-button" aria-label="Закрыть" onClick={requestClose}><Icon name="close" size={18} /></button>
            </div>
            <div className="fin-modal-content">
              <div className="fin-type-toggle" role="group" aria-label="Тип записи">
                <button type="button" className={form.type === 'expense' ? 'active' : ''} onClick={() => setForm({ ...form, type: 'expense', categoryId: categories.find((c) => c.type === 'expense')?.id ?? '' })}>Трата</button>
                <button type="button" className={form.type === 'income' ? 'active' : ''} onClick={() => setForm({ ...form, type: 'income', categoryId: categories.find((c) => c.type === 'income')?.id ?? '' })}>Доход</button>
              </div>
              <label className="fin-field fin-amount-field">Сумма, ₽
                <input ref={amountField} inputMode="decimal" placeholder="0" value={form.amount} onChange={(e) => { setAmountError(''); setForm({ ...form, amount: e.target.value }); }} aria-invalid={!!amountError} aria-describedby={amountError ? 'finance-amount-error' : undefined} autoFocus />
                {amountError && <span id="finance-amount-error" role="alert">{amountError}</span>}
              </label>
              <label className="fin-field">Дата
                <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </label>
              <div className="fin-field">
                <span>Категория</span>
                <div className="fin-category-grid">
                  {formCategories.map((c) => (
                    <button type="button" key={c.id} className={c.id === form.categoryId ? 'active' : ''} onClick={() => setForm({ ...form, categoryId: c.id })}>
                      <span aria-hidden="true">{c.icon}</span>{c.name}
                    </button>
                  ))}
                  <button type="button" className="fin-new-category" onClick={() => setNewCategoryOpen(true)}>
                    <Icon name="plus" size={14} /> Своя
                  </button>
                </div>
              </div>
              {newCategoryOpen && (
                <NewCategoryForm type={form.type} onCancel={() => setNewCategoryOpen(false)} onCreate={createCategory} />
              )}
              <label className="fin-field">Заметка (необязательно)
                <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={300} placeholder="Например, магазин или повод" />
              </label>
            </div>
            <div className="fin-modal-actions">
              {editId && <button type="button" className="icon-button outlined" aria-label="Удалить запись" onClick={() => remove(editId)}><Icon name="trash" size={16} /></button>}
              {confirmClose ? <>
                <p role="status">Сохранить введённые данные как черновик?</p>
                <button type="button" className="primary-button" onClick={() => { setDraft({ id: editId, form }); closeForm(); }}>Сохранить черновик</button>
                <button type="button" className="secondary-button" onClick={() => { if (draft?.id === editId) setDraft(null); closeForm(); }}>Закрыть без сохранения</button>
                <button type="button" className="text-button" onClick={() => setConfirmClose(false)}>Продолжить ввод</button>
              </> : <>
                <button type="button" className="secondary-button" onClick={requestClose}>Отмена</button>
                <button type="button" className="primary-button" disabled={!form.categoryId} onClick={save}>{editId ? 'Сохранить' : 'Добавить'}</button>
              </>}
            </div>
          </section>
        </ScreenDialog>
      )}
      {readOnly && <ScreenDialog className="quick-task-dialog" label="Операция из Дзен-мани" onClose={() => setReadOnly(undefined)}>
        <section className="panel quick-task-form fin-import-details">
          <h2>Операция из Дзен-мани</h2>
          <dl>
            <dt>Сумма</dt><dd>{displayMoney(readOnly.amount)}</dd>
            <dt>Дата</dt><dd>{readOnly.date.split('-').reverse().join('.')}</dd>
            <dt>Категория</dt><dd>{categories.find(item => item.id === readOnly.categoryId)?.name ?? 'Без категории'}</dd>
            {readOnly.note && <><dt>Заметка</dt><dd>{readOnly.note}</dd></>}
          </dl>
          <button type="button" className="secondary-button" onClick={() => setReadOnly(undefined)}>Закрыть</button>
        </section>
      </ScreenDialog>}

      {paymentForm && (
        <ScreenDialog className="fin-modal-backdrop" label={paymentEditId ? 'Изменить платёж' : 'Новый платёж'} onClose={closePaymentForm}>
          <section className="panel fin-modal">
            <div className="section-heading">
              <h2>{paymentEditId ? 'Изменить платёж' : 'Новый платёж'}</h2>
              <button type="button" className="icon-button" aria-label="Закрыть" onClick={closePaymentForm}><Icon name="close" size={18} /></button>
            </div>
            <div className="fin-modal-content">
              <label className="fin-field">Название
                <input value={paymentForm.name} onChange={(e) => setPaymentForm({ ...paymentForm, name: e.target.value })} maxLength={60} placeholder="Например, VPN" autoFocus />
              </label>
              <label className="fin-field">Иконка (эмодзи)
                <input value={paymentForm.icon} onChange={(e) => setPaymentForm({ ...paymentForm, icon: e.target.value })} maxLength={4} className="fin-icon-input" />
              </label>
              <div className="fin-field">
                <span>Группа</span>
                <div className="fin-category-grid">
                  {(['housing', 'subs', 'credit', 'other'] as PaymentGroup[]).map((g) => (
                    <button type="button" key={g} className={paymentForm.group === g ? 'active' : ''} onClick={() => setPaymentForm({ ...paymentForm, group: g })}>
                      {paymentGroupLabels[g]}
                    </button>
                  ))}
                </div>
              </div>
              <label className="fin-checkbox">
                <input type="checkbox" checked={paymentForm.unknown} onChange={(e) => setPaymentForm({ ...paymentForm, unknown: e.target.checked })} />
                Сумма и дата пока не известны (например, ждёт синхронизации с другим сервисом)
              </label>
              {!paymentForm.unknown && (
                <>
                  <label className="fin-field">Сумма, ₽ (необязательно, если пока не известна)
                    <input inputMode="decimal" placeholder="уточнить" value={paymentForm.amount} onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })} />
                  </label>
                  <div className="fin-field">
                    <span>Периодичность</span>
                    <div className="fin-category-grid">
                      {paymentIntervalChoices.map((c) => (
                        <button type="button" key={String(c.interval)} className={paymentForm.interval === c.interval ? 'active' : ''} onClick={() => setPaymentForm({ ...paymentForm, interval: c.interval })}>
                          {c.label}
                        </button>
                      ))}
                      <button type="button" className={paymentForm.interval === 'unknown' ? 'active' : ''} onClick={() => setPaymentForm({ ...paymentForm, interval: 'unknown' })}>
                        Уточнить период
                      </button>
                    </div>
                  </div>
                  <label className="fin-field">Следующий платёж
                    <input type="date" value={paymentForm.nextDate} onChange={(e) => setPaymentForm({ ...paymentForm, nextDate: e.target.value })} />
                  </label>
                  <label className="fin-checkbox">
                    <input type="checkbox" checked={paymentForm.autopay} onChange={(e) => setPaymentForm({ ...paymentForm, autopay: e.target.checked })} />
                    Списывается автоматически
                  </label>
                </>
              )}
              <label className="fin-field">Заметка (необязательно)
                <input value={paymentForm.note} onChange={(e) => setPaymentForm({ ...paymentForm, note: e.target.value })} maxLength={300} />
              </label>
            </div>
            <div className="fin-modal-actions">
              {paymentEditId && <button type="button" className="icon-button outlined" aria-label="Удалить платёж" onClick={() => removePaymentEntry(paymentEditId)}><Icon name="trash" size={16} /></button>}
              <button type="button" className="secondary-button" onClick={closePaymentForm}>Отмена</button>
              <button type="button" className="primary-button" disabled={!paymentForm.name.trim()} onClick={savePayment}>{paymentEditId ? 'Сохранить' : 'Добавить'}</button>
            </div>
          </section>
        </ScreenDialog>
      )}
    </div>
  );
}

function wordRecords(n: number) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'запись';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'записи';
  return 'записей';
}

function CategoryBreakdown({
  title,
  rows,
  total,
  formatAmount,
  empty = 'Трат пока нет.',
}: {
  title: string;
  rows: ReturnType<typeof categoryBreakdown>;
  total: number;
  empty?: string;
  formatAmount: (value: number) => string;
}) {
  return (
    <section className="panel fin-categories">
      <div className="section-heading">
        <div><h2>{title}</h2><p>Всего {formatAmount(total)}</p></div>
      </div>
      {rows.length === 0 ? (
        <p className="fin-empty">{empty}</p>
      ) : (
        <div className="fin-category-list">
          {rows.map((row) => (
            <div className="fin-category-row" key={row.category.id}>
              <span className="fin-category-name"><i aria-hidden="true">{row.category.icon}</i>{row.category.name}</span>
              <div className="fin-category-track"><i style={{ width: `${row.share}%` }} /></div>
              <strong>{formatAmount(row.amount)}</strong>
              <b>{Math.round(row.share)}%</b>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function NewCategoryForm({
  type,
  onCancel,
  onCreate,
}: {
  type: FinanceKind;
  onCancel: () => void;
  onCreate: (name: string, icon: string, type: FinanceKind) => void;
}) {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('🏷️');
  return (
    <div className="fin-new-category-form">
      <input value={icon} onChange={(e) => setIcon(e.target.value)} maxLength={4} aria-label="Иконка категории" className="fin-icon-input" />
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Название категории" aria-label="Название категории" autoFocus />
      <button type="button" className="icon-button outlined" aria-label="Отмена" onClick={onCancel}><Icon name="close" size={14} /></button>
      <button type="button" className="primary-button" disabled={!name.trim()} onClick={() => onCreate(name, icon, type)}>Добавить</button>
    </div>
  );
}
