import { useState } from 'react';
import { completeQuest } from '../game';
import type { GameState } from '../game';
import { saveGoal } from '../planning';
import { saveCustomQuest } from '../personalQuests';
import { subscriptionDetail, subscriptionProjects, subscriptionView } from '../financeSubscriptions';
import type { Subscription } from '../financeSubscriptions';
import { validBook } from '../financeBook';
import { Amount, Sheet } from './FinanceKit';
import type { Context } from './FinanceKit';
import { zenDate } from '../zenMoneyProtocol';

export type SubscriptionActions = { original: GameState; owner: string; update: (state: GameState) => void };
function Price({ c, item }: { c: Context; item: Subscription }) {
  const [price, set] = useState(item.price || item.suggestion);
  const seed = subscriptionDetail(item.task);
  const meta = c.book.details.find((x) => x.id === seed.id) ?? seed;
  return (
    <div className="fw-line">
      <Amount label="Стоимость подписки" value={price} change={set} />
      <button
        disabled={!(price > 0) || price === item.price}
        onClick={() =>
          c.commit({ ...c.book, details: [...c.book.details.filter((x) => x.id !== seed.id), { ...meta, price }] })
        }
      >
        {item.suggestion && !item.price && price === item.suggestion ? 'Взять сумму из платежей' : 'Сохранить сумму'}
      </button>
    </div>
  );
}

export default function FinanceSubscriptions({
  c,
  view,
  original,
  owner,
  update,
  close,
}: SubscriptionActions & { c: Context; view: ReturnType<typeof subscriptionView>; close: () => void }) {
  const [name, setName] = useState(''),
    [price, setPrice] = useState(0),
    [day, setDay] = useState(c.today),
    [time, setTime] = useState('10:00');
  const [goal, choose] = useState(view.projects[0]?.id || ''),
    [monthly, repeat] = useState(true),
    [offset, warn] = useState(0);
  const [error, fail] = useState(''),
    [show, form] = useState(false);
  function add() {
    try {
      let saved = original;
      if (!view.projects.length)
        saved = saveGoal(saved, { sphere: 'finance', name: 'Подписки', target: 100, reward: 100 });
      const goalId = goal || subscriptionProjects(saved)[0]?.id;
      const dueAt = day + 'T' + time;
      if (!goalId || !zenDate(day) || !time || !(price > 0) || !name.trim()) throw Error('Проверьте поля подписки');
      if (
        view.list.some(
          (x) => x.task.name.trim().toLowerCase() === name.trim().toLowerCase() && x.task.dueAt?.slice(0, 10) === day,
        )
      )
        throw Error('Такая подписка на эту дату уже есть');
      const id = crypto.randomUUID();
      saved = saveCustomQuest(
        saved,
        {
          goalId,
          name: name.trim(),
          sphere: 'finance',
          difficulty: 'Simple',
          dueAt,
          tickTickSync: false,
          repeat: monthly ? 'monthly' : undefined,
          details: { reminders: offset < 0 ? [] : [offset] },
        },
        owner,
        id,
      );
      const task = saved.quests.find((x) => x.id === id);
      if (!task) throw Error('Не удалось создать задачу');
      const financeBook = { ...c.book, details: [...c.book.details, { ...subscriptionDetail(task), price }] };
      if (!validBook(financeBook)) throw Error('Проверьте сумму или количество записей');
      update({ ...saved, financeBook });
      choose(goalId);
      setName('');
      setPrice(0);
      form(false);
      fail('');
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Не удалось добавить подписку');
    }
  }
  function finish(item: Subscription) {
    if (
      !window.confirm(
        item.match
          ? 'Отметить задачу выполненной? Расход уже учтён.'
          : 'Подтвердить оплату сегодня на ' + c.money(item.price) + ' и завершить задачу?',
      )
    )
      return;
    try {
      const next = completeQuest(original, item.task.id);
      if (!next.quests.find((x) => x.id === item.task.id)?.done)
        throw Error('Задача пока недоступна для завершения. Проверьте проект и зависимости.');
      update(next);
      fail('');
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Не удалось завершить задачу');
    }
  }
  return (
    <Sheet title="Подписки" close={close}>
      <p>
        Одна задача в календаре и в плане расходов. Когда отметите оплату, сумма попадёт в расходы. Повтор создаст
        следующую задачу.
      </p>
      <button
        className="fw-primary"
        onClick={() => {
          form(!show);
          fail('');
        }}
      >
        {show ? 'Свернуть' : '＋ Подписка в календарь'}
      </button>
      {show && (
        <section className="fw-card">
          {!view.projects.length ? (
            <small>В сфере «Финансы» будет создан проект «Подписки».</small>
          ) : (
            <label>
              Проект
              <select value={goal} onChange={(e) => choose(e.target.value)}>
                {view.projects.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <input
            placeholder="Название подписки"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <label className="fw-line">
            Стоимость, ₽ <Amount label="Стоимость, ₽" value={price} change={setPrice} />
          </label>
          <div className="fw-line">
            <label>
              Дата оплаты
              <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            </label>
            <label>
              Время
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          </div>
          <label>
            Напомнить
            <select value={offset} onChange={(e) => warn(+e.target.value)}>
              <option value="0">В момент оплаты</option>
              <option value="60">За час</option>
              <option value="1440">За сутки</option>
              <option value="-1">Не напоминать</option>
            </select>
          </label>
          <label>
            <input type="checkbox" checked={monthly} onChange={(e) => repeat(e.target.checked)} /> Повторять ежемесячно
          </label>
          <button className="fw-primary" disabled={!name.trim() || !(price > 0) || !day || !time} onClick={add}>
            Создать задачу оплаты
          </button>
        </section>
      )}
      {error && (
        <p role="alert" className="fw-negative">
          {error}
        </p>
      )}
      <small>
        Для связи со списанием выберите задачу в карточке операции. Совпадения по названию, сумме и дате учитываются
        автоматически.
      </small>
      {view.list.map((item) => (
        <details key={item.task.id} className="fw-card">
          <summary>
            {item.task.name} · {item.price ? c.money(item.price) : 'Указать сумму'}
            <small>
              {item.day ? item.day.split('-').reverse().join('.') : 'Без даты'} ·{' '}
              {item.match
                ? 'Уже есть операция'
                : item.paid
                  ? 'Оплачено'
                  : item.task.done
                    ? 'Задача выполнена'
                    : 'Запланировано'}
            </small>
          </summary>
          {!item.match && <Price c={c} item={item} />}
          {!item.task.done && (
            <button className="fw-link" disabled={!item.price} onClick={() => finish(item)}>
              {item.match ? 'Завершить задачу' : 'Отметить оплату'}
            </button>
          )}
        </details>
      ))}
    </Sheet>
  );
}
