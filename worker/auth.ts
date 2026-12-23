// Авторизация Worker: подпись Telegram initData, сессия по коду из бота, уведомления ботом.
import { err, json } from './http';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  BOT_TOKEN?: string;
  WEBHOOK_SECRET?: string;
  MODERATION_CHAT_ID?: string;
  MODERATOR_IDS?: string; // comma-separated Telegram IDs
  APP_URL?: string;
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function sha256hex(data: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Сравнение строк за постоянное время: не даёт подобрать подпись по времени ответа.
// Используется и для подписи initData, и для секрета webhook.
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return atob(s); };
// Сессионный токен (запасной вход по коду из бота): подпись ключом из BOT_TOKEN, срок 30 дней.
async function makeSession(telegramId: number, token: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
  const payload = b64url(JSON.stringify({ t: telegramId, e: exp }));
  const key = await hmac('BuildMateSession', token);
  return `${payload}.${await hmac(key, payload)}`;
}
async function verifySession(session: string, token: string): Promise<number | null> {
  const [payload, sig] = session.split('.');
  if (!payload || !sig || !token) return null;
  const key = await hmac('BuildMateSession', token);
  if (!safeEqual(await hmac(key, payload), sig)) return null;
  try {
    const data = JSON.parse(unb64url(payload));
    if (!data.t || data.e < Math.floor(Date.now() / 1000)) return null;
    return Number(data.t);
  } catch { return null; }
}

// Verify Telegram Mini App initData per https://core.telegram.org/bots/webapps#validating-data-received-in-the-mini-app
async function verifyInitData(initData: string, token: string): Promise<Record<string, string> | null> {
  if (!initData || !token) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const keys = [...params.keys()].sort();
  const dataCheckString = keys.map((k) => `${k}=${params.get(k)}`).join('\n');
  const secretKey = await hmac('WebAppData', token);
  const expected = await hmac(secretKey, dataCheckString);
  if (!safeEqual(expected, hash)) return null;
  const authDate = Number(params.get('auth_date') || 0);
  // Окно подписи — 24 часа: клиент шлёт initData с каждым запросом, Telegram обновляет его при каждом открытии приложения.
  // Украденный initData приносит пользу только сутки. Пользователи входа по коду защищены сессией на 30 дней отдельно.
  if (!authDate || Math.abs(Date.now() / 1000 - authDate) > 24 * 3600) return null;
  return Object.fromEntries(params.entries());
}

