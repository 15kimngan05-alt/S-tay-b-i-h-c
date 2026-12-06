import React from 'react';
import { AlertTriangle, FileText, Paperclip, X } from 'lucide-react';
import { DuplicatePair, MultiSubjectReuseGroup, Submission } from '../types';
import { formatBytes } from '../utils/media';
import { getSubmissionMindmapBranches } from '../utils/mindmap';
import { formatDateVi, formatTimeShort } from '../utils/vietnamese';
import { MediaPreview } from './MediaPreview';
import { MindmapViewer } from './MindmapViewer';

interface CompareSubmissionsModalProps {
  pair?: DuplicatePair | null;
  multiGroup?: MultiSubjectReuseGroup | null;
  lessonTitle?: string;
  onClose: () => void;
}

const SubmissionColumn: React.FC<{
  sub: Submission;
  label: string;
  highlightKeywords: string[];
}> = ({ sub, label, highlightKeywords }) => {
  const attachmentCount = sub.attachments?.length || 0;
  const typeLabel =
    sub.type === 'mindmap'
      ? 'Sơ đồ nhánh'
      : sub.type === 'image'
        ? 'Hình ảnh vẽ tay'
        : sub.type === 'audio'
          ? 'Tệp âm thanh'
          : sub.type === 'file'
            ? attachmentCount > 1
              ? `Tệp bài làm (${attachmentCount} tệp)`
              : 'Tệp bài làm'
            : 'Video';

  return (
    <div className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/50 p-4 space-y-3.5">
      <div className="border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold text-blue-700">
          <span>{label}</span>
          <span className="tabular-nums text-slate-500">{formatDateVi(sub.date)}</span>
        </div>
        <h3 className="mt-1 text-base font-bold text-slate-900">{sub.studentName}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 tabular-nums">
          <span className="font-semibold text-slate-800">{sub.subject}</span>
          <span aria-hidden="true">·</span>
          <span>{typeLabel}</span>
          <span aria-hidden="true">·</span>
          <span>Nộp lúc {formatTimeShort(sub.submittedAt)}</span>
        </div>
      </div>

      {/* Attachment metadata */}
      {(attachmentCount > 0 ||
        sub.fileName ||
        sub.fileSize ||
        sub.videoLink ||
        sub.mediaHash ||
        sub.imageFingerprint) && (
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <Paperclip className="h-3.5 w-3.5 text-slate-500 shrink-0" />
            <span className="truncate">
              {attachmentCount > 1
                ? `${attachmentCount} tệp đính kèm (${sub.attachments!.map((a) => a.fileName).join(', ')})`
                : sub.fileName || sub.attachments?.[0]?.fileName || sub.videoLink || 'Tệp đính kèm'}
            </span>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
            {sub.fileSize ? <span>Dung lượng: {formatBytes(sub.fileSize)}</span> : null}
            {(sub.mediaHash || sub.fileHash) ? (
              <span className="font-mono">
                Mã tệp: {(sub.mediaHash || sub.fileHash || '').slice(0, 12)}…
              </span>
            ) : null}
            {sub.imageFingerprint ? (
              <span className="font-mono">
                Ảnh: {sub.imageFingerprint.replace(/^dhash_/, '').slice(0, 12)}…
              </span>
            ) : null}
          </div>
        </div>
      )}

      {/* Media Preview */}
      <MediaPreview submission={sub} />

      {/* Text / Keywords */}
      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
          <FileText className="h-3.5 w-3.5" />
          <span>Ý / từ khóa chính</span>
        </div>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-900">
          {sub.keywords ? sub.keywords : <span className="text-slate-400">Không có ghi chú văn bản</span>}
        </p>
      </div>

      {/* Mindmap branches */}
      {(() => {
        const subBranches = getSubmissionMindmapBranches(sub);
        if (subBranches.length === 0) return null;
        return (
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="mb-2 text-xs font-semibold text-slate-600">
              Sơ đồ nhánh đã nộp ({subBranches.length} nhánh)
            </p>
            <MindmapViewer
              centerTitle={`${sub.subject} — ${sub.studentName}`}
              branches={subBranches}
              highlightKeywords={highlightKeywords}
              compact
            />
          </div>
        );
      })()}
    </div>
  );
};

