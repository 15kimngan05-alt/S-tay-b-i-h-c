import React, { useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { generateSuggestedMindmap, POPULAR_SUBJECTS } from '../data/defaultStudents';
import { MindmapBranch, StudyTask } from '../types';
import { MindmapEditor } from './MindmapEditor';

interface TaskModalProps {
  date: string;
  initialTask?: StudyTask | null;
  onClose: () => void;
  onSave: (task: StudyTask) => Promise<void>;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  date,
  initialTask,
  onClose,
  onSave,
}) => {
  const [subject, setSubject] = useState(initialTask?.subject || '');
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAutoSuggest = () => {
    if (!subject.trim()) {
      setError('Vui lòng chọn hoặc nhập tên môn học trước khi tạo khung gợi ý.');
      return;
    }
    setError(null);
    setSuggestedMindmap(generateSuggestedMindmap(subject.trim(), lessonTitle.trim(), focusContent.trim()));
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
      const cleanedBranches = suggestedMindmap
        .map((b) => ({
          ...b,
          title: b.title.trim(),
          keywords: b.keywords.map((k) => k.trim()).filter(Boolean),
        }))
        .filter((b) => b.title || b.keywords.length > 0);

      const taskId =
        initialTask?.taskId ||
        `task_${date}_${Date.now().toString(36)}`;

      await onSave({
        taskId,
        date,
        subject: subject.trim(),
        lessonTitle: lessonTitle.trim(),
        focusContent: focusContent.trim(),
        deadline: deadline.trim(),
        suggestedMindmap: cleanedBranches,
        updatedAt: new Date().toISOString(),
      });
      onClose();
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
            <p className="text-xs text-slate-500">Áp dụng cho ngày {date} · Cả lớp 44 học sinh</p>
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
          <div>
            <label className="block text-sm font-semibold text-slate-900">
              Môn học <span className="text-rose-600">*</span>
            </label>
            <p className="mt-0.5 text-xs text-slate-500">Chọn nhanh môn phổ biến hoặc tự nhập tên môn tùy ý</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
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
              <label className="block text-sm font-semibold text-slate-900">Hạn nộp (tùy chọn)</label>
              <input
                type="text"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                placeholder="VD: 20:30"
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-900">Hướng dẫn ngắn cho học sinh</label>
            <textarea
              rows={2}
              value={focusContent}
              onChange={(e) => setFocusContent(e.target.value)}
              placeholder="Ghi chú ngắn gọn các ý cần nắm, phần dễ nhầm hoặc yêu cầu riêng..."
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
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
            <MindmapEditor branches={suggestedMindmap} onChange={setSuggestedMindmap} />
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
