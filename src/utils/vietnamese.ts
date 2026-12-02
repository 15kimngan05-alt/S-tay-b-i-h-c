import {
  DuplicatePair,
  DuplicateReasonType,
  MindmapBranch,
  SimilarityMatch,
  Submission,
} from '../types';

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

export function extractSubmissionTextParts(sub: Submission): string[] {
  const parts: string[] = [];
  for (const branch of sub.mindmapBranches || []) {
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

function buildTextProfile(sub: Submission): TextProfile {
  const parts = extractSubmissionTextParts(sub);
  const rawCombined = parts.join(' ');
  const normalizedFull = normalizeTextForComparison(rawCombined);
  const nfcWords = normalizedFull ? normalizedFull.split(' ').filter(Boolean) : [];
  const nfcWordSet = new Set(nfcWords);

  const charTrigrams = new Set<string>();
  const compact = normalizedFull.replace(/\s+/g, ' ');
  if (compact.length >= 3) {
    for (let i = 0; i <= compact.length - 3; i++) {
      charTrigrams.add(compact.slice(i, i + 3));
    }
  }

  const tonedTokens = new Set<string>();
  const tonedBigrams = new Set<string>();
  const phraseMap = new Map<string, string>();

  for (const rawPart of parts) {
    const subPhrases = rawPart
      .split(/[,;\n/|]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);

    for (const phrase of subPhrases) {
      const normPhrase = normalizeTextForComparison(phrase);
      if (normPhrase.length >= 2 && !phraseMap.has(normPhrase)) {
        phraseMap.set(normPhrase, phrase);
      }
    }

    const words = stripVietnameseTones(rawPart)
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
  // Cap length to keep O(n*m) instantaneous on browser UI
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

function compareAttachments(
  a: Submission,
  b: Submission,
): { matched: boolean; score: number; detail: string } {
  // 1. Exact SHA-256 / content fingerprint match
  if (a.fileHash && b.fileHash && a.fileHash === b.fileHash) {
    return {
      matched: true,
      score: 100,
      detail: `Trùng khớp mã nội dung tệp (${a.fileName || a.type})`,
    };
  }

  // 2. Identical pasted video/media link or Drive/YouTube ID
  const linkA = extractCanonicalLinkKey(a.videoLink || a.mediaUrl);
  const linkB = extractCanonicalLinkKey(b.videoLink || b.mediaUrl);
  if (linkA && linkB && linkA === linkB) {
    return {
      matched: true,
      score: 100,
      detail: 'Nộp cùng một đường dẫn tệp/video giống hệt nhau',
    };
  }

  // 3. Same file size + file name (or same size > 1KB + same type/mimeType)
  if (
    a.type !== 'mindmap' &&
    b.type !== 'mindmap' &&
    a.fileSize &&
    b.fileSize &&
    a.fileSize > 0 &&
    a.fileSize === b.fileSize
  ) {
    const nameA = (a.fileName || '').trim().toLowerCase();
    const nameB = (b.fileName || '').trim().toLowerCase();
    if (nameA && nameB && nameA === nameB && !isGenericGeneratedFileName(nameA)) {
      return {
        matched: true,
        score: 100,
        detail: `Cùng tên tệp "${a.fileName}" và dung lượng (${a.fileSize.toLocaleString('vi-VN')} bytes)`,
      };
    }
    if (a.fileSize > 1024 && a.type === b.type && (!a.mimeType || !b.mimeType || a.mimeType === b.mimeType)) {
      return {
        matched: true,
        score: 95,
        detail: `Cùng dung lượng tệp chính xác (${a.fileSize.toLocaleString('vi-VN')} bytes)`,
      };
    }
  }

  // 4. Fallback when fileSize wasn't stored on legacy sheet row, but exact non-generic filename matches
  if (
    a.type !== 'mindmap' &&
    a.type === b.type &&
    a.fileName &&
    b.fileName &&
    !isGenericGeneratedFileName(a.fileName) &&
    a.fileName.trim().toLowerCase() === b.fileName.trim().toLowerCase()
  ) {
    return {
      matched: true,
      score: 90,
      detail: `Cùng tên tệp đính kèm "${a.fileName}"`,
    };
  }

  return { matched: false, score: 0, detail: '' };
}

function computeTextSimilarity(
  pa: TextProfile,
  pb: TextProfile,
): { score: number; sharedKeywords: string[] } {
  if (pa.normalizedFull.length < 3 || pb.normalizedFull.length < 3) {
    return { score: 0, sharedKeywords: [] };
  }

  // Shared phrases & tokens for display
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

  // Exact match after Unicode NFC + lowercase + punctuation/whitespace normalization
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

export interface SimilarityAnalysisResult {
  similarityMap: Record<string, SimilarityMatch[]>;
  duplicatePairs: DuplicatePair[];
}

/**
 * So sánh tất cả các cặp bài nộp của các học sinh KHÁC NHAU trong cùng ngày & cùng môn học:
 * - Văn bản / ghi chú / sơ đồ nhánh (chuẩn hóa NFC, chữ thường, bỏ dấu câu & khoảng trắng thừa)
 * - Tệp đính kèm (ảnh, ghi âm, video) theo fileHash, fileSize, tên gốc hoặc liên kết giống hệt
 */
export function computeSimilarityAnalysis(
  submissionsForDateAndSubject: Submission[],
): SimilarityAnalysisResult {
  const similarityMap: Record<string, SimilarityMatch[]> = {};
  const duplicatePairs: DuplicatePair[] = [];
  const profiles = new Map<string, TextProfile>();

  for (const sub of submissionsForDateAndSubject) {
    profiles.set(sub.submissionId, buildTextProfile(sub));
    similarityMap[sub.submissionId] = [];
  }

  for (let i = 0; i < submissionsForDateAndSubject.length; i++) {
    for (let j = i + 1; j < submissionsForDateAndSubject.length; j++) {
      const a = submissionsForDateAndSubject[i];
      const b = submissionsForDateAndSubject[j];

      // Không so sánh bài của chính học sinh đó với chính mình
      if (a.studentId === b.studentId) continue;

      const pa = profiles.get(a.submissionId)!;
      const pb = profiles.get(b.submissionId)!;

      const textRes = computeTextSimilarity(pa, pb);
      const fileRes = compareAttachments(a, b);

      let finalScore = textRes.score;
      let reasonType: DuplicateReasonType = 'similar';
      let reasonLabel = 'Tương đồng ý';
      let level: 'high' | 'medium' = 'medium';
      let fileMatchDetail: string | undefined;

      if (fileRes.matched && fileRes.score >= textRes.score) {
        finalScore = fileRes.score;
        reasonType = 'file';
        reasonLabel = 'Trùng lặp tệp đính kèm';
        level = 'high';
        fileMatchDetail = fileRes.detail;
      } else if (textRes.score >= 85) {
        finalScore = textRes.score;
        reasonType = 'content';
        reasonLabel = 'Trùng lặp nội dung';
        level = 'high';
        if (fileRes.matched) {
          fileMatchDetail = fileRes.detail;
        }
      } else if (fileRes.matched) {
        finalScore = fileRes.score;
        reasonType = 'file';
        reasonLabel = 'Trùng lặp tệp đính kèm';
        level = 'high';
        fileMatchDetail = fileRes.detail;
      } else if (textRes.score >= 50) {
        finalScore = textRes.score;
        reasonType = 'similar';
        reasonLabel = 'Tương đồng ý';
        level = 'medium';
      } else {
        continue;
      }

      similarityMap[a.submissionId].push({
        otherSubmissionId: b.submissionId,
        otherStudentId: b.studentId,
        otherStudentName: b.studentName,
        score: finalScore,
        level,
        reasonType,
        reasonLabel,
        sharedKeywords: textRes.sharedKeywords,
        fileMatchDetail,
      });

      similarityMap[b.submissionId].push({
        otherSubmissionId: a.submissionId,
        otherStudentId: a.studentId,
        otherStudentName: a.studentName,
        score: finalScore,
        level,
        reasonType,
        reasonLabel,
        sharedKeywords: textRes.sharedKeywords,
        fileMatchDetail,
      });

      duplicatePairs.push({
        pairId: `${a.submissionId}__${b.submissionId}`,
        date: a.date,
        subject: a.subject,
        subA: a,
        subB: b,
        score: finalScore,
        level,
        reasonType,
        reasonLabel,
        sharedKeywords: textRes.sharedKeywords,
        fileMatchDetail,
      });
    }
  }

  for (const key of Object.keys(similarityMap)) {
    similarityMap[key].sort((x, y) => y.score - x.score);
  }
  duplicatePairs.sort((x, y) => y.score - x.score);

  return { similarityMap, duplicatePairs };
}

export function computeSimilarityMap(
  submissionsForDateAndSubject: Submission[],
): Record<string, SimilarityMatch[]> {
  return computeSimilarityAnalysis(submissionsForDateAndSubject).similarityMap;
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
    /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/,
    /drive\.google\.com\/uc\?.*id=([a-zA-Z0-9_-]+)/,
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