async function telegram(method: string, body: Record<string, unknown>, env: Env): Promise<Response> {
  if (!env.BOT_TOKEN) return new Response('no bot token', { status: 500 });
  return fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
async function notify(telegramId: number | null | undefined, text: string, env: Env, replyMarkup?: Record<string, unknown>) {
  if (!telegramId || !env.BOT_TOKEN) return;
  try {
    const body: Record<string, unknown> = { chat_id: telegramId, text };
    if (replyMarkup) body.reply_markup = replyMarkup;
    await telegram('sendMessage', body, env);
  } catch { /* best effort */ }
}

// Меню команд и кнопка «Меню» (Mini App) настраиваются один раз на изолят через Bot API.
// Служебные /blocked и /unblock в общий список не попадают.
let botSetupDone = false;
let botSetupPromise: Promise<void> | null = null;
async function setupBot(env: Env): Promise<void> {
  // У локального фейкового токена длина меньше настоящего — не шлём лишние запросы.
  if (botSetupDone || !env.BOT_TOKEN || env.BOT_TOKEN.length < 30 || !env.APP_URL) return;
  if (botSetupPromise) return botSetupPromise;
  botSetupPromise = (async () => {
    try {
      const commands = [
        { command: 'start', description: 'Открыть BuildMate' },
        { command: 'login', description: 'Получить код входа' },
        { command: 'help', description: 'Справка и команды' },
      ];
      const r1 = await telegram('setMyCommands', { commands }, env);
      if (!r1.ok) return;
      const r2 = await telegram('setChatMenuButton', {
        menu_button: { type: 'web_app', text: 'Открыть BuildMate', web_app: { url: env.APP_URL } },
      }, env);
      if (r2.ok) botSetupDone = true;
    } catch { /* попробуем при следующем запросе */ }
    finally { botSetupPromise = null; }
  })();
  return botSetupPromise;
}

interface Ctx { env: Env; user: any; }
async function ensureUser(env: Env, tg: any) {
  let user = await env.DB.prepare('SELECT * FROM users WHERE telegram_id = ?').bind(tg.id).first();
  // Удалённый профиль не восстанавливаем: старая подпись и старый сессионный токен получают 401,
  // новый аккаунт не создаётся. Запись с telegram_id остаётся, is_deleted = 1.
  if ((user as any)?.is_deleted) return err('Профиль удалён', 401);
  if (!user) {
    // INSERT OR IGNORE: параллельные запросы при первом входе не должны падать на UNIQUE — побеждает один, остальные читают строку.
    await env.DB.prepare('INSERT OR IGNORE INTO users (telegram_id, username, first_name) VALUES (?, ?, ?)').bind(tg.id, tg.username || null, tg.first_name || '').run();
    user = await env.DB.prepare('SELECT * FROM users WHERE telegram_id = ?').bind(tg.id).first();
    if ((user as any)?.is_deleted) return err('Профиль удалён', 401);
  } else {
    await env.DB.prepare('UPDATE users SET username = COALESCE(?, username), first_name = COALESCE(NULLIF(?, \'\'), first_name), updated_at = datetime(\'now\') WHERE telegram_id = ?').bind(tg.username || null, tg.first_name || '', tg.id).run();
    user = await env.DB.prepare('SELECT * FROM users WHERE telegram_id = ?').bind(tg.id).first();
  }
  if ((user as any).is_blocked) return err('Доступ заблокирован', 403);
  return user;
}
async function auth(req: Request, env: Env): Promise<Ctx | Response> {
  const initData = req.headers.get('x-telegram-init-data') || '';
  const parsed = initData ? await verifyInitData(initData, env.BOT_TOKEN || '') : null;
  if (parsed?.user) {
    try {
      const tg = JSON.parse(parsed.user);
      if (tg?.id) { const user = await ensureUser(env, tg); if (user instanceof Response) return user; return { env, user }; }
    } catch { /* fallback ниже */ }
  }
  // Запасной вход: сессия по коду из бота (/login). Работает, если клиент не передал подпись.
  const session = req.headers.get('x-session-token') || '';
  const telegramId = session ? await verifySession(session, env.BOT_TOKEN || '') : null;
  if (telegramId) { const user = await ensureUser(env, { id: telegramId }); if (user instanceof Response) return user; return { env, user }; }
  return err('Нужна авторизация Telegram', 401);
}
// Защита от перебора кода: не больше 10 неверных попыток за 10 минут с одного IP.
const LOGIN_FAIL_LIMIT = 10;
const LOGIN_FAIL_WINDOW = 600;
async function recordLoginFailure(env: Env, ip: string, now: number) {
  await env.DB.prepare('DELETE FROM login_attempts WHERE created_at < ?').bind(now - LOGIN_FAIL_WINDOW).run();
  await env.DB.prepare('INSERT INTO login_attempts (ip, created_at) VALUES (?, ?)').bind(ip, now).run();
}
async function authByCode(req: Request, env: Env): Promise<Response> {
  let b: any; try { b = await req.json(); } catch { return err('Некорректный запрос'); }
  const code = String(b?.code || '').trim();
  if (!/^\d{6}$/.test(code) || !env.BOT_TOKEN) return err('Введите 6 цифр из бота', 401);
  const now = Math.floor(Date.now() / 1000);
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  const fails = await env.DB.prepare('SELECT COUNT(*) AS c FROM login_attempts WHERE ip = ? AND created_at >= ?').bind(ip, now - LOGIN_FAIL_WINDOW).first<{ c: number }>();
  if ((fails?.c || 0) >= LOGIN_FAIL_LIMIT) return err('Слишком много неверных попыток. Попробуйте через 10 минут.', 429);
  const codeHash = await sha256hex(code);
  const row = await env.DB.prepare('SELECT * FROM login_codes WHERE code_hash = ?').bind(codeHash).first<any>();
  if (!row || row.used || row.expires_at < now) {
    await recordLoginFailure(env, ip, now);
    return err('Код не найден или истёк. Отправьте /login боту ещё раз.', 401);
  }
  // Помечаем код использованным одним запросом: из двух одновременных запросов пройдёт только один.
  const upd = await env.DB.prepare('UPDATE login_codes SET used = 1, attempts = attempts + 1 WHERE code_hash = ? AND used = 0').bind(codeHash).run();
  if (!upd.meta.changes) {
    await recordLoginFailure(env, ip, now);
    return err('Код уже использован. Отправьте /login боту ещё раз.', 401);
  }
  const user = await ensureUser(env, { id: row.telegram_id });
  if (user instanceof Response) {
    await recordLoginFailure(env, ip, now);
    return user;
  }
  await env.DB.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run();
  return json({ ok: true, token: await makeSession(row.telegram_id, env.BOT_TOKEN) });
}

export { auth, authByCode, notify, setupBot, sha256hex, telegram };
export type { Ctx };
