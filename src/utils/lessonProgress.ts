import { ClassLessonLog, LessonProgressStatus } from '../types';
import { normalizeTextForComparison, stripVietnameseTones } from './vietnamese';

export function getProgressStatusLabel(status: LessonProgressStatus): string {
  switch (status) {
    case 'completed':
      return 'Đã dạy xong';
    case 'in_progress':
      return 'Còn dở dang';
    case 'needs_review':
      return 'Cần ôn thêm';
  }
}

export function findLatestClassLogForSubject(
  classLogs: ClassLessonLog[],
  subject: string,
  upToDate?: string,
): ClassLessonLog | null {
  const normSubj = subject.trim().toLowerCase();
  if (!normSubj) return null;

  const matching = classLogs.filter((log) => {
    if (log.subject.trim().toLowerCase() !== normSubj) return false;
    if (upToDate && log.date && log.date > upToDate) return false;
    return true;
  });

  if (matching.length === 0) return null;

  matching.sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });

  return matching[0];
}

interface ExtractedLessonUnit {
  prefix: string;
  number: number;
  titleRemainder: string;
}

const LESSON_NUMBER_REGEX =
  /\b(bài|chủ\s*đề|chương|tiết|phần|unit|lesson|chapter)\s*(\d+)\b(?:[\s:.\-–—]+(.+))?/iu;

export function extractLessonNumber(text: string): ExtractedLessonUnit | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const match = trimmed.match(LESSON_NUMBER_REGEX);
  if (!match) return null;
  const rawPrefix = match[1].replace(/\s+/g, ' ').trim();
  const num = Number(match[2]);
  if (!Number.isFinite(num)) return null;
  const titleRemainder = (match[3] || '').trim();
  return {
    prefix: rawPrefix.charAt(0).toUpperCase() + rawPrefix.slice(1),
    number: num,
    titleRemainder,
  };
}

function isLogIncomplete(log: ClassLessonLog): boolean {
  if (log.progressStatus === 'in_progress') return true;
  const combined = stripVietnameseTones(`${log.note} ${log.taughtSection}`);
  return /\b(do dang|chua xong|chua day xong|con muc|con phan|con bai tap|tam dung|chua het)\b/.test(
    combined,
  );
}

function extractRemainingHint(log: ClassLessonLog): string {
  const note = log.note.trim();
  const section = log.taughtSection.trim();

  // Look for explicit remaining part mentions in note, e.g. "Còn mục III & bài tập", "Chưa xong phần 2"
  const remainingMatch = note.match(
    /(?:còn|chưa\s*(?:dạy\s*)?(?:xong|hết)|tiếp\s*nối|phần\s*sau)\s*[:\-–]?\s*([^.;\n]+)/iu,
  );
  if (remainingMatch?.[1]) {
    const clean = remainingMatch[1].trim();
    if (clean.length >= 2 && clean.length <= 60) {
      return clean.charAt(0).toUpperCase() + clean.slice(1);
    }
  }

  // If taughtSection ends with roman numerals / section markers, hint next section
  if (section) {
    return `tiếp sau ${section}`;
  }
  return '';
}

