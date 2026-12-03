import React, { useState } from 'react';
import { AlertTriangle, ClipboardList, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { createDefaultStudents, FIXED_CLASS_SIZE } from '../data/defaultStudents';
import { normalizeStudentsList, parseStudentsBulkInput } from '../services/gasApi';
import { Student } from '../types';

interface StudentsModalProps {
  className: string;
  students: Student[];
  onClose: () => void;
  onSave: (
    students: Student[],
    className: string,
  ) => Promise<{ synced: boolean; error?: string }>;
}

export const StudentsModal: React.FC<StudentsModalProps> = ({
  className: initialClassName,
  students: initialStudents,
  onClose,
  onSave,
}) => {
  const [className, setClassName] = useState(initialClassName);
  const [students, setStudents] = useState<Student[]>(() => {
    const normalized = normalizeStudentsList(initialStudents);
    return normalized.length > 0 ? normalized : createDefaultStudents();
  });
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState(() =>
    (initialStudents.length > 0 ? initialStudents : createDefaultStudents())
      .map((s) =>
        [
          s.studentCode || s.id,
          s.studentName || s.name,
          s.groupName || '',
          s.note || '',
        ]
          .filter((v, idx) => idx < 2 || Boolean(v))
          .join('\t'),
      )
      .join('\n'),
  );
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const handleFieldChange = (
    idx: number,
    field: 'studentCode' | 'studentName' | 'groupName' | 'note',
    value: string,
  ) => {
    setSaveError(null);
    setStudents((prev) =>
      prev.map((s, i) => {
        if (i !== idx) return s;
        if (field === 'studentName') {
          return { ...s, studentName: value, name: value };
        }
        if (field === 'studentCode') {
          return { ...s, studentCode: value };
        }
        return { ...s, [field]: value };
      }),
    );
  };

  const handleAddRow = () => {
    setSaveError(null);
    setStudents((prev) => {
      const nextStt = prev.length + 1;
      const code = `HS${String(nextStt).padStart(2, '0')}`;
      return [
        ...prev,
        {
          id: code,
          stt: nextStt,
          studentCode: code,
          studentName: `Học sinh ${nextStt}`,
          name: `Học sinh ${nextStt}`,
          groupName: '',
          note: '',
        },
      ];
    });
  };

  const handleRemoveRow = (idx: number) => {
    if (students.length <= 1) return;
    setSaveError(null);
    setStudents((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((s, i) => ({
          ...s,
          stt: i + 1,
        })),
    );
  };

  const applyBulkPaste = () => {
    setSaveError(null);
    const { students: parsed, detectedFormat } = parseStudentsBulkInput(bulkText);
    if (parsed.length === 0) {
      setNotice('Vui lòng dán danh sách học sinh (mỗi học sinh 1 dòng hoặc bảng từ Excel/Sheets).');
      return;
    }

    setStudents(parsed);
    setBulkMode(false);
    setNotice(
      detectedFormat === 'table'
        ? `Đã nhận diện bảng (${parsed.length} học sinh với Mã HS, Họ tên, Tổ, Ghi chú) và thay thế danh sách hiện tại. Bấm "Lưu danh sách" để đồng bộ lên Google Sheets.`
        : `Đã nạp ${parsed.length} học sinh và thay thế danh sách hiện tại. Bấm "Lưu danh sách" để đồng bộ lên Google Sheets.`,
    );
  };

  const handleResetSample = () => {
    setSaveError(null);
    const defaults = createDefaultStudents();
    setStudents(defaults);
    setBulkText(defaults.map((s) => `${s.studentCode}\t${s.studentName}`).join('\n'));
    setNotice(`Đã nạp lại danh sách mẫu ${FIXED_CLASS_SIZE} học sinh.`);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const cleaned: Student[] = students
        .map((s, idx) => {
          const stt = idx + 1;
          const defaultCode = `HS${String(stt).padStart(2, '0')}`;
          const studentCode = (s.studentCode || s.id || defaultCode).trim() || defaultCode;
          const studentName = (s.studentName || s.name || '').trim() || `Học sinh ${stt}`;
          const id = (s.id || studentCode || defaultCode).trim();
          return {
            id,
            stt,
            studentCode,
            studentName,
            name: studentName,
            groupName: (s.groupName || '').trim(),
            note: (s.note || '').trim(),
          };
        })
        .filter((s) => Boolean(s.studentName));

      if (cleaned.length === 0) {
        setSaveError('Danh sách học sinh đang trống. Vui lòng nhập ít nhất 1 học sinh.');
        return;
      }

      const res = await onSave(cleaned, className.trim() || `Lớp chủ nhiệm · Sĩ số ${cleaned.length}`);
      if (res.synced) {
        onClose();
      } else {
        setSaveError(
          `Đã lưu bản nháp danh sách (${cleaned.length} HS) trên máy nhưng chưa gửi được lên Google Sheets: ${
            res.error || 'Lỗi kết nối'
          }. Thầy/cô có thể bấm "Thử lưu lại" hoặc Đóng để dùng tạm.`,
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Danh sách học sinh lớp ({students.length} HS)
            </h2>
            <p className="text-xs text-slate-500">
              Chỉnh sửa trực tiếp Mã HS, Họ tên, Tổ, Ghi chú hoặc dán thay thế toàn bộ từ Excel/Sheets rồi lưu lên sheet DanhSach44HS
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
              onChange={(e) => {
                setSaveError(null);
                setClassName(e.target.value);
              }}
              className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setBulkText(
                  students
                    .map((s) =>
                      [
                        s.studentCode || s.id,
                        s.studentName || s.name,
                        s.groupName || '',
                        s.note || '',
                      ].join('\t'),
                    )
                    .join('\n'),
                );
                setBulkMode(!bulkMode);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <ClipboardList className="h-3.5 w-3.5" />
              {bulkMode ? 'Quay lại bảng chi tiết' : 'Dán / Thay thế từ Excel'}
            </button>
            {!bulkMode && (
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm dòng
              </button>
            )}
            <button
              type="button"
              onClick={handleResetSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Dữ liệu mẫu {FIXED_CLASS_SIZE} HS
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {saveError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{saveError}</span>
            </div>
          )}

          {notice && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-medium text-blue-800">
              {notice}
            </div>
          )}

          {bulkMode ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-slate-800">
                  Hỗ trợ dán danh sách họ tên (mỗi HS 1 dòng) hoặc copy trực tiếp các cột từ Excel / Google Sheets:
                </p>
                <p>
                  Nhận diện tự động cột tiêu đề (nếu có): <span className="font-mono">stt</span>,{' '}
                  <span className="font-mono">code / maHS / studentCode</span>,{' '}
                  <span className="font-mono">name / hoTen / studentName</span>,{' '}
                  <span className="font-mono">group / to / groupName</span>,{' '}
                  <span className="font-mono">note / ghiChu</span>. Thao tác áp dụng sẽ thay thế toàn bộ danh sách cũ.
                </p>
              </div>
              <textarea
                rows={14}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'VD:\nmaHS\thoTen\tto\tghiChu\nHS01\tNguyễn Hoàng An\tTổ 1\tLớp trưởng\nHS02\tTrần Ngọc Anh\tTổ 1\t'}
                className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs sm:text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-500 tabular-nums">
                  Số dòng dữ liệu: {bulkText.split(/\r?\n/).filter((l) => l.trim()).length}
                </span>
                <button
                  type="button"
                  onClick={applyBulkPaste}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  Thay thế toàn bộ danh sách từ dữ liệu dán
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[640px] text-left text-xs sm:text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="w-12 px-3 py-2.5 text-center">STT</th>
                    <th className="w-28 px-3 py-2.5">Mã HS</th>
                    <th className="px-3 py-2.5">Họ và tên</th>
                    <th className="w-32 px-3 py-2.5">Tổ / Nhóm</th>
                    <th className="w-44 px-3 py-2.5">Ghi chú</th>
                    <th className="w-10 px-2 py-2.5"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {students.map((student, idx) => (
                    <tr key={`${student.id}_${idx}`} className="hover:bg-slate-50/70">
                      <td className="px-3 py-1.5 text-center font-mono text-xs font-semibold text-slate-500 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={student.studentCode || ''}
                          onChange={(e) => handleFieldChange(idx, 'studentCode', e.target.value)}
                          placeholder={`HS${String(idx + 1).padStart(2, '0')}`}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={student.studentName || student.name || ''}
                          onChange={(e) => handleFieldChange(idx, 'studentName', e.target.value)}
                          placeholder="Họ và tên học sinh..."
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={student.groupName || ''}
                          onChange={(e) => handleFieldChange(idx, 'groupName', e.target.value)}
                          placeholder="VD: Tổ 1"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={student.note || ''}
                          onChange={(e) => handleFieldChange(idx, 'note', e.target.value)}
                          placeholder="Ghi chú..."
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(idx)}
                          disabled={students.length <= 1}
                          title="Xóa dòng này"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <span className="text-xs font-medium text-slate-600 tabular-nums">
            Tổng số hiện tại: {students.length} học sinh
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {saveError ? 'Đóng (giữ bản nháp)' : 'Đóng'}
            </button>
            <button
              type="button"
              disabled={saving || bulkMode}
              onClick={handleSave}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving
                ? 'Đang lưu...'
                : saveError
                  ? 'Thử lưu lại lên Sheets'
                  : 'Lưu danh sách HS'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
