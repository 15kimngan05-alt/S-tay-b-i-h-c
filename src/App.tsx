import { useCallback, useEffect, useRef, useState } from 'react';
import { CloudOff, Lock, RefreshCw, Unlock, Wifi } from 'lucide-react';
import { CopyTasksModal } from './components/CopyTasksModal';
import { DataSettingsModal } from './components/DataSettingsModal';
import { StudentView } from './components/StudentView';
import { StudentsModal } from './components/StudentsModal';
import { TaskModal } from './components/TaskModal';
import { TeacherPinModal } from './components/TeacherPinModal';
import { TeacherView } from './components/TeacherView';
import { getTodayIsoDate } from './data/defaultStudents';
import {
  clearSubmissionsBeforeDate,
  deduplicateSubmissions,
  deduplicateTasks,
  deleteTaskWithSync,
  fetchByDateFromGas,
  getSavedStudentId,
  loadLocalState,
  saveLocalState,
  saveStudentsWithSync,
  saveTaskWithSync,
  setSavedStudentId,
  submitWorkWithSync,
  syncWithGoogleAppsScript,
} from './services/gasApi';
import { AppDataState, AppMode, Student, StudyTask, Submission } from './types';
import { EncodedMedia } from './utils/media';
import { formatTimeShort } from './utils/vietnamese';

