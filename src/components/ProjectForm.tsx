import { useEffect, useState } from 'react';
import { api, Position } from '../api';
import { clearDraft, ConfirmDialog, DraftNote, loadDraft, saveDraft, SkillInput } from './ui';

type PosDraft = { id?: number; title: string; description: string; skills: string[] };
type ProjectDraft = { title: string; description: string; positions: PosDraft[] };

export default function ProjectForm({ run, done, exit, project, onDelete }: any) {
  const isEdit = !!project;
  const initialKey = isEdit ? `buildmate_draft_project_${project.id}` : 'buildmate_draft_project_new';
  const [draft] = useState<ProjectDraft | null>(() => loadDraft<ProjectDraft>(initialKey));
  const blankPositions = (): PosDraft[] => (project?.positions?.length
    ? project.positions.map((p: Position) => ({ id: p.id, title: p.title, description: p.description, skills: p.skills }))
    : [{ title: '', description: '', skills: [] }]);
  const [title, setTitle] = useState(draft?.title ?? (project?.title || ''));
  const [description, setDescription] = useState(draft?.description ?? (project?.description || ''));
  const [positions, setPositions] = useState<PosDraft[]>(draft?.positions?.length ? draft.positions : blankPositions());
  const [restored, setRestored] = useState(!!draft);
  const [touched, setTouched] = useState(!!draft);
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<number | null>(project?.id ?? null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const justCreated = !isEdit && savedId !== null;
  const draftKey = savedId ? `buildmate_draft_project_${savedId}` : 'buildmate_draft_project_new';

  // Черновик формы проекта: сохраняем локально до успешной отправки или явного сброса.
  useEffect(() => {
    if (touched) saveDraft(draftKey, { title, description, positions });
  }, [touched, title, description, positions, draftKey]);

  const resetDraft = () => {
    clearDraft(draftKey);
    setTitle(project?.title || '');
    setDescription(project?.description || '');
    setPositions(blankPositions());
    setRestored(false); setTouched(false);
  };

  const setPos = (i: number, patch: Partial<any>) => setPositions(positions.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  // Все поля обязательны: название и описание проекта, у каждой позиции название, описание и хотя бы один навык.
  const canSave = !saving && title.trim().length > 0 && description.trim().length > 0 && positions.length > 0
    && positions.every((p) => p.title.trim().length > 0 && p.description.trim().length > 0 && p.skills.length > 0);

  const submit = async () => {
    if (saving) return; // повторное нажатие не создаёт второй проект
    setSaving(true);
    try {
      const payload = JSON.stringify({ title, description, positions });
      if (savedId) {
        const ok = await run(() => api(`/api/projects/${savedId}`, { method: 'PUT', body: payload }), 'Изменения сохранены');
        if (ok) { clearDraft(draftKey); setTouched(false); setRestored(false); }
      } else {
        const created: any = await run(() => api('/api/projects', { method: 'POST', body: payload }), 'Ваш проект создан');
        if (created) {
          clearDraft('buildmate_draft_project_new');
          setTouched(false); setRestored(false);
          if (created?.id) setSavedId(created.id);
        }
      }
    } finally { setSaving(false); }
  };

  const remove = async () => {
    if (!savedId) return;
    setConfirmDelete(false);
    clearDraft(draftKey);
    if (onDelete) { onDelete(savedId); return; }
    const ok = await run(() => api(`/api/projects/${savedId}`, { method: 'DELETE' }), 'Проект удалён');
    if (ok) exit();
  };

  return (
    <section>
      <button className="link" onClick={done}>{isEdit ? '← К проекту' : '← К проектам'}</button>
      <h2>{justCreated ? 'Проект создан. Можно изменить или удалить' : isEdit ? 'Редактировать проект' : 'Создать проект'}</h2>
      {(restored || touched) && !justCreated && <DraftNote onReset={resetDraft} />}
      <label>Название<input value={title} onChange={(e) => { setTitle(e.target.value); setTouched(true); }} maxLength={49} autoComplete="off" enterKeyHint="next" inputMode="text" /></label>
      <div className="muted">{title.length}/49</div>
      <label>Описание<textarea value={description} onChange={(e) => { setDescription(e.target.value); setTouched(true); }} rows={4} maxLength={500} autoComplete="off" enterKeyHint="next" /></label>
      <div className="muted">{description.length}/500</div>
      {positions.map((pos, i) => (
        <div key={i} className="card">
          <label>Название позиции<input value={pos.title} onChange={(e) => { setPos(i, { title: e.target.value }); setTouched(true); }} maxLength={120} autoComplete="off" enterKeyHint="next" inputMode="text" /></label>
          <label>Что нужно делать<textarea value={pos.description} onChange={(e) => { setPos(i, { description: e.target.value }); setTouched(true); }} rows={2} maxLength={500} autoComplete="off" enterKeyHint="next" /></label>
          <div className="muted">{pos.description.length}/500</div>
          <label>Нужные навыки<SkillInput value={pos.skills} onChange={(v) => { setPos(i, { skills: v }); setTouched(true); }} /></label>
          {positions.length > 1 && <button className="link" onClick={() => { if (pos.id && !confirm('Убрать позицию? Заявки и приглашения на неё пропадут.')) return; setPositions(positions.filter((_, j) => j !== i)); setTouched(true); }}>Убрать позицию</button>}
        </div>
      ))}
      <button className="btn secondary" disabled={positions.length >= 10} onClick={() => { if (positions.length < 10) { setPositions([...positions, { title: '', description: '', skills: [] }]); setTouched(true); } }}>Добавить позицию</button>
      {positions.length >= 10 && <div className="muted">Больше 10 позиций добавить нельзя.</div>}
      <div className="row">
        {justCreated
          ? <button className="btn primary done" disabled>Проект создан</button>
          : <button className={`btn primary${saving ? ' loading' : ''}`} disabled={!canSave} onClick={submit}>{isEdit ? 'Сохранить изменения' : 'Создать проект'}</button>}
        {justCreated && <button className={`btn secondary${saving ? ' loading' : ''}`} disabled={!canSave} onClick={submit}>Сохранить изменения</button>}
        {savedId && <button className="btn danger" disabled={saving} onClick={() => setConfirmDelete(true)}>Удалить проект</button>}
        <ConfirmDialog open={confirmDelete} title="Удалить проект" text="Удалить проект? Участники потеряют участие, заявки и приглашения пропадут." confirmText="Удалить" onCancel={() => setConfirmDelete(false)} onConfirm={remove} />
      </div>
      {!canSave && !saving && <div className="muted">Заполните название и описание проекта, а у каждой позиции название, описание и хотя бы один навык.</div>}
    </section>
  );
}
