import { api, Project, RelayThread } from '../api';
import { Avatar, BusyButton, EmptyState } from './ui';

function statusRu(s: string): string {
  return ({ pending: 'Ожидает решения', accepted_by_owner: 'Принята владельцем, ждёт подтверждения', confirmed: 'Подтверждена', accepted: 'Принята', rejected: 'Отклонена' } as Record<string, string>)[s] || s;
}

function OwnerDecision({ id, run }: any) {
  return (
    <>
      <BusyButton className="btn primary" onClick={() => run(() => api(`/api/applications/${id}/decision`, { method: 'POST', body: JSON.stringify({ accept: true }) }), 'Заявка принята')}>Принять</BusyButton>
      <BusyButton className="btn secondary" onClick={() => run(() => api(`/api/applications/${id}/decision`, { method: 'POST', body: JSON.stringify({ accept: false }) }), 'Заявка отклонена')}>Отклонить</BusyButton>
    </>
  );
}

export default function ActivityView({ data, run, openProject, relay, openChat, openRefThread }: any) {
  const chats: RelayThread[] = relay || [];
  return (
    <div>
      <h2>Чаты</h2>
      {chats.length === 0 && <EmptyState icon="💬" title="Чатов пока нет" hint="Чат откроется по заявке, приглашению или отклику в «Помощи»" />}
      {chats.map((t) => (
        <div key={t.id} className="card clickable" role="button" tabIndex={0} aria-label={`Открыть чат с ${t.other.name}`} onClick={() => openChat(t.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openChat(t.id); } }}>
          <div className="p-top">
            <h3>{t.other.name}</h3>
            {t.unread > 0 && <span className="unread">{t.unread > 99 ? '99+' : t.unread}</span>}
          </div>
          <div className="muted">{t.title}{t.subtitle ? ` · ${t.subtitle}` : ''}</div>
          {t.lastMessage && <p className="desc">{t.lastMessage.mine ? 'Вы: ' : ''}{t.lastMessage.text}</p>}
        </div>
      ))}
      <h2>Мои проекты</h2>
      {data.myProjects.length === 0 && <EmptyState icon="📂" title="У вас пока нет проектов" hint="Создайте первый проект во вкладке «Проекты»" />}
      {data.myProjects.map((p: Project) => (
        <div key={p.id} className="card clickable" role="button" tabIndex={0} aria-label={`Открыть проект: ${p.title}`} onClick={() => openProject(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProject(p.id); } }}>
          <div className="p-row">
            <Avatar name={p.title} seed={p.id} />
            <div className="p-main">
              <div className="p-top"><h3>{p.title}</h3><span className={`pill ${p.isOpen ? 'open' : 'closed'}`}>{p.isOpen ? 'Набор открыт' : 'Набор закрыт'}</span></div>
              <div className="muted">Участников: {p.membersCount}</div>
            </div>
          </div>
        </div>
      ))}
      <h2>Участие в проектах</h2>
      {data.memberships.length === 0 && <EmptyState icon="🤝" title="Вы пока не участвуете в чужих проектах" hint="Подайте заявку на интересную позицию" />}
      {data.memberships.map((p: Project) => (
        <div key={p.id} className="card clickable" role="button" tabIndex={0} aria-label={`Открыть проект: ${p.title}`} onClick={() => openProject(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProject(p.id); } }}>
          <div className="p-row">
            <Avatar name={p.title} seed={p.id} />
            <div className="p-main"><h3>{p.title}</h3></div>
          </div>
        </div>
      ))}
      <h2>Заявки</h2>
      {data.applications.length === 0 && <EmptyState icon="📩" title="Заявок пока нет" hint="Заявки и решения владельцев появятся здесь" />}
      {data.applications.map((a: any) => (
        <div key={a.id} className="card">
          <div>Проект «{a.project_title}», позиция «{a.position_title}»</div>
          {a.is_owner === 1 && <div className="muted">От: {a.applicant_name || 'Участник'}</div>}
          <div className="muted">Статус: {statusRu(a.status)}</div>
          <div className="row">
            {a.status === 'pending' && a.is_owner === 1 && <OwnerDecision id={a.id} run={run} />}
            {a.status === 'accepted_by_owner' && a.is_owner !== 1 && <BusyButton className="btn primary" onClick={() => run(() => api(`/api/applications/${a.id}/confirm`, { method: 'POST', body: JSON.stringify({ accept: true }) }), 'Участие подтверждено')}>Подтвердить участие</BusyButton>}
            <BusyButton className="btn secondary" onClick={() => openRefThread('application', a.id)}>Чат</BusyButton>
          </div>
        </div>
      ))}
      <h2>Приглашения</h2>
      {data.invitations.length === 0 && <EmptyState icon="✉️" title="Приглашений пока нет" hint="Вас позовут в проекты по вашим навыкам" />}
      {data.invitations.map((i: any) => (
        <div key={i.id} className="card">
          <div>Проект «{i.project_title}», позиция «{i.position_title}»</div>
          <div className="muted">{i.is_invitee === 1 ? 'Вам' : 'Вы пригласили'} · Статус: {statusRu(i.status)}</div>
          <div className="row">
            {i.status === 'pending' && i.is_invitee === 1 && (
              <>
                <BusyButton className="btn primary" onClick={() => run(() => api(`/api/invitations/${i.id}/decision`, { method: 'POST', body: JSON.stringify({ accept: true }) }), 'Приглашение принято')}>Принять</BusyButton>
                <BusyButton className="btn secondary" onClick={() => run(() => api(`/api/invitations/${i.id}/decision`, { method: 'POST', body: JSON.stringify({ accept: false }) }), 'Приглашение отклонено')}>Отклонить</BusyButton>
              </>
            )}
            <BusyButton className="btn secondary" onClick={() => openRefThread('invitation', i.id)}>Чат</BusyButton>
          </div>
        </div>
      ))}
    </div>
  );
}
