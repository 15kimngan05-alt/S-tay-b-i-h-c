import React, { useEffect, useState } from 'react';
import { ExternalLink, Maximize2, X } from 'lucide-react';
import { Submission } from '../types';
import { getLocalMediaBlob } from '../utils/media';
import {
  getDisplayImageUrl,
  getDrivePreviewIframeUrl,
  getPlayableMediaUrl,
} from '../utils/vietnamese';
import { AttachmentPreviewList, resolveSubmissionAttachments } from './AttachmentPreviewList';

interface MediaPreviewProps {
  submission: Submission;
}

export const MediaPreview: React.FC<MediaPreviewProps> = ({ submission }) => {
  const [localDataUrl, setLocalDataUrl] = useState<string | null>(null);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [imgLoadFailed, setImgLoadFailed] = useState(false);

  const resolvedAttachments = resolveSubmissionAttachments(submission);
  const hasMultiOrDocAttachments =
    submission.type === 'file' || (submission.attachments && submission.attachments.length > 0);

  useEffect(() => {
    let active = true;
    setLocalDataUrl(null);
    setImgLoadFailed(false);
    if (submission.localPreviewKey) {
      getLocalMediaBlob(submission.localPreviewKey).then((blob) => {
        if (active && blob?.dataUrl) {
          setLocalDataUrl(blob.dataUrl);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [submission.submissionId, submission.localPreviewKey, submission.mediaUrl, submission.driveFileUrl]);

  if (hasMultiOrDocAttachments && resolvedAttachments.length > 0) {
    return <AttachmentPreviewList attachments={resolvedAttachments} compact />;
  }

  const rawRemoteUrl = submission.mediaUrl || submission.driveFileUrl || submission.videoLink;
  const effectiveSource = localDataUrl || rawRemoteUrl;

  if (submission.type === 'image') {
    const imgSrc = localDataUrl || getDisplayImageUrl(rawRemoteUrl);
    if (!imgSrc) {
      return (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
          Không tìm thấy đường dẫn hình ảnh.
        </div>
      );
    }

    return (
      <>
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
          {!imgLoadFailed ? (
            <div className="relative">
              <img
                src={imgSrc}
                alt={`Sơ đồ tư duy của ${submission.studentName}`}
                referrerPolicy="no-referrer"
                onError={() => setImgLoadFailed(true)}
                className="max-h-80 w-full cursor-zoom-in object-contain bg-white"
                onClick={() => setZoomOpen(true)}
              />
              <button
                type="button"
                onClick={() => setZoomOpen(true)}
                className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-xs transition-colors hover:bg-slate-900"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                Phóng to
              </button>
            </div>
          ) : (
            <div className="bg-white px-4 py-5 text-center space-y-2">
              <p className="text-xs text-slate-600">
                Không hiển thị trực tiếp được ảnh xem trước (tệp có thể cần mở trên Google Drive).
              </p>
              {rawRemoteUrl && (
                <a
                  href={rawRemoteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  Mở tệp trên Google Drive <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}
          {rawRemoteUrl && (
            <div className="flex items-center justify-between border-t border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
              <span className="truncate">{submission.fileName || 'Ảnh sơ đồ tư duy'}</span>
              <a
                href={rawRemoteUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                Mở trên Drive <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>

        {zoomOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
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
              alt={`Phóng to bài của ${submission.studentName}`}
              referrerPolicy="no-referrer"
              className="max-h-[90vh] max-w-[94vw] rounded-lg object-contain shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        )}
      </>
    );
  }

  if (submission.type === 'audio') {
    const audioSrc = localDataUrl || getPlayableMediaUrl(rawRemoteUrl);
    const driveIframe = !localDataUrl ? getDrivePreviewIframeUrl(rawRemoteUrl) : undefined;
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
          <span className="truncate font-medium text-slate-800">
            {submission.fileName || 'Bài trình bày âm thanh'}
          </span>
          {rawRemoteUrl && (
            <a
              href={rawRemoteUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Mở liên kết <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
        {audioSrc && <audio controls src={audioSrc} className="w-full" />}
        {driveIframe && (
          <iframe
            src={driveIframe}
            title={`Nghe bài của ${submission.studentName}`}
            className="h-24 w-full rounded-lg border border-slate-200 bg-white"
            allow="autoplay"
          />
        )}
      </div>
    );
  }

  if (submission.type === 'video') {
    const iframeUrl = !localDataUrl ? getDrivePreviewIframeUrl(effectiveSource) : undefined;
    return (
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
        {iframeUrl ? (
          <iframe
            src={iframeUrl}
            title={`Video của ${submission.studentName}`}
            className="aspect-video w-full bg-black"
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : effectiveSource ? (
          <video controls src={effectiveSource} className="aspect-video w-full bg-black" />
        ) : (
          <div className="p-6 text-center text-xs text-slate-300">Chưa có nguồn video để phát.</div>
        )}
        {rawRemoteUrl && (
          <div className="flex items-center justify-between bg-white px-3 py-2 text-xs text-slate-600">
            <span className="truncate">{submission.fileName || rawRemoteUrl}</span>
            <a
              href={rawRemoteUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Mở tab mới <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}
      </div>
    );
  }

  if (rawRemoteUrl) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
        <span className="truncate font-medium text-slate-800">
          {submission.fileName || 'Tệp đính kèm trên Google Drive'}
        </span>
        <a
          href={rawRemoteUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline whitespace-nowrap"
        >
          Mở trên Drive <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    );
  }

  return null;
};
