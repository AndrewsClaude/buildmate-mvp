import { useEffect, useRef, useState } from 'react';
import { api, Activity, getStartParam, haptic, HelpPost, Project, PublicUser, RelayThread } from './api';
import { Avatar, contact, EmptyState, ReportBox, Skeleton, Tags } from './components/ui';
import LoginCode from './components/LoginCode';
import ProjectDetail from './components/ProjectDetail';
import ProjectForm from './components/ProjectForm';
import ProfileForm from './components/ProfileForm';
import ActivityView from './components/ActivityView';
import HelpView from './components/HelpView';
import HelpPostView from './components/HelpPostView';
import RelayView from './components/RelayView';
import UserReviews from './components/UserReviews';

type View = 'projects' | 'users' | 'activity' | 'profile' | 'create' | 'edit' | 'project' | 'user' | 'help' | 'helpPost' | 'chat';
type Tab = 'projects' | 'help' | 'users' | 'activity' | 'profile';
type Toast = { id: number; text: string; kind: 'ok' | 'error'; action?: { label: string; onClick: () => void } };
type Snapshot = { view: View; selectedProject: Project | null; selectedUser: PublicUser | null; selectedHelpId: number | null; activeThreadId: number | null; chatBack: View };
type UndoEntry = { timer: number; commit: () => Promise<void>; restore: () => void };
type ParsedStart = { type: 'tab'; tab: Tab } | { type: 'project'; id: number } | { type: 'helpPost'; id: number } | { type: 'chat'; id: number };

const TABS: Tab[] = ['projects', 'help', 'users', 'activity', 'profile'];
const INNER: View[] = ['project', 'create', 'edit', 'user', 'helpPost', 'chat'];
const isTab = (v: View): v is Tab => (TABS as string[]).includes(v);

// startapp-параметры: activity, profile, help, project_12, help_34, chat_56.
function parseStart(raw: string): ParsedStart | null {
  const s = (raw || '').trim();
  if (!s) return null;
  if (s === 'activity' || s === 'profile' || s === 'users' || s === 'projects') return { type: 'tab', tab: s as Tab };
  if (s === 'help') return { type: 'tab', tab: 'help' };
  let m = s.match(/^project[_-]?(\d+)$/) || s.match(/^project=(\d+)$/);
  if (m) return { type: 'project', id: Number(m[1]) };
  m = s.match(/^help[_-]?(\d+)$/) || s.match(/^helppost[_-]?(\d+)$/);
  if (m) return { type: 'helpPost', id: Number(m[1]) };
  m = s.match(/^chat[_-]?(\d+)$/);
  if (m) return { type: 'chat', id: Number(m[1]) };
  return null;
}

