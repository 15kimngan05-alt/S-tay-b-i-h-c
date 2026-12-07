import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { POPULAR_SUBJECTS } from '../data/defaultStudents';
import {
  AttachmentFile,
  ClassLessonLog,
  LessonProgressStatus,
  Student,
  StudyTask,
  Submission,
  SubmissionReviewStatus,
} from '../types';
import { getProgressStatusLabel } from '../utils/lessonProgress';
import { formatDateVi, formatTimeShort } from '../utils/vietnamese';
import { AttachmentPreviewList } from './AttachmentPreviewList';
import { MultiFileDropzone } from './MultiFileDropzone';
import { SubmissionStatsDashboard } from './SubmissionStatsDashboard';

interface ClassOfficerViewProps {
  className: string;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  classLogs: ClassLessonLog[];
  students: Student[];
  tasks: StudyTask[];
  submissions: Submission[];
  syncing: boolean;
  onSyncNow: () => Promise<void>;
  onSaveClassLog: (log: ClassLessonLog) => Promise<{ synced: boolean; error?: string }>;
  onDeleteClassLog: (log: ClassLessonLog) => Promise<void>;
  onReviewSubmission: (params: {
    submissionId: string;
    reviewStatus: SubmissionReviewStatus;
    reviewNote: string;
    reviewedBy: string;
  }) => Promise<{ synced: boolean; error?: string }>;
  onLockOfficerMode: () => void;
  showLockButton?: boolean;
}

const PROGRESS_OPTIONS: { value: LessonProgressStatus; label: string; hint: string }[] = [
  { value: 'completed', label: 'Đã dạy xong', hint: 'Hoàn thành trọn bài / tiết học' },
  { value: 'in_progress', label: 'Còn dở dang', hint: 'Chưa xong hết mục, buổi sau học tiếp' },
  { value: 'needs_review', label: 'Cần ôn thêm', hint: 'Lớp cần củng cố kỹ phần này' },
];

