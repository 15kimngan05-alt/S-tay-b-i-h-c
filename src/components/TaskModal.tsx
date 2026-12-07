import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  Lightbulb,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { generateSuggestedMindmap, POPULAR_SUBJECTS } from '../data/defaultStudents';
import { ClassLessonLog, MindmapBranch, StudyTask, AttachmentFile } from '../types';
import {
  compareTaskWithClassLog,
  getProgressStatusLabel,
  suggestNextLessonFromClassLog,
} from '../utils/lessonProgress';
import { formatDateVi } from '../utils/vietnamese';
import { MindmapEditor, MindmapEditorHandle } from './MindmapEditor';
import { MultiFileDropzone } from './MultiFileDropzone';

interface TaskModalProps {
  date: string;
  initialTask?: StudyTask | null;
  initialSubject?: string;
  classLogs: ClassLessonLog[];
  onClose: () => void;
  onSave: (task: StudyTask) => Promise<{ synced: boolean; error?: string }>;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  date,
  initialTask,
  initialSubject,
  classLogs,
  onClose,
  onSave,
}) => {
  const [taskDate, setTaskDate] = useState(initialTask?.date || date);
  const [subject, setSubject] = useState(initialTask?.subject || initialSubject || '');
  const [lessonTitle, setLessonTitle] = useState(initialTask?.lessonTitle || '');
  const [focusContent, setFocusContent] = useState(initialTask?.focusContent || '');
  const [deadline, setDeadline] = useState(initialTask?.deadline || '');
  const [suggestedMindmap, setSuggestedMindmap] = useState<MindmapBranch[]>(
    initialTask?.suggestedMindmap?.length
      ? initialTask.suggestedMindmap
      : [
          { id: 'b1', title: '1. Ý trọng tâm 1', keywords: [] },
          { id: 'b2', title: '2. Ý trọng tâm 2', keywords: [] },
        ],
  );
  const [attachments, setAttachments] = useState<AttachmentFile[]>(
    initialTask?.attachments || [],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);
  const mindmapEditorRef = useRef<MindmapEditorHandle>(null);

  // 1. Tự động suy luận gợi ý tên bài / nội dung tiếp theo từ nhật ký Cán bộ lớp
  const suggestion = useMemo(
    () =>
      suggestNextLessonFromClassLog({
        subject,
        date: taskDate,
        classLogs,
      }),
    [subject, taskDate, classLogs],
  );

  // 2. Tự động đối chiếu giữa nhiệm vụ GVCN đang nhập và nhật ký bài đã học trên lớp
  const comparison = useMemo(
    () =>
      compareTaskWithClassLog({
        subject,
        lessonTitle,
        focusContent,
        date: taskDate,
        classLogs,
      }),
    [subject, lessonTitle, focusContent, taskDate, classLogs],
  );

  const handleApplySuggestion = () => {
    if (!suggestion.canApply || !suggestion.suggestedTitle) return;
    setLessonTitle(suggestion.suggestedTitle);
    if (!focusContent.trim() && suggestion.suggestedFocus) {
      setFocusContent(suggestion.suggestedFocus);
    }
    setError(null);
    setAppliedNotice('Đã điền gợi ý vào ô Tên bài — thầy/cô có thể chỉnh sửa tự do trước khi lưu.');
    window.setTimeout(() => setAppliedNotice(null), 4000);
  };

  const handleAutoSuggest = () => {
    if (!subject.trim()) {
      setError('Vui lòng chọn hoặc nhập tên môn học trước khi tạo khung gợi ý.');
      return;
    }
    setError(null);
    setSuggestedMindmap(
      generateSuggestedMindmap(subject.trim(), lessonTitle.trim(), focusContent.trim()),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) {
      setError('Vui lòng nhập hoặc chọn tên môn học.');
      return;
    }
    if (!lessonTitle.trim()) {
      setError('Vui lòng nhập tên bài hoặc nội dung trọng tâm cần ôn.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const latestSuggested = mindmapEditorRef.current?.commitPendingKeywords() ?? suggestedMindmap;
      const cleanedBranches = latestSuggested
        .map((b) => ({
          ...b,
          title: b.title.trim(),
          keywords: b.keywords.map((k) => k.trim()).filter(Boolean),
        }))
        .filter((b) => b.title || b.keywords.length > 0);

      const taskId = initialTask?.taskId || `task_${taskDate}_${Date.now().toString(36)}`;

      const res = await onSave({
        taskId,
        date: taskDate,
        subject: subject.trim(),
        lessonTitle: lessonTitle.trim(),
        focusContent: focusContent.trim(),
        deadline: deadline.trim(),
        suggestedMindmap: cleanedBranches,
        attachments: attachments.length > 0 ? attachments : undefined,
        updatedAt: new Date().toISOString(),
      });
      if (res.synced) {
        onClose();
      } else {
        setError(
          `Đã lưu bản nháp trên máy nhưng chưa gửi được lên Google Sheets: ${
            res.error || 'Lỗi kết nối'
          }. Thầy/cô có thể bấm lại nút lưu để thử gửi lại hoặc Đóng để dùng tạm.`,
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {initialTask ? 'Chỉnh sửa môn / nhiệm vụ' : 'Thêm môn / nhiệm vụ ôn bài'}
            </h2>
            <p className="text-xs text-slate-500 tabular-nums">
              Áp dụng cho ngày {formatDateVi(taskDate)} · Cả lớp 44 học sinh
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-900">
                Môn học <span className="text-rose-600">*</span>
              </label>
              <p className="mt-0.5 text-xs text-slate-500">
                Chọn nhanh môn học để tự động đối chiếu &amp; gợi ý từ nhật ký lớp
              </p>
            </div>
            <div>
              <label htmlFor="task-modal-date" className="block text-xs font-semibold text-slate-700">
                Ngày giao nhiệm vụ
              </label>
              <input
                id="task-modal-date"
                type="date"
                value={taskDate}
                onChange={(e) => setTaskDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="flex flex-wrap gap-1.5">
              {POPULAR_SUBJECTS.map((subj) => {
                const active = subject.trim().toLowerCase() === subj.toLowerCase();
                return (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => setSubject(subj)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-blue-700 bg-blue-700 text-white'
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
              placeholder="Hoặc nhập tên môn tự do (VD: Sinh học, Chuyên đề Toán...)"
              className="mt-2.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {/* 1. Khung Đối chiếu "Nội dung đã học trên lớp do Cán bộ lớp ghi nhận" */}
          {subject.trim() && (
            <div
              className={`rounded-xl border p-3.5 space-y-2 ${
                comparison.status === 'matched'
                  ? 'border-emerald-200 bg-emerald-50/70'
                  : comparison.status === 'ahead_or_unrecorded'
                    ? 'border-amber-200 bg-amber-50/70'
                    : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <BookOpenCheck className="h-4 w-4 text-teal-700 shrink-0" />
                  <span>Nội dung đã học trên lớp do Cán bộ lớp ghi nhận</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-bold ${
                    comparison.status === 'matched'
                      ? 'text-emerald-700'
                      : comparison.status === 'ahead_or_unrecorded'
                        ? 'text-amber-800'
                        : 'text-slate-600'
                  }`}
                >
                  {comparison.status === 'matched' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : comparison.status === 'ahead_or_unrecorded' ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  ) : null}
                  {comparison.statusLabel}
                </span>
              </div>

              {comparison.latestLog ? (
                <div className="rounded-lg border border-white/80 bg-white/85 px-3 py-2 text-xs space-y-1">
                  <p className="text-slate-500 tabular-nums">
                    <span className="font-semibold text-teal-800">
                      Ngày {formatDateVi(comparison.latestLog.date)}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{getProgressStatusLabel(comparison.latestLog.progressStatus)}</span>
                    {comparison.latestLog.recordedBy ? (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>Ghi bởi: {comparison.latestLog.recordedBy}</span>
                      </>
                    ) : null}
                  </p>
                  <p className="font-bold text-slate-900">{comparison.latestLog.lessonTitle}</p>
                  {(comparison.latestLog.taughtSection || comparison.latestLog.note) && (
                    <p className="text-slate-600">
                      {comparison.latestLog.taughtSection
                        ? `Đã dạy tới: ${comparison.latestLog.taughtSection}`
                        : ''}
                      {comparison.latestLog.taughtSection && comparison.latestLog.note
                        ? ' · '
                        : ''}
                      {comparison.latestLog.note
                        ? `Ghi chú: ${comparison.latestLog.note}`
                        : ''}
                    </p>
                  )}
                </div>
              ) : null}

              <p className="text-xs text-slate-700">
                {comparison.detail}{' '}
                {comparison.status === 'ahead_or_unrecorded' && (
                  <span className="text-slate-500">
                    (Cảnh báo chỉ mang tính đối chiếu hỗ trợ, thầy/cô vẫn lưu nhiệm vụ bình thường.)
                  </span>
                )}
              </p>
            </div>
          )}

          {/* 2. Hộp Gợi ý tự động tên bài / nội dung tiếp theo */}
          {subject.trim() && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-blue-950">
                  <Lightbulb className="h-4 w-4 text-blue-700 shrink-0" />
                  <span>Gợi ý bài / nội dung tiếp theo</span>
                  <span className="font-normal text-blue-700">{suggestion.disclaimer}</span>
                </div>
                {suggestion.canApply && (
                  <button
                    type="button"
                    onClick={handleApplySuggestion}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    Áp dụng gợi ý
                  </button>
                )}
              </div>

              <p className="text-xs text-blue-900">{suggestion.explanation}</p>

              {suggestion.canApply && suggestion.suggestedTitle && (
                <div className="rounded-lg border border-blue-100 bg-white px-3 py-2 text-xs">
                  <p className="font-bold text-slate-900">{suggestion.suggestedTitle}</p>
                  {suggestion.suggestedFocus && (
                    <p className="mt-0.5 text-slate-600">{suggestion.suggestedFocus}</p>
                  )}
                </div>
              )}

              {appliedNotice && (
                <p className="text-xs font-semibold text-emerald-700">{appliedNotice}</p>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-900">
                Tên bài / Chủ đề trọng tâm <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={lessonTitle}
                onChange={(e) => setLessonTitle(e.target.value)}
                placeholder="VD: Bài 8 - Quang hợp ở thực vật"
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-900">
                Hạn nộp (tùy chọn)
              </label>
              <input
                type="text"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                placeholder="VD: 20:30"
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-sm font-semibold text-slate-900">
                Hướng dẫn ngắn cho học sinh
              </label>
              <textarea
                rows={2}
                value={focusContent}
                onChange={(e) => setFocusContent(e.target.value)}
                placeholder="Ghi chú ngắn gọn các ý cần nắm, phần dễ nhầm hoặc yêu cầu riêng..."
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <MultiFileDropzone
              items={attachments}
              onChange={(nextItems) => setAttachments(nextItems)}
              title="Tài liệu đính kèm cho Hướng dẫn ngắn (Word, PowerPoint, Excel, PDF, hình ảnh, âm thanh...)"
              subtitle="Học sinh có thể xem, nghe hoặc tải trực tiếp các tệp này khi làm bài (lưu riêng trên Drive)."
              compact
            />
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Sơ đồ tư duy gợi ý ngắn gọn</h3>
                <p className="text-xs text-slate-500">
                  Học sinh xem phần này để tóm tắt đúng nhánh và từ khóa cốt lõi
                </p>
              </div>
              <button
                type="button"
                onClick={handleAutoSuggest}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Tạo khung gợi ý nhanh
              </button>
            </div>
            <MindmapEditor
              ref={mindmapEditorRef}
              branches={suggestedMindmap}
              onChange={setSuggestedMindmap}
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}
        </form>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSubmit}
            className="rounded-xl bg-blue-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
          >
            {saving ? 'Đang lưu...' : initialTask ? 'Lưu thay đổi' : 'Giao nhiệm vụ'}
          </button>
        </div>
      </div>
    </div>
  );
};
