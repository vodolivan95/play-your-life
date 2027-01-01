import { createRoot } from 'react-dom/client';
import SharedProjectCard from '../src/components/SharedProjectCard';
import SharedProjectWorkspace from '../src/components/SharedProjectWorkspace';

const host = document.createElement('div');
host.id = 'shared-fixture';
document.body.prepend(host);
createRoot(host).render(
  <SharedProjectCard kind="copy" name="Общий ремонт" done={1} total={2}>
    <SharedProjectWorkspace project="Общий ремонт"
      stages={[{ id: '0', name: 'Электрика' }, { id: '1', name: 'Отделка' }]}
      tasks={[{ id: '0', stageId: '0', name: 'Выбрать розетки', done: false },
        { id: '1', stageId: null, name: 'Сверить смету', done: true }]} />
  </SharedProjectCard>
);
