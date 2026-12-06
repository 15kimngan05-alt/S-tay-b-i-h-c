import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  BookOpenCheck,
  BookPlus,
  Calendar,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Columns2,
  Copy,
  Database,
  Edit3,
  FileAudio,
  FileCheck2,
  GitBranch,
  Image as ImageIcon,
  Lock,
  Paperclip,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { FIXED_CLASS_SIZE, POPULAR_SUBJECTS } from '../data/defaultStudents';
import {
  ClassLessonLog,
  DuplicatePair,
  MultiSubjectReuseGroup,
  SimilarityMatch,
  Student,
  StudyTask,
  Submission,
  SubmissionReviewStatus,
} from '../types';
import {
  findLatestClassLogForSubject,
  getProgressStatusLabel,
} from '../utils/lessonProgress';
import { getSubmissionMindmapBranches } from '../utils/mindmap';
import {
  computeGlobalDuplicateAnalysis,
  findMatchingStudent,
  formatDateVi,
  formatTimeShort,
  normalizeNameKey,
  normalizeSubjectKey,
  stripVietnameseTones,
} from '../utils/vietnamese';
import { AttachmentPreviewList, resolveSubmissionAttachments } from './AttachmentPreviewList';
import { CompareSubmissionsModal } from './CompareSubmissionsModal';
import { MediaPreview } from './MediaPreview';
import { MindmapViewer } from './MindmapViewer';
import { SubmissionStatsDashboard } from './SubmissionStatsDashboard';

interface TeacherViewProps {
  className: string;
  students: Student[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  tasks: StudyTask[];
  submissions: Submission[];
  classLogs: ClassLessonLog[];
  dismissedAlertIds: string[];
  syncing: boolean;
  onSyncNow: () => Promise<void>;
  onOpenAddTask: (preselectedSubject?: string) => void;
  onOpenEditTask: (task: StudyTask) => void;
  onDeleteTask: (task: StudyTask) => Promise<{ synced: boolean; error?: string } | void>;
  onOpenCopyTasks: () => void;
  onOpenStudentsModal: () => void;
  onOpenDataSettings: () => void;
  onLockTeacherMode: () => void;
  onReviewSubmission: (params: {
    submissionId: string;
    reviewStatus: SubmissionReviewStatus;
    reviewNote: string;
    reviewedBy: string;
  }) => Promise<{ synced: boolean; error?: string }>;
  onDismissDuplicateAlerts: (alertIds: string[]) => Promise<{ synced: boolean; error?: string }>;
}

type StudentFilter = 'all' | 'missing' | 'submitted' | 'similarity';
type TeacherTab = 'roster' | 'submission_stats' | 'class_progress';

export const TeacherView: React.FC<TeacherViewProps> = ({
  className,
  students,
  selectedDate,
  onSelectDate,
  tasks,
  submissions,
  classLogs,
  dismissedAlertIds,
  syncing,
  onSyncNow,
  onOpenAddTask,
  onOpenEditTask,
  onDeleteTask,
  onOpenCopyTasks,
  onOpenStudentsModal,
  onOpenDataSettings,
  onLockTeacherMode,
  onReviewSubmission,
  onDismissDuplicateAlerts,
}) => {
  const dayTasks = useMemo(
    () => tasks.filter((t) => t.date === selectedDate),
    [tasks, selectedDate],
  );

  const dayClassLogs = useMemo(
    () => classLogs.filter((l) => l.date === selectedDate),
    [classLogs, selectedDate],
  );

  const subjectProgressRows = useMemo(() => {
    const subjectsSet = new Map<string, string>();
    for (const s of POPULAR_SUBJECTS) {
      subjectsSet.set(s.toLowerCase(), s);
    }
    for (const l of classLogs) {
      const k = l.subject.trim().toLowerCase();
      if (k && !subjectsSet.has(k)) subjectsSet.set(k, l.subject.trim());
    }
    for (const t of dayTasks) {
      const k = t.subject.trim().toLowerCase();
      if (k && !subjectsSet.has(k)) subjectsSet.set(k, t.subject.trim());
    }

    return Array.from(subjectsSet.values()).map((subj) => {
      const latestLog = findLatestClassLogForSubject(classLogs, subj, selectedDate);
      const todayTask =
        dayTasks.find((t) => t.subject.trim().toLowerCase() === subj.toLowerCase()) || null;
      return {
        subject: subj,
        latestLog,
        todayTask,
        isLoggedToday: latestLog?.date === selectedDate,
      };
    });
  }, [classLogs, dayTasks, selectedDate]);

  const [teacherTab, setTeacherTab] = useState<TeacherTab>('roster');
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [selectedExtraSubjectKey, setSelectedExtraSubjectKey] = useState<string>('');
  const [filter, setFilter] = useState<StudentFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedInspectKey, setSelectedInspectKey] = useState<string | null>(null);
  const [showSuggestedMindmap, setShowSuggestedMindmap] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  const [comparingPair, setComparingPair] = useState<DuplicatePair | null>(null);
  const [comparingMultiGroup, setComparingMultiGroup] = useState<MultiSubjectReuseGroup | null>(null);
  const [confirmDeleteTaskId, setConfirmDeleteTaskId] = useState<string | null>(null);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [dupScope, setDupScope] = useState<'date_related' | 'all_history'>('date_related');
  const [dupTypeFilter, setDupTypeFilter] = useState<
    'all' | 'file' | 'multi_subject' | 'cross_date' | 'cross_subject' | 'renamed' | 'content'
  >('all');
  const [reviewDrafts, setReviewDrafts] = useState<
    Record<string, { status: SubmissionReviewStatus; note: string }>
  >({});
  const [savingReviewId, setSavingReviewId] = useState<string | null>(null);
  const [reviewFeedback, setReviewFeedback] = useState<{
    subId: string;
    type: 'ok' | 'warn';
    text: string;
  } | null>(null);
  const [selectedAlertIds, setSelectedAlertIds] = useState<string[]>([]);
  const [dismissingAlerts, setDismissingAlerts] = useState(false);
  const [confirmBulkDismiss, setConfirmBulkDismiss] = useState<{
    ids: string[];
    label: string;
  } | null>(null);

  const daySubmissions = useMemo(
    () => submissions.filter((s) => s.date === selectedDate),
    [submissions, selectedDate],
  );

