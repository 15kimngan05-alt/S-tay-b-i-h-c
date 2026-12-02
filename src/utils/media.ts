export interface EncodedMedia {
  fileBase64: string; // Pure base64 without data: prefix
  dataUrl: string; // Full data URL for immediate local preview
  mimeType: string;
  fileName: string;
  fileSize: number; // Byte size of original file (or blob)
  fileHash: string; // SHA-256 (or FNV-1a fallback) hex fingerprint of file content
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc tệp đa phương tiện'));
    reader.readAsDataURL(blob);
  });
}

export function stripDataUrlPrefix(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
  if (match) {
    return { mimeType: match[1], base64: match[2] };
  }
  return { mimeType: 'application/octet-stream', base64: dataUrl };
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
 * Compresses image files gently on canvas (max dimension 1600px, JPEG 0.82)
 * so phone camera photos upload reliably to Google Apps Script / Drive,
 * while preserving the original fileSize and SHA-256 fileHash for duplicate detection.
 */
export async function prepareImageForUpload(file: File): Promise<EncodedMedia> {
  const originalSize = file.size;
  const originalHash = await computeBlobHash(file);
  const rawDataUrl = await blobToDataUrl(file);

  if (file.size <= 450 * 1024 && file.type.startsWith('image/')) {
    const { mimeType, base64 } = stripDataUrlPrefix(rawDataUrl);
    return {
      fileBase64: base64,
      dataUrl: rawDataUrl,
      mimeType,
      fileName: file.name || `mindmap_${Date.now()}.jpg`,
      fileSize: originalSize,
      fileHash: originalHash,
    };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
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
        resolve({
          fileBase64: base64,
          dataUrl: rawDataUrl,
          mimeType,
          fileName: file.name || `mindmap_${Date.now()}.jpg`,
          fileSize: originalSize,
          fileHash: originalHash,
        });
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const { mimeType, base64 } = stripDataUrlPrefix(compressedDataUrl);
      const baseName = (file.name || 'mindmap').replace(/\.[^.]+$/, '');
      resolve({
        fileBase64: base64,
        dataUrl: compressedDataUrl,
        mimeType,
        fileName: `${baseName}.jpg`,
        fileSize: originalSize,
        fileHash: originalHash,
      });
    };
    img.onerror = () => {
      const { mimeType, base64 } = stripDataUrlPrefix(rawDataUrl);
      resolve({
        fileBase64: base64,
        dataUrl: rawDataUrl,
        mimeType,
        fileName: file.name || `mindmap_${Date.now()}.jpg`,
        fileSize: originalSize,
        fileHash: originalHash,
      });
    };
    img.src = rawDataUrl;
  });
}

export async function prepareFileForUpload(file: File | Blob, fallbackName: string): Promise<EncodedMedia> {
  const dataUrl = await blobToDataUrl(file);
  const { mimeType, base64 } = stripDataUrlPrefix(dataUrl);
  const fileHash = await computeBlobHash(file, base64);
  const fileName = file instanceof File && file.name ? file.name : fallbackName;
  return {
    fileBase64: base64,
    dataUrl,
    mimeType: file.type || mimeType,
    fileName,
    fileSize: file.size,
    fileHash,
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
