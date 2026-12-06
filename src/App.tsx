import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardCheck, CloudOff, Lock, RefreshCw, Unlock, Wifi } from 'lucide-react';
import { ClassOfficerView } from './components/ClassOfficerView';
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
  deduplicateClassLogs,
  deduplicateSubmissions,
  deduplicateTasks,
  deleteClassLogWithSync,
  deleteTaskWithSync,
  dismissDuplicateAlertsWithSync,
  fetchByDateFromGas,
  filterTasksByDeleted,
  getSavedStudentId,
  loadLocalState,
  normalizeDismissedAlertIds,
  normalizeTaskId,
  reviewSubmissionWithSync,
  saveClassLogWithSync,
  saveLocalState,
  saveStudentsWithSync,
  saveTaskWithSync,
  setSavedStudentId,
  submitWorkWithSync,
  syncWithGoogleAppsScript,
} from './services/gasApi';
import {
  AppDataState,
  AppMode,
  ClassLessonLog,
  Student,
  StudyTask,
  Submission,
  SubmissionReviewStatus,
} from './types';
import { EncodedMedia } from './utils/media';
import { formatTimeShort } from './utils/vietnamese';

export default function App() {
  const [mode, setMode] = useState<AppMode>('student');
  const [teacherUnlocked, setTeacherUnlocked] = useState<boolean>(false);
  const [officerUnlocked, setOfficerUnlocked] = useState<boolean>(false);
  const [pinModalState, setPinModalState] = useState<{
    open: boolean;
    role: 'teacher' | 'class_officer';
  }>({ open: false, role: 'teacher' });
  const [data, setData] = useState<AppDataState>(() => loadLocalState());
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIsoDate());
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => getSavedStudentId());

  const [syncing, setSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  );
  const [syncNotice, setSyncNotice] = useState<{ type: 'info' | 'warn'; text: string } | null>(null);

  // Teacher modals
  const [taskModalState, setTaskModalState] = useState<{
    open: boolean;
    editingTask: StudyTask | null;
    initialSubject?: string;
  }>({ open: false, editingTask: null });
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [studentsModalOpen, setStudentsModalOpen] = useState(false);
  const [dataSettingsOpen, setDataSettingsOpen] = useState(false);

  const dataRef = useRef(data);
  dataRef.current = data;

  const commitData = useCallback((nextState: AppDataState) => {
    dataRef.current = nextState;
    setData(nextState);
  }, []);

  const handleSync = useCallback(
    async (silent = false) => {
      setSyncing(true);
      try {
        const { nextState, result } = await syncWithGoogleAppsScript(() => dataRef.current);
        commitData(nextState);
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
    },
    [commitData],
  );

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

  // Background refresh for selected date when switching dates (respects deletedTaskIds, never wipes submissions)
  useEffect(() => {
    let active = true;
    if (!isOnline) return;
    fetchByDateFromGas(selectedDate).then((fetched) => {
      if (!active || !fetched) return;
      setData((prev) => {
        const pendingSaveIdsLower = new Set(
          prev.pendingQueue
            .filter((q) => q.action === 'saveTask')
            .map((q) => normalizeTaskId(q.dedupeKey).toLowerCase())
            .filter(Boolean),
        );
        const pendingDeleteIdsLower = new Set(
          prev.pendingQueue
            .filter((q) => q.action === 'deleteTask')
            .map((q) => normalizeTaskId(q.dedupeKey).toLowerCase())
            .filter(Boolean),
        );

        const combinedDeletedIds = Array.from(
          new Set([
            ...(prev.deletedTaskIds || []),
            ...(fetched.deletedTaskIds || []),
            ...Array.from(pendingDeleteIdsLower),
          ]),
        ).filter((id) => !pendingSaveIdsLower.has(normalizeTaskId(id).toLowerCase()));

        const pendingDateTasks = prev.tasks.filter(
          (t) =>
            t.date === selectedDate &&
            pendingSaveIdsLower.has(normalizeTaskId(t.taskId).toLowerCase()),
        );
        const otherDateTasks = prev.tasks.filter((t) => t.date !== selectedDate);

        // If we have synced before or server returned tasks for selectedDate, trust server tasks for this date
        const shouldReplaceDateTasks = prev.lastSyncedAt !== null || fetched.tasks.length > 0;
        const nextTasks = filterTasksByDeleted(
          deduplicateTasks(
            shouldReplaceDateTasks
              ? [...otherDateTasks, ...fetched.tasks, ...pendingDateTasks]
              : [...prev.tasks, ...fetched.tasks],
          ),
          combinedDeletedIds,
        );

        const next: AppDataState = {
          ...prev,
          tasks: nextTasks,
          deletedTaskIds: combinedDeletedIds,
          dismissedAlertIds: normalizeDismissedAlertIds([
            ...(prev.dismissedAlertIds || []),
            ...(fetched.dismissedAlertIds || []),
          ]),
          submissions: deduplicateSubmissions([...prev.submissions, ...fetched.submissions]),
          classLogs: deduplicateClassLogs([...(prev.classLogs || []), ...fetched.classLogs]),
        };
        dataRef.current = next;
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

  const handleSaveTask = async (
    task: StudyTask,
  ): Promise<{ synced: boolean; error?: string }> => {
    const res = await saveTaskWithSync(dataRef.current, task);
    commitData(res.nextState);
    if (res.synced) {
      setSyncNotice({
        type: 'info',
        text: `Đã lưu nhiệm vụ "${task.subject} — ${task.lessonTitle}" lên Google Sheets.`,
      });
      window.setTimeout(() => setSyncNotice(null), 4000);
    } else if (res.error) {
      setSyncNotice({
        type: 'warn',
        text: `Chưa lưu được lên Google Sheets (đã giữ nháp trên máy): ${res.error}`,
      });
    }
    return { synced: res.synced, error: res.error };
  };

  const handleCopyTasks = async (clones: StudyTask[]) => {
    let current = dataRef.current;
    let failedCount = 0;
    let lastError = '';
    for (const clone of clones) {
      const res = await saveTaskWithSync(current, clone);
      current = res.nextState;
      if (!res.synced) {
        failedCount++;
        if (res.error) lastError = res.error;
      }
    }
    commitData(current);
    if (failedCount === 0) {
      setSyncNotice({
        type: 'info',
        text: `Đã sao chép và lưu ${clones.length} nhiệm vụ lên Google Sheets.`,
      });
      window.setTimeout(() => setSyncNotice(null), 4000);
    } else {
      setSyncNotice({
        type: 'warn',
        text: `Đã tạo ${clones.length} nhiệm vụ trên máy, còn ${failedCount} nhiệm vụ chưa đồng bộ (${lastError || 'lỗi kết nối'}).`,
      });
    }
  };

  const handleDeleteTask = async (
    task: StudyTask,
  ): Promise<{ synced: boolean; error?: string }> => {
    const res = await deleteTaskWithSync(dataRef.current, task);
    commitData(res.nextState);
    if (res.synced) {
      setSyncNotice({
        type: 'info',
        text: `Đã xóa nhiệm vụ "${task.subject} — ${task.lessonTitle}" khỏi Google Sheets.`,
      });
      window.setTimeout(() => setSyncNotice(null), 4000);
    } else {
      setSyncNotice({
        type: 'warn',
        text: `Đã xóa trên máy, chưa xóa được trên Google Sheets (${res.error || 'lỗi kết nối'}). Hệ thống sẽ tự đồng bộ xóa khi có mạng.`,
      });
    }
    return { synced: res.synced, error: res.error };
  };

  const handleSaveStudents = async (
    students: Student[],
    className: string,
  ): Promise<{ synced: boolean; error?: string }> => {
    const res = await saveStudentsWithSync(dataRef.current, students, className);
    commitData(res.nextState);
    if (!res.synced) {
      setSyncNotice({
        type: 'warn',
        text: `Chưa lưu được danh sách học sinh lên Google Sheets (đã giữ bản nháp trên máy): ${res.error || 'Lỗi kết nối'}`,
      });
    } else {
      setSyncNotice({
        type: 'info',
        text: `Đã lưu danh sách ${res.nextState.students.length} học sinh lên Google Sheets (sheet DanhSach44HS).`,
      });
      window.setTimeout(() => setSyncNotice(null), 4500);
    }
    return { synced: res.synced, error: res.error };
  };

  const handleSubmitWork = async (
    submission: Omit<Submission, 'syncStatus'>,
    media?: EncodedMedia | null,
  ) => {
    const res = await submitWorkWithSync(dataRef.current, submission, media);
    commitData(res.nextState);
    if (!res.synced && res.error) {
      setSyncNotice({ type: 'warn', text: res.error });
    }
    return { synced: res.synced, error: res.error };
  };

  const handleSaveClassLog = async (log: ClassLessonLog) => {
    const res = await saveClassLogWithSync(dataRef.current, log);
    commitData(res.nextState);
    if (!res.synced && res.error) {
      setSyncNotice({ type: 'warn', text: res.error });
    }
    return { synced: res.synced, error: res.error };
  };

  const handleDeleteClassLog = async (log: ClassLessonLog) => {
    const res = await deleteClassLogWithSync(dataRef.current, log);
    commitData(res.nextState);
    if (!res.synced && res.error) {
      setSyncNotice({ type: 'warn', text: res.error });
    }
  };

  const handleReviewSubmission = async (params: {
    submissionId: string;
    reviewStatus: SubmissionReviewStatus;
    reviewNote: string;
    reviewedBy: string;
  }) => {
    const res = await reviewSubmissionWithSync(dataRef.current, params);
    commitData(res.nextState);
    if (!res.synced && res.error) {
      setSyncNotice({ type: 'warn', text: res.error });
    }
    return { synced: res.synced, error: res.error };
  };

  const handleDismissDuplicateAlerts = async (alertIds: string[]) => {
    const res = await dismissDuplicateAlertsWithSync(dataRef.current, alertIds);
    commitData(res.nextState);
    if (res.synced) {
      setSyncNotice({
        type: 'info',
        text: `Đã xóa vĩnh viễn ${alertIds.length} cảnh báo trùng lặp (đã đồng bộ lên Google Sheets, bài làm gốc của học sinh vẫn giữ nguyên).`,
      });
      window.setTimeout(() => setSyncNotice(null), 4000);
    } else if (res.error) {
      setSyncNotice({
        type: 'warn',
        text: `Đã ẩn ${alertIds.length} cảnh báo trên máy và xếp hàng đồng bộ khi có mạng (${res.error}).`,
      });
    }
    return { synced: res.synced, error: res.error };
  };

  const handleRequestTeacherMode = () => {
    if (teacherUnlocked) {
      setMode('teacher');
    } else {
      setPinModalState({ open: true, role: 'teacher' });
    }
  };

  const handleRequestOfficerMode = () => {
    if (officerUnlocked || teacherUnlocked) {
      setMode('class_officer');
    } else {
      setPinModalState({ open: true, role: 'class_officer' });
    }
  };

  const handleLockTeacherMode = () => {
    setTeacherUnlocked(false);
    setMode(officerUnlocked ? 'class_officer' : 'student');
    setTaskModalState({ open: false, editingTask: null });
    setCopyModalOpen(false);
    setStudentsModalOpen(false);
    setDataSettingsOpen(false);
  };

  const handleLockOfficerMode = () => {
    setOfficerUnlocked(false);
    if (mode === 'class_officer') {
      setMode(teacherUnlocked ? 'teacher' : 'student');
    }
  };

  const handleClearBeforeDate = async (cutoffDate: string, includeTasks: boolean) => {
    const res = await clearSubmissionsBeforeDate(dataRef.current, cutoffDate, includeTasks);
    commitData(res.nextState);
    return {
      removedSubmissions: res.removedSubmissions,
      removedTasks: res.removedTasks,
    };
  };

  const pendingCount = data.pendingQueue.length;
  const isTeacherActive = mode === 'teacher' && teacherUnlocked;
  const isOfficerActive = mode === 'class_officer' && (officerUnlocked || teacherUnlocked);
  const hasAnyElevatedUnlock = teacherUnlocked || officerUnlocked;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean 3-zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a
            href="#top"
            onClick={(e) => e.preventDefault()}
            className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Sổ Tay Ôn Bài
          </a>

          {hasAnyElevatedUnlock ? (
            <nav
              aria-label="Chuyển chế độ"
              className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 overflow-x-auto"
            >
              <button
                type="button"
                onClick={() => setMode('student')}
                className={`rounded-lg px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  !isTeacherActive && !isOfficerActive
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Học sinh
              </button>
              <button
                type="button"
                onClick={handleRequestOfficerMode}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isOfficerActive
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                Cán bộ lớp
              </button>
              {teacherUnlocked && (
                <button
                  type="button"
                  onClick={() => setMode('teacher')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isTeacherActive
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Unlock className="h-3.5 w-3.5" />
                  Giáo viên
                </button>
              )}
            </nav>
          ) : (
            <span className="hidden md:inline text-xs font-medium text-slate-500">
              Cổng ôn bài lớp 44 học sinh
            </span>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!officerUnlocked && !teacherUnlocked && (
              <button
                type="button"
                onClick={handleRequestOfficerMode}
                title="Đăng nhập Cán bộ lớp để ghi nội dung đã học"
                className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="h-3.5 w-3.5 text-teal-700" />
                <span>Cán bộ lớp</span>
              </button>
            )}

            {!teacherUnlocked ? (
              <button
                type="button"
                onClick={handleRequestTeacherMode}
                title="Đăng nhập phân hệ Giáo viên chủ nhiệm"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5 text-slate-500" />
                <span>Giáo viên</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleLockTeacherMode}
                title="Khóa / Thoát chế độ giáo viên"
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Khóa GV</span>
              </button>
            )}

            {officerUnlocked && !teacherUnlocked && (
              <button
                type="button"
                onClick={handleLockOfficerMode}
                title="Khóa / Thoát chế độ Cán bộ lớp"
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Khóa CB</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleSync(false)}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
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

        {isTeacherActive ? (
          <TeacherView
            className={data.className}
            students={data.students}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            tasks={data.tasks}
            submissions={data.submissions}
            classLogs={data.classLogs || []}
            syncing={syncing}
            onSyncNow={() => handleSync(false)}
            onOpenAddTask={(preselectedSubject) =>
              setTaskModalState({
                open: true,
                editingTask: null,
                initialSubject: preselectedSubject,
              })
            }
            onOpenEditTask={(task) => setTaskModalState({ open: true, editingTask: task })}
            onDeleteTask={handleDeleteTask}
            onOpenCopyTasks={() => setCopyModalOpen(true)}
            onOpenStudentsModal={() => setStudentsModalOpen(true)}
            onOpenDataSettings={() => setDataSettingsOpen(true)}
            onLockTeacherMode={handleLockTeacherMode}
            onReviewSubmission={handleReviewSubmission}
            dismissedAlertIds={data.dismissedAlertIds || []}
            onDismissDuplicateAlerts={handleDismissDuplicateAlerts}
          />
        ) : isOfficerActive ? (
          <ClassOfficerView
            className={data.className}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            classLogs={data.classLogs || []}
            students={data.students}
            tasks={data.tasks}
            submissions={data.submissions}
            syncing={syncing}
            onSyncNow={() => handleSync(false)}
            onSaveClassLog={handleSaveClassLog}
            onDeleteClassLog={handleDeleteClassLog}
            onReviewSubmission={handleReviewSubmission}
            onLockOfficerMode={handleLockOfficerMode}
            showLockButton={!teacherUnlocked}
          />
        ) : (
          <StudentView
            students={data.students}
            selectedStudentId={selectedStudentId}
            onSelectStudent={handleSelectStudent}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            tasks={data.tasks}
            submissions={data.submissions}
            classLogs={data.classLogs || []}
            onSubmitWork={handleSubmitWork}
          />
        )}
      </main>

      {/* Role PIN Gate Modal (Teacher or Class Officer) */}
      {pinModalState.open && (
        <TeacherPinModal
          role={pinModalState.role}
          onSuccess={() => {
            const targetRole = pinModalState.role;
            setPinModalState({ open: false, role: targetRole });
            if (targetRole === 'class_officer') {
              setOfficerUnlocked(true);
              setMode('class_officer');
            } else {
              setTeacherUnlocked(true);
              setMode('teacher');
            }
          }}
          onCancel={() => setPinModalState((prev) => ({ ...prev, open: false }))}
        />
      )}

      {/* Teacher Management Modals (only mounted when Teacher mode is unlocked) */}
      {isTeacherActive && taskModalState.open && (
        <TaskModal
          date={selectedDate}
          initialTask={taskModalState.editingTask}
          initialSubject={taskModalState.initialSubject}
          classLogs={data.classLogs || []}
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
