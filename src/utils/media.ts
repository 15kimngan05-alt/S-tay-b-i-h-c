export interface EncodedMedia {
  fileBase64: string; // Pure base64 without data: prefix
  dataUrl: string; // Full data URL for immediate local preview
  mimeType: string;
  fileName: string;
  fileSize: number; // Byte size of original file (or blob)
  fileHash: string; // SHA-256 of original file bytes
  mediaHash: string; // SHA-256 of uploaded base64 payload (identical even after renaming)
  imageFingerprint?: string; // 256-bit normalized dHash hex for images (resilient to resize/light compression/rename)
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc tệp đa phương tiện'));
    reader.readAsDataURL(blob);
  });
}

const EXTENSION_MIME_MAP: Record<string, string> = {
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pps: 'application/vnd.ms-powerpoint',
  ppsx: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv',
  txt: 'text/plain',
  rtf: 'application/rtf',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
  wma: 'audio/x-ms-wma',
  amr: 'audio/amr',
  opus: 'audio/opus',
  webm: 'audio/webm',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mkv: 'video/x-matroska',
  m4v: 'video/x-m4v',
  '3gp': 'video/3gpp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
};

export function inferMimeTypeFromFileName(fileName?: string, rawMimeType?: string): string {
  const cleanRaw = String(rawMimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (cleanRaw && cleanRaw !== 'application/octet-stream' && cleanRaw !== 'binary/octet-stream') {
    return cleanRaw;
  }
  const match = String(fileName || '')
    .trim()
    .toLowerCase()
    .match(/\.([a-z0-9]{1,6})$/);
  if (match && EXTENSION_MIME_MAP[match[1]]) {
    return EXTENSION_MIME_MAP[match[1]];
  }
  return cleanRaw || 'application/octet-stream';
}

export function stripDataUrlPrefix(dataUrl: string): { mimeType: string; base64: string } {
  const raw = String(dataUrl || '').trim();
  if (!raw.startsWith('data:')) {
    return { mimeType: 'application/octet-stream', base64: raw.replace(/\s+/g, '') };
  }
  const marker = ';base64,';
  const markerIdx = raw.indexOf(marker);
  if (markerIdx !== -1) {
    const header = raw.slice(5, markerIdx);
    const mime = header.split(';')[0].trim() || 'application/octet-stream';
    const base64 = raw.slice(markerIdx + marker.length).replace(/\s+/g, '');
    return { mimeType: mime, base64 };
  }
  const commaIdx = raw.indexOf(',');
  if (commaIdx !== -1) {
    const header = raw.slice(5, commaIdx);
    const mime = header.split(';')[0].trim() || 'application/octet-stream';
    return { mimeType: mime, base64: raw.slice(commaIdx + 1).replace(/\s+/g, '') };
  }
  return { mimeType: 'application/octet-stream', base64: raw };
}

function fnv1aHex(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0') +
    `_${str.length}`
  );
}

export async function computeTextSha256(text: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(text);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  return fnv1aHex(text);
}

export async function computeBlobHash(blob: Blob, fallbackText?: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof blob.arrayBuffer === 'function') {
      const buf = await blob.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      const bytes = Array.from(new Uint8Array(digest));
      return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // Fallback to deterministic FNV-1a hash if subtle crypto is unavailable
  }
  if (fallbackText) {
    return fnv1aHex(fallbackText);
  }
  const dataUrl = await blobToDataUrl(blob);
  return fnv1aHex(dataUrl);
}

/**
 * Tạo mã nhận diện hình ảnh chuẩn hóa (256-bit perceptual dHash trên lưới 17x16 grayscale).
 * Chuẩn hóa kích thước & độ sáng trung bình nên nhận diện chính xác ảnh giống nhau
 * ngay cả khi đổi tên file, nén nhẹ hoặc thay đổi kích thước.
 */
function computeImageDHashFromElement(img: HTMLImageElement): string | undefined {
  try {
    const w = 17;
    const h = 16;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h).data;
    const luma = new Float32Array(w * h);
    let sum = 0;
    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      const y = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
      luma[i] = y;
      sum += y;
    }

    // Center brightness around mean to normalize overall exposure shifts
    const mean = sum / (w * h);
    let bits = '';
    let hex = '';
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w - 1; col++) {
        const left = luma[row * w + col] - mean;
        const right = luma[row * w + col + 1] - mean;
        bits += left > right ? '1' : '0';
        if (bits.length === 4) {
          hex += parseInt(bits, 2).toString(16);
          bits = '';
        }
      }
    }
    return `dhash_${hex}`;
  } catch {
    return undefined;
  }
}

/**
 * Compresses image files gently on canvas (max dimension 1600px, JPEG 0.82)
 * so phone camera photos upload reliably to Google Apps Script / Drive,
 * while computing fileHash (SHA-256 original), mediaHash (SHA-256 payload),
 * and imageFingerprint (normalized perceptual dHash).
 */
