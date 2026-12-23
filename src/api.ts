export function initData(): string {
  const tg = (window as any).Telegram?.WebApp;
  if (tg?.initData) return tg.initData;
  // Telegram также кладёт подпись в адрес при открытии кнопкой (search или hash).
  const fromSearch = new URLSearchParams(window.location.search).get('tgWebAppData');
  if (fromSearch) return fromSearch;
  const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
  if (hash) {
    const fromHash = new URLSearchParams(hash).get('tgWebAppData');
    if (fromHash) return fromHash;
  }
  return '';
}

// Параметр запуска Mini App: из ссылки t.me/... ?startapp=... или из обычного адреса ?project=12.
export function getStartParam(): string {
  try {
    const tg = (window as any).Telegram?.WebApp;
    const fromTg = tg?.initDataUnsafe?.start_param;
    if (fromTg) return String(fromTg);
    const q = new URLSearchParams(window.location.search);
    return q.get('tgWebAppStartParam') || q.get('startapp') || (q.get('project') ? `project_${q.get('project')}` : '');
  } catch { return ''; }
}

// Короткий тактильный отклик. Работает только там, где Telegram поддерживает HapticFeedback.
let lastHapticAt = 0;
export function haptic(kind: 'light' | 'success' | 'error' = 'light') {
  try {
    const h = (window as any).Telegram?.WebApp?.HapticFeedback;
    if (!h) return;
    const now = Date.now();
    if (now - lastHapticAt < 120) return; // не спамим откликами
    lastHapticAt = now;
    if (kind === 'success' && h.notificationOccurred) h.notificationOccurred('success');
    else if (kind === 'error' && h.notificationOccurred) h.notificationOccurred('error');
    else if (h.impactOccurred) h.impactOccurred('light');
  } catch { /* не Telegram */ }
}

export function getSessionToken(): string {
  try { return localStorage.getItem('buildmate_session') || ''; } catch { return ''; }
}
export function setSessionToken(token: string) {
  try { localStorage.setItem('buildmate_session', token); } catch { /* private window */ }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...options,
    headers: {
      'content-type': 'application/json',
      'x-telegram-init-data': initData(),
      ...(getSessionToken() ? { 'x-session-token': getSessionToken() } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Ошибка запроса') as Error & { debug?: string; status?: number };
    err.status = res.status;
    const raw = initData();
    err.debug = `Подпись: ${raw ? `есть (${raw.length} симв.)` : 'нет'} · Клиент: ${(window as any).Telegram?.WebApp?.platform || 'не Telegram'}`;
    throw err;
  }
  return data as T;
}

export interface PublicUser { id: number; name: string; username: string | null; about: string; skills: string[]; }
export interface Position { id: number; title: string; description: string; isOpen: boolean; skills: string[]; }
export interface Project {
  id: number; title: string; description: string; isOpen: boolean; ownerId: number;
  owner: PublicUser | null; membersCount: number; matchedSkills: string[]; positions: Position[];
  members: { id: number; name: string }[]; reviewedIds: number[];
}
export interface Activity {
  applications: any[]; invitations: any[]; myProjects: Project[]; memberships: Project[];
}

export type HelpType = 'need' | 'offer' | 'feedback';
export const HELP_TYPES: { value: HelpType; label: string }[] = [
  { value: 'need', label: 'Нужна помощь' },
  { value: 'offer', label: 'Могу помочь' },
  { value: 'feedback', label: 'Нужен фидбек' },
];
export const helpTypeRu = (t: string) => HELP_TYPES.find((x) => x.value === t)?.label || 'Помощь';

export interface HelpPost {
  id: number; type: HelpType; title: string; description: string; link: string; isOpen: boolean;
  authorId: number; author: PublicUser | null; skills: string[]; matchedSkills: string[];
  responsesCount: number; createdAt: string;
}
export interface HelpResponse {
  id: number; authorId: number; author: PublicUser | null; text: string; createdAt: string; threadId: number | null;
}
export interface HelpDetail { post: HelpPost; responses: HelpResponse[]; isOwner: boolean; }

export interface RelayThread {
  id: number; kind: string; refId: number; other: { id: number; name: string; username: string | null };
  title: string; subtitle: string; projectId: number | null; helpPostId: number | null;
  lastMessage: { text: string; mine: boolean; createdAt: string } | null; unread: number; updatedAt: string;
}
export interface RelayMessage { id: number; senderId: number; mine: boolean; text: string; createdAt: string; readAt: string | null; }
export interface RelayDialog {
  thread: Omit<RelayThread, 'lastMessage' | 'unread' | 'updatedAt'>;
  messages: RelayMessage[]; canWrite: boolean;
}
export interface Review {
  id: number; projectId: number; projectTitle: string; author: PublicUser | null; text: string; createdAt: string; mine: boolean;
}

export const SKILL_SUGGESTIONS = [
  'JavaScript', 'TypeScript', 'Python', 'React', 'Node.js', 'Java', 'Go', 'Flutter', 'SQL',
  'Дизайн', 'UI/UX', 'Figma', 'Маркетинг', 'SMM', 'Копирайтинг', 'Видео',
  'Тестирование', 'DevOps', 'Telegram-боты', 'AI',
];
