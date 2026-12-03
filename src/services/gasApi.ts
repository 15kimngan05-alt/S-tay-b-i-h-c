import {
  createDefaultStudents,
  createSampleTasks,
  FIXED_CLASS_SIZE,
  getTodayIsoDate,
} from '../data/defaultStudents';
import {
  AppDataState,
  ClassLessonLog,
  LessonProgressStatus,
  MindmapBranch,
  PendingSyncItem,
  Student,
  StudyTask,
  Submission,
  SubmissionType,
} from '../types';
import {
  EncodedMedia,
  getLocalMediaBlob,
  removeLocalMediaBlob,
  saveLocalMediaBlob,
} from '../utils/media';

export const GAS_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbyac0eyWGMFPXwkBa4_jjVVImCgRqJWmnjZLcZ3Cx4umn8a97WKJN7duErqG1_r9N7y/exec';

const STORAGE_KEY = 'sotay_onbai_state_v1';
const STUDENT_PREF_KEY = 'sotay_onbai_selected_student_v1';

export interface SyncResult {
  ok: boolean;
  message: string;
  syncedCount: number;
  pendingCount: number;
  offlineOrBlocked?: boolean;
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

function normalizeIsoDate(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}/.test(s) && !s.includes('T')) {
    return s.slice(0, 10);
  }
  // If Google Sheets serialized a date cell as ISO UTC timestamp (e.g. ...T17:00:00.000Z),
  // convert to local calendar YYYY-MM-DD so UTC+7 dates do not shift backward by 1 day.
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return s.slice(0, 10);
}

function normalizeBranches(raw: unknown): MindmapBranch[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((item, idx) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const title = String(obj.title ?? obj.branch ?? '').trim();
      const rawKws = Array.isArray(obj.keywords)
        ? obj.keywords
        : typeof obj.keywords === 'string'
          ? obj.keywords.split(/[,;\n]+/)
          : [];
      const keywords = rawKws.map((k) => String(k).trim()).filter(Boolean);
      if (!title && keywords.length === 0) return null;
      return {
        id: String(obj.id || `b_${idx + 1}`),
        title: title || `Nhánh ${idx + 1}`,
        keywords,
      };
    })
    .filter((x): x is MindmapBranch => x !== null);
}

function normalizeStudents(raw: unknown): Student[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed) || parsed.length === 0) return [];
  return parsed
    .slice(0, FIXED_CLASS_SIZE)
    .map((item, idx) => {
      if (typeof item === 'string') {
        const stt = idx + 1;
        return { id: `HS${String(stt).padStart(2, '0')}`, stt, name: item.trim() };
      }
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const stt = Number(obj.stt) || idx + 1;
      const id = String(obj.id || obj.studentId || `HS${String(stt).padStart(2, '0')}`);
      const name = String(obj.name || obj.studentName || `Học sinh ${stt}`).trim();
      const note = obj.note ? String(obj.note) : undefined;
      return { id, stt, name, note };
    })
    .filter((x): x is Student => x !== null);
}

function normalizeTasks(raw: unknown): StudyTask[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const date = normalizeIsoDate(obj.date);
      const subject = String(obj.subject || '').trim();
      if (!date || !subject) return null;
      const taskId = String(obj.taskId || `task_${date}_${subject}`);
      return {
        taskId,
        date,
        subject,
        lessonTitle: String(obj.lessonTitle || obj.title || obj.lesson || ''),
        focusContent: String(obj.focusContent || obj.description || obj.focus || ''),
        deadline: obj.deadline ? String(obj.deadline) : '',
        suggestedMindmap: normalizeBranches(obj.suggestedMindmap ?? obj.mindmapBranches),
        updatedAt: String(obj.updatedAt || new Date().toISOString()),
      } as StudyTask;
    })
    .filter((x): x is StudyTask => x !== null);
}

