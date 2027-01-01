import { useState } from 'react';
import type { ReactNode } from 'react';
import type { GameState } from '../game';
import type { Book, Part } from '../financeBook';
import { parseMoney, sumParts, validParts } from '../financeBook';
import type { FinanceTransaction as Row, FinanceCategory } from '../finance';
import { formatRubles } from '../finance';
import ScreenDialog from './ScreenDialog';
export type Context = {
  state: GameState;
  subscriptionLinks: Map<string, import('../financeBook').Detail>;
  subscriptions: () => void;
  book: Book;
  rows: Row[];
  categories: FinanceCategory[];
  commit: (b: Book) => boolean;
  money: (n: number) => string;
  notify: (msg: string) => void;
  today: string;
  hidden: boolean;
};
export function Sheet({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  return (
    <ScreenDialog className="fw-layer" label={title} onClose={close}>
      <section className="fw fw-sheet">
        <header className="fw-line">
          <h2>{title}</h2>
          <button aria-label="Закрыть" onClick={close}>
            ✕
          </button>
        </header>
        {children}
      </section>
    </ScreenDialog>
  );
}
export function Switcher({
  items,
  value,
  pick,
  label,
}: {
  items: string[];
  value: number;
  pick: (i: number) => void;
  label: string;
}) {
  return (
    <div className="fw-switch" role="group" aria-label={label}>
      {items.map((s, i) => (
        <button key={s} aria-pressed={i === value} onClick={() => pick(i)}>
          {s}
        </button>
      ))}
    </div>
  );
}
export function Amount({ label, value, change }: { label: string; value: number; change: (n: number) => void }) {
  const [raw, setRaw] = useState(value ? String(value / 100).replace('.', ',') : '');
  const [last, setLast] = useState(value);
  if (!Object.is(last, value)) {
    setLast(value);
    setRaw(value ? String(value / 100).replace('.', ',') : '');
  }
  return (
    <input
      aria-label={label}
      aria-invalid={!Number.isFinite(value)}
      placeholder="0 ₽"
      className="fw-num"
      inputMode="decimal"
      value={raw}
      maxLength={14}
      onChange={(e) => {
        const s = e.target.value;
        const n = s ? parseMoney(s) : 0;
        setLast(n);
        setRaw(s);
        change(n);
      }}
    />
  );
}
export function Meter({ value, max }: { value: number; max: number }) {
  const pct = max ? Math.round((value / max) * 100) : 0;
  return (
    <span className="fw-meter">
      <i
        style={{
          width: Math.min(100, Math.max(0, pct)) + '%',
          background: pct > 100 ? 'var(--fw-red)' : pct >= 80 ? '#ffb931' : undefined,
        }}
      />
      <b>{pct}%</b>
    </span>
  );
}
export function Parts({
  parts,
  limit,
  change,
  names,
  spent,
  required = true,
}: {
  parts: Part[];
  limit: number;
  change: (p: Part[]) => void;
  names: string[];
  spent?: (name: string) => number;
  required?: boolean;
}) {
  const left = limit - sumParts(parts);
  return (
    <section className="fw-card">
      <div className="fw-line">
        <h3>Подкатегории</h3>
        <small className="fw-pill">Play Your Life</small>
      </div>
      <datalist id="fw-names">
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {parts.map((p, i) => {
        const set = (patch: Partial<Part>) => change(parts.map((old, j) => (j === i ? { ...old, ...patch } : old)));
        return (
          <div key={i}>
            <div className="fw-line">
              <input
                list="fw-names"
                aria-label={'Подкатегория ' + (i + 1)}
                placeholder="Название"
                maxLength={60}
                value={p.name}
                onChange={(e) => set({ name: e.target.value })}
              />
              <Amount label={'Сумма ' + (i + 1)} value={p.cents} change={(cents) => set({ cents })} />
              <button aria-label={'Убрать ' + (i + 1)} onClick={() => change(parts.filter((_, j) => i !== j))}>
                ×
              </button>
            </div>
            {spent && p.name && <small>Потрачено {formatRubles(spent(p.name) / 100)}</small>}
            {left > 0 && i === parts.length - 1 && (
              <button className="fw-link" onClick={() => set({ cents: p.cents + left })}>
                Весь остаток · {formatRubles(left / 100)}
              </button>
            )}
          </div>
        );
      })}
      <button
        className="fw-link"
        disabled={parts.length >= 100}
        onClick={() => change([...parts, { name: '', cents: 0 }])}
      >
        ＋ Добавить подкатегорию
      </button>
      {parts.length > 0 && (
        <small className={left < 0 ? 'fw-negative' : ''}>
          {!validParts(parts)
            ? 'Нужны разные названия и положительные суммы'
            : !Number.isFinite(left)
              ? 'Проверь сумму'
              : left === 0
                ? '✓ Распределено полностью'
                : (left < 0 ? 'Превышение' : required ? 'Осталось распределить' : 'Свободно') +
                  ' · ' +
                  formatRubles(Math.abs(left) / 100)}
        </small>
      )}
    </section>
  );
}
export function Navigator({ value, change }: { value: string; change: (key: string) => void }) {
  const year = value.length === 4,
    day = value.length === 10;
  const label = year
    ? value + ' год'
    : new Date((day ? value : value + '-01') + 'T12:00:00')
        .toLocaleDateString('ru-RU', { ...(day ? { day: 'numeric' } : {}), month: 'long', year: 'numeric' })
        .replace(/ г\.$/, '');
  function step(delta: number) {
    const [y, m, d] = value.split('-').map(Number);
    const next = new Date(
      Date.UTC(y + (year ? delta : 0), (m || 1) - 1 + (!year && !day ? delta : 0), (d || 1) + (day ? delta : 0)),
    )
      .toISOString()
      .slice(0, value.length);
    if (+next.slice(0, 4) >= 1900 && +next.slice(0, 4) <= 2200) change(next);
  }
  return (
    <div className="fw-period">
      <button aria-label="Предыдущий период" onClick={() => step(-1)}>
        ‹
      </button>
      <label>
        {label}
        {year ? (
          <select aria-label="Выбрать год" value={value} onChange={(e) => change(e.target.value)}>
            {Array.from({ length: 301 }, (_, i) => (
              <option key={i}>{2200 - i}</option>
            ))}
          </select>
        ) : (
          <input
            aria-label="Выбрать период"
            type={day ? 'date' : 'month'}
            required={day}
            min={year ? '1900' : day ? '1900-01-01' : '1900-01'}
            max={year ? '2200' : day ? '2200-12-31' : '2200-12'}
            value={value}
            onClick={(e) => {
              try {
                if (!day) e.currentTarget.showPicker?.();
              } catch {
                /* native input */
              }
            }}
            onChange={(e) => {
              const v = e.target.value;
              if (
                e.target.validity.valid &&
                v.length === value.length &&
                +v.slice(0, 4) >= 1900 &&
                +v.slice(0, 4) <= 2200
              )
                change(v);
            }}
          />
        )}
      </label>
      <button aria-label="Следующий период" onClick={() => step(1)}>
        ›
      </button>
    </div>
  );
}
