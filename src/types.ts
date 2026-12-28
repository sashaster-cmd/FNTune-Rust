export type PageId = 'overview' | 'graphics' | 'builds' | 'lab' | 'launch' | 'windows' | 'history';
export type Branch = 'unity' | 'new-engine' | 'both';
export type Goal = 'fps' | 'balanced' | 'visibility' | 'quality';
export type NotifyKind = 'ok' | 'error' | 'info' | 'warning';

export interface Convar {
  key: string;
  group: string;
  label: string;
  type: 'bool' | 'boolNum' | 'enum' | 'int' | 'float';
  values: string[] | null;
  min: number | null;
  max: number | null;
  step: number | null;
  cost: string;
  vis: string;
  branch: Branch;
  note: string;
}

export interface Profile {
  id: string;
  name: string;
  branch: Branch;
  gpu: string;
  goal: Goal;
  settings: Record<string, string>;
  notes: string[];
  risks: string[];
  source: string;
}

export interface Build {
  id: string;
  author: string;
  title: string;
  sourceUrl: string;
  branch: Branch;
  pc: string;
  goal: Goal;
  date: string;
  note: string;
  risks: string[];
  settings: Record<string, string>;
}

export interface Flag {
  flag: string;
  kind: 'works' | 'new' | 'myth' | 'removed';
  branch: Branch;
  note: string;
}

export interface LaunchPreset {
  id: string;
  name: string;
  branch: Branch;
  options: string;
  note: string;
}

export interface RustInfo {
  found: boolean;
  steamPath: string;
  library: string;
  installDir: string;
  exePath: string;
  cfgPath: string;
  cfgExists: boolean;
  branch: 'unity' | 'new-engine';
  branchSource: string;
  buildId: string;
  running: boolean;
  manualCfg: boolean;
  message: string;
}

export interface SystemInfo {
  platform: string;
  os: string;
  cpu: string;
  gpu: string;
  vramMb: number;
  ramGb: number;
  plan: string;
  demoHost: boolean;
}

export interface Tweak {
  id: string;
  group: 'opt' | 'boost';
  title: string;
  short: string;
  what: string;
  effect: string;
  risk: 'low' | 'medium' | 'high';
  impact: 'low' | 'medium' | 'high';
  riskText: string;
  admin: boolean;
  reboot: boolean;
  tags: string[];
  active: boolean;
}

export interface DiffRow {
  key: string;
  from: string | null;
  to: string;
  added?: boolean;
  label?: string;
  group?: string;
}

export interface JournalEntry {
  id: string;
  key: string;
  timestamp: number;
  updatedAt: number;
  title: string;
  subtitle: string;
  status: 'active' | 'reverted';
  revertedAt?: number;
  details: string[];
  changes: DiffRow[];
  meta?: Record<string, unknown>;
  undo: { type: string; path?: string; backupPath?: string; existed?: boolean }[];
}

export interface AppState {
  rust: { cfgPath: string; steamDir: string };
  launchOptions: string;
  settings: { confirm: boolean; keepBackups: number; watch: boolean };
  lastApplied: { hash: string; at: number; profileId?: string | null } | null;
}

export interface LabVariant {
  kind: 'profile' | 'build';
  id: string;
  name: string;
  sub: string;
}

export interface LabRun {
  avg: number;
  low: number | null;
  note: string;
  at: number;
}

export interface LabExperiment {
  id: string;
  createdAt: number;
  updatedAt: number;
  status: 'running' | 'done' | 'cancelled';
  step: 'a' | 'b' | 'done';
  a: LabVariant;
  b: LabVariant;
  runs: { a: LabRun | null; b: LabRun | null };
  applied: 'a' | 'b' | null;
  verdict: 'a' | 'b' | 'same' | null;
  winner: 'a' | 'b' | null;
  kept: 'a' | 'b' | null;
  deltaPct: number | null;
}

export interface WatchDrift {
  key: string;
  label: string;
  expected: string;
  now: string | null;
  added?: boolean;
}

