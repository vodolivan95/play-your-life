import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import TaskAlerts from '../../src/components/TaskAlerts';
import type { GameState } from '../../src/game';

const device = window as Window & {
  notificationOwner: string;
  notificationSeed: GameState;
  receiveTaskAlertSnapshot?: (state: GameState) => void;
};

function Receiver() {
  const [state, setState] = useState(device.notificationSeed);
  useEffect(() => {
    device.receiveTaskAlertSnapshot = setState;
    return () => { delete device.receiveTaskAlertSnapshot; };
  }, []);
  return <TaskAlerts owner={device.notificationOwner} state={state} onChange={setState} onOpen={() => {}} onFinish={() => undefined} notify={() => {}} />;
}

createRoot(document.getElementById('root')!).render(<Receiver />);
