import React, { useEffect, useRef, useState } from 'react';
import { ClipboardCheck, Eye, EyeOff, Lock, ShieldCheck, X } from 'lucide-react';
import { verifyOfficerPin, verifyTeacherPin } from '../config/teacherAuth';

interface TeacherPinModalProps {
  role?: 'teacher' | 'class_officer';
  onSuccess: () => void;
  onCancel: () => void;
}

export const TeacherPinModal: React.FC<TeacherPinModalProps> = ({
  role = 'teacher',
  onSuccess,
  onCancel,
}) => {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isOfficer = role === 'class_officer';

  useEffect(() => {
    inputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) {
      setError(
        isOfficer
          ? 'Vui lòng nhập mã PIN Cán bộ lớp để tiếp tục.'
          : 'Vui lòng nhập mã PIN giáo viên để tiếp tục.',
      );
      inputRef.current?.focus();
      return;
    }

    const ok = isOfficer ? verifyOfficerPin(pin) : verifyTeacherPin(pin);
    if (ok) {
      setError(null);
      onSuccess();
    } else {
      const nextAttempts = attempts + 1;
      setAttempts(nextAttempts);
      setError(
        isOfficer
          ? `Mã PIN không đúng (lần thử ${nextAttempts}). Phân hệ Cán bộ lớp vẫn đang được khóa.`
          : `Mã PIN không đúng (lần thử ${nextAttempts}). Phân hệ Giáo viên chủ nhiệm vẫn đang được khóa.`,
      );
      setPin('');
      inputRef.current?.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-labelledby="role-pin-title"
    >
      <div
        className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
                isOfficer ? 'bg-teal-50 text-teal-700' : 'bg-blue-50 text-blue-700'
              }`}
            >
              {isOfficer ? <ClipboardCheck className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            </div>
            <div>
              <h2 id="role-pin-title" className="text-base font-bold text-slate-900">
                {isOfficer ? 'Đăng nhập Cán bộ lớp' : 'Đăng nhập Giáo viên'}
              </h2>
              <p className="text-xs text-slate-500">
                {isOfficer
                  ? 'Ghi nhật ký nội dung đã học trên lớp'
                  : 'Khu vực quản lý lớp 44 học sinh'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Đóng"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-sm leading-relaxed text-slate-600">
            {isOfficer
              ? 'Nhập mã PIN riêng của Cán bộ lớp (Ban cán sự) để ghi nhận tên bài và tiến độ đã học từng môn trên lớp.'
              : 'Nhập mã PIN giáo viên chủ nhiệm để mở bảng theo dõi nộp bài, quản lý danh sách lớp và đối chiếu trùng ý.'}
          </p>

          <div>
            <label htmlFor="role-pin-input" className="block text-xs font-semibold text-slate-700">
              {isOfficer ? 'Mã PIN Cán bộ lớp' : 'Mã PIN giáo viên'}
            </label>
            <div className="relative mt-1.5">
              <input
                ref={inputRef}
                id="role-pin-input"
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Nhập mã PIN..."
                className={`min-h-[44px] w-full rounded-xl border bg-white py-2.5 pr-11 pl-3.5 font-mono text-base tracking-widest text-slate-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-sm placeholder:text-slate-400 focus:outline-none ${
                  error
                    ? 'border-rose-400 focus:border-rose-600'
                    : isOfficer
                      ? 'border-slate-300 focus:border-teal-600'
                      : 'border-slate-300 focus:border-blue-600'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPin((v) => !v)}
                aria-label={showPin ? 'Ẩn mã PIN' : 'Hiện mã PIN'}
                className="absolute top-1/2 right-2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Quay lại
            </button>
            <button
              type="submit"
              className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap ${
                isOfficer
                  ? 'bg-teal-700 hover:bg-teal-800'
                  : 'bg-blue-700 hover:bg-blue-800'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              Mở khóa phân hệ
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
