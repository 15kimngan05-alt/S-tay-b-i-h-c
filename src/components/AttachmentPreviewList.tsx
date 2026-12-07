import React, { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  FileAudio,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Image as ImageIcon,
  Maximize2,
  Paperclip,
  Presentation,
  X,
} from 'lucide-react';
import { AttachmentFile, Submission } from '../types';
import {
  detectAttachmentKind,
  formatBytes,
  getAttachmentTypeBadgeLabel,
  getLocalMediaBlob,
} from '../utils/media';
import {
  getDisplayImageUrl,
  getDrivePreviewIframeUrl,
  getPlayableMediaUrl,
} from '../utils/vietnamese';

export function resolveSubmissionAttachments(sub?: Submission | null): AttachmentFile[] {
  if (!sub) return [];
  if (Array.isArray(sub.attachments) && sub.attachments.length > 0) {
    return sub.attachments;
  }
  const url = sub.mediaUrl || sub.driveFileUrl || sub.videoLink;
  if (url || sub.localPreviewKey || sub.fileName) {
    return [
      {
        fileId: `legacy_${sub.submissionId}`,
        fileName: sub.fileName || (sub.videoLink ? 'Liên kết video' : 'Tệp đính kèm'),
        mimeType:
          sub.mimeType ||
          (sub.type === 'image'
            ? 'image/jpeg'
            : sub.type === 'audio'
              ? 'audio/webm'
              : sub.type === 'video'
                ? 'video/mp4'
                : 'application/octet-stream'),
        fileSize: sub.fileSize || 0,
        url,
        localPreviewKey: sub.localPreviewKey,
        fileHash: sub.fileHash,
        mediaHash: sub.mediaHash,
        imageFingerprint: sub.imageFingerprint,
        uploadedAt: sub.submittedAt,
      },
    ];
  }
  return [];
}

interface SingleAttachmentCardProps {
  attachment: AttachmentFile;
  compact?: boolean;
}

