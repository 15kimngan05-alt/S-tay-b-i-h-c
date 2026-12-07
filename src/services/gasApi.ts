import {
  createDefaultStudents,
  createSampleTasks,
  getTodayIsoDate,
} from '../data/defaultStudents';
import {
  AppDataState,
  AttachmentFile,
  ClassLessonLog,
  LessonProgressStatus,
  MindmapBranch,
  PendingSyncItem,
  Student,
  StudyTask,
  Submission,
  SubmissionReviewStatus,
  SubmissionType,
} from '../types';
import {
  EncodedMedia,
  getLocalMediaBlob,
  inferMimeTypeFromFileName,
  removeLocalMediaBlob,
  saveLocalMediaBlob,
  stripDataUrlPrefix,
} from '../utils/media';
import {
  parseMindmapJsonToBranches,
  resolveSubmissionMindmap,
  unwrapJsonValue,
} from '../utils/mindmap';
import { normalizeNameKey, normalizeSubjectKey, stripVietnameseTones } from '../utils/vietnamese';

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
  return unwrapJsonValue<T>(raw, fallback);
}

export function normalizeIsoDate(raw: unknown): string {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith("'")) s = s.slice(1).trim();

  // YYYY-MM-DD or YYYY/MM/DD without ISO 'T'
  const ymdMatch = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s.*)?$/);
  if (ymdMatch && !s.includes('T')) {
    return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
  }

  // Vietnamese DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s.*)?$/);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    const year = dmyMatch[3];
    const day = second > 12 ? second : first;
    const month = second > 12 ? first : second;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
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
  return parseMindmapJsonToBranches(raw);
}

export function normalizeTaskId(raw: unknown): string {
  return String(raw ?? '').trim();
}

