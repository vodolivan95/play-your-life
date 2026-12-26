import { createContext } from 'react';
import type { TaskCloudStatus } from './taskCloudStatus';

export const TaskCloudStatusContext = createContext<ReadonlyMap<string, TaskCloudStatus> | null>(null);
