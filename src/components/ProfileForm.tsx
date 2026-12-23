import { useEffect, useState } from 'react';
import { api } from '../api';
import { BusyButton, clearDraft, ConfirmDialog, contact, DraftNote, loadDraft, saveDraft, SkillInput } from './ui';
import UserReviews from './UserReviews';

type ProfileDraft = { name: string; about: string; skills: string[] };

export default function ProfileForm({ me, run }: any) {
  const draftKey = `buildmate_draft_profile_${me.id}`;
  const [draft] = useState<ProfileDraft | null>(() => loadDraft<ProfileDraft>(draftKey));
  const [name, setName] = useState(draft?.name ?? me.name);
  const [about, setAbout] = useState(draft?.about ?? me.about);
  const [skills, setSkills] = useState<string[]>(draft?.skills ?? me.skills);
  const [restored, setRestored] = useState(!!draft);
  const [touched, setTouched] = useState(!!draft);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Все поля обязательны: кнопка активна, только когда заполнено каждое поле.
  const canSave = name.trim().length > 0 && about.trim().length > 0 && skills.length > 0;

  // Черновик формы профиля: сохраняем локально, пока пользователь не отправит форму или не сбросит её.
  useEffect(() => {
    if (touched) saveDraft(draftKey, { name, about, skills });
  }, [touched, name, about, skills]);

  const resetDraft = () => {
    clearDraft(draftKey);
    setName(me.name); setAbout(me.about); setSkills(me.skills);
    setRestored(false); setTouched(false);
  };

  const save = async () => {
    const ok = await run(() => api('/api/me', { method: 'PUT', body: JSON.stringify({ name, about, skills }) }), 'Профиль сохранён');
    if (ok) {
      clearDraft(draftKey);
      setRestored(false);
      setTouched(false);
    }
  };

  const removeProfile = async () => {
    setConfirmDelete(false);
    setDeleting(true);
    try {
      await api('/api/me', { method: 'DELETE' });
      clearDraft(draftKey);
      // Удалённый аккаунт не должен оставаться в сессии: сервер при следующем запросе
      // создал бы пустой профиль заново. Чистим токен и перезагружаем на экран входа.
      try { localStorage.removeItem('buildmate_session'); } catch { /* private window */ }
      window.location.reload();
    } catch (e: any) {
      setDeleting(false);
      run(() => { throw e; }, '');
    }
  };

  return (
    <div>
      <h2>Мой профиль</h2>
      <div className="card">
        <div className="muted">Контакт: {contact(me)}</div>
        {(restored || touched) && <DraftNote onReset={resetDraft} />}
        <label>Имя *<input value={name} onChange={(e) => { setName(e.target.value); setTouched(true); }} autoComplete="name" enterKeyHint="next" inputMode="text" /></label>
        <label>О себе *<textarea value={about} onChange={(e) => { setAbout(e.target.value); setTouched(true); }} rows={3} maxLength={500} autoComplete="off" enterKeyHint="next" /></label>
        <div className="muted">{about.length}/500</div>
        <label>Мои навыки *<SkillInput value={skills} onChange={(v) => { setSkills(v); setTouched(true); }} /></label>
        <div className="muted">* Все поля обязательны. Без них сохранить нельзя.</div>
        <BusyButton className="btn primary" disabled={!canSave} onClick={save}>Сохранить</BusyButton>
        {!canSave && <div className="muted">Заполните имя, «О себе» и хотя бы один навык.</div>}
      </div>
      <UserReviews userId={me.id} run={run} />
      <hr />
      <button className={`btn danger${deleting ? ' loading' : ''}`} disabled={deleting} onClick={() => setConfirmDelete(true)}>Удалить профиль</button>
      <ConfirmDialog open={confirmDelete} title="Удалить профиль" text="Удалить профиль? Проекты останутся без автора." confirmText="Удалить" loading={deleting} onCancel={() => setConfirmDelete(false)} onConfirm={removeProfile} />
      <p className="muted">Удаление профиля отменить нельзя. Лимиты в сутки: 5 заявок, 10 приглашений, 5 записей помощи, 10 откликов, 60 сообщений в чате, 20 следов и 10 жалоб. Сброс в 00:00 UTC.</p>
    </div>
  );
}