function normalizeDeletedIds(raw: unknown): string[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of parsed) {
    const clean = normalizeTaskId(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out.slice(-500);
}

export function normalizeDismissedAlertIds(raw: unknown): string[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of parsed) {
    const clean = String(item ?? '').trim();
    if (!clean) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.slice(-2000);
}

export function sanitizeAttachmentItem(
  raw: unknown,
  preserveLocalKey = true,
): AttachmentFile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawUrl = String(obj.url ?? obj.driveFileUrl ?? obj.fileUrl ?? '').trim();
  const safeUrl = rawUrl.startsWith('data:') ? undefined : rawUrl || undefined;
  const fileName = String(obj.fileName ?? obj.name ?? '').trim();
  const localPreviewKey =
    preserveLocalKey && obj.localPreviewKey ? String(obj.localPreviewKey).trim() : undefined;
  if (!fileName && !safeUrl && !localPreviewKey) return null;

  const fileSize = Number(obj.fileSize ?? 0);
  return {
    fileId:
      String(obj.fileId ?? obj.id ?? '').trim() ||
      `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    fileName: fileName || 'tep_dinh_kem',
    mimeType: String(obj.mimeType ?? 'application/octet-stream').trim(),
    fileSize: Number.isFinite(fileSize) && fileSize > 0 ? fileSize : 0,
    url: safeUrl,
    localPreviewKey,
    fileHash: obj.fileHash ? String(obj.fileHash).trim() : undefined,
    mediaHash: obj.mediaHash ? String(obj.mediaHash).trim() : undefined,
    imageFingerprint: obj.imageFingerprint ? String(obj.imageFingerprint).trim() : undefined,
    uploadedAt: obj.uploadedAt ? String(obj.uploadedAt).trim() : undefined,
  };
}

export function normalizeAttachments(
  raw: unknown,
  preserveLocalKey = false,
): AttachmentFile[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const out: AttachmentFile[] = [];
  for (const item of parsed) {
    const clean = sanitizeAttachmentItem(item, preserveLocalKey);
    if (!clean || seen.has(clean.fileId)) continue;
    seen.add(clean.fileId);
    out.push(clean);
  }
  return out;
}

function mergeAttachmentLists(
  primaryList?: AttachmentFile[],
  secondaryList?: AttachmentFile[],
): AttachmentFile[] {
  const map = new Map<string, AttachmentFile>();
  for (const att of secondaryList || []) {
    map.set(att.fileId, att);
  }
  for (const att of primaryList || []) {
    const prev = map.get(att.fileId);
    if (!prev) {
      map.set(att.fileId, att);
    } else {
      map.set(att.fileId, {
        ...prev,
        ...att,
        url: att.url || prev.url,
        localPreviewKey: att.localPreviewKey || prev.localPreviewKey,
        fileHash: att.fileHash || prev.fileHash,
        mediaHash: att.mediaHash || prev.mediaHash,
        imageFingerprint: att.imageFingerprint || prev.imageFingerprint,
      });
    }
  }
  return Array.from(map.values());
}

export function normalizeStudentsList(raw: unknown): Student[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed) || parsed.length === 0) return [];
  return parsed
    .slice(0, 200)
    .map((item, idx): Student | null => {
      const fallbackStt = idx + 1;
      const defaultCode = `HS${String(fallbackStt).padStart(2, '0')}`;
      if (typeof item === 'string') {
        const cleanName = item.trim();
        if (!cleanName) return null;
        return {
          id: defaultCode,
          stt: fallbackStt,
          studentCode: defaultCode,
          studentName: cleanName,
          name: cleanName,
          groupName: '',
          note: '',
        };
      }
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const rawStt = Number(obj.stt ?? obj.STT ?? obj.soThuTu ?? obj.index);
      const stt = Number.isFinite(rawStt) && rawStt > 0 ? Math.floor(rawStt) : fallbackStt;
      const fallbackCodeByStt = `HS${String(stt).padStart(2, '0')}`;
      const studentCode = String(
        obj.studentCode ??
          obj.code ??
          obj.maHS ??
          obj.maHocSinh ??
          obj.ma ??
          obj.studentId ??
          obj.id ??
          fallbackCodeByStt,
      ).trim();
      const studentName = String(
        obj.studentName ??
          obj.name ??
          obj.hoTen ??
          obj.hoVaTen ??
          obj.tenHS ??
          obj.fullName ??
          `Học sinh ${stt}`,
      ).trim();
      const groupName = String(
        obj.groupName ?? obj.group ?? obj.to ?? obj.nhom ?? obj.team ?? '',
      ).trim();
      const note = String(obj.note ?? obj.ghiChu ?? obj.remark ?? obj.remarks ?? '').trim();
      const id = String(obj.id ?? obj.studentId ?? studentCode ?? fallbackCodeByStt).trim();

      return {
        id: id || fallbackCodeByStt,
        stt,
        studentCode: studentCode || fallbackCodeByStt,
        studentName: studentName || `Học sinh ${stt}`,
        name: studentName || `Học sinh ${stt}`,
        groupName,
        note,
      };
    })
    .filter((x): x is Student => x !== null);
}

/**
 * Hỗ trợ nhập danh sách học sinh từ nhiều định dạng (từng dòng họ tên, hoặc bảng Excel/Google Sheets/CSV)
 * với tên cột linh hoạt: stt, code/maHS/studentCode, name/hoTen/studentName, group/to/groupName, note/ghiChu.
 */
export function parseStudentsBulkInput(rawText: string): {
  students: Student[];
  detectedFormat: 'table' | 'lines';
} {
  const rawLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) {
    return { students: [], detectedFormat: 'lines' };
  }

  const hasTabOrPipeOrSemi = rawLines.some(
    (l) => l.includes('\t') || l.includes('|') || l.includes(';'),
  );
  const commaRowsCount = rawLines.filter((l) => l.split(',').length >= 2).length;
  const isTable = hasTabOrPipeOrSemi || commaRowsCount >= Math.max(2, Math.floor(rawLines.length * 0.6));

  if (!isTable) {
    const students: Student[] = [];
    rawLines.forEach((line) => {
      const cleanName = line.replace(/^\s*\d+[.):\-\s]+/, '').trim();
      if (!cleanName) return;
      const stt = students.length + 1;
      const code = `HS${String(stt).padStart(2, '0')}`;
      students.push({
        id: code,
        stt,
        studentCode: code,
        studentName: cleanName,
        name: cleanName,
        groupName: '',
        note: '',
      });
    });
    return { students, detectedFormat: 'lines' };
  }

  const delimiter = rawLines.some((l) => l.includes('\t'))
    ? '\t'
    : rawLines.some((l) => l.includes('|'))
      ? '|'
      : rawLines.some((l) => l.includes(';'))
        ? ';'
        : ',';

  const rows = rawLines.map((l) => l.split(delimiter).map((cell) => cell.trim()));

  const mapHeaderField = (
    headerCell: string,
  ): 'stt' | 'studentCode' | 'studentName' | 'groupName' | 'note' | null => {
    const key = stripVietnameseTones(headerCell).replace(/[^a-z0-9]/g, '');
    if (!key) return null;
    if (key === 'stt' || key === 'tt' || key === 'sothutu' || key === 'index') return 'stt';
    if (
      key === 'code' ||
      key === 'mahs' ||
      key === 'mahocsinh' ||
      key === 'studentcode' ||
      key === 'studentid' ||
      key === 'ma'
    ) {
      return 'studentCode';
    }
    if (
      key === 'name' ||
      key === 'hoten' ||
      key === 'hovaten' ||
      key === 'tenhs' ||
      key === 'tenhocsinh' ||
      key === 'studentname' ||
      key === 'fullname'
    ) {
      return 'studentName';
    }
    if (key === 'group' || key === 'groupname' || key === 'to' || key === 'nhom' || key === 'team') {
      return 'groupName';
    }
    if (key === 'note' || key === 'ghichu' || key === 'remark' || key === 'remarks') {
      return 'note';
    }
    return null;
  };

  const firstRowMapped = rows[0].map(mapHeaderField);
  const headerMatches = firstRowMapped.filter((x) => x !== null).length;
  const hasHeader = headerMatches >= 2 || (headerMatches >= 1 && firstRowMapped.includes('studentName'));

  const dataRows = hasHeader ? rows.slice(1) : rows;
  const students: Student[] = [];

  for (const cells of dataRows) {
    if (cells.every((c) => !c)) continue;
    const nextStt = students.length + 1;
    const defaultCode = `HS${String(nextStt).padStart(2, '0')}`;

    if (hasHeader) {
      const draft: Record<string, string> = {};
      firstRowMapped.forEach((field, colIdx) => {
        if (field && cells[colIdx] !== undefined) {
          draft[field] = cells[colIdx];
        }
      });
      const sttNum = Number(draft.stt) || nextStt;
      const code = (draft.studentCode || `HS${String(sttNum).padStart(2, '0')}`).trim();
      const name = (draft.studentName || '').trim();
      if (!name) continue;
      students.push({
        id: code,
        stt: sttNum,
        studentCode: code,
        studentName: name,
        name,
        groupName: (draft.groupName || '').trim(),
        note: (draft.note || '').trim(),
      });
    } else {
      // Heuristic column mapping without header:
      // 2 cols: [code/stt, name] or [name, group/note]
      // 3 cols: [stt/code, name, group] or [code, name, note]
      // 4+ cols: [stt, code, name, group, note] or [code, name, group, note]
      let sttNum = nextStt;
      let code = defaultCode;
      let name = '';
      let group = '';
      let note = '';

      if (cells.length === 1) {
        name = cells[0].replace(/^\s*\d+[.):\-\s]+/, '').trim();
      } else if (cells.length === 2) {
        if (/^\d+$/.test(cells[0])) {
          sttNum = Number(cells[0]) || nextStt;
          code = `HS${String(sttNum).padStart(2, '0')}`;
          name = cells[1];
        } else if (/^[A-Za-z0-9_-]{2,15}$/.test(cells[0]) && /\s/.test(cells[1])) {
          code = cells[0];
          name = cells[1];
        } else {
          name = cells[0];
          group = cells[1];
        }
      } else if (cells.length === 3) {
        if (/^\d+$/.test(cells[0])) {
          sttNum = Number(cells[0]) || nextStt;
          code = `HS${String(sttNum).padStart(2, '0')}`;
          name = cells[1];
          group = cells[2];
        } else {
          code = cells[0] || defaultCode;
          name = cells[1];
          group = cells[2];
        }
      } else {
        if (/^\d+$/.test(cells[0])) {
          sttNum = Number(cells[0]) || nextStt;
          if (cells.length >= 5 || /^[A-Za-z0-9_-]{2,15}$/.test(cells[1])) {
            code = cells[1] || `HS${String(sttNum).padStart(2, '0')}`;
            name = cells[2] || '';
            group = cells[3] || '';
            note = cells[4] || '';
          } else {
            code = `HS${String(sttNum).padStart(2, '0')}`;
            name = cells[1] || '';
            group = cells[2] || '';
            note = cells[3] || '';
          }
        } else {
          code = cells[0] || defaultCode;
          name = cells[1] || '';
          group = cells[2] || '';
          note = cells[3] || '';
        }
      }

      const cleanName = name.trim();
      if (!cleanName) continue;
      students.push({
        id: code.trim() || defaultCode,
        stt: sttNum,
        studentCode: code.trim() || defaultCode,
        studentName: cleanName,
        name: cleanName,
        groupName: group.trim(),
        note: note.trim(),
      });
    }
  }

  return { students, detectedFormat: 'table' };
}

function normalizeTasks(raw: unknown, preserveLocalFields = false): StudyTask[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const date = normalizeIsoDate(obj.date);
      const subject = String(obj.subject || '').trim();
      if (!date || !subject) return null;
      const taskId = normalizeTaskId(obj.taskId ?? obj.id) || `task_${date}_${subject}`;
      const attachments = normalizeAttachments(
        obj.attachments ?? obj.attachmentsJson,
        preserveLocalFields,
      );
      return {
        taskId,
        date,
        subject,
        lessonTitle: String(obj.lessonTitle || obj.title || obj.lesson || ''),
        focusContent: String(obj.focusContent || obj.description || obj.focus || ''),
        deadline: obj.deadline ? String(obj.deadline) : '',
        suggestedMindmap: normalizeBranches(obj.suggestedMindmap ?? obj.mindmapBranches),
        attachments: attachments.length > 0 ? attachments : undefined,
        updatedAt: String(obj.updatedAt || new Date().toISOString()),
      } as StudyTask;
    })
    .filter((x): x is StudyTask => x !== null);
}

function pickSubmissionField(
  obj: Record<string, unknown>,
  objLower: Record<string, unknown>,
  keys: string[],
): unknown {
  for (const k of keys) {
    const direct = obj[k];
    if (direct !== undefined && direct !== null && String(direct).trim() !== '') {
      return direct;
    }
    const lowerVal = objLower[k.toLowerCase()];
    if (lowerVal !== undefined && lowerVal !== null && String(lowerVal).trim() !== '') {
      return lowerVal;
    }
  }
  return undefined;
}

function isDocumentAttachmentRef(mime: string, fname: string): boolean {
  return (
    /\.(doc|docx|xls|xlsx|ppt|pptx|pps|ppsx|pdf|csv|txt|rtf|odt|ods|odp|zip|rar|7z)$/i.test(
      fname,
    ) ||
    mime.includes('wordprocessingml') ||
    mime.includes('msword') ||
    mime.includes('presentationml') ||
    mime.includes('ms-powerpoint') ||
    mime.includes('spreadsheetml') ||
    mime.includes('ms-excel') ||
    mime.includes('opendocument') ||
    mime.includes('pdf') ||
    mime.startsWith('text/')
  );
}

function inferNormalizedSubmissionType(
  rawType: unknown,
  mimeType: string | undefined,
  fileName: string | undefined,
  mediaUrl: string | undefined,
  videoLink: string | undefined,
  mindmapBranches: MindmapBranch[],
  attachments?: AttachmentFile[],
): SubmissionType {
  const t = String(rawType || '').trim().toLowerCase();
  const mime = (mimeType || '').toLowerCase();
  const fname = (fileName || '').toLowerCase();
  const attList = attachments || [];
  const hasAnyMediaRef = Boolean(mediaUrl || videoLink || mime || fname || attList.length > 0);

  if (t === 'file' && hasAnyMediaRef) {
    return 'file';
  }
  if (t === 'mindmap' && (mindmapBranches.length > 0 || !hasAnyMediaRef)) {
    return 'mindmap';
  }
  if ((t === 'image' || t === 'audio' || t === 'video') && (hasAnyMediaRef || mindmapBranches.length === 0)) {
    return t;
  }
  if (attList.length > 1) {
    return 'file';
  }
  if (attList.length === 1) {
    const first = attList[0];
    if (isDocumentAttachmentRef((first.mimeType || '').toLowerCase(), (first.fileName || '').toLowerCase())) {
      return 'file';
    }
  }
  if (isDocumentAttachmentRef(mime, fname)) {
    return 'file';
  }
  if (mindmapBranches.length > 0 && !hasAnyMediaRef) {
    return 'mindmap';
  }
  if (mime.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif)$/i.test(fname)) {
    return 'image';
  }
  if (mime.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(fname)) {
    return 'audio';
  }
  if (mime.startsWith('video/') || /\.(mp4|mov|avi|mkv|m4v|3gp)$/i.test(fname) || videoLink) {
    return 'video';
  }
  if (mime.includes('webm') || /\.webm$/i.test(fname)) {
    return 'audio';
  }
  if (mediaUrl && mindmapBranches.length === 0) {
    return 'image';
  }
  return 'mindmap';
}

export function normalizeSubmissions(
  raw: unknown,
  preserveLocalFields = false,
): Submission[] {
  const parsed = safeParseJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((item, idx): Submission | null => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const objLower: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        objLower[k.toLowerCase()] = v;
      }

      const rawSubmittedAt = pickSubmissionField(obj, objLower, [
        'submittedAt',
        'createdAt',
        'timestamp',
        'updatedAt',
      ]);
      const submittedAt = rawSubmittedAt
        ? String(rawSubmittedAt).trim()
        : new Date().toISOString();

      const rawDate = pickSubmissionField(obj, objLower, ['date', 'ngay', 'studyDate']);
      const date = normalizeIsoDate(rawDate) || normalizeIsoDate(submittedAt);

      const subject =
        String(
          pickSubmissionField(obj, objLower, ['subject', 'mon', 'monHoc', 'subjectName']) || '',
        ).trim() || 'Chưa rõ môn';

      const studentCode = String(
        pickSubmissionField(obj, objLower, ['studentCode', 'code', 'maHS', 'maHocSinh']) || '',
      ).trim();
      const studentId = String(
        pickSubmissionField(obj, objLower, ['studentId', 'idHS']) || studentCode || '',
      ).trim();
      const studentName = String(
        pickSubmissionField(obj, objLower, [
          'studentName',
          'name',
          'hoTen',
          'hoVaTen',
          'tenHS',
          'fullName',
        ]) ||
          studentCode ||
          studentId ||
          '',
      ).trim();

      // Do NOT drop rows solely because studentCode, taskId, fileName, driveFileUrl, or mindmapJson is empty.
      if (!date || (!studentName && !studentCode && !studentId)) return null;

      const rawId = String(
        pickSubmissionField(obj, objLower, ['submissionId', 'id']) || '',
      ).trim();
      const studentSlug =
        stripVietnameseTones(studentCode || studentId || studentName).replace(/[^a-z0-9]/g, '') ||
        'hs';
      const subjectSlug = stripVietnameseTones(subject).replace(/[^a-z0-9]/g, '') || 'mon';
      const tsSlug = submittedAt.replace(/[^a-zA-Z0-9]/g, '').slice(-10) || String(idx);
      const submissionId = rawId || `sub_${date}_${subjectSlug}_${studentSlug}_${idx}_${tsSlug}`;

      const resolvedMindmap = resolveSubmissionMindmap({
        mindmapJson: pickSubmissionField(obj, objLower, ['mindmapJson']),
        mindmapBranches: pickSubmissionField(obj, objLower, ['mindmapBranches']),
        mindmap: pickSubmissionField(obj, objLower, ['mindmap']),
        mindmapData: pickSubmissionField(obj, objLower, ['mindmapData']),
        soDoTuDuy: pickSubmissionField(obj, objLower, ['soDoTuDuy']),
        nodes: pickSubmissionField(obj, objLower, ['nodes']),
        edges: pickSubmissionField(obj, objLower, ['edges', 'links']),
      });
      const mindmapBranches = resolvedMindmap.branches;
      const mindmapJson = resolvedMindmap.mindmapJson;

      const attachments = normalizeAttachments(
        pickSubmissionField(obj, objLower, ['attachmentsJson', 'attachments']),
        preserveLocalFields,
      );
      const firstAtt = attachments[0];

      const driveFileUrlRaw = String(
        pickSubmissionField(obj, objLower, ['driveFileUrl', 'driveUrl', 'fileUrl']) ||
          firstAtt?.url ||
          '',
      ).trim();
      const mediaUrlRaw = String(
        pickSubmissionField(obj, objLower, [
          'mediaUrl',
          'driveFileUrl',
          'fileUrl',
          'driveUrl',
          'url',
        ]) ||
          firstAtt?.url ||
          '',
      ).trim();
      const mediaUrl = (mediaUrlRaw && !mediaUrlRaw.startsWith('data:') ? mediaUrlRaw : '') ||
        (driveFileUrlRaw && !driveFileUrlRaw.startsWith('data:') ? driveFileUrlRaw : '') ||
        undefined;
      const driveFileUrl =
        (driveFileUrlRaw && !driveFileUrlRaw.startsWith('data:') ? driveFileUrlRaw : '') ||
        mediaUrl ||
        undefined;
      const videoLink =
        String(pickSubmissionField(obj, objLower, ['videoLink', 'videoUrl']) || '').trim() ||
        undefined;
      const fileName =
        String(
          pickSubmissionField(obj, objLower, ['fileName', 'tenTep']) || firstAtt?.fileName || '',
        ).trim() || undefined;
      const mimeType =
        String(
          pickSubmissionField(obj, objLower, ['mimeType']) || firstAtt?.mimeType || '',
        ).trim() || undefined;

      const type = inferNormalizedSubmissionType(
        pickSubmissionField(obj, objLower, ['type', 'loai', 'format']),
        mimeType,
        fileName,
        mediaUrl,
        videoLink,
        mindmapBranches,
        attachments,
      );

      const parsedFileSize = Number(
        pickSubmissionField(obj, objLower, ['fileSize']) || firstAtt?.fileSize || 0,
      );
      const parsedDuration = Number(pickSubmissionField(obj, objLower, ['durationSec']));
      const rawSync = String(obj.syncStatus || '').toLowerCase();
      const syncStatus: Submission['syncStatus'] =
        preserveLocalFields && (rawSync === 'pending' || rawSync === 'error') ? rawSync : 'synced';

      const rawReviewStatus = String(
        pickSubmissionField(obj, objLower, ['reviewStatus']) || 'unreviewed',
      )
        .trim()
        .toLowerCase();
      const reviewStatus: SubmissionReviewStatus =
        rawReviewStatus === 'checked' || rawReviewStatus === 'resubmit_required'
          ? rawReviewStatus
          : 'unreviewed';
      const reviewNote =
        String(pickSubmissionField(obj, objLower, ['reviewNote']) || '').trim() || undefined;
      const reviewedBy =
        String(pickSubmissionField(obj, objLower, ['reviewedBy']) || '').trim() || undefined;
      const reviewedAt =
        String(pickSubmissionField(obj, objLower, ['reviewedAt']) || '').trim() || undefined;

      return {
        submissionId,
        taskId:
          String(pickSubmissionField(obj, objLower, ['taskId']) || '').trim() || undefined,
        date,
        subject,
        studentId,
        studentCode: studentCode || undefined,
        studentName,
        type,
        mindmapBranches,
        mindmapJson,
        keywords: String(
          pickSubmissionField(obj, objLower, ['keywords', 'tuKhoa', 'yChinh']) || '',
        ),
        attachments: attachments.length > 0 ? attachments : undefined,
        mediaUrl,
        driveFileUrl,
        localPreviewKey:
          preserveLocalFields && obj.localPreviewKey
            ? String(obj.localPreviewKey)
            : firstAtt?.localPreviewKey,
        fileName,
        mimeType,
        fileSize: Number.isFinite(parsedFileSize) && parsedFileSize > 0 ? parsedFileSize : undefined,
        fileHash:
          String(
            pickSubmissionField(obj, objLower, ['fileHash']) || firstAtt?.fileHash || '',
          ).trim() || undefined,
        mediaHash:
          String(
            pickSubmissionField(obj, objLower, ['mediaHash']) || firstAtt?.mediaHash || '',
          ).trim() || undefined,
        imageFingerprint:
          String(
            pickSubmissionField(obj, objLower, ['imageFingerprint']) ||
              firstAtt?.imageFingerprint ||
              '',
          ).trim() || undefined,
        videoLink,
        durationSec:
          Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : undefined,
        submittedAt,
        reviewStatus,
        reviewNote,
        reviewedBy,
        reviewedAt,
        syncStatus,
        syncError: preserveLocalFields && obj.syncError ? String(obj.syncError) : undefined,
      };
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
      const attachments = normalizeAttachments(
        obj.attachments ?? obj.attachmentsJson,
        preserveLocalStatus,
      );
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
        attachments: attachments.length > 0 ? attachments : undefined,
        recordedBy: String(obj.recordedBy ?? obj.recorderName ?? obj.author ?? '').trim(),
        updatedAt: String(obj.updatedAt || new Date().toISOString()),
        syncStatus,
      } as ClassLessonLog;
    })
    .filter((x): x is ClassLessonLog => x !== null);
}

async function fetchGasJson(
  url: string,
  init?: RequestInit,
  timeoutMs = 25000,
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Lỗi kết nối Google Apps Script (HTTP ${res.status}).`);
    }
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed) {
      throw new Error(
        'Google Apps Script trả về phản hồi rỗng (chưa xác nhận lưu thành công).',
      );
    }
    if (trimmed.startsWith('<') || trimmed.startsWith('<!DOCTYPE')) {
      throw new Error(
        'Google Apps Script trả về trang HTML (vui lòng kiểm tra URL /exec và quyền truy cập Web App "Bất kỳ ai / Anyone").',
      );
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      throw new Error('Phản hồi từ Google Apps Script không đúng định dạng JSON.');
    }
    if (parsed.ok !== true) {
      throw new Error(
        String(
          parsed.error ||
            parsed.message ||
            'Google Apps Script không xác nhận thành công (ok !== true).',
        ),
      );
    }
    return parsed;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Quá thời gian chờ phản hồi từ Google Apps Script (timeout).');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function postGas(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  // Use text/plain to avoid CORS preflight OPTIONS failure on Google Apps Script Web Apps
  const timeoutMs = payload.action === 'uploadAttachment' ? 60000 : 35000;
  return fetchGasJson(
    GAS_WEB_APP_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
    },
    timeoutMs,
  );
}

