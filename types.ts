
export type CategoryType = 'focus' | 'meeting' | 'break' | 'other';

export interface Category {
  id: string;
  name: string;
  type: CategoryType;
  color?: string; // Optional override
}

export interface Client {
  id: string;
  name: string;
  isDeleted?: boolean;
}

export interface Project {
  id: string;
  name: string;
  clientId: string | null;
  isDeleted?: boolean;
}

export interface TimeBlock {
  id: string;
  title: string;
  app: string;
  date?: string; // Format: YYYY-MM-DD. Optional for backward compatibility, but required for DB.
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  durationMinutes: number;
  type: CategoryType; // Kept for easy access, but ideally derived from categoryId
  categoryId: string | null; // The Foreign Key (null = uncategorized / Default)
  clientId?: string | null; // Optional client attached to the session
  projectId?: string | null; // Optional project attached to the session
  description?: string;
  isPlanned?: boolean; // New field for DB differentiation
  isLive?: boolean; // Client-side marker for the running timer session (never persisted)
}

// View Model for the UI
export interface CategoryStat {
  id: string;
  label: string;
  percentage: number;
  type: CategoryType;
  timeSpent: string;
}

export interface Metric {
  label: string;
  value: string | number;
  subValue?: string;
  trend?: 'up' | 'down' | 'neutral';
}

export enum TimerState {
  IDLE = 'IDLE',
  RUNNING = 'RUNNING',
  PAUSED = 'PAUSED'
}
