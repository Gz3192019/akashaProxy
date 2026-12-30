export type TabId = 'overview' | 'proxies' | 'subs' | 'apps' | 'tools';
export type ModeKey = 'blacklist' | 'whitelist' | 'global' | 'socks';
export type CoreMode = 'rule' | 'global' | 'direct';

export interface ProxyNodeInfo {
  name: string;
  type: string;
  delay: number | null; // null = 未测/超时（-1 归一为 null）
  now?: string;
}

export interface ProxyGroupInfo {
  name: string;
  type: 'Selector' | 'URLTest' | 'Fallback' | 'LoadBalance' | string;
  now: string;
  all: string[];
  hidden?: boolean;
}

export interface SubscriptionInfo {
  name: string;
  url: string;
  upload: number;
  download: number;
  total: number;
  expire: number; // 秒时间戳，0 = 未知
  queriedAt?: number;
}

export interface AppItem {
  pkg: string;
  label: string;
  isSystem: boolean;
  checked: boolean;
  isMulti?: boolean;
}

export interface DeviceSnapshot {
  model: string;
  osName: string;
  android: string;
  kernel: string;
  rootFw: string;
  rootVer: string;
  moduleVersion: string;
  binName: string;
  mihomoVersion: string;
  corePid: string;
  configOk: boolean;
  configValues: Record<string, string>;
  packagesText: string;
  configText: string;
  runConfigText: string;
  panelPort: number;
  secret: string;
  externalController: string;
  zashboardPath: string;
}

export interface TrafficSample {
  up: number; // 每秒字节
  down: number; // 每秒字节
  ts: number;
}

export type ThemeMode = 'system' | 'light' | 'dark';
export type AccentKey = 'blue' | 'green' | 'orange' | 'purple';

export interface BackupFile {
  path: string;
  name: string;
  sizeText: string;
  mtimeText: string;
}

export type SheetSpec =
  | { kind: 'group'; groupName: string }
  | { kind: 'addSub' }
  | { kind: 'editSub'; sub: SubscriptionInfo }
  | { kind: 'addApps'; candidates: AppItem[] }
  | { kind: 'restore' }
  | { kind: 'panel' }
  | { kind: 'diag'; title: string; subtitle?: string; detail: string }
  | null;

export interface ConfirmSpec {
  title: string;
  message: string;
  confirmText: string;
  danger?: boolean;
  onConfirm: () => void;
}

export interface ToastItem {
  id: number;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}
