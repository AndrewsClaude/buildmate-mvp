import { useEffect, useRef, useState } from 'react';
import { api, RelayDialog } from '../api';
import { BusyButton, ReportBox } from './ui';

function timeRu(s: string): string {
  const d = new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);
  return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export default function RelayView({ threadId, run, back, onRead, openProject, openHelp }: { threadId: number; run: any; back: () => void; onRead: () => void; openProject: (id: number) => void; openHelp: (id: number) => void }) {
  const [dialog, setDialog] = useState<RelayDialog | null>(null);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [report, setReport] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const load = async () => {
    try {
      const d = await api<RelayDialog>(`/api/relay/${threadId}/messages`);
      setDialog(d);
      setErr('');
      if (d.messages.some((m) => !m.mine && !m.readAt)) {
        await api(`/api/relay/${threadId}/read`, { method: 'POST' });
        const fresh = await api<RelayDialog>(`/api/relay/${threadId}/messages`);
        setDialog(fresh);
        onRead();
      }
    } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { setDialog(null); setText(''); load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [threadId]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [dialog?.messages.length]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    try {
      await api(`/api/relay/${threadId}/messages`, { method: 'POST', body: JSON.stringify({ text: body }) });
      setText('');
      await load();
      onRead();
    } catch (e: any) { setErr(e.message); }
  };

  if (!dialog) {
    return (
      <div>
        <button className="link" onClick={back}>← Назад</button>
        {err ? <div className="card muted">{err}</div> : <div className="card"><div className="spinner" /></div>}
      </div>
    );
  }
  const { thread, messages, canWrite } = dialog;

  return (
    <div>
      <button className="link" onClick={back}>← Назад</button>
      <div className="card">
        <div className="p-top">
          <div className="row">
            <h2>{thread.other.name}</h2>
            {thread.other.username && <span className="muted">@{thread.other.username}</span>}
          </div>
          <button className="link" onClick={() => setReport(!report)}>{report ? 'Скрыть жалобу' : 'Пожаловаться'}</button>
        </div>
        <div className="muted">{thread.title}{thread.subtitle ? ` · ${thread.subtitle}` : ''}</div>
        <div className="row">
          {thread.projectId && <button className="link" onClick={() => openProject(thread.projectId as number)}>Открыть проект</button>}
          {thread.helpPostId && <button className="link" onClick={() => openHelp(thread.helpPostId as number)}>Открыть запись</button>}
        </div>
        {report && <ReportBox targetType="user" targetId={thread.other.id} run={run} />}
      </div>

      <div className="chat">
        {messages.length === 0 && <div className="card muted">Сообщений пока нет. Напишите первым: договоритесь о задаче, сроках и следующем шаге.</div>}
        {messages.map((m) => (
          <div key={m.id} className={`msg${m.mine ? ' mine' : ''}`}>
            <div className="msg-text">{m.text}</div>
            <div className="msg-meta">{m.mine && m.readAt ? 'Прочитано · ' : ''}{timeRu(m.createdAt)}</div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {canWrite ? (
        <div className="chat-input">
          <div className="chat-field">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={1000} placeholder="Написать сообщение..." aria-label="Текст сообщения" autoComplete="off" enterKeyHint="send" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
            <div className="muted">{text.length}/1000</div>
          </div>
          <BusyButton className="btn primary" disabled={!text.trim()} onClick={send}>Отправить</BusyButton>
        </div>
      ) : (
        <div className="card muted">Собеседник недоступен. История чата остаётся, писать нельзя.</div>
      )}
      {err && <div className="field-error">{err}</div>}
    </div>
  );
}
