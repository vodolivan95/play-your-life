import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import TaskAlerts from '../../src/components/TaskAlerts';
import type { GameState } from '../../src/game';

const device = window as Window & {
  notificationOwner: string;
  notificationSeed: GameState;
  notificationConfirmed: boolean;
  confirmTaskAlertSnapshot?: () => void;
  receiveTaskAlertSnapshot?: (state: GameState) => void;
};

export function Receiver() {
  const [state, setState] = useState(device.notificationSeed);
  const [confirmed, setConfirmed] = useState(device.notificationConfirmed);
  useEffect(() => {
    device.receiveTaskAlertSnapshot = setState;
    device.confirmTaskAlertSnapshot = () => setConfirmed(true);
    return () => { delete device.receiveTaskAlertSnapshot; delete device.confirmTaskAlertSnapshot; };
  }, []);
  return <TaskAlerts owner={device.notificationOwner} confirmed={confirmed} state={state} onChange={setState} onOpen={() => {}} onFinish={() => undefined} notify={() => {}} />;
}

createRoot(document.getElementById('root')!).render(<Receiver />);
