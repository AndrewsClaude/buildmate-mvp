import { useState } from 'react';
import { api, Position, PublicUser } from '../api';
import { BottomSheet, BusyButton, ConfirmDialog, ReportBox, Tags } from './ui';

const norm = (s: string) => s.trim().toLowerCase();
type Cand = { user: PublicUser; skills: string[] };

// В свёрнутом виде показываем 4 лучших совпадения, в развёрнутом — всех, у кого есть хотя бы один общий навык.
function CandidateList({ list, positionId, justInvited, sent, invite, openUser }: any) {
  const [open, setOpen] = useState(false);
  const COLLAPSED = 4;
  const hasMore = list.length > COLLAPSED;
  const shown = hasMore ? list.slice(0, COLLAPSED) : list;
  const row = (c: Cand) => {
    const key = `${positionId}:${c.user.id}`;
    const invited = justInvited.includes(key) || (sent || []).includes(key);
    return (
      <div key={c.user.id} className="cand-row">
        <div className="who">
          <button className="link" onClick={() => openUser(c.user)}>{c.user.name}</button>
          <div className="muted">{c.skills.join(', ')}</div>
        </div>
        {invited
          ? <button className="btn secondary done" disabled>Приглашение отправлено</button>
          : <BusyButton className="btn secondary" onClick={() => invite(positionId, c.user.id)}>Пригласить</BusyButton>}
      </div>
    );
  };
  return (
    <div className="cand">
      <div className="muted">Подходящие участники · {list.length}</div>
      <div className="cand-list">
        {shown.map(row)}
        {hasMore && <div className="cand-fade" />}
      </div>
      {hasMore && (
        <button className="cand-more" onClick={() => setOpen(true)}>
          Показать всех ({list.length}) <span className="arr">▾</span>
        </button>
      )}
      <BottomSheet open={open} onClose={() => setOpen(false)} title={`Подходящие участники · ${list.length}`}>
        {list.map(row)}
      </BottomSheet>
    </div>
  );
}