export function filterTasksByDeleted(tasks: StudyTask[], deletedTaskIds: string[]): StudyTask[] {
  const deletedSet = new Set(deletedTaskIds.map((id) => normalizeTaskId(id).toLowerCase()).filter(Boolean));
  return tasks.filter((t) => {
    const cleanId = normalizeTaskId(t.taskId).toLowerCase();
    return Boolean(cleanId) && !deletedSet.has(cleanId);
  });
}

export function loadLocalState(): AppDataState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppDataState>;
      const normalizedStudents = normalizeStudentsList(parsed.students);
      const students =
        normalizedStudents.length > 0 ? normalizedStudents : createDefaultStudents();
      const deletedTaskIds = normalizeDeletedIds(parsed.deletedTaskIds);
      const dismissedAlertIds = normalizeDismissedAlertIds(parsed.dismissedAlertIds);
      const rawTasks = Array.isArray(parsed.tasks)
        ? normalizeTasks(parsed.tasks, true)
        : createSampleTasks();
      const tasks = filterTasksByDeleted(rawTasks, deletedTaskIds);
      const submissions = Array.isArray(parsed.submissions)
        ? normalizeSubmissions(parsed.submissions, true)
        : [];
      const classLogs = Array.isArray(parsed.classLogs)
        ? normalizeClassLogs(parsed.classLogs, true)
        : [];
      const pendingQueue = Array.isArray(parsed.pendingQueue) ? parsed.pendingQueue : [];
      return {
        className: parsed.className || 'Lớp chủ nhiệm · Sĩ số 44',
        students,
        studentsUpdatedAt: parsed.studentsUpdatedAt || null,
        tasks,
        deletedTaskIds,
        dismissedAlertIds,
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
    studentsUpdatedAt: null,
    tasks: createSampleTasks(getTodayIsoDate()),
    deletedTaskIds: [],
    dismissedAlertIds: [],
    submissions: [],
    classLogs: [],
    pendingQueue: [],
    lastSyncedAt: null,
  };
}

