import React, { useMemo, useState } from 'react';
import { AlertTriangle, ShieldAlert, Trash2, X } from 'lucide-react';
import { getTodayIsoDate } from '../data/defaultStudents';
import { StudyTask, Submission } from '../types';
import { formatDateVi } from '../utils/vietnamese';

interface DataSettingsModalProps {
  tasks: StudyTask[];
  submissions: Submission[];
  onClose: () => void;
  onClearBeforeDate: (cutoffDate: string, includeTasks: boolean) => Promise<{
    removedSubmissions: number;
    removedTasks: number;
  }>;
}

export const DataSettingsModal: React.FC<DataSettingsModalProps> = ({
  tasks,
  submissions,
  onClose,
  onClearBeforeDate,
}) => {
  const [cutoffDate, setCutoffDate] = useState<string>(() => getTodayIsoDate());
  const [includeTasks, setIncludeTasks] = useState<boolean>(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [confirmWord, setConfirmWord] = useState('');
  const [processing, setProcessing] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  const affectedSubmissions = useMemo(
    () => submissions.filter((s) => s.date < cutoffDate).length,
    [submissions, cutoffDate],
  );
  const affectedTasks = useMemo(
    () => (includeTasks ? tasks.filter((t) => t.date < cutoffDate).length : 0),
    [tasks, cutoffDate, includeTasks],
  );

  const handleProceedStep2 = () => {
    setResultMsg(null);
    setConfirmWord('');
    setStep(2);
  };

  const handleExecuteCleanup = async () => {
    if (confirmWord.trim().toUpperCase() !== 'XOA') return;
    setProcessing(true);
    try {
      const res = await onClearBeforeDate(cutoffDate, includeTasks);
      setResultMsg(
        `Đã dọn dẹp ${res.removedSubmissions} bài nộp cũ${
          res.removedTasks > 0 ? ` và ${res.removedTasks} nhiệm vụ cũ` : ''
        } trên bộ nhớ cục bộ thiết bị.`,
      );
      setStep(1);
      setConfirmWord('');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Cài đặt lưu trữ & dọn dẹp ngày cũ
              </h2>
              <p className="text-xs text-slate-500">
                Chỉ dành cho Giáo viên chủ nhiệm · Tách biệt hoàn toàn với Đồng bộ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <div>
              <p className="text-slate-500">Tổng bài nộp đang lưu trên máy</p>
              <p className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                {submissions.length} bài
              </p>
            </div>
            <div>
              <p className="text-slate-500">Tổng nhiệm vụ đang lưu</p>
              <p className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                {tasks.length} nhiệm vụ
              </p>
            </div>
          </div>

          {resultMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
              {resultMsg}
            </div>
          )}

          {step === 1 ? (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-900">
                  Xóa dữ liệu cục bộ trước ngày:
                </label>
                <p className="mt-0.5 text-xs text-slate-500">
                  Các bài nộp từ ngày {formatDateVi(cutoffDate)} trở đi sẽ được giữ nguyên hoàn toàn. Dữ liệu trên Google Sheets không bị ảnh hưởng.
                </p>
                <input
                  type="date"
                  value={cutoffDate}
                  onChange={(e) => setCutoffDate(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTasks}
                  onChange={(e) => setIncludeTasks(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>Xóa luôn cả nhiệm vụ môn học cũ trước ngày này</span>
              </label>

              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 tabular-nums">
                Dự kiến dọn trên thiết bị này: <strong>{affectedSubmissions}</strong> bài nộp cũ
                {includeTasks ? (
                  <>
                    {' '}
                    và <strong>{affectedTasks}</strong> nhiệm vụ cũ
                  </>
                ) : null}
                .
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={affectedSubmissions === 0 && affectedTasks === 0}
                  onClick={handleProceedStep2}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  Bước 1/2: Tiếp tục xóa dữ liệu cũ
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-1">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="h-4 w-4 text-rose-600" />
                  <span>Xác nhận bước 2/2: Thao tác không thể hoàn tác trên máy này</span>
                </div>
                <p>
                  Sắp xóa <strong>{affectedSubmissions} bài nộp</strong>
                  {affectedTasks > 0 ? ` và ${affectedTasks} nhiệm vụ` : ''} có ngày trước{' '}
                  <strong>{formatDateVi(cutoffDate)}</strong> khỏi bộ nhớ cục bộ.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Nhập chữ <span className="font-mono text-rose-700">XOA</span> để xác nhận:
                </label>
                <input
                  type="text"
                  value={confirmWord}
                  onChange={(e) => setConfirmWord(e.target.value)}
                  placeholder="Gõ XOA..."
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-rose-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Quay lại bước 1
                </button>
                <button
                  type="button"
                  disabled={processing || confirmWord.trim().toUpperCase() !== 'XOA'}
                  onClick={handleExecuteCleanup}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  {processing ? 'Đang xóa...' : 'Xác nhận xóa vĩnh viễn'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
