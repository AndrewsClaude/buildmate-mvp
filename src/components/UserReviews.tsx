import { useEffect, useState } from 'react';
import { api, Review } from '../api';
import { BusyButton, dateRu, ReportBox } from './ui';

function ReviewCard({ r, run, reload }: { r: Review; run: any; reload: () => Promise<void> | void }) {
  const [report, setReport] = useState(false);
  const remove = async () => {
    const ok = await run(() => api(`/api/reviews/${r.id}`, { method: 'DELETE' }), 'След удалён');
    if (ok) await reload();
  };
  return (
    <div className="card">
      <div className="muted">Проект «{r.projectTitle}»</div>
      <p>{r.text}</p>
      <div className="muted">Автор: {r.author?.name || 'Участник'}{r.createdAt ? ` · ${dateRu(r.createdAt)}` : ''}</div>
      <div className="row">
        {r.mine && <BusyButton className="btn secondary" onClick={remove}>Удалить след</BusyButton>}
        {!r.mine && <button className="link" onClick={() => setReport(!report)}>{report ? 'Скрыть жалобу' : 'Пожаловаться'}</button>}
      </div>
      {report && <ReportBox targetType="review" targetId={r.id} run={run} />}
    </div>
  );
}

export default function UserReviews({ userId, run }: { userId: number; run: any }) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loaded, setLoaded] = useState(false);
  const load = async () => {
    try { setReviews(await api<Review[]>(`/api/users/${userId}/reviews`)); } catch { setReviews([]); }
    finally { setLoaded(true); }
  };
  useEffect(() => { setLoaded(false); load(); }, [userId]);
  return (
    <div>
      <h2>След сотрудничества</h2>
      {loaded && reviews.length > 0 && <div className="muted">Подтверждённых совместных работ: {reviews.length}</div>}
      {loaded && reviews.length === 0 && <div className="card muted">Подтверждённых совместных работ пока нет. След появляется, когда участник общего проекта оставляет отзыв.</div>}
      {reviews.map((r) => <ReviewCard key={r.id} r={r} run={run} reload={load} />)}
    </div>
  );
}