export const ClassOfficerView: React.FC<ClassOfficerViewProps> = ({
  className,
  selectedDate,
  onSelectDate,
  classLogs,
  students,
  tasks,
  submissions,
  syncing,
  onSyncNow,
  onSaveClassLog,
  onDeleteClassLog,
  onReviewSubmission,
  onLockOfficerMode,
  showLockButton = true,
}) => {
  const [officerTab, setOfficerTab] = useState<'logs' | 'submission_stats'>('logs');
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [subject, setSubject] = useState<string>('Toán');
  const [lessonTitle, setLessonTitle] = useState<string>('');
  const [taughtSection, setTaughtSection] = useState<string>('');
  const [progressStatus, setProgressStatus] = useState<LessonProgressStatus>('completed');
  const [note, setNote] = useState<string>('');
  const [attachments, setAttachments] = useState<AttachmentFile[]>([]);
  const [recordedBy, setRecordedBy] = useState<string>(() => {
    try {
      return localStorage.getItem('sotay_officer_name_v1') || '';
    } catch {
      return '';
    }
  });
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(
    null,
  );
  const [filterSubject, setFilterSubject] = useState<string>('all');

  const dayLogs = useMemo(
    () => classLogs.filter((l) => l.date === selectedDate),
    [classLogs, selectedDate],
  );

  // Latest log per subject up to selectedDate so officer sees current class progress at a glance
  const latestBySubject = useMemo(() => {
    const map = new Map<string, ClassLessonLog>();
    const sorted = [...classLogs]
      .filter((l) => l.date <= selectedDate)
      .sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
    for (const log of sorted) {
      const key = log.subject.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, log);
      }
    }
    return Array.from(map.values());
  }, [classLogs, selectedDate]);

  const filteredHistoryLogs = useMemo(() => {
    const list = classLogs.filter((l) => {
      if (filterSubject !== 'all' && l.subject.toLowerCase() !== filterSubject.toLowerCase()) {
        return false;
      }
      return true;
    });
    return list.slice(0, 20);
  }, [classLogs, filterSubject]);

  const resetForm = (keepSubject = true) => {
    setEditingLogId(null);
    if (!keepSubject) setSubject('Toán');
    setLessonTitle('');
    setTaughtSection('');
    setProgressStatus('completed');
    setNote('');
    setAttachments([]);
  };

  const handleLoadForEdit = (log: ClassLessonLog) => {
    setOfficerTab('logs');
    setEditingLogId(log.logId);
    onSelectDate(log.date);
    setSubject(log.subject);
    setLessonTitle(log.lessonTitle);
    setTaughtSection(log.taughtSection);
    setProgressStatus(log.progressStatus);
    setNote(log.note);
    setAttachments(log.attachments || []);
    if (log.recordedBy) setRecordedBy(log.recordedBy);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) {
      setFeedback({ type: 'err', text: 'Vui lòng chọn hoặc nhập tên môn học.' });
      return;
    }
    if (!lessonTitle.trim()) {
      setFeedback({
        type: 'err',
        text: 'Vui lòng nhập tên bài hoặc nội dung đã học trên lớp.',
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      try {
        if (recordedBy.trim()) {
          localStorage.setItem('sotay_officer_name_v1', recordedBy.trim());
        }
      } catch {
        // ignore
      }

      const log: ClassLessonLog = {
        logId:
          editingLogId ||
          `log_${selectedDate}_${subject.trim().toLowerCase().replace(/\s+/g, '')}_${Date.now().toString(36)}`,
        date: selectedDate,
        subject: subject.trim(),
        lessonTitle: lessonTitle.trim(),
        taughtSection: taughtSection.trim(),
        progressStatus,
        note: note.trim(),
        attachments: attachments.length > 0 ? attachments : undefined,
        recordedBy: recordedBy.trim() || 'Cán bộ lớp',
        updatedAt: new Date().toISOString(),
      };

      const res = await onSaveClassLog(log);
      setFeedback({
        type: res.synced ? 'ok' : 'warn',
        text: res.synced
          ? `Đã lưu nhật ký môn ${log.subject} (${formatDateVi(log.date)}) lên Google Sheets.`
          : `Đã lưu tạm trên thiết bị (${res.error || 'chờ mạng đồng bộ'}).`,
      });
      resetForm(true);
    } finally {
      setSaving(false);
    }
  };

  const renderStatusText = (status: LessonProgressStatus) => {
    if (status === 'completed') {
      return <span className="font-semibold text-emerald-700">{getProgressStatusLabel(status)}</span>;
    }
    if (status === 'in_progress') {
      return <span className="font-semibold text-amber-700">{getProgressStatusLabel(status)}</span>;
    }
    return <span className="font-semibold text-rose-700">{getProgressStatusLabel(status)}</span>;
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="text-xs font-semibold text-teal-700">
                Phân hệ Cán bộ lớp · {className}
              </p>
              <h2 className="text-lg font-bold text-slate-900">
                Nhật ký bài đã học ngày {formatDateVi(selectedDate)}
              </h2>
            </div>
            <div className="relative">
              <Calendar className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="date"
                aria-label="Chọn ngày học"
                value={selectedDate}
                onChange={(e) => onSelectDate(e.target.value)}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncing}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Đang đồng bộ...' : 'Đồng bộ Google Sheets'}
            </button>
            {showLockButton && (
              <button
                type="button"
                onClick={onLockOfficerMode}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap"
              >
                <Lock className="h-4 w-4" />
                Khóa / Thoát Cán bộ lớp
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Class Officer Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setOfficerTab('logs')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              officerTab === 'logs'
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <BookOpenCheck className="h-4 w-4" />
            Nhật ký bài đã học
          </button>
          <button
            type="button"
            onClick={() => setOfficerTab('submission_stats')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              officerTab === 'submission_stats'
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            Thống kê &amp; Kiểm soát nộp bài
          </button>
        </div>
      </div>

      {officerTab === 'submission_stats' ? (
        <SubmissionStatsDashboard
          className={className}
          students={students}
          tasks={tasks}
          submissions={submissions}
          selectedDate={selectedDate}
          reviewerLabel={recordedBy.trim() || 'Cán bộ lớp'}
          onReviewSubmission={onReviewSubmission}
        />
      ) : (
      <div className="grid gap-5 lg:grid-cols-12 items-start">
        {/* Left: Quick Entry Form (Mobile-optimized) */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <BookOpenCheck className="h-5 w-5 text-teal-700 shrink-0" />
              <h3 className="text-base font-bold text-slate-900">
                {editingLogId ? 'Cập nhật nhật ký bài học' : 'Ghi nhận bài đã học trên lớp'}
              </h3>
            </div>
            {editingLogId && (
              <button
                type="button"
                onClick={() => resetForm(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Nhập bản ghi mới
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Subject quick chips */}
            <div>
              <label className="block text-sm font-semibold text-slate-900">
                Môn học <span className="text-rose-600">*</span>
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {POPULAR_SUBJECTS.map((subj) => {
                  const active = subject.trim().toLowerCase() === subj.toLowerCase();
                  return (
                    <button
                      key={subj}
                      type="button"
                      onClick={() => setSubject(subj)}
                      className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {subj}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Hoặc nhập tên môn học khác..."
                className="mt-2.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-900">
                Tên bài / Nội dung đã học trên lớp <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={lessonTitle}
                onChange={(e) => setLessonTitle(e.target.value)}
                placeholder="VD: Bài 10: Quang hợp ở thực vật"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-900">
                Mục / phần đã dạy tới
              </label>
              <input
                type="text"
                value={taughtSection}
                onChange={(e) => setTaughtSection(e.target.value)}
                placeholder="VD: Hết mục I và mục II, phần pha sáng"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-900">
                Trạng thái tiến độ trên lớp
              </label>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {PROGRESS_OPTIONS.map((opt) => {
                  const active = progressStatus === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setProgressStatus(opt.value)}
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-left transition-colors ${
                        active
                          ? opt.value === 'completed'
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                            : opt.value === 'in_progress'
                              ? 'border-amber-600 bg-amber-50 text-amber-900'
                              : 'border-rose-600 bg-rose-50 text-rose-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-xs font-bold">{opt.label}</p>
                      <p className="mt-0.5 text-[11px] opacity-80">{opt.hint}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-semibold text-slate-900">
                  Ghi chú tiến độ (tùy chọn)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="VD: Còn mục III & bài tập vận dụng"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-900">
                  Cán bộ lớp ghi nhận
                </label>
                <input
                  type="text"
                  value={recordedBy}
                  onChange={(e) => setRecordedBy(e.target.value)}
                  placeholder="VD: Lớp phó học tập - An"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <MultiFileDropzone
              items={attachments}
              onChange={(nextItems) => setAttachments(nextItems)}
              title="Tệp / tài liệu ghi chú tiến độ (tùy chọn)"
              subtitle="Đính kèm ảnh bảng, Word, PowerPoint (.ppt, .pptx), Excel, PDF hoặc tệp âm thanh hướng dẫn trên lớp để học sinh xem trực tiếp."
              compact
            />

            {feedback && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium ${
                  feedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : feedback.type === 'warn'
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving
                ? 'Đang lưu & đồng bộ...'
                : editingLogId
                  ? 'Lưu cập nhật nhật ký'
                  : 'Lưu nhật ký lên hệ thống'}
            </button>
          </form>
        </section>

        {/* Right: Today's Recorded Logs + Latest Subject Progress */}
        <section className="lg:col-span-6 space-y-5">
          {/* Logs on selectedDate */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Đã ghi trong ngày {formatDateVi(selectedDate)} ({dayLogs.length} môn)
              </h3>
            </div>

            {dayLogs.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs sm:text-sm text-slate-500">
                Chưa có bản ghi nào trong ngày này. Cán bộ lớp chọn môn bên trái để nhập nhanh sau mỗi tiết học.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {dayLogs.map((log) => (
                  <div key={log.logId} className="p-3.5 space-y-1.5 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                          <span className="font-bold text-teal-700">{log.subject}</span>
                          <span aria-hidden="true">·</span>
                          {renderStatusText(log.progressStatus)}
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            {log.syncStatus === 'pending' ? (
                              <>
                                <Clock className="h-3 w-3 text-amber-600" /> Chờ đồng bộ
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="h-3 w-3 text-emerald-600" /> Đã lưu Sheets
                              </>
                            )}
                          </span>
                        </div>
                        <h4 className="mt-0.5 text-sm font-bold text-slate-900">
                          {log.lessonTitle}
                        </h4>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleLoadForEdit(log)}
                          title="Chỉnh sửa bản ghi"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteClassLog(log)}
                          title="Xóa bản ghi"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {(log.taughtSection || log.note) && (
                      <p className="text-xs text-slate-600">
                        {log.taughtSection ? `Đã dạy tới: ${log.taughtSection}` : ''}
                        {log.taughtSection && log.note ? ' · ' : ''}
                        {log.note ? `Ghi chú: ${log.note}` : ''}
                      </p>
                    )}

                    {log.attachments && log.attachments.length > 0 && (
                      <div className="pt-1">
                        <AttachmentPreviewList attachments={log.attachments} compact />
                      </div>
                    )}

                    <p className="text-[11px] text-slate-400 tabular-nums">
                      Ghi bởi: {log.recordedBy || 'Cán bộ lớp'} · Cập nhật{' '}
                      {formatTimeShort(log.updatedAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent history across subjects */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Mốc tiến độ mới nhất theo từng môn ({latestBySubject.length} môn)
              </h3>
              <select
                value={filterSubject}
                onChange={(e) => setFilterSubject(e.target.value)}
                aria-label="Lọc lịch sử theo môn"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none"
              >
                <option value="all">Tất cả môn ({classLogs.length})</option>
                {Array.from(new Set(classLogs.map((l) => l.subject))).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {filteredHistoryLogs.length === 0 ? (
              <p className="text-xs text-slate-500">Chưa có lịch sử nhật ký nào được ghi nhận.</p>
            ) : (
              <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {filteredHistoryLogs.map((log) => (
                  <div
                    key={log.logId}
                    className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="text-slate-500 tabular-nums">
                        <span className="font-bold text-slate-800">{log.subject}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{formatDateVi(log.date)}</span>
                        <span aria-hidden="true"> · </span>
                        {renderStatusText(log.progressStatus)}
                      </p>
                      <p className="mt-0.5 truncate font-semibold text-slate-900">
                        {log.lessonTitle}
                      </p>
                      {(log.taughtSection || log.note) && (
                        <p className="truncate text-[11px] text-slate-500">
                          {[log.taughtSection, log.note].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleLoadForEdit(log)}
                      className="shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Sửa
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
      )}
    </div>
  );
};