  const submissionDatesSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const sub of submissions) {
      if (!sub.date) continue;
      counts.set(sub.date, (counts.get(sub.date) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 6)
      .map(([date, count]) => ({ date, count }));
  }, [submissions]);

  // Map submissions per normalized subject on selectedDate, matching by studentCode OR studentName
  // and keeping any unmatched submissions visible so zero BaiNop rows are ever hidden.
  const submissionsBySubject = useMemo(() => {
    const map = new Map<
      string,
      {
        subjectKey: string;
        displaySubject: string;
        matchedByStudentId: Map<string, Submission>;
        unmatchedSubmissions: Submission[];
        allCount: number;
      }
    >();

    for (const sub of daySubmissions) {
      const subjectKey = normalizeSubjectKey(sub.subject) || 'chua_ro_mon';
      let bucket = map.get(subjectKey);
      if (!bucket) {
        bucket = {
          subjectKey,
          displaySubject: sub.subject,
          matchedByStudentId: new Map<string, Submission>(),
          unmatchedSubmissions: [],
          allCount: 0,
        };
        map.set(subjectKey, bucket);
      }

      const matchedStudent = findMatchingStudent(sub, students);
      if (matchedStudent) {
        if (!bucket.matchedByStudentId.has(matchedStudent.id)) {
          bucket.matchedByStudentId.set(matchedStudent.id, sub);
          bucket.allCount++;
        }
      } else {
        const unmatchedKey =
          (sub.studentCode || sub.studentId || normalizeNameKey(sub.studentName) || sub.submissionId).toLowerCase();
        const alreadyHas = bucket.unmatchedSubmissions.some(
          (u) =>
            (u.studentCode || u.studentId || normalizeNameKey(u.studentName) || u.submissionId).toLowerCase() ===
            unmatchedKey,
        );
        if (!alreadyHas) {
          bucket.unmatchedSubmissions.push(sub);
          bucket.allCount++;
        }
      }
    }
    return map;
  }, [daySubmissions, students]);

  const extraSubmissionSubjects = useMemo(() => {
    const taskSubjectKeys = new Set(
      dayTasks.map((t) => normalizeSubjectKey(t.subject)).filter(Boolean),
    );
    return Array.from(submissionsBySubject.values()).filter(
      (b) => !taskSubjectKeys.has(b.subjectKey),
    );
  }, [submissionsBySubject, dayTasks]);

  useEffect(() => {
    if (dayTasks.length > 0) {
      if (selectedTaskId && dayTasks.some((t) => t.taskId === selectedTaskId)) {
        return;
      }
      if (
        selectedExtraSubjectKey &&
        extraSubmissionSubjects.some((e) => e.subjectKey === selectedExtraSubjectKey)
      ) {
        return;
      }
      setSelectedTaskId(dayTasks[0].taskId);
      setSelectedExtraSubjectKey('');
      setSelectedInspectKey(null);
      return;
    }

    setSelectedTaskId('');
    if (extraSubmissionSubjects.length > 0) {
      if (!extraSubmissionSubjects.some((e) => e.subjectKey === selectedExtraSubjectKey)) {
        setSelectedExtraSubjectKey(extraSubmissionSubjects[0].subjectKey);
        setSelectedInspectKey(null);
      }
    } else {
      setSelectedExtraSubjectKey('');
      setSelectedInspectKey(null);
    }
  }, [dayTasks, extraSubmissionSubjects, selectedTaskId, selectedExtraSubjectKey]);

  const activeTask = useMemo(
    () => dayTasks.find((t) => t.taskId === selectedTaskId) || null,
    [dayTasks, selectedTaskId],
  );

  const activeExtraBucket = useMemo(
    () =>
      !activeTask && selectedExtraSubjectKey
        ? extraSubmissionSubjects.find((e) => e.subjectKey === selectedExtraSubjectKey) || null
        : null,
    [activeTask, selectedExtraSubjectKey, extraSubmissionSubjects],
  );

  const activeSubjectLabel = activeTask?.subject || activeExtraBucket?.displaySubject || '';

  const activeSubjectBucket = useMemo(() => {
    if (activeTask) {
      return submissionsBySubject.get(normalizeSubjectKey(activeTask.subject)) || null;
    }
    if (activeExtraBucket) {
      return activeExtraBucket;
    }
    return null;
  }, [activeTask, activeExtraBucket, submissionsBySubject]);

  const activeSubjectSubMap = useMemo(
    () => activeSubjectBucket?.matchedByStudentId || new Map<string, Submission>(),
    [activeSubjectBucket],
  );

  const activeUnmatchedSubs = useMemo(
    () => activeSubjectBucket?.unmatchedSubmissions || [],
    [activeSubjectBucket],
  );

  const { similarityMap, duplicatePairs, multiSubjectReuseGroups } = useMemo<{
    similarityMap: Record<string, SimilarityMatch[]>;
    duplicatePairs: DuplicatePair[];
    multiSubjectReuseGroups: MultiSubjectReuseGroup[];
  }>(
    () => computeGlobalDuplicateAnalysis(submissions, tasks, dismissedAlertIds),
    [submissions, tasks, dismissedAlertIds],
  );

  const scopedMultiGroups = useMemo(() => {
    if (dupScope === 'date_related') {
      return multiSubjectReuseGroups.filter((g) => g.date === selectedDate);
    }
    return multiSubjectReuseGroups;
  }, [multiSubjectReuseGroups, dupScope, selectedDate]);

  const scopedNonMultiPairs = useMemo(() => {
    const base = duplicatePairs.filter((p) => p.reasonType !== 'same_student_multi_subject');
    if (dupScope === 'date_related') {
      return base.filter((p) => p.subA.date === selectedDate || p.subB.date === selectedDate);
    }
    return base;
  }, [duplicatePairs, dupScope, selectedDate]);

  const dupCounts = useMemo(() => {
    const filePairs = scopedNonMultiPairs.filter(
      (p) =>
        p.reasonType === 'file' ||
        p.reasonType === 'file_renamed' ||
        p.reasonType === 'file_cross_subject' ||
        p.reasonType === 'file_cross_date',
    ).length;
    const multiSubject = scopedMultiGroups.length;
    const file = filePairs + multiSubject;
    const crossDate = scopedNonMultiPairs.filter((p) => p.isCrossDate).length;
    const crossSubject =
      scopedNonMultiPairs.filter((p) => p.isCrossSubject).length + scopedMultiGroups.length;
    const renamed =
      scopedNonMultiPairs.filter((p) => p.isRenamedFile).length +
      scopedMultiGroups.filter((g) => g.hasRenamedFiles).length;
    const content = scopedNonMultiPairs.filter(
      (p) => p.reasonType === 'content' || p.reasonType === 'similar',
    ).length;
    return {
      total: multiSubject + scopedNonMultiPairs.length,
      file,
      multiSubject,
      crossDate,
      crossSubject,
      renamed,
      content,
    };
  }, [scopedMultiGroups, scopedNonMultiPairs]);

  const visibleMultiGroups = useMemo(() => {
    if (
      dupTypeFilter === 'all' ||
      dupTypeFilter === 'file' ||
      dupTypeFilter === 'multi_subject' ||
      dupTypeFilter === 'cross_subject'
    ) {
      return scopedMultiGroups;
    }
    if (dupTypeFilter === 'renamed') {
      return scopedMultiGroups.filter((g) => g.hasRenamedFiles);
    }
    return [];
  }, [scopedMultiGroups, dupTypeFilter]);

  const visibleDuplicatePairs = useMemo(() => {
    switch (dupTypeFilter) {
      case 'all':
        return scopedNonMultiPairs;
      case 'file':
        return scopedNonMultiPairs.filter(
          (p) =>
            p.reasonType === 'file' ||
            p.reasonType === 'file_renamed' ||
            p.reasonType === 'file_cross_subject' ||
            p.reasonType === 'file_cross_date',
        );
      case 'multi_subject':
        return [];
      case 'cross_date':
        return scopedNonMultiPairs.filter((p) => p.isCrossDate);
      case 'cross_subject':
        return scopedNonMultiPairs.filter((p) => p.isCrossSubject);
      case 'renamed':
        return scopedNonMultiPairs.filter((p) => p.isRenamedFile);
      case 'content':
        return scopedNonMultiPairs.filter(
          (p) => p.reasonType === 'content' || p.reasonType === 'similar',
        );
    }
  }, [scopedNonMultiPairs, dupTypeFilter]);

  const visibleAlertIds = useMemo(
    () => [
      ...visibleMultiGroups.map((g) => g.groupId),
      ...visibleDuplicatePairs.map((p) => p.pairId),
    ],
    [visibleMultiGroups, visibleDuplicatePairs],
  );

  const selectedVisibleAlertIds = useMemo(() => {
    const selectedSet = new Set(selectedAlertIds);
    return visibleAlertIds.filter((id) => selectedSet.has(id));
  }, [selectedAlertIds, visibleAlertIds]);

  const allVisibleSelected =
    visibleAlertIds.length > 0 && selectedVisibleAlertIds.length === visibleAlertIds.length;

  const toggleSelectAlert = (alertId: string) => {
    setSelectedAlertIds((prev) =>
      prev.includes(alertId) ? prev.filter((id) => id !== alertId) : [...prev, alertId],
    );
  };

  const toggleSelectAllVisibleAlerts = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleAlertIds);
      setSelectedAlertIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedAlertIds((prev) => Array.from(new Set([...prev, ...visibleAlertIds])));
    }
  };

  const executeDismissAlerts = async (ids: string[]) => {
    if (ids.length === 0) return;
    setDismissingAlerts(true);
    try {
      await onDismissDuplicateAlerts(ids);
      const removedSet = new Set(ids);
      setSelectedAlertIds((prev) => prev.filter((id) => !removedSet.has(id)));
      setConfirmBulkDismiss(null);
    } finally {
      setDismissingAlerts(false);
    }
  };

  const classSize = students.length || FIXED_CLASS_SIZE;

  const submittedCount = useMemo(() => {
    let c = 0;
    for (const st of students) {
      if (activeSubjectSubMap.has(st.id)) c++;
    }
    return c;
  }, [students, activeSubjectSubMap]);

  const missingCount = Math.max(0, classSize - submittedCount);

  const flaggedSimilarityCount = useMemo(() => {
    let c = 0;
    for (const st of students) {
      const sub = activeSubjectSubMap.get(st.id);
      if (sub && (similarityMap[sub.submissionId]?.length || 0) > 0) c++;
    }
    for (const u of activeUnmatchedSubs) {
      if ((similarityMap[u.submissionId]?.length || 0) > 0) c++;
    }
    return c;
  }, [students, activeSubjectSubMap, activeUnmatchedSubs, similarityMap]);

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const qAscii = stripVietnameseTones(q);
    return students.filter((st) => {
      const sub = activeSubjectSubMap.get(st.id);
      if (filter === 'missing' && sub) return false;
      if (filter === 'submitted' && !sub) return false;
      if (filter === 'similarity') {
        if (!sub || (similarityMap[sub.submissionId]?.length || 0) === 0) return false;
      }
      if (q) {
        const numStr = String(st.stt).padStart(2, '0');
        return (
          st.name.toLowerCase().includes(q) ||
          stripVietnameseTones(st.name).includes(qAscii) ||
          numStr.includes(q) ||
          st.id.toLowerCase().includes(q) ||
          (st.studentCode || '').toLowerCase().includes(q) ||
          (st.groupName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [students, activeSubjectSubMap, filter, searchTerm, similarityMap]);

  const filteredUnmatchedSubs = useMemo(() => {
    if (filter === 'missing') return [];
    const q = searchTerm.trim().toLowerCase();
    const qAscii = stripVietnameseTones(q);
    return activeUnmatchedSubs.filter((sub) => {
      if (filter === 'similarity' && (similarityMap[sub.submissionId]?.length || 0) === 0) {
        return false;
      }
      if (q) {
        return (
          sub.studentName.toLowerCase().includes(q) ||
          stripVietnameseTones(sub.studentName).includes(qAscii) ||
          (sub.studentCode || '').toLowerCase().includes(q) ||
          (sub.studentId || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeUnmatchedSubs, filter, searchTerm, similarityMap]);

  const inspectedStudent = useMemo(() => {
    if (!selectedInspectKey || selectedInspectKey.startsWith('sub:')) return null;
    return students.find((s) => s.id === selectedInspectKey) || null;
  }, [students, selectedInspectKey]);

  const inspectedUnmatchedSub = useMemo(() => {
    if (!selectedInspectKey || !selectedInspectKey.startsWith('sub:')) return null;
    const subId = selectedInspectKey.slice(4);
    return activeUnmatchedSubs.find((u) => u.submissionId === subId) || null;
  }, [activeUnmatchedSubs, selectedInspectKey]);

  const inspectedSubmission = inspectedStudent
    ? activeSubjectSubMap.get(inspectedStudent.id) || null
    : inspectedUnmatchedSub;
  const inspectedMatches = inspectedSubmission
    ? similarityMap[inspectedSubmission.submissionId] || []
    : [];

  const handleCopyReminder = async () => {
    if (!activeTask) return;
    const missingList = students.filter((st) => !activeSubjectSubMap.has(st.id));
    if (missingList.length === 0) {
      setCopiedNotice('Cả 44/44 học sinh đã nộp đủ môn này.');
      window.setTimeout(() => setCopiedNotice(null), 4000);
      return;
    }

    const lines = [
      `Nhắc nhở ôn bài (${formatDateVi(selectedDate)})`,
      `Môn: ${activeTask.subject} — ${activeTask.lessonTitle}`,
      activeTask.deadline ? `Hạn nộp: ${activeTask.deadline}` : '',
      `Danh sách ${missingList.length} bạn chưa nộp bài:`,
      ...missingList.map((s) => `- ${String(s.stt).padStart(2, '0')}. ${s.name}`),
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedNotice(`Đã sao chép danh sách ${missingList.length} học sinh chưa nộp vào bộ nhớ tạm.`);
    } catch {
      setCopiedNotice(`Còn ${missingList.length} học sinh chưa nộp môn ${activeTask.subject}.`);
    }
    window.setTimeout(() => setCopiedNotice(null), 5000);
  };

  const renderTypeLabel = (type: Submission['type'], fileCount = 0) => {
    switch (type) {
      case 'mindmap':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700">
            <GitBranch className="h-3.5 w-3.5" /> Sơ đồ nhánh
          </span>
        );
      case 'image':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700">
            <ImageIcon className="h-3.5 w-3.5" /> Hình ảnh{fileCount > 1 ? ` (${fileCount})` : ''}
          </span>
        );
      case 'audio':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700">
            <FileAudio className="h-3.5 w-3.5" /> Âm thanh{fileCount > 1 ? ` (${fileCount})` : ''}
          </span>
        );
      case 'file':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700">
            <Paperclip className="h-3.5 w-3.5" /> Tệp bài làm{fileCount > 0 ? ` (${fileCount})` : ''}
          </span>
        );
      case 'video':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-violet-700">
            <Video className="h-3.5 w-3.5" /> Video
          </span>
        );
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-500">{className}</p>
              <h2 className="text-lg font-bold text-slate-900">
                Bảng theo dõi ngày {formatDateVi(selectedDate)}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="teacher-date" className="sr-only">
                Chọn ngày
              </label>
              <div className="relative">
                <Calendar className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="teacher-date"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => onSelectDate(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenAddTask()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
            >
              <BookPlus className="h-4 w-4" />
              + Thêm môn / nhiệm vụ
            </button>
            <button
              type="button"
              onClick={onOpenCopyTasks}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Copy className="h-4 w-4" />
              Sao chép từ ngày khác
            </button>
            <button
              type="button"
              onClick={onOpenStudentsModal}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Users className="h-4 w-4" />
              Danh sách {classSize} HS
            </button>
            <button
              type="button"
              onClick={onOpenDataSettings}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Database className="h-4 w-4" />
              Cài đặt dữ liệu
            </button>
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncing}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Đang đồng bộ...' : 'Đồng bộ / Làm mới'}
            </button>
            <button
              type="button"
              onClick={onLockTeacherMode}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-100 whitespace-nowrap"
            >
              <Lock className="h-4 w-4" />
              Khóa / Thoát chế độ giáo viên
            </button>
          </div>
        </div>

        {/* System-wide BaiNop data summary & quick date jump */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 tabular-nums">
            <span>
              Tổng số bài nộp nhận từ hệ thống:{' '}
              <strong className="text-slate-900">{submissions.length} bài</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              |
            </span>
            <span>
              Ngày {formatDateVi(selectedDate)}:{' '}
              <strong className="text-blue-700">{daySubmissions.length} bài</strong>
            </span>
          </div>

          {submissionDatesSummary.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">Ngày có bài nộp:</span>
              {submissionDatesSummary.map((item) => {
                const isCurrent = item.date === selectedDate;
                const shortDate = `${item.date.slice(8, 10)}/${item.date.slice(5, 7)}/${item.date.slice(0, 4)}`;
                return (
                  <button
                    key={item.date}
                    type="button"
                    onClick={() => onSelectDate(item.date)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors ${
                      isCurrent
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {shortDate} ({item.count})
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {copiedNotice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs sm:text-sm font-medium text-blue-900">
          <span>{copiedNotice}</span>
          <button type="button" onClick={() => setCopiedNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Teacher View Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTeacherTab('roster')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              teacherTab === 'roster'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Users className="h-4 w-4" />
            Theo dõi {classSize} HS &amp; Nhiệm vụ
          </button>
          <button
            type="button"
            onClick={() => setTeacherTab('submission_stats')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              teacherTab === 'submission_stats'
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            Thống kê &amp; Kiểm soát nộp bài
          </button>
          <button
            type="button"
            onClick={() => setTeacherTab('class_progress')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap tabular-nums ${
              teacherTab === 'class_progress'
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <BookOpenCheck className="h-4 w-4" />
            Tiến độ trên lớp ({dayClassLogs.length} môn ngày này)
          </button>
        </div>
      </div>

      {teacherTab === 'submission_stats' ? (
        <SubmissionStatsDashboard
          className={className}
          students={students}
          tasks={tasks}
          submissions={submissions}
          selectedDate={selectedDate}
          reviewerLabel="GVCN"
          onReviewSubmission={onReviewSubmission}
        />
      ) : teacherTab === 'class_progress' ? (
        <section className="space-y-5">
          {/* Today's Class Logs from Class Officer */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Nhật ký bài đã học trên lớp ngày {formatDateVi(selectedDate)}
                </h3>
                <p className="text-xs text-slate-500">
                  Dữ liệu do Cán bộ lớp cập nhật sau tiết học để GVCN theo dõi tiến độ toàn lớp.
                </p>
              </div>
              <span className="text-xs font-semibold text-teal-700 tabular-nums">
                {dayClassLogs.length} môn đã ghi trong ngày
              </span>
            </div>

            {dayClassLogs.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs sm:text-sm text-slate-500">
                Ngày {formatDateVi(selectedDate)} chưa có bản ghi nhật ký nào từ Cán bộ lớp. Thầy/cô có thể xem mốc gần nhất của các môn ở bảng bên dưới.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {dayClassLogs.map((log) => {
                  const matchedTask = dayTasks.find(
                    (t) => t.subject.trim().toLowerCase() === log.subject.trim().toLowerCase(),
                  );
                  return (
                    <div
                      key={log.logId}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                          <span className="font-bold text-teal-700">{log.subject}</span>
                          <span
                            className={`font-semibold ${
                              log.progressStatus === 'completed'
                                ? 'text-emerald-700'
                                : log.progressStatus === 'in_progress'
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                            }`}
                          >
                            {getProgressStatusLabel(log.progressStatus)}
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900">{log.lessonTitle}</h4>
                        {log.taughtSection && (
                          <p className="text-xs text-slate-700">Đã dạy tới: {log.taughtSection}</p>
                        )}
                        {log.note && (
                          <p className="text-xs text-slate-600">Ghi chú: {log.note}</p>
                        )}
                        {log.attachments && log.attachments.length > 0 && (
                          <div className="pt-1">
                            <AttachmentPreviewList attachments={log.attachments} compact />
                          </div>
                        )}
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {log.recordedBy || 'Cán bộ lớp'} · {formatTimeShort(log.updatedAt)}
                        </p>
                      </div>

                      <div className="border-t border-slate-200 pt-2.5 flex items-center justify-between gap-2">
                        {matchedTask ? (
                          <button
                            type="button"
                            onClick={() => onOpenEditTask(matchedTask)}
                            className="text-xs font-semibold text-blue-700 hover:underline"
                          >
                            Đã giao: {matchedTask.lessonTitle}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenAddTask(log.subject)}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                          >
                            <BookPlus className="h-3.5 w-3.5" />
                            Giao bài ôn môn này
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* All Subjects Latest Progress Matrix */}
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3.5 sm:px-5">
              <h3 className="text-sm font-bold text-slate-900">
                Tổng hợp tiến độ mới nhất các môn (tính đến {formatDateVi(selectedDate)})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs sm:text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Môn học</th>
                    <th className="px-4 py-3">Ngày ghi gần nhất</th>
                    <th className="px-4 py-3">Nội dung đã học &amp; phần dạy tới</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3">Nhiệm vụ ngày {formatDateVi(selectedDate)}</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {subjectProgressRows.map((row) => (
                    <tr key={row.subject} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-bold text-slate-900 whitespace-nowrap">
                        {row.subject}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {row.latestLog ? (
                          <span className={row.isLoggedToday ? 'font-semibold text-teal-700' : ''}>
                            {formatDateVi(row.latestLog.date)}
                          </span>
                        ) : (
                          <span className="text-slate-400">Chưa có nhật ký</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 max-w-xs">
                        {row.latestLog ? (
                          <div className="space-y-0.5">
                            <p className="font-semibold text-slate-900">
                              {row.latestLog.lessonTitle}
                            </p>
                            {(row.latestLog.taughtSection || row.latestLog.note) && (
                              <p className="text-[11px] text-slate-500">
                                {[row.latestLog.taughtSection, row.latestLog.note]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {row.latestLog ? (
                          <span
                            className={`font-semibold ${
                              row.latestLog.progressStatus === 'completed'
                                ? 'text-emerald-700'
                                : row.latestLog.progressStatus === 'in_progress'
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                            }`}
                          >
                            {getProgressStatusLabel(row.latestLog.progressStatus)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {row.todayTask ? (
                          <span className="font-medium text-blue-700">
                            {row.todayTask.lessonTitle}
                          </span>
                        ) : (
                          <span className="text-slate-400">Chưa giao</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {row.todayTask ? (
                          <button
                            type="button"
                            onClick={() => onOpenEditTask(row.todayTask!)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Sửa bài
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenAddTask(row.subject)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            <BookPlus className="h-3.5 w-3.5" />
                            Giao nhiệm vụ
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : dayTasks.length === 0 && extraSubmissionSubjects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <h3 className="text-base font-bold text-slate-900">
            Chưa có môn học nào được giao cho ngày {formatDateVi(selectedDate)}
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {submissions.length > 0
              ? `Hệ thống đang lưu ${submissions.length} bài nộp từ các ngày khác — thầy/cô có thể bấm nhanh vào các ngày ở thanh phía trên để xem, hoặc thêm nhiệm vụ cho ngày này.`
              : 'Thầy/cô có thể thêm số lượng môn tùy ý cho ngày này hoặc sao chép nhanh từ ngày trước đó.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenAddTask()}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
            >
              <BookPlus className="h-4 w-4" />
              + Thêm môn / nhiệm vụ đầu tiên
            </button>
            <button
              type="button"
              onClick={onOpenCopyTasks}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Copy className="h-4 w-4" />
              Sao chép từ ngày khác
            </button>
          </div>
        </div>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {dayTasks.map((task) => {
              const bucket = submissionsBySubject.get(normalizeSubjectKey(task.subject));
              const done = bucket ? bucket.matchedByStudentId.size : 0;
              const extraCount = bucket ? bucket.unmatchedSubmissions.length : 0;
              const missing = Math.max(0, classSize - done);
              const active = task.taskId === activeTask?.taskId;
              const isConfirmingDelete = confirmDeleteTaskId === task.taskId;
              const isDeletingThis = deletingTaskId === task.taskId;

              return (
                <div
                  key={task.taskId}
                  onClick={() => {
                    setSelectedTaskId(task.taskId);
                    setSelectedExtraSubjectKey('');
                    setSelectedInspectKey(null);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedTaskId(task.taskId);
                      setSelectedExtraSubjectKey('');
                      setSelectedInspectKey(null);
                    }
                  }}
                  className={`cursor-pointer rounded-2xl border p-4 transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-blue-700">{task.subject}</p>
                      <h3 className="mt-0.5 truncate text-sm font-bold text-slate-900">
                        {task.lessonTitle}
                      </h3>
                    </div>
                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isConfirmingDelete ? (
                        <>
                          <button
                            type="button"
                            disabled={isDeletingThis}
                            onClick={async () => {
                              setDeletingTaskId(task.taskId);
                              try {
                                await onDeleteTask(task);
                              } finally {
                                setDeletingTaskId(null);
                                setConfirmDeleteTaskId(null);
                              }
                            }}
                            className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                          >
                            {isDeletingThis ? 'Đang xóa...' : 'Xác nhận xóa'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeletingThis}
                            onClick={() => setConfirmDeleteTaskId(null)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Hủy
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenEditTask(task)}
                            title="Sửa môn / nhiệm vụ"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTaskId(task.taskId)}
                            title="Xóa môn / nhiệm vụ"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs tabular-nums">
                    <span className="font-semibold text-emerald-700">
                      {done} / {classSize} đã nộp{extraCount > 0 ? ` (+${extraCount})` : ''}
                    </span>
                    <span className="font-medium text-amber-700">
                      {missing} / {classSize} chưa nộp
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all"
                      style={{ width: `${classSize > 0 ? Math.round((done / classSize) * 100) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}

            {extraSubmissionSubjects.map((bucket) => {
              const done = bucket.matchedByStudentId.size;
              const extraCount = bucket.unmatchedSubmissions.length;
              const totalSub = done + extraCount;
              const active = !activeTask && selectedExtraSubjectKey === bucket.subjectKey;
              return (
                <div
                  key={`extra_${bucket.subjectKey}`}
                  onClick={() => {
                    setSelectedTaskId('');
                    setSelectedExtraSubjectKey(bucket.subjectKey);
                    setSelectedInspectKey(null);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedTaskId('');
                      setSelectedExtraSubjectKey(bucket.subjectKey);
                      setSelectedInspectKey(null);
                    }
                  }}
                  className={`cursor-pointer rounded-2xl border p-4 transition-colors ${
                    active
                      ? 'border-teal-600 bg-teal-50/50 ring-1 ring-teal-600'
                      : 'border-dashed border-teal-300 bg-white hover:border-teal-400'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-teal-700">{bucket.displaySubject}</p>
                      <h3 className="mt-0.5 truncate text-sm font-bold text-slate-900">
                        Bài nộp từ trang tính BaiNop
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenAddTask(bucket.displaySubject);
                      }}
                      className="shrink-0 rounded-lg border border-teal-200 bg-white px-2 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
                    >
                      + Giao bài
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs tabular-nums">
                    <span className="font-semibold text-emerald-700">
                      {totalSub} bài đã nhận
                    </span>
                    <span className="font-medium text-slate-500">
                      {done}/{classSize} khớp HS
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-teal-600 transition-all"
                      style={{ width: `${classSize > 0 ? Math.min(100, Math.round((done / classSize) * 100)) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </section>

          {/* Active Subject Details + Student Roster & Inspector */}
          {(activeTask || activeExtraBucket) && (
            <section className="space-y-4">
              {/* Subject Header & Quick Actions */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                      <span className="font-bold text-blue-700">{activeSubjectLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums font-semibold text-emerald-700">
                        {submittedCount} / {classSize} học sinh đã nộp
                        {activeUnmatchedSubs.length > 0
                          ? ` (+${activeUnmatchedSubs.length} bài chưa khớp tên DS)`
                          : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums font-semibold text-amber-700">
                        {missingCount} / {classSize} chưa nộp
                      </span>
                      {activeTask?.deadline && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3.5 w-3.5" /> Hạn {activeTask.deadline}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900">
                      {activeTask
                        ? activeTask.lessonTitle
                        : `Các bài đã nộp môn ${activeSubjectLabel} (chưa tạo thẻ nhiệm vụ ngày này)`}
                    </h3>
                    {activeTask?.focusContent && (
                      <p className="text-sm text-slate-600">{activeTask.focusContent}</p>
                    )}
                    {activeTask?.attachments && activeTask.attachments.length > 0 && (
                      <div className="pt-2">
                        <AttachmentPreviewList attachments={activeTask.attachments} compact />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {activeTask && activeTask.suggestedMindmap.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowSuggestedMindmap(!showSuggestedMindmap)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <GitBranch className="h-3.5 w-3.5 text-blue-700" />
                        {showSuggestedMindmap ? 'Ẩn sơ đồ gợi ý' : 'Xem sơ đồ gợi ý'}
                      </button>
                    )}
                    {activeTask ? (
                      <button
                        type="button"
                        onClick={handleCopyReminder}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                      >
                        <ClipboardCopy className="h-3.5 w-3.5" />
                        Nhắc {missingCount} HS chưa nộp
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenAddTask(activeSubjectLabel)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                      >
                        <BookPlus className="h-3.5 w-3.5" />
                        + Tạo nhiệm vụ môn {activeSubjectLabel}
                      </button>
                    )}
                  </div>
                </div>

                {activeTask && showSuggestedMindmap && (
                  <div className="mt-4 border-t border-slate-200 pt-4">
                    <MindmapViewer
                      centerTitle={`${activeTask.subject}: ${activeTask.lessonTitle}`}
                      branches={activeTask.suggestedMindmap}
                    />
                  </div>
                )}
              </div>

              {/* Global Duplicate Check Summary Panel */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle
                      className={`h-4 w-4 shrink-0 ${
                        dupCounts.total > 0 ? 'text-rose-600' : 'text-emerald-600'
                      }`}
                    />
                    <h3 className="text-sm font-bold text-slate-900">
                      Đối chiếu trùng lặp xuyên lịch sử ({dupCounts.total} cảnh báo)
                    </h3>
                  </div>

                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setDupScope('date_related')}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                        dupScope === 'date_related' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Liên quan ngày đang xem
                    </button>
                    <button
                      type="button"
                      onClick={() => setDupScope('all_history')}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                        dupScope === 'all_history' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Toàn bộ lịch sử ({multiSubjectReuseGroups.length + duplicatePairs.filter((p) => p.reasonType !== 'same_student_multi_subject').length})
                    </button>
                  </div>
                </div>

                {/* Quick Filter Tabs for Duplicate Categories */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDupTypeFilter('all')}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      dupTypeFilter === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Tất cả ({dupCounts.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDupTypeFilter('file')}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      dupTypeFilter === 'file'
                        ? 'bg-rose-700 text-white'
                        : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
                    }`}
                  >
                    Trùng tệp đính kèm ({dupCounts.file})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDupTypeFilter('multi_subject')}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      dupTypeFilter === 'multi_subject'
                        ? 'bg-rose-800 text-white'
                        : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
                    }`}
                  >
                    Dùng chung ảnh nhiều môn ({dupCounts.multiSubject})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDupTypeFilter('cross_date')}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      dupTypeFilter === 'cross_date'
                        ? 'bg-amber-700 text-white'
                        : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    Khác ngày ({dupCounts.crossDate})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDupTypeFilter('cross_subject')}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      dupTypeFilter === 'cross_subject'
                        ? 'bg-indigo-700 text-white'
                        : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                    }`}
                  >
                    Khác môn ({dupCounts.crossSubject})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDupTypeFilter('renamed')}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      dupTypeFilter === 'renamed'
                        ? 'bg-violet-700 text-white'
                        : 'bg-violet-50 text-violet-800 hover:bg-violet-100'
                    }`}
                  >
                    Đổi tên tệp ({dupCounts.renamed})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDupTypeFilter('content')}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      dupTypeFilter === 'content'
                        ? 'bg-blue-700 text-white'
                        : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
                    }`}
                  >
                    Trùng văn bản &amp; ý chính ({dupCounts.content})
                  </button>
                </div>

                {visibleMultiGroups.length === 0 && visibleDuplicatePairs.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Đã rà soát tách biệt 2 cơ chế: (1) Trùng tệp đính kèm (SHA-256 / dung lượng / vân tay ảnh bỏ qua tên file) và (2) Trùng văn bản từ 80 ký tự trở lên sau khi loại trừ tên bài học &amp; từ khóa chung (cảnh báo đỏ ≥ 90%, tham khảo nhẹ 80%–89%). Chưa phát hiện cặp nào khớp bộ lọc.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {/* Bulk selection & delete toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800 select-none">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAllVisibleAlerts}
                          className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />
                        <span className="tabular-nums">
                          Chọn tất cả đang hiển thị ({visibleAlertIds.length})
                        </span>
                      </label>

                      <div className="flex flex-wrap items-center gap-2">
                        {selectedVisibleAlertIds.length > 0 && (
                          <button
                            type="button"
                            disabled={dismissingAlerts}
                            onClick={() =>
                              setConfirmBulkDismiss({
                                ids: selectedVisibleAlertIds,
                                label: `${selectedVisibleAlertIds.length} cảnh báo đã chọn`,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-60 whitespace-nowrap tabular-nums"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Xóa đã chọn ({selectedVisibleAlertIds.length})
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={dismissingAlerts}
                          onClick={() =>
                            setConfirmBulkDismiss({
                              ids: visibleAlertIds,
                              label: `tất cả ${visibleAlertIds.length} cảnh báo đang hiển thị theo bộ lọc`,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-60 whitespace-nowrap tabular-nums"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Xóa tất cả đang hiển thị ({visibleAlertIds.length})
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                      {/* Same-student same-day multi-subject image reuse alerts */}
                      {visibleMultiGroups.map((group) => {
                        const isChecked = selectedAlertIds.includes(group.groupId);
                        return (
                          <div
                            key={group.groupId}
                            className={`flex flex-col gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between ${
                              isChecked ? 'bg-rose-100/70' : 'bg-rose-50/70'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <input
                                type="checkbox"
                                aria-label={`Chọn cảnh báo của ${group.studentName}`}
                                checked={isChecked}
                                onChange={() => toggleSelectAlert(group.groupId)}
                                className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-rose-700 focus:ring-rose-600"
                              />
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-bold text-slate-900">
                                  <span className="text-rose-700">
                                    Trùng tệp đính kèm ({group.score}%)
                                  </span>
                                  <span aria-hidden="true" className="text-slate-400">·</span>
                                  <span className="text-xs font-semibold text-rose-800">
                                    {group.reasonLabel} ({group.matchedSubjectCount}/{group.totalDayTaskCount} môn)
                                  </span>
                                  {group.hasRenamedFiles && (
                                    <>
                                      <span aria-hidden="true" className="text-slate-400">·</span>
                                      <span className="text-xs font-semibold text-violet-700">
                                        Khác tên file
                                      </span>
                                    </>
                                  )}
                                </div>
                                <p className="text-xs text-slate-800">
                                  <span className="font-bold">{group.studentName}</span>
                                  <span aria-hidden="true"> · </span>
                                  <span className="tabular-nums">Ngày {formatDateVi(group.date)}</span>
                                  <span aria-hidden="true"> · </span>
                                  <span>
                                    Các môn:{' '}
                                    <span className="font-semibold text-blue-700">
                                      {group.submissions
                                        .map(
                                          (s) =>
                                            `${s.subject} (${formatTimeShort(s.submittedAt) || 'chưa rõ giờ'}${s.fileName ? ` · ${s.fileName}` : ''})`,
                                        )
                                        .join(', ')}
                                    </span>
                                  </span>
                                </p>
                                <p className="text-[11px] text-slate-600">{group.fileMatchDetail}</p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-7 sm:pl-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setComparingPair(null);
                                  setComparingMultiGroup(group);
                                }}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 transition-colors hover:bg-rose-50 whitespace-nowrap"
                              >
                                <Columns2 className="h-3.5 w-3.5 text-rose-700" />
                                Đối chiếu các bài cạnh nhau
                              </button>
                              <button
                                type="button"
                                disabled={dismissingAlerts}
                                onClick={() => executeDismissAlerts([group.groupId])}
                                title="Xóa vĩnh viễn cảnh báo trùng lặp này (không xóa bài nộp của học sinh)"
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60 whitespace-nowrap"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Xóa
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {/* Cross-student / cross-date / cross-subject / content duplicate pairs */}
                      {visibleDuplicatePairs.map((pair) => {
                        const extraTags = pair.tags.filter(
                          (t) =>
                            t !== pair.reasonLabel &&
                            t !== 'Giống nhiều ý chính (tham khảo nhẹ)',
                        );
                        const timeA = formatTimeShort(pair.subA.submittedAt);
                        const timeB = formatTimeShort(pair.subB.submittedAt);
                        const isChecked = selectedAlertIds.includes(pair.pairId);

                        return (
                          <div
                            key={pair.pairId}
                            className={`flex flex-col gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between ${
                              isChecked
                                ? 'bg-blue-50/80'
                                : pair.level === 'high'
                                  ? 'bg-rose-50/50'
                                  : 'bg-amber-50/40'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <input
                                type="checkbox"
                                aria-label={`Chọn cảnh báo ${pair.subA.studentName} và ${pair.subB.studentName}`}
                                checked={isChecked}
                                onChange={() => toggleSelectAlert(pair.pairId)}
                                className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                              />
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-bold text-slate-900">
                                  <span
                                    className={
                                      pair.level === 'high' ? 'text-rose-700' : 'text-amber-800'
                                    }
                                  >
                                    {pair.reasonLabel} ({pair.score}%)
                                  </span>
                                  {pair.level === 'medium' && (
                                    <span className="text-xs font-medium text-amber-700">
                                      · Tham khảo nhẹ
                                    </span>
                                  )}
                                  {extraTags.length > 0 && (
                                    <>
                                      <span aria-hidden="true" className="text-slate-400">·</span>
                                      <span className="text-xs font-semibold text-slate-700">
                                        {extraTags.join(' · ')}
                                      </span>
                                    </>
                                  )}
                                </div>

                                <p className="text-xs text-slate-800 tabular-nums">
                                  <span className="font-bold text-slate-900">{pair.subA.studentName}</span>
                                  <span className="text-slate-600">
                                    {' '}
                                    (nộp {timeA || '—'} · {formatDateVi(pair.subA.date)} · {pair.subA.subject})
                                  </span>
                                  <span className="mx-1.5 font-bold text-slate-400">↔</span>
                                  <span className="font-bold text-slate-900">{pair.subB.studentName}</span>
                                  <span className="text-slate-600">
                                    {' '}
                                    (nộp {timeB || '—'} · {formatDateVi(pair.subB.date)} · {pair.subB.subject})
                                  </span>
                                </p>

                                {(pair.fileMatchDetail || pair.sharedKeywords.length > 0) && (
                                  <p className="text-[11px] text-slate-600">
                                    {pair.fileMatchDetail || `Ý trùng (ngoài từ khóa nhiệm vụ): ${pair.sharedKeywords.slice(0, 4).join(', ')}`}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-7 sm:pl-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setComparingMultiGroup(null);
                                  setComparingPair(pair);
                                }}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                              >
                                <Columns2 className="h-3.5 w-3.5 text-blue-700" />
                                So sánh song song
                              </button>
                              <button
                                type="button"
                                disabled={dismissingAlerts}
                                onClick={() => executeDismissAlerts([pair.pairId])}
                                title="Xóa vĩnh viễn cảnh báo trùng lặp này (không xóa bài nộp của học sinh)"
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60 whitespace-nowrap"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Xóa
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Filter & Split Roster + Submission Inspector */}
              <div className="grid gap-5 lg:grid-cols-12 items-start">
                {/* Left: 44-student list */}
                <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                  <div className="border-b border-slate-200 p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setFilter('all')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                          filter === 'all'
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        Tất cả ({classSize})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilter('missing')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                          filter === 'missing'
                            ? 'bg-amber-600 text-white'
                            : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                        }`}
                      >
                        Chưa nộp ({missingCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilter('submitted')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                          filter === 'submitted'
                            ? 'bg-emerald-700 text-white'
                            : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        Đã nộp ({submittedCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilter('similarity')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                          filter === 'similarity'
                            ? 'bg-rose-700 text-white'
                            : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
                        }`}
                      >
                        Trùng ý ({flaggedSimilarityCount})
                      </button>
                    </div>

                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Tìm theo tên hoặc số thứ tự (01–44)..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="max-h-[560px] divide-y divide-slate-100 overflow-y-auto">
                    {filteredStudents.length === 0 && filteredUnmatchedSubs.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        Không có học sinh nào khớp với bộ lọc hiện tại.
                      </div>
                    ) : (
                      <>
                        {filteredStudents.map((st) => {
                          const sub = activeSubjectSubMap.get(st.id);
                          const matches = sub ? similarityMap[sub.submissionId] || [] : [];
                          const topMatch = matches[0];
                          const isSelected = selectedInspectKey === st.id;

                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setSelectedInspectKey(st.id)}
                              className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                                isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2.5">
                                  <span className="w-6 shrink-0 font-mono text-xs font-semibold text-slate-400 tabular-nums">
                                    {String(st.stt).padStart(2, '0')}
                                  </span>
                                  <span className="truncate text-sm font-semibold text-slate-900">
                                    {st.name}
                                  </span>
                                  {st.groupName && (
                                    <span className="shrink-0 text-[11px] font-medium text-slate-500">
                                      · {st.groupName}
                                    </span>
                                  )}
                                </div>

                                {topMatch && (
                                  <div
                                    className={`mt-1 flex items-center gap-1.5 pl-8 text-xs font-medium ${
                                      topMatch.level === 'high' ? 'text-rose-700' : 'text-amber-800'
                                    }`}
                                  >
                                    <AlertTriangle
                                      className={`h-3.5 w-3.5 shrink-0 ${
                                        topMatch.level === 'high' ? 'text-rose-600' : 'text-amber-600'
                                      }`}
                                    />
                                    <span className="truncate">
                                      {topMatch.reasonLabel} ({topMatch.score}%){' '}
                                      {topMatch.otherStudentId === st.id
                                        ? `ở môn ${topMatch.otherSubject}`
                                        : `với ${topMatch.otherStudentName}${
                                            topMatch.otherDate !== selectedDate
                                              ? ` · ${formatDateVi(topMatch.otherDate)}`
                                              : normalizeSubjectKey(topMatch.otherSubject) !==
                                                  normalizeSubjectKey(activeSubjectLabel)
                                                ? ` · ${topMatch.otherSubject}`
                                                : ''
                                          }`}
                                    </span>
                                  </div>
                                )}
                              </div>

                              <div className="shrink-0 text-right">
                                {sub ? (
                                  <div className="space-y-0.5">
                                    {renderTypeLabel(
                                      sub.type,
                                      resolveSubmissionAttachments(sub).length,
                                    )}
                                    <div className="flex items-center justify-end gap-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                      <span>
                                        {formatTimeShort(sub.submittedAt)}
                                        {sub.syncStatus === 'pending' ? ' · Chờ' : ''}
                                      </span>
                                      {sub.reviewStatus === 'checked' && (
                                        <span className="font-sans rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                          Đã xem
                                        </span>
                                      )}
                                      {sub.reviewStatus === 'resubmit_required' && (
                                        <span className="font-sans rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                          Nộp lại
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-xs font-semibold text-amber-700">Chưa nộp</span>
                                )}
                              </div>
                            </button>
                          );
                        })}

                        {filteredUnmatchedSubs.length > 0 && (
                          <div className="bg-teal-50/50">
                            <div className="border-y border-teal-100 px-4 py-2 text-xs font-bold text-teal-800">
                              Bài nộp từ Google Sheets chưa khớp tên trong DS {classSize} HS ({filteredUnmatchedSubs.length})
                            </div>
                            {filteredUnmatchedSubs.map((sub) => {
                              const inspectKey = `sub:${sub.submissionId}`;
                              const isSelected = selectedInspectKey === inspectKey;
                              const matches = similarityMap[sub.submissionId] || [];
                              const topMatch = matches[0];
                              return (
                                <button
                                  key={sub.submissionId}
                                  type="button"
                                  onClick={() => setSelectedInspectKey(inspectKey)}
                                  className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                                    isSelected ? 'bg-blue-50/80' : 'hover:bg-teal-50/70'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <span className="rounded bg-teal-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-800">
                                        {sub.studentCode || sub.studentId || 'Sheet'}
                                      </span>
                                      <span className="truncate text-sm font-semibold text-slate-900">
                                        {sub.studentName}
                                      </span>
                                    </div>
                                    {topMatch && (
                                      <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-rose-700">
                                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                                        <span className="truncate">
                                          {topMatch.reasonLabel} ({topMatch.score}%) với {topMatch.otherStudentName}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                  <div className="shrink-0 text-right">
                                    {renderTypeLabel(
                                      sub.type,
                                      resolveSubmissionAttachments(sub).length,
                                    )}
                                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                                      {formatTimeShort(sub.submittedAt)}
                                    </p>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Right: Submission Detail Inspector */}
                <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                  {!inspectedStudent && !inspectedUnmatchedSub ? (
                    <div className="py-12 text-center text-sm text-slate-500">
                      Chọn một học sinh trong danh sách để xem chi tiết bài nộp, ảnh, âm thanh, video và đối chiếu trùng ý.
                    </div>
                  ) : !inspectedSubmission ? (
                    <div className="space-y-3 py-6 text-center">
                      <p className="font-mono text-xs font-semibold text-slate-400">
                        STT {String(inspectedStudent!.stt).padStart(2, '0')} · {inspectedStudent!.id}
                      </p>
                      <h4 className="text-base font-bold text-slate-900">{inspectedStudent!.name}</h4>
                      <p className="text-sm text-amber-700 font-medium">
                        Chưa nộp bài môn {activeSubjectLabel} cho ngày {formatDateVi(selectedDate)}.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                        <div>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {inspectedStudent
                              ? `STT ${String(inspectedStudent.stt).padStart(2, '0')}`
                              : inspectedSubmission.studentCode || inspectedSubmission.studentId || 'Từ Google Sheets'}{' '}
                            · Nộp lúc {formatTimeShort(inspectedSubmission.submittedAt)}
                          </p>
                          <h4 className="text-base font-bold text-slate-900">
                            {inspectedStudent?.name || inspectedSubmission.studentName}
                          </h4>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                            {renderTypeLabel(
                              inspectedSubmission.type,
                              resolveSubmissionAttachments(inspectedSubmission).length,
                            )}
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span
                              className={
                                inspectedSubmission.syncStatus === 'synced'
                                  ? 'inline-flex items-center gap-1 font-medium text-emerald-700'
                                  : 'font-medium text-amber-700'
                              }
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {inspectedSubmission.syncStatus === 'synced'
                                ? 'Đã lưu Google Sheets / Drive'
                                : 'Đang lưu tạm cục bộ'}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedInspectKey(null)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      {/* Similarity Check Alert */}
                      {inspectedMatches.length > 0 && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-rose-900">
                            <div className="flex items-center gap-2">
                              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                              <span>
                                Phát hiện {inspectedMatches.length} cảnh báo trùng lặp (cùng môn, khác môn, khác ngày)
                              </span>
                            </div>
                            {(() => {
                              const reuseGroup = multiSubjectReuseGroups.find(
                                (g) =>
                                  g.date === inspectedSubmission.date &&
                                  g.submissions.some(
                                    (s) => s.submissionId === inspectedSubmission.submissionId,
                                  ),
                              );
                              if (!reuseGroup) return null;
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setComparingPair(null);
                                    setComparingMultiGroup(reuseGroup);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-50"
                                >
                                  <Columns2 className="h-3 w-3" />
                                  Xem nhóm {reuseGroup.matchedSubjectCount}/{reuseGroup.totalDayTaskCount} môn
                                </button>
                              );
                            })()}
                          </div>
                          <ul className="space-y-2">
                            {inspectedMatches.slice(0, 6).map((m) => {
                              const matchedPair = duplicatePairs.find(
                                (p) =>
                                  (p.subA.submissionId === inspectedSubmission.submissionId &&
                                    p.subB.submissionId === m.otherSubmissionId) ||
                                  (p.subB.submissionId === inspectedSubmission.submissionId &&
                                    p.subA.submissionId === m.otherSubmissionId),
                              );
                              const isDifferentDate = m.otherDate !== inspectedSubmission.date;
                              const isDifferentSubject =
                                normalizeSubjectKey(m.otherSubject) !==
                                normalizeSubjectKey(inspectedSubmission.subject);
                              return (
                                <li
                                  key={m.otherSubmissionId}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/90 px-2.5 py-2 text-xs text-slate-900"
                                >
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <p className="font-semibold">
                                      {m.otherStudentName}{' '}
                                      <span className="font-mono text-rose-700 tabular-nums">
                                        ({m.score}%)
                                      </span>{' '}
                                      · <span className="text-rose-800">{m.tags.join(' · ') || m.reasonLabel}</span>
                                    </p>
                                    {(isDifferentDate || isDifferentSubject) && (
                                      <p className="text-[11px] font-medium text-slate-700 tabular-nums">
                                        {isDifferentDate
                                          ? `Ngày ${formatDateVi(m.otherDate)} · `
                                          : 'Cùng ngày · '}
                                        Môn {m.otherSubject} · Học sinh {m.otherStudentName}
                                      </p>
                                    )}
                                    {m.fileMatchDetail && (
                                      <p className="text-[11px] text-slate-600">{m.fileMatchDetail}</p>
                                    )}
                                    {m.sharedKeywords.length > 0 && (
                                      <p className="text-[11px] text-slate-600">
                                        Ý trùng: {m.sharedKeywords.join(', ')}
                                      </p>
                                    )}
                                  </div>
                                  {matchedPair && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setComparingMultiGroup(null);
                                        setComparingPair(matchedPair);
                                      }}
                                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                                    >
                                      <Columns2 className="h-3 w-3 text-blue-700" />
                                      So sánh song song
                                    </button>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}

                      {/* Media Player / Lightbox */}
                      <MediaPreview submission={inspectedSubmission} />

                      {/* Main Keywords */}
                      {inspectedSubmission.keywords && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                          <p className="text-xs font-semibold text-slate-600">Các ý / từ khóa chính:</p>
                          <p className="mt-1 text-sm text-slate-900">{inspectedSubmission.keywords}</p>
                        </div>
                      )}

                      {/* Branch Mindmap (always shown when valid mindmapBranches or mindmapJson exists, even if driveFileUrl is empty) */}
                      {(() => {
                        const inspectedBranches = getSubmissionMindmapBranches(inspectedSubmission);
                        if (inspectedBranches.length > 0) {
                          return (
                            <div>
                              <p className="mb-2 text-xs font-semibold text-slate-600 tabular-nums">
                                Sơ đồ tư duy đã nộp ({inspectedBranches.length} nhánh):
                              </p>
                              <MindmapViewer
                                centerTitle={`${activeSubjectLabel} — ${inspectedStudent?.name || inspectedSubmission.studentName}`}
                                branches={inspectedBranches}
                                highlightKeywords={inspectedMatches[0]?.sharedKeywords || []}
                                compact
                              />
                            </div>
                          );
                        }
                        if (
                          inspectedSubmission.type === 'mindmap' &&
                          !inspectedSubmission.keywords &&
                          !inspectedSubmission.mediaUrl &&
                          !inspectedSubmission.driveFileUrl &&
                          resolveSubmissionAttachments(inspectedSubmission).length === 0
                        ) {
                          return (
                            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-center text-xs text-slate-500">
                              Bài nộp sơ đồ tư duy chưa có nhánh hoặc nội dung chi tiết.
                            </div>
                          );
                        }
                        return null;
                      })()}

                      {/* Inline Teacher Review Control */}
                      {(() => {
                        const currentDraft = reviewDrafts[inspectedSubmission.submissionId] || {
                          status: inspectedSubmission.reviewStatus || 'unreviewed',
                          note: inspectedSubmission.reviewNote || '',
                        };
                        const isSavingReview = savingReviewId === inspectedSubmission.submissionId;

                        return (
                          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                                <ShieldCheck className="h-4 w-4 text-blue-700" />
                                Kiểm soát bài nộp (GVCN)
                              </span>
                              {inspectedSubmission.reviewedAt && (
                                <span className="text-[11px] text-slate-500 tabular-nums">
                                  {inspectedSubmission.reviewedBy || 'GVCN'} ·{' '}
                                  {formatTimeShort(inspectedSubmission.reviewedAt)}
                                </span>
                              )}
                            </div>

                            <div className="grid grid-cols-3 gap-1.5">
                              {(
                                [
                                  {
                                    value: 'unreviewed' as SubmissionReviewStatus,
                                    label: 'Chưa kiểm tra',
                                    activeClass: 'border-slate-700 bg-slate-800 text-white',
                                  },
                                  {
                                    value: 'checked' as SubmissionReviewStatus,
                                    label: 'Đã xem / Đạt',
                                    activeClass: 'border-emerald-700 bg-emerald-700 text-white',
                                  },
                                  {
                                    value: 'resubmit_required' as SubmissionReviewStatus,
                                    label: 'Cần nộp lại',
                                    activeClass: 'border-rose-700 bg-rose-700 text-white',
                                  },
                                ]
                              ).map((opt) => {
                                const active = currentDraft.status === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() =>
                                      setReviewDrafts((prev) => ({
                                        ...prev,
                                        [inspectedSubmission.submissionId]: {
                                          status: opt.value,
                                          note: currentDraft.note,
                                        },
                                      }))
                                    }
                                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                                      active
                                        ? opt.activeClass
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="flex flex-col gap-2 sm:flex-row">
                              <input
                                type="text"
                                value={currentDraft.note}
                                onChange={(e) =>
                                  setReviewDrafts((prev) => ({
                                    ...prev,
                                    [inspectedSubmission.submissionId]: {
                                      status: currentDraft.status,
                                      note: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="Nhận xét ngắn cho học sinh (tùy chọn)..."
                                className="min-h-[38px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={isSavingReview}
                                onClick={async () => {
                                  setSavingReviewId(inspectedSubmission.submissionId);
                                  setReviewFeedback(null);
                                  try {
                                    const res = await onReviewSubmission({
                                      submissionId: inspectedSubmission.submissionId,
                                      reviewStatus: currentDraft.status,
                                      reviewNote: currentDraft.note,
                                      reviewedBy: 'GVCN',
                                    });
                                    setReviewFeedback({
                                      subId: inspectedSubmission.submissionId,
                                      type: res.synced ? 'ok' : 'warn',
                                      text: res.synced
                                        ? 'Đã lưu trạng thái kiểm soát lên Google Sheets.'
                                        : `Đã lưu tạm trên máy (${res.error || 'chờ đồng bộ'}).`,
                                    });
                                  } finally {
                                    setSavingReviewId(null);
                                  }
                                }}
                                className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                              >
                                {currentDraft.status === 'resubmit_required' ? (
                                  <AlertCircle className="h-3.5 w-3.5" />
                                ) : (
                                  <FileCheck2 className="h-3.5 w-3.5" />
                                )}
                                {isSavingReview ? 'Đang lưu...' : 'Lưu kiểm soát'}
                              </button>
                            </div>

                            {reviewFeedback &&
                              reviewFeedback.subId === inspectedSubmission.submissionId && (
                                <p
                                  className={`text-[11px] font-medium ${
                                    reviewFeedback.type === 'ok'
                                      ? 'text-emerald-700'
                                      : 'text-amber-800'
                                  }`}
                                >
                                  {reviewFeedback.text}
                                </p>
                              )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </>
      )}

      {(comparingPair || comparingMultiGroup) && (
        <CompareSubmissionsModal
          pair={comparingPair}
          multiGroup={comparingMultiGroup}
          lessonTitle={
            comparingPair
              ? tasks.find(
                  (t) =>
                    t.date === comparingPair.date &&
                    normalizeSubjectKey(t.subject) === normalizeSubjectKey(comparingPair.subject),
                )?.lessonTitle
              : undefined
          }
          onClose={() => {
            setComparingPair(null);
            setComparingMultiGroup(null);
          }}
        />
      )}

      {/* Short Confirmation Dialog for Bulk Duplicate Alert Dismissal */}
      {confirmBulkDismiss && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!dismissingAlerts) setConfirmBulkDismiss(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
                  <Trash2 className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Xác nhận xóa cảnh báo trùng lặp
                  </h3>
                  <p className="text-xs text-slate-500">
                    Áp dụng cho {confirmBulkDismiss.label}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={dismissingAlerts}
                onClick={() => setConfirmBulkDismiss(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-slate-700 space-y-1">
              <p>
                Các cảnh báo này sẽ bị ẩn <strong>vĩnh viễn</strong> khỏi danh sách đối chiếu trên mọi thiết bị (lưu đồng bộ lên Google Sheets).
              </p>
              <p className="font-semibold text-emerald-700">
                Bài nộp và tệp đính kèm gốc của học sinh vẫn được bảo toàn nguyên vẹn.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={dismissingAlerts}
                onClick={() => setConfirmBulkDismiss(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={dismissingAlerts}
                onClick={() => executeDismissAlerts(confirmBulkDismiss.ids)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {dismissingAlerts
                  ? 'Đang xóa...'
                  : `Xóa vĩnh viễn (${confirmBulkDismiss.ids.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