export interface WatchStatus {
  enabled: boolean;
  status: 'idle' | 'off' | 'ok' | 'reset';
  title: string;
  subtitle: string;
  appliedAt: number | null;
  checkedAt: number;
  drifted: WatchDrift[];
  total: number;
  rustRunning: boolean;
  cfgMissing: boolean;
}

export interface Bootstrap {
  system: SystemInfo;
  rust: RustInfo;
  state: AppState;
  journal: JournalEntry[];
  profiles: Profile[];
  builds: Build[];
  convars: Convar[];
  groups: Record<string, string>;
  flags: Flag[];
  launchPresets: LaunchPreset[];
  values: Record<string, string>;
  keys: string[];
  hash: string;
  resetDetected: boolean;
  suggestedProfile: string;
  tweaks: Tweak[];
  tweaksAvailable: boolean;
  lab: LabExperiment[];
  watch: WatchStatus;
  version: string;
}

export interface PreviewResult {
  ok: boolean;
  message?: string;
  diff: DiffRow[];
  unknown: string[];
  errors: string[];
  normalized?: Record<string, string>;
}

export interface ImportPreview {
  ok: boolean;
  total: number;
  accepted: number;
  unknownCount: number;
  unknown: string[];
  diff: DiffRow[];
  errors: string[];
  normalized?: Record<string, string>;
}

export interface ActionResult {
  ok: boolean;
  message: string;
  diff?: DiffRow[];
  unchanged?: boolean;
  state?: AppState;
  journal?: JournalEntry[];
  resetDetected?: boolean;
}

export interface UpdaterStatus {
  state: 'idle' | 'dev' | 'checking' | 'uptodate' | 'downloading' | 'ready' | 'error';
  version?: string | null;
  percent?: number;
  message?: string;
}

export interface FntuneApi {
  getBootstrap(): Promise<Bootstrap>;
  saveState(patch: Partial<AppState>): Promise<AppState>;
  previewProfile(id: string): Promise<PreviewResult>;
  previewBuild(id: string): Promise<PreviewResult>;
  previewSettings(changes: Record<string, string>): Promise<PreviewResult>;
  previewImport(text: string): Promise<ImportPreview>;
  applyProfile(id: string): Promise<ActionResult>;
  applyBuild(id: string): Promise<ActionResult>;
  applySettings(input: { settings: Record<string, string>; title?: string }): Promise<ActionResult>;
  importCfg(text: string): Promise<ActionResult>;
  rollback(target: { id?: string; all?: boolean; key?: string }): Promise<ActionResult>;
  applyTweaks(ids: string[], source?: string): Promise<ActionResult>;
  labStart(aId: string, bId: string): Promise<ActionResult>;
  labApply(id: string): Promise<ActionResult>;
  labRecord(id: string, input: { avg: number | string; low?: number | string | null; note?: string }): Promise<ActionResult>;
  labKeep(id: string, which: 'a' | 'b'): Promise<ActionResult>;
  labCancel(id: string): Promise<ActionResult>;
  watchStatus(): Promise<WatchStatus>;
  watchFix(): Promise<ActionResult>;
  backupNow(): Promise<ActionResult>;
  listBackups(): Promise<unknown[]>;
  openCfgFolder(): Promise<ActionResult>;
  openExternal(url: string): Promise<ActionResult>;
  updaterStatus(): Promise<UpdaterStatus>;
  updaterCheck(): Promise<UpdaterStatus>;
  updaterInstall(): Promise<boolean>;
  onUpdaterStatus(callback: (status: UpdaterStatus) => void): () => void;
  windowAction(action: 'minimize' | 'maximize' | 'close'): void;
  onAppRefresh(callback: () => void): () => void;
  onAppEvent(callback: (event: { type: string; kind?: NotifyKind; text: string }) => void): () => void;
}

declare global {
  interface Window {
    fntune?: FntuneApi;
  }
}
