// BuildMate backend: Telegram Mini App API + bot webhook on Cloudflare Workers + D1.
import { err, json } from './http';
import { auth, authByCode, notify, safeEqual, setupBot, sha256hex, telegram } from './auth';
import type { Ctx, Env } from './auth';

const SKILL_MAX_COUNT = 30;
const SKILL_MAX_LEN = 30;
const PROJECT_TITLE_MAX = 49;
// Навык в нормальном виде: без лишних пробелов, с сохранением регистра первого ввода.
// Одинаковые навыки без учёта регистра считаются одним.
function normalizeSkill(s: string): string {
  return s.trim().replace(/\s+/g, ' ').slice(0, SKILL_MAX_LEN);
}
function cleanSkills(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Map<string, string>();
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const n = normalizeSkill(item);
    if (n) seen.set(n.toLowerCase(), n);
  }
  return [...seen.values()];
}
// Проверка лимитов навыков: не больше 30 штук, каждый не длиннее 30 символов.
function skillsError(input: unknown): string | null {
  if (!Array.isArray(input)) return null;
  for (const item of input) {
    if (typeof item === 'string' && normalizeSkill(item) && item.trim().replace(/\s+/g, ' ').length > SKILL_MAX_LEN) return 'Навык короче 30 символов: уберите лишнее';
  }
  if (cleanSkills(input).length > SKILL_MAX_COUNT) return 'Не больше 30 навыков';
  return null;
}
function projectInputError(b: any): string | null {
  const title = String(b.title || '').trim();
  if (!title) return 'Укажите название проекта';
  if (title.length > PROJECT_TITLE_MAX) return 'Название проекта до 49 символов';
  if (!String(b.description || '').trim()) return 'Добавьте описание проекта';
  const positions = Array.isArray(b.positions) ? b.positions.filter((p: any) => p && (p.id || String(p.title || '').trim() || String(p.description || '').trim() || (Array.isArray(p.skills) && p.skills.length))) : [];
  if (!positions.length) return 'Добавьте хотя бы одну позицию';
  if (positions.length > 10) return 'Не более 10 позиций';
  for (const pos of positions) {
    if (!String(pos.title || '').trim()) return 'Заполните название каждой позиции';
    if (!String(pos.description || '').trim()) return 'Заполните описание каждой позиции';
    const skErr = skillsError(pos.skills);
    if (skErr) return skErr;
    if (!cleanSkills(pos.skills).length) return 'Добавьте навык к каждой позиции';
  }
  return null;
}


async function skillIds(db: D1Database, skills: string[]): Promise<number[]> {
  const ids: number[] = [];
  for (const s of skills) {
    await db.prepare('INSERT OR IGNORE INTO skills (name) VALUES (?)').bind(s).run();
    const row = await db.prepare('SELECT id FROM skills WHERE name = ?').bind(s).first<{ id: number }>();
    if (row) ids.push(row.id);
  }
  return ids;
}

async function publicUser(db: D1Database, id: number) {
  const u = await db.prepare('SELECT id, username, first_name, about, is_deleted FROM users WHERE id = ?').bind(id).first<any>();
  if (!u) return null;
  // У удалённого профиля навыки не отдаём никогда — даже если строки user_skills по какой-то причине остались.
  const skills = u.is_deleted ? [] : (await db.prepare('SELECT s.name FROM skills s JOIN user_skills us ON us.skill_id = s.id WHERE us.user_id = ? ORDER BY s.name').bind(id).all<{ name: string }>()).results.map((r) => r.name);
  return { id: u.id, name: u.is_deleted ? 'Удалённый участник' : (u.first_name || 'Участник'), username: u.is_deleted ? null : u.username, about: u.is_deleted ? '' : (u.about || ''), skills };
}

async function projectCard(db: D1Database, p: any, forUserId?: number) {
  const positions = await db.prepare(`
    SELECT pp.id, pp.title, pp.description, pp.is_open,
      (SELECT GROUP_CONCAT(s.name, ', ') FROM skills s JOIN position_skills ps ON ps.skill_id = s.id WHERE ps.position_id = pp.id) AS skills
    FROM project_positions pp WHERE pp.project_id = ? ORDER BY pp.id`).bind(p.id).all<any>();
  let matchedSkills: string[] = [];
  if (forUserId) {
    const m = await db.prepare(`
      SELECT DISTINCT s.name FROM skills s
      JOIN user_skills us ON us.skill_id = s.id AND us.user_id = ?
      JOIN position_skills ps ON ps.skill_id = s.id
      JOIN project_positions pp ON pp.id = ps.position_id AND pp.project_id = ? AND pp.is_open = 1
      ORDER BY s.name`).bind(forUserId, p.id).all<{ name: string }>();
    matchedSkills = m.results.map((r) => r.name);
  }
  const owner = await publicUser(db, p.owner_id);
  const membersCount = await db.prepare('SELECT COUNT(*) AS c FROM project_members WHERE project_id = ?').bind(p.id).first<{ c: number }>();
  const team = await db.prepare(`SELECT u.id, u.first_name, u.is_deleted FROM project_members m JOIN users u ON u.id = m.user_id WHERE m.project_id = ? ORDER BY m.joined_at, u.id`).bind(p.id).all<any>();
  let reviewedIds: number[] = [];
  if (forUserId) {
    const rv = await db.prepare('SELECT target_id FROM reviews WHERE project_id = ? AND author_id = ?').bind(p.id, forUserId).all<{ target_id: number }>();
    reviewedIds = rv.results.map((r) => r.target_id);
  }
  return {
    id: p.id, title: p.title, description: p.description, isOpen: !!p.is_open, ownerId: p.owner_id,
    owner, membersCount: membersCount?.c || 0, matchedSkills,
    members: team.results.map((x) => ({ id: x.id, name: x.is_deleted ? 'Удалённый участник' : (x.first_name || 'Участник') })),
    reviewedIds,
    positions: positions.results.map((x) => ({ id: x.id, title: x.title, description: x.description, isOpen: !!x.is_open, skills: x.skills ? x.skills.split(', ') : [] })),
  };
}