const SingleAttachmentCard: React.FC<SingleAttachmentCardProps> = ({
  attachment,
  compact = false,
}) => {
  const [localDataUrl, setLocalDataUrl] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setLocalDataUrl(null);
    setImgFailed(false);
    if (attachment.localPreviewKey) {
      getLocalMediaBlob(attachment.localPreviewKey).then((blob) => {
        if (active && blob?.dataUrl) {
          setLocalDataUrl(blob.dataUrl);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [attachment.fileId, attachment.localPreviewKey, attachment.url]);

  const kind = detectAttachmentKind(attachment.mimeType, attachment.fileName);
  const badgeLabel = getAttachmentTypeBadgeLabel(kind);
  const rawUrl = attachment.url;
  const downloadHref = localDataUrl || getPlayableMediaUrl(rawUrl) || rawUrl;
  const openHref = rawUrl || localDataUrl || undefined;
  const imgSrc = localDataUrl || getDisplayImageUrl(rawUrl);
  const driveIframe = !localDataUrl ? getDrivePreviewIframeUrl(rawUrl) : undefined;
  const sizeText = formatBytes(attachment.fileSize);

  const renderIcon = () => {
    switch (kind) {
      case 'image':
        return <ImageIcon className="h-4 w-4 text-indigo-600 shrink-0" />;
      case 'audio':
        return <FileAudio className="h-4 w-4 text-teal-600 shrink-0" />;
      case 'video':
        return <FileVideo className="h-4 w-4 text-violet-600 shrink-0" />;
      case 'excel':
        return <FileSpreadsheet className="h-4 w-4 text-emerald-700 shrink-0" />;
      case 'powerpoint':
        return <Presentation className="h-4 w-4 text-orange-600 shrink-0" />;
      case 'word':
        return <FileText className="h-4 w-4 text-blue-700 shrink-0" />;
      case 'pdf':
        return <FileText className="h-4 w-4 text-rose-700 shrink-0" />;
      default:
        return <Paperclip className="h-4 w-4 text-slate-600 shrink-0" />;
    }
  };

  const badgeTone =
    kind === 'word'
      ? 'bg-blue-50 text-blue-800 border-blue-200'
      : kind === 'powerpoint'
        ? 'bg-orange-50 text-orange-800 border-orange-200'
        : kind === 'excel'
          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
          : kind === 'pdf'
            ? 'bg-rose-50 text-rose-800 border-rose-200'
            : kind === 'audio'
              ? 'bg-teal-50 text-teal-800 border-teal-200'
              : kind === 'image'
                ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                : 'bg-slate-100 text-slate-700 border-slate-200';

  const canQuickPreviewDoc =
    (kind === 'pdf' && Boolean(localDataUrl || driveIframe)) ||
    ((kind === 'word' || kind === 'excel' || kind === 'powerpoint' || kind === 'other') &&
      Boolean(driveIframe));

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {/* File Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50/70">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {renderIcon()}
            <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${badgeTone}`}>
              {badgeLabel}
            </span>
            <span className="truncate text-xs font-semibold text-slate-800" title={attachment.fileName}>
              {attachment.fileName || 'Tệp đính kèm'}
            </span>
            {sizeText && (
              <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">({sizeText})</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {canQuickPreviewDoc && (
              <button
                type="button"
                onClick={() => setPdfPreviewOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Eye className="h-3 w-3" />
                {pdfPreviewOpen ? 'Ẩn xem nhanh' : kind === 'pdf' ? 'Xem PDF' : 'Xem nhanh'}
              </button>
            )}
            {kind === 'image' && imgSrc && !imgFailed && (
              <button
                type="button"
                onClick={() => setZoomOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Maximize2 className="h-3 w-3" />
                Xem ảnh
              </button>
            )}
            {downloadHref && (
              <a
                href={downloadHref}
                download={attachment.fileName || undefined}
                target={localDataUrl ? undefined : '_blank'}
                rel={localDataUrl ? undefined : 'noreferrer'}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
              >
                <Download className="h-3 w-3" />
                Tải xuống
              </a>
            )}
            {openHref && !localDataUrl && (
              <a
                href={openHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <ExternalLink className="h-3 w-3" />
                Mở Drive
              </a>
            )}
          </div>
        </div>

        {/* Inline Previews */}
        {kind === 'image' && imgSrc && !imgFailed && (
          <div className="border-t border-slate-100 bg-slate-50 p-2">
            <img
              src={imgSrc}
              alt={attachment.fileName || 'Hình ảnh đính kèm'}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              onClick={() => setZoomOpen(true)}
              className={`w-full cursor-zoom-in rounded-lg bg-white object-contain ${
                compact ? 'max-h-44' : 'max-h-72'
              }`}
            />
          </div>
        )}

        {kind === 'audio' && (
          <div className="border-t border-slate-100 bg-slate-50/50 p-2.5 space-y-2">
            {(localDataUrl || getPlayableMediaUrl(rawUrl)) && (
              <audio
                controls
                src={localDataUrl || getPlayableMediaUrl(rawUrl)}
                className="w-full h-9"
              />
            )}
            {driveIframe && (
              <iframe
                src={driveIframe}
                title={`Nghe ${attachment.fileName}`}
                className="h-20 w-full rounded-lg border border-slate-200 bg-white"
                allow="autoplay"
              />
            )}
          </div>
        )}

        {kind === 'video' && (localDataUrl || rawUrl) && (
          <div className="border-t border-slate-100 bg-black">
            {driveIframe ? (
              <iframe
                src={driveIframe}
                title={`Video ${attachment.fileName}`}
                className="aspect-video w-full"
                allow="autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
              />
            ) : (
              <video controls src={localDataUrl || rawUrl} className="max-h-64 w-full" />
            )}
          </div>
        )}

        {kind === 'pdf' && pdfPreviewOpen && (localDataUrl || driveIframe) && (
          <div className="border-t border-slate-100 bg-slate-100 p-2">
            <iframe
              src={localDataUrl || driveIframe}
              title={`Xem trước PDF ${attachment.fileName}`}
              className="h-72 w-full rounded-lg border border-slate-200 bg-white"
            />
          </div>
        )}

        {(kind === 'word' || kind === 'excel' || kind === 'powerpoint' || kind === 'other') &&
          driveIframe &&
          pdfPreviewOpen && (
            <div className="border-t border-slate-100 bg-slate-100 p-2">
              <iframe
                src={driveIframe}
                title={`Xem trước ${attachment.fileName}`}
                className="h-72 w-full rounded-lg border border-slate-200 bg-white"
              />
            </div>
          )}
      </div>

      {zoomOpen && imgSrc && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setZoomOpen(false)}
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="Đóng xem ảnh"
            className="absolute top-4 right-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={imgSrc}
            alt={attachment.fileName || 'Phóng to hình ảnh'}
            referrerPolicy="no-referrer"
            className="max-h-[90vh] max-w-[94vw] rounded-lg object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
};

interface AttachmentPreviewListProps {
  attachments: AttachmentFile[];
  compact?: boolean;
  emptyText?: string;
}

export const AttachmentPreviewList: React.FC<AttachmentPreviewListProps> = ({
  attachments,
  compact = false,
  emptyText,
}) => {
  if (!attachments || attachments.length === 0) {
    if (!emptyText) return null;
    return <p className="text-xs text-slate-400">{emptyText}</p>;
  }

  return (
    <div className="space-y-2">
      {attachments.map((att, idx) => (
        <SingleAttachmentCard
          key={att.fileId || `${att.fileName}_${idx}`}
          attachment={att}
          compact={compact}
        />
      ))}
    </div>
  );
};
