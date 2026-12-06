import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  Paperclip,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { FIXED_CLASS_SIZE } from '../data/defaultStudents';
import {
  Student,
  StudyTask,
  Submission,
  SubmissionReviewStatus,
} from '../types';
import { getSubmissionMindmapBranches } from '../utils/mindmap';
import {
  doesSubmissionBelongToStudent,
  formatDateVi,
  formatTimeShort,
  normalizeSubjectKey,
  stripVietnameseTones,
} from '../utils/vietnamese';
import { AttachmentPreviewList, resolveSubmissionAttachments } from './AttachmentPreviewList';
import { MindmapViewer } from './MindmapViewer';

interface SubmissionStatsDashboardProps {
  className: string;
  students: Student[];
  tasks: StudyTask[];
  submissions: Submission[];
  selectedDate: string;
  reviewerLabel: string;
  onReviewSubmission: (params: {
    submissionId: string;
    reviewStatus: SubmissionReviewStatus;
    reviewNote: string;
    reviewedBy: string;
  }) => Promise<{ synced: boolean; error?: string }>;
}

type StatsScope = 'selected_date' | 'all_tasks';
type StudentRowFilter = 'all' | 'missing' | 'complete';

export const SubmissionStatsDashboard: React.FC<SubmissionStatsDashboardProps> = ({
  className,
  students,
  tasks,
  submissions,
  selectedDate,
  reviewerLabel,
  onReviewSubmission,
}) => {
  const [scope, setScope] = useState<StatsScope>('selected_date');
  const [rowFilter, setRowFilter] = useState<StudentRowFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [inspectStudentId, setInspectStudentId] = useState<string | null>(null);

  // Per-submission review draft states inside Quick Inspect drawer
  const [reviewDrafts, setReviewDrafts] = useState<
    Record<string, { status: SubmissionReviewStatus; note: string }>
  >({});
  const [savingReviewId, setSavingReviewId] = useState<string | null>(null);
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);

  const classSize = students.length || FIXED_CLASS_SIZE;

  const scopedTasks = useMemo(() => {
    const base =
      scope === 'selected_date'
        ? tasks.filter((t) => t.date === selectedDate)
        : tasks;
    return [...base].sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return a.subject.localeCompare(b.subject, 'vi');
    });
  }, [tasks, scope, selectedDate]);

  // Match each (studentId, taskId) -> latest matching Submission
  const studentTaskSubMap = useMemo(() => {
    const map = new Map<string, Submission>();
    for (const task of scopedTasks) {
      const taskSubjKey = normalizeSubjectKey(task.subject);
      const taskSubs = submissions.filter(
        (sub) =>
          sub.date === task.date &&
          (sub.taskId === task.taskId ||
            normalizeSubjectKey(sub.subject) === taskSubjKey),
      );
      for (const st of students) {
        const matched = taskSubs.find((sub) => doesSubmissionBelongToStudent(sub, st));
        if (matched) {
          map.set(`${st.id}::${task.taskId}`, matched);
        }
      }
    }
    return map;
  }, [scopedTasks, submissions, students]);

  // 1. Summary stats per task
  const taskSummaryRows = useMemo(() => {
    return scopedTasks.map((task) => {
      let submitted = 0;
      let checked = 0;
      let resubmitReq = 0;
      for (const st of students) {
        const sub = studentTaskSubMap.get(`${st.id}::${task.taskId}`);
        if (sub) {
          submitted++;
          if (sub.reviewStatus === 'checked') checked++;
          if (sub.reviewStatus === 'resubmit_required') resubmitReq++;
        }
      }
      const missing = Math.max(0, classSize - submitted);
      const pct = classSize > 0 ? Math.round((submitted / classSize) * 100) : 0;
      return {
        task,
        submitted,
        missing,
        checked,
        resubmitReq,
        pct,
      };
    });
  }, [scopedTasks, students, studentTaskSubMap, classSize]);

  // 2. Detailed stats per student
  const studentRows = useMemo(() => {
    return students.map((student) => {
      const submittedTasks: { task: StudyTask; sub: Submission }[] = [];
      const missingTasks: StudyTask[] = [];
      let totalFiles = 0;
      let checkedCount = 0;
      let resubmitCount = 0;

      for (const task of scopedTasks) {
        const sub = studentTaskSubMap.get(`${student.id}::${task.taskId}`);
        if (sub) {
          submittedTasks.push({ task, sub });
          totalFiles += resolveSubmissionAttachments(sub).length;
          if (sub.reviewStatus === 'checked') checkedCount++;
          if (sub.reviewStatus === 'resubmit_required') resubmitCount++;
        } else {
          missingTasks.push(task);
        }
      }

      return {
        student,
        submittedCount: submittedTasks.length,
        missingCount: missingTasks.length,
        totalTasks: scopedTasks.length,
        submittedTasks,
        missingTasks,
        totalFiles,
        checkedCount,
        resubmitCount,
        isComplete: scopedTasks.length > 0 && missingTasks.length === 0,
      };
    });
  }, [students, scopedTasks, studentTaskSubMap]);

  const counts = useMemo(() => {
    const missingStudents = studentRows.filter((r) => r.missingCount > 0).length;
    const completeStudents = studentRows.filter((r) => r.isComplete).length;
    return {
      all: studentRows.length,
      missing: missingStudents,
      complete: completeStudents,
    };
  }, [studentRows]);

  const filteredStudentRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const qAscii = stripVietnameseTones(q);
    return studentRows.filter((row) => {
      if (rowFilter === 'missing' && row.missingCount === 0) return false;
      if (rowFilter === 'complete' && !row.isComplete) return false;
      if (q) {
        const numStr = String(row.student.stt).padStart(2, '0');
        return (
          row.student.name.toLowerCase().includes(q) ||
          stripVietnameseTones(row.student.name).includes(qAscii) ||
          numStr.includes(q) ||
          row.student.id.toLowerCase().includes(q) ||
          (row.student.studentCode || '').toLowerCase().includes(q) ||
          (row.student.groupName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [studentRows, rowFilter, searchTerm]);

  const inspectedRow = useMemo(() => {
    if (!inspectStudentId) return null;
    return studentRows.find((r) => r.student.id === inspectStudentId) || null;
  }, [studentRows, inspectStudentId]);

  const getDraftForSub = (sub: Submission) => {
    return (
      reviewDrafts[sub.submissionId] || {
        status: sub.reviewStatus || 'unreviewed',
        note: sub.reviewNote || '',
      }
    );
  };

  const updateDraftForSub = (
    sub: Submission,
    patch: Partial<{ status: SubmissionReviewStatus; note: string }>,
  ) => {
    const cur = getDraftForSub(sub);
    setReviewDrafts((prev) => ({
      ...prev,
      [sub.submissionId]: {
        ...cur,
        ...patch,
      },
    }));
  };

  const handleSaveReview = async (sub: Submission) => {
    const draft = getDraftForSub(sub);
    setSavingReviewId(sub.submissionId);
    setReviewNotice(null);
    try {
      const res = await onReviewSubmission({
        submissionId: sub.submissionId,
        reviewStatus: draft.status,
        reviewNote: draft.note,
        reviewedBy: reviewerLabel,
      });
      setReviewNotice(
        res.synced
          ? `Đã lưu kiểm soát bài môn ${sub.subject} của ${sub.studentName} lên Google Sheets.`
          : `Đã lưu kiểm soát bài trên máy (${res.error || 'chờ đồng bộ'}).`,
      );
      window.setTimeout(() => setReviewNotice(null), 4000);
    } finally {
      setSavingReviewId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Scope Switcher */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-blue-700" />
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                Thống kê &amp; Kiểm soát tình hình nộp bài
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {className} · Theo dõi chi tiết từng nhiệm vụ, từng học sinh và mở kiểm tra file bài làm trực tiếp
            </p>
          </div>

          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setScope('selected_date')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                scope === 'selected_date'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ngày {formatDateVi(selectedDate)}
            </button>
            <button
              type="button"
              onClick={() => setScope('all_tasks')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                scope === 'all_tasks'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Toàn bộ nhiệm vụ ({tasks.length})
            </button>
          </div>
        </div>
      </section>

      {scopedTasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <p className="text-sm font-semibold text-slate-700">
            {scope === 'selected_date'
              ? `Ngày ${formatDateVi(selectedDate)} chưa có nhiệm vụ nào được giao.`
              : 'Chưa có nhiệm vụ nào trong hệ thống.'}
          </p>
          {scope === 'selected_date' && tasks.length > 0 && (
            <button
              type="button"
              onClick={() => setScope('all_tasks')}
              className="mt-3 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              Xem thống kê toàn bộ {tasks.length} nhiệm vụ đang giao
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Bảng 1: Tổng kết số lượng theo từng nhiệm vụ */}
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">
                1. Bảng tổng kết số lượng theo từng nhiệm vụ ({taskSummaryRows.length} nhiệm vụ)
              </h4>
              <span className="text-xs text-slate-500 tabular-nums">
                Sĩ số đối chiếu: {classSize} HS
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs sm:text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Ngày</th>
                    <th className="px-4 py-2.5">Môn học &amp; Nội dung / Mã</th>
                    <th className="px-4 py-2.5">Đã nộp / Tổng</th>
                    <th className="px-4 py-2.5">Chưa nộp</th>
                    <th className="px-4 py-2.5">Tỷ lệ hoàn thành</th>
                    <th className="px-4 py-2.5">Kiểm soát bài</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {taskSummaryRows.map(({ task, submitted, missing, checked, resubmitReq, pct }) => (
                    <tr key={task.taskId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateVi(task.date)}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-xs font-bold text-blue-700">{task.subject}</p>
                        <p className="text-xs sm:text-sm font-semibold text-slate-900">
                          {task.lessonTitle}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs sm:text-sm font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                        Đã nộp: {submitted}/{classSize}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-amber-700 tabular-nums whitespace-nowrap">
                        {missing} HS
                      </td>
                      <td className="px-4 py-2.5 min-w-[150px]">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-emerald-600"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs font-bold text-slate-700 tabular-nums w-10 text-right">
                            {pct}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-blue-700">
                          {checked}/{submitted} đã xem
                        </span>
                        {resubmitReq > 0 && (
                          <span className="ml-2 font-semibold text-rose-700">
                            · {resubmitReq} nộp lại
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Bảng 2: Thống kê chi tiết theo từng học sinh */}
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    2. Bảng thống kê chi tiết theo từng học sinh
                  </h4>
                  <p className="text-xs text-slate-500">
                    Bấm vào một dòng học sinh để xem nhanh các tệp đã nộp và đánh dấu kiểm tra
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRowFilter('all')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      rowFilter === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Tất cả ({counts.all})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRowFilter('missing')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      rowFilter === 'missing'
                        ? 'bg-amber-600 text-white'
                        : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                    }`}
                  >
                    Còn thiếu bài ({counts.missing})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRowFilter('complete')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      rowFilter === 'complete'
                        ? 'bg-emerald-700 text-white'
                        : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    Đã nộp đủ ({counts.complete})
                  </button>
                </div>
              </div>

              <div className="relative max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Tìm nhanh học sinh theo tên, STT hoặc mã HS..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs sm:text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Học sinh</th>
                    <th className="px-4 py-2.5">Đã nộp</th>
                    <th className="px-4 py-2.5">Còn thiếu</th>
                    <th className="px-4 py-2.5">Danh sách bài còn thiếu cụ thể</th>
                    <th className="px-4 py-2.5">Tệp &amp; Kiểm soát</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudentRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                        Không có học sinh nào khớp với bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    filteredStudentRows.map((row) => (
                      <tr
                        key={row.student.id}
                        onClick={() => setInspectStudentId(row.student.id)}
                        className="cursor-pointer transition-colors hover:bg-blue-50/50"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums w-6">
                              {String(row.student.stt).padStart(2, '0')}
                            </span>
                            <div>
                              <p className="font-semibold text-slate-900">{row.student.name}</p>
                              <p className="text-[11px] text-slate-500">
                                {row.student.studentCode || row.student.id}
                                {row.student.groupName ? ` · ${row.student.groupName}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs sm:text-sm font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                          {row.submittedCount}/{row.totalTasks}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs sm:text-sm font-bold tabular-nums whitespace-nowrap">
                          {row.missingCount > 0 ? (
                            <span className="text-amber-700">{row.missingCount}</span>
                          ) : (
                            <span className="text-emerald-700">0</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {row.isComplete ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Đủ
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {row.missingTasks.map((mt) => (
                                <span
                                  key={mt.taskId}
                                  className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900"
                                >
                                  {mt.subject}: {mt.lessonTitle}
                                  {scope === 'all_tasks' ? ` (${mt.date.slice(8, 10)}/${mt.date.slice(5, 7)})` : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {row.totalFiles > 0 && (
                              <span className="inline-flex items-center gap-1 text-slate-700 font-medium tabular-nums">
                                <Paperclip className="h-3.5 w-3.5 text-slate-400" />
                                {row.totalFiles} tệp
                              </span>
                            )}
                            {row.checkedCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-blue-700 font-semibold tabular-nums">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                {row.checkedCount} đã xem
                              </span>
                            )}
                            {row.resubmitCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-rose-700 font-semibold tabular-nums">
                                <AlertCircle className="h-3.5 w-3.5" />
                                {row.resubmitCount} nộp lại
                              </span>
                            )}
                            {row.submittedCount === 0 && (
                              <span className="text-slate-400">Chưa có bài</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Quick Inspect Student Drawer / Modal */}
      {inspectedRow && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 sm:p-4"
          onClick={() => setInspectStudentId(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <p className="text-xs font-semibold text-blue-700 tabular-nums">
                  STT {String(inspectedRow.student.stt).padStart(2, '0')} ·{' '}
                  {inspectedRow.student.studentCode || inspectedRow.student.id}
                  {inspectedRow.student.groupName ? ` · ${inspectedRow.student.groupName}` : ''}
                </p>
                <h3 className="text-lg font-bold text-slate-900">
                  Chi tiết bài nộp: {inspectedRow.student.name}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                  Đã nộp {inspectedRow.submittedCount}/{inspectedRow.totalTasks} nhiệm vụ · Còn thiếu{' '}
                  <strong className={inspectedRow.missingCount > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                    {inspectedRow.missingCount}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectStudentId(null)}
                aria-label="Đóng"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {reviewNotice && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
                  {reviewNotice}
                </div>
              )}

              {scopedTasks.map((task) => {
                const sub = studentTaskSubMap.get(`${inspectedRow.student.id}::${task.taskId}`);
                const subAttachments = resolveSubmissionAttachments(sub);
                const subBranches = sub ? getSubmissionMindmapBranches(sub) : [];
                const draft = sub ? getDraftForSub(sub) : null;

                return (
                  <div
                    key={task.taskId}
                    className={`rounded-2xl border p-4 space-y-3 ${
                      sub ? 'border-slate-200 bg-white' : 'border-amber-200 bg-amber-50/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-blue-700">
                          {task.subject} · {formatDateVi(task.date)}
                        </p>
                        <h4 className="text-sm sm:text-base font-bold text-slate-900">
                          {task.lessonTitle}
                        </h4>
                      </div>
                      {sub ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800 tabular-nums">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Đã nộp lúc {formatTimeShort(sub.submittedAt)}
                          {subAttachments.length > 0 ? ` · ${subAttachments.length} tệp` : ''}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                          <Clock className="h-3.5 w-3.5" />
                          Chưa nộp
                        </span>
                      )}
                    </div>

                    {sub && (
                      <>
                        {subAttachments.length > 0 && (
                          <AttachmentPreviewList attachments={subAttachments} compact />
                        )}

                        {sub.keywords && (
                          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                            <strong>Từ khóa / ghi chú HS:</strong> {sub.keywords}
                          </p>
                        )}

                        {subBranches.length > 0 && (
                          <MindmapViewer
                            centerTitle={`${task.subject} — ${inspectedRow.student.name}`}
                            branches={subBranches}
                            compact
                          />
                        )}

                        {/* Review Control Bar */}
                        {draft && (
                          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                                <ClipboardCheck className="h-4 w-4 text-blue-700" />
                                Kiểm soát bài nộp ({reviewerLabel})
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {(
                                  [
                                    { value: 'unreviewed', label: 'Chưa kiểm tra' },
                                    { value: 'checked', label: 'Đã xem / Đạt' },
                                    { value: 'resubmit_required', label: 'Cần nộp lại' },
                                  ] as { value: SubmissionReviewStatus; label: string }[]
                                ).map((opt) => {
                                  const active = draft.status === opt.value;
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      onClick={() => updateDraftForSub(sub, { status: opt.value })}
                                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                        active
                                          ? opt.value === 'checked'
                                            ? 'border-emerald-700 bg-emerald-700 text-white'
                                            : opt.value === 'resubmit_required'
                                              ? 'border-rose-700 bg-rose-700 text-white'
                                              : 'border-slate-700 bg-slate-700 text-white'
                                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="text"
                                value={draft.note}
                                onChange={(e) => updateDraftForSub(sub, { note: e.target.value })}
                                placeholder="Nhận xét / nhắc nhở học sinh (tùy chọn)..."
                                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={savingReviewId === sub.submissionId}
                                onClick={() => handleSaveReview(sub)}
                                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                              >
                                <FileCheck2 className="h-3.5 w-3.5" />
                                {savingReviewId === sub.submissionId ? 'Đang lưu...' : 'Lưu kiểm soát'}
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setInspectStudentId(null)}
                className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
