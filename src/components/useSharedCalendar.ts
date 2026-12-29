import { useEffect, useState } from 'react';
import { calendarItem, type CalendarItem } from '../tasksCalendar';

type Snapshot={key:string;items:CalendarItem[];message:string};
// Совместная сфера читается только по запросу. Не включать записи в личные сохранения.
export function useSharedCalendar(enabled:boolean,owner:string,space?:string){
  const key=enabled && owner!=='local' ? JSON.stringify([owner,space]) : '';
  const [snapshot,setSnapshot]=useState<Snapshot>();
  useEffect(()=>{
    if(!key) return;
    let active=true;
    let unsubscribe:(()=>void)|undefined;
    const publish=(items:CalendarItem[],message='')=>{if(active)setSnapshot({items,key,message});};
    const fail=()=>publish([],'Не удалось загрузить совместные задачи.');
    void Promise.all([import('../sharedTasks'),import('../firebaseClient')]).then(([api,{database}])=>{
      if(!active) return;
      const id=space || api.readSharedSpaceId(localStorage,owner);
      if(!id) return publish([],'Общее пространство не подключено.');
      unsubscribe=api.subscribeSharedTasks(database,id,tasks=>{
        const items=tasks.flatMap<CalendarItem>(task=>{
          if(task.archived || !(task.dueAt || task.startsAt)) return [];
          const {name,notes,startsAt,dueAt,done,priority,subtasks,deadlineAt}=task;
          const item=calendarItem({id:'shared:'+id+':'+task.id,name,notes,startsAt,dueAt,done,priority,subtasks,
            deadlineAt,sphere:'together',xp:0,difficulty:'Simple'});
          return item?[{...item,source:'shared'}]:[];
        });
        publish(items,items.length?'':'В общем пространстве нет задач с датой.');
      },fail);
    }).catch(fail);
    return ()=>{active=false;unsubscribe?.();};
  },[key,owner,space]);
  return key && snapshot?.key===key?snapshot:{items:[],message:key?'Загружаем совместные задачи…':''};
}
