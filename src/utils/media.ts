export interface EncodedMedia {
  fileBase64: string; // Pure base64 without data: prefix
  dataUrl: string; // Full data URL for immediate local preview
  mimeType: string;
  fileName: string;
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

/**
 * Compresses image files gently on canvas (max dimension 1600px, JPEG 0.82)
 * so phone camera photos upload reliably to Google Apps Script / Drive.
 */
export async function prepareImageForUpload(file: File): Promise<EncodedMedia> {
  const rawDataUrl = await blobToDataUrl(file);
  if (file.size <= 450 * 1024 && file.type.startsWith('image/')) {
    const { mimeType, base64 } = stripDataUrlPrefix(rawDataUrl);
    return {
      fileBase64: base64,
      dataUrl: rawDataUrl,
      mimeType,
      fileName: file.name || `mindmap_${Date.now()}.jpg`,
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
      });
    };
    img.onerror = () => {
      const { mimeType, base64 } = stripDataUrlPrefix(rawDataUrl);
      resolve({
        fileBase64: base64,
        dataUrl: rawDataUrl,
        mimeType,
        fileName: file.name || `mindmap_${Date.now()}.jpg`,
      });
    };
    img.src = rawDataUrl;
  });
}

export async function prepareFileForUpload(file: File | Blob, fallbackName: string): Promise<EncodedMedia> {
  const dataUrl = await blobToDataUrl(file);
  const { mimeType, base64 } = stripDataUrlPrefix(dataUrl);
  const fileName = file instanceof File && file.name ? file.name : fallbackName;
  return {
    fileBase64: base64,
    dataUrl,
    mimeType: file.type || mimeType,
    fileName,
  };
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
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