export default function App() {
  const [mode, setMode] = useState<AppMode>('student');
  const [teacherUnlocked, setTeacherUnlocked] = useState<boolean>(false);
  const [pinModalOpen, setPinModalOpen] = useState<boolean>(false);
  const [data, setData] = useState<AppDataState>(() => loadLocalState());
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIsoDate());
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => getSavedStudentId());

  const [syncing, setSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [syncNotice, setSyncNotice] = useState<{ type: 'info' | 'warn'; text: string } | null>(null);

  // Teacher modals
  const [taskModalState, setTaskModalState] = useState<{
    open: boolean;
    editingTask: StudyTask | null;
  }>({ open: false, editingTask: null });
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [studentsModalOpen, setStudentsModalOpen] = useState(false);
  const [dataSettingsOpen, setDataSettingsOpen] = useState(false);

  const dataRef = useRef(data);
  dataRef.current = data;

  const handleSync = useCallback(async (silent = false) => {
    setSyncing(true);
    try {
      const { nextState, result } = await syncWithGoogleAppsScript(dataRef.current);
      setData(nextState);
      if (!silent || !result.ok) {
        setSyncNotice({
          type: result.ok ? 'info' : 'warn',
          text: result.message,
        });
        if (result.ok) {
          window.setTimeout(() => setSyncNotice(null), 4500);
        }
      }
    } finally {
      setSyncing(false);
    }
  }, []);

  // Initial sync + auto-sync when browser reconnects
  useEffect(() => {
    handleSync(true);

    const onOnline = () => {
      setIsOnline(true);
      handleSync(false);
    };
    const onOffline = () => {
      setIsOnline(false);
      setSyncNotice({
        type: 'warn',
        text: 'Đang mất kết nối mạng. Các bài nộp và chỉnh sửa sẽ lưu tạm trên máy và tự động đồng bộ khi có mạng.',
      });
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [handleSync]);

  // Background refresh for selected date when switching dates (merge-only, never wipes local records)
  useEffect(() => {
    let active = true;
    if (!isOnline) return;
    fetchByDateFromGas(selectedDate).then((fetched) => {
      if (!active || !fetched) return;
      if (fetched.tasks.length === 0 && fetched.submissions.length === 0) return;
      setData((prev) => {
        const next: AppDataState = {
          ...prev,
          tasks: deduplicateTasks([...prev.tasks, ...fetched.tasks]),
          submissions: deduplicateSubmissions([...prev.submissions, ...fetched.submissions]),
        };
        saveLocalState(next);
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [selectedDate, isOnline]);

  const handleSelectStudent = (studentId: string) => {
    setSelectedStudentId(studentId);
    setSavedStudentId(studentId);
  };

  const handleSaveTask = async (task: StudyTask) => {
    const res = await saveTaskWithSync(dataRef.current, task);
    setData(res.nextState);
    if (!res.synced && res.error) {
      setSyncNotice({ type: 'warn', text: res.error });
    }
  };

  const handleCopyTasks = async (clones: StudyTask[]) => {
    let current = dataRef.current;
    for (const clone of clones) {
      const res = await saveTaskWithSync(current, clone);
      current = res.nextState;
    }
    setData(current);
  };

  const handleDeleteTask = async (task: StudyTask) => {
    const res = await deleteTaskWithSync(dataRef.current, task);
    setData(res.nextState);
  };

  const handleSaveStudents = async (students: Student[], className: string) => {
    const res = await saveStudentsWithSync(dataRef.current, students, className);
    setData(res.nextState);
    if (!res.synced && res.error) {
      setSyncNotice({ type: 'warn', text: res.error });
    } else {
      setSyncNotice({ type: 'info', text: 'Đã lưu danh sách 44 học sinh lên Google Sheets.' });
      window.setTimeout(() => setSyncNotice(null), 4000);
    }
  };

  const handleSubmitWork = async (
    submission: Omit<Submission, 'syncStatus'>,
    media?: EncodedMedia | null,
  ) => {
    const res = await submitWorkWithSync(dataRef.current, submission, media);
    setData(res.nextState);
    if (!res.synced && res.error) {
      setSyncNotice({ type: 'warn', text: res.error });
    }
    return { synced: res.synced, error: res.error };
  };

  const handleRequestTeacherMode = () => {
    if (teacherUnlocked) {
      setMode('teacher');
    } else {
      setPinModalOpen(true);
    }
  };

  const handleLockTeacherMode = () => {
    setTeacherUnlocked(false);
    setMode('student');
    setTaskModalState({ open: false, editingTask: null });
    setCopyModalOpen(false);
    setStudentsModalOpen(false);
    setDataSettingsOpen(false);
  };

  const handleClearBeforeDate = async (cutoffDate: string, includeTasks: boolean) => {
    const res = await clearSubmissionsBeforeDate(dataRef.current, cutoffDate, includeTasks);
    setData(res.nextState);
    return {
      removedSubmissions: res.removedSubmissions,
      removedTasks: res.removedTasks,
    };
  };

  const pendingCount = data.pendingQueue.length;
  const isTeacherActive = mode === 'teacher' && teacherUnlocked;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean 3-zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <a
            href="#top"
            onClick={(e) => e.preventDefault()}
            className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Sổ Tay Ôn Bài
          </a>

          {teacherUnlocked ? (
            <nav
              aria-label="Chuyển chế độ"
              className="flex items-center gap-1 rounded-xl bg-slate-100 p-1"
            >
              <button
                type="button"
                onClick={() => setMode('student')}
                className={`rounded-lg px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  !isTeacherActive
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Học sinh
              </button>
              <button
                type="button"
                onClick={() => setMode('teacher')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isTeacherActive
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Unlock className="h-3.5 w-3.5" />
                Giáo viên chủ nhiệm
              </button>
            </nav>
          ) : (
            <span className="hidden sm:inline text-xs font-medium text-slate-500">
              Cổng ôn bài lớp 44 học sinh
            </span>
          )}

          <div className="flex items-center gap-2 shrink-0">
            {!teacherUnlocked ? (
              <button
                type="button"
                onClick={handleRequestTeacherMode}
                title="Đăng nhập phân hệ Giáo viên chủ nhiệm"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5 text-slate-500" />
                <span>Giáo viên</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleLockTeacherMode}
                title="Khóa / Thoát chế độ giáo viên"
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Khóa GV</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSync(false)}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Đồng bộ</span>
              {pendingCount > 0 && (
                <span className="font-mono text-amber-700 tabular-nums">({pendingCount})</span>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 sm:py-6 space-y-5">
        {/* Network / Pending Sync Notification */}
        {(syncNotice || !isOnline || pendingCount > 0) && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs sm:text-sm ${
              !isOnline || syncNotice?.type === 'warn' || pendingCount > 0
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-blue-200 bg-blue-50 text-blue-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {isOnline ? (
                <Wifi className="h-4 w-4 shrink-0" />
              ) : (
                <CloudOff className="h-4 w-4 shrink-0" />
              )}
              <span>
                {syncNotice?.text ||
                  (!isOnline
                    ? 'Đang ngoại tuyến — dữ liệu lưu tạm trên máy.'
                    : `Có ${pendingCount} mục đang chờ đồng bộ lên Google Sheets / Drive.`)}
              </span>
            </div>
            <div className="flex items-center gap-3">
              {data.lastSyncedAt && (
                <span className="text-xs opacity-75 tabular-nums">
                  Cập nhật gần nhất: {formatTimeShort(data.lastSyncedAt)}
                </span>
              )}
              {syncNotice && (
                <button
                  type="button"
                  onClick={() => setSyncNotice(null)}
                  className="text-xs font-semibold underline"
                >
                  Ẩn
                </button>
              )}
            </div>
          </div>
        )}

        {!isTeacherActive ? (
          <StudentView
            students={data.students}
            selectedStudentId={selectedStudentId}
            onSelectStudent={handleSelectStudent}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            tasks={data.tasks}
            submissions={data.submissions}
            onSubmitWork={handleSubmitWork}
          />
        ) : (
          <TeacherView
            className={data.className}
            students={data.students}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            tasks={data.tasks}
            submissions={data.submissions}
            syncing={syncing}
            onSyncNow={() => handleSync(false)}
            onOpenAddTask={() => setTaskModalState({ open: true, editingTask: null })}
            onOpenEditTask={(task) => setTaskModalState({ open: true, editingTask: task })}
            onDeleteTask={handleDeleteTask}
            onOpenCopyTasks={() => setCopyModalOpen(true)}
            onOpenStudentsModal={() => setStudentsModalOpen(true)}
            onOpenDataSettings={() => setDataSettingsOpen(true)}
            onLockTeacherMode={handleLockTeacherMode}
          />
        )}
      </main>

      {/* Teacher PIN Gate Modal */}
      {pinModalOpen && (
        <TeacherPinModal
          onSuccess={() => {
            setPinModalOpen(false);
            setTeacherUnlocked(true);
            setMode('teacher');
          }}
          onCancel={() => setPinModalOpen(false)}
        />
      )}

      {/* Teacher Management Modals (only mounted when Teacher mode is unlocked) */}
      {isTeacherActive && taskModalState.open && (
        <TaskModal
          date={selectedDate}
          initialTask={taskModalState.editingTask}
          onClose={() => setTaskModalState({ open: false, editingTask: null })}
          onSave={handleSaveTask}
        />
      )}

      {isTeacherActive && copyModalOpen && (
        <CopyTasksModal
          targetDate={selectedDate}
          allTasks={data.tasks}
          onClose={() => setCopyModalOpen(false)}
          onCopy={handleCopyTasks}
        />
      )}

      {isTeacherActive && studentsModalOpen && (
        <StudentsModal
          className={data.className}
          students={data.students}
          onClose={() => setStudentsModalOpen(false)}
          onSave={handleSaveStudents}
        />
      )}

      {isTeacherActive && dataSettingsOpen && (
        <DataSettingsModal
          tasks={data.tasks}
          submissions={data.submissions}
          onClose={() => setDataSettingsOpen(false)}
          onClearBeforeDate={handleClearBeforeDate}
        />
      )}
    </div>
  );
}
