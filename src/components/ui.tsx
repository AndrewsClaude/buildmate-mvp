import { useEffect, useRef, useState } from 'react';
import { api, PublicUser, SKILL_SUGGESTIONS } from '../api';

export const contact = (u: PublicUser | null) => (u?.username ? `@${u.username}` : 'Контакт не указан');

export function dateRu(s: string): string {
  const d = new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function Avatar({ name, seed }: { name: string; seed: number }) {
  const hue = Math.abs(seed * 47) % 360;
  const letter = (name || '?').trim().charAt(0).toUpperCase();
  return <div className="avatar" style={{ background: `linear-gradient(135deg, hsl(${hue}, 65%, 52%), hsl(${(hue + 38) % 360}, 65%, 44%))` }}>{letter}</div>;
}

export function Skeleton() {
  return (
    <div className="card">
      <div className="p-row">
        <div className="sk sk-av" />
        <div className="p-main">
          <div className="sk sk-line" style={{ width: '65%' }} />
          <div className="sk sk-line" style={{ width: '90%' }} />
          <div className="sk sk-line" style={{ width: '45%' }} />
        </div>
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, hint, action }: any) {
  return (
    <div className="empty">
      <div className="empty-ico">{icon}</div>
      <h3>{title}</h3>
      {hint && <p className="muted">{hint}</p>}
      {action}
    </div>
  );
}

export function Tags({ items }: { items: string[] }) {
  if (!items.length) return null;
  return <div className="tags">{items.map((s) => <span key={s} className="tag">{s}</span>)}</div>;
}

// Диалог подтверждения вместо системного confirm(): фон затемняется (эффект фокуса),
// окно чуть меньше и остаётся сверху. Закрывается по клику вне, Escape или «Отмена».
export function ConfirmDialog({ open, title, text, confirmText = 'ОК', loading = false, onCancel, onConfirm }: any) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel?.(); }}>
      <div className="modal-panel" role="alertdialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        <p>{text}</p>
        <div className="modal-actions">
          <button className="btn secondary" disabled={loading} autoFocus onClick={onCancel}>Отмена</button>
          <button className={`btn danger${loading ? ' loading' : ''}`} disabled={loading} onClick={onConfirm}>{confirmText}</button>
        </div>
      </div>
    </div>
  );
}

