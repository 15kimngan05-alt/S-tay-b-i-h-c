import { MindmapBranch, Student, StudyTask } from '../types';

export const FIXED_CLASS_SIZE = 44;

export const POPULAR_SUBJECTS: string[] = [
  'Sinh học',
  'Toán',
  'Ngữ văn',
  'Vật lí',
  'Hóa học',
  'Lịch sử',
  'Địa lí',
  'Tiếng Anh',
  'GDCD / KTPL',
  'Tin học',
  'Công nghệ',
  'HĐTN-HN',
];

const SAMPLE_STUDENT_NAMES: string[] = [
  'Nguyễn Hoàng An',
  'Trần Ngọc Anh',
  'Lê Minh Bảo',
  'Phạm Gia Bình',
  'Hoàng Khánh Chi',
  'Vũ Hải Đăng',
  'Đặng Thùy Dương',
  'Bùi Tuấn Đạt',
  'Đỗ Hương Giang',
  'Hồ Quang Hà',
  'Ngô Thanh Hằng',
  'Dương Gia Hân',
  'Lý Minh Hiếu',
  'Nguyễn Thảo Hiền',
  'Trần Đức Hòa',
  'Lê Khánh Huyền',
  'Phạm Quốc Hưng',
  'Hoàng Lan Hương',
  'Vũ Anh Khoa',
  'Đặng Bảo Khôi',
  'Bùi Ngọc Khuê',
  'Đỗ Trung Kiên',
  'Hồ Phương Linh',
  'Ngô Gia Linh',
  'Dương Đức Long',
  'Lý Hoàng Mai',
  'Nguyễn Nhật Minh',
  'Trần Bảo Nam',
  'Lê Bảo Ngân',
  'Phạm Kim Ngân',
  'Hoàng Yến Nhi',
  'Vũ Minh Nhật',
  'Đặng Tấn Phát',
  'Bùi Gia Phúc',
  'Đỗ Minh Quân',
  'Hồ Ngọc Quyên',
  'Ngô Thanh Sơn',
  'Dương Phương Thảo',
  'Lý Anh Thư',
  'Nguyễn Bảo Trâm',
  'Trần Thanh Trúc',
  'Lê Quang Trung',
  'Phạm Hoàng Uyên',
  'Hoàng Tường Vy',
];

