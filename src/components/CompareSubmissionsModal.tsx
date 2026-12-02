import React from 'react';
import { AlertTriangle, FileText, Paperclip, X } from 'lucide-react';
import { DuplicatePair, Submission } from '../types';
import { formatBytes } from '../utils/media';
import { formatDateVi, formatTimeShort } from '../utils/vietnamese';
import { MediaPreview } from './MediaPreview';
import { MindmapViewer } from './MindmapViewer';

interface CompareSubmissionsModalProps {
  pair: DuplicatePair;
  lessonTitle?: string;
  onClose: () => void;
}

const SubmissionColumn: React.FC<{
  sub: Submission;
  label: string;
  highlightKeywords: string[];
}> = ({ sub, label, highlightKeywords }) => {
  const typeLabel =
    sub.type === 'mindmap'
      ? 'Sơ đồ nhánh'
      : sub.type === 'image'
        ? 'Hình ảnh vẽ tay'
        : sub.type === 'audio'
          ? 'Tệp âm thanh'
          : 'Video';

  return (
    <div className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/50 p-4 space-y-3.5">
      <div className="border-b border-slate-200 pb-3">
        <p className="text-xs font-semibold text-slate-500">{label}</p>
        <h3 className="mt-0.5 text-base font-bold text-slate-900">{sub.studentName}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 tabular-nums">
          <span>{sub.studentId}</span>
          <span aria-hidden="true">·</span>
          <span>{typeLabel}</span>
          <span aria-hidden="true">·</span>
          <span>Nộp lúc {formatTimeShort(sub.submittedAt)}</span>
        </div>
      </div>

      {/* Attachment metadata */}
      {(sub.fileName || sub.fileSize || sub.videoLink) && (
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <Paperclip className="h-3.5 w-3.5 text-slate-500" />
            <span className="truncate">{sub.fileName || sub.videoLink}</span>
          </div>
          <div className="flex flex-wrap gap-x-3 text-[11px] text-slate-500 tabular-nums">
            {sub.fileSize ? <span>Dung lượng: {formatBytes(sub.fileSize)}</span> : null}
            {sub.fileHash ? (
              <span className="font-mono">Mã băm: {sub.fileHash.slice(0, 12)}…</span>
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
      {sub.mindmapBranches.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="mb-2 text-xs font-semibold text-slate-600">Sơ đồ nhánh đã nộp</p>
          <MindmapViewer
            centerTitle={`${sub.subject} — ${sub.studentName}`}
            branches={sub.mindmapBranches}
            highlightKeywords={highlightKeywords}
            compact
          />
        </div>
      )}
    </div>
  );
};

export const CompareSubmissionsModal: React.FC<CompareSubmissionsModalProps> = ({
  pair,
  lessonTitle,
  onClose,
}) => {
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
            <p className="text-xs font-semibold text-blue-700">
              {pair.subject} · {formatDateVi(pair.date)}
              {lessonTitle ? ` · ${lessonTitle}` : ''}
            </p>
            <h2 className="truncate text-lg font-bold text-slate-900">
              Đối chiếu song song: {pair.subA.studentName} ↔ {pair.subB.studentName}
            </h2>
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
              pair.level === 'high'
                ? 'border-rose-200 bg-rose-50 text-rose-950'
                : 'border-amber-200 bg-amber-50 text-amber-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold">
                <AlertTriangle
                  className={`h-4 w-4 shrink-0 ${
                    pair.level === 'high' ? 'text-rose-600' : 'text-amber-600'
                  }`}
                />
                <span>
                  {pair.reasonLabel} — Mức độ trùng lặp {pair.score}%
                </span>
              </div>
            </div>
            {pair.fileMatchDetail && (
              <p className="mt-1 text-xs font-medium">{pair.fileMatchDetail}</p>
            )}
            {pair.sharedKeywords.length > 0 && (
              <p className="mt-1 text-xs">
                <strong>Từ khóa / cụm ý trùng:</strong> {pair.sharedKeywords.join(', ')}
              </p>
            )}
          </div>

          {/* 2-Column Side-by-Side Comparison */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SubmissionColumn
              sub={pair.subA}
              label="Học sinh 1"
              highlightKeywords={pair.sharedKeywords}
            />
            <SubmissionColumn
              sub={pair.subB}
              label="Học sinh 2"
              highlightKeywords={pair.sharedKeywords}
            />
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
