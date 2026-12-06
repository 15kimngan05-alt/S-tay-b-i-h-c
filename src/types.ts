export type AppMode = 'student' | 'class_officer' | 'teacher';

export type LessonProgressStatus = 'completed' | 'in_progress' | 'needs_review';

export type SubmissionType = 'mindmap' | 'image' | 'audio' | 'video' | 'file';

export type SubmissionReviewStatus = 'unreviewed' | 'checked' | 'resubmit_required';

export interface AttachmentFile {
  fileId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  url?: string; // Google Drive or remote URL (never Base64 in Sheets)
  localPreviewKey?: string; // IndexedDB key for immediate offline/local preview & download
  fileHash?: string;
  mediaHash?: string;
  imageFingerprint?: string;
  uploadedAt?: string;
}

export interface Student {
  id: string; // e.g., "HS01" .. "HS44" or studentCode
  stt: number; // 1 .. N
  studentCode: string; // Mã học sinh chuẩn hóa (VD: HS01, 10A1-01)
  studentName: string; // Họ tên chuẩn hóa
  name: string; // Alias tương thích giao diện (= studentName)
  groupName?: string; // Tổ / Nhóm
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
  attachments?: AttachmentFile[]; // Tài liệu đính kèm trong Hướng dẫn ngắn (tách riêng khỏi bài nộp HS)
  updatedAt: string;
}

export interface Submission {
  submissionId: string;
  taskId?: string;
  date: string; // YYYY-MM-DD
  subject: string;
  studentId: string;
  studentCode?: string;
  studentName: string;
  type: SubmissionType;
  mindmapBranches: MindmapBranch[];
  mindmapJson?: string; // Valid JSON string representation of the student's mindmap
  keywords: string; // Concise main points/keywords for comparison
  attachments?: AttachmentFile[]; // Danh sách nhiều tệp bài làm (Word, Excel, PDF, ảnh, âm thanh...)
  mediaUrl?: string; // Google Drive / remote URL returned by GAS or pasted video link
  driveFileUrl?: string; // Alias from BaiNop Google Sheet column
  localPreviewKey?: string; // IndexedDB key or data URL for local preview before sync
  fileName?: string;
  mimeType?: string;
  fileSize?: number; // Exact file size in bytes for duplicate attachment detection
  fileHash?: string; // SHA-256 of original file bytes
  mediaHash?: string; // SHA-256 of encoded/uploaded media payload
  imageFingerprint?: string; // Normalized visual dHash fingerprint (survives rename / light re-compression)
  videoLink?: string;
  durationSec?: number;
  submittedAt: string;
  reviewStatus?: SubmissionReviewStatus; // Trạng thái kiểm soát của GVCN / Cán bộ lớp
  reviewNote?: string; // Ghi chú phản hồi ngắn
  reviewedBy?: string;
  reviewedAt?: string;
  syncStatus: 'synced' | 'pending' | 'error';
  syncError?: string;
}

export type DuplicateReasonType =
  | 'content'
  | 'file'
  | 'file_renamed'
  | 'file_cross_subject'
  | 'file_cross_date'
  | 'same_student_multi_subject'
  | 'similar';

export interface SimilarityMatch {
  otherSubmissionId: string;
  otherStudentId: string;
  otherStudentName: string;
  otherDate: string;
  otherSubject: string;
  score: number; // 0..100
  level: 'high' | 'medium';
  reasonType: DuplicateReasonType;
  reasonLabel: string;
  tags: string[];
  sharedKeywords: string[];
  fileMatchDetail?: string;
}

export interface DuplicatePair {
  pairId: string;
  date: string;
  subject: string;
  subA: Submission; // Earlier submission when cross-date
  subB: Submission; // Later submission when cross-date
  score: number;
  level: 'high' | 'medium';
  reasonType: DuplicateReasonType;
  reasonLabel: string;
  tags: string[];
  sharedKeywords: string[];
  fileMatchDetail?: string;
  isCrossDate: boolean;
  isCrossSubject: boolean;
  isRenamedFile: boolean;
}

export interface MultiSubjectReuseGroup {
  groupId: string;
  date: string;
  studentId: string;
  studentName: string;
  submissions: Submission[]; // 2+ submissions on same day by same student sharing same media
  matchedSubjectCount: number;
  totalDayTaskCount: number;
  score: number;
  reasonLabel: string; // "1 HS dùng chung 1 ảnh cho nhiều môn trong ngày"
  fileMatchDetail: string;
  hasRenamedFiles: boolean;
}

export interface ClassLessonLog {
  logId: string;
  date: string; // YYYY-MM-DD
  subject: string;
  lessonTitle: string;
  taughtSection: string;
  progressStatus: LessonProgressStatus;
  note: string;
  attachments?: AttachmentFile[]; // Tài liệu đính kèm trong Ghi chú tiến độ (tách riêng khỏi bài nộp HS)
  recordedBy: string;
  updatedAt: string;
  syncStatus?: 'synced' | 'pending' | 'error';
  syncError?: string;
}

export type PendingActionType =
  | 'saveStudents'
  | 'saveTask'
  | 'deleteTask'
  | 'submitWork'
  | 'reviewSubmission'
  | 'saveClassLog'
  | 'deleteClassLog'
  | 'dismissDuplicateAlerts';

export interface PendingSyncItem {
  queueId: string;
  action: PendingActionType;
  dedupeKey: string; // submissionId, taskId, logId, or "students"
  payload: Record<string, unknown>;
  localMediaKey?: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface AppDataState {
  className: string;
  students: Student[];
  studentsUpdatedAt?: string | null;
  tasks: StudyTask[];
  deletedTaskIds: string[];
  dismissedAlertIds: string[];
  submissions: Submission[];
  classLogs: ClassLessonLog[];
  pendingQueue: PendingSyncItem[];
  lastSyncedAt: string | null;
}
