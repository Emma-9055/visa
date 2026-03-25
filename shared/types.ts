// ========================================
// 申根签证申请助手 — 共享类型定义
// 以法国为入境国，覆盖：材料准备、表格填写、预约抢号、流程管理
// ========================================

// ---- 申请人信息 ----

export type EmploymentType =
  | 'employed'       // 在职
  | 'self_employed'  // 自雇
  | 'student'        // 学生
  | 'retired'        // 退休
  | 'unemployed'     // 无业
  | 'freelancer';    // 自由职业

export type MaritalStatus = 'single' | 'married' | 'divorced' | 'widowed';

export interface Applicant {
  id?: number;
  name: string;
  nameEn: string;
  gender: 'male' | 'female';
  birthDate: string;
  birthPlace: string;
  nationality: string;
  passportNumber: string;
  passportIssueDate: string;
  passportExpiryDate: string;
  passportIssuePlace: string;
  idNumber: string;
  phone: string;
  email: string;
  address: string;
  maritalStatus: MaritalStatus;
  employmentType: EmploymentType;
  employer?: string;
  jobTitle?: string;
  monthlySalary?: number;
  travelHistory?: TravelHistory[];
  createdAt?: Date;
}

export interface TravelHistory {
  country: string;
  visaType: string;
  entryDate: string;
  exitDate: string;
  purpose: string;
}

// ---- 行程规划 ----

export interface TripItinerary {
  id?: number;
  applicantId: number;
  departDate: string;
  returnDate: string;
  totalDays: number;
  entryCountry: string; // 入境国（法国）
  countries: ItineraryDay[];
  accommodation: Accommodation[];
  flights: FlightBooking[];
  estimatedBudget: TripBudget;
  createdAt?: Date;
}

export interface ItineraryDay {
  date: string;
  country: string;
  city: string;
  activities: string;
  accommodation?: string;
}

export interface Accommodation {
  hotelName: string;
  address: string;
  city: string;
  country: string;
  checkIn: string;
  checkOut: string;
  confirmationNumber?: string;
  bookingPlatform?: string;
}

export interface FlightBooking {
  airline: string;
  flightNumber: string;
  origin: string;
  destination: string;
  departDate: string;
  departTime: string;
  arriveTime: string;
  confirmationNumber?: string;
  price?: number;
  currency?: string;
}

export interface TripBudget {
  flights: number;
  hotels: number;
  meals: number;
  transport: number;
  insurance: number;
  visaFee: number;
  other: number;
  total: number;
  currency: string;
}

// ---- 签证材料清单 ----

export type DocumentStatus = 'not_started' | 'in_progress' | 'ready' | 'expired' | 'rejected';

export interface DocumentCategory {
  category: string;
  items: DocumentItem[];
  allReady: boolean;
}

export interface DocumentItem {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  required: boolean;
  status: DocumentStatus;
  tips: string[];
  expiryDays?: number; // 有效期（天），如银行流水需近 6 个月
  filePath?: string;
  notes?: string;
}

export type SchengenDocumentId =
  | 'passport'
  | 'passport_copy'
  | 'old_passport'
  | 'photos'
  | 'application_form'
  | 'id_card_copy'
  | 'hukou_copy'
  | 'employment_cert'
  | 'business_license'
  | 'bank_statement'
  | 'property_cert'
  | 'vehicle_cert'
  | 'flight_booking'
  | 'hotel_booking'
  | 'travel_insurance'
  | 'itinerary'
  | 'marriage_cert'
  | 'invitation_letter'
  | 'cover_letter';

// ---- 申请表（与官方表格字段对应） ----

export interface SchengenApplicationForm {
  applicantId: number;

  // Section 1-8: 个人信息（从 Applicant 自动填入）
  surname: string;
  firstName: string;
  formerNames?: string;
  dateOfBirth: string;
  placeOfBirth: string;
  countryOfBirth: string;
  currentNationality: string;
  sex: 'male' | 'female';

  // Section 9-12: 证件
  maritalStatus: MaritalStatus;
  parentalAuthority?: string; // 未成年人
  nationalIdNumber: string;
  travelDocumentType: 'ordinary_passport' | 'diplomatic' | 'service' | 'official' | 'special';
  passportNumber: string;
  passportDateOfIssue: string;
  passportValidUntil: string;
  passportIssuedBy: string;

