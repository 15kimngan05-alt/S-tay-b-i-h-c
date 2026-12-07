import React, { useRef, useState } from 'react';
import {
  FileAudio,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Presentation,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { AttachmentFile } from '../types';
import {
  detectAttachmentKind,
  EncodedMedia,
  formatBytes,
  getAttachmentTypeBadgeLabel,
  prepareAnyFileForUpload,
  saveLocalMediaBlob,
} from '../utils/media';

export interface StagedAttachmentItem {
  attachment: AttachmentFile;
  media?: EncodedMedia;
}

interface MultiFileDropzoneProps {
  items: AttachmentFile[];
  onChange: (nextItems: AttachmentFile[], newMediaMap?: Record<string, EncodedMedia>) => void;
  title?: string;
  subtitle?: string;
  accept?: string;
  maxFiles?: number;
  maxFileSizeMb?: number;
  compact?: boolean;
}

export const MultiFileDropzone: React.FC<MultiFileDropzoneProps> = ({
  items,
  onChange,
  title = 'Đính kèm nhiều tệp (Word, PowerPoint, Excel, PDF, hình ảnh, âm thanh...)',
  subtitle = 'Chọn nhiều tệp cùng lúc (.doc, .docx, .ppt, .pptx, .xls, .xlsx, .pdf, âm thanh, ảnh...), có thể xóa hoặc thay thế từng tệp trước khi lưu.',
  accept,
  maxFiles = 10,
  maxFileSizeMb = 20,
  compact = false,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const replaceTargetIdRef = useRef<string | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const encodeSelectedFiles = async (
    fileList: FileList | null,
    replaceFileId: string | null = null,
  ) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setBusy(true);
    try {
      const files = Array.from(fileList);
      if (!replaceFileId && items.length + files.length > maxFiles) {
        setError(`Tối đa ${maxFiles} tệp cho mỗi mục để đảm bảo đồng bộ mượt mà.`);
        return;
      }

      const maxBytes = maxFileSizeMb * 1024 * 1024;
      const oversized = files.find((f) => f.size > maxBytes);
      if (oversized) {
        setError(
          `Tệp "${oversized.name}" vượt quá giới hạn ${maxFileSizeMb}MB. Vui lòng chọn tệp nhẹ hơn.`,
        );
        return;
      }

      const newMediaMap: Record<string, EncodedMedia> = {};
      const preparedList: AttachmentFile[] = [];

      for (const file of files) {
        const encoded = await prepareAnyFileForUpload(file);
        const fileId =
          replaceFileId ||
          `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const localPreviewKey = `att_blob_${fileId}`;
        await saveLocalMediaBlob(localPreviewKey, encoded);
        newMediaMap[fileId] = encoded;
        preparedList.push({
          fileId,
          fileName: encoded.fileName || file.name,
          mimeType: encoded.mimeType,
          fileSize: encoded.fileSize,
          localPreviewKey,
          fileHash: encoded.fileHash,
          mediaHash: encoded.mediaHash,
          imageFingerprint: encoded.imageFingerprint,
          uploadedAt: new Date().toISOString(),
        });
      }

      if (replaceFileId && preparedList.length > 0) {
        const replacement = preparedList[0];
        const nextItems = items.map((item) =>
          item.fileId === replaceFileId ? replacement : item,
        );
        onChange(nextItems, newMediaMap);
      } else {
        onChange([...items, ...preparedList], newMediaMap);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đọc được tệp đã chọn.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = (fileId: string) => {
    setError(null);
    onChange(items.filter((item) => item.fileId !== fileId));
  };

  const triggerReplace = (fileId: string) => {
    replaceTargetIdRef.current = fileId;
    if (replaceInputRef.current) {
      replaceInputRef.current.value = '';
      replaceInputRef.current.click();
    }
  };

  const renderIcon = (att: AttachmentFile) => {
    const kind = detectAttachmentKind(att.mimeType, att.fileName);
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

  return (
    <div className="space-y-2.5">
      <div
        className={`rounded-xl border border-dashed border-slate-300 bg-slate-50/80 ${
          compact ? 'p-3' : 'p-4'
        }`}
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-slate-900">{title}</p>
            <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500">{subtitle}</p>
          </div>
          <label className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap">
            {items.length > 0 ? <Plus className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
            {busy ? 'Đang xử lý tệp...' : items.length > 0 ? 'Thêm tệp khác' : 'Chọn tệp từ máy'}
            <input
              type="file"
              multiple
              accept={accept || undefined}
              disabled={busy}
              onChange={(e) => {
                encodeSelectedFiles(e.target.files, null);
                e.target.value = '';
              }}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {/* Hidden input for replacing a single existing file */}
      <input
        ref={replaceInputRef}
        type="file"
        accept={accept || undefined}
        className="sr-only"
        onChange={(e) => {
          const targetId = replaceTargetIdRef.current;
          replaceTargetIdRef.current = null;
          if (targetId) {
            encodeSelectedFiles(e.target.files, targetId);
          }
          e.target.value = '';
        }}
      />

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {items.length > 0 && (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-600 tabular-nums">
            Đã chọn {items.length} tệp (sẽ lưu lên Google Drive khi gửi)
          </div>
          {items.map((att) => {
            const kind = detectAttachmentKind(att.mimeType, att.fileName);
            const badge = getAttachmentTypeBadgeLabel(kind);
            return (
              <div
                key={att.fileId}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {renderIcon(att)}
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                    {badge}
                  </span>
                  <span className="truncate font-medium text-slate-900" title={att.fileName}>
                    {att.fileName}
                  </span>
                  {att.fileSize > 0 && (
                    <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">
                      ({formatBytes(att.fileSize)})
                    </span>
                  )}
                  {att.url && !att.localPreviewKey && (
                    <span className="shrink-0 text-[10px] font-semibold text-emerald-700">
                      · Đã trên Drive
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => triggerReplace(att.fileId)}
                    title="Thay thế tệp này"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Thay thế
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(att.fileId)}
                    title="Xóa tệp này"
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3 w-3" />
                    Xóa
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