async function todayCount(db: D1Database, table: string, col: string, userId: number): Promise<number> {
  const r = await db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${col} = ? AND date(created_at) = date('now')`).bind(userId).first<{ c: number }>();
  return r?.c || 0;
}

// ---- Help Exchange / Relay / следы сотрудничества ----
const HELP_TYPES = ['need', 'offer', 'feedback'];
const HELP_TYPE_LABEL: Record<string, string> = { need: 'Нужна помощь', offer: 'Могу помочь', feedback: 'Нужен фидбек' };
const RELAY_KINDS = ['application', 'invitation', 'help'];
const helpTypeOf = (v: unknown): string => (typeof v === 'string' && HELP_TYPES.includes(v) ? v : '');

// Общие поля диалога для списка чатов и экрана чата.
const relayThreadInfo = (t: any, ctx: any) => ({
  id: t.id, kind: t.kind, refId: t.ref_id,
  other: { id: ctx.other.id, name: ctx.other.name, username: ctx.other.username },
  title: ctx.title, subtitle: ctx.subtitle, projectId: ctx.projectId, helpPostId: ctx.helpPostId,
});

async function isActiveUser(db: D1Database, id: number): Promise<boolean> {
  const st = await db.prepare('SELECT is_blocked, is_deleted FROM users WHERE id = ?').bind(id).first<any>();
  return !!st && !st.is_blocked && !st.is_deleted;
}

async function helpCard(db: D1Database, p: any, forUserId?: number) {
  const author = await publicUser(db, p.author_id);
  const skills = await db.prepare('SELECT s.name FROM skills s JOIN help_post_skills hs ON hs.skill_id = s.id WHERE hs.post_id = ? ORDER BY s.name').bind(p.id).all<{ name: string }>();
  const cnt = await db.prepare('SELECT COUNT(*) AS c FROM help_responses WHERE post_id = ?').bind(p.id).first<{ c: number }>();
  let matchedSkills: string[] = [];
  if (forUserId) {
    const m = await db.prepare(`
      SELECT DISTINCT s.name FROM skills s
      JOIN user_skills us ON us.skill_id = s.id AND us.user_id = ?
      JOIN help_post_skills hs ON hs.skill_id = s.id AND hs.post_id = ?
      ORDER BY s.name`).bind(forUserId, p.id).all<{ name: string }>();
    matchedSkills = m.results.map((r) => r.name);
  }
  return {
    id: p.id, type: p.type, title: p.title, description: p.description, link: p.link || '', isOpen: !!p.is_open,
    authorId: p.author_id, author, skills: skills.results.map((r) => r.name), matchedSkills,
    responsesCount: cnt?.c || 0, createdAt: p.created_at,
  };
}

async function relayContext(db: D1Database, t: any, uid: number) {
  const otherId = t.user_a_id === uid ? t.user_b_id : t.user_a_id;
  const other = await publicUser(db, otherId) || { id: otherId, name: 'Удалённый участник', username: null, about: '', skills: [] };
  let title = 'Диалог';
  let subtitle = '';
  let projectId: number | null = null;
  let helpPostId: number | null = null;
  if (t.kind === 'application') {
    const row = await db.prepare(`SELECT a.project_id, p.title AS project_title, pp.title AS position_title FROM project_applications a JOIN projects p ON p.id = a.project_id JOIN project_positions pp ON pp.id = a.position_id WHERE a.id = ?`).bind(t.ref_id).first<any>();
    if (row) { title = `Заявка · ${row.project_title}`; subtitle = `Позиция «${row.position_title}»`; projectId = row.project_id; }
    else { title = 'Заявка · проект удалён'; }
  } else if (t.kind === 'invitation') {
    const row = await db.prepare(`SELECT i.project_id, p.title AS project_title, pp.title AS position_title FROM project_invitations i JOIN projects p ON p.id = i.project_id JOIN project_positions pp ON pp.id = i.position_id WHERE i.id = ?`).bind(t.ref_id).first<any>();
    if (row) { title = `Приглашение · ${row.project_title}`; subtitle = `Позиция «${row.position_title}»`; projectId = row.project_id; }
    else { title = 'Приглашение · проект удалён'; }
  } else if (t.kind === 'help') {
    const row = await db.prepare(`SELECT r.post_id, h.title, h.type FROM help_responses r JOIN help_posts h ON h.id = r.post_id WHERE r.id = ?`).bind(t.ref_id).first<any>();
    if (row) { title = `Помощь · ${row.title}`; subtitle = HELP_TYPE_LABEL[row.type] || ''; helpPostId = row.post_id; }
    else { title = 'Помощь'; }
  }
  return { other, title, subtitle, projectId, helpPostId };
}

// Экранируем символы LIKE (! % _): они ищутся как обычные символы, а не подстановочные. Escape-символ в SQL — '!', а не '\': обратный слэш «съедается» внутри шаблонной строки.
// Запрос обрезается по краям и приводится к нижнему регистру.
function searchQ(url: URL): string {
  return (url.searchParams.get('q') || '').trim().toLowerCase().replace(/[!%_]/g, (c) => '!' + c);
}

async function route(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method;
  // /webhook обрабатываем только POST от Telegram. Остальные методы — 405, без обращения к статике (иначе 500).
  if (!path.startsWith('/api/')) {
    if (path === '/webhook') return req.method === 'POST' ? webhook(req, env) : err('Метод не разрешён', 405);
    return env.ASSETS.fetch(req);
  }
  if (path === '/api/auth/code' && method === 'POST') return authByCode(req, env);

  const a = await auth(req, env);
  if (a instanceof Response) return a;
  const { user } = a as Ctx;
  const uid = user.id as number;
  const body = async (): Promise<any> => { try { return await req.json(); } catch { return {}; } };

  // ---- Me / profile ----
  if (path === '/api/me' && method === 'GET') return json(await publicUser(env.DB, uid));
  if (path === '/api/me' && method === 'PUT') {
    const b = await body();
    const name = String(b.name || '').trim().slice(0, 80);
    const about = String(b.about || '').trim().slice(0, 500);
    // Все поля обязательны: имя, «О себе» и хотя бы один навык.
    if (!name) return err('Укажите имя');
    if (!about) return err('Заполните «О себе»');
    const skErr = skillsError(b.skills);
    if (skErr) return err(skErr);
    const skills = cleanSkills(b.skills);
    if (!skills.length) return err('Добавьте хотя бы один навык');
    await env.DB.prepare('UPDATE users SET first_name = ?, about = ?, updated_at = datetime(\'now\') WHERE id = ?').bind(name, about, uid).run();
    await env.DB.prepare('DELETE FROM user_skills WHERE user_id = ?').bind(uid).run();
    const ids = await skillIds(env.DB, skills);
    for (const id of ids) await env.DB.prepare('INSERT OR IGNORE INTO user_skills (user_id, skill_id) VALUES (?, ?)').bind(uid, id).run();
    return json(await publicUser(env.DB, uid));
  }
  if (path === '/api/me' && method === 'DELETE') {
    // Личные данные убираем. telegram_id оставляем: по нему ensureUser узнаёт удалённый профиль и отвечает 401,
    // поэтому старая подпись и старый сессионный токен сразу перестают работать. Проекты остаются без автора.
    await env.DB.prepare('UPDATE users SET first_name = ?, about = ?, username = NULL, is_deleted = 1 WHERE id = ?').bind('Удалённый участник', '', uid).run();
    await env.DB.prepare('DELETE FROM user_skills WHERE user_id = ?').bind(uid).run();
    await env.DB.prepare('DELETE FROM project_members WHERE user_id = ?').bind(uid).run();
    await env.DB.prepare("UPDATE project_applications SET status = 'rejected' WHERE applicant_id = ? AND status IN ('pending','accepted_by_owner')").bind(uid).run();
    await env.DB.prepare("UPDATE project_invitations SET status = 'rejected' WHERE invitee_id = ? AND status = 'pending'").bind(uid).run();
    return json({ ok: true });
  }

  // ---- Catalogs ----
  if (path === '/api/users' && method === 'GET') {
    const q = searchQ(url);
    const skill = normalizeSkill(url.searchParams.get('skill') || '');
    const rows = await env.DB.prepare(`
      SELECT DISTINCT u.id FROM users u
      LEFT JOIN user_skills us ON us.user_id = u.id
      LEFT JOIN skills s ON s.id = us.skill_id
      WHERE u.is_deleted = 0 AND u.is_blocked = 0 AND u.id != ?
      AND (? = '' OR lower(u.first_name) LIKE '%' || ? || '%' ESCAPE '!' OR lower(COALESCE(u.username,'')) LIKE '%' || ? || '%' ESCAPE '!')
      AND (? = '' OR s.name = ?)
      ORDER BY u.id DESC LIMIT 100`).bind(uid, q, q, q, skill, skill).all<{ id: number }>();
    const out = [];
    for (const r of rows.results) { const u = await publicUser(env.DB, r.id); if (u) out.push(u); }
    return json(out);
  }
  const userMatch = path.match(/^\/api\/users\/(\d+)$/);
  if (userMatch && method === 'GET') {
    const id = Number(userMatch[1]);
    const blocked = await env.DB.prepare('SELECT is_blocked FROM users WHERE id = ?').bind(id).first<{ is_blocked: number }>();
    if (blocked?.is_blocked) return err('Участник не найден', 404);
    const u = await publicUser(env.DB, id);
    return u ? json(u) : err('Участник не найден', 404);
  }

  if (path === '/api/projects' && method === 'GET') {
    const q = searchQ(url);
    const rows = await env.DB.prepare(`
      SELECT DISTINCT p.* FROM projects p
      JOIN users u ON u.id = p.owner_id AND u.is_blocked = 0 AND u.is_deleted = 0
      LEFT JOIN project_positions pp ON pp.project_id = p.id
      LEFT JOIN position_skills ps ON ps.position_id = pp.id
      LEFT JOIN skills s ON s.id = ps.skill_id
      WHERE p.is_open = 1
      AND (? = '' OR lower(p.title) LIKE '%' || ? || '%' ESCAPE '!' OR lower(p.description) LIKE '%' || ? || '%' ESCAPE '!')
      ORDER BY p.id DESC LIMIT 100`).bind(q, q, q).all<any>();
    const out = [];
    for (const p of rows.results) out.push(await projectCard(env.DB, p, uid));
    return json(out);
  }
  if (path === '/api/projects' && method === 'POST') {
    const b = await body();
    const inputErr = projectInputError(b);
    if (inputErr) return err(inputErr);
    const title = String(b.title || '').trim();
    const description = String(b.description || '').trim().slice(0, 500);
    const positions = (b.positions as any[]).filter((p: any) => p && String(p.title || '').trim());
    // Защита от двойного создания: тот же автор + то же название и описание за последнюю минуту — вернуть существующий проект.
    const dupRecent = await env.DB.prepare("SELECT * FROM projects WHERE owner_id = ? AND title = ? AND description = ? AND created_at >= datetime('now', '-60 seconds') LIMIT 1").bind(uid, title, description).first<any>();
    if (dupRecent) return json(await projectCard(env.DB, dupRecent), 200);
    const res = await env.DB.prepare('INSERT INTO projects (owner_id, title, description) VALUES (?, ?, ?)').bind(uid, title, description).run();
    const projectId = Number(res.meta.last_row_id);
    // Двойной запрос в одну миллисекунду: побеждает более ранний проект, поздний дубль удаляется.
    const twin = await env.DB.prepare("SELECT * FROM projects WHERE owner_id = ? AND title = ? AND description = ? AND id < ? AND created_at >= datetime('now', '-60 seconds') LIMIT 1").bind(uid, title, description, projectId).first<any>();
    if (twin) {
      await env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(projectId).run();
      return json(await projectCard(env.DB, twin), 200);
    }
    for (const pos of positions) {
      const pr = await env.DB.prepare('INSERT INTO project_positions (project_id, title, description, is_open) VALUES (?, ?, ?, ?)').bind(projectId, String(pos.title).trim().slice(0, 120), String(pos.description || '').trim().slice(0, 500), pos.isOpen === false ? 0 : 1).run();
      const ids = await skillIds(env.DB, cleanSkills(pos.skills));
      for (const id of ids) await env.DB.prepare('INSERT OR IGNORE INTO position_skills (position_id, skill_id) VALUES (?, ?)').bind(Number(pr.meta.last_row_id), id).run();
    }
    return json(await projectCard(env.DB, await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(projectId).first()), 201);
  }

  const projMatch = path.match(/^\/api\/projects\/(\d+)(?:\/(apply|invite|leave|close|open))?$/);
  if (projMatch) {
    const projectId = Number(projMatch[1]);
    const action = projMatch[2];
    const project = await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(projectId).first<any>();
    if (!project) return err('Проект не найден', 404);
    if (!action && method === 'GET') {
      // Закрытый проект виден только владельцу и участникам; для остальных — как несуществующий.
      const owner = await env.DB.prepare('SELECT is_blocked, is_deleted FROM users WHERE id = ?').bind(project.owner_id).first<any>();
      const ownerHidden = !owner || owner.is_blocked || owner.is_deleted;
      const member = await env.DB.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').bind(projectId, uid).first();
      const canSeeClosed = project.owner_id === uid || !!member;
      if ((ownerHidden && project.owner_id !== uid) || (!project.is_open && !canSeeClosed)) return err('Проект не найден', 404);
      return json(await projectCard(env.DB, project, uid));
    }
    if (!action && method === 'PUT') {
      if (project.owner_id !== uid) return err('Только владелец может редактировать проект', 403);
      const b = await body();
      const inputErr = projectInputError(b);
      if (inputErr) return err(inputErr);
      const title = String(b.title || '').trim();
      const description = String(b.description || '').trim().slice(0, 500);
      const positions = (b.positions as any[]).filter((p: any) => p && (p.id || String(p.title || '').trim()));
      await env.DB.prepare("UPDATE projects SET title = ?, description = ?, updated_at = datetime('now') WHERE id = ?").bind(title, description, projectId).run();
      // savedIds собирает ВСЕ позиции, которые должны остаться: старые и только что добавленные.
      // Раньше новые позиции не попадали в список и удалялись тут же после вставки.
      const savedIds: number[] = [];
      for (const pos of positions) {
        const t = String(pos.title || '').trim().slice(0, 120);
        const d = String(pos.description || '').trim().slice(0, 500);
        const pid = Number(pos.id);
        if (pid) {
          const exists = await env.DB.prepare('SELECT id FROM project_positions WHERE id = ? AND project_id = ?').bind(pid, projectId).first();
          if (!exists) continue;
          savedIds.push(pid);
          await env.DB.prepare('UPDATE project_positions SET title = ?, description = ? WHERE id = ?').bind(t, d, pid).run();
          await env.DB.prepare('DELETE FROM position_skills WHERE position_id = ?').bind(pid).run();
          const ids = await skillIds(env.DB, cleanSkills(pos.skills));
          for (const sid of ids) await env.DB.prepare('INSERT OR IGNORE INTO position_skills (position_id, skill_id) VALUES (?, ?)').bind(pid, sid).run();
        } else if (t) {
          const pr = await env.DB.prepare('INSERT INTO project_positions (project_id, title, description, is_open) VALUES (?, ?, ?, 1)').bind(projectId, t, d).run();
          const newId = Number(pr.meta.last_row_id);
          savedIds.push(newId);
          const ids = await skillIds(env.DB, cleanSkills(pos.skills));
          for (const sid of ids) await env.DB.prepare('INSERT OR IGNORE INTO position_skills (position_id, skill_id) VALUES (?, ?)').bind(newId, sid).run();
        }
      }
      // Удаленные в форме позиции реально пропадут из проекта (вместе со своими заявками и приглашениями).
      if (savedIds.length) {
        const placeholders = savedIds.map(() => '?').join(',');
        await env.DB.prepare(`DELETE FROM project_positions WHERE project_id = ? AND id NOT IN (${placeholders})`).bind(projectId, ...savedIds).run();
      } else {
        await env.DB.prepare('DELETE FROM project_positions WHERE project_id = ?').bind(projectId).run();
      }
      return json(await projectCard(env.DB, await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(projectId).first()));
    }
    if (!action && method === 'DELETE') {
      if (project.owner_id !== uid) return err('Только владелец может удалить проект', 403);
      await env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(projectId).run();
      return json({ ok: true });
    }
    if (action === 'close' || action === 'open') {
      if (project.owner_id !== uid) return err('Только владелец может менять набор', 403);
      await env.DB.prepare('UPDATE projects SET is_open = ? WHERE id = ?').bind(action === 'open' ? 1 : 0, projectId).run();
      return json({ ok: true });
    }
    if (action === 'leave' && method === 'POST') {
      const member = await env.DB.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').bind(projectId, uid).first();
      if (!member) return err('Вы не участник проекта');
      await env.DB.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').bind(projectId, uid).run();
      return json({ ok: true });
    }
    if (action === 'apply' && method === 'POST') {
      if (project.owner_id === uid) return err('Нельзя подать заявку на свой проект');
      if (!project.is_open) return err('Набор в проект закрыт');
      const ownerState = await env.DB.prepare('SELECT is_blocked, is_deleted FROM users WHERE id = ?').bind(project.owner_id).first<any>();
      if (!ownerState || ownerState.is_blocked || ownerState.is_deleted) return err('Проект недоступен', 404);
      const alreadyMember = await env.DB.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').bind(projectId, uid).first();
      if (alreadyMember) return err('Вы уже в команде проекта');
      const b = await body();
      const positionId = Number(b.positionId);
      const pos = await env.DB.prepare('SELECT * FROM project_positions WHERE id = ? AND project_id = ? AND is_open = 1').bind(positionId, projectId).first();
      if (!pos) return err('Позиция недоступна', 404);
      const dup = await env.DB.prepare("SELECT id FROM project_applications WHERE position_id = ? AND applicant_id = ? AND status IN ('pending','accepted_by_owner')").bind(positionId, uid).first();
      if (dup) return err('Заявка на эту позицию уже отправлена');
      if ((await todayCount(env.DB, 'project_applications', 'applicant_id', uid)) >= 5) return err('Лимит: не более 5 заявок в сутки', 429);
      // Частичный уникальный индекс не даст создать две активные заявки даже при одновременных запросах.
      const ins = await env.DB.prepare('INSERT OR IGNORE INTO project_applications (project_id, position_id, applicant_id) VALUES (?, ?, ?)').bind(projectId, positionId, uid).run();
      if (!ins.meta.changes) return err('Заявка на эту позицию уже отправлена');
      const appId = Number(ins.meta.last_row_id);
      const owner = await env.DB.prepare('SELECT telegram_id FROM users WHERE id = ?').bind(project.owner_id).first<any>();
      await notify(owner?.telegram_id, `Новая заявка на проект «${project.title}». Откройте BuildMate, раздел «Активность».`, env, decisionKb(env.APP_URL || '', 'activity', 'a', appId));
      return json({ ok: true }, 201);
    }
    if (action === 'invite' && method === 'POST') {
      if (project.owner_id !== uid) return err('Приглашать может только владелец проекта', 403);
      if (!project.is_open) return err('Набор в проект закрыт');
      const b = await body();
      const positionId = Number(b.positionId);
      const inviteeId = Number(b.userId);
      if (inviteeId === uid) return err('Нельзя пригласить самого себя');
      const pos = await env.DB.prepare('SELECT * FROM project_positions WHERE id = ? AND project_id = ? AND is_open = 1').bind(positionId, projectId).first();
      const invitee = await env.DB.prepare('SELECT telegram_id FROM users WHERE id = ? AND is_deleted = 0 AND is_blocked = 0').bind(inviteeId).first<any>();
      if (!pos || !invitee) return err('Позиция или участник недоступны', 404);
      const inviteeMember = await env.DB.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').bind(projectId, inviteeId).first();
      if (inviteeMember) return err('Участник уже в команде проекта');
      if ((await todayCount(env.DB, 'project_invitations', 'sender_id', uid)) >= 10) return err('Лимит: не более 10 приглашений в сутки', 429);
      const dup = await env.DB.prepare("SELECT id FROM project_invitations WHERE position_id = ? AND invitee_id = ? AND status = 'pending'").bind(positionId, inviteeId).first();
      if (dup) return err('Приглашение уже отправлено');
      const ins = await env.DB.prepare('INSERT OR IGNORE INTO project_invitations (project_id, position_id, invitee_id, sender_id) VALUES (?, ?, ?, ?)').bind(projectId, positionId, inviteeId, uid).run();
      if (!ins.meta.changes) return err('Приглашение уже отправлено');
      const invId = Number(ins.meta.last_row_id);
      await notify(invitee.telegram_id, `Вас пригласили в проект «${project.title}». Откройте BuildMate, раздел «Активность».`, env, decisionKb(env.APP_URL || '', 'activity', 'i', invId));
      return json({ ok: true }, 201);
    }
  }

  // ---- Position open/close (owner only) ----
  const posMatch = path.match(/^\/api\/positions\/(\d+)\/toggle$/);
  if (posMatch && method === 'POST') {
    const posId = Number(posMatch[1]);
    const pos = await env.DB.prepare('SELECT pp.id, pp.is_open, p.owner_id FROM project_positions pp JOIN projects p ON p.id = pp.project_id WHERE pp.id = ?').bind(posId).first<any>();
    if (!pos) return err('Позиция не найдена', 404);
    if (pos.owner_id !== uid) return err('Только владелец может менять набор', 403);
    await env.DB.prepare('UPDATE project_positions SET is_open = ? WHERE id = ?').bind(pos.is_open ? 0 : 1, posId).run();
    return json({ ok: true });
  }

  // ---- Matching for owner ----
  if (path === '/api/matching/candidates' && method === 'GET') {
    const projectId = Number(url.searchParams.get('projectId'));
    const project = await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(projectId).first<any>();
    if (!project) return err('Проект не найден', 404);
    if (project.owner_id !== uid) return err('Только владелец видит кандидатов', 403);
    const rows = await env.DB.prepare(`
      SELECT DISTINCT u.id FROM users u
      JOIN user_skills us ON us.user_id = u.id
      JOIN skills s ON s.id = us.skill_id
      JOIN position_skills ps ON ps.skill_id = s.id
      JOIN project_positions pp ON pp.id = ps.position_id AND pp.project_id = ? AND pp.is_open = 1
      WHERE u.is_deleted = 0 AND u.is_blocked = 0 AND u.id != ? ORDER BY u.id DESC LIMIT 100`).bind(projectId, uid).all<{ id: number }>();
    const out = [];
    for (const r of rows.results) { const u = await publicUser(env.DB, r.id); if (u) out.push(u); }
    return json(out);
  }

  // ---- Activity ----
  if (path === '/api/activity' && method === 'GET') {
    const apps = await env.DB.prepare(`
      SELECT a.id, a.status, a.project_id, a.position_id, p.title AS project_title, pp.title AS position_title,
        a.applicant_id, u.first_name AS applicant_name, a.created_at, CASE WHEN p.owner_id = ? THEN 1 ELSE 0 END AS is_owner
      FROM project_applications a JOIN projects p ON p.id = a.project_id JOIN project_positions pp ON pp.id = a.position_id
      LEFT JOIN users u ON u.id = a.applicant_id WHERE a.applicant_id = ? OR p.owner_id = ? ORDER BY a.id DESC LIMIT 100`).bind(uid, uid, uid).all();
    const invs = await env.DB.prepare(`
      SELECT i.id, i.status, i.project_id, i.position_id, p.title AS project_title, pp.title AS position_title,
        i.invitee_id, u.first_name AS invitee_name, i.created_at, CASE WHEN i.invitee_id = ? THEN 1 ELSE 0 END AS is_invitee
      FROM project_invitations i JOIN projects p ON p.id = i.project_id JOIN project_positions pp ON pp.id = i.position_id
      LEFT JOIN users u ON u.id = i.invitee_id WHERE i.invitee_id = ? OR p.owner_id = ? ORDER BY i.id DESC LIMIT 100`).bind(uid, uid, uid).all();
    const myProjects = await env.DB.prepare('SELECT * FROM projects WHERE owner_id = ? ORDER BY id DESC').bind(uid).all<any>();
    const memberships = await env.DB.prepare(`
      SELECT p.* FROM projects p JOIN project_members m ON m.project_id = p.id WHERE m.user_id = ? ORDER BY p.id DESC`).bind(uid).all<any>();
    const myCards = [];
    for (const p of myProjects.results) myCards.push(await projectCard(env.DB, p, uid));
    const memberCards = [];
    for (const p of memberships.results) memberCards.push(await projectCard(env.DB, p, uid));
    return json({ applications: apps.results, invitations: invs.results, myProjects: myCards, memberships: memberCards });
  }

  const appMatch = path.match(/^\/api\/applications\/(\d+)\/(decision|confirm)$/);
  if (appMatch && method === 'POST') {
    const id = Number(appMatch[1]); const kind = appMatch[2];
    const b = await body(); const accept = b.accept === true;
    const app = await env.DB.prepare('SELECT * FROM project_applications WHERE id = ?').bind(id).first<any>();
    if (!app) return err('Заявка не найдена', 404);
    const project = await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(app.project_id).first<any>();
    if (kind === 'decision') {
      if (project.owner_id !== uid) return err('Запрещено', 403);
      if (app.status !== 'pending') return err('Заявка уже обработана');
      const next = accept ? 'accepted_by_owner' : 'rejected';
      const upd = await env.DB.prepare("UPDATE project_applications SET status = ?, updated_at = datetime('now') WHERE id = ? AND status = 'pending'").bind(next, id).run();
      if (!upd.meta.changes) return err('Заявка уже обработана');
      const applicant = await env.DB.prepare('SELECT telegram_id FROM users WHERE id = ?').bind(app.applicant_id).first<any>();
      await notify(applicant?.telegram_id, accept ? `Владелец принял вашу заявку в «${project.title}». Подтвердите участие в BuildMate.` : `Ваша заявка в «${project.title}» отклонена.`, env, openKb(env.APP_URL || '', 'activity'));
      return json({ ok: true });
    }
    if (app.applicant_id !== uid) return err('Запрещено', 403);
    if (app.status !== 'accepted_by_owner') return err('Заявка ещё не принята владельцем');
    const upd = await env.DB.prepare("UPDATE project_applications SET status = ?, updated_at = datetime('now') WHERE id = ? AND status = 'accepted_by_owner'").bind(accept ? 'confirmed' : 'rejected', id).run();
    if (!upd.meta.changes) return err('Заявка уже обработана');
    if (!accept) return json({ ok: true });
    await env.DB.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id, position_id) VALUES (?, ?, ?)').bind(app.project_id, uid, app.position_id).run();
    const owner = await env.DB.prepare('SELECT telegram_id FROM users WHERE id = ?').bind(project.owner_id).first<any>();
    const member = await env.DB.prepare('SELECT first_name FROM users WHERE id = ?').bind(uid).first<any>();
    await notify(owner?.telegram_id, `Участник ${member?.first_name || ''} подтвердил участие в проекте «${project.title}». Команда пополнилась.`, env, openKb(env.APP_URL || '', `project_${project.id}`));
    return json({ ok: true });
  }

  const invMatch = path.match(/^\/api\/invitations\/(\d+)\/decision$/);
  if (invMatch && method === 'POST') {
    const id = Number(invMatch[1]); const b = await body(); const accept = b.accept === true;
    const inv = await env.DB.prepare('SELECT * FROM project_invitations WHERE id = ?').bind(id).first<any>();
    if (!inv) return err('Приглашение не найдено', 404);
    if (inv.invitee_id !== uid) return err('Запрещено', 403);
    if (inv.status !== 'pending') return err('Приглашение уже обработано');
    const upd = await env.DB.prepare("UPDATE project_invitations SET status = ?, updated_at = datetime('now') WHERE id = ? AND status = 'pending'").bind(accept ? 'accepted' : 'rejected', id).run();
    if (!upd.meta.changes) return err('Приглашение уже обработано');
    if (accept) await env.DB.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id, position_id) VALUES (?, ?, ?)').bind(inv.project_id, uid, inv.position_id).run();
    return json({ ok: true });
  }

  // ---- Help Exchange ----
  if (path === '/api/help' && method === 'GET') {
    const type = helpTypeOf(url.searchParams.get('type'));
    const q = searchQ(url);
    const rows = await env.DB.prepare(`
      SELECT h.* FROM help_posts h
      JOIN users u ON u.id = h.author_id AND u.is_blocked = 0 AND u.is_deleted = 0
      WHERE (? = '' OR h.type = ?)
      AND (? = '' OR lower(h.title) LIKE '%' || ? || '%' ESCAPE '!' OR lower(h.description) LIKE '%' || ? || '%' ESCAPE '!')
      ORDER BY h.id DESC LIMIT 100`).bind(type, type, q, q, q).all<any>();
    const out = [];
    for (const p of rows.results) out.push(await helpCard(env.DB, p, uid));
    return json(out);
  }
  if (path === '/api/help' && method === 'POST') {
    const b = await body();
    const type = helpTypeOf(b.type);
    if (!type) return err('Выберите тип записи');
    const title = String(b.title || '').trim().slice(0, 120);
    const description = String(b.description || '').trim().slice(0, 500);
    if (title.length < 3) return err('Укажите заголовок');
    if (!description) return err('Добавьте описание');
    const link = String(b.link || '').trim().slice(0, 300);
    if (link && !/^https?:\/\/[^\s]+$/i.test(link)) return err('Ссылка должна начинаться с http:// или https://');
    const skErr = skillsError(b.skills);
    if (skErr) return err(skErr);
    if ((await todayCount(env.DB, 'help_posts', 'author_id', uid)) >= 5) return err('Лимит: не более 5 записей в сутки', 429);
    const res = await env.DB.prepare('INSERT INTO help_posts (author_id, type, title, description, link) VALUES (?, ?, ?, ?, ?)').bind(uid, type, title, description, link).run();
    const postId = Number(res.meta.last_row_id);
    const ids = await skillIds(env.DB, cleanSkills(b.skills));
    for (const sid of ids) await env.DB.prepare('INSERT OR IGNORE INTO help_post_skills (post_id, skill_id) VALUES (?, ?)').bind(postId, sid).run();
    const row = await env.DB.prepare('SELECT * FROM help_posts WHERE id = ?').bind(postId).first();
    return json(await helpCard(env.DB, row, uid), 201);
  }
  const helpMatch = path.match(/^\/api\/help\/(\d+)(?:\/(respond|toggle))?$/);
  if (helpMatch) {
    const postId = Number(helpMatch[1]);
    const action = helpMatch[2];
    const post = await env.DB.prepare('SELECT * FROM help_posts WHERE id = ?').bind(postId).first<any>();
    if (!post) return err('Запись не найдена', 404);
    const authorHidden = !(await isActiveUser(env.DB, post.author_id));
    if (action === 'toggle' && method === 'POST') {
      if (post.author_id !== uid) return err('Только автор может менять запись', 403);
      await env.DB.prepare("UPDATE help_posts SET is_open = ?, updated_at = datetime('now') WHERE id = ?").bind(post.is_open ? 0 : 1, postId).run();
      return json({ ok: true, isOpen: !post.is_open });
    }
    if (action === 'respond' && method === 'POST') {
      if (post.author_id === uid) return err('Нельзя откликнуться на свою запись');
      if (authorHidden) return err('Запись недоступна', 404);
      if (!post.is_open) return err('Запись закрыта');
      const b = await body();
      const text = String(b.text || '').trim();
      if (!text) return err('Напишите отклик');
      if (text.length > 300) return err('Отклик до 300 знаков');
      if ((await todayCount(env.DB, 'help_responses', 'author_id', uid)) >= 10) return err('Лимит: не более 10 откликов в сутки', 429);
      const ins = await env.DB.prepare('INSERT OR IGNORE INTO help_responses (post_id, author_id, text) VALUES (?, ?, ?)').bind(postId, uid, text).run();
      if (!ins.meta.changes) return err('Вы уже откликнулись');
      const responseId = Number(ins.meta.last_row_id);
      await env.DB.prepare('INSERT OR IGNORE INTO relay_threads (kind, ref_id, user_a_id, user_b_id) VALUES (?, ?, ?, ?)').bind('help', responseId, post.author_id, uid).run();
      const thread = await env.DB.prepare("SELECT id FROM relay_threads WHERE kind = 'help' AND ref_id = ?").bind(responseId).first<{ id: number }>();
      const author = await env.DB.prepare('SELECT telegram_id FROM users WHERE id = ?').bind(post.author_id).first<any>();
      await notify(author?.telegram_id, `Отклик на вашу запись «${post.title}». Откройте BuildMate, раздел «Помощь».`, env, openKb(env.APP_URL || '', `help_${postId}`));
      return json({ ok: true, id: responseId, threadId: thread?.id || null }, 201);
    }
    if (!action && method === 'GET') {
      if (authorHidden) return err('Запись недоступна', 404);
      const responses = await env.DB.prepare(`
        SELECT r.id, r.author_id, r.text, r.created_at,
          (SELECT t.id FROM relay_threads t WHERE t.kind = 'help' AND t.ref_id = r.id AND (t.user_a_id = ? OR t.user_b_id = ?)) AS thread_id
        FROM help_responses r JOIN users ru ON ru.id = r.author_id AND ru.is_blocked = 0
        WHERE r.post_id = ? ORDER BY r.id`).bind(uid, uid, postId).all<any>();
      const respOut = [];
      for (const r of responses.results) respOut.push({ id: r.id, authorId: r.author_id, author: await publicUser(env.DB, r.author_id), text: r.text, createdAt: r.created_at, threadId: r.thread_id || null });
      return json({ post: await helpCard(env.DB, post, uid), responses: respOut, isOwner: post.author_id === uid });
    }
    if (!action && method === 'DELETE') {
      if (post.author_id !== uid) return err('Только автор может удалить запись', 403);
      await env.DB.prepare("DELETE FROM relay_threads WHERE kind = 'help' AND ref_id IN (SELECT id FROM help_responses WHERE post_id = ?)").bind(postId).run();
      await env.DB.prepare('DELETE FROM help_posts WHERE id = ?').bind(postId).run();
      return json({ ok: true });
    }
  }

  // ---- BuildMate Relay ----
  if (path === '/api/relay' && method === 'GET') {
    const rows = await env.DB.prepare('SELECT * FROM relay_threads WHERE user_a_id = ? OR user_b_id = ? ORDER BY updated_at DESC, id DESC LIMIT 50').bind(uid, uid).all<any>();
    const out = [];
    for (const t of rows.results) {
      const ctx = await relayContext(env.DB, t, uid);
      const last = await env.DB.prepare('SELECT sender_id, text, created_at FROM relay_messages WHERE thread_id = ? ORDER BY id DESC LIMIT 1').bind(t.id).first<any>();
      const un = await env.DB.prepare('SELECT COUNT(*) AS c FROM relay_messages WHERE thread_id = ? AND sender_id != ? AND read_at IS NULL').bind(t.id, uid).first<{ c: number }>();
      out.push({
        ...relayThreadInfo(t, ctx),
        lastMessage: last ? { text: last.text, mine: last.sender_id === uid, createdAt: last.created_at } : null,
        unread: un?.c || 0, updatedAt: t.updated_at,
      });
    }
    return json(out);
  }
  if (path === '/api/relay/open' && method === 'POST') {
    const b = await body();
    const kind = String(b.kind || '');
    const refId = Number(b.refId);
    if (!RELAY_KINDS.includes(kind) || !refId) return err('Неверный чат');
    let aId = 0;
    let bId = 0;
    if (kind === 'application') {
      const row = await env.DB.prepare('SELECT a.applicant_id, p.owner_id FROM project_applications a JOIN projects p ON p.id = a.project_id WHERE a.id = ?').bind(refId).first<any>();
      if (!row) return err('Заявка не найдена', 404);
      aId = row.owner_id; bId = row.applicant_id;
    } else if (kind === 'invitation') {
      const row = await env.DB.prepare('SELECT i.invitee_id, i.sender_id FROM project_invitations i WHERE i.id = ?').bind(refId).first<any>();
      if (!row) return err('Приглашение не найдено', 404);
      aId = row.sender_id; bId = row.invitee_id;
    } else {
      const row = await env.DB.prepare('SELECT r.author_id, h.author_id AS post_author_id FROM help_responses r JOIN help_posts h ON h.id = r.post_id WHERE r.id = ?').bind(refId).first<any>();
      if (!row) return err('Отклик не найден', 404);
      aId = row.post_author_id; bId = row.author_id;
    }
    if (uid !== aId && uid !== bId) return err('Нет доступа к чату', 403);
    if (aId === bId) return err('Нельзя открыть чат с самим собой');
    await env.DB.prepare('INSERT OR IGNORE INTO relay_threads (kind, ref_id, user_a_id, user_b_id) VALUES (?, ?, ?, ?)').bind(kind, refId, aId, bId).run();
    const t = await env.DB.prepare('SELECT id FROM relay_threads WHERE kind = ? AND ref_id = ?').bind(kind, refId).first<{ id: number }>();
    return json({ id: t?.id || 0 });
  }
  const relayMsgMatch = path.match(/^\/api\/relay\/(\d+)\/(messages|read)$/);
  if (relayMsgMatch) {
    const threadId = Number(relayMsgMatch[1]);
    const sub = relayMsgMatch[2];
    const t = await env.DB.prepare('SELECT * FROM relay_threads WHERE id = ?').bind(threadId).first<any>();
    if (!t) return err('Чат не найден', 404);
    if (t.user_a_id !== uid && t.user_b_id !== uid) return err('Нет доступа к чату', 403);
    if (sub === 'read' && method === 'POST') {
      const upd = await env.DB.prepare("UPDATE relay_messages SET read_at = datetime('now') WHERE thread_id = ? AND sender_id != ? AND read_at IS NULL").bind(threadId, uid).run();
      return json({ ok: true, updated: upd.meta.changes || 0 });
    }
    if (sub === 'messages' && method === 'GET') {
      const ctx = await relayContext(env.DB, t, uid);
      const rows = await env.DB.prepare('SELECT id, sender_id, text, created_at, read_at FROM relay_messages WHERE thread_id = ? ORDER BY id DESC LIMIT 200').bind(threadId).all<any>();
      const messages = rows.results.reverse().map((m) => ({ id: m.id, senderId: m.sender_id, mine: m.sender_id === uid, text: m.text, createdAt: m.created_at, readAt: m.read_at }));
      return json({ thread: relayThreadInfo(t, ctx), messages, canWrite: await isActiveUser(env.DB, ctx.other.id) });
    }
    if (sub === 'messages' && method === 'POST') {
      const b = await body();
      const text = String(b.text || '').trim();
      if (!text) return err('Напишите сообщение');
      if (text.length > 1000) return err('Сообщение до 1000 знаков');
      const ctx = await relayContext(env.DB, t, uid);
      if (!(await isActiveUser(env.DB, ctx.other.id))) return err('Собеседник недоступен', 403);
      if ((await todayCount(env.DB, 'relay_messages', 'sender_id', uid)) >= 60) return err('Лимит: не более 60 сообщений в сутки', 429);
      const hadUnread = await env.DB.prepare('SELECT 1 FROM relay_messages WHERE thread_id = ? AND sender_id = ? AND read_at IS NULL LIMIT 1').bind(threadId, uid).first();
      const res = await env.DB.prepare('INSERT INTO relay_messages (thread_id, sender_id, text) VALUES (?, ?, ?)').bind(threadId, uid, text).run();
      await env.DB.prepare("UPDATE relay_threads SET updated_at = datetime('now') WHERE id = ?").bind(threadId).run();
      if (!hadUnread) {
        const otherUser = await env.DB.prepare('SELECT telegram_id FROM users WHERE id = ?').bind(ctx.other.id).first<any>();
        const myName = user.first_name || 'Участник';
        await notify(otherUser?.telegram_id, `Новое сообщение от ${myName} в BuildMate. Откройте раздел «Активность».`, env, openKb(env.APP_URL || '', `chat_${threadId}`));
      }
      return json({ ok: true, id: Number(res.meta.last_row_id) }, 201);
    }
  }

  // ---- Следы сотрудничества ----
  const reviewsOfUser = path.match(/^\/api\/users\/(\d+)\/reviews$/);
  if (reviewsOfUser && method === 'GET') {
    const targetId = Number(reviewsOfUser[1]);
    const target = await env.DB.prepare('SELECT is_blocked FROM users WHERE id = ?').bind(targetId).first<any>();
    if (!target || target.is_blocked) return err('Участник не найден', 404);
    const rows = await env.DB.prepare(`
      SELECT r.id, r.project_id, r.author_id, r.text, r.created_at, p.title AS project_title
      FROM reviews r JOIN projects p ON p.id = r.project_id
      JOIN users au ON au.id = r.author_id AND au.is_blocked = 0
      WHERE r.target_id = ? ORDER BY r.id DESC LIMIT 100`).bind(targetId).all<any>();
    const out = [];
    for (const r of rows.results) out.push({ id: r.id, projectId: r.project_id, projectTitle: r.project_title, author: await publicUser(env.DB, r.author_id), text: r.text, createdAt: r.created_at, mine: r.author_id === uid });
    return json(out);
  }
  if (path === '/api/reviews' && method === 'POST') {
    const b = await body();
    const projectId = Number(b.projectId);
    const targetId = Number(b.targetId);
    const text = String(b.text || '').trim();
    if (!projectId || !targetId) return err('Укажите проект и участника');
    if (targetId === uid) return err('Нельзя оставить след о себе');
    if (text.length < 5) return err('Напишите отзыв от 5 знаков');
    if (text.length > 200) return err('Отзыв до 200 знаков');
    const project = await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(projectId).first<any>();
    if (!project) return err('Проект не найден', 404);
    const target = await env.DB.prepare('SELECT id, is_blocked, is_deleted FROM users WHERE id = ?').bind(targetId).first<any>();
    if (!target || target.is_blocked || target.is_deleted) return err('Участник недоступен', 404);
    const isParticipant = async (userId: number) => {
      if (project.owner_id === userId) return true;
      return !!(await env.DB.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').bind(projectId, userId).first());
    };
    if (!(await isParticipant(uid))) return err('Оставить след могут только участники проекта', 403);
    if (!(await isParticipant(targetId))) return err('Этот человек не участвовал в проекте');
    if ((await todayCount(env.DB, 'reviews', 'author_id', uid)) >= 20) return err('Лимит: не более 20 следов в сутки', 429);
    const ins = await env.DB.prepare('INSERT OR IGNORE INTO reviews (project_id, author_id, target_id, text) VALUES (?, ?, ?, ?)').bind(projectId, uid, targetId, text).run();
    if (!ins.meta.changes) return err('Вы уже оставили след в этом проекте');
    const targetUser = await env.DB.prepare('SELECT telegram_id FROM users WHERE id = ?').bind(targetId).first<any>();
    const myName = user.first_name || 'Участник';
    await notify(targetUser?.telegram_id, `Новый след о совместной работе в проекте «${project.title}» от ${myName}. Откройте BuildMate, профиль.`, env);
    return json({ ok: true, id: Number(ins.meta.last_row_id) }, 201);
  }
  const reviewMatch = path.match(/^\/api\/reviews\/(\d+)$/);
  if (reviewMatch && method === 'DELETE') {
    const id = Number(reviewMatch[1]);
    const r = await env.DB.prepare('SELECT * FROM reviews WHERE id = ?').bind(id).first<any>();
    if (!r) return err('След не найден', 404);
    if (r.author_id !== uid) return err('Только автор может удалить след', 403);
    await env.DB.prepare('DELETE FROM reviews WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }

  // ---- Reports ----
  if (path === '/api/reports' && method === 'POST') {
    const b = await body();
    const rawTarget = String(b.targetType || 'user');
    const targetType = ['project', 'user', 'help', 'review'].includes(rawTarget) ? rawTarget : 'user';
    const targetId = Number(b.targetId);
    const reason = String(b.reason || '').trim().slice(0, 500);
    if (!targetId) return err('Укажите цель жалобы');
    if ((await todayCount(env.DB, 'moderation_reports', 'reporter_id', uid)) >= 10) return err('Лимит: не более 10 жалоб в сутки', 429);
    let targetUserId: number | null = null;
    if (targetType === 'user') {
      const t = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(targetId).first();
      if (!t) return err('Участник не найден', 404);
      targetUserId = targetId;
    } else if (targetType === 'project') {
      const t = await env.DB.prepare('SELECT owner_id FROM projects WHERE id = ?').bind(targetId).first<any>();
      if (!t) return err('Проект не найден', 404);
      targetUserId = t.owner_id;
    } else if (targetType === 'help') {
      const t = await env.DB.prepare('SELECT author_id FROM help_posts WHERE id = ?').bind(targetId).first<any>();
      if (!t) return err('Запись не найдена', 404);
      targetUserId = t.author_id;
    } else {
      const t = await env.DB.prepare('SELECT author_id FROM reviews WHERE id = ?').bind(targetId).first<any>();
      if (!t) return err('След не найден', 404);
      targetUserId = t.author_id;
    }
    if (targetUserId === uid) return err('Нельзя жаловаться на себя');
    const label = ({ project: 'проект', user: 'участника', help: 'запись помощи', review: 'след о сотрудничестве' } as Record<string, string>)[targetType] || 'участника';
    const res = await env.DB.prepare('INSERT INTO moderation_reports (reporter_id, target_type, target_id, target_user_id, reason) VALUES (?, ?, ?, ?, ?)').bind(uid, targetType, targetId, targetUserId, reason).run();
    if (env.MODERATION_CHAT_ID && env.BOT_TOKEN) {
      const reportId = Number(res.meta.last_row_id);
      await telegram('sendMessage', {
        chat_id: env.MODERATION_CHAT_ID,
        text: `Жалоба #${reportId} на ${label} (ID ${targetId}). Причина: ${reason || 'не указана'}`,
        reply_markup: { inline_keyboard: [[{ text: 'Заблокировать', callback_data: `block:${targetUserId}` }]] },
      }, env);
    }
    return json({ ok: true }, 201);
  }

  return err('Не найдено', 404);
}

