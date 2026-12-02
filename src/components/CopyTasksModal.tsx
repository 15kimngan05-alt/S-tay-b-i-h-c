import React, { useMemo, useState } from 'react';
import { Copy, X } from 'lucide-react';
import { StudyTask } from '../types';
import { formatDateVi } from '../utils/vietnamese';

interface CopyTasksModalProps {
  targetDate: string;
  allTasks: StudyTask[];
  onClose: () => void;
  onCopy: (tasksToCreate: StudyTask[]) => Promise<void>;
}

export const CopyTasksModal: React.FC<CopyTasksModalProps> = ({
  targetDate,
  allTasks,
  onClose,
  onCopy,
}) => {
  const availableDates = useMemo(() => {
    const map = new Map<string, StudyTask[]>();
    for (const t of allTasks) {
      if (t.date === targetDate) continue;
      const arr = map.get(t.date) || [];
      arr.push(t);
      map.set(t.date, arr);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [allTasks, targetDate]);

  const [sourceDate, setSourceDate] = useState<string>(availableDates[0]?.[0] || '');
  const sourceTasks = useMemo(
    () => allTasks.filter((t) => t.date === sourceDate),
    [allTasks, sourceDate],
  );
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const t of sourceTasks) init[t.taskId] = true;
    return init;
  });
  const [copying, setCopying] = useState(false);

  const handleDateChange = (nextDate: string) => {
    setSourceDate(nextDate);
    const nextTasks = allTasks.filter((t) => t.date === nextDate);
    const nextSel: Record<string, boolean> = {};
    for (const t of nextTasks) nextSel[t.taskId] = true;
    setSelectedIds(nextSel);
  };

  const toggleTask = (id: string) => {
    setSelectedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleConfirm = async () => {
    const picked = sourceTasks.filter((t) => selectedIds[t.taskId]);
    if (picked.length === 0) return;
    setCopying(true);
    try {
      const nowIso = new Date().toISOString();
      const clones: StudyTask[] = picked.map((t, idx) => ({
        ...t,
        taskId: `task_${targetDate}_${Date.now().toString(36)}_${idx}`,
        date: targetDate,
        updatedAt: nowIso,
      }));
      await onCopy(clones);
      onClose();
    } finally {
      setCopying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-5">
      <div className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Sao chép nhiệm vụ từ ngày khác</h2>
            <p className="text-xs text-slate-500">Chép sang ngày {formatDateVi(targetDate)}</p>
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

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {availableDates.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-600">
              Chưa có nhiệm vụ nào ở các ngày khác để sao chép.
            </div>
          ) : (
            <>
              <div>
                <label className="block text-sm font-semibold text-slate-900">Chọn ngày nguồn</label>
                <select
                  value={sourceDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {availableDates.map(([dt, list]) => (
                    <option key={dt} value={dt}>
                      {formatDateVi(dt)} ({list.length} môn)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-500">
                  Chọn các môn muốn sao chép ({sourceTasks.filter((t) => selectedIds[t.taskId]).length}/
                  {sourceTasks.length})
                </p>
                {sourceTasks.map((task) => {
                  const checked = !!selectedIds[task.taskId];
                  return (
                    <label
                      key={task.taskId}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                        checked ? 'border-blue-300 bg-blue-50/50' : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTask(task.taskId)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900">
                          {task.subject} — {task.lessonTitle}
                        </p>
                        {task.focusContent && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{task.focusContent}</p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={copying || sourceTasks.filter((t) => selectedIds[t.taskId]).length === 0}
            onClick={handleConfirm}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
          >
            <Copy className="h-4 w-4" />
            {copying ? 'Đang sao chép...' : 'Sao chép sang ngày này'}
          </button>
        </div>
      </div>
    </div>
  );
};
