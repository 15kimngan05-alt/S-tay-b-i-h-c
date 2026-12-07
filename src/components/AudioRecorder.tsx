import React, { useEffect, useRef, useState } from 'react';
import { Mic, RotateCcw, Square, Upload } from 'lucide-react';
import { EncodedMedia, formatDuration, prepareFileForUpload } from '../utils/media';

interface AudioRecorderProps {
  value: EncodedMedia | null;
  durationSec: number;
  onChange: (media: EncodedMedia | null, durationSec: number) => void;
  maxDurationSec?: number;
}

export const AudioRecorder: React.FC<AudioRecorderProps> = ({
  value,
  durationSec,
  onChange,
  maxDurationSec = 180,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const elapsedRef = useRef(0);

  const cleanupRecordingResources = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setLevel(0);
  };

  useEffect(() => {
    return () => {
      cleanupRecordingResources();
    };
  }, []);

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Trình duyệt không hỗ trợ ghi âm trực tiếp. Em hãy tải lên tệp âm thanh từ máy.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      chunksRef.current = [];
      elapsedRef.current = 0;
      setElapsed(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const finalType = recorder.mimeType || 'audio/webm';
        const ext = finalType.includes('mp4') ? 'm4a' : finalType.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        cleanupRecordingResources();
        if (blob.size > 0) {
          const encoded = await prepareFileForUpload(blob, `ghiam_${Date.now()}.${ext}`);
          onChange(encoded, elapsedRef.current || 1);
        }
      };

      // Live audio level meter
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tickLevel = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          setLevel(Math.min(100, Math.round((avg / 140) * 100)));
          animFrameRef.current = requestAnimationFrame(tickLevel);
        };
        tickLevel();
      } catch {
        // Ignore visualizer failure if AudioContext blocked
      }

      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);

      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsed(elapsedRef.current);
        if (elapsedRef.current >= maxDurationSec) {
          stopRecording();
        }
      }, 1000);
    } catch {
      setErrorMsg('Không truy cập được micro. Hãy cấp quyền micro hoặc chọn tải tệp âm thanh.');
      cleanupRecordingResources();
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setErrorMsg('Tệp âm thanh vượt quá 20MB. Hãy chọn đoạn ghi âm ngắn gọn (tối đa 3 phút).');
      return;
    }
    try {
      const encoded = await prepareFileForUpload(file, file.name);
      onChange(encoded, 0);
      // Probe duration cleanly using temporary audio element without blocking upload
      const probe = new Audio();
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        const d = Number.isFinite(probe.duration) ? Math.round(probe.duration) : 0;
        if (d > maxDurationSec + 10) {
          setErrorMsg(
            `Đoạn âm thanh dài ${formatDuration(d)}, vượt mức tối đa 03:00. Vui lòng chọn tệp ngắn hơn.`,
          );
          onChange(null, 0);
          return;
        }
        if (d > 0) {
          onChange(encoded, d);
        }
      };
      probe.src = encoded.dataUrl;
    } catch {
      setErrorMsg('Không đọc được tệp âm thanh đã chọn.');
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-900">Ghi âm hoặc tải tệp âm thanh</p>
            <p className="text-xs text-slate-500">
              Hỗ trợ MP3, M4A, WAV, OGG, AAC, WMA, WEBM · Thời lượng tối đa {formatDuration(maxDurationSec)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isRecording ? (
              <button
                type="button"
                onClick={startRecording}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
              >
                <Mic className="h-4 w-4" />
                Ghi âm ngay
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-700 whitespace-nowrap"
              >
                <Square className="h-4 w-4 fill-current" />
                Dừng ghi ({formatDuration(elapsed)})
              </button>
            )}

            <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap">
              <Upload className="h-4 w-4" />
              Chọn tệp âm thanh
              <input
                type="file"
                accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac,.wma,.amr,.opus,.webm"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {isRecording && (
          <div className="mt-3 space-y-1.5 rounded-lg border border-rose-200 bg-white p-3">
            <div className="flex items-center justify-between text-xs font-medium text-rose-700">
              <span>Đang thu âm từ micro...</span>
              <span className="font-mono tabular-nums">
                {formatDuration(elapsed)} / {formatDuration(maxDurationSec)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-rose-500 transition-all duration-75"
                style={{ width: `${Math.max(8, level)}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            {errorMsg}
          </p>
        )}
      </div>

      {value && !isRecording && (
        <div className="rounded-xl border border-emerald-200 bg-white p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900">{value.fileName}</p>
              <p className="text-xs text-slate-500 tabular-nums">
                {durationSec > 0 ? `Thời lượng ${formatDuration(durationSec)}` : 'Sẵn sàng nghe thử'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChange(null, 0)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Ghi / chọn lại
            </button>
          </div>
          <audio controls src={value.dataUrl} className="w-full" />
        </div>
      )}
    </div>
  );
};
