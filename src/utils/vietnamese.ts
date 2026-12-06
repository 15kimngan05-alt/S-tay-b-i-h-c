import {
  DuplicatePair,
  DuplicateReasonType,
  MindmapBranch,
  MultiSubjectReuseGroup,
  SimilarityMatch,
  Student,
  StudyTask,
  Submission,
} from '../types';
import { getSubmissionMindmapBranches } from './mindmap';

const VIETNAMESE_STOPWORDS = new Set([
  'la', 'va', 'cua', 'cho', 'trong', 'voi', 'cac', 'nhung', 'mot',
  'duoc', 'khi', 'neu', 'thi', 'ma', 'de', 'tu', 'den', 've', 'theo',
  'nhu', 'hoc', 'bai', 'mon', 'so', 'do', 'tu', 'duy', 'phan', 'muc',
  'co', 'khong', 'ban', 'em', 'nay', 'kia', 'nao', 'hay', 'hoac',
]);

export function stripVietnameseTones(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/**
 * Chuẩn hóa văn bản theo Unicode NFC, chuyển chữ thường,
 * loại bỏ dấu câu và khoảng trắng thừa.
 */
export function normalizeTextForComparison(input: string): string {
  return input
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Chuẩn hóa tên học sinh (bỏ dấu, chữ thường, bỏ ký tự đặc biệt, gộp khoảng trắng)
 * để khớp linh hoạt khi studentCode trống hoặc có sai lệch dấu/khoảng trắng.
 */
export function normalizeNameKey(name?: string): string {
  if (!name) return '';
  return stripVietnameseTones(name)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Chuẩn hóa tên môn học (bỏ dấu, chữ thường, đồng nhất i/y như Vật lí <-> Vật lý, Địa lí <-> Địa lý).
 */
export function normalizeSubjectKey(subject?: string): string {
  if (!subject) return '';
  return stripVietnameseTones(subject)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\bly\b/g, 'li')
    .replace(/\bmy\b/g, 'mi')
    .replace(/\bky\b/g, 'ki');
}

function getStudentCandidateCodes(sub: Pick<Submission, 'studentId' | 'studentCode'>): string[] {
  const raw = [sub.studentCode, sub.studentId]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set(raw));
}

function normalizeCompactCode(code: string): string {
  const m = code.match(/^([a-z]*)0*(\d+)$/i);
  if (m) {
    return `${m[1].toLowerCase()}${Number(m[2])}`;
  }
  return code.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

export function doesSubmissionBelongToStudent(
  sub: Pick<Submission, 'studentId' | 'studentCode' | 'studentName'>,
  student: Student,
): boolean {
  const codes = getStudentCandidateCodes(sub);
  const stCodes = [student.studentCode, student.id]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  for (const c of codes) {
    if (stCodes.includes(c)) return true;
  }

  const subNameKey = normalizeNameKey(sub.studentName);
  const stNameKey = normalizeNameKey(student.studentName || student.name);
  if (subNameKey && stNameKey && subNameKey === stNameKey) {
    return true;
  }

  // Fallback compact code (e.g. HS1 <-> HS01 or 1 <-> HS01) only when name doesn't conflict
  if (codes.length > 0) {
    const stCompact = new Set(stCodes.map(normalizeCompactCode));
    const sttStr = String(student.stt);
    for (const c of codes) {
      const cc = normalizeCompactCode(c);
      if (stCompact.has(cc) || cc === sttStr) {
        if (!subNameKey || !stNameKey || subNameKey === stNameKey || subNameKey === c) {
          return true;
        }
      }
    }
  }

  return false;
}

export function findMatchingStudent(
  sub: Pick<Submission, 'studentId' | 'studentCode' | 'studentName'>,
  students: Student[],
): Student | null {
  const codes = getStudentCandidateCodes(sub);
  // 1. Exact code / id match
  if (codes.length > 0) {
    for (const st of students) {
      const stCodes = [st.studentCode, st.id]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean);
      if (codes.some((c) => stCodes.includes(c))) {
        return st;
      }
    }
  }

  // 2. Normalized Vietnamese name match (accent-insensitive, case-insensitive, whitespace-collapsed)
  const subNameKey = normalizeNameKey(sub.studentName);
  if (subNameKey) {
    for (const st of students) {
      const stNameKey = normalizeNameKey(st.studentName || st.name);
      if (stNameKey && stNameKey === subNameKey) {
        return st;
      }
    }
  }

  // 3. Compact code fallback (e.g., "HS1" -> "HS01", "5" -> STT 5) when name doesn't contradict
  if (codes.length > 0) {
    for (const st of students) {
      if (doesSubmissionBelongToStudent(sub, st)) {
        return st;
      }
    }
  }

  return null;
}

export function extractSubmissionTextParts(sub: Submission): string[] {
  const parts: string[] = [];
  for (const branch of getSubmissionMindmapBranches(sub)) {
    if (branch.title && branch.title.trim()) {
      parts.push(branch.title.trim());
    }
    for (const kw of branch.keywords || []) {
      if (kw && kw.trim()) {
        parts.push(kw.trim());
      }
    }
  }
  if (sub.keywords && sub.keywords.trim()) {
    parts.push(sub.keywords.trim());
  }
  return parts;
}

interface TextProfile {
  normalizedFull: string;
  nfcWords: string[];
  nfcWordSet: Set<string>;
  charTrigrams: Set<string>;
  tonedTokens: Set<string>;
  tonedBigrams: Set<string>;
  phraseMap: Map<string, string>;
}

interface TaskExclusionData {
  phrases: string[]; // normalized phrases sorted longest-first
  phraseSet: Set<string>;
}

function buildTaskExclusionMap(allTasks: StudyTask[]): Map<string, TaskExclusionData> {
  const rawMap = new Map<string, Set<string>>();

  const addPhrase = (set: Set<string>, raw: string) => {
    const norm = normalizeTextForComparison(raw);
    if (norm.length >= 4) {
      set.add(norm);
    }
    // Also strip leading numbering like "1. " or "a) " from branch titles
    const withoutIndex = norm.replace(/^\d+\s+/, '').trim();
    if (withoutIndex.length >= 4) {
      set.add(withoutIndex);
    }
  };

  for (const task of allTasks) {
    const key = `${task.date}__${normalizeSubjectKey(task.subject)}`;
    let set = rawMap.get(key);
    if (!set) {
      set = new Set<string>();
      rawMap.set(key, set);
    }
    if (task.subject) addPhrase(set, task.subject);
    if (task.lessonTitle) {
      addPhrase(set, task.lessonTitle);
      for (const seg of task.lessonTitle.split(/[,;:\-\n/|]+/)) {
        addPhrase(set, seg);
      }
    }
    if (task.focusContent) {
      addPhrase(set, task.focusContent);
      for (const seg of task.focusContent.split(/[,;\n/|]+/)) {
        addPhrase(set, seg);
      }
    }
    for (const branch of task.suggestedMindmap || []) {
      if (branch.title) addPhrase(set, branch.title);
      for (const kw of branch.keywords || []) {
        if (kw) addPhrase(set, kw);
      }
    }
  }

  const out = new Map<string, TaskExclusionData>();
  for (const [key, set] of rawMap.entries()) {
    const phrases = Array.from(set).sort((a, b) => b.length - a.length);
    out.set(key, { phrases, phraseSet: set });
  }
  return out;
}

function stripExcludedPhrases(normalizedText: string, exclusion?: TaskExclusionData): string {
  if (!normalizedText || !exclusion || exclusion.phrases.length === 0) {
    return normalizedText;
  }
  let text = ` ${normalizedText} `;
  for (const phrase of exclusion.phrases) {
    if (!text.includes(` ${phrase} `)) continue;
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\s)${escaped}(?=\\s|$)`, 'g');
    text = text.replace(re, ' ');
    text = ` ${text.replace(/\s+/g, ' ').trim()} `;
  }
  return text.replace(/\s+/g, ' ').trim();
}

function buildTextProfile(sub: Submission, exclusion?: TaskExclusionData): TextProfile {
  const rawParts = extractSubmissionTextParts(sub);
  const cleanedParts: string[] = [];
  const phraseMap = new Map<string, string>();
  const tonedTokens = new Set<string>();
  const tonedBigrams = new Set<string>();

  for (const rawPart of rawParts) {
    const subPhrases = rawPart
      .split(/[,;\n/|]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);

    for (const phrase of subPhrases) {
      const cleanedPhraseNorm = stripExcludedPhrases(normalizeTextForComparison(phrase), exclusion);
      if (
        cleanedPhraseNorm.length >= 3 &&
        !exclusion?.phraseSet.has(cleanedPhraseNorm) &&
        !phraseMap.has(cleanedPhraseNorm)
      ) {
        phraseMap.set(cleanedPhraseNorm, phrase);
      }
    }

    const cleanedPartNorm = stripExcludedPhrases(normalizeTextForComparison(rawPart), exclusion);
    if (cleanedPartNorm) {
      cleanedParts.push(cleanedPartNorm);

      const words = stripVietnameseTones(cleanedPartNorm)
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 2 && !VIETNAMESE_STOPWORDS.has(w));

      for (let i = 0; i < words.length; i++) {
        tonedTokens.add(words[i]);
        if (i + 1 < words.length) {
          tonedBigrams.add(`${words[i]} ${words[i + 1]}`);
        }
      }
    }
  }

  const normalizedFull = stripExcludedPhrases(
    cleanedParts.join(' ').replace(/\s+/g, ' ').trim(),
    exclusion,
  );
  const nfcWords = normalizedFull ? normalizedFull.split(' ').filter(Boolean) : [];
  const nfcWordSet = new Set(nfcWords);

  const charTrigrams = new Set<string>();
  const compact = normalizedFull.replace(/\s+/g, ' ');
  if (compact.length >= 3) {
    for (let i = 0; i <= compact.length - 3; i++) {
      charTrigrams.add(compact.slice(i, i + 3));
    }
  }

  return {
    normalizedFull,
    nfcWords,
    nfcWordSet,
    charTrigrams,
    tonedTokens,
    tonedBigrams,
    phraseMap,
  };
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function diceWords(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const countsA = new Map<string, number>();
  for (const w of a) countsA.set(w, (countsA.get(w) || 0) + 1);
  let overlap = 0;
  for (const w of b) {
    const c = countsA.get(w) || 0;
    if (c > 0) {
      overlap++;
      countsA.set(w, c - 1);
    }
  }
  return (2 * overlap) / (a.length + b.length);
}

function levenshteinSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const s1 = a.slice(0, 320);
  const s2 = b.slice(0, 320);
  const m = s1.length;
  const n = s2.length;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  const maxLen = Math.max(m, n);
  return maxLen === 0 ? 1 : 1 - prev[n] / maxLen;
}

function extractCanonicalLinkKey(url?: string): string | null {
  if (!url || !url.trim()) return null;
  const driveId = extractGoogleDriveFileId(url);
  if (driveId) return `drive:${driveId}`;
  const ytMatch = url.match(
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{6,})/,
  );
  if (ytMatch?.[1]) return `yt:${ytMatch[1]}`;
  return url.trim().toLowerCase().replace(/\/+$/, '');
}

function isGenericGeneratedFileName(name?: string): boolean {
  if (!name) return true;
  return /^(ghiam_|mindmap_|image_|photo_|video_|recording_)\d+/i.test(name.trim());
}

const POPCOUNT_4BIT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/**
 * So sánh 2 imageFingerprint (dHash hex) bằng khoảng cách Hamming.
 * Trả về % tương đồng (0..100).
 */
export function compareImageFingerprints(fpA?: string, fpB?: string): number {
  if (!fpA || !fpB) return 0;
  const hexA = fpA.replace(/^dhash_/, '');
  const hexB = fpB.replace(/^dhash_/, '');
  if (!hexA || hexA.length !== hexB.length) return 0;
  if (hexA === hexB) return 100;

  let diffBits = 0;
  const totalBits = hexA.length * 4;
  for (let i = 0; i < hexA.length; i++) {
    const aVal = parseInt(hexA[i], 16);
    const bVal = parseInt(hexB[i], 16);
    if (Number.isNaN(aVal) || Number.isNaN(bVal)) return 0;
    diffBits += POPCOUNT_4BIT[aVal ^ bVal];
  }
  return Math.round(((totalBits - diffBits) / totalBits) * 100);
}

interface AttachmentMatchInfo {
  matched: boolean;
  score: number;
  detail: string;
  isRenamed: boolean;
}

export function compareAttachments(a: Submission, b: Submission): AttachmentMatchInfo {
  const hasAttachmentsA = (a.attachments?.length || 0) > 0 || Boolean(a.mediaHash || a.fileHash || a.imageFingerprint || a.fileSize || a.mediaUrl || a.driveFileUrl || a.videoLink);
  const hasAttachmentsB = (b.attachments?.length || 0) > 0 || Boolean(b.mediaHash || b.fileHash || b.imageFingerprint || b.fileSize || b.mediaUrl || b.driveFileUrl || b.videoLink);
  if ((a.type === 'mindmap' && !hasAttachmentsA) || (b.type === 'mindmap' && !hasAttachmentsB)) {
    return { matched: false, score: 0, detail: '', isRenamed: false };
  }

  // Check across multi-file attachment lists first if present
  if ((a.attachments?.length || 0) > 0 && (b.attachments?.length || 0) > 0) {
    for (const attA of a.attachments!) {
      for (const attB of b.attachments!) {
        const subAProxy: Submission = {
          ...a,
          type: attA.imageFingerprint ? 'image' : 'file',
          fileName: attA.fileName,
          mimeType: attA.mimeType,
          fileSize: attA.fileSize,
          fileHash: attA.fileHash,
          mediaHash: attA.mediaHash,
          imageFingerprint: attA.imageFingerprint,
          mediaUrl: attA.url,
          driveFileUrl: attA.url,
          attachments: undefined,
        };
        const subBProxy: Submission = {
          ...b,
          type: attB.imageFingerprint ? 'image' : 'file',
          fileName: attB.fileName,
          mimeType: attB.mimeType,
          fileSize: attB.fileSize,
          fileHash: attB.fileHash,
          mediaHash: attB.mediaHash,
          imageFingerprint: attB.imageFingerprint,
          mediaUrl: attB.url,
          driveFileUrl: attB.url,
          attachments: undefined,
        };
        const res = compareAttachments(subAProxy, subBProxy);
        if (res.matched) return res;
      }
    }
  }

  const nameA = (a.fileName || '').trim().toLowerCase();
  const nameB = (b.fileName || '').trim().toLowerCase();
  const isRenamed = Boolean(nameA && nameB && nameA !== nameB);

  // 1. Exact SHA-256 of encoded media payload (mediaHash)
  if (a.mediaHash && b.mediaHash && a.mediaHash === b.mediaHash) {
    return {
      matched: true,
      score: 100,
      detail: isRenamed
        ? `Trùng khớp 100% mã nội dung tệp dù khác tên ("${a.fileName}" ↔ "${b.fileName}")`
        : `Trùng khớp 100% mã nội dung tệp (${a.fileName || a.type})`,
      isRenamed,
    };
  }

  // 2. Exact SHA-256 of original file bytes (fileHash)
  if (a.fileHash && b.fileHash && a.fileHash === b.fileHash) {
    return {
      matched: true,
      score: 100,
      detail: isRenamed
        ? `Trùng khớp 100% mã băm tệp gốc dù khác tên ("${a.fileName}" ↔ "${b.fileName}")`
        : `Trùng khớp 100% mã băm tệp gốc (${a.fileName || a.type})`,
      isRenamed,
    };
  }

  // 3. Normalized perceptual imageFingerprint (resilient to rename, resize, light re-compression)
  if (a.imageFingerprint && b.imageFingerprint) {
    const visualScore = compareImageFingerprints(a.imageFingerprint, b.imageFingerprint);
    if (visualScore >= 92) {
      return {
        matched: true,
        score: visualScore,
        detail: isRenamed
          ? `Ảnh trùng khớp cấu trúc hình ảnh (${visualScore}%) dù khác tên ("${a.fileName}" ↔ "${b.fileName}")`
          : `Ảnh trùng khớp cấu trúc hình ảnh (${visualScore}%)`,
        isRenamed,
      };
    }
  }

  // 4. Identical Drive/YouTube/video link
  const linkA = extractCanonicalLinkKey(a.videoLink || a.mediaUrl || a.driveFileUrl);
  const linkB = extractCanonicalLinkKey(b.videoLink || b.mediaUrl || b.driveFileUrl);
  if (linkA && linkB && linkA === linkB) {
    return {
      matched: true,
      score: 100,
      detail: 'Nộp cùng một đường dẫn tệp/video giống hệt nhau',
      isRenamed,
    };
  }

  // 5. Same fileSize (> 1KB) + same type/mimeType regardless of filename
  if (a.fileSize && b.fileSize && a.fileSize > 1024 && a.fileSize === b.fileSize && a.type === b.type) {
    if (!a.mimeType || !b.mimeType || a.mimeType === b.mimeType) {
      return {
        matched: true,
        score: 96,
        detail: isRenamed
          ? `Cùng dung lượng chính xác (${a.fileSize.toLocaleString('vi-VN')} bytes) nhưng khác tên ("${a.fileName}" ↔ "${b.fileName}")`
          : `Cùng dung lượng chính xác (${a.fileSize.toLocaleString('vi-VN')} bytes)`,
        isRenamed,
      };
    }
  }

  // 6. Legacy fallback when no hashes/sizes were stored yet, exact non-generic filename match
  if (
    a.type === b.type &&
    nameA &&
    nameB &&
    nameA === nameB &&
    !isGenericGeneratedFileName(nameA)
  ) {
    return {
      matched: true,
      score: 90,
      detail: `Cùng tên tệp đính kèm "${a.fileName}"`,
      isRenamed: false,
    };
  }

  return { matched: false, score: 0, detail: '', isRenamed: false };
}

function computeTextSimilarity(
  pa: TextProfile,
  pb: TextProfile,
): { score: number; sharedKeywords: string[] } {
  if (pa.normalizedFull.length < 3 || pb.normalizedFull.length < 3) {
    return { score: 0, sharedKeywords: [] };
  }

  let sharedPhrases: string[] = [];
  for (const [norm, display] of pa.phraseMap.entries()) {
    if (pb.phraseMap.has(norm)) {
      sharedPhrases.push(display);
    }
  }
  if (sharedPhrases.length === 0) {
    const sharedBigrams: string[] = [];
    for (const bg of pa.tonedBigrams) {
      if (pb.tonedBigrams.has(bg)) sharedBigrams.push(bg);
    }
    sharedPhrases = sharedBigrams.slice(0, 5);
    if (sharedPhrases.length === 0) {
      for (const tk of pa.nfcWords) {
        if (tk.length >= 2 && pb.nfcWordSet.has(tk)) sharedPhrases.push(tk);
        if (sharedPhrases.length >= 6) break;
      }
    }
  }

  if (pa.normalizedFull === pb.normalizedFull) {
    return {
      score: 100,
      sharedKeywords: sharedPhrases.length > 0 ? sharedPhrases.slice(0, 6) : [pa.normalizedFull.slice(0, 60)],
    };
  }

  const wordDice = diceWords(pa.nfcWords, pb.nfcWords);
  const trigramJaccard =
    pa.charTrigrams.size > 0 && pb.charTrigrams.size > 0
      ? jaccard(pa.charTrigrams, pb.charTrigrams)
      : wordDice;
  const editSim = levenshteinSimilarity(pa.normalizedFull, pb.normalizedFull);
  const tonedTokenScore =
    pa.tonedTokens.size > 0 && pb.tonedTokens.size > 0
      ? jaccard(pa.tonedTokens, pb.tonedTokens)
      : wordDice;

  const blended = Math.max(
    editSim * 0.55 + wordDice * 0.45,
    wordDice * 0.6 + trigramJaccard * 0.4,
    tonedTokenScore * 0.65 + trigramJaccard * 0.35,
  );

  const score = Math.min(100, Math.round(blended * 100));
  return { score, sharedKeywords: sharedPhrases.slice(0, 6) };
}

function compareOrderChronological(a: Submission, b: Submission): [Submission, Submission] {
  if (a.date !== b.date) {
    return a.date <= b.date ? [a, b] : [b, a];
  }
  const tA = new Date(a.submittedAt).getTime() || 0;
  const tB = new Date(b.submittedAt).getTime() || 0;
  if (tA !== tB) return tA < tB ? [a, b] : [b, a];
  return a.submissionId <= b.submissionId ? [a, b] : [b, a];
}

export function buildDuplicatePairId(subIdA: string, subIdB: string): string {
  const [id1, id2] = [String(subIdA || '').trim(), String(subIdB || '').trim()].sort();
  return `pair__${id1}__${id2}`;
}

export interface GlobalDuplicateAnalysisResult {
  similarityMap: Record<string, SimilarityMatch[]>;
  duplicatePairs: DuplicatePair[];
  multiSubjectReuseGroups: MultiSubjectReuseGroup[];
}

export const MIN_TEXT_DUPLICATE_CHARS = 80;
export const HIGH_TEXT_DUPLICATE_SCORE = 90;
export const MEDIUM_TEXT_SIMILARITY_SCORE = 80;

/**
 * Phân tích đối chiếu trùng lặp XUYÊN SUỐT toàn bộ lịch sử bài nộp với 2 cơ chế tách biệt:
 * 1. Trùng tệp đính kèm (mediaHash / fileHash / imageFingerprint / fileSize+mime / link):
 *    Cảnh báo đỏ ngay khi 2 bài nộp dùng chung 1 tệp ảnh/âm thanh/video (kể cả khác tên file, khác môn, khác ngày).
 * 2. Trùng nội dung văn bản / sơ đồ tư duy (keywords / mindmap):
 *    - Loại trừ tên bài học / chủ đề và từ khóa chung của nhiệm vụ trước khi tính % giống nhau.
 *    - Chỉ so sánh khi phần nội dung sau loại trừ đạt tối thiểu 80 ký tự.
 *    - >= 90%: cảnh báo đỏ "Trùng văn bản"; 80%–89%: tham khảo nhẹ "Giống nhiều ý chính"; < 80%: hợp lệ bình thường.
 */
export function computeGlobalDuplicateAnalysis(
  allSubmissions: Submission[],
  allTasks: StudyTask[] = [],
  dismissedAlertIds: string[] = [],
): GlobalDuplicateAnalysisResult {
  const dismissedSet = new Set(
    dismissedAlertIds.map((id) => String(id || '').trim()).filter(Boolean),
  );
  const dismissedMultiPairIds = new Set<string>();
  const similarityMap: Record<string, SimilarityMatch[]> = {};
  const duplicatePairs: DuplicatePair[] = [];
  const multiSubjectReuseGroups: MultiSubjectReuseGroup[] = [];
  const profiles = new Map<string, TextProfile>();
  const taskExclusionMap = buildTaskExclusionMap(allTasks);

  const getStudentSlotKey = (sub: Submission): string =>
    (sub.studentId || sub.studentCode || normalizeNameKey(sub.studentName) || sub.submissionId)
      .trim()
      .toLowerCase();

  // Keep latest submission per (studentKey, date, subjectKey) to avoid stale duplicates from same slot
  const latestBySlot = new Map<string, Submission>();
  const sorted = [...allSubmissions].sort(
    (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
  );
  for (const sub of sorted) {
    const slotKey = `${getStudentSlotKey(sub)}__${sub.date}__${normalizeSubjectKey(sub.subject)}`;
    if (!latestBySlot.has(slotKey)) {
      latestBySlot.set(slotKey, sub);
    }
  }
  const activeSubs = Array.from(latestBySlot.values());

  for (const sub of activeSubs) {
    const taskKey = `${sub.date}__${normalizeSubjectKey(sub.subject)}`;
    profiles.set(sub.submissionId, buildTextProfile(sub, taskExclusionMap.get(taskKey)));
    similarityMap[sub.submissionId] = [];
  }

  // 1. Detect "1 HS dùng chung 1 ảnh/tệp cho nhiều môn trong ngày"
  const byStudentDay = new Map<string, Submission[]>();
  for (const sub of activeSubs) {
    const hasAnyFile =
      sub.type !== 'mindmap' ||
      (sub.attachments?.length || 0) > 0 ||
      Boolean(sub.mediaUrl || sub.driveFileUrl || sub.mediaHash || sub.fileHash);
    if (!hasAnyFile) continue;
    const key = `${getStudentSlotKey(sub)}__${sub.date}`;
    const arr = byStudentDay.get(key) || [];
    arr.push(sub);
    byStudentDay.set(key, arr);
  }

  for (const [, subs] of byStudentDay.entries()) {
    if (subs.length < 2) continue;

    // Union-Find over attachments of the same student on the same day
    const parent = subs.map((_, idx) => idx);
    const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    const union = (x: number, y: number) => {
      const rx = find(x);
      const ry = find(y);
      if (rx !== ry) parent[ry] = rx;
    };

    const edgeDetails = new Map<string, AttachmentMatchInfo>();
    for (let i = 0; i < subs.length; i++) {
      for (let j = i + 1; j < subs.length; j++) {
        if (normalizeSubjectKey(subs[i].subject) === normalizeSubjectKey(subs[j].subject)) continue;
        const att = compareAttachments(subs[i], subs[j]);
        if (att.matched) {
          union(i, j);
          edgeDetails.set(`${i}_${j}`, att);
        }
      }
    }

    const clusters = new Map<number, number[]>();
    for (let i = 0; i < subs.length; i++) {
      const root = find(i);
      const arr = clusters.get(root) || [];
      arr.push(i);
      clusters.set(root, arr);
    }

    for (const [, idxs] of clusters.entries()) {
      if (idxs.length < 2) continue;
      const groupSubs = idxs.map((idx) => subs[idx]);
      const distinctSubjects = new Set(groupSubs.map((s) => s.subject.toLowerCase()));
      if (distinctSubjects.size < 2) continue;

      const date = groupSubs[0].date;
      const dayTasksCount = Math.max(
        groupSubs.length,
        allTasks.filter((t) => t.date === date).length,
      );

      let maxScore = 95;
      let sampleDetail = 'Cùng mã nhận diện ảnh/tệp trên nhiều môn học';
      let hasRenamedFiles = false;
      const fileNames = new Set(groupSubs.map((s) => (s.fileName || '').trim().toLowerCase()).filter(Boolean));
      if (fileNames.size > 1) hasRenamedFiles = true;

      for (let p = 0; p < idxs.length; p++) {
        for (let q = p + 1; q < idxs.length; q++) {
          const info = edgeDetails.get(`${idxs[p]}_${idxs[q]}`) || edgeDetails.get(`${idxs[q]}_${idxs[p]}`);
          if (info) {
            maxScore = Math.max(maxScore, info.score);
            sampleDetail = info.detail;
            if (info.isRenamed) hasRenamedFiles = true;
          }
        }
      }

      const hasImage = groupSubs.some((s) => s.type === 'image');
      const reasonLabel = hasImage
        ? '1 HS dùng chung 1 ảnh cho nhiều môn trong ngày'
        : '1 HS dùng chung 1 tệp cho nhiều môn trong ngày';

      const studentKey = getStudentSlotKey(groupSubs[0]);
      const sortedSubIds = [...groupSubs]
        .map((s) => String(s.submissionId || '').trim())
        .sort();
      const groupId = `multi__${studentKey}__${date}__${sortedSubIds.join('__')}`;

      if (dismissedSet.has(groupId)) {
        for (let p = 0; p < sortedSubIds.length; p++) {
          for (let q = p + 1; q < sortedSubIds.length; q++) {
            dismissedMultiPairIds.add(buildDuplicatePairId(sortedSubIds[p], sortedSubIds[q]));
          }
        }
        continue;
      }

      multiSubjectReuseGroups.push({
        groupId,
        date,
        studentId: groupSubs[0].studentId,
        studentName: groupSubs[0].studentName,
        submissions: groupSubs,
        matchedSubjectCount: distinctSubjects.size,
        totalDayTaskCount: dayTasksCount,
        score: maxScore,
        reasonLabel,
        fileMatchDetail: sampleDetail,
        hasRenamedFiles,
      });
    }
  }

  // 2. Pairwise cross-history comparison (across different students, subjects, and dates)
  for (let i = 0; i < activeSubs.length; i++) {
    for (let j = i + 1; j < activeSubs.length; j++) {
      const rawA = activeSubs[i];
      const rawB = activeSubs[j];
      const [subA, subB] = compareOrderChronological(rawA, rawB);
      const pairId = buildDuplicatePairId(subA.submissionId, subB.submissionId);
      if (dismissedSet.has(pairId)) continue;

      const sameStudent = getStudentSlotKey(subA) === getStudentSlotKey(subB);
      const sameDate = subA.date === subB.date;
      const sameSubject = normalizeSubjectKey(subA.subject) === normalizeSubjectKey(subB.subject);

      if (sameStudent && sameDate && !sameSubject && dismissedMultiPairIds.has(pairId)) {
        continue;
      }

      // Never compare identical slot
      if (sameStudent && sameDate && sameSubject) continue;

      const pa = profiles.get(subA.submissionId)!;
      const pb = profiles.get(subB.submissionId)!;

      const fileRes = compareAttachments(subA, subB);
      const isCrossDate = !sameDate;
      const isCrossSubject = !sameSubject;
      const isRenamedFile = fileRes.matched && fileRes.isRenamed;

      let finalScore = 0;
      let reasonType: DuplicateReasonType = 'similar';
      let reasonLabel = '';
      let level: 'high' | 'medium' = 'medium';
      const tags: string[] = [];
      let fileMatchDetail: string | undefined;
      let sharedKeywords: string[] = [];

      if (fileRes.matched) {
        finalScore = fileRes.score;
        level = 'high';
        fileMatchDetail = fileRes.detail;

        if (sameStudent && sameDate && isCrossSubject) {
          reasonType = 'same_student_multi_subject';
          reasonLabel = 'Trùng tệp đính kèm';
          tags.push('Trùng tệp đính kèm', '1 HS dùng chung cho nhiều môn trong ngày');
          if (isRenamedFile) tags.push('Khác tên file');
        } else if (isCrossDate) {
          reasonType = 'file_cross_date';
          reasonLabel = 'Trùng tệp đính kèm';
          tags.push('Trùng tệp đính kèm', 'Khác ngày');
          if (isCrossSubject) tags.push('Khác môn');
          if (isRenamedFile) tags.push('Khác tên file');
        } else if (isCrossSubject) {
          reasonType = 'file_cross_subject';
          reasonLabel = 'Trùng tệp đính kèm';
          tags.push('Trùng tệp đính kèm', 'Khác môn');
          if (isRenamedFile) tags.push('Khác tên file');
        } else if (isRenamedFile) {
          reasonType = 'file_renamed';
          reasonLabel = 'Trùng tệp đính kèm';
          tags.push('Trùng tệp đính kèm', 'Khác tên file');
        } else {
          reasonType = 'file';
          reasonLabel = 'Trùng tệp đính kèm';
          tags.push('Trùng tệp đính kèm');
        }
      } else {
        // Mechanism 2: Text / mindmap comparison (only when remaining content >= 80 chars after excluding topic & task keywords)
        const meetsMinLength =
          pa.normalizedFull.length >= MIN_TEXT_DUPLICATE_CHARS &&
          pb.normalizedFull.length >= MIN_TEXT_DUPLICATE_CHARS;

        if (!meetsMinLength) {
          continue;
        }

        const textRes = computeTextSimilarity(pa, pb);
        sharedKeywords = textRes.sharedKeywords;

        if (textRes.score >= HIGH_TEXT_DUPLICATE_SCORE) {
          finalScore = textRes.score;
          reasonType = 'content';
          reasonLabel = 'Trùng văn bản';
          level = 'high';
          tags.push('Trùng văn bản');
          if (isCrossDate) tags.push('Khác ngày');
          if (isCrossSubject) tags.push('Khác môn');
        } else if (textRes.score >= MEDIUM_TEXT_SIMILARITY_SCORE) {
          finalScore = textRes.score;
          reasonType = 'similar';
          reasonLabel = 'Giống nhiều ý chính';
          level = 'medium';
          tags.push('Giống nhiều ý chính (tham khảo nhẹ)');
          if (isCrossDate) tags.push('Khác ngày');
          if (isCrossSubject) tags.push('Khác môn');
        } else {
          continue;
        }
      }

      similarityMap[subA.submissionId].push({
        otherSubmissionId: subB.submissionId,
        otherStudentId: subB.studentId,
        otherStudentName: subB.studentName,
        otherDate: subB.date,
        otherSubject: subB.subject,
        score: finalScore,
        level,
        reasonType,
        reasonLabel,
        tags,
        sharedKeywords,
        fileMatchDetail,
      });

      similarityMap[subB.submissionId].push({
        otherSubmissionId: subA.submissionId,
        otherStudentId: subA.studentId,
        otherStudentName: subA.studentName,
        otherDate: subA.date,
        otherSubject: subA.subject,
        score: finalScore,
        level,
        reasonType,
        reasonLabel,
        tags,
        sharedKeywords,
        fileMatchDetail,
      });

      duplicatePairs.push({
        pairId,
        date: subB.date,
        subject: subB.subject,
        subA,
        subB,
        score: finalScore,
        level,
        reasonType,
        reasonLabel,
        tags,
        sharedKeywords,
        fileMatchDetail,
        isCrossDate,
        isCrossSubject,
        isRenamedFile,
      });
    }
  }

  for (const key of Object.keys(similarityMap)) {
    similarityMap[key].sort((x, y) => y.score - x.score);
  }
  duplicatePairs.sort((x, y) => {
    if (y.score !== x.score) return y.score - x.score;
    return y.date.localeCompare(x.date);
  });
  multiSubjectReuseGroups.sort((x, y) => {
    if (y.date !== x.date) return y.date.localeCompare(x.date);
    return y.matchedSubjectCount - x.matchedSubjectCount;
  });

  return { similarityMap, duplicatePairs, multiSubjectReuseGroups };
}

export function flattenMindmapToText(branches: MindmapBranch[]): string {
  return branches
    .map((b) => [b.title, ...b.keywords].filter(Boolean).join(' · '))
    .filter(Boolean)
    .join(' | ');
}

export function extractGoogleDriveFileId(url?: string): string | null {
  if (!url) return null;
  const patterns = [
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/,
    /docs\.google\.com\/(?:file|document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/uc\?.*id=([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/thumbnail\?.*id=([a-zA-Z0-9_-]+)/,
    /lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/,
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
}

export function getDisplayImageUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const driveId = extractGoogleDriveFileId(url);
  if (driveId) {
    return `https://drive.google.com/thumbnail?id=${driveId}&sz=w1600`;
  }
  return url;
}

export function getDrivePreviewIframeUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const driveId = extractGoogleDriveFileId(url);
  if (driveId) {
    return `https://drive.google.com/file/d/${driveId}/preview`;
  }
  const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{6,})/);
  if (ytMatch?.[1]) {
    return `https://www.youtube.com/embed/${ytMatch[1]}`;
  }
  return undefined;
}

export function getPlayableMediaUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const driveId = extractGoogleDriveFileId(url);
  if (driveId) {
    return `https://drive.google.com/uc?export=download&id=${driveId}`;
  }
  return url;
}

export function formatDateVi(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const weekdays = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  return `${weekdays[dt.getDay()]}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export function formatTimeShort(isoString?: string): string {
  if (!isoString) return '';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString;
  return dt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}
