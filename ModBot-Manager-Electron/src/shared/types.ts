export type ServerType = 'fabric' | 'forge' | 'neoforge' | 'vanilla';

export interface Settings {
  modbot_dir: string;
  mods_dir: string;
  host: string;
  port: number | null;
  version: string;
  server_type: ServerType;
  bot_count: number;
  max_bots: number;
  run_seconds: number;
  stagger_ms: number;
  random_name_length: number;
  names: string[];
  common_names: string[];
  auth_enabled: boolean;
  jump_enabled: boolean;
  jump_interval_s: number;
  roam_enabled: boolean;
  roam_radius: number;
  greet_enabled: boolean;
  greeting: string;
}

export interface ModInfo {
  file: string;
  loader: string;
  id: string;
  name: string;
  version: string;
}

export interface BotRowDto {
  name: string;
  state: string;
  progress: number;
  last_event: string;
  time: string;
  error: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  startup_errors: string[];
}

export interface BehaviorDto {
  ready: boolean;
  reason: string;
}

export interface StatusSnapshot {
  state: string;
  status: string;
  message: string;
  error?: string;
  elapsed: string;
  remaining: string;
  rows: BotRowDto[];
  mods_count: number;
  name_preview: string;
  config_path: string;
  startup_errors: string[];
  behavior: BehaviorDto;
  run_active: boolean;
  starting: boolean;
  scan_in_flight: boolean;
  upload_in_flight: boolean;
  restart_pending: boolean;
}

export interface BootstrapDto {
  settings: Settings;
  config_path: string;
  mods: ModInfo[];
  validation: ValidationResult;
  status: StatusSnapshot;
}

export interface LogEntry {
  id: number;
  time: string;
  level: 'info' | 'warn' | 'error';
  bot: string;
  source: string;
  text: string;
}

export interface StartRunRequest {
  settings: Settings;
  register_password: string;
  login_password: string;
}

export interface ManagerApi {
  getBootstrap(): Promise<BootstrapDto>;
  saveConfig(settings: Settings): Promise<ValidationResult>;
  validate(settings: Settings): Promise<ValidationResult>;
  generateNames(length: number, count: number, existing: string[]): Promise<string[]>;
  startRun(request: StartRunRequest): Promise<{ ok: boolean; error?: string }>;
  stopAll(): Promise<void>;
  restart(): Promise<void>;
  sendChat(message: string): Promise<{ ok: boolean; error?: string }>;
  scanMods(): Promise<void>;
  uploadMods(paths: string[]): Promise<{ count: number; messages: string[] }>;
  pickModFiles(): Promise<string[]>;
  onStatus(cb: (status: StatusSnapshot) => void): () => void;
  onLog(cb: (entry: LogEntry) => void): () => void;
  onMods(cb: (mods: ModInfo[]) => void): () => void;
  onToast(cb: (msg: { kind: 'info' | 'error'; text: string }) => void): () => void;
}
