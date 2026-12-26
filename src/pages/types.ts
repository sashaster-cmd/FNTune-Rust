import type { AppState, Bootstrap, PageId } from '../types';

export type NotifyKind = 'ok' | 'error' | 'info' | 'warning';

export interface PageProps {
  boot: Bootstrap;
  isDemo: boolean;
  updateState: (patch: Partial<AppState>) => void;
  flushState: () => Promise<void>;
  refresh: () => Promise<void>;
  navigate: (page: PageId) => void;
  notify: (kind: NotifyKind, text: string) => void;
}