// Ссылка на Mini App с startapp-параметром: activity, project_12, help_34, chat_56.
function startUrl(appUrl: string, start: string): string {
  if (!appUrl) return '';
  if (!start) return appUrl;
  const sep = appUrl.includes('?') ? '&' : '?';
  return `${appUrl}${sep}startapp=${encodeURIComponent(start)}`;
}
function openKb(appUrl: string, start = '', text = 'Открыть BuildMate'): Record<string, unknown> | undefined {
  if (!appUrl) return undefined;
  return { inline_keyboard: [[{ text, web_app: { url: startUrl(appUrl, start) } }]] };
}
// Решение прямо из уведомления: «Принять» / «Отклонить» + кнопка в приложение.
// kind: 'a' — заявка (решает владелец), 'i' — приглашение (решает приглашённый).
function decisionKb(appUrl: string, start: string, kind: 'a' | 'i', id: number): Record<string, unknown> | undefined {
  const rows: any[][] = [[
    { text: 'Принять', callback_data: `dec:${kind}:${id}:1` },
    { text: 'Отклонить', callback_data: `dec:${kind}:${id}:0` },
  ]];
  if (appUrl) rows.push([{ text: 'Открыть BuildMate', web_app: { url: startUrl(appUrl, start) } }]);
  return { inline_keyboard: rows };
}