  // Section 13-18: 居住和职业
  homeAddress: string;
  homePhone: string;
  email: string;
  residenceCountry: string;
  currentOccupation: string;
  employerName?: string;
  employerAddress?: string;
  employerPhone?: string;

  // Section 19-22: 出行目的
  purposeOfJourney: 'tourism' | 'business' | 'visiting' | 'cultural' | 'sports' | 'official_visit' | 'medical' | 'study' | 'transit' | 'other';
  additionalPurpose?: string;
  destinationCountry: string; // 法国
  firstEntryCountry: string;  // 法国
  numberOfEntries: 'single' | 'double' | 'multiple';

  // Section 23-26: 行程
  dateOfArrival: string;
  dateOfDeparture: string;
  previousVisas?: string;
  fingerprints?: boolean;

  // Section 27-30: 邀请人/酒店
  invitingPerson?: string;
  invitingCompany?: string;
  invitingAddress?: string;
  invitingPhone?: string;
  accommodationName?: string;
  accommodationAddress?: string;

  // Section 31-33: 费用承担
  costsBorneBy: 'self' | 'sponsor' | 'other';
  meansOfSupport: string[];
  accommodationCostBy?: string;

  // 元数据
  status: 'draft' | 'completed' | 'submitted';
  lastUpdated: Date;
}

// ---- TLScontact 预约系统 ----

export type AppointmentStatus =
  | 'searching'    // 正在抢号中
  | 'found'        // 发现可用时段
  | 'booked'       // 已预约成功
  | 'confirmed'    // 已确认并支付
  | 'completed'    // 已到场完成
  | 'missed'       // 未按时到达
  | 'cancelled';   // 已取消

export interface TLSCenter {
  code: string;
  city: string;
  address: string;
  phone?: string;
  openHours?: string;
}

export interface AppointmentSlot {
  date: string;
  time: string;
  center: string;
  type: 'standard' | 'premium'; // 普通 / 优选（+380元）
  available: boolean;
}

export interface AppointmentMonitor {
  id?: number;
  applicantId: number;
  centerCode: string;
  preferredDateStart: string;
  preferredDateEnd: string;
  preferredTimeStart?: string; // e.g. "09:00"
  preferredTimeEnd?: string;   // e.g. "14:00"
  acceptPremium: boolean;      // 是否接受优选时段
  checkIntervalSeconds: number;
  status: AppointmentStatus;
  foundSlots?: AppointmentSlot[];
  bookedSlot?: AppointmentSlot;
  notifyEmail?: string;
  notifyPhone?: string;
  lastChecked?: Date;
  createdAt?: Date;
}

export interface AppointmentCheckResult {
  timestamp: Date;
  centerCode: string;
  availableSlots: AppointmentSlot[];
  nextCheckIn: number; // seconds
  blocked: boolean;
  error?: string;
}

// ---- 申请流程管理 ----

export type ApplicationPhase =
  | 'planning'              // 1. 行程规划
  | 'documents_preparing'   // 2. 材料准备
  | 'form_filling'          // 3. 表格填写
  | 'appointment_booking'   // 4. 预约抢号
  | 'appointment_waiting'   // 5. 等待递签日
  | 'biometrics_submitted'  // 6. 已递签采集指纹
  | 'processing'            // 7. 审理中
  | 'result_received'       // 8. 出签/拒签
  | 'completed';            // 9. 流程结束

