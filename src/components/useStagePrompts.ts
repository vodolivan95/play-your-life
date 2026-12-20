import { createContext, useEffect, useRef, useState } from 'react';
import { newlyFinishedStages, resolveStage } from '../stagePrompts';
import type { StageTarget } from '../stagePrompts';
import type { GameState } from '../game';

export const StagePromptContext = createContext<(target: StageTarget) => void>(() => {});

export function useStagePrompts(state: GameState) {
  const previous = useRef(state);
  const [queue, setQueue] = useState<StageTarget[]>([]);
  useEffect(() => {
    const added = newlyFinishedStages(previous.current, state);
    previous.current = state;
    if (!added.length && !queue.some(t => !resolveStage(state, t))) return;
    queueMicrotask(() => setQueue(current => {
      const updated = current.filter(t => resolveStage(state, t));
      for (const target of added)
        if (!updated.some(t => t.goalId === target.goalId && t.stageId === target.stageId)) updated.push(target);
      return updated;
    }));
  }, [state, queue]);
  return {
    active: queue[0],
    open: (target: StageTarget) => setQueue([target]),
    close: () => setQueue(current => current.slice(1)),
  };
}