export function saveLocalState(state: AppDataState): void {
  try {
    const deletedTaskIds = normalizeDeletedIds(state.deletedTaskIds || []);
    const dismissedAlertIds = normalizeDismissedAlertIds(state.dismissedAlertIds || []);
    const sanitized: AppDataState = {
      ...state,
      students: normalizeStudentsList(state.students),
      deletedTaskIds,
      dismissedAlertIds,
      tasks: deduplicateTasks(filterTasksByDeleted(state.tasks || [], deletedTaskIds)),
      submissions: deduplicateSubmissions(state.submissions || []),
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

    const primaryMindmap = resolveSubmissionMindmap(primary as unknown as Record<string, unknown>);
    const secondaryMindmap = resolveSubmissionMindmap(
      secondary as unknown as Record<string, unknown>,
    );
    const mergedMindmapBranches =
      primaryMindmap.branches.length > 0 ? primaryMindmap.branches : secondaryMindmap.branches;
    const mergedMindmapJson =
      primaryMindmap.branches.length > 0 ? primaryMindmap.mindmapJson : secondaryMindmap.mindmapJson;

    const mergedAttachments = mergeAttachmentLists(primary.attachments, secondary.attachments);

    const primaryRevAt = primary.reviewedAt ? new Date(primary.reviewedAt).getTime() : 0;
    const secondaryRevAt = secondary.reviewedAt ? new Date(secondary.reviewedAt).getTime() : 0;
    const reviewOwner = secondaryRevAt > primaryRevAt ? secondary : primary;

    byId.set(item.submissionId, {
      ...primary,
      studentId: primary.studentId || secondary.studentId,
      studentCode: primary.studentCode || secondary.studentCode,
      studentName: primary.studentName || secondary.studentName,
      mindmapBranches: mergedMindmapBranches,
      mindmapJson: mergedMindmapJson,
      keywords: primary.keywords || secondary.keywords,
      attachments: mergedAttachments.length > 0 ? mergedAttachments : undefined,
      mediaUrl:
        primary.mediaUrl ||
        secondary.mediaUrl ||
        primary.driveFileUrl ||
        secondary.driveFileUrl ||
        mergedAttachments[0]?.url,
      driveFileUrl:
        primary.driveFileUrl ||
        secondary.driveFileUrl ||
        primary.mediaUrl ||
        secondary.mediaUrl ||
        mergedAttachments[0]?.url,
      localPreviewKey: primary.localPreviewKey || secondary.localPreviewKey,
      fileName: primary.fileName || secondary.fileName || mergedAttachments[0]?.fileName,
      mimeType: primary.mimeType || secondary.mimeType || mergedAttachments[0]?.mimeType,
      fileSize: primary.fileSize || secondary.fileSize || mergedAttachments[0]?.fileSize,
      fileHash: primary.fileHash || secondary.fileHash || mergedAttachments[0]?.fileHash,
      mediaHash: primary.mediaHash || secondary.mediaHash || mergedAttachments[0]?.mediaHash,
      imageFingerprint:
        primary.imageFingerprint ||
        secondary.imageFingerprint ||
        mergedAttachments[0]?.imageFingerprint,
      videoLink: primary.videoLink || secondary.videoLink,
      reviewStatus: reviewOwner.reviewStatus || primary.reviewStatus || secondary.reviewStatus,
      reviewNote:
        reviewOwner.reviewNote !== undefined
          ? reviewOwner.reviewNote
          : primary.reviewNote || secondary.reviewNote,
      reviewedBy: reviewOwner.reviewedBy || primary.reviewedBy || secondary.reviewedBy,
      reviewedAt: reviewOwner.reviewedAt || primary.reviewedAt || secondary.reviewedAt,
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
    const cleanId = normalizeTaskId(t.taskId);
    if (!cleanId) continue;
    const key = cleanId.toLowerCase();
    const existing = byId.get(key);
    if (!existing) {
      byId.set(key, { ...t, taskId: cleanId });
      continue;
    }
    const preferNew = new Date(t.updatedAt).getTime() >= new Date(existing.updatedAt).getTime();
    const primary = preferNew ? t : existing;
    const secondary = preferNew ? existing : t;
    const mergedAttachments = mergeAttachmentLists(primary.attachments, secondary.attachments);
    byId.set(key, {
      ...primary,
      taskId: cleanId,
      attachments: mergedAttachments.length > 0 ? mergedAttachments : undefined,
    });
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
    const mergedAttachments = mergeAttachmentLists(primary.attachments, secondary.attachments);
    byId.set(item.logId, {
      ...primary,
      lessonTitle: primary.lessonTitle || secondary.lessonTitle,
      taughtSection: primary.taughtSection || secondary.taughtSection,
      note: primary.note || secondary.note,
      attachments: mergedAttachments.length > 0 ? mergedAttachments : undefined,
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
  const normalized = normalizeStudentsList(students).map((s, idx) => {
    const stt = idx + 1;
    const defaultCode = `HS${String(stt).padStart(2, '0')}`;
    const studentCode = (s.studentCode || s.id || defaultCode).trim();
    const studentName = (s.studentName || s.name || `Học sinh ${stt}`).trim();
    const id = (s.id || studentCode || defaultCode).trim();
    return {
      ...s,
      id,
      stt,
      studentCode,
      studentName,
      name: studentName,
      groupName: (s.groupName || '').trim(),
      note: (s.note || '').trim(),
    };
  });

  const updatedAt = new Date().toISOString();
  const cleanClassName = className.trim() || 'Lớp chủ nhiệm · Sĩ số 44';

  const payload = {
    action: 'saveStudents',
    className: cleanClassName,
    updatedAt,
    students: normalized,
  };

  let synced = false;
  let error: string | undefined;
  let pendingQueue = currentState.pendingQueue;

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    try {
      await postGas(payload);
      synced = true;
      pendingQueue = pendingQueue.filter((q) => q.action !== 'saveStudents');
    } catch (err) {
      error = err instanceof Error ? err.message : 'Chưa kết nối được Google Apps Script';
    }
  } else {
    error = 'Đang ngoại tuyến, đã lưu bản nháp danh sách học sinh trên thiết bị';
  }

  if (!synced) {
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_students_${Date.now()}`,
      action: 'saveStudents',
      dedupeKey: 'students',
      payload,
      createdAt: updatedAt,
      attempts: 1,
      lastError: error,
    });
  }

  const nextState: AppDataState = {
    ...currentState,
    className: cleanClassName,
    students: normalized,
    studentsUpdatedAt: updatedAt,
    pendingQueue,
    lastSyncedAt: synced ? new Date().toISOString() : currentState.lastSyncedAt,
  };
  saveLocalState(nextState);
  return { nextState, synced, error };
}

function stripLocalPreviewKeys(list?: AttachmentFile[]): Omit<AttachmentFile, 'localPreviewKey'>[] {
  return (list || []).map(({ localPreviewKey: _omit, ...rest }) => rest);
}

async function hydrateAndUploadPendingAttachments(
  attachments: AttachmentFile[] | undefined,
  context: {
    category: 'guide' | 'submission';
    date: string;
    subject: string;
    ownerTag?: string;
  },
): Promise<{
  attachments: AttachmentFile[];
  allUploaded: boolean;
  error?: string;
}> {
  const normalized = normalizeAttachments(attachments, true);
  if (normalized.length === 0) {
    return { attachments: [], allUploaded: true };
  }

  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!isOnline) {
    return {
      attachments: normalized,
      allUploaded: normalized.every((a) => Boolean(a.url)),
      error: 'Thiết bị đang ngoại tuyến',
    };
  }

  const nextList: AttachmentFile[] = [];
  let allUploaded = true;
  let lastError: string | undefined;

  for (const att of normalized) {
    if (att.url && !att.url.startsWith('data:')) {
      nextList.push(att);
      continue;
    }
    if (!att.localPreviewKey) {
      nextList.push(att);
      allUploaded = false;
      continue;
    }

    const media = await getLocalMediaBlob(att.localPreviewKey);
    if (!media || !media.fileBase64) {
      nextList.push(att);
      allUploaded = false;
      lastError = `Không tìm thấy dữ liệu cục bộ của tệp "${att.fileName}" để tải lên.`;
      continue;
    }

    const fileName = media.fileName || att.fileName || `tep_${Date.now()}`;
    const stripped = stripDataUrlPrefix(media.fileBase64);
    const cleanBase64 = stripped.base64;
    if (!cleanBase64) {
      nextList.push(att);
      allUploaded = false;
      lastError = `Dữ liệu tệp "${fileName}" bị trống hoặc không hợp lệ.`;
      continue;
    }
    const resolvedMime = inferMimeTypeFromFileName(
      fileName,
      media.mimeType || att.mimeType || stripped.mimeType,
    );

    try {
      const resp = await postGas({
        action: 'uploadAttachment',
        fileId: att.fileId,
        category: context.category,
        date: context.date,
        subject: context.subject,
        ownerTag: context.ownerTag || '',
        fileName,
        mimeType: resolvedMime,
        fileSize: media.fileSize || att.fileSize,
        fileBase64: cleanBase64,
      });
      const dataObj = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<
        string,
        unknown
      >;
      const uploadedUrl = String(dataObj.url || dataObj.driveFileUrl || '').trim();
      if (!uploadedUrl) {
        throw new Error(`Chưa nhận được liên kết Google Drive cho tệp "${att.fileName}".`);
      }
      nextList.push({
        ...att,
        fileName,
        mimeType: resolvedMime,
        url: uploadedUrl,
      });
    } catch (err) {
      allUploaded = false;
      lastError = err instanceof Error ? err.message : `Lỗi tải tệp "${att.fileName}"`;
      nextList.push(att);
    }
  }

  return { attachments: nextList, allUploaded, error: lastError };
}

export async function saveTaskWithSync(
  currentState: AppDataState,
  task: StudyTask,
): Promise<{ nextState: AppDataState; synced: boolean; error?: string }> {
  const cleanTaskId =
    normalizeTaskId(task.taskId) || `task_${task.date}_${Date.now().toString(36)}`;
  const initialAttachments = normalizeAttachments(task.attachments, true);

  const uploadRes = await hydrateAndUploadPendingAttachments(initialAttachments, {
    category: 'guide',
    date: task.date,
    subject: task.subject.trim(),
    ownerTag: 'GV_HuongDan',
  });

  const cleanTask: StudyTask = {
    ...task,
    taskId: cleanTaskId,
    subject: task.subject.trim(),
    lessonTitle: task.lessonTitle.trim(),
    focusContent: task.focusContent.trim(),
    deadline: task.deadline ? task.deadline.trim() : '',
    attachments: uploadRes.attachments.length > 0 ? uploadRes.attachments : undefined,
    updatedAt: task.updatedAt || new Date().toISOString(),
  };

  // Un-delete if teacher explicitly saves a task with the same taskId again
  const deletedTaskIds = (currentState.deletedTaskIds || []).filter(
    (id) => normalizeTaskId(id).toLowerCase() !== cleanTaskId.toLowerCase(),
  );

  const tasks = deduplicateTasks([
    ...currentState.tasks.filter(
      (t) => normalizeTaskId(t.taskId).toLowerCase() !== cleanTaskId.toLowerCase(),
    ),
    cleanTask,
  ]);
  const payloadForRemote = {
    action: 'saveTask',
    ...cleanTask,
    attachments: stripLocalPreviewKeys(cleanTask.attachments),
  };

  let synced = false;
  let error: string | undefined = uploadRes.error;
  let pendingQueue = currentState.pendingQueue.filter(
    (q) =>
      !(
        q.action === 'deleteTask' &&
        normalizeTaskId(q.dedupeKey).toLowerCase() === cleanTaskId.toLowerCase()
      ),
  );

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    if (uploadRes.allUploaded) {
      try {
        await postGas(payloadForRemote);
        synced = true;
        pendingQueue = pendingQueue.filter(
          (q) =>
            !(
              q.action === 'saveTask' &&
              normalizeTaskId(q.dedupeKey).toLowerCase() === cleanTaskId.toLowerCase()
            ),
        );
      } catch (err) {
        error = err instanceof Error ? err.message : 'Chưa kết nối được Google Apps Script';
      }
    }
  } else {
    error = 'Đang ngoại tuyến, đã lưu bản nháp nhiệm vụ trên thiết bị';
  }

  if (!synced) {
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_task_${cleanTaskId}_${Date.now()}`,
      action: 'saveTask',
      dedupeKey: cleanTaskId,
      payload: {
        action: 'saveTask',
        ...cleanTask,
      },
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: error,
    });
  }

  const nextState: AppDataState = {
    ...currentState,
    tasks,
    deletedTaskIds,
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
  const rawRecord = task as unknown as Record<string, unknown>;
  const cleanTaskId = normalizeTaskId(task.taskId || rawRecord.id);
  const cleanIdLower = cleanTaskId.toLowerCase();

  const deletedTaskIds = normalizeDeletedIds([
    ...(currentState.deletedTaskIds || []),
    cleanTaskId,
  ]);

  const tasks = currentState.tasks.filter(
    (t) => normalizeTaskId(t.taskId).toLowerCase() !== cleanIdLower,
  );
  const payload = {
    action: 'deleteTask',
    taskId: cleanTaskId,
    id: cleanTaskId,
    date: task.date,
    subject: task.subject,
  };

  let synced = false;
  let error: string | undefined;
  let pendingQueue = currentState.pendingQueue.filter(
    (q) =>
      !(
        q.action === 'saveTask' &&
        normalizeTaskId(q.dedupeKey).toLowerCase() === cleanIdLower
      ),
  );

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    try {
      await postGas(payload);
      synced = true;
      pendingQueue = pendingQueue.filter(
        (q) =>
          !(
            q.action === 'deleteTask' &&
            normalizeTaskId(q.dedupeKey).toLowerCase() === cleanIdLower
          ),
      );
    } catch (err) {
      error = err instanceof Error ? err.message : 'Chưa kết nối được Google Apps Script';
    }
  } else {
    error = 'Đang ngoại tuyến, đã xóa trên máy và sẽ đồng bộ xóa lên Google Sheets khi có mạng';
  }

  if (!synced) {
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_del_${cleanTaskId}_${Date.now()}`,
      action: 'deleteTask',
      dedupeKey: cleanTaskId,
      payload,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: error,
    });
  }

  const nextState: AppDataState = {
    ...currentState,
    tasks,
    deletedTaskIds,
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
  const initialAttachments = normalizeAttachments(log.attachments, true);
  const uploadRes = await hydrateAndUploadPendingAttachments(initialAttachments, {
    category: 'guide',
    date: log.date,
    subject: log.subject,
    ownerTag: 'CanBo_TienDo',
  });

  const cleanAttachments = uploadRes.attachments;
  const payloadForRemote = {
    action: 'saveClassLog',
    logId: log.logId,
    date: log.date,
    subject: log.subject,
    lessonTitle: log.lessonTitle,
    taughtSection: log.taughtSection,
    progressStatus: log.progressStatus,
    note: log.note,
    attachments: stripLocalPreviewKeys(cleanAttachments),
    recordedBy: log.recordedBy,
    updatedAt: log.updatedAt,
  };

  let synced = false;
  let error: string | undefined = uploadRes.error;
  let pendingQueue = currentState.pendingQueue.filter(
    (q) => !(q.action === 'deleteClassLog' && q.dedupeKey === log.logId),
  );

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    if (uploadRes.allUploaded) {
      try {
        await postGas(payloadForRemote);
        synced = true;
        pendingQueue = pendingQueue.filter(
          (q) => !(q.action === 'saveClassLog' && q.dedupeKey === log.logId),
        );
      } catch (err) {
        error = err instanceof Error ? err.message : 'Chưa kết nối được Google Apps Script';
      }
    }
  } else {
    error = 'Đang ngoại tuyến, đã lưu tạm nhật ký lớp trên máy';
  }

  if (!synced) {
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_log_${log.logId}_${Date.now()}`,
      action: 'saveClassLog',
      dedupeKey: log.logId,
      payload: {
        ...payloadForRemote,
        attachments: cleanAttachments,
      },
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: error,
    });
  }

  const finalLog: ClassLessonLog = {
    ...log,
    attachments: cleanAttachments.length > 0 ? cleanAttachments : undefined,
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

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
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

  let initialAttachments = normalizeAttachments(submission.attachments, true);
  if (media && initialAttachments.length === 0) {
    initialAttachments = [
      {
        fileId: `att_${submission.submissionId}`,
        fileName: media.fileName || submission.fileName || 'tep_bai_lam',
        mimeType: media.mimeType || submission.mimeType || 'application/octet-stream',
        fileSize: media.fileSize || submission.fileSize || 0,
        localPreviewKey: localMediaKey,
        fileHash: media.fileHash || submission.fileHash,
        mediaHash: media.mediaHash || submission.mediaHash,
        imageFingerprint: media.imageFingerprint || submission.imageFingerprint,
        uploadedAt: submission.submittedAt,
      },
    ];
  }

  const uploadRes = await hydrateAndUploadPendingAttachments(initialAttachments, {
    category: 'submission',
    date: submission.date,
    subject: submission.subject,
    ownerTag: submission.studentCode || submission.studentId || submission.studentName,
  });

  const resolvedAttachments = uploadRes.attachments;
  const primaryAtt = resolvedAttachments[0];
  const primaryRemoteUrl =
    primaryAtt?.url || submission.mediaUrl || submission.driveFileUrl || undefined;

  const resolvedMindmap = resolveSubmissionMindmap(
    submission as unknown as Record<string, unknown>,
  );
  const normalizedSubmission: Omit<Submission, 'syncStatus'> = {
    ...submission,
    studentCode: submission.studentCode || submission.studentId,
    mindmapBranches: resolvedMindmap.branches,
    mindmapJson: resolvedMindmap.mindmapJson,
    attachments: resolvedAttachments.length > 0 ? resolvedAttachments : undefined,
    mediaUrl: primaryRemoteUrl,
    driveFileUrl: primaryRemoteUrl,
    fileName: submission.fileName || media?.fileName || primaryAtt?.fileName,
    mimeType: submission.mimeType || media?.mimeType || primaryAtt?.mimeType,
    fileSize: media?.fileSize ?? submission.fileSize ?? primaryAtt?.fileSize,
    fileHash: media?.fileHash ?? submission.fileHash ?? primaryAtt?.fileHash,
    mediaHash: media?.mediaHash ?? submission.mediaHash ?? primaryAtt?.mediaHash,
    imageFingerprint:
      media?.imageFingerprint ?? submission.imageFingerprint ?? primaryAtt?.imageFingerprint,
  };

  const optimisticSub: Submission = {
    ...normalizedSubmission,
    localPreviewKey: localMediaKey || primaryAtt?.localPreviewKey,
    syncStatus: 'pending',
  };

  // Replace previous submission of the same student for the same date+subject so 1 student has 1 latest slot per subject/day
  const existingWithoutSameSlot = currentState.submissions.filter((s) => {
    if (s.submissionId === normalizedSubmission.submissionId) return false;
    if (s.date !== normalizedSubmission.date) return true;
    if (normalizeSubjectKey(s.subject) !== normalizeSubjectKey(normalizedSubmission.subject)) return true;
    const sameId =
      Boolean(s.studentId && normalizedSubmission.studentId && s.studentId === normalizedSubmission.studentId) ||
      Boolean(s.studentCode && normalizedSubmission.studentCode && s.studentCode === normalizedSubmission.studentCode);
    const sameName =
      Boolean(normalizeNameKey(s.studentName)) &&
      normalizeNameKey(s.studentName) === normalizeNameKey(normalizedSubmission.studentName);
    return !(sameId || sameName);
  });

  const postPayload: Record<string, unknown> = {
    action: 'submitWork',
    submissionId: normalizedSubmission.submissionId,
    taskId: normalizedSubmission.taskId || '',
    date: normalizedSubmission.date,
    subject: normalizedSubmission.subject,
    studentId: normalizedSubmission.studentId,
    studentCode: normalizedSubmission.studentCode || normalizedSubmission.studentId,
    studentName: normalizedSubmission.studentName,
    type: normalizedSubmission.type,
    mindmapBranches: normalizedSubmission.mindmapBranches,
    mindmapJson: normalizedSubmission.mindmapJson,
    keywords: normalizedSubmission.keywords,
    attachments: stripLocalPreviewKeys(resolvedAttachments),
    mediaUrl: primaryRemoteUrl || '',
    driveFileUrl: primaryRemoteUrl || '',
    fileName: normalizedSubmission.fileName || '',
    mimeType: normalizedSubmission.mimeType || '',
    fileSize: normalizedSubmission.fileSize ?? 0,
    fileHash: normalizedSubmission.fileHash ?? '',
    mediaHash: normalizedSubmission.mediaHash ?? '',
    imageFingerprint: normalizedSubmission.imageFingerprint ?? '',
    videoLink: normalizedSubmission.videoLink || '',
    durationSec: normalizedSubmission.durationSec || 0,
    submittedAt: normalizedSubmission.submittedAt,
    reviewStatus: normalizedSubmission.reviewStatus || 'unreviewed',
    reviewNote: normalizedSubmission.reviewNote || '',
    reviewedBy: normalizedSubmission.reviewedBy || '',
    reviewedAt: normalizedSubmission.reviewedAt || '',
  };

  let synced = false;
  let error: string | undefined = uploadRes.error;
  let remoteMediaUrl = primaryRemoteUrl;
  let finalAttachments = resolvedAttachments;
  let pendingQueue = currentState.pendingQueue;

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    if (uploadRes.allUploaded) {
      try {
        const resp = await postGas(postPayload);
        synced = true;
        const dataObj = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<
          string,
          unknown
        >;
        if (dataObj.mediaUrl || dataObj.fileUrl || dataObj.url) {
          remoteMediaUrl = String(dataObj.mediaUrl || dataObj.fileUrl || dataObj.url);
        }
        if (Array.isArray(dataObj.attachments)) {
          finalAttachments = mergeAttachmentLists(
            normalizeAttachments(dataObj.attachments, false),
            resolvedAttachments,
          );
        }
        pendingQueue = pendingQueue.filter(
          (q) => !(q.action === 'submitWork' && q.dedupeKey === submission.submissionId),
        );
      } catch (err) {
        error = err instanceof Error ? err.message : 'Chưa gửi được tới Google Apps Script';
      }
    }
  } else {
    error = 'Mất kết nối mạng, bài làm đã được lưu dự phòng trên máy';
  }

  if (!synced) {
    // Never store Base64 in localStorage queue; blobs stay safely in IndexedDB under localPreviewKey
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_sub_${submission.submissionId}`,
      action: 'submitWork',
      dedupeKey: submission.submissionId,
      payload: {
        ...postPayload,
        attachments: resolvedAttachments,
      },
      localMediaKey,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: error,
    });
  }

  const finalSub: Submission = {
    ...optimisticSub,
    attachments: finalAttachments.length > 0 ? finalAttachments : undefined,
    mediaUrl: remoteMediaUrl,
    driveFileUrl: remoteMediaUrl,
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

export async function reviewSubmissionWithSync(
  currentState: AppDataState,
  params: {
    submissionId: string;
    reviewStatus: SubmissionReviewStatus;
    reviewNote: string;
    reviewedBy: string;
  },
): Promise<{ nextState: AppDataState; synced: boolean; error?: string }> {
  const reviewedAt = new Date().toISOString();
  const cleanNote = params.reviewNote.trim();
  const cleanBy = params.reviewedBy.trim();

  const updatedSubmissions = currentState.submissions.map((sub) =>
    sub.submissionId === params.submissionId
      ? {
          ...sub,
          reviewStatus: params.reviewStatus,
          reviewNote: cleanNote,
          reviewedBy: cleanBy,
          reviewedAt,
        }
      : sub,
  );

  const payload = {
    action: 'reviewSubmission',
    submissionId: params.submissionId,
    reviewStatus: params.reviewStatus,
    reviewNote: cleanNote,
    reviewedBy: cleanBy,
    reviewedAt,
  };

  let synced = false;
  let error: string | undefined;
  let pendingQueue = currentState.pendingQueue;

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    try {
      await postGas(payload);
      synced = true;
      pendingQueue = pendingQueue.filter(
        (q) => !(q.action === 'reviewSubmission' && q.dedupeKey === params.submissionId),
      );
    } catch (err) {
      error = err instanceof Error ? err.message : 'Chưa lưu được đánh giá lên Google Sheets';
    }
  } else {
    error = 'Đang ngoại tuyến, đã lưu tạm đánh giá kiểm soát bài trên máy';
  }

  if (!synced) {
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: `q_rev_${params.submissionId}`,
      action: 'reviewSubmission',
      dedupeKey: params.submissionId,
      payload,
      createdAt: reviewedAt,
      attempts: 1,
      lastError: error,
    });
  }

  const nextState: AppDataState = {
    ...currentState,
    submissions: updatedSubmissions,
    pendingQueue,
    lastSyncedAt: synced ? reviewedAt : currentState.lastSyncedAt,
  };
  saveLocalState(nextState);
  return { nextState, synced, error };
}

export async function dismissDuplicateAlertsWithSync(
  currentState: AppDataState,
  alertIds: string[],
): Promise<{ nextState: AppDataState; synced: boolean; error?: string }> {
  const cleanIds = normalizeDismissedAlertIds(alertIds);
  if (cleanIds.length === 0) {
    return { nextState: currentState, synced: true };
  }

  const dismissedAlertIds = normalizeDismissedAlertIds([
    ...(currentState.dismissedAlertIds || []),
    ...cleanIds,
  ]);

  let synced = false;
  let error: string | undefined;
  let pendingQueue = currentState.pendingQueue;

  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Thiết bị đang ngoại tuyến');
    }
    const resp = await postGas({
      action: 'dismissDuplicateAlerts',
      alertIds: cleanIds,
    });
    const remoteIds = normalizeDismissedAlertIds(resp.dismissedAlertIds);
    if (remoteIds.length > 0) {
      for (const id of remoteIds) {
        if (!dismissedAlertIds.includes(id)) dismissedAlertIds.push(id);
      }
    }
    synced = true;
    // Also merge any earlier queued dismiss items into resolved state if none failed
    pendingQueue = pendingQueue.filter((q) => q.action !== 'dismissDuplicateAlerts');
  } catch (err) {
    error = err instanceof Error ? err.message : 'Chưa đồng bộ được lên Google Sheets';
    const existingPending = pendingQueue.find((q) => q.action === 'dismissDuplicateAlerts');
    const mergedPayloadIds = normalizeDismissedAlertIds([
      ...(existingPending && Array.isArray(existingPending.payload?.alertIds)
        ? (existingPending.payload.alertIds as unknown[])
        : []),
      ...cleanIds,
    ]);
    pendingQueue = upsertPendingItem(pendingQueue, {
      queueId: existingPending?.queueId || `q_dismiss_${Date.now()}`,
      action: 'dismissDuplicateAlerts',
      dedupeKey: 'dismissedAlertIds',
      payload: {
        action: 'dismissDuplicateAlerts',
        alertIds: mergedPayloadIds,
      },
      createdAt: new Date().toISOString(),
      attempts: (existingPending?.attempts || 0) + 1,
      lastError: error,
    });
  }

  const nextState: AppDataState = {
    ...currentState,
    dismissedAlertIds: normalizeDismissedAlertIds(dismissedAlertIds),
    pendingQueue,
    lastSyncedAt: synced ? new Date().toISOString() : currentState.lastSyncedAt,
  };
  saveLocalState(nextState);
  return { nextState, synced, error };
}

export async function fetchByDateFromGas(
  date: string,
  subject?: string,
): Promise<{
  tasks: StudyTask[];
  deletedTaskIds: string[];
  dismissedAlertIds: string[];
  submissions: Submission[];
  classLogs: ClassLessonLog[];
} | null> {
  try {
    const params = new URLSearchParams({
      action: 'getByDate',
      date,
      _t: String(Date.now()),
    });
    if (subject) params.set('subject', subject);
    const resp = await fetchGasJson(`${GAS_WEB_APP_URL}?${params.toString()}`);
    const payload = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<string, unknown>;
    return {
      tasks: normalizeTasks(payload.tasks),
      deletedTaskIds: normalizeDeletedIds(payload.deletedTaskIds),
      dismissedAlertIds: normalizeDismissedAlertIds(payload.dismissedAlertIds),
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
 * Tuyệt đối KHÔNG BAO GIỜ xóa hay ghi đè thành danh sách bài nộp rỗng nếu API trả về trống/lỗi.
 * Đồng thời bảo toàn mọi thao tác xóa nhiệm vụ (`deletedTaskIds`) và thay thế danh sách HS mới hơn.
 */
export async function syncWithGoogleAppsScript(
  stateOrGetter: AppDataState | (() => AppDataState),
): Promise<{ nextState: AppDataState; result: SyncResult }> {
  const getLatestState =
    typeof stateOrGetter === 'function' ? stateOrGetter : () => stateOrGetter;
  const initialState = getLatestState();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      nextState: initialState,
      result: {
        ok: false,
        offlineOrBlocked: true,
        message: 'Thiết bị đang ngoại tuyến. Toàn bộ dữ liệu và bài đã nộp vẫn được giữ an toàn trên máy.',
        syncedCount: 0,
        pendingCount: initialState.pendingQueue.length,
      },
    };
  }

  const syncStartedAt = new Date().toISOString();
  const initialQueue = [...initialState.pendingQueue];
  let workingSubmissions = [...initialState.submissions];
  let workingClassLogs = [...(initialState.classLogs || [])];
  let syncedCount = 0;
  let lastErrorMsg = '';

  const flushedQueueIds = new Set<string>();
  const failedItemsByQueueId = new Map<string, PendingSyncItem>();
  const seenSubmissionIds = new Set<string>();

  // 1. Flush pending queue sequentially
  for (const item of initialQueue) {
    if (item.action === 'submitWork') {
      if (seenSubmissionIds.has(item.dedupeKey)) {
        flushedQueueIds.add(item.queueId);
        continue;
      }
      seenSubmissionIds.add(item.dedupeKey);
    }

    try {
      const payloadToSend: Record<string, unknown> = { ...item.payload };
      if (item.action === 'saveTask') {
        const queuedAtts = normalizeAttachments(payloadToSend.attachments, true);
        if (queuedAtts.length > 0) {
          const upRes = await hydrateAndUploadPendingAttachments(queuedAtts, {
            category: 'guide',
            date: String(payloadToSend.date || ''),
            subject: String(payloadToSend.subject || ''),
            ownerTag: 'GV_HuongDan',
          });
          if (!upRes.allUploaded) {
            throw new Error(upRes.error || 'Chưa tải lên được toàn bộ tệp hướng dẫn.');
          }
          payloadToSend.attachments = stripLocalPreviewKeys(upRes.attachments);
        }
      }
      if (item.action === 'saveClassLog') {
        if (payloadToSend.note === undefined && payloadToSend.progressNote !== undefined) {
          payloadToSend.note = payloadToSend.progressNote;
        }
        if (payloadToSend.recordedBy === undefined && payloadToSend.recorderName !== undefined) {
          payloadToSend.recordedBy = payloadToSend.recorderName;
        }
        const queuedAtts = normalizeAttachments(payloadToSend.attachments, true);
        if (queuedAtts.length > 0) {
          const upRes = await hydrateAndUploadPendingAttachments(queuedAtts, {
            category: 'guide',
            date: String(payloadToSend.date || ''),
            subject: String(payloadToSend.subject || ''),
            ownerTag: 'CanBo_TienDo',
          });
          if (!upRes.allUploaded) {
            throw new Error(upRes.error || 'Chưa tải lên được toàn bộ tệp tiến độ.');
          }
          payloadToSend.attachments = stripLocalPreviewKeys(upRes.attachments);
        }
      }
      if (item.action === 'submitWork') {
        const resolvedQueued = resolveSubmissionMindmap(payloadToSend);
        payloadToSend.mindmapBranches = resolvedQueued.branches;
        payloadToSend.mindmapJson = resolvedQueued.mindmapJson;
        const queuedAtts = normalizeAttachments(payloadToSend.attachments, true);
        if (queuedAtts.length > 0) {
          const upRes = await hydrateAndUploadPendingAttachments(queuedAtts, {
            category: 'submission',
            date: String(payloadToSend.date || ''),
            subject: String(payloadToSend.subject || ''),
            ownerTag: String(
              payloadToSend.studentCode || payloadToSend.studentId || payloadToSend.studentName || '',
            ),
          });
          if (!upRes.allUploaded) {
            throw new Error(upRes.error || 'Chưa tải lên được toàn bộ tệp bài làm.');
          }
          payloadToSend.attachments = stripLocalPreviewKeys(upRes.attachments);
          if (!payloadToSend.mediaUrl && upRes.attachments[0]?.url) {
            payloadToSend.mediaUrl = upRes.attachments[0].url;
            payloadToSend.driveFileUrl = upRes.attachments[0].url;
          }
        }
      }
      if (item.action === 'deleteTask') {
        const cleanId = normalizeTaskId(payloadToSend.taskId ?? payloadToSend.id ?? item.dedupeKey);
        payloadToSend.taskId = cleanId;
        payloadToSend.id = cleanId;
      }
      if (item.localMediaKey && !payloadToSend.mediaUrl) {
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
      flushedQueueIds.add(item.queueId);

      if (item.action === 'submitWork') {
        const dataObj = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<
          string,
          unknown
        >;
        const remoteUrl = dataObj.mediaUrl || dataObj.fileUrl || dataObj.url;
        const remoteAtts = Array.isArray(dataObj.attachments)
          ? normalizeAttachments(dataObj.attachments, false)
          : undefined;
        workingSubmissions = workingSubmissions.map((s) =>
          s.submissionId === item.dedupeKey
            ? {
                ...s,
                attachments: remoteAtts
                  ? mergeAttachmentLists(remoteAtts, s.attachments)
                  : s.attachments,
                mediaUrl: remoteUrl ? String(remoteUrl) : s.mediaUrl,
                driveFileUrl: remoteUrl ? String(remoteUrl) : s.driveFileUrl,
                syncStatus: 'synced',
                syncError: undefined,
              }
            : s,
        );
        if (item.localMediaKey && remoteUrl) {
          await removeLocalMediaBlob(item.localMediaKey);
        }
      } else if (item.action === 'saveClassLog') {
        const dataObj = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<
          string,
          unknown
        >;
        const remoteAtts = Array.isArray(dataObj.attachments)
          ? normalizeAttachments(dataObj.attachments, false)
          : undefined;
        workingClassLogs = workingClassLogs.map((l) =>
          l.logId === item.dedupeKey
            ? {
                ...l,
                attachments: remoteAtts
                  ? mergeAttachmentLists(remoteAtts, l.attachments)
                  : l.attachments,
                syncStatus: 'synced',
                syncError: undefined,
              }
            : l,
        );
      }
    } catch (err) {
      lastErrorMsg = err instanceof Error ? err.message : 'Lỗi đồng bộ';
      failedItemsByQueueId.set(item.queueId, {
        ...item,
        attempts: item.attempts + 1,
        lastError: lastErrorMsg,
      });
    }
  }

  // 2. Pull latest data via GET action=getAll (with cache-buster) and MERGE against latest live state
  try {
    const resp = await fetchGasJson(`${GAS_WEB_APP_URL}?action=getAll&_t=${Date.now()}`);
    const payload = (resp.data && typeof resp.data === 'object' ? resp.data : resp) as Record<string, unknown>;

    // Re-read latest state AFTER async network roundtrips so concurrent deletes/saves are NEVER lost!
    const latest = getLatestState();

    // Reconcile pending queue: keep newly added items + failed items, drop flushed items
    const reconciledQueue: PendingSyncItem[] = [];
    for (const q of latest.pendingQueue) {
      if (flushedQueueIds.has(q.queueId)) continue;
      const updatedFail = failedItemsByQueueId.get(q.queueId);
      reconciledQueue.push(updatedFail || q);
    }

    const remoteStudents = normalizeStudentsList(payload.students);
    const remoteStudentsUpdatedAt = payload.studentsUpdatedAt
      ? String(payload.studentsUpdatedAt)
      : '';
    const hasRemoteTasksArray = Array.isArray(payload.tasks);
    const remoteTasks = normalizeTasks(payload.tasks);
    const remoteDeletedTaskIds = normalizeDeletedIds(payload.deletedTaskIds);
    const remoteDismissedAlertIds = normalizeDismissedAlertIds(payload.dismissedAlertIds);
    const remoteSubs = normalizeSubmissions(payload.submissions);
    const remoteClassLogs = normalizeClassLogs(payload.classLogs);

    const pendingDismissedAlertIds = reconciledQueue
      .filter((q) => q.action === 'dismissDuplicateAlerts')
      .flatMap((q) => normalizeDismissedAlertIds(q.payload?.alertIds));
    const combinedDismissedAlertIds = normalizeDismissedAlertIds([
      ...(latest.dismissedAlertIds || []),
      ...remoteDismissedAlertIds,
      ...pendingDismissedAlertIds,
    ]);

    // Reconcile deletedTaskIds: keep local + remote + queued deleteTask, excluding any task queued to be re-saved
    const pendingSavedTaskIdsLower = new Set(
      reconciledQueue
        .filter((q) => q.action === 'saveTask')
        .map((q) => normalizeTaskId(q.dedupeKey).toLowerCase())
        .filter(Boolean),
    );
    const pendingDeletedTaskIdsLower = new Set(
      reconciledQueue
        .filter((q) => q.action === 'deleteTask')
        .map((q) => normalizeTaskId(q.dedupeKey).toLowerCase())
        .filter(Boolean),
    );

    const combinedDeletedIds = normalizeDeletedIds([
      ...(latest.deletedTaskIds || []),
      ...remoteDeletedTaskIds,
      ...Array.from(pendingDeletedTaskIdsLower),
    ]).filter((id) => !pendingSavedTaskIdsLower.has(normalizeTaskId(id).toLowerCase()));

    const deletedSetLower = new Set(
      combinedDeletedIds.map((id) => normalizeTaskId(id).toLowerCase()),
    );

    const pendingSavedTasks = latest.tasks.filter((t) =>
      pendingSavedTaskIdsLower.has(normalizeTaskId(t.taskId).toLowerCase()),
    );

    // Any task created/edited locally while sync was in-flight must also be preserved
    const inFlightCreatedTasks = latest.tasks.filter(
      (t) =>
        t.updatedAt &&
        t.updatedAt > syncStartedAt &&
        !deletedSetLower.has(normalizeTaskId(t.taskId).toLowerCase()),
    );

    // When getAll succeeds with payload.tasks array, remoteTasks is authoritative for server state
    // so deletions performed on this or another device propagate cleanly and sample tasks don't linger.
    const mergedTasks = filterTasksByDeleted(
      deduplicateTasks(
        hasRemoteTasksArray
          ? [...remoteTasks, ...pendingSavedTasks, ...inFlightCreatedTasks]
          : [...latest.tasks, ...remoteTasks, ...pendingSavedTasks],
      ),
      combinedDeletedIds,
    );

    // Reconcile Students safely:
    // Never overwrite if a saveStudents item is still pending OR local student list was saved more recently than remote!
    const hasPendingStudents = reconciledQueue.some((q) => q.action === 'saveStudents');
    const localStudentsNewerDuringSync = Boolean(
      latest.studentsUpdatedAt && latest.studentsUpdatedAt > syncStartedAt,
    );
    const localStudentsNewerThanRemote = Boolean(
      latest.studentsUpdatedAt &&
        remoteStudentsUpdatedAt &&
        latest.studentsUpdatedAt > remoteStudentsUpdatedAt,
    );

    const shouldKeepLocalStudents =
      hasPendingStudents || localStudentsNewerDuringSync || localStudentsNewerThanRemote;

    const finalStudents =
      !shouldKeepLocalStudents && remoteStudents.length > 0
        ? remoteStudents
        : latest.students;
    const finalClassName =
      !shouldKeepLocalStudents && payload.className
        ? String(payload.className)
        : latest.className;
    const finalStudentsUpdatedAt =
      !shouldKeepLocalStudents && remoteStudentsUpdatedAt
        ? remoteStudentsUpdatedAt
        : latest.studentsUpdatedAt || null;

    const pendingDeletedLogIds = new Set(
      reconciledQueue.filter((q) => q.action === 'deleteClassLog').map((q) => q.dedupeKey),
    );
    const pendingSavedLogs = [...workingClassLogs, ...(latest.classLogs || [])].filter((l) =>
      reconciledQueue.some((q) => q.action === 'saveClassLog' && q.dedupeKey === l.logId),
    );
    const mergedClassLogs = deduplicateClassLogs([
      ...(latest.classLogs || []).filter((l) => !pendingDeletedLogIds.has(l.logId)),
      ...workingClassLogs.filter((l) => !pendingDeletedLogIds.has(l.logId)),
      ...remoteClassLogs.filter((l) => !pendingDeletedLogIds.has(l.logId)),
      ...pendingSavedLogs,
    ]);

    // CRITICAL: Merge remoteSubs WITH ALL latest & workingSubmissions (both pending & synced)
    // so an empty/partial remote response NEVER wipes locally stored submissions!
    const mergedSubmissions = deduplicateSubmissions([
      ...latest.submissions,
      ...workingSubmissions,
      ...remoteSubs,
    ]);

    const nextState: AppDataState = {
      className: finalClassName,
      students: finalStudents,
      studentsUpdatedAt: finalStudentsUpdatedAt,
      tasks: mergedTasks,
      deletedTaskIds: combinedDeletedIds,
      dismissedAlertIds: combinedDismissedAlertIds,
      submissions: mergedSubmissions,
      classLogs: mergedClassLogs,
      pendingQueue: reconciledQueue,
      lastSyncedAt: new Date().toISOString(),
    };
    saveLocalState(nextState);

    const serverReturnedEmptyWhileLocalHasData =
      remoteSubs.length === 0 && latest.submissions.length > 0;

    return {
      nextState,
      result: {
        ok: reconciledQueue.length === 0,
        message:
          reconciledQueue.length === 0
            ? serverReturnedEmptyWhileLocalHasData
              ? `Đã làm mới kết nối. Google Sheets chưa trả về bài nộp nào, nên vẫn giữ nguyên ${mergedSubmissions.length} bài hiện có trên máy.`
              : syncedCount > 0
                ? `Đã đồng bộ ${syncedCount} mục chờ và cập nhật dữ liệu mới nhất (${finalStudents.length} HS, ${mergedTasks.length} nhiệm vụ, ${mergedSubmissions.length} bài nộp).`
                : `Đã đồng bộ dữ liệu mới nhất (${finalStudents.length} HS, ${mergedTasks.length} nhiệm vụ, ${mergedSubmissions.length} bài nộp).`
            : `Đã cập nhật dữ liệu, còn ${reconciledQueue.length} mục chờ đồng bộ lại${lastErrorMsg ? `: ${lastErrorMsg}` : '.'}`,
        syncedCount,
        pendingCount: reconciledQueue.length,
      },
    };
  } catch (err) {
    const latest = getLatestState();
    const reconciledQueue: PendingSyncItem[] = [];
    for (const q of latest.pendingQueue) {
      if (flushedQueueIds.has(q.queueId)) continue;
      const updatedFail = failedItemsByQueueId.get(q.queueId);
      reconciledQueue.push(updatedFail || q);
    }

    const msg =
      err instanceof Error
        ? err.message
        : lastErrorMsg || 'Không thể kết nối Google Apps Script';
    const nextState: AppDataState = {
      ...latest,
      submissions: deduplicateSubmissions([...latest.submissions, ...workingSubmissions]),
      classLogs: deduplicateClassLogs([...(latest.classLogs || []), ...workingClassLogs]),
      pendingQueue: reconciledQueue,
    };
    saveLocalState(nextState);
    return {
      nextState,
      result: {
        ok: false,
        offlineOrBlocked: true,
        message: `${msg} — Toàn bộ ${nextState.submissions.length} bài đã nộp và dữ liệu trên máy vẫn được giữ nguyên.`,
        syncedCount,
        pendingCount: reconciledQueue.length,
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
