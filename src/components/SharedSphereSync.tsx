import { useEffect, useRef, useState } from 'react';
import type { Firestore } from 'firebase/firestore';
import type { ImportInput } from '../sharedProjectImport';
import { syncSharedSphere } from '../sharedProjectCopies';

export default function SharedSphereSync({ database, spaceId, userId, goals, quests }: ImportInput & {
  database: Firestore; spaceId: string; userId: string;
}) {
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const ids = JSON.stringify(goals.filter(goal => goal.sphere === 'together').map(goal => goal.id).sort());
  const source = useRef({ goals, quests });
  useEffect(() => { source.current = { goals, quests }; }, [source, goals, quests]);
  useEffect(() => {
    let cancelled = false;
    const retry = () => setAttempt(value => value + 1);
    const timer = window.setTimeout(async () => {
      try {
        await syncSharedSphere(database, spaceId, userId, source.current, () => cancelled);
        if (!cancelled) setError('');
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error && reason.message.startsWith('Не перенесены')
          ? reason.message : 'Не удалось перенести проекты совместной сферы.');
      }
    }, 250);
    window.addEventListener('online', retry);
    return () => { cancelled = true; window.clearTimeout(timer); window.removeEventListener('online', retry); };
  }, [database, spaceId, userId, ids, attempt, source]);
  return error ? <div role="alert" className="panel">{error} <button type="button" className="text-button"
    onClick={() => setAttempt(value => value + 1)}>Повторить перенос</button></div> : null;
}