export const CompareSubmissionsModal: React.FC<CompareSubmissionsModalProps> = ({
  pair,
  multiGroup,
  lessonTitle,
  onClose,
}) => {
  if (!pair && !multiGroup) return null;

  const isMulti = Boolean(multiGroup);
  const titleText = multiGroup
    ? `${multiGroup.studentName} — Dùng chung tệp cho ${multiGroup.matchedSubjectCount}/${multiGroup.totalDayTaskCount} môn`
    : pair
      ? `Đối chiếu song song: ${pair.subA.studentName} (${pair.subA.subject}) ↔ ${pair.subB.studentName} (${pair.subB.subject})`
      : '';

  const kickerText = multiGroup
    ? `Ngày ${formatDateVi(multiGroup.date)} · ${multiGroup.submissions.map((s) => s.subject).join(', ')}`
    : pair
      ? `${pair.isCrossDate ? `${formatDateVi(pair.subA.date)} ↔ ${formatDateVi(pair.subB.date)}` : formatDateVi(pair.date)}${lessonTitle ? ` · ${lessonTitle}` : ''}`
      : '';

  const columns: { sub: Submission; label: string }[] = multiGroup
    ? multiGroup.submissions.map((sub, idx) => ({
        sub,
        label: `Môn ${idx + 1}: ${sub.subject}`,
      }))
    : pair
      ? [
          {
            sub: pair.subA,
            label: pair.isCrossDate ? 'Bài nộp trước đó' : 'Bài nộp 1',
          },
          {
            sub: pair.subB,
            label: pair.isCrossDate ? 'Bài nộp sau / gần đây' : 'Bài nộp 2',
          },
        ]
      : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-blue-700">{kickerText}</p>
            <h2 className="truncate text-base sm:text-lg font-bold text-slate-900">{titleText}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Summary Flag Banner */}
          <div
            className={`rounded-xl border p-3.5 ${
              isMulti || pair?.level === 'high'
                ? 'border-rose-200 bg-rose-50 text-rose-950'
                : 'border-amber-200 bg-amber-50 text-amber-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold">
                <AlertTriangle
                  className={`h-4 w-4 shrink-0 ${
                    isMulti || pair?.level === 'high' ? 'text-rose-600' : 'text-amber-600'
                  }`}
                />
                <span>
                  {multiGroup
                    ? `Trùng tệp đính kèm (${multiGroup.score}%) — ${multiGroup.reasonLabel} (${multiGroup.matchedSubjectCount}/${multiGroup.totalDayTaskCount} môn)`
                    : pair
                      ? `${pair.reasonLabel} (${pair.score}%)${
                          pair.tags.filter((t) => t !== pair.reasonLabel).length > 0
                            ? ` · ${pair.tags.filter((t) => t !== pair.reasonLabel).join(' · ')}`
                            : ''
                        }`
                      : ''}
                </span>
              </div>
            </div>

            {pair && (
              <p className="mt-1.5 text-xs font-medium tabular-nums">
                <strong>{pair.subA.studentName}</strong> (nộp {formatTimeShort(pair.subA.submittedAt) || '—'} ·{' '}
                {formatDateVi(pair.subA.date)} · {pair.subA.subject}){' '}
                <span aria-hidden="true">↔</span>{' '}
                <strong>{pair.subB.studentName}</strong> (nộp {formatTimeShort(pair.subB.submittedAt) || '—'} ·{' '}
                {formatDateVi(pair.subB.date)} · {pair.subB.subject})
              </p>
            )}

            {(multiGroup?.fileMatchDetail || pair?.fileMatchDetail) && (
              <p className="mt-1 text-xs font-medium">
                {multiGroup?.fileMatchDetail || pair?.fileMatchDetail}
              </p>
            )}

            {pair && pair.sharedKeywords.length > 0 && (
              <p className="mt-1 text-xs">
                <strong>Từ khóa / cụm ý trùng:</strong> {pair.sharedKeywords.join(', ')}
              </p>
            )}
          </div>

          {/* Side-by-Side Columns */}
          <div
            className={`grid grid-cols-1 gap-4 ${
              columns.length >= 3 ? 'md:grid-cols-2 lg:grid-cols-3' : 'md:grid-cols-2'
            }`}
          >
            {columns.map((col) => (
              <SubmissionColumn
                key={col.sub.submissionId}
                sub={col.sub}
                label={col.label}
                highlightKeywords={pair?.sharedKeywords || []}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Đóng đối chiếu
          </button>
        </div>
      </div>
    </div>
  );
};
