export type RecurrenceType = "none" | "daily" | "weekly" | "monthly";
export type PriorityType = "none" | "high" | "medium" | "low";
export type SortMode = "manual" | "due_date" | "priority";

export interface Subtask {
  id: number;
  task_id: number;
  title: string;
  done: boolean;
  position: number;
}

export interface TaskList {
  id: number;
  name: string;
  color: string;
  position: number;
  task_count: number;
}

export interface TagItem {
  id: number;
  name: string;
  task_count: number;
}

export interface Task {
  id: number;
  title: string;
  done: boolean;
  created_at: string;
  due_date: string | null;
  tags: string[];
  position: number;
  notes: string | null;
  list_id: number | null;
  recurrence: RecurrenceType;
  recurrence_interval: number;
  series_id?: string | null;
  recurrence_anchor?: string | null;
  recurrence_index?: number;
  priority: PriorityType;
  subtasks: Subtask[];
  subtask_total: number;
  subtask_done: number;
  next_occurrence?: Task | null;
}

export type TaskSnapshot = Omit<Task, "next_occurrence">;

export interface TaskCreateInput {
  title: string;
  due_date?: string | null;
  tags?: string[];
  notes?: string | null;
  list_id?: number | null;
  recurrence?: RecurrenceType;
  recurrence_interval?: number;
  priority?: PriorityType;
}

export interface TaskUpdateInput {
  title?: string;
  done?: boolean;
  due_date?: string | null;
  clear_due_date?: boolean;
  tags?: string[];
  notes?: string | null;
  list_id?: number | null;
  clear_list_id?: boolean;
  recurrence?: RecurrenceType;
  recurrence_interval?: number;
  priority?: PriorityType;
}

export type ViewSelection =
  | { kind: "smart"; id: "today" | "upcoming" | "overdue" | "all" | "completed" | "calendar" }
  | { kind: "inbox" }
  | { kind: "list"; listId: number };

export interface ToastItem {
  id: string;
  message: string;
  tone: "neutral" | "error" | "success";
  actionLabel?: string;
  onAction?: () => void;
}
