import {
  createDefaultStudents,
  createSampleTasks,
  FIXED_CLASS_SIZE,
  getTodayIsoDate,
} from '../data/defaultStudents';
import {
  AppDataState,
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
      const date = String(obj.date || '').slice(0, 10);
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
      const date = String(obj.date || '').slice(0, 10);
      const subject = String(obj.subject || '').trim();
      const studentId = String(obj.studentId || '').trim();
      if (!submissionId || !date || !subject || !studentId) return null;
      const rawType = String(obj.type || 'mindmap').toLowerCase();
      const type: SubmissionType =
        rawType === 'image' || rawType === 'audio' || rawType === 'video' ? rawType : 'mindmap';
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
        videoLink: obj.videoLink ? String(obj.videoLink) : undefined,
        durationSec: obj.durationSec ? Number(obj.durationSec) : undefined,
        submittedAt: String(obj.submittedAt || obj.createdAt || new Date().toISOString()),
        syncStatus: 'synced' as const,
      } as Submission;
    })
    .filter((x): x is Submission => x !== null);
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
      const pendingQueue = Array.isArray(parsed.pendingQueue) ? parsed.pendingQueue : [];
      return {
        className: parsed.className || 'Lớp chủ nhiệm · Sĩ số 44',
        students,
        tasks,
        submissions: deduplicateSubmissions(submissions),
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
    pendingQueue: [],
    lastSyncedAt: null,
  };
}

export function saveLocalState(state: AppDataState): void {
  try {
    const sanitized: AppDataState = {
      ...state,
      submissions: deduplicateSubmissions(state.submissions),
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
 * Deduplicate submissions strictly by `submissionId` (keeping the newest/synced record).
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
    // Prefer synced server version with mediaUrl, or newer submittedAt
    if (existing.syncStatus !== 'synced' && item.syncStatus === 'synced') {
      byId.set(item.submissionId, {
        ...item,
        localPreviewKey: item.localPreviewKey || existing.localPreviewKey,
      });
    } else if (new Date(item.submittedAt).getTime() >= new Date(existing.submittedAt).getTime()) {
      byId.set(item.submissionId, {
        ...item,
        mediaUrl: item.mediaUrl || existing.mediaUrl,
        localPreviewKey: item.localPreviewKey || existing.localPreviewKey,
      });
    }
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
    syncStatus: 'pending',
  };

  // Replace any older submission of the same student for the same date+subject?
  // Wait: keep unique submissionId, or if resubmitting for same student+date+subject, replace local slot cleanly
  const existingWithoutSameSlot = currentState.submissions.filter(
    (s) =>
      s.submissionId !== submission.submissionId &&
      !(s.date === submission.date && s.subject === submission.subject && s.studentId === submission.studentId),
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
): Promise<{ tasks: StudyTask[]; submissions: Submission[] } | null> {
  try {
    const params = new URLSearchParams({ action: 'getByDate', date });
    if (subject) params.set('subject', subject);
    const resp = await fetchGasJson(`${GAS_WEB_APP_URL}?${params.toString()}`);
    const payload = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<string, unknown>;
    return {
      tasks: normalizeTasks(payload.tasks),
      submissions: normalizeSubmissions(payload.submissions),
    };
  } catch {
    return null;
  }
}

/**
 * Flushes all pending offline queue items (deduplicated by submissionId/taskId)
 * and pulls the latest snapshot via GET action=getAll.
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
        message: 'Thiết bị đang ngoại tuyến. Dữ liệu vẫn được lưu an toàn trên máy.',
        syncedCount: 0,
        pendingCount: currentState.pendingQueue.length,
      },
    };
  }

  let workingQueue = [...currentState.pendingQueue];
  let workingSubmissions = [...currentState.submissions];
  let syncedCount = 0;
  let lastErrorMsg = '';

  // 1. Flush pending queue sequentially
  const remainingQueue: PendingSyncItem[] = [];
  const seenSubmissionIds = new Set<string>();

  for (const item of workingQueue) {
    if (item.action === 'submitWork') {
      if (seenSubmissionIds.has(item.dedupeKey)) {
        // Deduplicate queued submission by submissionId
        continue;
      }
      seenSubmissionIds.add(item.dedupeKey);
    }

    try {
      const payloadToSend: Record<string, unknown> = { ...item.payload };
      if (item.localMediaKey) {
        const media = await getLocalMediaBlob(item.localMediaKey);
        if (media) {
          payloadToSend.fileBase64 = media.fileBase64;
          payloadToSend.mimeType = media.mimeType;
          payloadToSend.fileName = media.fileName;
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

  // 2. Pull latest data via GET action=getAll
  try {
    const resp = await fetchGasJson(`${GAS_WEB_APP_URL}?action=getAll`);
    const payload = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<string, unknown>;

    const remoteStudents = normalizeStudents(payload.students);
    const remoteTasks = normalizeTasks(payload.tasks);
    const remoteSubs = normalizeSubmissions(payload.submissions);

    // Keep any pending local deletes out of remoteTasks
    const pendingDeletedTaskIds = new Set(
      workingQueue.filter((q) => q.action === 'deleteTask').map((q) => q.dedupeKey),
    );
    const pendingSavedTasks = currentState.tasks.filter((t) =>
      workingQueue.some((q) => q.action === 'saveTask' && q.dedupeKey === t.taskId),
    );

    const mergedTasks = deduplicateTasks([
      ...remoteTasks.filter((t) => !pendingDeletedTaskIds.has(t.taskId)),
      ...pendingSavedTasks,
    ]);

    // Merge submissions deduplicating strictly by submissionId
    const pendingSubs = workingSubmissions.filter((s) => s.syncStatus !== 'synced');
    const mergedSubmissions = deduplicateSubmissions([...remoteSubs, ...pendingSubs]);

    const nextState: AppDataState = {
      className: String(payload.className || currentState.className),
      students:
        remoteStudents.length === FIXED_CLASS_SIZE
          ? remoteStudents
          : currentState.students,
      tasks: mergedTasks.length > 0 ? mergedTasks : currentState.tasks,
      submissions: mergedSubmissions,
      pendingQueue: workingQueue,
      lastSyncedAt: new Date().toISOString(),
    };
    saveLocalState(nextState);

    return {
      nextState,
      result: {
        ok: workingQueue.length === 0,
        message:
          workingQueue.length === 0
            ? syncedCount > 0
              ? `Đã đồng bộ ${syncedCount} mục chờ và cập nhật dữ liệu mới nhất.`
              : 'Đã đồng bộ dữ liệu mới nhất từ Google Sheets.'
            : `Đã tải dữ liệu mới nhưng còn ${workingQueue.length} mục chờ đồng bộ.`,
        syncedCount,
        pendingCount: workingQueue.length,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : lastErrorMsg || 'Không thể kết nối Google Apps Script';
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
        message: msg,
        syncedCount,
        pendingCount: workingQueue.length,
      },
    };
  }
}