function normalizeSubmissions(raw: unknown): Submission[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const submissionId = String(obj.submissionId || obj.id || '').trim();
      const date = normalizeIsoDate(obj.date);
      const subject = String(obj.subject || '').trim();
      const studentId = String(obj.studentId || '').trim();
      if (!submissionId || !date || !subject || !studentId) return null;
      const rawType = String(obj.type || 'mindmap').toLowerCase();
      const type: SubmissionType =
        rawType === 'image' || rawType === 'audio' || rawType === 'video' ? rawType : 'mindmap';
      const parsedFileSize = Number(obj.fileSize);
      return {
        submissionId,
        taskId: obj.taskId ? String(obj.taskId) : undefined,
        date,
        subject,
        studentId,
        studentName: String(obj.studentName || studentId),
        type,
        mindmapBranches: normalizeBranches(obj.mindmapBranches),
        keywords: String(obj.keywords || ''),
        mediaUrl: obj.mediaUrl ? String(obj.mediaUrl) : obj.fileUrl ? String(obj.fileUrl) : undefined,
        fileName: obj.fileName ? String(obj.fileName) : undefined,
        mimeType: obj.mimeType ? String(obj.mimeType) : undefined,
        fileSize: Number.isFinite(parsedFileSize) && parsedFileSize > 0 ? parsedFileSize : undefined,
        fileHash: obj.fileHash ? String(obj.fileHash) : undefined,
        mediaHash: obj.mediaHash ? String(obj.mediaHash) : undefined,
        imageFingerprint: obj.imageFingerprint ? String(obj.imageFingerprint) : undefined,
        videoLink: obj.videoLink ? String(obj.videoLink) : undefined,
        durationSec: obj.durationSec ? Number(obj.durationSec) : undefined,
        submittedAt: String(obj.submittedAt || obj.createdAt || new Date().toISOString()),
        syncStatus: 'synced' as const,
      } as Submission;
    })
    .filter((x): x is Submission => x !== null);
}

function normalizeProgressStatus(raw: unknown): LessonProgressStatus {
  const s = String(raw || 'completed').trim().toLowerCase();
  if (
    s === 'in_progress' ||
    s.includes('dở dang') ||
    s.includes('do dang') ||
    s.includes('chưa xong') ||
    s.includes('chua xong')
  ) {
    return 'in_progress';
  }
  if (s === 'needs_review' || s.includes('ôn thêm') || s.includes('on them')) {
    return 'needs_review';
  }
  return 'completed';
}

function normalizeClassLogs(raw: unknown, preserveLocalStatus = false): ClassLessonLog[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const date = normalizeIsoDate(obj.date);
      const subject = String(obj.subject || '').trim();
      const rawId = String(obj.logId || obj.id || '').trim();
      const logId =
        rawId ||
        (date && subject ? `log_${date}_${subject.toLowerCase().replace(/\s+/g, '')}` : '');
      if (!logId || !date || !subject) return null;
      const rawSync = String(obj.syncStatus || '').toLowerCase();
      const syncStatus: 'synced' | 'pending' | 'error' =
        preserveLocalStatus && (rawSync === 'pending' || rawSync === 'error')
          ? rawSync
          : 'synced';
      return {
        logId,
        date,
        subject,
        lessonTitle: String(
          obj.lessonTitle ?? obj.content ?? obj.lesson ?? obj.title ?? '',
        ).trim(),
        taughtSection: String(obj.taughtSection ?? obj.section ?? obj.part ?? '').trim(),
        progressStatus: normalizeProgressStatus(obj.progressStatus ?? obj.status),
        note: String(obj.note ?? obj.progressNote ?? '').trim(),
        recordedBy: String(obj.recordedBy ?? obj.recorderName ?? obj.author ?? '').trim(),
        updatedAt: String(obj.updatedAt || new Date().toISOString()),
        syncStatus,
      } as ClassLessonLog;
    })
    .filter((x): x is ClassLessonLog => x !== null);
}

async function fetchGasJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 22000);
  try {
    const res = await fetch(url, {
      ...init,
      redirect: 'follow',
      signal: controller.signal,
    });
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed) {
      return { ok: res.ok };
    }
    if (trimmed.startsWith('<') || trimmed.startsWith('<!DOCTYPE')) {
      throw new Error(
        'Google Apps Script trả về trang HTML (kiểm tra quyền truy cập "Bất kỳ ai / Anyone" khi triển khai Web App).',
      );
    }
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed.ok === false || parsed.status === 'error') {
      throw new Error(String(parsed.error || parsed.message || 'Lỗi từ Google Apps Script'));
    }
    return parsed;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function postGas(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  // Use text/plain to avoid CORS preflight OPTIONS failure on Google Apps Script Web Apps
  return fetchGasJson(GAS_WEB_APP_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(payload),
  });
}

