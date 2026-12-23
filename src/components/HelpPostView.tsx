import { useEffect, useState } from 'react';
import { api, HelpDetail, helpTypeRu, PublicUser } from '../api';
import { Avatar, BusyButton, ConfirmDialog, ReportBox, Tags } from './ui';

export default function HelpPostView({ id, me, run, back, openThread, openUser, onDelete }: { id: number; me: PublicUser | null; run: any; back: () => void; openThread: (threadId: number) => void; openUser: (u: PublicUser) => void; onDelete: (id: number) => void }) {
  const [detail, setDetail] = useState<HelpDetail | null>(null);
  const [text, setText] = useState('');
  const [loadError, setLoadError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = async () => {
    try { setDetail(await api<HelpDetail>(`/api/help/${id}`)); setLoadError(''); }
    catch (e: any) { setLoadError(e.message); }
  };
  useEffect(() => { load(); }, [id]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    const r = await run(fn, ok);
    if (r) await load();
    return r;
  };

  if (!detail) {
    return (
      <div>
        <button className="link" onClick={back}>← К помощи</button>
        {loadError ? <div className="card muted">{loadError}</div> : <div className="card"><div className="spinner" /></div>}
      </div>
    );
  }
  const { post, responses, isOwner } = detail;
  const myResponse = responses.find((r) => r.authorId === me?.id);
  const respond = async () => {
    const r = await act(() => api(`/api/help/${id}/respond`, { method: 'POST', body: JSON.stringify({ text }) }), 'Отклик отправлен');
    if (r) setText('');
  };
  const toggle = () => act(() => api(`/api/help/${id}/toggle`, { method: 'POST' }), post.isOpen ? 'Запись закрыта' : 'Запись снова открыта');
  const remove = () => {
    setConfirmDelete(false);
    onDelete(id);
  };

  return (
    <div>
      <button className="link" onClick={back}>← К помощи</button>
      <div className="card">
        <div className="p-top">
          <h2>{post.title}</h2>
          <span className={`pill help-${post.type}`}>{helpTypeRu(post.type)}</span>
        </div>
        <p>{post.description}</p>
        {post.link && <p><a className="link" href={post.link} target="_blank" rel="noopener noreferrer">Открыть ссылку ↗</a></p>}
        <div className="muted">Автор: {post.author ? <button className="link" onClick={() => openUser(post.author as PublicUser)}>{post.author.name}</button> : 'Участник'} · Откликов: {post.responsesCount}{!post.isOpen ? ' · Запись закрыта' : ''}</div>
        <Tags items={post.skills} />
        {isOwner && (
          <div className="row">
            <BusyButton className="btn secondary" onClick={toggle}>{post.isOpen ? 'Закрыть запись' : 'Открыть снова'}</BusyButton>
            <button className="btn danger" onClick={() => setConfirmDelete(true)}>Удалить запись</button>
          </div>
        )}
        <ConfirmDialog open={confirmDelete} title="Удалить запись" text="Удалить запись? Отклики и чаты по ним пропадут." confirmText="Удалить" onCancel={() => setConfirmDelete(false)} onConfirm={remove} />
      </div>

      {!isOwner && (myResponse
        ? <div className="card muted">Вы уже откликнулись на эту запись.</div>
        : post.isOpen
          ? (
            <div className="card">
              <h3>Откликнуться</h3>
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={300} placeholder="Напишите, чем можете помочь или что предлагаете" aria-label="Текст отклика" autoComplete="off" enterKeyHint="done" />
              <div className="muted">{text.length}/300</div>
              <BusyButton className="btn primary" disabled={!text.trim()} onClick={respond}>Отправить отклик</BusyButton>
              <p className="muted">После отклика откроется чат с автором записи.</p>
            </div>
          )
          : <div className="card muted">Запись закрыта, отклики не принимаются.</div>)}

      <h3>Отклики</h3>
      {responses.length === 0 && <div className="card muted">Откликов пока нет.</div>}
      {responses.map((r) => (
        <div key={r.id} className="card">
          <div className="p-top">
            <div className="row">
              <Avatar name={r.author?.name || 'У'} seed={r.authorId} />
              <div>
                <strong>{r.author ? <button className="link" onClick={() => openUser(r.author as PublicUser)}>{r.author.name}</button> : 'Участник'}</strong>
                {r.authorId === me?.id && <div className="muted">Это ваш отклик</div>}
              </div>
            </div>
          </div>
          <p>{r.text}</p>
          {r.threadId && <BusyButton className="btn secondary" onClick={() => openThread(r.threadId as number)}>Открыть чат</BusyButton>}
        </div>
      ))}

      {!isOwner && <ReportBox targetType="help" targetId={post.id} run={run} />}
    </div>
  );
}