export default function App() {
  const [view, setView] = useState<View>('projects');
  const [me, setMe] = useState<PublicUser | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [selectedUser, setSelectedUser] = useState<PublicUser | null>(null);
  const [query, setQuery] = useState('');
  const [toast, setToast] = useState<Toast | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [candidates, setCandidates] = useState<PublicUser[]>([]);
  const [needLogin, setNeedLogin] = useState(false);
  const [helpPosts, setHelpPosts] = useState<HelpPost[]>([]);
  const [relay, setRelay] = useState<RelayThread[]>([]);
  const [selectedHelpId, setSelectedHelpId] = useState<number | null>(null);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [chatBack, setChatBack] = useState<View>('activity');
  const [pendingTarget, setPendingTarget] = useState<ParsedStart | null>(() => parseStart(getStartParam()));
  const appliedTarget = useRef(false);
  const navStack = useRef<Snapshot[]>([]);
  const pendingUndo = useRef<UndoEntry | null>(null);
  const [pendingProjects, setPendingProjects] = useState<number[]>([]);
  const [pendingHelp, setPendingHelp] = useState<number[]>([]);

  const showToast = (text: string, kind: 'ok' | 'error') => {
    haptic(kind === 'error' ? 'error' : 'success');
    setToast({ id: Date.now(), text, kind });
  };
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), toast.action ? 6200 : 3200);
    return () => clearTimeout(t);
  }, [toast?.id]);

  // ---- История браузера и BackButton Telegram ----
  const writeBase = (tab: Tab) => {
    try { window.history.replaceState({ bmBase: true, tab }, ''); } catch { /* старый браузер */ }
  };
  const pushNav = () => {
    navStack.current.push({ view, selectedProject, selectedUser, selectedHelpId, activeThreadId, chatBack });
    try { window.history.pushState({ bmDepth: navStack.current.length }, ''); } catch { /* без истории работаем как раньше */ }
  };
  const restoreSnapshot = (s: Snapshot) => {
    setView(s.view);
    setSelectedProject(s.selectedProject);
    setSelectedUser(s.selectedUser);
    setSelectedHelpId(s.selectedHelpId);
    setActiveThreadId(s.activeThreadId);
    setChatBack(s.chatBack);
  };
  const fallbackView = (v: View): View => {
    if (v === 'user') return 'users';
    if (v === 'helpPost') return 'help';
    if (v === 'chat') return chatBack;
    if (v === 'project' || v === 'create' || v === 'edit') return 'projects';
    return 'projects';
  };

  const loadAll = async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try {
      const [m, p, u, a, h, r] = await Promise.all([
        api<PublicUser>('/api/me'), api<Project[]>('/api/projects'), api<PublicUser[]>('/api/users'), api<Activity>('/api/activity'),
        api<HelpPost[]>('/api/help'), api<RelayThread[]>('/api/relay'),
      ]);
      setMe(m); setProjects(p); setUsers(u); setActivity(a); setHelpPosts(h); setRelay(r);
      if (selectedProject) {
        // Фоновая проверка открытого проекта: если его уже нет (удалён), тихо сбрасываем выбор.
        // Ошибка «Проект не найден» здесь не показывается: она положена только при ручном открытии проекта.
        try {
          const fresh = await api<Project>(`/api/projects/${selectedProject.id}`);
          setSelectedProject(fresh);
        } catch (e: any) {
          if ((e as any).status === 404) {
            setSelectedProject(null);
            if (view === 'project' || view === 'edit') {
              navStack.current = [];
              writeBase('projects');
              setView('projects');
            }
          } else if ((e as any).status !== 401) {
            showToast(e.message, 'error');
          }
        }
      }
    } catch (e: any) {
      if ((e as any).status === 401 || String(e.message).includes('авторизац')) setNeedLogin(true);
      else showToast(e.message, 'error');
    } finally { setLoaded(true); setRefreshing(false); }
  };
  useEffect(() => { loadAll(); }, []);
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }); }, [view]);

  // Синхронизация с кнопкой «Назад» браузера и системной кнопкой Telegram.
  useEffect(() => {
    try { window.history.replaceState({ bmBase: true, tab: 'projects' }, ''); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const snap = navStack.current.pop();
      if (snap) { restoreSnapshot(snap); loadAll(); return; }
      const tab = e.state?.tab;
      if (tab && TABS.includes(tab)) {
        setView(tab);
        setQuery('');
        loadAll();
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });

  useEffect(() => {
    const tg = (window as any).Telegram?.WebApp;
    const bb = tg?.BackButton;
    if (!bb || typeof bb.show !== 'function' || typeof bb.hide !== 'function') return;
    if (!INNER.includes(view)) { try { bb.hide(); } catch { /* ignore */ } return; }
    try { bb.show(); } catch { /* ignore */ }
    const onClick = () => {
      if (navStack.current.length > 0) { window.history.back(); return; }
      const fb = fallbackView(view);
      navStack.current = [];
      if (isTab(fb)) { setView(fb); setQuery(''); writeBase(fb); loadAll(); }
      else if (fb === 'project' && selectedProject) setView('project');
      else setView('projects');
    };
    try {
      bb.onClick(onClick);
      return () => { try { bb.offClick(onClick); } catch { /* ignore */ } };
    } catch { return; }
  }, [view, chatBack, selectedProject]);

  const goTab = (tab: Tab) => {
    if (tab === view) return;
    haptic('light');
    navStack.current = [];
    setView(tab);
    setQuery('');
    writeBase(tab);
    loadAll();
  };
  const goBack = (fallback: View) => {
    if (navStack.current.length > 0) { window.history.back(); return; }
    const fb = fallback;
    navStack.current = [];
    if (isTab(fb)) { setView(fb); setQuery(''); writeBase(fb); loadAll(); }
    else if (fb === 'project' && selectedProject) setView('project');
    else if (isTab(fallbackView(fb))) { const t = fallbackView(fb) as Tab; setView(t); writeBase(t); loadAll(); }
    else setView('projects');
  };

  const run = async (fn: () => Promise<unknown>, ok: string): Promise<any> => {
    try { const data = await fn(); showToast(ok, 'ok'); await loadAll(); return data; }
    catch (e: any) { showToast(e.message, 'error'); return null; }
  };

  const openProject = async (id: number) => {
    setRefreshing(true);
    try {
      const p = await api<Project>(`/api/projects/${id}`);
      pushNav();
      setSelectedProject(p); setView('project');
    }
    catch (e: any) { showToast(e.message, 'error'); }
    finally { setRefreshing(false); }
  };
  const openHelp = (id: number) => {
    pushNav();
    setSelectedHelpId(id);
    setView('helpPost');
  };
  const openChat = (threadId: number) => {
    pushNav();
    if (view !== 'chat') setChatBack(view);
    setActiveThreadId(threadId);
    setView('chat');
  };
  const openUser = (u: PublicUser) => {
    pushNav();
    setSelectedUser(u);
    setView('user');
  };
  const openCreate = () => { pushNav(); setView('create'); };
  const openEdit = () => { pushNav(); setView('edit'); };
  const openRefThread = async (kind: string, refId: number) => {
    try {
      const t = await api<{ id: number }>('/api/relay/open', { method: 'POST', body: JSON.stringify({ kind, refId }) });
      openChat(t.id);
    } catch (e: any) { showToast(e.message, 'error'); }
  };
  const loadCandidates = async (projectId: number) => {
    try { setCandidates(await api<PublicUser[]>(`/api/matching/candidates?projectId=${projectId}`)); } catch { setCandidates([]); }
  };
  useEffect(() => { if (view === 'project' && selectedProject && selectedProject.ownerId === me?.id) loadCandidates(selectedProject.id); }, [view, selectedProject?.id]);

  // Переход из уведомления/ссылки в нужный раздел после загрузки и входа.
  useEffect(() => {
    if (!pendingTarget || appliedTarget.current || !loaded || needLogin || !me) return;
    appliedTarget.current = true;
    const t = pendingTarget;
    setPendingTarget(null);
    if (t.type === 'tab') goTab(t.tab);
    else if (t.type === 'project') openProject(t.id);
    else if (t.type === 'helpPost') openHelp(t.id);
    else if (t.type === 'chat') openChat(t.id);
  }, [pendingTarget, loaded, needLogin, me]);

  // ---- Отложенное удаление с отменой (проекты и записи помощи) ----
  const finishUndo = async (entry: UndoEntry) => {
    try { await entry.commit(); }
    catch (e: any) { entry.restore(); showToast(e.message || 'Не удалось удалить', 'error'); await loadAll(); }
  };
  const commitPendingUndo = () => {
    const p = pendingUndo.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingUndo.current = null;
    finishUndo(p);
  };
  const showUndoToast = (commit: () => Promise<void>, restore: () => void) => {
    const id = Date.now();
    const entry: UndoEntry = { timer: 0, commit, restore };
    const finish = () => {
      if (pendingUndo.current !== entry) return;
      clearTimeout(entry.timer);
      pendingUndo.current = null;
      setToast((t) => (t?.id === id ? null : t));
      finishUndo(entry);
    };
    const undo = () => {
      if (pendingUndo.current !== entry) return;
      clearTimeout(entry.timer);
      pendingUndo.current = null;
      entry.restore();
      setToast((t) => (t?.id === id ? null : t));
      showToast('Удаление отменено', 'ok');
    };
    entry.timer = window.setTimeout(finish, 6000);
    pendingUndo.current = entry;
    haptic('success');
    setToast({ id, text: 'Удалено', kind: 'ok', action: { label: 'Отменить', onClick: undo } });
  };
  const deleteProjectUndo = (id: number) => {
    if (pendingUndo.current) commitPendingUndo();
    setPendingProjects((xs) => (xs.includes(id) ? xs : [...xs, id]));
    const restore = () => setPendingProjects((xs) => xs.filter((x) => x !== id));
    const commit = async () => {
      await api(`/api/projects/${id}`, { method: 'DELETE' });
      restore();
      await loadAll();
    };
    showUndoToast(commit, restore);
    goTab('projects');
  };
  const deleteHelpUndo = (id: number) => {
    if (pendingUndo.current) commitPendingUndo();
    setPendingHelp((xs) => (xs.includes(id) ? xs : [...xs, id]));
    const restore = () => setPendingHelp((xs) => xs.filter((x) => x !== id));
    const commit = async () => {
      await api(`/api/help/${id}`, { method: 'DELETE' });
      restore();
      await loadAll();
    };
    showUndoToast(commit, restore);
    goTab('help');
  };

  // «Поделиться проектом»: нативная отправка Telegram, иначе копирование ссылки.
  const shareProject = async (p: Project) => {
    const url = `${window.location.origin}${window.location.pathname}?project=${p.id}`;
    const text = `Проект «${p.title}» в BuildMate`;
    try {
      const tg = (window as any).Telegram?.WebApp;
      if (tg?.openTelegramLink) {
        tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
        return;
      }
      await navigator.clipboard.writeText(url);
      showToast('Ссылка скопирована', 'ok');
    } catch (e: any) {
      try { await navigator.clipboard.writeText(url); showToast('Ссылка скопирована', 'ok'); }
      catch { showToast('Не удалось поделиться ссылкой', 'error'); }
    }
  };

  // Поиск обрезает пробелы по краям: « react » ищет как «react» — по названию/описанию, имени и навыкам.
  const search = query.trim().toLowerCase();
  // Удаляемые с отменой объекты временно скрыты из списков, пока идёт отсчёт 6 секунд.
  const activeProjects = projects.filter((p) => !pendingProjects.includes(p.id));
  const activeHelp = helpPosts.filter((h) => !pendingHelp.includes(h.id));
  const filteredProjects = activeProjects.filter((p) => !search || `${p.title} ${p.description}`.toLowerCase().includes(search));
  const filteredUsers = users.filter((u) => !search || `${u.name} ${u.skills.join(' ')}`.toLowerCase().includes(search));
  const appliedPositions = selectedProject && activity
    ? activity.applications.filter((a: any) => a.project_id === selectedProject.id && a.applicant_id === me?.id && a.status !== 'rejected').map((a: any) => a.position_id)
    : [];
  const invitedKeys = selectedProject && activity
    ? activity.invitations.filter((i: any) => i.project_id === selectedProject.id && i.status === 'pending').map((i: any) => `${i.position_id}:${i.invitee_id}`)
    : [];
  const isMember = !!(selectedProject && activity && activity.memberships.some((p) => p.id === selectedProject.id));
  // Бейдж на вкладке «Активность»: то, что ждёт моего решения или ответа (заявки, приглашения, непрочитанные чаты).
  const attention = activity ? (
    activity.applications.filter((a: any) => (a.status === 'pending' && a.is_owner === 1) || (a.status === 'accepted_by_owner' && a.is_owner !== 1)).length +
    activity.invitations.filter((i: any) => i.status === 'pending' && i.is_invitee === 1).length +
    relay.filter((t) => t.unread > 0).length
  ) : 0;

  const tabOf = (v: View): Tab =>
    v === 'project' || v === 'create' || v === 'edit' ? 'projects'
      : v === 'help' || v === 'helpPost' ? 'help'
        : v === 'chat' ? 'activity'
          : v === 'user' ? 'users' : v;
  const activeTab = tabOf(view);

  return (
    <>
      <div className={`bg screen-${activeTab}`} />
      {!loaded && (
        <div className="splash">
          <div className="splash-logo">Build<span>Mate</span></div>
          <div className="spinner" />
        </div>
      )}
      <div className="app">
        <header>
          <h1 className="brand">Build<span>Mate</span></h1>
          <p className="muted">Найдите единомышленников и соберите команду мечты.</p>
          <div className="hero-cta"><button className="btn primary" onClick={openCreate}>＋ Создать проект</button></div>
        </header>

        {needLogin && <LoginCode done={() => { setNeedLogin(false); loadAll(); }} />}

        <nav className="tabs" aria-label="Основная навигация">
          <button className={activeTab === 'projects' ? 'active' : ''} aria-current={activeTab === 'projects' ? 'page' : undefined} aria-label="Проекты" onClick={() => goTab('projects')}><span className="tico" aria-hidden="true">▦</span>Проекты</button>
          <button className={activeTab === 'help' ? 'active' : ''} aria-current={activeTab === 'help' ? 'page' : undefined} aria-label="Помощь" onClick={() => goTab('help')}><span className="tico" aria-hidden="true">♡</span>Помощь</button>
          <button className={activeTab === 'users' ? 'active' : ''} aria-current={activeTab === 'users' ? 'page' : undefined} aria-label="Участники" onClick={() => goTab('users')}><span className="tico" aria-hidden="true">◉</span>Участники</button>
          <button className={activeTab === 'activity' ? 'active' : ''} aria-current={activeTab === 'activity' ? 'page' : undefined} aria-label="Активность" onClick={() => goTab('activity')}><span className="tico" aria-hidden="true">≋</span>Активность{attention > 0 && <span className="badge" key={attention}>{attention > 99 ? '99+' : attention}</span>}</button>
          <button className={activeTab === 'profile' ? 'active' : ''} aria-current={activeTab === 'profile' ? 'page' : undefined} aria-label="Профиль" onClick={() => goTab('profile')}><span className="tico" aria-hidden="true">☺</span>Профиль</button>
        </nav>

        {(view === 'projects' || view === 'users') && (
          <div className="search-bar">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={view === 'projects' ? 'Поиск проектов...' : 'Поиск по имени или навыку...'}
              type="search" inputMode="search" enterKeyHint="search" autoComplete="off"
              aria-label={view === 'projects' ? 'Поиск проектов' : 'Поиск по имени или навыку'}
            />
          </div>
        )}

        <main className="content">
          {refreshing && (
            <div className="content-loading"><div className="spinner" /></div>
          )}

          {view === 'projects' && (
            <section className="view">
              {!loaded && [0, 1, 2].map((i) => <Skeleton key={i} />)}
              {loaded && filteredProjects.length === 0 && (search
                ? <EmptyState icon="🔍" title="Ничего не найдено" hint="По вашему запросу проектов нет" action={<button className="btn primary" onClick={() => setQuery('')}>Сбросить поиск</button>} />
                : <EmptyState icon="📂" title="Проектов пока нет" hint="Создайте первый проект и найдите команду" action={<button className="btn primary" onClick={openCreate}>Создать проект</button>} />)}
              <div className="list stagger">
                {loaded && filteredProjects.map((p) => (
                  <article key={p.id} className="card clickable" role="button" tabIndex={0} aria-label={`Открыть проект: ${p.title}`} onClick={() => openProject(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProject(p.id); } }}>
                    <div className="p-row">
                      <Avatar name={p.title} seed={p.id} />
                      <div className="p-main">
                        <div className="p-top"><h2>{p.title}</h2><span className={`pill ${p.isOpen ? 'open' : 'closed'}`}>{p.isOpen ? 'Набор открыт' : 'Набор закрыт'}</span></div>
                        <p className="desc">{p.description}</p>
                        <div className="muted">Владелец: {p.owner?.name || 'Участник'} · Участников: {p.membersCount}</div>
                        {p.matchedSkills.length > 0 && <div className="match">Подходит под ваши навыки: {p.matchedSkills.join(', ')}</div>}
                        <Tags items={[...new Set(p.positions.flatMap((x) => x.skills))]} />
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {view === 'users' && (
            <section className="view">
              {!loaded && [0, 1, 2].map((i) => <Skeleton key={i} />)}
              {loaded && filteredUsers.length === 0 && (search
                ? <EmptyState icon="🔍" title="Ничего не найдено" hint="По вашему запросу участников нет" action={<button className="btn primary" onClick={() => setQuery('')}>Сбросить поиск</button>} />
                : <EmptyState icon="👤" title="Участников пока нет" hint="Пригласите друзей — они появятся здесь после первого входа" />)}
              <div className="list stagger">
                {loaded && filteredUsers.map((u) => (
                  <article key={u.id} className="card clickable" role="button" tabIndex={0} aria-label={`Открыть профиль: ${u.name}`} onClick={() => openUser(u)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openUser(u); } }}>
                    <div className="p-row">
                      <Avatar name={u.name} seed={u.id} />
                      <div className="p-main">
                        <h2>{u.name}</h2>
                        <p className="desc">{u.about}</p>
                        <div className="muted">{contact(u)}</div>
                        <Tags items={u.skills} />
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {view === 'user' && selectedUser && (
            <section className="view">
              <button className="link" onClick={() => goBack('users')}>← Назад</button>
              <div className="card">
                <h2>{selectedUser.name}</h2>
                <p>{selectedUser.about}</p>
                <div className="muted">{contact(selectedUser)}</div>
                <Tags items={selectedUser.skills} />
              </div>
              <UserReviews userId={selectedUser.id} run={run} />
              <ReportBox targetType="user" targetId={selectedUser.id} run={run} />
            </section>
          )}

          {view === 'project' && selectedProject && (
            <section className="view">
              <ProjectDetail p={selectedProject} me={me} candidates={candidates} applied={appliedPositions} invited={invitedKeys} isMember={isMember} run={run} openUser={openUser} back={() => goBack('projects')} edit={openEdit} share={() => shareProject(selectedProject)} onDelete={deleteProjectUndo} />
            </section>
          )}

          {view === 'create' && <section className="view"><ProjectForm run={run} done={() => goBack('projects')} exit={() => goTab('projects')} onDelete={deleteProjectUndo} /></section>}
          {view === 'edit' && selectedProject && <section className="view"><ProjectForm run={run} project={selectedProject} done={() => goBack('project')} exit={() => goTab('projects')} onDelete={deleteProjectUndo} /></section>}
          {view === 'profile' && me && <section className="view"><ProfileForm me={me} run={run} /></section>}
          {view === 'activity' && activity && (
            <section className="view">
              <ActivityView data={activity} run={run} openProject={openProject} relay={relay} openChat={openChat} openRefThread={openRefThread} />
            </section>
          )}
          {view === 'help' && (
            <section className="view">
              <HelpView posts={activeHelp} loaded={loaded} run={run} openPost={openHelp} />
            </section>
          )}
          {view === 'helpPost' && selectedHelpId && (
            <section className="view">
              <HelpPostView
                id={selectedHelpId} me={me} run={run}
                back={() => goBack('help')}
                openThread={openChat}
                openUser={openUser}
                onDelete={deleteHelpUndo}
              />
            </section>
          )}
          {view === 'chat' && activeThreadId && (
            <section className="view">
              <RelayView
                threadId={activeThreadId} run={run}
                back={() => goBack(chatBack)}
                onRead={() => loadAll()}
                openProject={openProject}
                openHelp={openHelp}
              />
            </section>
          )}
        </main>

        {toast && (
          <div className={`toast ${toast.kind}${toast.action ? ' action' : ''}`} role="status">
            <span className="ico">{toast.kind === 'ok' ? '✓' : '✕'}</span>
            <span>{toast.text}</span>
            {toast.action && <button className="toast-action" onClick={toast.action.onClick}>{toast.action.label}</button>}
          </div>
        )}
      </div>
    </>
  );
}
