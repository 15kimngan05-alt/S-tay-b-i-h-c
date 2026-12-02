export type AppMode = 'student' | 'teacher';

export type SubmissionType = 'mindmap' | 'image' | 'audio' | 'video';

export interface Student {
  id: string; // e.g., "HS01" .. "HS44"
  stt: number; // 1 .. 44
  name: string;
  note?: string;
}

export interface MindmapBranch {
  id: string;
  title: string;
  keywords: string[];
}

export interface StudyTask {
  taskId: string;
  date: string; // YYYY-MM-DD
  subject: string;
  lessonTitle: string;
  focusContent: string;
  deadline?: string; // Optional, e.g. "20:30"
  suggestedMindmap: MindmapBranch[];
  updatedAt: string;
}

export interface Submission {
  submissionId: string;
  taskId?: string;
  date: string; // YYYY-MM-DD
  subject: string;
  studentId: string;
  studentName: string;
  type: SubmissionType;
  mindmapBranches: MindmapBranch[];
  keywords: string; // Concise main points/keywords for comparison
  mediaUrl?: string; // Google Drive / remote URL returned by GAS or pasted video link
  localPreviewKey?: string; // IndexedDB key or data URL for local preview before sync
  fileName?: string;
  mimeType?: string;
  fileSize?: number; // Exact file size in bytes for duplicate attachment detection
  fileHash?: string; // SHA-256 / content fingerprint for duplicate attachment detection
  videoLink?: string;
  durationSec?: number;
  submittedAt: string;
  syncStatus: 'synced' | 'pending' | 'error';
  syncError?: string;
}

export type DuplicateReasonType = 'content' | 'file' | 'similar';

export interface SimilarityMatch {
  otherSubmissionId: string;
  otherStudentId: string;
  otherStudentName: string;
  score: number; // 0..100
  level: 'high' | 'medium';
  reasonType: DuplicateReasonType;
  reasonLabel: string; // "Trùng lặp nội dung" | "Trùng lặp tệp đính kèm" | "Tương đồng ý"
  sharedKeywords: string[];
  fileMatchDetail?: string;
}

export interface DuplicatePair {
  pairId: string;
  date: string;
  subject: string;
  subA: Submission;
  subB: Submission;
  score: number;
  level: 'high' | 'medium';
  reasonType: DuplicateReasonType;
  reasonLabel: string;
  sharedKeywords: string[];
  fileMatchDetail?: string;
}

export type PendingActionType = 'saveStudents' | 'saveTask' | 'deleteTask' | 'submitWork';

export interface PendingSyncItem {
  queueId: string;
  action: PendingActionType;
  dedupeKey: string; // submissionId, taskId, or "students"
  payload: Record<string, unknown>;
  localMediaKey?: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface AppDataState {
  className: string;
  students: Student[];
  tasks: StudyTask[];
  submissions: Submission[];
  pendingQueue: PendingSyncItem[];
  lastSyncedAt: string | null;
}
