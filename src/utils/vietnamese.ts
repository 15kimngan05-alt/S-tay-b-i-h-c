import { MindmapBranch, SimilarityMatch, Submission } from '../types';

const VIETNAMESE_STOPWORDS = new Set([
  'la', 'va', 'cua', 'cho', 'trong', 'voi', 'cac', 'nhung', 'mot', 'hai', 'ba',
  'duoc', 'khi', 'neu', 'thi', 'ma', 'de', 'tu', 'den', 've', 'theo', 'tren',
  'duoi', 'sau', 'truoc', 'tai', 'nhu', 'hoc', 'bai', 'mon', 'so', 'do', 'tu',
  'duy', 'y', 'chinh', 'khoa', 'phan', 'muc', 'chu', 'dong', 'noi', 'dung',
  'co', 'khong', 'ban', 'em', 'thay', 'co', 'nay', 'do', 'kia', 'gi', 'nao',
  'the', 'hay', 'hoac', 'nham', 'tao', 'lam', 'gom', 'bao', 'gom',
]);

export function stripVietnameseTones(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

export function extractSubmissionTextParts(sub: Submission): string[] {
  const parts: string[] = [];
  if (sub.keywords && sub.keywords.trim()) {
    parts.push(sub.keywords.trim());
  }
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
  return parts;
}

interface TokenProfile {
  tokens: Set<string>;
  bigrams: Set<string>;
  phraseMap: Map<string, string>; // normalized -> display
}

function buildTokenProfile(sub: Submission): TokenProfile {
  const parts = extractSubmissionTextParts(sub);
  const tokens = new Set<string>();
  const bigrams = new Set<string>();
  const phraseMap = new Map<string, string>();

  for (const rawPart of parts) {
    // Split short phrases by comma/semicolon/slash/newline for readable shared keyword highlights
    const subPhrases = rawPart
      .split(/[,;\n/|]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);

    for (const phrase of subPhrases) {
      const normPhrase = stripVietnameseTones(phrase)
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (normPhrase.length >= 3 && !phraseMap.has(normPhrase)) {
        phraseMap.set(normPhrase, phrase);
      }
    }

    const words = stripVietnameseTones(rawPart)
      .replace(/[^a-z0-9\s²³⁺⁻]/g, ' ')
      .split(/\s+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2 && !VIETNAMESE_STOPWORDS.has(w));

    for (let i = 0; i < words.length; i++) {
      tokens.add(words[i]);
      if (i + 1 < words.length) {
        bigrams.add(`${words[i]} ${words[i + 1]}`);
      }
    }
  }

  return { tokens, bigrams, phraseMap };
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

/**
 * Computes pairwise similarity between submissions of the SAME date & SAME subject.
 * Returns a map: submissionId -> sorted list of matches >= 45%.
 */
export function computeSimilarityMap(
  submissionsForDateAndSubject: Submission[],
): Record<string, SimilarityMatch[]> {
  const result: Record<string, SimilarityMatch[]> = {};
  const profiles = new Map<string, TokenProfile>();

  for (const sub of submissionsForDateAndSubject) {
    profiles.set(sub.submissionId, buildTokenProfile(sub));
    result[sub.submissionId] = [];
  }

  for (let i = 0; i < submissionsForDateAndSubject.length; i++) {
    for (let j = i + 1; j < submissionsForDateAndSubject.length; j++) {
      const a = submissionsForDateAndSubject[i];
      const b = submissionsForDateAndSubject[j];
      if (a.studentId === b.studentId) continue;

      const pa = profiles.get(a.submissionId)!;
      const pb = profiles.get(b.submissionId)!;

      // Require enough signal (at least 3 meaningful tokens) so short empty entries don't false-trigger
      if (pa.tokens.size < 3 || pb.tokens.size < 3) continue;

      const tokenScore = jaccard(pa.tokens, pb.tokens);
      const bigramScore = pa.bigrams.size > 0 && pb.bigrams.size > 0 ? jaccard(pa.bigrams, pb.bigrams) : tokenScore;

      // Exact phrase overlap bonus
      let sharedPhrases: string[] = [];
      for (const [norm, display] of pa.phraseMap.entries()) {
        if (pb.phraseMap.has(norm)) {
          sharedPhrases.push(display);
        }
      }

      if (sharedPhrases.length === 0) {
        // Fallback to shared meaningful tokens/bigrams
        const sharedBigrams: string[] = [];
        for (const bg of pa.bigrams) {
          if (pb.bigrams.has(bg)) sharedBigrams.push(bg);
        }
        sharedPhrases = sharedBigrams.slice(0, 4);
        if (sharedPhrases.length === 0) {
          for (const tk of pa.tokens) {
            if (pb.tokens.has(tk)) sharedPhrases.push(tk);
            if (sharedPhrases.length >= 5) break;
          }
        }
      }

      const combined = Math.round((tokenScore * 0.55 + bigramScore * 0.45) * 100);
      if (combined >= 45) {
        const level: 'high' | 'medium' = combined >= 68 ? 'high' : 'medium';
        result[a.submissionId].push({
          otherSubmissionId: b.submissionId,
          otherStudentId: b.studentId,
          otherStudentName: b.studentName,
          score: combined,
          level,
          sharedKeywords: sharedPhrases.slice(0, 5),
        });
        result[b.submissionId].push({
          otherSubmissionId: a.submissionId,
          otherStudentId: a.studentId,
          otherStudentName: a.studentName,
          score: combined,
          level,
          sharedKeywords: sharedPhrases.slice(0, 5),
        });
      }
    }
  }

  for (const key of Object.keys(result)) {
    result[key].sort((x, y) => y.score - x.score);
  }

  return result;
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
  // Check YouTube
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
