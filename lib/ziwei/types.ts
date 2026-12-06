export interface BirthInfo {
  year: number;      // Gregorian year
  month: number;     // Gregorian month (1-12)
  day: number;       // Gregorian day
  hour: number;      // 时辰 branch index (0=子, 1=丑, ... 11=亥)
  isLateZi?: boolean; // true = 晚子时(23:00-24:00)；false = 早子时(00:00-01:00)或其他时辰
  gender: 'male' | 'female';
  name?: string;
  province?: string;   // 出生省份
  city?: string;       // 出生城市
  longitude?: number;  // 出生地经度（仅记录；开启经度校正时参与换算）
}

export interface LunarInfo {
  lunarYear: number;
  lunarMonth: number;    // positive = normal, negative = leap month
  lunarDay: number;
  yearStem: number;      // 0-9 (甲乙丙丁戊己庚辛壬癸)
  yearBranch: number;    // 0-11 (子丑寅卯辰巳午未申酉戌亥)
  isLeapMonth: boolean;
}

export type SiHua = '禄' | '权' | '科' | '忌';

/** 教材盘面原字：庙 / 旺 / 平 / 闲 / 陷 / 地 */
export type BrightnessRaw = '庙' | '旺' | '平' | '闲' | '陷' | '地';

/** 供界面使用的三档亮度 */
export type BrightnessLevel = 'bright' | 'normal' | 'dim';

export interface Star {
  name: string;
  type: 'major' | 'minor' | 'lucky' | 'sha';
  siHua?: SiHua;
  brightness?: BrightnessLevel;  // 庙/旺→bright；平/闲→normal；陷/地→dim
  brightnessRaw?: BrightnessRaw; // 盘面原始档位；无盘面依据时不输出
}

export interface Palace {
  branch: number;      // 0-11 (地支索引)
  stem: number;        // 0-9 (天干索引)
  name: string;        // 宫名
  stars: Star[];
  daXianAge?: [number, number];   // 大限年龄段
  changSheng?: string;            // 长生十二神（长生/沐浴/…/养，教材书页16）
  isCurrentDaXian?: boolean;
  isMingGong?: boolean;
  isShenGong?: boolean;
}

export interface DaXian {
  startAge: number;
  endAge: number;
  palaceBranch: number;
  palaceName: string;
}

export interface ZiweiChart {
  birthInfo: BirthInfo;
  lunarInfo: LunarInfo;
  mingGongBranch: number;    // 命宫地支
  shenGongBranch: number;    // 身宫地支
  wuxingJu: number;          // 五行局 (2,3,4,5,6)
  wuxingJuName: string;      // e.g. '水二局'
  ziweiPos: number;          // 紫微星位置
  palaces: Palace[];         // 12宫，按地支0-11排序
  daXians: DaXian[];
  currentAge: number;
  currentDaXianIndex: number;
}