export default function ProjectDetail({ p, me, candidates, applied, invited, isMember, run, openUser, back, edit, share, onDelete }: any) {
  const isOwner = me?.id === p.ownerId;
  const [justApplied, setJustApplied] = useState<number[]>([]);
  const [justInvited, setJustInvited] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reviewFor, setReviewFor] = useState<number | null>(null);
  const [reviewText, setReviewText] = useState('');
  const [justReviewed, setJustReviewed] = useState<number[]>([]);
  const appliedIds = new Set<number>([...(applied || []), ...justApplied]);
  const reviewed = new Set<number>([...(p.reviewedIds || []), ...justReviewed]);
  const canReview = isOwner || isMember;

  const sendReview = async (targetId: number) => {
    const ok = await run(() => api('/api/reviews', { method: 'POST', body: JSON.stringify({ projectId: p.id, targetId, text: reviewText }) }), 'След оставлен');
    if (ok) { setJustReviewed((xs) => [...xs, targetId]); setReviewFor(null); setReviewText(''); }
  };
  const traceRow = (targetId: number, name: string, isMe: boolean) => {
    if (isMe || !canReview) return null;
    if (reviewed.has(targetId)) return <div className="muted">След оставлен</div>;
    if (reviewFor === targetId) {
      return (
        <div className="review-box">
          <textarea value={reviewText} onChange={(e) => setReviewText(e.target.value)} rows={2} maxLength={200} placeholder={`Коротко о работе с ${name}: что сделал, за что ценишь`} aria-label="Текст следа" autoComplete="off" enterKeyHint="done" />
          <div className="muted">{reviewText.length}/200</div>
          <div className="row">
            <BusyButton className="btn primary" disabled={reviewText.trim().length < 5} onClick={() => sendReview(targetId)}>Отправить след</BusyButton>
            <button className="link" onClick={() => { setReviewFor(null); setReviewText(''); }}>Отмена</button>
          </div>
        </div>
      );
    }
    return <BusyButton className="btn secondary" onClick={async () => { setReviewFor(targetId); setReviewText(''); }}>Оставить след</BusyButton>;
  };

  const remove = () => {
    setConfirmDelete(false);
    onDelete(p.id);
  };

  const apply = async (positionId: number) => {
    const ok = await run(() => api(`/api/projects/${p.id}/apply`, { method: 'POST', body: JSON.stringify({ positionId }) }), 'Ваша заявка отправлена');
    if (ok) setJustApplied((xs) => [...xs, positionId]);
  };

  const invite = async (positionId: number, userId: number) => {
    const key = `${positionId}:${userId}`;
    const ok = await run(() => api(`/api/projects/${p.id}/invite`, { method: 'POST', body: JSON.stringify({ positionId, userId }) }), 'Приглашение отправлено');
    if (ok) setJustInvited((xs) => [...xs, key]);
  };

  const forPosition = (pos: Position): Cand[] => {
    const need = new Set(pos.skills.map(norm));
    if (!need.size) return [];
    return candidates
      .map((u: PublicUser) => ({ user: u, skills: u.skills.filter((s) => need.has(norm(s))) }))
      .filter((c: Cand) => c.skills.length > 0)
      .sort((a: Cand, b: Cand) => b.skills.length - a.skills.length || a.user.name.localeCompare(b.user.name));
  };

  return (
    <div>
      <button className="link" onClick={back}>← К проектам</button>
      <div className="card">
        <h2>{p.title}</h2>
        <p>{p.description}</p>
        <div className="muted">Владелец: {p.owner?.name || 'Участник'} · Участников: {p.membersCount} · Набор {p.isOpen ? 'открыт' : 'закрыт'}</div>
        <div className="row"><button className="btn secondary" onClick={share}>Поделиться</button></div>
        {isOwner && (
          <div className="row">
            <BusyButton className="btn secondary" onClick={() => run(() => api(`/api/projects/${p.id}/${p.isOpen ? 'close' : 'open'}`, { method: 'POST' }), 'Набор обновлён')}>{p.isOpen ? 'Закрыть набор' : 'Открыть набор'}</BusyButton>
            <button className="btn secondary" onClick={edit}>Редактировать проект</button>
            <button className="btn danger" onClick={() => setConfirmDelete(true)}>Удалить проект</button>
            <ConfirmDialog open={confirmDelete} title="Удалить проект" text="Удалить проект? Участники потеряют участие, заявки и приглашения пропадут." confirmText="Удалить" onCancel={() => setConfirmDelete(false)} onConfirm={remove} />
          </div>
        )}
        {isMember && <BusyButton className="btn secondary" onClick={() => run(() => api(`/api/projects/${p.id}/leave`, { method: 'POST' }), 'Вы покинули проект')}>Покинуть проект</BusyButton>}
      </div>
      <h3>Команда проекта</h3>
      <div className="card">
        {p.owner && (
          <div className="team-row">
            <div>
              <button className="link" onClick={() => openUser(p.owner)}>{p.owner.name}</button>
              <div className="muted">Владелец проекта</div>
            </div>
            {traceRow(p.ownerId, p.owner.name, me?.id === p.ownerId)}
          </div>
        )}
        {(p.members || []).filter((m: { id: number; name: string }) => m.id !== p.ownerId).map((m: { id: number; name: string }) => (
          <div key={m.id} className="team-row">
            <div>
              <strong>{m.name}</strong>
              <div className="muted">Участник</div>
            </div>
            {traceRow(m.id, m.name, me?.id === m.id)}
          </div>
        ))}
        {(p.members || []).filter((m: { id: number; name: string }) => m.id !== p.ownerId).length === 0 && <div className="muted">В команде пока только владелец. Следы появятся, когда в проекте будут участники.</div>}
      </div>
      <h3>Позиции</h3>
      {p.positions.map((pos: Position) => {
        const matched = isOwner && p.isOpen && pos.isOpen ? forPosition(pos) : [];
        return (
          <div key={pos.id} className="card">
            <div className="p-top">
              <h4>{pos.title} {!pos.isOpen && <span className="muted">(набор закрыт)</span>}</h4>
              {isOwner && (
                <BusyButton className="btn secondary" onClick={() => run(() => api(`/api/positions/${pos.id}/toggle`, { method: 'POST' }), pos.isOpen ? 'Позиция закрыта' : 'Позиция открыта')}>{pos.isOpen ? 'Закрыть позицию' : 'Открыть позицию'}</BusyButton>
              )}
            </div>
            <p>{pos.description}</p>
            <Tags items={pos.skills} />
            {!isOwner && !isMember && p.isOpen && pos.isOpen && (
              appliedIds.has(pos.id)
                ? <button className="btn secondary done" disabled>Заявка подана</button>
                : <BusyButton className="btn primary" onClick={() => apply(pos.id)}>Подать заявку</BusyButton>
            )}
            {!isOwner && !pos.isOpen && <div className="muted">Набор на позицию закрыт.</div>}
            {!isOwner && !p.isOpen && pos.isOpen && <div className="muted">Набор в проект закрыт.</div>}
            {matched.length > 0 && <CandidateList list={matched} positionId={pos.id} justInvited={justInvited} sent={invited} invite={invite} openUser={openUser} />}
          </div>
        );
      })}
      <ReportBox targetType="project" targetId={p.id} run={run} />
    </div>
  );
}
