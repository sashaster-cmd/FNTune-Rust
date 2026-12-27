import type { FntuneApi } from '../types';
import { createMockApi } from './mock';

export const isDemo = typeof window !== 'undefined' && !window.fntune;
export const api: FntuneApi = (typeof window !== 'undefined' && window.fntune) || createMockApi();

export function formatTime(timestamp: number): string {
  const d = new Date(timestamp);
  const now = new Date();
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Сегодня, ${time}`;
  return `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}, ${time}`;
}

export const GOAL_LABEL: Record<string, string> = {
  fps: 'Максимум FPS',
  balanced: 'Баланс',
  visibility: 'Видимость',
  quality: 'Картинка',
};

export const BRANCH_LABEL: Record<string, string> = {
  unity: 'Обычный Rust',
  'new-engine': 'Бета new-engine',
  both: 'Обе ветки',
};

export const FLAG_KIND_LABEL: Record<string, string> = {
  works: 'Работает',
  new: 'Новый движок',
  myth: 'Миф',
  removed: 'Удалено',
};

export const RISK_LABEL: Record<string, string> = {
  low: 'Низкий риск',
  medium: 'Средний риск',
  high: 'Высокий риск',
};

export const RISK_TONE: Record<string, 'ok' | 'warn' | 'danger'> = {
  low: 'ok',
  medium: 'warn',
  high: 'danger',
};