function extractExplicitNextTopicFromCompletedLog(log: ClassLessonLog): string | null {
  const note = log.note.trim();
  if (note) {
    const nextMention = note.match(
      /(?:tiếp\s*theo|bài\s*sau|buổi\s*sau|kế\s*tiếp|chuẩn\s*bị)\s*[:\-–]\s*([^\n.;]+)/iu,
    );
    if (nextMention?.[1] && nextMention[1].trim().length >= 3) {
      return nextMention[1].trim();
    }
  }

  // Check if lessonTitle contains a multi-topic list like "Bài 10: A -> Bài 11: B" or "Chủ đề 1; Chủ đề 2"
  const parts = log.lessonTitle
    .split(/(?:\s*->\s*|\s*;\s*|\s*\|\s*)/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
  if (parts.length >= 2) {
    return parts[parts.length - 1];
  }

  return null;
}

export interface NextLessonSuggestion {
  hasLog: boolean;
  canApply: boolean;
  mode: 'continue_current' | 'next_lesson' | 'review_current' | 'neutral';
  suggestedTitle: string;
  suggestedFocus: string;
  explanation: string;
  disclaimer: string;
  latestLog: ClassLessonLog | null;
}

/**
 * Suy luận gợi ý tên bài / nội dung tiếp theo từ bản ghi nhật ký gần nhất của Cán bộ lớp.
 */
export function suggestNextLessonFromClassLog(params: {
  subject: string;
  date: string;
  classLogs: ClassLessonLog[];
}): NextLessonSuggestion {
  const { subject, date, classLogs } = params;
  const disclaimer = '(Gợi ý tự động — cần kiểm tra lại)';

  if (!subject.trim()) {
    return {
      hasLog: false,
      canApply: false,
      mode: 'neutral',
      suggestedTitle: '',
      suggestedFocus: '',
      explanation: 'Chọn môn học để xem nhật ký trên lớp và gợi ý bài cần ôn.',
      disclaimer,
      latestLog: null,
    };
  }

  const latestLog = findLatestClassLogForSubject(classLogs, subject, date);
  if (!latestLog) {
    return {
      hasLog: false,
      canApply: false,
      mode: 'neutral',
      suggestedTitle: '',
      suggestedFocus: '',
      explanation:
        'Chưa có nhật ký bài học từ Cán bộ lớp cho môn này — thầy/cô vui lòng tự nhập tên bài cần ôn.',
      disclaimer,
      latestLog: null,
    };
  }

  // Case 1: Incomplete / in progress -> suggest continuing remaining section of current lesson
  if (isLogIncomplete(latestLog)) {
    const baseTitle = latestLog.lessonTitle
      .replace(/\s*[—\-–]\s*phần\s*còn\s*lại.*$/iu, '')
      .trim();
    const remainingHint = extractRemainingHint(latestLog);
    const suffix = remainingHint
      ? `Phần còn lại (${remainingHint})`
      : 'Phần còn lại';
    const suggestedTitle = `${baseTitle} — ${suffix}`;
    const focusParts = [
      latestLog.taughtSection
        ? `Trên lớp đã học tới: ${latestLog.taughtSection}.`
        : 'Trên lớp đang học dở bài này.',
      latestLog.note ? `Ghi chú lớp: ${latestLog.note}.` : '',
      'Học sinh tóm tắt tiếp phần còn lại và làm bài tập củng cố.',
    ].filter(Boolean);

    return {
      hasLog: true,
      canApply: true,
      mode: 'continue_current',
      suggestedTitle,
      suggestedFocus: focusParts.join(' '),
      explanation: `Nhật ký gần nhất ghi nhận bài "${latestLog.lessonTitle}" còn dở dang, gợi ý tiếp nối phần còn lại.`,
      disclaimer,
      latestLog,
    };
  }

  // Case 2: Needs review -> suggest reinforcing current lesson
  if (latestLog.progressStatus === 'needs_review') {
    const suggestedTitle = `Ôn tập củng cố: ${latestLog.lessonTitle}`;
    const suggestedFocus = [
      latestLog.taughtSection ? `Phạm vi đã học: ${latestLog.taughtSection}.` : '',
      latestLog.note ? `Trọng tâm cần ôn thêm: ${latestLog.note}.` : '',
    ]
      .filter(Boolean)
      .join(' ');

    return {
      hasLog: true,
      canApply: true,
      mode: 'review_current',
      suggestedTitle,
      suggestedFocus,
      explanation: `Nhật ký gần nhất đánh dấu "${latestLog.lessonTitle}" cần ôn thêm.`,
      disclaimer,
      latestLog,
    };
  }

  // Case 3: Completed -> try explicit next topic or increment lesson number
  const explicitNext = extractExplicitNextTopicFromCompletedLog(latestLog);
  if (explicitNext) {
    return {
      hasLog: true,
      canApply: true,
      mode: 'next_lesson',
      suggestedTitle: explicitNext,
      suggestedFocus: `Tiếp nối sau khi đã hoàn thành "${latestLog.lessonTitle}".`,
      explanation: `Đã hoàn thành bài trước, nhận diện chủ đề kế tiếp từ nhật ký lớp.`,
      disclaimer,
      latestLog,
    };
  }

  const numbered = extractLessonNumber(latestLog.lessonTitle);
  if (numbered) {
    const nextNum = numbered.number + 1;
    const suggestedTitle = `${numbered.prefix} ${nextNum}: `;
    return {
      hasLog: true,
      canApply: true,
      mode: 'next_lesson',
      suggestedTitle,
      suggestedFocus: `Nội dung kế tiếp sau ${numbered.prefix} ${numbered.number}${
        numbered.titleRemainder ? ` (${numbered.titleRemainder})` : ''
      }.`,
      explanation: `Đã dạy xong "${latestLog.lessonTitle}", gợi ý chuyển sang ${numbered.prefix} ${nextNum} (thầy/cô bổ sung tên bài cụ thể nếu cần).`,
      disclaimer,
      latestLog,
    };
  }

  // Completed without numbered lesson or next-topic cue -> neutral guidance
  return {
    hasLog: true,
    canApply: false,
    mode: 'neutral',
    suggestedTitle: '',
    suggestedFocus: '',
    explanation: `Cán bộ lớp ghi nhận đã dạy xong "${latestLog.lessonTitle}", chưa suy luận được số bài kế tiếp — thầy/cô chủ động nhập tên bài mới hoặc ôn lại bài vừa học.`,
    disclaimer,
    latestLog,
  };
}

export type TaskLogMatchStatus =
  | 'no_log'
  | 'pending_input'
  | 'matched'
  | 'ahead_or_unrecorded';

export interface TaskClassLogComparison {
  status: TaskLogMatchStatus;
  statusLabel: string;
  detail: string;
  latestLog: ClassLessonLog | null;
}

const STOPWORDS = new Set([
  'bai', 'chu', 'de', 'chuong', 'tiet', 'phan', 'muc', 'on', 'tap',
  'cung', 'co', 'va', 'cua', 'trong', 'cho', 'voi', 'cac', 'nhung',
  'mot', 've', 'theo', 'hoc', 'noi', 'dung', 'con', 'lai',
]);

function extractCompareTokens(text: string): string[] {
  return stripVietnameseTones(text)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

/**
 * Đối chiếu tự động giữa tiêu đề/nội dung nhiệm vụ GVCN sắp giao
 * và bản ghi nhật ký bài đã học trên lớp của Cán bộ lớp (chỉ hỗ trợ đối chiếu, không chặn thao tác).
 */
export function compareTaskWithClassLog(params: {
  subject: string;
  lessonTitle: string;
  focusContent: string;
  date: string;
  classLogs: ClassLessonLog[];
}): TaskClassLogComparison {
  const { subject, lessonTitle, focusContent, date, classLogs } = params;

  if (!subject.trim()) {
    return {
      status: 'no_log',
      statusLabel: 'Chưa chọn môn học',
      detail: 'Chọn môn học để tự động đối chiếu với nhật ký tiến độ trên lớp.',
      latestLog: null,
    };
  }

  const latestLog = findLatestClassLogForSubject(classLogs, subject, date);
  if (!latestLog) {
    return {
      status: 'no_log',
      statusLabel: 'Chưa có nhật ký từ cán bộ lớp',
      detail: `Chưa tìm thấy bản ghi đã học môn ${subject} tính đến ngày ${date}.`,
      latestLog: null,
    };
  }

  const taskTextRaw = `${lessonTitle} ${focusContent}`.trim();
  if (!lessonTitle.trim()) {
    return {
      status: 'pending_input',
      statusLabel: 'Đã có nhật ký trên lớp',
      detail: 'Nhập tên bài nhiệm vụ để tự động đối chiếu với tiến độ Cán bộ lớp đã ghi nhận.',
      latestLog,
    };
  }

  const normTaskTitle = normalizeTextForComparison(lessonTitle);
  const normLogTitle = normalizeTextForComparison(latestLog.lessonTitle);
  const normLogAll = normalizeTextForComparison(
    `${latestLog.lessonTitle} ${latestLog.taughtSection} ${latestLog.note}`,
  );

  const taskNum = extractLessonNumber(lessonTitle);
  const logNum = extractLessonNumber(latestLog.lessonTitle);

  // If both specify the same unit type (e.g. Bài / Chương / Unit) and numbers differ
  if (
    taskNum &&
    logNum &&
    stripVietnameseTones(taskNum.prefix) === stripVietnameseTones(logNum.prefix)
  ) {
    if (taskNum.number > logNum.number) {
      return {
        status: 'ahead_or_unrecorded',
        statusLabel: 'Có thể vượt tiến độ / chưa thấy ghi nhận trên lớp',
        detail: `Nhiệm vụ đang nhập là ${taskNum.prefix} ${taskNum.number}, trong khi nhật ký mới nhất trên lớp mới ghi tới ${logNum.prefix} ${logNum.number} (${getProgressStatusLabel(latestLog.progressStatus)}).`,
        latestLog,
      };
    }
    if (taskNum.number === logNum.number) {
      return {
        status: 'matched',
        statusLabel: 'Khớp nội dung đã học',
        detail: `Trùng khớp với ${logNum.prefix} ${logNum.number} đã được Cán bộ lớp ghi nhận (${getProgressStatusLabel(latestLog.progressStatus)}).`,
        latestLog,
      };
    }
  }

  // Substring containment check
  if (
    normTaskTitle.length >= 4 &&
    normLogTitle.length >= 4 &&
    (normLogAll.includes(normTaskTitle) || normTaskTitle.includes(normLogTitle))
  ) {
    return {
      status: 'matched',
      statusLabel: 'Khớp nội dung đã học',
      detail: `Nội dung nhiệm vụ khớp với bài "${latestLog.lessonTitle}" trong nhật ký lớp.`,
      latestLog,
    };
  }

  // Token overlap check
  const taskTokens = new Set(extractCompareTokens(taskTextRaw));
  const logTokens = new Set(
    extractCompareTokens(
      `${latestLog.lessonTitle} ${latestLog.taughtSection} ${latestLog.note}`,
    ),
  );

  if (taskTokens.size > 0 && logTokens.size > 0) {
    let overlap = 0;
    for (const tk of taskTokens) {
      if (logTokens.has(tk)) overlap++;
    }
    const ratio = overlap / Math.min(taskTokens.size, logTokens.size);
    if (overlap >= 2 || ratio >= 0.4) {
      return {
        status: 'matched',
        statusLabel: 'Khớp nội dung đã học',
        detail: `Có ${overlap} từ khóa trọng tâm trùng với nhật ký "${latestLog.lessonTitle}".`,
        latestLog,
      };
    }
  }

  return {
    status: 'ahead_or_unrecorded',
    statusLabel: 'Có thể vượt tiến độ / chưa thấy ghi nhận trên lớp',
    detail: `Từ khóa nhiệm vụ chưa khớp với bản ghi gần nhất trên lớp ("${latestLog.lessonTitle}"). Thầy/cô vẫn có thể giao bài bình thường nếu đã dạy phần này.`,
    latestLog,
  };
}