export function loadLocalState(): AppDataState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppDataState>;
      const students =
        Array.isArray(parsed.students) && parsed.students.length === FIXED_CLASS_SIZE
          ? parsed.students
          : createDefaultStudents();
      const tasks = Array.isArray(parsed.tasks) ? parsed.tasks : createSampleTasks();
      const submissions = Array.isArray(parsed.submissions) ? parsed.submissions : [];
      const classLogs = Array.isArray(parsed.classLogs)
        ? normalizeClassLogs(parsed.classLogs, true)
        : [];
      const pendingQueue = Array.isArray(parsed.pendingQueue) ? parsed.pendingQueue : [];
      return {
        className: parsed.className || 'Lớp chủ nhiệm · Sĩ số 44',
        students,
        tasks,
        submissions: deduplicateSubmissions(submissions),
        classLogs: deduplicateClassLogs(classLogs),
        pendingQueue,
        lastSyncedAt: parsed.lastSyncedAt || null,
      };
    }
  } catch {
    // Fallback to initial seeded data if storage is unavailable/corrupted
  }

  return {
    className: 'Lớp chủ nhiệm · Sĩ số 44',
    students: createDefaultStudents(),
    tasks: createSampleTasks(getTodayIsoDate()),
    submissions: [],
    classLogs: [],
    pendingQueue: [],
    lastSyncedAt: null,
  };
}

