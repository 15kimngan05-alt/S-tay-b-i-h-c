import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileAudio,
  GitBranch,
  Image as ImageIcon,
  Lightbulb,
  Link2,
  NotebookPen,
  Paperclip,
  Send,
  ShieldCheck,
  Upload,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import { generateSuggestedMindmap } from '../data/defaultStudents';
import {
  AttachmentFile,
  ClassLessonLog,
  MindmapBranch,
  Student,
  StudyTask,
  Submission,
  SubmissionType,
} from '../types';
import {
  detectAttachmentKind,
  EncodedMedia,
  prepareFileForUpload,
  prepareImageForUpload,
  saveLocalMediaBlob,
} from '../utils/media';
import {
  cleanMindmapBranches,
  getSubmissionMindmapBranches,
  serializeMindmapBranchesToJson,
} from '../utils/mindmap';
import {
  doesSubmissionBelongToStudent,
  formatDateVi,
  formatTimeShort,
  normalizeSubjectKey,
} from '../utils/vietnamese';
import { AttachmentPreviewList, resolveSubmissionAttachments } from './AttachmentPreviewList';
import { AudioRecorder } from './AudioRecorder';
import { MediaPreview } from './MediaPreview';
import { MindmapEditor, MindmapEditorHandle } from './MindmapEditor';
import { MindmapViewer } from './MindmapViewer';
import { MultiFileDropzone } from './MultiFileDropzone';

interface StudentViewProps {
  students: Student[];
  selectedStudentId: string;
  onSelectStudent: (studentId: string) => void;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  tasks: StudyTask[];
  submissions: Submission[];
  classLogs?: ClassLessonLog[];
  onSubmitWork: (
    submission: Omit<Submission, 'syncStatus'>,
    media?: EncodedMedia | null,
  ) => Promise<{ synced: boolean; error?: string }>;
}

const TYPE_OPTIONS: { id: SubmissionType; label: string; icon: React.ReactNode }[] = [
  { id: 'mindmap', label: 'Sơ đồ nhánh', icon: <GitBranch className="h-4 w-4" /> },
  { id: 'file', label: 'Tệp bài làm', icon: <Paperclip className="h-4 w-4" /> },
  { id: 'image', label: 'Hình ảnh', icon: <ImageIcon className="h-4 w-4" /> },
  { id: 'audio', label: 'Âm thanh', icon: <FileAudio className="h-4 w-4" /> },
  { id: 'video', label: 'Video', icon: <Video className="h-4 w-4" /> },
];