// Нижняя шторка: выезжает снизу, учитывает safe area, закрывается свайпом вниз,
// кликом по фону и Escape. Не заменяет ConfirmDialog для подтверждений удаления.
export function BottomSheet({ open, title, onClose, children }: any) {
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startY = useRef<number | null>(null);
  useEffect(() => {
    if (!open) return;
    setDrag(0);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const down = (e: React.PointerEvent) => {
    startY.current = e.clientY;
    setDragging(true);
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* старые браузеры */ }
  };
  const move = (e: React.PointerEvent) => {
    if (startY.current === null) return;
    setDrag(Math.max(0, e.clientY - startY.current));
  };
  const up = () => {
    if (startY.current === null) return;
    const shouldClose = drag > 70;
    startY.current = null;
    setDragging(false);
    setDrag(0);
    if (shouldClose) onClose?.();
  };
  return (
    <div className="sheet-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div
        className={`sheet-panel${dragging ? ' dragging' : ''}`}
        role="dialog" aria-modal="true" aria-label={title || 'Действия'}
        style={{ transform: drag ? `translateY(${drag}px)` : undefined }}
      >
        <div className="sheet-grip" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-hidden="true"><span /></div>
        <div className="sheet-head">
          {title && <h3>{title}</h3>}
          <button className="link sheet-close" onClick={onClose} aria-label="Закрыть">×</button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

// Локальные черновики форм: сохраняем введённое, чтобы не потерять при закрытии или перезагрузке.
export function loadDraft<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch { return null; }
}
export function saveDraft(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* нет доступа к хранилищу */ }
}
export function clearDraft(key: string) {
  try { localStorage.removeItem(key); } catch { /* нет доступа к хранилищу */ }
}

export function DraftNote({ onReset }: { onReset: () => void }) {
  return (
    <div className="draft-note" role="status">
      <span>Черновик сохранён на этом устройстве</span>
      <button className="link" onClick={onReset}>Сбросить</button>
    </div>
  );
}

// Кнопка с загрузкой: пока запрос идёт, текст скрыт и крутится спиннер.
export function BusyButton({ className = 'btn primary', onClick, children, disabled }: any) {
  const [busy, setBusy] = useState(false);
  const click = async () => {
    setBusy(true);
    try { await onClick?.(); } finally { setBusy(false); }
  };
  return (
    <button className={`${className}${busy ? ' loading' : ''}`} disabled={busy || disabled} onClick={click}>
      {children}
    </button>
  );
}

export const SKILL_MAX_COUNT = 30;
export const SKILL_MAX_LEN = 30;
// Один и тот же навык без учёта регистра и лишних пробелов считается одним.
export const normSkill = (s: string) => s.trim().replace(/\s+/g, ' ');
export const skillKey = (s: string) => normSkill(s).toLowerCase();

export function SkillInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const existing = new Set(value.map(skillKey));
  const add = (s: string) => {
    const v = normSkill(s);
    if (!v) return;
    if (existing.has(skillKey(v))) { setNote('Такой навык уже добавлен.'); return; }
    if (value.length >= SKILL_MAX_COUNT) { setNote('Лимит: не больше 30 навыков.'); return; }
    onChange([...value, v]);
    setText('');
    setNote('');
  };
  const full = value.length >= SKILL_MAX_COUNT;
  return (
    <div>
      <div className="row">
        <input value={text} disabled={full} onChange={(e) => setText(e.target.value)} maxLength={SKILL_MAX_LEN} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(text); } }} placeholder="Навык, например React" aria-label="Новый навык" autoComplete="off" enterKeyHint="done" inputMode="text" />
        <button className="btn secondary" disabled={full} onClick={() => add(text)}>Добавить</button>
      </div>
      <div className="muted">{value.length}/{SKILL_MAX_COUNT} навыков · до {SKILL_MAX_LEN} символов каждый</div>
      {full && <div className="field-error">Лимит: не больше 30 навыков.</div>}
      {note && !full && <div className="field-error">{note}</div>}
      <div className="suggest">
        {SKILL_SUGGESTIONS.filter((s) => !existing.has(skillKey(s))).map((s) => <button key={s} className="chip" disabled={full} onClick={() => add(s)}>{s}</button>)}
      </div>
      <Tags items={value} />
      {value.length > 0 && <div className="muted">Нажмите на тег, чтобы убрать: {value.map((s) => <button key={s} className="link" onClick={() => onChange(value.filter((x) => x !== s))}>{s} ×</button>)}</div>}
    </div>
  );
}

const REPORT_REASONS = ['Спам', 'Мошенничество', 'Оскорбления', 'Не по теме', 'Другое'];

export function ReportBox({ targetType, targetId, run }: any) {
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const send = async () => {
    const extra = comment.trim().slice(0, 200);
    const text = reason === 'Другое' ? (extra || 'Другое') : extra ? `${reason}: ${extra}` : reason;
    const ok = await run(() => api('/api/reports', { method: 'POST', body: JSON.stringify({ targetType, targetId, reason: text }) }), 'Жалоба отправлена модераторам');
    if (ok) { setReason(''); setComment(''); }
  };
  return (
    <div className="report">
      <div className="muted">Причина жалобы</div>
      <div className="suggest">
        {REPORT_REASONS.map((r) => (
          <button key={r} className={`chip${reason === r ? ' on' : ''}`} onClick={() => setReason(r)}>{r}</button>
        ))}
      </div>
      <input value={comment} onChange={(e) => setComment(e.target.value)} maxLength={200} placeholder={reason === 'Другое' ? 'Опишите причину' : 'Комментарий (необязательно)'} aria-label="Комментарий к жалобе" autoComplete="off" enterKeyHint="done" />
      <div><BusyButton className="btn secondary" disabled={!reason} onClick={send}>Пожаловаться</BusyButton></div>
    </div>
  );
}