export function saveLocalState(state: AppDataState): void {
  try {
    const sanitized: AppDataState = {
      ...state,
      submissions: deduplicateSubmissions(state.submissions),
      classLogs: deduplicateClassLogs(state.classLogs || []),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch (err) {
    console.warn('Không thể ghi đầy đủ vào localStorage:', err);
  }
}

export function getSavedStudentId(): string {
  try {
    return localStorage.getItem(STUDENT_PREF_KEY) || 'HS01';
  } catch {
    return 'HS01';
  }
}

export function setSavedStudentId(studentId: string): void {
  try {
    localStorage.setItem(STUDENT_PREF_KEY, studentId);
  } catch {
    // ignore
  }
}

/**
 * Deduplicate submissions strictly by `submissionId` while preserving
 * mediaUrl, localPreviewKey, fileSize, and fileHash across local & remote copies.
 */
export function deduplicateSubmissions(list: Submission[]): Submission[] {
  const byId = new Map<string, Submission>();
  for (const item of list) {
    if (!item.submissionId) continue;
    const existing = byId.get(item.submissionId);
    if (!existing) {
      byId.set(item.submissionId, item);
      continue;
    }

    const preferItem =
      (existing.syncStatus !== 'synced' && item.syncStatus === 'synced') ||
      new Date(item.submittedAt).getTime() >= new Date(existing.submittedAt).getTime();

    const primary = preferItem ? item : existing;
    const secondary = preferItem ? existing : item;

    byId.set(item.submissionId, {
      ...primary,
      mediaUrl: primary.mediaUrl || secondary.mediaUrl,
      localPreviewKey: primary.localPreviewKey || secondary.localPreviewKey,
      fileName: primary.fileName || secondary.fileName,
      mimeType: primary.mimeType || secondary.mimeType,
      fileSize: primary.fileSize || secondary.fileSize,
      fileHash: primary.fileHash || secondary.fileHash,
      mediaHash: primary.mediaHash || secondary.mediaHash,
      imageFingerprint: primary.imageFingerprint || secondary.imageFingerprint,
      videoLink: primary.videoLink || secondary.videoLink,
      syncStatus:
        existing.syncStatus === 'synced' || item.syncStatus === 'synced' ? 'synced' : primary.syncStatus,
    });
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
  );
}

export function deduplicateTasks(list: StudyTask[]): StudyTask[] {
  const byId = new Map<string, StudyTask>();
  for (const t of list) {
    if (!t.taskId) continue;
    const existing = byId.get(t.taskId);
    if (!existing || new Date(t.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
      byId.set(t.taskId, t);
    }
  }
  return Array.from(byId.values());
}

export function deduplicateClassLogs(list: ClassLessonLog[]): ClassLessonLog[] {
  const byId = new Map<string, ClassLessonLog>();
  for (const item of list) {
    if (!item.logId) continue;
    const existing = byId.get(item.logId);
    if (!existing) {
      byId.set(item.logId, item);
      continue;
    }
    const preferItem =
      (existing.syncStatus !== 'synced' && item.syncStatus === 'synced') ||
      new Date(item.updatedAt).getTime() >= new Date(existing.updatedAt).getTime();
    const primary = preferItem ? item : existing;
    const secondary = preferItem ? existing : item;
    byId.set(item.logId, {
      ...primary,
      lessonTitle: primary.lessonTitle || secondary.lessonTitle,
      taughtSection: primary.taughtSection || secondary.taughtSection,
      note: primary.note || secondary.note,
      recordedBy: primary.recordedBy || secondary.recordedBy,
      syncStatus:
        existing.syncStatus === 'synced' || item.syncStatus === 'synced' ? 'synced' : primary.syncStatus,
    });
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

function upsertPendingItem(queue: PendingSyncItem[], item: PendingSyncItem): PendingSyncItem[] {
  const filtered = queue.filter((q) => !(q.action === item.action && q.dedupeKey === item.dedupeKey));
  return [...filtered, item];
}

export async function saveStudentsWithSync(
  currentState: AppDataState,
  students: Student[],
  className: string,
): Promise<{ nextState: AppDataState; synced: boolean; error?: string }> {
  const normalized = students.slice(0, FIXED_CLASS_SIZE).map((s, idx) => ({
    ...s,
    stt: idx + 1,
    id: s.id || `HS${String(idx + 1).padStart(2, '0')}`,
  }));

  const payload = {
    action: 'saveStudents',
    className,
    students: normalized,
  };

  let synced = false;
  let error: string | undefined;
  let pendingQueue = currentState.pendingQueue;

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      await postGas(payload);
      synced = true;
      pendingQueue = pendingQueue.filter((q) => q.action !== 'saveStudents');
    } catch (err) {
      error = err instanceof Error ? err.message : 'Chưa kết nối được Google Apps Script';
    }
  } else {
    error = 'Đang ngoại tuyến, đã lưu tạm trên thiết bị';
  }

  if (!synced) {
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_students_${Date.now()}`,
      action: 'saveStudents',
      dedupeKey: 'students',
      payload,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: error,
    });
  }

  const nextState: AppDataState = {
    ...currentState,
    className,
    students: normalized,
    pendingQueue,
    lastSyncedAt: synced ? new Date().toISOString() : currentState.lastSyncedAt,
  };
  saveLocalState(nextState);
  return { nextState, synced, error };
}

export async function saveTaskWithSync(
  currentState: AppDataState,
  task: StudyTask,
): Promise<{ nextState: AppDataState; synced: boolean; error?: string }> {
  const tasks = deduplicateTasks([...currentState.tasks.filter((t) => t.taskId !== task.taskId), task]);
  const payload = {
    action: 'saveTask',
    ...task,
  };

  let synced = false;
  let error: string | undefined;
  let pendingQueue = currentState.pendingQueue.filter(
    (q) => !(q.action === 'deleteTask' && q.dedupeKey === task.taskId),
  );

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      await postGas(payload);
      synced = true;
      pendingQueue = pendingQueue.filter((q) => !(q.action === 'saveTask' && q.dedupeKey === task.taskId));
    } catch (err) {
      error = err instanceof Error ? err.message : 'Chưa kết nối được Google Apps Script';
    }
  } else {
    error = 'Đang ngoại tuyến, đã lưu tạm nhiệm vụ';
  }

  if (!synced) {
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_task_${task.taskId}_${Date.now()}`,
      action: 'saveTask',
      dedupeKey: task.taskId,
      payload,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: error,
    });
  }

  const nextState: AppDataState = {
    ...currentState,
    tasks,
    pendingQueue,
    lastSyncedAt: synced ? new Date().toISOString() : currentState.lastSyncedAt,
  };
  saveLocalState(nextState);
  return { nextState, synced, error };
}

export async function deleteTaskWithSync(
  currentState: AppDataState,
  task: StudyTask,
): Promise<{ nextState: AppDataState; synced: boolean; error?: string }> {
  const tasks = currentState.tasks.filter((t) => t.taskId !== task.taskId);
  const payload = {
    action: 'deleteTask',
    taskId: task.taskId,
    date: task.date,
    subject: task.subject,
  };

  let synced = false;
  let error: string | undefined;
  let pendingQueue = currentState.pendingQueue.filter(
    (q) => !(q.action === 'saveTask' && q.dedupeKey === task.taskId),
  );

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      await postGas(payload);
      synced = true;
      pendingQueue = pendingQueue.filter((q) => !(q.action === 'deleteTask' && q.dedupeKey === task.taskId));
    } catch (err) {
      error = err instanceof Error ? err.message : 'Chưa kết nối được Google Apps Script';
    }
  } else {
    error = 'Đang ngoại tuyến, sẽ xóa trên Google Sheets khi có mạng';
  }

  if (!synced) {
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_del_${task.taskId}_${Date.now()}`,
      action: 'deleteTask',
      dedupeKey: task.taskId,
      payload,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: error,
    });
  }

  const nextState: AppDataState = {
    ...currentState,
    tasks,
    pendingQueue,
    lastSyncedAt: synced ? new Date().toISOString() : currentState.lastSyncedAt,
  };
  saveLocalState(nextState);
  return { nextState, synced, error };
}

export async function saveClassLogWithSync(
  currentState: AppDataState,
  log: ClassLessonLog,
): Promise<{ nextState: AppDataState; synced: boolean; error?: string }> {
  const payload = {
    action: 'saveClassLog',
    logId: log.logId,
    date: log.date,
    subject: log.subject,
    lessonTitle: log.lessonTitle,
    taughtSection: log.taughtSection,
    progressStatus: log.progressStatus,
    note: log.note,
    recordedBy: log.recordedBy,
    updatedAt: log.updatedAt,
  };

  let synced = false;
  let error: string | undefined;
  let pendingQueue = currentState.pendingQueue.filter(
    (q) => !(q.action === 'deleteClassLog' && q.dedupeKey === log.logId),
  );

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      await postGas(payload);
      synced = true;
      pendingQueue = pendingQueue.filter(
        (q) => !(q.action === 'saveClassLog' && q.dedupeKey === log.logId),
      );
    } catch (err) {
      error = err instanceof Error ? err.message : 'Chưa kết nối được Google Apps Script';
    }
  } else {
    error = 'Đang ngoại tuyến, đã lưu tạm nhật ký lớp trên máy';
  }

  if (!synced) {
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_log_${log.logId}_${Date.now()}`,
      action: 'saveClassLog',
      dedupeKey: log.logId,
      payload,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: error,
    });
  }

  const finalLog: ClassLessonLog = {
    ...log,
    syncStatus: synced ? 'synced' : 'pending',
    syncError: error,
  };

  const classLogs = deduplicateClassLogs([
    finalLog,
    ...(currentState.classLogs || []).filter((l) => l.logId !== log.logId),
  ]);

  const nextState: AppDataState = {
    ...currentState,
    classLogs,
    pendingQueue,
    lastSyncedAt: synced ? new Date().toISOString() : currentState.lastSyncedAt,
  };
  saveLocalState(nextState);
  return { nextState, synced, error };
}

