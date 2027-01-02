import { useEffect, useRef, useId, useState } from 'react';
import type { ReactNode, CSSProperties } from 'react';
import GameArt from './GameArt';
import Icon from './Icon';
import { spheres } from '../game';
import './GoalsOverview.css';
import './GoalWorkspace.css';
import './SharedProjectCard.css';

const sphere = spheres.find(item => item.id === 'together')!;

export default function SharedProjectCard({ name, done, total, kind, children, open, onOpen }: {
  name: string;
  done: number;
  total: number;
  kind: 'editable' | 'copy';
  children?: ReactNode;
  open?: boolean;
  onOpen?: () => void;
}) {
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const showing = open ?? expanded;
  const toggle = onOpen ?? (() => setExpanded(value => !value));
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element || !showing) return;
    element.showModal();
    return () => element.close();
  }, [showing]);
  const progress = total ? Math.round(100 * done / total) : 0;
  return <section className="gl-card shared-project-card" aria-label={name} style={{ '--gl-color': sphere.color } as CSSProperties}>
    <div className="gl-head">
      <span className="sphere-icon gl-icon"><GameArt kind={sphere.id} /></span>
      <div className="gl-title"><h2><button type="button" className="goal-title-link" onClick={toggle}
        aria-expanded={showing} aria-controls={showing && children ? panelId : undefined}>{name}</button></h2></div>
    </div>
    <div className="gl-tags"><span className="gl-tag">{sphere.name}</span>
      <span className="gl-tag">{kind === 'copy' ? 'Копия · просмотр' : 'Общий проект'}</span></div>
    <div className="gl-card-bottom">
      <div className="gl-progress">
        <div className="gl-progress-label"><span>{done} из {total} задач</span><b>{progress}%</b></div>
        <div className="gl-bar" role="progressbar" aria-label={`Прогресс проекта «${name}»`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <span style={{ width: `${progress}%` }} />
        </div>
      </div>
      <div className="gl-foot"><div className="gl-card-actions">
        <button type="button" className="primary-button gl-plan" onClick={toggle} aria-expanded={showing}
          aria-controls={showing && children ? panelId : undefined}>{showing ? 'Свернуть проект' : 'Открыть проект'} <Icon name="arrow" size={16} /></button>
      </div></div>
    </div>
    {children && showing && <dialog ref={dialog} id={panelId} aria-label={name}
      className="shared-full-screen app-page-goals" onCancel={event => { event.preventDefault(); toggle(); }}>
      <header className="shared-screen-bar"><span>{kind === 'copy' ? 'Копия · просмотр' : 'Общий проект'}</span>
        <button type="button" className="text-button" onClick={toggle}>Закрыть</button></header>
      {children}
    </dialog>}
  </section>;
}
