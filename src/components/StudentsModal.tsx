import React, { useState } from 'react';
import { ClipboardList, RotateCcw, Save, X } from 'lucide-react';
import { createDefaultStudents, FIXED_CLASS_SIZE } from '../data/defaultStudents';
import { Student } from '../types';

interface StudentsModalProps {
  className: string;
  students: Student[];
  onClose: () => void;
  onSave: (students: Student[], className: string) => Promise<void>;
}

export const StudentsModal: React.FC<StudentsModalProps> = ({
  className: initialClassName,
  students: initialStudents,
  onClose,
  onSave,
}) => {
  const [className, setClassName] = useState(initialClassName);
  const [students, setStudents] = useState<Student[]>(() => {
    const base = createDefaultStudents();
    return base.map((def, idx) => initialStudents[idx] || def);
  });
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState(() =>
    initialStudents.map((s) => s.name).join('\n'),
  );
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleNameChange = (idx: number, name: string) => {
    setStudents((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, name } : s)),
    );
  };

  const applyBulkPaste = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((line) =>
        line
          .replace(/^\s*\d+[\.\)\-:\s]+/, '')
          .trim(),
      )
      .filter(Boolean);

    if (lines.length === 0) {
      setNotice('Vui lòng dán danh sách họ tên (mỗi học sinh 1 dòng).');
      return;
    }

    const updated = students.map((s, idx) => ({
      ...s,
      stt: idx + 1,
      id: `HS${String(idx + 1).padStart(2, '0')}`,
      name: lines[idx] || s.name,
    }));
    setStudents(updated);
    setBulkMode(false);
    setNotice(
      lines.length === FIXED_CLASS_SIZE
        ? 'Đã cập nhật đủ 44 học sinh từ danh sách dán vào.'
        : `Đã nạp ${Math.min(lines.length, FIXED_CLASS_SIZE)} tên vào khung cố định 44 học sinh.`,
    );
  };

  const handleResetSample = () => {
    const defaults = createDefaultStudents();
    setStudents(defaults);
    setBulkText(defaults.map((s) => s.name).join('\n'));
    setNotice('Đã khôi phục danh sách mẫu 44 học sinh.');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const cleaned = students.slice(0, FIXED_CLASS_SIZE).map((s, idx) => ({
        ...s,
        stt: idx + 1,
        id: `HS${String(idx + 1).padStart(2, '0')}`,
        name: s.name.trim() || `Học sinh ${idx + 1}`,
      }));
      await onSave(cleaned, className.trim() || 'Lớp chủ nhiệm · Sĩ số 44');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Danh sách cố định {FIXED_CLASS_SIZE} học sinh
            </h2>
            <p className="text-xs text-slate-500">
              Chỉnh sửa trực tiếp từng em hoặc dán danh sách 44 tên từ Excel/Word rồi lưu lên Google Sheets
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-[220px]">
            <label className="text-xs font-semibold text-slate-600 whitespace-nowrap">Tên lớp:</label>
            <input
              type="text"
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setBulkText(students.map((s) => s.name).join('\n'));
                setBulkMode(!bulkMode);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <ClipboardList className="h-3.5 w-3.5" />
              {bulkMode ? 'Quay lại bảng từng em' : 'Dán nhanh 44 tên'}
            </button>
            <button
              type="button"
              onClick={handleResetSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Dữ liệu mẫu 44 HS
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {notice && (
            <div className="mb-3 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-medium text-blue-800">
              {notice}
            </div>
          )}

          {bulkMode ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-600">
                Dán danh sách họ và tên học sinh (mỗi học sinh 1 dòng, tự động bỏ số thứ tự đầu dòng nếu có):
              </p>
              <textarea
                rows={14}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                className="w-full rounded-xl border border-slate-300 p-3 font-sans text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500 tabular-nums">
                  Số dòng hiện tại: {bulkText.split(/\r?\n/).filter((l) => l.trim()).length} / 44
                </span>
                <button
                  type="button"
                  onClick={applyBulkPaste}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  Áp dụng vào 44 vị trí
                </button>
              </div>
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {students.map((student, idx) => (
                <div
                  key={student.id}
                  className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 focus-within:border-blue-500"
                >
                  <span className="w-7 shrink-0 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <input
                    type="text"
                    value={student.name}
                    onChange={(e) => handleNameChange(idx, e.target.value)}
                    className="w-full bg-transparent text-sm text-slate-900 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <span className="text-xs font-medium text-slate-600 tabular-nums">
            Sĩ số cố định: {FIXED_CLASS_SIZE} học sinh
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Đang lưu...' : 'Lưu danh sách 44 HS'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
