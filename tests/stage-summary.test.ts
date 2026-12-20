import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newAccountGame } from '../src/accountGame.ts';
import { completeQuest, reopenQuest, removeQuest } from '../src/game.ts';
import { saveGoal, saveStage, saveTask } from '../src/planning.ts';
import { startFocus, finishFocus } from '../src/focusSessions.ts';
import { newlyFinishedStages, resolveStage } from '../src/stagePrompts.ts';
import { belongsToStage, readReport, saveStageReport, stageFileId, stageSummary } from '../src/stageSummary.ts';
import { validateState } from '../src/stateValidation.ts';

function fixture(mode: 'manual' | 'tasks' = 'tasks') {
  let s = saveGoal(newAccountGame('Тест'), {
    name: 'Проект', sphere: 'english', target: 100, reward: 200, progressMode: 'tasks',
  });
  const goalId = s.goals[0].id;
  s = saveStage(s, goalId, { name: 'Макет', status: 'active', completionMode: mode });
  const stageId = s.goals[0].stages![0].id;
  s = saveStage(s, goalId, { name: 'Вёрстка', status: 'planned', prerequisiteId: stageId, completionMode: 'tasks' });
  for (const name of ['Разметка','Кнопки']) {
    s = saveTask(s, { name, goalId, stageId, difficulty: 'Simple', sphere: 'english', estimateMinutes: 30 });
  }
  const [a,b] = s.quests.map(q => q.id);
  return {s, a, b, target: {goalId, stageId, automatic:true}};
}
const report = {rating:5, cost:'5 000,50', notes:'Передал макет\n\nЖду отзыв'};

test('Последняя задача открывает итоги один раз, включая пакетное выполнение', () => {
  const {s,a,b,target} = fixture();
  const first = completeQuest(s,a);
  const done = completeQuest(first,b);
  assert.deepEqual(newlyFinishedStages(s,first),[]);
  assert.deepEqual(newlyFinishedStages(first,done),[target]);
  assert.deepEqual(newlyFinishedStages(s,done),[target]);
  assert.deepEqual(newlyFinishedStages(done,structuredClone(done)),[]);
  assert.deepEqual(newlyFinishedStages(first,removeQuest(first,b)),[]);
  assert.equal(resolveStage(reopenQuest(done,b),target),undefined);
  assert.deepEqual(newlyFinishedStages(s,{...done,goals:done.goals.map(g=>({...g,paused:true}))}),[]);
  assert.throws(()=>saveStageReport(first,target,report),/изменилось/);
});

test('Итоги сохраняются одной заметкой без повторной выдачи XP при правках и возврате задачи', () => {
  const {s,a,b,target} = fixture();
  const done = completeQuest(completeQuest(s,a),b);
  const saved = saveStageReport(done,target,report);
  const restored = JSON.parse(JSON.stringify(saved));
  validateState(restored);
  const {goal,stage} = resolveStage(restored,target)!;
  assert.deepEqual(readReport(goal,stage),{...report,cost:'5000,50'});
  assert.equal(saved.events.length,done.events.length);
  const again = completeQuest(reopenQuest(saved,b),b);
  const revised = saveStageReport(again,target,{...report,rating:3});
  assert.equal(revised.goals[0].materials?.length,1);
  assert.equal(revised.xp,done.xp);
  assert.equal(stageSummary(revised,goal,stage).xp,done.xp);
  assert.throws(()=>saveStageReport(saved,target,{...report,cost:'-40'}),/затраты/);
  assert.throws(()=>saveStageReport(saved,target,{...report,rating:6}),/оценку/);
});

test('Ручной режим подтверждается отдельно, следующий этап доступен после подтверждения', () => {
  const {s,a,b,target} = fixture('manual');
  const done = completeQuest(completeQuest(s,a),b);
  assert.deepEqual(newlyFinishedStages(s,done),[target]);
  const {goal,stage} = resolveStage(done,target)!;
  assert.equal(stage.status,'active');
  assert.equal(stageSummary(done,goal,stage).next?.name,'Вёрстка');
  const result = saveStageReport(done,target,{rating:0,cost:'',notes:''});
  assert.equal(result.goals[0].stages![0].status,'completed');
  assert.equal(result.goals[0].materials?.length ?? 0,0);
  validateState(result);
});

test('Показатели этапа учитывают календарные дни, срок, реальные сессии и оценки времени', () => {
  const {s,a,b,target} = fixture();
  const start = new Date(Date.now()-3600000);
  const worked = finishFocus(startFocus(s,{taskId:a,minutes:25},start),{},new Date(+start+1500000));
  const done = completeQuest(completeQuest(worked,a),b);
  const {goal,stage} = resolveStage(done,target)!;
  stage.startsAt = '2026-03-26';
  stage.completedAt = '2026-03-30';
  stage.dueAt = '2026-04-01';
  const data = stageSummary(done,goal,stage);
  assert.equal(data.sessions,1);
  assert.equal(data.actual,1500);
  assert.equal(data.planned,3600);
  assert.equal(data.days,'5 дней');
  assert.equal(data.timing,'На 2 дня раньше срока');
  assert.equal(data.progress,50);
  stage.dueAt = '2026-03-29';
  assert.equal(stageSummary(done,goal,stage).timing,'На 1 день позже срока');
  stage.dueAt = stage.completedAt;
  assert.equal(stageSummary(done,goal,stage).timing,'Точно в срок');
});

test('вложения длинных и похожих ID этапов не смешиваются, старые файлы доступны', () => {
  const longest = 'pi-' + 'a'.repeat(60);
  assert.equal(stageFileId(longest).length,100);
  for (const id of [stageFileId('pi-a-b'), 'stage-pi-a-b-' + crypto.randomUUID()]) {
    assert.equal(belongsToStage(id,'pi-a-b'),true);
    assert.equal(belongsToStage(id,'pi-a'),false);
  }
});
