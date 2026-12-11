
export type NodeType = 'folder' | 'lesson';

export interface ResourceLink {
  id: string;
  title: string;
  url: string;
}

export interface ForumComment {
  id: string;
  nodeId: string;
  author: string;
  content: string;
  imageUrl?: string;
  createdAt: string;
  isAdmin: boolean;
  isApproved?: boolean;
  isPublic?: boolean;
  targetType?: 'all' | 'class' | 'students';
  targetClasses?: string[];
  targetStudentIds?: string[];
}

export interface BookNode {
  id: string;
  title: string;
  type: NodeType;
  url: string;
  imageUrl?: string;
  parentId: string | null;
  lessonResources: ResourceLink[];
  order: number;
}

export interface EcosystemApp {
  id: string;
  name: string;
  url: string;
  description?: string;
  enabled: boolean;
}

export interface AppData {
  nodes: BookNode[];
  globalResources: ResourceLink[];
  homeUrl?: string; // Link trang chào mừng/trang chủ
  ecosystemApps?: EcosystemApp[]; // Danh sách các Web App liên kết SSO (vd: EduQuiz VN)
}

export interface Flashcard {
  id: string;
  nodeId: string;
  front: string;
  back: string;
  createdAt?: string;
}

export interface Student {
  id: string;
  name: string;
  full_name?: string;
  password?: string;
  grade_id: number;
  is_guest?: boolean;
}

export interface StudyLog {
  id: string;
  student_id: string;
  node_id: string;
  type: 'material' | 'flashcard' | 'quiz';
  duration: number; // in seconds
  created_at: string;
}

export interface LessonTask {
  id: string;
  nodeId: string;
  description: string;
  minMaterialTime: number; // minutes
  minFlashcardTime: number; // minutes
  minQuizTime: number; // minutes
  requireHomework?: boolean; // Yêu cầu Bài tập về nhà (GV duyệt)
  examUrl?: string; // Link đề luyện tập Giáo Án Số gắn trực tiếp vào nhiệm vụ
  examTitle?: string; // Tên hiển thị của đề luyện tập Giáo Án Số
  requireExam?: boolean; // Yêu cầu làm xong đề Giáo Án Số mới tính hoàn thành nhiệm vụ
  startDate?: string; // Ngày bắt đầu (YYYY-MM-DD)
  endDate?: string; // Ngày kết thúc / Hạn chót (YYYY-MM-DD)
  isDraft?: boolean; // Bản nháp (chỉ GV thấy, chưa giao cho HS)
  targetType?: 'all' | 'class' | 'students'; // 'all': toàn khối, 'class': theo lớp, 'students': theo HS chỉ định
  targetClasses?: string[]; // Danh sách mã lớp (VD: ['C07', '10A1'])
  targetStudentIds?: string[]; // Danh sách ID hoặc mã học sinh (VD: ['HS08C07', ...])
  createdAt: string;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface VdcQuestion {
  id: string;
  grade_id: number;
  chapter_id?: string;
  chapter_title: string;
  title?: string;
  content: string;
  image_url?: string;
  question_type: 'multiple_choice' | 'essay';
  options?: string[];
  correct_answer?: string;
  solution?: string;
  solution_image_url?: string;
  level: 'vdc' | 'hay_suutam' | 'de_thi_thu' | 'phuong_phap_la';
  source?: string;
  tags?: string[];
  order_num?: number;
  created_at?: string;
  updated_at?: string;
}