export interface ApplicationProcess {
  id?: number;
  applicantId: number;
  currentPhase: ApplicationPhase;
  phases: PhaseStatus[];
  appointment?: AppointmentMonitor;
  documents: DocumentCategory[];
  applicationForm?: SchengenApplicationForm;
  itinerary?: TripItinerary;
  timeline: TimelineEvent[];
  notes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PhaseStatus {
  phase: ApplicationPhase;
  label: string;
  status: 'pending' | 'in_progress' | 'completed' | 'skipped';
  startedAt?: Date;
  completedAt?: Date;
  blockers?: string[];
}

export interface TimelineEvent {
  date: string;
  phase: ApplicationPhase;
  event: string;
  details?: string;
  type: 'info' | 'action' | 'warning' | 'success' | 'error';
}

// ---- 通知 ----

export interface NotificationConfig {
  email?: string;
  phone?: string;
  enableAppointmentAlerts: boolean;
  enableDocumentReminders: boolean;
  enablePhaseReminders: boolean;
  appointmentCheckCron: string; // 抢号检查频率
}

export interface AlertMessage {
  type: 'appointment_found' | 'document_expiring' | 'phase_reminder' | 'deadline_warning';
  level: 'info' | 'warning' | 'urgent';
  title: string;
  body: string;
  actionRequired?: string;
  sentAt: Date;
}

// ---- TLS 中心列表（中国） ----

export const TLS_CENTERS_CHINA: TLSCenter[] = [
  { code: 'BJS', city: '北京', address: '北京市朝阳区工体北路甲2号盈科中心' },
  { code: 'SHA', city: '上海', address: '上海市黄浦区四川中路213号久事商务大厦' },
  { code: 'GZH', city: '广州', address: '广州市天河区珠江新城华夏路16号' },
  { code: 'CDU', city: '成都', address: '成都市锦江区总府路2号时代广场' },
  { code: 'SHE', city: '沈阳', address: '沈阳市和平区和平北大街69号' },
  { code: 'WUH', city: '武汉', address: '武汉市江汉区建设大道568号新世界国贸大厦' },
  { code: 'JNA', city: '济南', address: '济南市历下区泺源大街150号中信广场' },
  { code: 'CQG', city: '重庆', address: '重庆市渝中区民权路28号英利大融城' },
  { code: 'SZN', city: '深圳', address: '深圳市福田区金田路3037号金中环商务大厦' },
  { code: 'CSA', city: '长沙', address: '长沙市天心区劳动西路289号嘉盛国际' },
  { code: 'HGH', city: '杭州', address: '杭州市上城区钱江路1366号华润大厦' },
  { code: 'KMG', city: '昆明', address: '昆明市盘龙区东风东路29号' },
  { code: 'SIA', city: '西安', address: '西安市碑林区南关正街88号长安国际中心' },
  { code: 'NKG', city: '南京', address: '南京市鼓楼区中央路201号南京国际金融中心' },
  { code: 'FOC', city: '福州', address: '福州市鼓楼区五四路137号信和广场' },
];

// ---- 法国申根签证材料模板 ----

export function getDefaultDocumentChecklist(employmentType: EmploymentType): DocumentCategory[] {
  const common: DocumentItem[] = [
    {
      id: 'passport',
      name: '护照原件',
      nameEn: 'Original Passport',
      description: '有效期需超过计划离开申根区日期3个月以上，10年内签发，至少2页空白签证页',
      required: true,
      status: 'not_started',
      tips: [
        '检查有效期是否满足要求（回程日期 + 3个月）',
        '空白签证页至少2页（正反面均空白）',
        '护照最后一页需有中文签名',
      ],
    },
    {
      id: 'passport_copy',
      name: '护照复印件',
      nameEn: 'Passport Copy',
      description: '护照首页（个人信息页）复印件',
      required: true,
      status: 'not_started',
      tips: ['复印清晰，A4纸'],
    },
    {
      id: 'old_passport',
      name: '旧护照',
      nameEn: 'Previous Passport(s)',
      description: '如有旧护照请一并提供原件和复印件',
      required: false,
      status: 'not_started',
      tips: ['有过往申根签证记录可提高通过率'],
    },
    {
      id: 'photos',
      name: '证件照',
      nameEn: 'Passport Photos',
      description: '2张近6个月内白底彩色照片，35mm×45mm',
      required: true,
      status: 'not_started',
      tips: [
        '白色背景，免冠，露耳',
        '头部占照片高度的70-80%',
        '建议去专业照相馆说明"申根签证用"',
      ],
    },
    {
      id: 'application_form',
      name: '申根签证申请表',
      nameEn: 'Schengen Visa Application Form',
      description: '在 France-Visas 官网在线填写并打印，需手写签名',
      required: true,
      status: 'not_started',
      tips: [
        '在线填写地址：france-visas.gouv.fr',
        '用英文或法文填写',
        '快递地址部分可用中文',
        '打印后在指定位置手写签名',
      ],
    },
    {
      id: 'id_card_copy',
      name: '身份证复印件',
      nameEn: 'ID Card Copy',
      description: '正反面复印在同一张A4纸上',
      required: true,
      status: 'not_started',
      tips: ['正反面复印在同一张纸上'],
    },
    {
      id: 'hukou_copy',
      name: '户口本复印件',
      nameEn: 'Household Registration Copy',
      description: '户主页及本人页复印件',
      required: true,
      status: 'not_started',
      tips: ['户主页 + 本人页都要复印', '如与户主非同一人需两页都提供'],
    },
    {
      id: 'bank_statement',
      name: '银行流水',
      nameEn: 'Bank Statement (6 months)',
      description: '近6个月银行流水原件，银行盖章，余额建议不低于3万元',
      required: true,
      status: 'not_started',
      expiryDays: 30,
      tips: [
        '需银行柜台打印并加盖银行公章',
        '最好是工资卡流水',
        '余额建议 3-5 万以上',
        '避免递签前突击大额转入',
        '注意：打印后30天内有效',
      ],
    },
    {
      id: 'flight_booking',
      name: '往返机票预订单',
      nameEn: 'Flight Reservation',
      description: '往返机票预订确认单（不建议先出票，可用预订单）',
      required: true,
      status: 'not_started',
      tips: [
        '可在携程/飞猪选择"签证预订单"服务',
        '不需要先付款出票',
        '需显示申请人姓名、航班号、日期',
      ],
    },
    {
      id: 'hotel_booking',
      name: '全程酒店预订单',
      nameEn: 'Hotel Reservation',
      description: '覆盖全部在申根区停留日期的酒店预订确认',
      required: true,
      status: 'not_started',
      tips: [
        '推荐 Booking.com 预订（支持免费取消）',
        '预订时选择可免费取消的房型',
        '预订单需显示入住人姓名（英文）',
        '每一晚都需要有对应住宿',
      ],
    },
    {
      id: 'travel_insurance',
      name: '申根旅行医疗保险',
      nameEn: 'Schengen Travel Medical Insurance',
      description: '保额不低于3万欧元（约25万人民币），覆盖全部申根区域和旅行日期',
      required: true,
      status: 'not_started',
      tips: [
        '保额需 ≥ 30,000 欧元',
        '覆盖范围：全部申根成员国',
        '保险日期需覆盖行程首日至末日',
        '推荐：安联、美亚、平安等有申根专项产品',
        '淘宝/支付宝可购买，约 100-200 元',
      ],
    },
    {
      id: 'itinerary',
      name: '详细行程单',
      nameEn: 'Detailed Travel Itinerary',
      description: '逐日行程安排，包含日期、城市、交通、住宿、活动',
      required: true,
      status: 'not_started',
      tips: [
        '按日列出每天的安排',
        '需与机票和酒店预订对应',
        '包含城市间交通方式',
        '可用英文或中英双语',
      ],
    },
    {
      id: 'cover_letter',
      name: '说明信/Cover Letter',
      nameEn: 'Cover Letter',
      description: '简要说明出行目的、行程概要、与中国的联系（工作/家庭）',
      required: false,
      status: 'not_started',
      tips: [
        '用英文撰写',
        '说明出行目的、停留天数',
        '强调归国约束力（工作、家庭、房产）',
        '简洁明了，1页以内',
      ],
    },
  ];

  const employedDocs: DocumentItem[] = [
    {
      id: 'employment_cert',
      name: '在职证明',
      nameEn: 'Employment Certificate',
      description: '公司抬头纸打印，注明职位、薪资、入职时间、准假日期、公司联系方式',
      required: true,
      status: 'not_started',
      expiryDays: 30,
      tips: [
        '必须打印在公司抬头纸上',
        '需注明：职位、月薪、入职日期',
        '需注明：公司批准的请假日期',
        '需有公司电话、地址、营业执照号',
        '加盖公章，负责人签名',
        '建议中英双语',
      ],
    },
    {
      id: 'business_license',
      name: '营业执照副本',
      nameEn: 'Business License Copy',
      description: '公司营业执照副本复印件或组织机构代码证，加盖公章',
      required: true,
      status: 'not_started',
      tips: ['加盖公章', '复印件即可'],
    },
  ];

  const selfEmployedDocs: DocumentItem[] = [
    {
      id: 'employment_cert',
      name: '个体经营证明',
      nameEn: 'Self-Employment Certificate',
      description: '营业执照及近6个月纳税证明',
      required: true,
      status: 'not_started',
      tips: ['营业执照复印件加盖公章', '提供纳税记录'],
    },
  ];

  const studentDocs: DocumentItem[] = [
    {
      id: 'employment_cert',
      name: '在读证明',
      nameEn: 'Student Enrollment Certificate',
      description: '学校出具的在读证明，注明专业、年级、准假日期',
      required: true,
      status: 'not_started',
      tips: ['学校公章', '注明准假日期', '建议中英双语'],
    },
  ];

  const retiredDocs: DocumentItem[] = [
    {
      id: 'employment_cert',
      name: '退休证',
      nameEn: 'Retirement Certificate',
      description: '退休证复印件',
      required: true,
      status: 'not_started',
      tips: ['退休证复印件', '如有退休金流水一并提供'],
    },
  ];

  const optionalAssets: DocumentItem[] = [
    {
      id: 'property_cert',
      name: '房产证复印件',
      nameEn: 'Property Ownership Certificate',
      description: '房产证或购房合同复印件，证明在中国的固定资产',
      required: false,
      status: 'not_started',
      tips: ['增强归国约束力的重要材料', '有多套可都提供'],
    },
    {
      id: 'vehicle_cert',
      name: '行驶证复印件',
      nameEn: 'Vehicle Registration',
      description: '机动车行驶证复印件',
      required: false,
      status: 'not_started',
      tips: ['增强归国约束力的辅助材料'],
    },
    {
      id: 'marriage_cert',
      name: '结婚证复印件',
      nameEn: 'Marriage Certificate',
      description: '已婚者提供结婚证复印件',
      required: false,
      status: 'not_started',
      tips: ['已婚者需要提供'],
    },
  ];

  let employmentDocs: DocumentItem[];
  switch (employmentType) {
    case 'employed':
      employmentDocs = employedDocs;
      break;
    case 'self_employed':
    case 'freelancer':
      employmentDocs = selfEmployedDocs;
      break;
    case 'student':
      employmentDocs = studentDocs;
      break;
    case 'retired':
      employmentDocs = retiredDocs;
      break;
    default:
      employmentDocs = [];
  }

  return [
    {
      category: '证件类',
      items: common.filter(d => ['passport', 'passport_copy', 'old_passport', 'photos', 'id_card_copy', 'hukou_copy'].includes(d.id)),
      allReady: false,
    },
    {
      category: '工作/身份证明',
      items: employmentDocs,
      allReady: false,
    },
    {
      category: '财务证明',
      items: [
        common.find(d => d.id === 'bank_statement')!,
        ...optionalAssets,
      ],
      allReady: false,
    },
    {
      category: '行程材料',
      items: common.filter(d => ['flight_booking', 'hotel_booking', 'travel_insurance', 'itinerary'].includes(d.id)),
      allReady: false,
    },
    {
      category: '申请表和说明',
      items: common.filter(d => ['application_form', 'cover_letter'].includes(d.id)),
      allReady: false,
    },
  ];
}

// ---- 流程阶段定义 ----

export function getDefaultPhases(): PhaseStatus[] {
  return [
    { phase: 'planning', label: '行程规划', status: 'pending' },
    { phase: 'documents_preparing', label: '材料准备', status: 'pending' },
    { phase: 'form_filling', label: '表格填写', status: 'pending' },
    { phase: 'appointment_booking', label: '预约抢号', status: 'pending' },
    { phase: 'appointment_waiting', label: '等待递签', status: 'pending' },
    { phase: 'biometrics_submitted', label: '递签采指纹', status: 'pending' },
    { phase: 'processing', label: '审理中', status: 'pending' },
    { phase: 'result_received', label: '出签结果', status: 'pending' },
    { phase: 'completed', label: '流程完成', status: 'pending' },
  ];
}