export async function deleteClassLogWithSync(
  currentState: AppDataState,
  log: ClassLessonLog,
): Promise<{ nextState: AppDataState; synced: boolean; error?: string }> {
  const classLogs = (currentState.classLogs || []).filter((l) => l.logId !== log.logId);
  const payload = {
    action: 'deleteClassLog',
    logId: log.logId,
    date: log.date,
    subject: log.subject,
  };

  let synced = false;
  let error: string | undefined;
  let pendingQueue = currentState.pendingQueue.filter(
    (q) => !(q.action === 'saveClassLog' && q.dedupeKey === log.logId),
  );

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      await postGas(payload);
      synced = true;
      pendingQueue = pendingQueue.filter(
        (q) => !(q.action === 'deleteClassLog' && q.dedupeKey === log.logId),
      );
    } catch (err) {
      error = err instanceof Error ? err.message : 'Chưa kết nối được Google Apps Script';
    }
  } else {
    error = 'Đang ngoại tuyến, sẽ xóa nhật ký trên Google Sheets khi có mạng';
  }

  if (!synced) {
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_dellog_${log.logId}_${Date.now()}`,
      action: 'deleteClassLog',
      dedupeKey: log.logId,
      payload,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: error,
    });
  }

  const nextState: AppDataState = {
    ...currentState,
    classLogs,
    pendingQueue,
    lastSyncedAt: synced ? new Date().toISOString() : currentState.lastSyncedAt,
  };
  saveLocalState(nextState);
  return { nextState, synced, error };
}

export async function submitWorkWithSync(
  currentState: AppDataState,
  submission: Omit<Submission, 'syncStatus'>,
  media?: EncodedMedia | null,
): Promise<{ nextState: AppDataState; synced: boolean; error?: string }> {
  const localMediaKey = media ? `media_${submission.submissionId}` : submission.localPreviewKey;
  if (media && localMediaKey) {
    await saveLocalMediaBlob(localMediaKey, media);
  }

  const optimisticSub: Submission = {
    ...submission,
    localPreviewKey: localMediaKey,
    fileSize: media?.fileSize ?? submission.fileSize,
    fileHash: media?.fileHash ?? submission.fileHash,
    mediaHash: media?.mediaHash ?? submission.mediaHash,
    imageFingerprint: media?.imageFingerprint ?? submission.imageFingerprint,
    syncStatus: 'pending',
  };

  // Replace previous submission of the same student for the same date+subject so 1 student has 1 latest slot per subject/day
  const existingWithoutSameSlot = currentState.submissions.filter(
    (s) =>
      s.submissionId !== submission.submissionId &&
      !(
        s.date === submission.date &&
        s.subject.toLowerCase() === submission.subject.toLowerCase() &&
        s.studentId === submission.studentId
      ),
  );

  const postPayload: Record<string, unknown> = {
    action: 'submitWork',
    submissionId: submission.submissionId,
    taskId: submission.taskId || '',
    date: submission.date,
    subject: submission.subject,
    studentId: submission.studentId,
    studentName: submission.studentName,
    type: submission.type,
    mindmapBranches: submission.mindmapBranches,
    keywords: submission.keywords,
    fileSize: media?.fileSize ?? submission.fileSize ?? 0,
    fileHash: media?.fileHash ?? submission.fileHash ?? '',
    mediaHash: media?.mediaHash ?? submission.mediaHash ?? '',
    imageFingerprint: media?.imageFingerprint ?? submission.imageFingerprint ?? '',
    videoLink: submission.videoLink || '',
    durationSec: submission.durationSec || 0,
    submittedAt: submission.submittedAt,
    ...(media
      ? {
          fileBase64: media.fileBase64,
          mimeType: media.mimeType,
          fileName: media.fileName,
        }
      : {}),
  };

  let synced = false;
  let error: string | undefined;
  let remoteMediaUrl = submission.mediaUrl;
  let pendingQueue = currentState.pendingQueue;

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const resp = await postGas(postPayload);
      synced = true;
      const dataObj = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<string, unknown>;
      if (dataObj.mediaUrl || dataObj.fileUrl || dataObj.url) {
        remoteMediaUrl = String(dataObj.mediaUrl || dataObj.fileUrl || dataObj.url);
      }
      pendingQueue = pendingQueue.filter(
        (q) => !(q.action === 'submitWork' && q.dedupeKey === submission.submissionId),
      );
    } catch (err) {
      error = err instanceof Error ? err.message : 'Chưa gửi được tới Google Apps Script';
    }
  } else {
    error = 'Mất kết nối mạng, bài làm đã được lưu dự phòng trên máy';
  }

  if (!synced) {
    // Strip large base64 from localStorage queue payload; keep media in IndexedDB under localMediaKey
    const { fileBase64: _omitBase64, ...lightweightPayload } = postPayload;
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_sub_${submission.submissionId}`,
      action: 'submitWork',
      dedupeKey: submission.submissionId,
      payload: lightweightPayload,
      localMediaKey,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: error,
    });
  }

  const finalSub: Submission = {
    ...optimisticSub,
    mediaUrl: remoteMediaUrl,
    syncStatus: synced ? 'synced' : 'pending',
    syncError: error,
  };

  const nextState: AppDataState = {
    ...currentState,
    submissions: deduplicateSubmissions([finalSub, ...existingWithoutSameSlot]),
    pendingQueue,
    lastSyncedAt: synced ? new Date().toISOString() : currentState.lastSyncedAt,
  };
  saveLocalState(nextState);
  return { nextState, synced, error };
}

