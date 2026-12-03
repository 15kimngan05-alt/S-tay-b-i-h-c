/**
 * Cấu hình mã PIN bảo vệ phân hệ "Giáo viên chủ nhiệm" và phân hệ "Cán bộ lớp".
 * Thầy/cô có thể thay đổi trực tiếp giá trị mặc định tại đây
 * hoặc cấu hình biến môi trường VITE_TEACHER_PIN / VITE_OFFICER_PIN.
 */
export const DEFAULT_TEACHER_PIN = '1234';
export const DEFAULT_OFFICER_PIN = '2468';

export function getConfiguredTeacherPin(): string {
  const envPin = import.meta.env.VITE_TEACHER_PIN;
  if (typeof envPin === 'string' && envPin.trim().length > 0) {
    return envPin.trim();
  }
  return DEFAULT_TEACHER_PIN;
}

export function getConfiguredOfficerPin(): string {
  const envPin = import.meta.env.VITE_OFFICER_PIN;
  if (typeof envPin === 'string' && envPin.trim().length > 0) {
    return envPin.trim();
  }
  return DEFAULT_OFFICER_PIN;
}

export function verifyTeacherPin(inputPin: string): boolean {
  return inputPin.trim() === getConfiguredTeacherPin();
}

export function verifyOfficerPin(inputPin: string): boolean {
  return inputPin.trim() === getConfiguredOfficerPin();
}