export async function prepareImageForUpload(file: File): Promise<EncodedMedia> {
  const originalSize = file.size;
  const originalHash = await computeBlobHash(file);
  const rawDataUrl = await blobToDataUrl(file);

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = async () => {
      const imageFingerprint = computeImageDHashFromElement(img);

      if (file.size <= 450 * 1024 && file.type.startsWith('image/')) {
        const { mimeType, base64 } = stripDataUrlPrefix(rawDataUrl);
        const resolvedMime = inferMimeTypeFromFileName(file.name, file.type || mimeType);
        const mediaHash = await computeTextSha256(base64);
        resolve({
          fileBase64: base64,
          dataUrl: rawDataUrl,
          mimeType: resolvedMime,
          fileName: file.name || `mindmap_${Date.now()}.jpg`,
          fileSize: originalSize,
          fileHash: originalHash,
          mediaHash,
          imageFingerprint,
        });
        return;
      }

      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        const { mimeType, base64 } = stripDataUrlPrefix(rawDataUrl);
        const resolvedMime = inferMimeTypeFromFileName(file.name, file.type || mimeType);
        const mediaHash = await computeTextSha256(base64);
        resolve({
          fileBase64: base64,
          dataUrl: rawDataUrl,
          mimeType: resolvedMime,
          fileName: file.name || `mindmap_${Date.now()}.jpg`,
          fileSize: originalSize,
          fileHash: originalHash,
          mediaHash,
          imageFingerprint,
        });
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const { mimeType, base64 } = stripDataUrlPrefix(compressedDataUrl);
      const mediaHash = await computeTextSha256(base64);
      const baseName = (file.name || 'mindmap').replace(/\.[^.]+$/, '');
      resolve({
        fileBase64: base64,
        dataUrl: compressedDataUrl,
        mimeType,
        fileName: `${baseName}.jpg`,
        fileSize: originalSize,
        fileHash: originalHash,
        mediaHash,
        imageFingerprint,
      });
    };
    img.onerror = async () => {
      const { mimeType, base64 } = stripDataUrlPrefix(rawDataUrl);
      const resolvedMime = inferMimeTypeFromFileName(file.name, file.type || mimeType);
      const mediaHash = await computeTextSha256(base64);
      resolve({
        fileBase64: base64,
        dataUrl: rawDataUrl,
        mimeType: resolvedMime,
        fileName: file.name || `mindmap_${Date.now()}.jpg`,
        fileSize: originalSize,
        fileHash: originalHash,
        mediaHash,
      });
    };
    img.src = rawDataUrl;
  });
}

export async function prepareFileForUpload(file: File | Blob, fallbackName: string): Promise<EncodedMedia> {
  const fileName = (file instanceof File && file.name ? file.name : fallbackName).trim();
  const rawDataUrl = await blobToDataUrl(file);
  const { mimeType: dataUrlMime, base64 } = stripDataUrlPrefix(rawDataUrl);
  const resolvedMime = inferMimeTypeFromFileName(fileName, file.type || dataUrlMime);
  const normalizedDataUrl = `data:${resolvedMime};base64,${base64}`;
  const fileHash = await computeBlobHash(file, base64);
  const mediaHash = await computeTextSha256(base64);
  return {
    fileBase64: base64,
    dataUrl: normalizedDataUrl,
    mimeType: resolvedMime,
    fileName,
    fileSize: file.size,
    fileHash,
    mediaHash,
  };
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export type AttachmentKind =
  | 'image'
  | 'audio'
  | 'video'
  | 'pdf'
  | 'word'
  | 'excel'
  | 'powerpoint'
  | 'other';

export function detectAttachmentKind(mimeType?: string, fileName?: string): AttachmentKind {
  const mime = (mimeType || '').toLowerCase();
  const name = (fileName || '').toLowerCase();

  if (mime.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif)$/i.test(name)) {
    return 'image';
  }
  if (mime.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|flac|wma|amr|opus)$/i.test(name)) {
    return 'audio';
  }
  if (mime.startsWith('video/') || /\.(mp4|mov|avi|mkv|m4v|3gp)$/i.test(name)) {
    return 'video';
  }
  if (mime.includes('webm') || /\.webm$/i.test(name)) {
    return 'audio';
  }
  if (mime.includes('pdf') || /\.pdf$/i.test(name)) {
    return 'pdf';
  }
  if (
    mime.includes('presentationml') ||
    mime.includes('ms-powerpoint') ||
    mime.includes('opendocument.presentation') ||
    /\.(ppt|pptx|pps|ppsx|odp)$/i.test(name)
  ) {
    return 'powerpoint';
  }
  if (
    mime.includes('wordprocessingml') ||
    mime.includes('msword') ||
    mime.includes('opendocument.text') ||
    /\.(doc|docx|odt|rtf)$/i.test(name)
  ) {
    return 'word';
  }
  if (
    mime.includes('spreadsheetml') ||
    mime.includes('ms-excel') ||
    mime.includes('opendocument.spreadsheet') ||
    /\.(xls|xlsx|csv|ods)$/i.test(name)
  ) {
    return 'excel';
  }
  return 'other';
}

export function getAttachmentTypeBadgeLabel(kind: AttachmentKind): string {
  switch (kind) {
    case 'image':
      return 'Ảnh';
    case 'audio':
      return 'Âm thanh';
    case 'video':
      return 'Video';
    case 'pdf':
      return 'PDF';
    case 'word':
      return 'Word';
    case 'powerpoint':
      return 'PowerPoint';
    case 'excel':
      return 'Excel';
    default:
      return 'Tệp';
  }
}

export async function prepareAnyFileForUpload(file: File): Promise<EncodedMedia> {
  const resolvedMime = inferMimeTypeFromFileName(file.name, file.type);
  const kind = detectAttachmentKind(resolvedMime, file.name);
  if (kind === 'image') {
    return prepareImageForUpload(file);
  }
  return prepareFileForUpload(file, file.name || `tep_${Date.now()}`);
}

// Lightweight IndexedDB media store so large offline photos/audio/video previews
// never exceed the 5MB localStorage limit.
const DB_NAME = 'sotay_onbai_media_v1';
const STORE_NAME = 'media_blobs';

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalMediaBlob(key: string, payload: EncodedMedia): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(payload, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getLocalMediaBlob(key: string): Promise<EncodedMedia | null> {
  const db = await openMediaDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as EncodedMedia) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function removeLocalMediaBlob(key: string): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