export async function fetchByDateFromGas(
  date: string,
  subject?: string,
): Promise<{ tasks: StudyTask[]; submissions: Submission[]; classLogs: ClassLessonLog[] } | null> {
  try {
    const params = new URLSearchParams({ action: 'getByDate', date });
    if (subject) params.set('subject', subject);
    const resp = await fetchGasJson(`${GAS_WEB_APP_URL}?${params.toString()}`);
    const payload = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<string, unknown>;
    return {
      tasks: normalizeTasks(payload.tasks),
      submissions: normalizeSubmissions(payload.submissions),
      classLogs: normalizeClassLogs(payload.classLogs),
    };
  } catch {
    return null;
  }
}

/**
 * Nút "Đồng bộ / Làm mới" CHỈ được phép đẩy hàng đợi chờ (nếu có) và
 * tải dữ liệu mới nhất từ Google Sheets về HỢP NHẤT (merge) với dữ liệu hiện có.
 * Tuyệt đối KHÔNG BAO GIỜ xóa hay ghi đè thành danh sách rỗng nếu API trả về trống/lỗi.
 */
export async function syncWithGoogleAppsScript(
  currentState: AppDataState,
): Promise<{ nextState: AppDataState; result: SyncResult }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      nextState: currentState,
      result: {
        ok: false,
        offlineOrBlocked: true,
        message: 'Thiết bị đang ngoại tuyến. Toàn bộ bài đã nộp vẫn được giữ an toàn trên máy.',
        syncedCount: 0,
        pendingCount: currentState.pendingQueue.length,
      },
    };
  }

  let workingQueue = [...currentState.pendingQueue];
  let workingSubmissions = [...currentState.submissions];
  let workingClassLogs = [...(currentState.classLogs || [])];
  let syncedCount = 0;
  let lastErrorMsg = '';

  // 1. Flush pending queue sequentially
  const remainingQueue: PendingSyncItem[] = [];
  const seenSubmissionIds = new Set<string>();

  for (const item of workingQueue) {
    if (item.action === 'submitWork') {
      if (seenSubmissionIds.has(item.dedupeKey)) {
        continue;
      }
      seenSubmissionIds.add(item.dedupeKey);
    }

    try {
      const payloadToSend: Record<string, unknown> = { ...item.payload };
      if (item.action === 'saveClassLog') {
        if (payloadToSend.note === undefined && payloadToSend.progressNote !== undefined) {
          payloadToSend.note = payloadToSend.progressNote;
        }
        if (payloadToSend.recordedBy === undefined && payloadToSend.recorderName !== undefined) {
          payloadToSend.recordedBy = payloadToSend.recorderName;
        }
      }
      if (item.localMediaKey) {
        const media = await getLocalMediaBlob(item.localMediaKey);
        if (media) {
          payloadToSend.fileBase64 = media.fileBase64;
          payloadToSend.mimeType = media.mimeType;
          payloadToSend.fileName = media.fileName;
          payloadToSend.fileSize = media.fileSize;
          payloadToSend.fileHash = media.fileHash;
          payloadToSend.mediaHash = media.mediaHash;
          payloadToSend.imageFingerprint = media.imageFingerprint || '';
        }
      }

      const resp = await postGas(payloadToSend);
      syncedCount++;

      if (item.action === 'submitWork') {
        const dataObj = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<
          string,
          unknown
        >;
        const remoteUrl = dataObj.mediaUrl || dataObj.fileUrl || dataObj.url;
        workingSubmissions = workingSubmissions.map((s) =>
          s.submissionId === item.dedupeKey
            ? {
                ...s,
                mediaUrl: remoteUrl ? String(remoteUrl) : s.mediaUrl,
                syncStatus: 'synced',
                syncError: undefined,
              }
            : s,
        );
        if (item.localMediaKey && remoteUrl) {
          await removeLocalMediaBlob(item.localMediaKey);
        }
      } else if (item.action === 'saveClassLog') {
        workingClassLogs = workingClassLogs.map((l) =>
          l.logId === item.dedupeKey
            ? { ...l, syncStatus: 'synced', syncError: undefined }
            : l,
        );
      }
    } catch (err) {
      lastErrorMsg = err instanceof Error ? err.message : 'Lỗi đồng bộ';
      remainingQueue.push({
        ...item,
        attempts: item.attempts + 1,
        lastError: lastErrorMsg,
      });
    }
  }

  workingQueue = remainingQueue;

  // 2. Pull latest data via GET action=getAll and MERGE safely (never wipe existing local submissions!)
  try {
    const resp = await fetchGasJson(`${GAS_WEB_APP_URL}?action=getAll`);
    const payload = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<string, unknown>;

    const remoteStudents = normalizeStudents(payload.students);
    const remoteTasks = normalizeTasks(payload.tasks);
    const remoteSubs = normalizeSubmissions(payload.submissions);
    const remoteClassLogs = normalizeClassLogs(payload.classLogs);

    const pendingDeletedTaskIds = new Set(
      workingQueue.filter((q) => q.action === 'deleteTask').map((q) => q.dedupeKey),
    );
    const pendingSavedTasks = currentState.tasks.filter((t) =>
      workingQueue.some((q) => q.action === 'saveTask' && q.dedupeKey === t.taskId),
    );

    const pendingDeletedLogIds = new Set(
      workingQueue.filter((q) => q.action === 'deleteClassLog').map((q) => q.dedupeKey),
    );
    const pendingSavedLogs = workingClassLogs.filter((l) =>
      workingQueue.some((q) => q.action === 'saveClassLog' && q.dedupeKey === l.logId),
    );

    // Preserve local tasks + merge remote tasks (only excluding tasks explicitly queued for deletion)
    const mergedTasks = deduplicateTasks([
      ...currentState.tasks.filter((t) => !pendingDeletedTaskIds.has(t.taskId)),
      ...remoteTasks.filter((t) => !pendingDeletedTaskIds.has(t.taskId)),
      ...pendingSavedTasks,
    ]);

    const mergedClassLogs = deduplicateClassLogs([
      ...workingClassLogs.filter((l) => !pendingDeletedLogIds.has(l.logId)),
      ...remoteClassLogs.filter((l) => !pendingDeletedLogIds.has(l.logId)),
      ...pendingSavedLogs,
    ]);

    // CRITICAL FIX: Merge remoteSubs WITH ALL workingSubmissions (both pending & synced)
    // so an empty/partial remote response NEVER wipes locally stored submissions!
    const mergedSubmissions = deduplicateSubmissions([...workingSubmissions, ...remoteSubs]);

    const nextState: AppDataState = {
      className: String(payload.className || currentState.className),
      students:
        remoteStudents.length === FIXED_CLASS_SIZE
          ? remoteStudents
          : currentState.students,
      tasks: mergedTasks,
      submissions: mergedSubmissions,
      classLogs: mergedClassLogs,
      pendingQueue: workingQueue,
      lastSyncedAt: new Date().toISOString(),
    };
    saveLocalState(nextState);

    const serverReturnedEmptyWhileLocalHasData =
      remoteSubs.length === 0 && workingSubmissions.length > 0;

    return {
      nextState,
      result: {
        ok: workingQueue.length === 0,
        message:
          workingQueue.length === 0
            ? serverReturnedEmptyWhileLocalHasData
              ? `Đã làm mới kết nối. Google Sheets chưa trả về bài nộp nào, nên vẫn giữ nguyên ${mergedSubmissions.length} bài hiện có trên máy.`
              : syncedCount > 0
                ? `Đã đồng bộ ${syncedCount} mục chờ và hợp nhất ${mergedSubmissions.length} bài nộp mới nhất.`
                : `Đã đồng bộ và hợp nhất dữ liệu mới nhất (${mergedSubmissions.length} bài nộp).`
            : `Đã hợp nhất dữ liệu, còn ${workingQueue.length} mục chờ đồng bộ lại.`,
        syncedCount,
        pendingCount: workingQueue.length,
      },
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : lastErrorMsg || 'Không thể kết nối Google Apps Script';
    const nextState: AppDataState = {
      ...currentState,
      submissions: deduplicateSubmissions(workingSubmissions),
      pendingQueue: workingQueue,
    };
    saveLocalState(nextState);
    return {
      nextState,
      result: {
        ok: false,
        offlineOrBlocked: true,
        message: `${msg} — Toàn bộ ${nextState.submissions.length} bài đã nộp trên máy vẫn được giữ nguyên.`,
        syncedCount,
        pendingCount: workingQueue.length,
      },
    };
  }
}