export const StudentView: React.FC<StudentViewProps> = ({
  students,
  selectedStudentId,
  onSelectStudent,
  selectedDate,
  onSelectDate,
  tasks,
  submissions,
  classLogs = [],
  onSubmitWork,
}) => {
  const activeStudent = useMemo(
    () =>
      students.find((s) => s.id === selectedStudentId || s.studentCode === selectedStudentId) ||
      students[0],
    [students, selectedStudentId],
  );

  const dayTasks = useMemo(
    () => tasks.filter((t) => t.date === selectedDate),
    [tasks, selectedDate],
  );

  const studentDaySubsList = useMemo(() => {
    if (!activeStudent) return [];
    return submissions.filter(
      (sub) => sub.date === selectedDate && doesSubmissionBelongToStudent(sub, activeStudent),
    );
  }, [submissions, selectedDate, activeStudent]);

  const studentDaySubmissions = useMemo(() => {
    const map = new Map<string, Submission>();
    for (const sub of studentDaySubsList) {
      const key = normalizeSubjectKey(sub.subject);
      if (!map.has(key)) {
        map.set(key, sub);
      }
    }
    return map;
  }, [studentDaySubsList]);

  const extraStudentSubs = useMemo(() => {
    const taskSubjectKeys = new Set(dayTasks.map((t) => normalizeSubjectKey(t.subject)));
    return studentDaySubsList.filter((s) => !taskSubjectKeys.has(normalizeSubjectKey(s.subject)));
  }, [studentDaySubsList, dayTasks]);

  const recentAvailableDates = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) {
      if (t.date) set.add(t.date);
    }
    for (const s of submissions) {
      if (s.date && activeStudent && doesSubmissionBelongToStudent(s, activeStudent)) {
        set.add(s.date);
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a)).slice(0, 5);
  }, [tasks, submissions, activeStudent]);

  const completedCount = useMemo(() => {
    let count = 0;
    for (const t of dayTasks) {
      if (studentDaySubmissions.has(normalizeSubjectKey(t.subject))) count++;
    }
    return count;
  }, [dayTasks, studentDaySubmissions]);

  const [openSuggestionTaskId, setOpenSuggestionTaskId] = useState<string | null>(null);
  const [activeSubmitTask, setActiveSubmitTask] = useState<StudyTask | null>(null);

  // Submission form state
  const [subType, setSubType] = useState<SubmissionType>('mindmap');
  const [branches, setBranches] = useState<MindmapBranch[]>([]);
  const [keywords, setKeywords] = useState('');
  const [attachments, setAttachments] = useState<AttachmentFile[]>([]);
  const [imageMedia, setImageMedia] = useState<EncodedMedia | null>(null);
  const [audioMedia, setAudioMedia] = useState<EncodedMedia | null>(null);
  const [audioDuration, setAudioDuration] = useState(0);
  const [videoMode, setVideoMode] = useState<'file' | 'link'>('file');
  const [videoMedia, setVideoMedia] = useState<EncodedMedia | null>(null);
  const [videoLink, setVideoLink] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const mindmapEditorRef = useRef<MindmapEditorHandle>(null);

  const findRelevantClassLog = (subject: string): ClassLessonLog | undefined => {
    const subjKey = normalizeSubjectKey(subject);
    const sameDay = classLogs.find(
      (l) => l.date === selectedDate && normalizeSubjectKey(l.subject) === subjKey,
    );
    if (sameDay && (sameDay.note || (sameDay.attachments && sameDay.attachments.length > 0))) {
      return sameDay;
    }
    return classLogs
      .filter(
        (l) =>
          normalizeSubjectKey(l.subject) === subjKey &&
          l.date <= selectedDate &&
          (l.note || (l.attachments && l.attachments.length > 0)),
      )
      .sort((a, b) => b.date.localeCompare(a.date))[0];
  };

  const getEffectiveSuggestion = (task: StudyTask): MindmapBranch[] => {
    if (task.suggestedMindmap && task.suggestedMindmap.length > 0) {
      return task.suggestedMindmap;
    }
    return generateSuggestedMindmap(task.subject, task.lessonTitle, task.focusContent);
  };

  const openSubmitModal = (task: StudyTask, presetBranches?: MindmapBranch[], presetType?: SubmissionType) => {
    const existing = studentDaySubmissions.get(normalizeSubjectKey(task.subject));
    const existingBranches = getSubmissionMindmapBranches(existing);
    setActiveSubmitTask(task);
    setFormError(null);

    if (presetBranches) {
      setSubType('mindmap');
      setBranches(presetBranches.map((b, i) => ({ ...b, id: `sb_${Date.now()}_${i}` })));
      setKeywords(existing?.keywords || '');
      setAttachments(resolveSubmissionAttachments(existing));
    } else if (existing) {
      setSubType(presetType || existing.type || 'file');
      setBranches(
        existingBranches.length > 0
          ? existingBranches
          : [{ id: 'sb_1', title: '1. Ý chính', keywords: [] }],
      );
      setKeywords(existing.keywords || '');
      setAttachments(resolveSubmissionAttachments(existing));
      setVideoLink(existing.videoLink || '');
      setVideoMode(existing.videoLink ? 'link' : 'file');
    } else {
      setSubType(presetType || 'file');
      setBranches([
        { id: 'sb_1', title: '1. Nhánh chính 1', keywords: [] },
        { id: 'sb_2', title: '2. Nhánh chính 2', keywords: [] },
      ]);
      setKeywords('');
      setAttachments([]);
      setVideoLink('');
      setVideoMode('file');
    }

    setImageMedia(null);
    setAudioMedia(null);
    setAudioDuration(0);
    setVideoMedia(null);
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setFormError('Ảnh quá lớn (trên 25MB). Vui lòng chọn ảnh nhẹ hơn.');
      return;
    }
    const prepared = await prepareImageForUpload(file);
    setImageMedia(prepared);
  };

  const handleVideoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setFormError(
        'Video vượt quá 25MB để tải trực tiếp lên Drive. Em hãy quay video ngắn hơn hoặc dán liên kết Google Drive / YouTube.',
      );
      return;
    }
    const prepared = await prepareFileForUpload(file, file.name);
    setVideoMedia(prepared);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubmitTask || !activeStudent) return;
    setFormError(null);

    let mediaToSend: EncodedMedia | null = null;
    let cleanedBranches: MindmapBranch[] = [];
    const trimmedKeywords = keywords.trim();
    const stagedAttachments: AttachmentFile[] = [...attachments];

    if (subType === 'mindmap') {
      // Flush any typed-but-unsubmitted keyword inputs directly from the editor ref right at submit time
      const latestBranches = mindmapEditorRef.current?.commitPendingKeywords() ?? branches;
      cleanedBranches = cleanMindmapBranches(latestBranches);

      if (cleanedBranches.length === 0 && !trimmedKeywords && stagedAttachments.length === 0) {
        setFormError('Em hãy nhập ít nhất 1 nhánh sơ đồ, từ khóa trọng tâm hoặc đính kèm tệp trước khi nộp.');
        return;
      }

      // If student typed notes only in the bottom keywords textarea without any branch, preserve them as a valid mindmap branch
      if (cleanedBranches.length === 0 && trimmedKeywords) {
        const kwItems = trimmedKeywords
          .split(/[;\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        cleanedBranches = [
          {
            id: `sb_summary_${Date.now()}`,
            title: activeSubmitTask.lessonTitle || 'Nội dung tóm tắt',
            keywords: kwItems.length > 0 ? kwItems : [trimmedKeywords],
          },
        ];
      }
    } else if (subType === 'file') {
      if (stagedAttachments.length === 0) {
        setFormError(
          'Em hãy chọn ít nhất 1 tệp bài làm (Word, PowerPoint, Excel, PDF, hình ảnh, âm thanh...) trước khi nộp.',
        );
        return;
      }
    } else if (subType === 'image') {
      if (!imageMedia && stagedAttachments.length === 0) {
        setFormError('Em hãy chọn hoặc chụp ảnh sơ đồ tư duy vẽ tay trước khi nộp.');
        return;
      }
      const hasOnlyImages =
        Boolean(imageMedia) ||
        stagedAttachments.every((att) => detectAttachmentKind(att.mimeType, att.fileName) === 'image');
      if (hasOnlyImages && !trimmedKeywords) {
        setFormError('Em hãy nhập ngắn gọn "Các ý / từ khóa chính" trong ảnh để giáo viên đối chiếu.');
        return;
      }
      mediaToSend = imageMedia;
    } else if (subType === 'audio') {
      if (!audioMedia && stagedAttachments.length === 0) {
        setFormError('Em hãy ghi âm trực tiếp hoặc chọn tệp âm thanh trước khi nộp.');
        return;
      }
      mediaToSend = audioMedia;
    } else if (subType === 'video') {
      if (videoMode === 'file') {
        if (!videoMedia && stagedAttachments.length === 0) {
          setFormError('Em hãy chọn tệp video ngắn hoặc chuyển sang dán liên kết video.');
          return;
        }
        mediaToSend = videoMedia;
      } else {
        if (!videoLink.trim()) {
          setFormError('Em hãy dán đường dẫn video (Google Drive, YouTube...).');
          return;
        }
      }
    }

    const mindmapJson = serializeMindmapBranchesToJson(cleanedBranches);

    setSubmitting(true);
    try {
      const submissionId = `sub_${selectedDate}_${activeStudent.id}_${activeSubmitTask.taskId}_${Date.now().toString(36)}`;

      // If a single media was picked/recorded alongside existing attachments, stage it into attachments too
      if (mediaToSend) {
        const mediaAttId = `att_main_${submissionId}`;
        const localKey = `att_blob_${mediaAttId}`;
        await saveLocalMediaBlob(localKey, mediaToSend);
        stagedAttachments.unshift({
          fileId: mediaAttId,
          fileName: mediaToSend.fileName || `bai_lam_${Date.now()}`,
          mimeType: mediaToSend.mimeType || 'application/octet-stream',
          fileSize: mediaToSend.fileSize || 0,
          localPreviewKey: localKey,
          fileHash: mediaToSend.fileHash,
          mediaHash: mediaToSend.mediaHash,
          imageFingerprint: mediaToSend.imageFingerprint,
          uploadedAt: new Date().toISOString(),
        });
      }

      const primaryAtt = stagedAttachments[0];
      const res = await onSubmitWork(
        {
          submissionId,
          taskId: activeSubmitTask.taskId,
          date: selectedDate,
          subject: activeSubmitTask.subject,
          studentId: activeStudent.id,
          studentCode: activeStudent.studentCode || activeStudent.id,
          studentName: activeStudent.studentName || activeStudent.name,
          type: subType,
          mindmapBranches: cleanedBranches,
          mindmapJson,
          keywords: trimmedKeywords,
          attachments: stagedAttachments.length > 0 ? stagedAttachments : undefined,
          fileName: mediaToSend?.fileName || primaryAtt?.fileName,
          mimeType: mediaToSend?.mimeType || primaryAtt?.mimeType,
          fileSize: mediaToSend?.fileSize ?? primaryAtt?.fileSize,
          fileHash: mediaToSend?.fileHash ?? primaryAtt?.fileHash,
          mediaHash: mediaToSend?.mediaHash ?? primaryAtt?.mediaHash,
          imageFingerprint: mediaToSend?.imageFingerprint ?? primaryAtt?.imageFingerprint,
          videoLink: subType === 'video' && videoMode === 'link' ? videoLink.trim() : undefined,
          mediaUrl:
            subType === 'video' && videoMode === 'link' ? videoLink.trim() : primaryAtt?.url,
          durationSec: subType === 'audio' ? audioDuration : undefined,
          submittedAt: new Date().toISOString(),
          reviewStatus: 'unreviewed',
          reviewNote: '',
        },
        stagedAttachments.length === 0 ? mediaToSend : null,
      );

      setActiveSubmitTask(null);
      setToastMsg(
        res.synced
          ? `Đã nộp bài môn ${activeSubmitTask.subject} (${stagedAttachments.length > 0 ? `${stagedAttachments.length} tệp` : 'đã lưu'}) lên Google Sheets / Drive.`
          : `Đã lưu bài môn ${activeSubmitTask.subject} trên máy${res.error ? ` (${res.error})` : ''} và sẽ tự động đồng bộ khi kết nối ổn định.`,
      );
      window.setTimeout(() => setToastMsg(null), 6000);
    } finally {
      setSubmitting(false);
    }
  };

  const progressPct = dayTasks.length > 0 ? Math.round((completedCount / dayTasks.length) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Student Identity & Date Controls */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="grid gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-5">
            <label
              htmlFor="student-picker"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"
            >
              <UserCheck className="h-3.5 w-3.5 text-blue-700" />
              Học sinh thực hiện (Lớp {students.length} HS)
            </label>
            <select
              id="student-picker"
              value={activeStudent?.id || ''}
              onChange={(e) => onSelectStudent(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {students.map((st) => (
                <option key={st.id} value={st.id}>
                  {String(st.stt).padStart(2, '0')}. {st.name}
                  {st.groupName ? ` (${st.groupName})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="student-date"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"
            >
              <Calendar className="h-3.5 w-3.5 text-blue-700" />
              Ngày ôn bài
            </label>
            <input
              id="student-date"
              type="date"
              value={selectedDate}
              onChange={(e) => onSelectDate(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-slate-600">Tiến độ hôm nay</span>
                <span className="font-mono text-sm font-bold text-blue-700 tabular-nums">
                  {completedCount}/{dayTasks.length} môn
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-blue-700 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span>
            {formatDateVi(selectedDate)} · Đang chọn:{' '}
            <strong className="text-slate-800">{activeStudent?.name}</strong>
          </span>
          <span className="tabular-nums">
            {dayTasks.length > 0
              ? `Đã nộp ${completedCount}/${dayTasks.length} môn (${progressPct}%)`
              : studentDaySubsList.length > 0
                ? `Đã ghi nhận ${studentDaySubsList.length} bài nộp trong ngày này`
                : 'Chưa có môn nào được giao trong ngày này'}
          </span>
        </div>
      </section>

      {toastMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
          <span>{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="text-emerald-700 hover:text-emerald-950"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Daily Tasks List */}
      {dayTasks.length === 0 && extraStudentSubs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <BookOpen className="mx-auto h-9 w-9 text-slate-400" />
          <h3 className="mt-3 text-base font-bold text-slate-900">
            Ngày {formatDateVi(selectedDate)} chưa có bài ôn
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Em có thể đổi ngày khác hoặc đợi giáo viên chủ nhiệm thêm môn cần ôn và bấm Đồng bộ.
          </p>
          {recentAvailableDates.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
              <span className="text-xs text-slate-500">Ngày có bài:</span>
              {recentAvailableDates.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onSelectDate(d)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 tabular-nums"
                >
                  {d.slice(8, 10)}/{d.slice(5, 7)}/{d.slice(0, 4)}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {dayTasks.map((task) => {
            const sub = studentDaySubmissions.get(normalizeSubjectKey(task.subject));
            const isSuggestionOpen = openSuggestionTaskId === task.taskId;
            const suggestionBranches = getEffectiveSuggestion(task);
            const isTeacherProvided = task.suggestedMindmap && task.suggestedMindmap.length > 0;
            const matchingLog = findRelevantClassLog(task.subject);
            const subAttachments = resolveSubmissionAttachments(sub);

            return (
              <article
                key={task.taskId}
                className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 transition-colors space-y-4"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                      <span className="font-bold text-blue-700">{task.subject}</span>
                      {task.deadline && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3.5 w-3.5" /> Hạn {task.deadline}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      {sub ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Đã nộp lúc {formatTimeShort(sub.submittedAt)}
                          {sub.syncStatus === 'pending' ? ' (chờ đồng bộ)' : ''}
                        </span>
                      ) : (
                        <span className="font-semibold text-amber-700">Chưa nộp bài</span>
                      )}
                    </div>

                    <h3 className="text-lg font-bold text-slate-900">{task.lessonTitle}</h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenSuggestionTaskId(isSuggestionOpen ? null : task.taskId)
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Lightbulb className="h-4 w-4 text-amber-600" />
                      Gợi ý sơ đồ tư duy ngắn gọn
                      {isSuggestionOpen ? (
                        <ChevronUp className="h-4 w-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-400" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Hướng dẫn ngắn & Tài liệu đính kèm */}
                {(task.focusContent || (task.attachments && task.attachments.length > 0)) && (
                  <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3.5 space-y-2.5">
                    <p className="text-xs font-bold text-blue-900">
                      Hướng dẫn ngắn &amp; Tài liệu học tập
                    </p>
                    {task.focusContent && (
                      <p className="text-sm leading-relaxed text-slate-700">{task.focusContent}</p>
                    )}
                    {task.attachments && task.attachments.length > 0 && (
                      <AttachmentPreviewList attachments={task.attachments} compact />
                    )}
                  </div>
                )}

                {/* Ghi chú tiến độ & Tài liệu từ lớp (Cán bộ lớp ghi nhận) */}
                {matchingLog && (
                  <div className="rounded-xl border border-teal-100 bg-teal-50/40 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-900">
                        <NotebookPen className="h-3.5 w-3.5 text-teal-700" />
                        Ghi chú tiến độ trên lớp ({formatDateVi(matchingLog.date)})
                      </span>
                      {matchingLog.taughtSection && (
                        <span className="text-xs font-medium text-teal-800">
                          Đã dạy tới: {matchingLog.taughtSection}
                        </span>
                      )}
                    </div>
                    {matchingLog.note && (
                      <p className="text-xs sm:text-sm text-slate-700">{matchingLog.note}</p>
                    )}
                    {matchingLog.attachments && matchingLog.attachments.length > 0 && (
                      <AttachmentPreviewList attachments={matchingLog.attachments} compact />
                    )}
                  </div>
                )}

                {/* Expandable Suggested Mindmap */}
                {isSuggestionOpen && (
                  <div className="border-t border-slate-200 pt-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          Gợi ý sơ đồ tư duy ngắn gọn — {task.subject}
                        </p>
                        <p className="text-xs text-slate-500">
                          {isTeacherProvided
                            ? 'Khung trọng tâm do giáo viên chủ nhiệm biên soạn'
                            : 'Khung sơ đồ gợi ý chuẩn ý theo môn học & bài học'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openSubmitModal(task, suggestionBranches)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                      >
                        <GitBranch className="h-3.5 w-3.5" />
                        Áp dụng khung này để nộp
                      </button>
                    </div>
                    <MindmapViewer
                      centerTitle={`${task.subject}: ${task.lessonTitle}`}
                      branches={suggestionBranches}
                    />
                  </div>
                )}

                {/* Khu vực Nộp bài làm riêng biệt cho từng nội dung */}
                <div
                  className={`rounded-xl border p-3.5 sm:p-4 space-y-3 ${
                    sub?.reviewStatus === 'resubmit_required'
                      ? 'border-rose-200 bg-rose-50/40'
                      : sub
                        ? 'border-emerald-200 bg-emerald-50/30'
                        : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs sm:text-sm font-bold text-slate-900">
                        Khu vực Nộp bài làm
                      </span>
                      {sub ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 tabular-nums">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Đã nộp lúc {formatTimeShort(sub.submittedAt)}
                          {subAttachments.length > 0 ? ` · ${subAttachments.length} tệp` : ''}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                          Chưa nộp bài làm
                        </span>
                      )}
                      {sub?.reviewStatus === 'checked' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          GV/Cán bộ đã kiểm tra
                        </span>
                      )}
                      {sub?.reviewStatus === 'resubmit_required' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">
                          <AlertCircle className="h-3.5 w-3.5" />
                          Cần nộp lại / Bổ sung
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => openSubmitModal(task)}
                      className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                        sub
                          ? 'border border-blue-200 bg-white text-blue-800 hover:bg-blue-50'
                          : 'bg-blue-700 text-white hover:bg-blue-800'
                      }`}
                    >
                      <Send className="h-4 w-4" />
                      {sub ? 'Nộp lại / Thay đổi tệp' : 'Nộp bài làm'}
                    </button>
                  </div>

                  {sub?.reviewNote && (
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                      <strong>Nhận xét kiểm soát ({sub.reviewedBy || 'GV/Cán bộ'}):</strong>{' '}
                      {sub.reviewNote}
                    </div>
                  )}

                  {sub ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-700">
                          Hình thức:{' '}
                          {sub.type === 'mindmap'
                            ? 'Sơ đồ nhánh'
                            : sub.type === 'file'
                              ? `Tệp bài làm (${subAttachments.length || 1} tệp)`
                              : sub.type === 'image'
                                ? 'Hình ảnh vẽ tay'
                                : sub.type === 'audio'
                                  ? 'Tệp âm thanh'
                                  : 'Video'}
                        </span>
                        {sub.keywords && (
                          <span className="text-slate-600">
                            <strong>Từ khóa chính:</strong> {sub.keywords}
                          </span>
                        )}
                      </div>
                      <MediaPreview submission={sub} />
                      {(() => {
                        const subBranches = getSubmissionMindmapBranches(sub);
                        if (subBranches.length === 0) return null;
                        return (
                          <MindmapViewer
                            centerTitle={`${task.subject} — ${activeStudent?.name}`}
                            branches={subBranches}
                            compact
                          />
                        );
                      })()}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Em có thể nộp nhiều tệp bài làm (Word, PowerPoint, Excel, PDF, hình ảnh, âm thanh...) hoặc vẽ sơ đồ nhánh trực tiếp.
                    </p>
                  )}
                </div>
              </article>
            );
          })}

          {extraStudentSubs.length > 0 && (
            <section className="rounded-2xl border border-teal-200 bg-white p-4 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <p className="text-xs font-semibold text-teal-700">Dữ liệu đã ghi nhận trên Google Sheets</p>
                  <h3 className="text-base font-bold text-slate-900">
                    Bài nộp của {activeStudent?.name} ngày {formatDateVi(selectedDate)} ({extraStudentSubs.length} bài)
                  </h3>
                </div>
              </div>
              <div className="space-y-4">
                {extraStudentSubs.map((sub) => (
                  <div
                    key={sub.submissionId}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-blue-700">{sub.subject}</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 tabular-nums">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Đã nộp {sub.submittedAt ? `lúc ${formatTimeShort(sub.submittedAt)}` : ''}
                      </span>
                    </div>
                    <MediaPreview submission={sub} />
                    {sub.keywords && (
                      <p className="text-xs text-slate-700">
                        <strong>Từ khóa chính:</strong> {sub.keywords}
                      </p>
                    )}
                    {(() => {
                      const subBranches = getSubmissionMindmapBranches(sub);
                      if (subBranches.length === 0) return null;
                      return (
                        <MindmapViewer
                          centerTitle={`${sub.subject} — ${activeStudent?.name}`}
                          branches={subBranches}
                          compact
                        />
                      );
                    })()}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Submission Modal */}
      {activeSubmitTask && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 sm:p-4">
          <div className="flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-blue-700">
                  {activeSubmitTask.subject} · {formatDateVi(selectedDate)}
                </p>
                <h2 className="truncate text-lg font-bold text-slate-900">
                  Nộp bài: {activeSubmitTask.lessonTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveSubmitTask(null)}
                aria-label="Đóng"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {/* Format Selector */}
              <div>
                <p className="mb-2 text-xs font-semibold text-slate-600">Chọn hình thức nộp bài</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {TYPE_OPTIONS.map((opt) => {
                    const active = subType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSubType(opt.id);
                          setFormError(null);
                        }}
                        className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {opt.icon}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tab: Multi-File Upload */}
              {subType === 'file' && (
                <MultiFileDropzone
                  items={attachments}
                  onChange={(nextItems) => setAttachments(nextItems)}
                  title="Tải lên nhiều tệp bài làm hoàn thiện"
                  subtitle="Hỗ trợ Word (.doc, .docx), PowerPoint (.ppt, .pptx), Excel (.xls, .xlsx), PDF, âm thanh (.mp3, .m4a, .wav), hình ảnh... Có thể xóa hoặc thay thế từng tệp trước khi nộp."
                />
              )}

              {/* Tab 1: Direct Mindmap */}
              {subType === 'mindmap' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-slate-900">
                      Các nhánh sơ đồ tư duy ngắn gọn
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setBranches(
                          getEffectiveSuggestion(activeSubmitTask).map((b, i) => ({
                            ...b,
                            id: `sb_${Date.now()}_${i}`,
                          })),
                        )
                      }
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Chèn khung gợi ý
                    </button>
                  </div>
                  <MindmapEditor ref={mindmapEditorRef} branches={branches} onChange={setBranches} />
                </div>
              )}

              {/* Tab 2: Image Upload / Camera */}
              {subType === 'image' && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                    <p className="text-sm font-semibold text-slate-900">
                      Chụp hoặc chọn ảnh sơ đồ tư duy vẽ tay
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Ảnh được tự động tối ưu dung lượng để gửi nhanh lên Google Drive của lớp.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2.5">
                      <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap">
                        <Camera className="h-4 w-4" />
                        Chụp ảnh ngay
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={handleImagePick}
                          className="sr-only"
                        />
                      </label>
                      <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                        <Upload className="h-4 w-4" />
                        Chọn ảnh từ thư viện
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleImagePick}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>

                  {imageMedia && (
                    <div className="overflow-hidden rounded-xl border border-emerald-200 bg-white">
                      <img
                        src={imageMedia.dataUrl}
                        alt="Xem trước ảnh sơ đồ tư duy"
                        className="max-h-72 w-full object-contain bg-slate-50"
                      />
                      <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-xs text-slate-600">
                        <span className="truncate">{imageMedia.fileName}</span>
                        <button
                          type="button"
                          onClick={() => setImageMedia(null)}
                          className="font-medium text-rose-600 hover:underline"
                        >
                          Xóa ảnh
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Audio */}
              {subType === 'audio' && (
                <AudioRecorder
                  value={audioMedia}
                  durationSec={audioDuration}
                  onChange={(media, dur) => {
                    setAudioMedia(media);
                    setAudioDuration(dur);
                  }}
                />
              )}

              {/* Tab 4: Video */}
              {subType === 'video' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setVideoMode('file')}
                      className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-colors ${
                        videoMode === 'file' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Tải tệp video ngắn
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideoMode('link')}
                      className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-colors ${
                        videoMode === 'link' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Dán liên kết video
                    </button>
                  </div>

                  {videoMode === 'file' ? (
                    <div className="space-y-3">
                      <label className="flex min-h-[110px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center transition-colors hover:border-blue-400 hover:bg-blue-50/40">
                        <Video className="h-7 w-7 text-blue-700" />
                        <span className="mt-2 text-sm font-semibold text-slate-800">
                          Chọn hoặc quay video trình bày (tối đa 25MB)
                        </span>
                        <span className="mt-0.5 text-xs text-slate-500">MP4, MOV, WEBM</span>
                        <input
                          type="file"
                          accept="video/*"
                          onChange={handleVideoPick}
                          className="sr-only"
                        />
                      </label>
                      {videoMedia && (
                        <div className="overflow-hidden rounded-xl border border-emerald-200 bg-black">
                          <video controls src={videoMedia.dataUrl} className="max-h-64 w-full" />
                          <div className="flex items-center justify-between bg-white px-3 py-2 text-xs text-slate-600">
                            <span className="truncate">{videoMedia.fileName}</span>
                            <button
                              type="button"
                              onClick={() => setVideoMedia(null)}
                              className="font-medium text-rose-600 hover:underline"
                            >
                              Xóa video
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <Link2 className="h-3.5 w-3.5 text-blue-700" />
                        Đường dẫn video (Google Drive, YouTube, OneDrive...)
                      </label>
                      <input
                        type="url"
                        value={videoLink}
                        onChange={(e) => setVideoLink(e.target.value)}
                        placeholder="https://drive.google.com/file/d/... hoặc https://youtu.be/..."
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Extra / existing files management when in non-'file' tab */}
              {subType !== 'file' && (
                <div className="border-t border-slate-200 pt-4">
                  <MultiFileDropzone
                    items={attachments}
                    onChange={(nextItems) => setAttachments(nextItems)}
                    title="Tệp bài làm đính kèm thêm / đang lưu (tùy chọn)"
                    subtitle="Có thể đính kèm thêm Word, PowerPoint, Excel, PDF, âm thanh, hình ảnh hoặc xóa/thay thế tệp đã chọn."
                    compact
                  />
                </div>
              )}

              {/* Concise Keywords Input (mandatory for image, helpful for all types) */}
              <div className="border-t border-slate-200 pt-4">
                <label className="block text-sm font-semibold text-slate-900">
                  Các ý / từ khóa chính {subType === 'image' ? <span className="text-rose-600">*</span> : '(khuyến khích nhập ngắn gọn)'}
                </label>
                <p className="mt-0.5 text-xs text-slate-500">
                  Ghi nhanh 3–6 từ khóa cốt lõi (cách nhau bởi dấu phẩy) để giáo viên xem nhanh và đối chiếu.
                </p>
                <textarea
                  rows={2}
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  placeholder="VD: Pha sáng ở tilacoit, quang phân li nước, ATP và NADPH, pha tối chu trình Calvin..."
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>

              {formError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {formError}
                </div>
              )}
            </form>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setActiveSubmitTask(null)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                {submitting ? 'Đang gửi bài...' : 'Xác nhận nộp bài'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