async function sendStart(chatId: number, env: Env, appUrl: string) {
  const rows: any[][] = [];
  if (appUrl) rows.push([{ text: 'Открыть BuildMate', web_app: { url: appUrl } }]);
  rows.push([{ text: 'Войти', callback_data: 'cmd:login' }, { text: 'Помощь', callback_data: 'cmd:help' }]);
  await telegram('sendMessage', {
    chat_id: chatId,
    text: 'BuildMate — проекты, заявки и профиль. Откройте приложение или войдите по коду из бота.',
    reply_markup: { inline_keyboard: rows },
  }, env);
}
async function sendHelp(chatId: number, env: Env, appUrl: string) {
  const rows: any[][] = [];
  if (appUrl) rows.push([{ text: 'Открыть BuildMate', web_app: { url: appUrl } }]);
  rows.push([{ text: 'Войти', callback_data: 'cmd:login' }]);
  await telegram('sendMessage', {
    chat_id: chatId,
    text: 'Команды: /start — открыть BuildMate, /login — код входа, /help — справка.\nПроекты, заявки и профиль — в приложении.',
    reply_markup: { inline_keyboard: rows },
  }, env);
}
// Код входа — 6 цифр из криптографического генератора Workers (отклонение смещения — отбором, без перекоса).
function randomLoginCode(): string {
  const LIMIT = 4294800000; // 4772 * 900000 — наибольшее кратное 900000, не превышающее 2^32
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < LIMIT) return String(100000 + (buf[0] % 900000));
  }
}
async function sendLoginCode(chatId: number, fromId: number, env: Env, appUrl: string) {
  const code = randomLoginCode();
  const codeHash = await sha256hex(code);
  const expires = Math.floor(Date.now() / 1000) + 10 * 60;
  await env.DB.prepare('DELETE FROM login_codes WHERE telegram_id = ?').bind(fromId).run();
  await env.DB.prepare('INSERT INTO login_codes (code_hash, telegram_id, expires_at) VALUES (?, ?, ?)').bind(codeHash, fromId, expires).run();
  const kb = openKb(appUrl);
  const body: Record<string, unknown> = { chat_id: chatId, text: `Ваш код входа в BuildMate: ${code}\n\nВведите его в приложении в поле входа. Код живёт 10 минут и работает один раз.` };
  if (kb) body.reply_markup = kb;
  await telegram('sendMessage', body, env);
}