/**
 * Chỉ dùng trong Cài đặt dữ liệu Giáo viên (có xác nhận 2 bước),
 * tách biệt hoàn toàn với nút Đồng bộ / Làm mới.
 */
export async function clearSubmissionsBeforeDate(
  currentState: AppDataState,
  cutoffDate: string,
  includeTasks: boolean,
): Promise<{ nextState: AppDataState; removedSubmissions: number; removedTasks: number }> {
  const removedSubmissionsList = currentState.submissions.filter((s) => s.date < cutoffDate);
  for (const s of removedSubmissionsList) {
    if (s.localPreviewKey) {
      await removeLocalMediaBlob(s.localPreviewKey);
    }
  }

  const keptSubmissions = currentState.submissions.filter((s) => s.date >= cutoffDate);
  const keptTasks = includeTasks
    ? currentState.tasks.filter((t) => t.date >= cutoffDate)
    : currentState.tasks;

  const removedIds = new Set(removedSubmissionsList.map((s) => s.submissionId));
  const keptQueue = currentState.pendingQueue.filter((q) => !removedIds.has(q.dedupeKey));

  const nextState: AppDataState = {
    ...currentState,
    tasks: keptTasks,
    submissions: keptSubmissions,
    pendingQueue: keptQueue,
  };
  saveLocalState(nextState);

  return {
    nextState,
    removedSubmissions: removedSubmissionsList.length,
    removedTasks: currentState.tasks.length - keptTasks.length,
  };
}
