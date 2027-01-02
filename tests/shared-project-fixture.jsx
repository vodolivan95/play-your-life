import { createRoot } from 'react-dom/client';
import SharedTasksPanel from '../src/components/SharedTasksPanel';

const host = document.createElement('div');
host.id = 'shared-fixture';
document.body.prepend(host);
createRoot(host).render(
  ['owner', 'partner'].map(userId => (
    <div key={userId} data-member={userId}>
      <SharedTasksPanel projectsOnly database={{}} savedId="pair" userId={userId} userName={userId}
        projectSource={{ goals: userId === 'owner' ? [{ sphere: 'together' }] : [], quests: [] }}
        onLink={() => { throw new Error('Already linked'); }} />
    </div>
  ))
);