export function createDefaultStudents(): Student[] {
  return SAMPLE_STUDENT_NAMES.slice(0, FIXED_CLASS_SIZE).map((name, index) => {
    const stt = index + 1;
    const id = `HS${String(stt).padStart(2, '0')}`;
    return {
      id,
      stt,
      studentCode: id,
      studentName: name,
      name,
      groupName: '',
      note: '',
    };
  });
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createSampleTasks(date: string = getTodayIsoDate()): StudyTask[] {
  const nowIso = new Date().toISOString();
  return [
    {
      taskId: `task_${date}_sinhhoc`,
      date,
      subject: 'Sinh học',
      lessonTitle: 'Quang hợp ở thực vật',
      focusContent: 'Nắm rõ khái niệm, phương trình tổng quát, vai trò của pha sáng và pha tối.',
      deadline: '20:30',
      suggestedMindmap: [
        {
          id: 'b1',
          title: '1. Khái niệm & Phương trình',
          keywords: ['Năng lượng ánh sáng', 'Diệp lục', 'CO2 + H2O → C6H12O6 + O2'],
        },
        {
          id: 'b2',
          title: '2. Pha sáng (Tilacoit)',
          keywords: ['Quang phân li nước', 'Giải phóng O2', 'Tạo ATP & NADPH'],
        },
        {
          id: 'b3',
          title: '3. Pha tối (Chất nền lục lạp)',
          keywords: ['Chu trình Calvin', 'Cố định CO2', 'Tổng hợp chất hữu cơ'],
        },
      ],
      updatedAt: nowIso,
    },
    {
      taskId: `task_${date}_toan`,
      date,
      subject: 'Toán',
      lessonTitle: 'Hệ thức lượng trong tam giác',
      focusContent: 'Nhớ công thức định lí côsin, định lí sin và 3 công thức tính diện tích thường gặp.',
      deadline: '21:00',
      suggestedMindmap: [
        {
          id: 'b1',
          title: '1. Định lí Côsin',
          keywords: ['a² = b² + c² - 2bc·cosA', 'Tìm cạnh khi biết 2 cạnh & góc xen giữa'],
        },
        {
          id: 'b2',
          title: '2. Định lí Sin',
          keywords: ['a/sinA = b/sinB = c/sinC = 2R', 'Bán kính R đường tròn ngoại tiếp'],
        },
        {
          id: 'b3',
          title: '3. Diện tích tam giác',
          keywords: ['S = 1/2·ab·sinC', 'Công thức Heron √p(p-a)(p-b)(p-c)', 'S = pr'],
        },
      ],
      updatedAt: nowIso,
    },
    {
      taskId: `task_${date}_nguvan`,
      date,
      subject: 'Ngữ văn',
      lessonTitle: 'Phân tích nhân vật & thông điệp tác phẩm',
      focusContent: 'Tóm tắt hoàn cảnh sáng tác, 3 luận điểm chính về nhân vật và nghệ thuật nổi bật.',
      deadline: '21:30',
      suggestedMindmap: [
        {
          id: 'b1',
          title: '1. Tác giả & Hoàn cảnh',
          keywords: ['Phong cách sáng tác', 'Năm ra đời', 'Bối cảnh lịch sử'],
        },
        {
          id: 'b2',
          title: '2. Luận điểm nhân vật',
          keywords: ['Ngoại hình & xuất thân', 'Hành động tiêu biểu', 'Diễn biến tâm lí'],
        },
        {
          id: 'b3',
          title: '3. Nghệ thuật & Giá trị',
          keywords: ['Ngôn ngữ giàu hình ảnh', 'Giá trị nhân đạo', 'Thông điệp rút ra'],
        },
      ],
      updatedAt: nowIso,
    },
  ];
}

/**
 * Generates a concise, structured mindmap outline when a task doesn't have
 * a custom teacher-authored suggestedMindmap yet.
 */
export function generateSuggestedMindmap(subject: string, lessonTitle: string, focusContent?: string): MindmapBranch[] {
  const s = subject.toLowerCase();
  const titleLabel = lessonTitle.trim() || subject;

  if (s.includes('toán') || s.includes('vật lí') || s.includes('hóa')) {
    return [
      {
        id: 'auto_1',
        title: `1. Khái niệm trọng tâm (${titleLabel})`,
        keywords: ['Định nghĩa cốt lõi', 'Điều kiện áp dụng', 'Đơn vị / Kí hiệu'],
      },
      {
        id: 'auto_2',
        title: '2. Công thức & Quy tắc nhớ nhanh',
        keywords: ['Công thức chính', 'Hệ quả liên quan', 'Lưu ý dấu & đổi đơn vị'],
      },
      {
        id: 'auto_3',
        title: '3. Dạng bài tập thường gặp',
        keywords: ['Bước 1: Đọc giả thiết', 'Bước 2: Chọn công thức', 'Ví dụ minh họa ngắn'],
      },
    ];
  }

  if (s.includes('văn') || s.includes('anh')) {
    return [
      {
        id: 'auto_1',
        title: `1. Bối cảnh & Mục tiêu (${titleLabel})`,
        keywords: ['Chủ đề chính', 'Từ vựng / Luận điểm 1', 'Dẫn chứng tiêu biểu'],
      },
      {
        id: 'auto_2',
        title: '2. Nội dung & Cấu trúc trọng tâm',
        keywords: ['Ý chính 1', 'Ý chính 2', 'Cấu trúc câu / Nghệ thuật'],
      },
      {
        id: 'auto_3',
        title: '3. Ghi nhớ & Vận dụng',
        keywords: ['Lỗi dễ nhầm', 'Ví dụ tự đặt', 'Thông điệp ngắn gọn'],
      },
    ];
  }

  if (s.includes('sử') || s.includes('địa') || s.includes('gdcd') || s.includes('ktpl')) {
    return [
      {
        id: 'auto_1',
        title: `1. Bối cảnh / Nguyên nhân (${titleLabel})`,
        keywords: ['Thời gian - Không gian', 'Nguyên nhân trực tiếp', 'Nhân tố tác động'],
      },
      {
        id: 'auto_2',
        title: '2. Diễn biến / Đặc điểm chính',
        keywords: ['Mốc sự kiện / Số liệu', 'Đặc trưng nổi bật', 'Từ khóa cốt lõi'],
      },
      {
        id: 'auto_3',
        title: '3. Kết quả & Ý nghĩa',
        keywords: ['Tác động chính', 'Bài học rút ra', 'Liên hệ thực tế'],
      },
    ];
  }

  const focusTokens = (focusContent || '')
    .split(/[,;.\n]/)
    .map((x) => x.trim())
    .filter((x) => x.length > 2)
    .slice(0, 3);

  return [
    {
      id: 'auto_1',
      title: `1. Khái niệm chính (${titleLabel})`,
      keywords: focusTokens.length > 0 ? focusTokens : ['Định nghĩa ngắn gọn', 'Thành phần chính'],
    },
    {
      id: 'auto_2',
      title: '2. Cơ chế / Nội dung cốt lõi',
      keywords: ['Nguyên lí hoạt động', 'Mối liên hệ nguyên nhân - kết quả', 'Từ khóa trọng tâm'],
    },
    {
      id: 'auto_3',
      title: '3. Ví dụ & Ghi nhớ nhanh',
      keywords: ['Ứng dụng thực tế', 'Điểm dễ nhầm cần tránh'],
    },
  ];
}