async function webhook(req: Request, env: Env): Promise<Response> {
  if (!env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
  // Сравнение за постоянное время: обычный !== выдавал бы по длительности ответа, какая часть секрета совпала.
  if (!safeEqual(req.headers.get('x-telegram-bot-api-secret-token') || '', env.WEBHOOK_SECRET)) return new Response('forbidden', { status: 403 });
  await setupBot(env);
  let update: any;
  try { update = await req.json(); } catch { return new Response('ok'); }
  const appUrl = env.APP_URL || '';
  const mods = (env.MODERATOR_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const msg = update.message;
  if (msg?.text) {
    if (!msg.from?.id || msg.from?.is_bot) return new Response('ok');
    const chatId = msg.chat.id;
    const text = msg.text.trim();
    const fromId = String(msg.from?.id || '');
    const parts = text.split(/\s+/);
    const command = (parts[0] || '').split('@')[0].toLowerCase();
    const arg = (parts[1] || '').toLowerCase();
    // Служебные команды модераторов: в общее меню не выводятся, работают как раньше.
    if (command === '/blocked' || command === '/unblock') {
      if (!mods.includes(fromId)) {
        await telegram('sendMessage', { chat_id: chatId, text: 'Нет прав модератора' }, env);
        return new Response('ok');
      }
      if (command === '/blocked') {
        const rows = await env.DB.prepare('SELECT id, first_name, username FROM users WHERE is_blocked = 1 ORDER BY id LIMIT 50').all<any>();
        const list = rows.results.map((u) => `ID ${u.id} — ${u.first_name || 'Без имени'}${u.username ? ` (@${u.username})` : ''}`).join('\n');
        await telegram('sendMessage', { chat_id: chatId, text: list ? `Заблокированные:\n${list}\n\nРазблокировать: /unblock <ID>` : 'Заблокированных нет.' }, env);
        return new Response('ok');
      }
      const targetId = Number(parts[1]);
      if (!targetId) {
        await telegram('sendMessage', { chat_id: chatId, text: 'Укажите ID: /unblock <ID>. Список: /blocked' }, env);
        return new Response('ok');
      }
      const upd = await env.DB.prepare('UPDATE users SET is_blocked = 0 WHERE id = ? AND is_blocked = 1').bind(targetId).run();
      await env.DB.prepare('DELETE FROM blocked_users WHERE user_id = ?').bind(targetId).run();
      await telegram('sendMessage', { chat_id: chatId, text: upd.meta.changes ? `Пользователь ID ${targetId} разблокирован.` : `Пользователь ID ${targetId} не найден или не заблокирован.` }, env);
      return new Response('ok');
    }
    if (command === '/login' || (command === '/start' && arg === 'login')) {
      await sendLoginCode(chatId, msg.from.id, env, appUrl);
    } else if (command === '/start') {
      await sendStart(chatId, env, appUrl);
    } else if (command === '/help') {
      await sendHelp(chatId, env, appUrl);
    } else if (!text.startsWith('/')) {
      // Непонятное обычное сообщение. Команды и служебные сообщения без текста не трогаем.
      await telegram('sendMessage', {
        chat_id: chatId,
        text: 'Я понимаю только команды. Откройте BuildMate, там проекты, заявки и профиль.',
        reply_markup: openKb(appUrl),
      }, env);
    }
    return new Response('ok');
  }
  const cb = update.callback_query;
  if (!cb?.data) return new Response('ok');
  const data: string = cb.data;
  const chatId = cb.message?.chat?.id;
  const messageId = cb.message?.message_id;
  const cbFromId = String(cb.from?.id || '');
  const answer = (text: string, alert = false) => telegram('answerCallbackQuery', {
    callback_query_id: cb.id, text, ...(alert ? { show_alert: true } : {}),
  }, env);
  if (!chatId || !messageId) { await answer('Сообщение недоступно', true); return new Response('ok'); }

  if (data === 'cmd:login') {
    await answer('Отправляю код входа');
    await sendLoginCode(chatId, cb.from.id, env, appUrl);
    return new Response('ok');
  }
  if (data === 'cmd:help') {
    await answer('Справка');
    await sendHelp(chatId, env, appUrl);
    return new Response('ok');
  }

  // Блокировка модератором: сначала подтверждение, затем понятный итог с /unblock ID.
  if (data.startsWith('block:')) {
    if (!mods.includes(cbFromId)) {
      await answer('Нет прав модератора', true);
      return new Response('ok');
    }
    const bp = data.split(':');
    const action = bp.length >= 3 ? bp[1] : 'ask';
    const targetUserId = Number(bp.length >= 3 ? bp[2] : bp[1]);
    if (!targetUserId) { await answer('Неверный ID', true); return new Response('ok'); }
    if (action === 'ask') {
      await telegram('editMessageReplyMarkup', {
        chat_id: chatId, message_id: messageId,
        reply_markup: { inline_keyboard: [
          [{ text: 'Подтвердить блокировку', callback_data: `block:confirm:${targetUserId}` }],
          [{ text: 'Отмена', callback_data: `block:cancel:${targetUserId}` }],
        ] },
      }, env);
      await answer('Подтвердите блокировку');
      return new Response('ok');
    }
    if (action === 'cancel') {
      await telegram('editMessageReplyMarkup', {
        chat_id: chatId, message_id: messageId,
        reply_markup: { inline_keyboard: [[{ text: 'Заблокировать', callback_data: `block:${targetUserId}` }]] },
      }, env);
      await answer('Отменено');
      return new Response('ok');
    }
    if (action === 'confirm') {
      await env.DB.prepare('UPDATE users SET is_blocked = 1 WHERE id = ?').bind(targetUserId).run();
      await env.DB.prepare('INSERT OR IGNORE INTO blocked_users (user_id) VALUES (?)').bind(targetUserId).run();
      await answer('Пользователь заблокирован');
      await telegram('editMessageText', {
        chat_id: chatId, message_id: messageId,
        text: `${cb.message?.text || 'Жалоба'}\n\nЗаблокировано модератором.\nОтменить: /unblock ${targetUserId}`,
        reply_markup: { inline_keyboard: [] },
      }, env);
      return new Response('ok');
    }
    await answer('Неизвестное действие', true);
    return new Response('ok');
  }

  // Кнопки «Принять»/«Отклонить» в уведомлениях: те же правила, что и в API.
  // Заявку решает владелец, приглашение — приглашённый. Чужой пользователь получает «Нет доступа».
  if (data.startsWith('dec:')) {
    const [ns, kind, idStr, val] = data.split(':');
    const id = Number(idStr);
    const accept = val === '1';
    if (ns !== 'dec' || !id || (kind !== 'a' && kind !== 'i') || (val !== '0' && val !== '1')) {
      await answer('Неверное действие', true);
      return new Response('ok');
    }
    const presser = await env.DB.prepare('SELECT id FROM users WHERE telegram_id = ?').bind(cbFromId).first<any>();
    const presserId = presser?.id ? Number(presser.id) : null;
    if (kind === 'a') {
      const app = await env.DB.prepare('SELECT * FROM project_applications WHERE id = ?').bind(id).first<any>();
      const project = app ? await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(app.project_id).first<any>() : null;
      if (!app || !project) { await answer('Заявка не найдена', true); return new Response('ok'); }
      if (presserId !== project.owner_id) { await answer('Нет доступа', true); return new Response('ok'); }
      if (app.status !== 'pending') { await answer('Заявка уже обработана'); return new Response('ok'); }
      const upd = await env.DB.prepare("UPDATE project_applications SET status = ?, updated_at = datetime('now') WHERE id = ? AND status = 'pending'").bind(accept ? 'accepted_by_owner' : 'rejected', id).run();
      if (!upd.meta.changes) { await answer('Заявка уже обработана'); return new Response('ok'); }
      await answer(accept ? 'Заявка принята' : 'Заявка отклонена');
      await telegram('editMessageText', {
        chat_id: chatId, message_id: messageId,
        text: `${cb.message?.text || 'Заявка'}\n\n${accept ? 'Заявка принята. Дальше соискатель подтверждает участие в BuildMate.' : 'Заявка отклонена.'}`,
        reply_markup: { inline_keyboard: [] },
      }, env);
      const applicant = await env.DB.prepare('SELECT telegram_id FROM users WHERE id = ?').bind(app.applicant_id).first<any>();
      await notify(applicant?.telegram_id, accept ? `Владелец принял вашу заявку в «${project.title}». Подтвердите участие в BuildMate.` : `Ваша заявка в «${project.title}» отклонена.`, env, openKb(appUrl, 'activity'));
      return new Response('ok');
    }
    const inv = await env.DB.prepare('SELECT * FROM project_invitations WHERE id = ?').bind(id).first<any>();
    if (!inv) { await answer('Приглашение не найдено', true); return new Response('ok'); }
    if (presserId !== inv.invitee_id) { await answer('Нет доступа', true); return new Response('ok'); }
    if (inv.status !== 'pending') { await answer('Приглашение уже обработано'); return new Response('ok'); }
    const upd = await env.DB.prepare("UPDATE project_invitations SET status = ?, updated_at = datetime('now') WHERE id = ? AND status = 'pending'").bind(accept ? 'accepted' : 'rejected', id).run();
    if (!upd.meta.changes) { await answer('Приглашение уже обработано'); return new Response('ok'); }
    if (accept) await env.DB.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id, position_id) VALUES (?, ?, ?)').bind(inv.project_id, inv.invitee_id, inv.position_id).run();
    await answer(accept ? 'Приглашение принято' : 'Приглашение отклонено');
    const project = await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(inv.project_id).first<any>();
    await telegram('editMessageText', {
      chat_id: chatId, message_id: messageId,
      text: `${cb.message?.text || 'Приглашение'}\n\n${accept ? `Приглашение принято. Вы в команде проекта «${project?.title || ''}».` : 'Приглашение отклонено.'}`,
      reply_markup: { inline_keyboard: [] },
    }, env);
    return new Response('ok');
  }
  return new Response('ok');
}

// Защитные заголовки для всех ответов Worker (API и статика).
// frame-ancestors разрешает только себя и домены Telegram: Telegram Web открывает Mini App в iframe,
// поэтому X-Frame-Options не ставим (DENY сломал бы запуск в Telegram Web).
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://telegram.org",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'self' https://web.telegram.org https://telegram.org https://*.telegram.org",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ');
const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': CSP,
};
function withSecurityHeaders(res: Response, pathname: string): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  if (pathname.startsWith('/api/') || pathname === '/webhook') headers.set('Cache-Control', 'no-store');
  const noBody = res.status === 204 || res.status === 304;
  return new Response(noBody ? null : res.body, { status: res.status, statusText: res.statusText, headers });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const pathname = new URL(req.url).pathname;
    try {
      // При первом открытии приложения на изолят настраиваем меню команд и кнопку «Меню».
      try { if (pathname === '/api/me') await setupBot(env); } catch { /* не мешаем запросу */ }
      return withSecurityHeaders(await route(req, env), pathname);
    }
    catch (e) { console.error(e); return withSecurityHeaders(err('Внутренняя ошибка', 500), pathname); }
  },
};
