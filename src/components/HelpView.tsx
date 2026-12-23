import { useEffect, useState } from 'react';
import { api, HelpPost, HELP_TYPES, HelpType, helpTypeRu } from '../api';
import { Avatar, BottomSheet, BusyButton, clearDraft, DraftNote, EmptyState, loadDraft, saveDraft, Skeleton, SkillInput, Tags } from './ui';

type HelpDraft = { formType: HelpType; title: string; description: string; link: string; skills: string[] };

export default function HelpView({ posts, loaded, run, openPost }: { posts: HelpPost[]; loaded: boolean; run: any; openPost: (id: number) => void }) {
  const draftKey = 'buildmate_draft_help_new';
  const [draft] = useState<HelpDraft | null>(() => loadDraft<HelpDraft>(draftKey));
  const [type, setType] = useState<'' | HelpType>('');
  const [q, setQ] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [creating, setCreating] = useState(!!draft);
  const [formType, setFormType] = useState<HelpType>(draft?.formType ?? 'need');
  const [title, setTitle] = useState(draft?.title ?? '');
  const [description, setDescription] = useState(draft?.description ?? '');
  const [link, setLink] = useState(draft?.link ?? '');
  const [skills, setSkills] = useState<string[]>(draft?.skills ?? []);
  const [restored, setRestored] = useState(!!draft);
  const [touched, setTouched] = useState(!!draft);

  // Черновик формы записи помощи: сохраняем локально до публикации или сброса.
  useEffect(() => {
    if (touched) saveDraft(draftKey, { formType, title, description, link, skills });
  }, [touched, formType, title, description, link, skills]);

  const resetDraft = () => {
    clearDraft(draftKey);
    setFormType('need'); setTitle(''); setDescription(''); setLink(''); setSkills([]);
    setRestored(false); setTouched(false);
  };

  const search = q.trim().toLowerCase();
  const filtered = posts.filter((p) => (!type || p.type === type) && (!search || `${p.title} ${p.description}`.toLowerCase().includes(search)));
  const hasFilter = !!(search || type);
  const resetSearch = () => { setQ(''); setType(''); };
  const canSave = title.trim().length >= 3 && description.trim().length > 0;

  const publish = async () => {
    const ok = await run(() => api('/api/help', { method: 'POST', body: JSON.stringify({ type: formType, title, description, link, skills }) }), 'Запись опубликована');
    if (ok) {
      clearDraft(draftKey);
      setFormType('need'); setTitle(''); setDescription(''); setLink(''); setSkills([]);
      setRestored(false); setTouched(false); setCreating(false);
    }
  };

  return (
    <div>
      <div className="p-top">
        <h2>Помощь</h2>
        <button className="btn primary" onClick={() => setCreating(!creating)}>{creating ? 'Свернуть' : '＋ Новая запись'}</button>
      </div>
      <p className="muted">Попросите помощи, предложите свой навык или попросите фидбек по работе.</p>
      {creating && (
        <div className="card">
          {(restored || touched) && <DraftNote onReset={resetDraft} />}
          <div className="muted">Тип записи</div>
          <div className="suggest">
            {HELP_TYPES.map((t) => <button key={t.value} className={`chip${formType === t.value ? ' on' : ''}`} onClick={() => { setFormType(t.value); setTouched(true); }}>{t.label}</button>)}
          </div>
          <label>Заголовок<input value={title} onChange={(e) => { setTitle(e.target.value); setTouched(true); }} maxLength={120} placeholder="Коротко, о чём запись" autoComplete="off" enterKeyHint="next" inputMode="text" /></label>
          <label>Описание<textarea value={description} onChange={(e) => { setDescription(e.target.value); setTouched(true); }} rows={4} maxLength={500} placeholder="Что нужно, что уже сделано, чем помочь" autoComplete="off" enterKeyHint="next" /></label>
          <div className="muted">{description.length}/500</div>
          <label>Ссылка (необязательно)<input value={link} onChange={(e) => { setLink(e.target.value); setTouched(true); }} maxLength={300} placeholder="https://..." type="url" inputMode="url" autoComplete="off" enterKeyHint="done" /></label>
          <label>Навыки<SkillInput value={skills} onChange={(v) => { setSkills(v); setTouched(true); }} /></label>
          <BusyButton className="btn primary" disabled={!canSave} onClick={publish}>Опубликовать</BusyButton>
          <p className="muted">Лимит: не более 5 записей в сутки. Сброс в 00:00 UTC.</p>
        </div>
      )}
      <div className="search-bar">
        <div className="search-row">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по записям..." type="search" inputMode="search" enterKeyHint="search" autoComplete="off" aria-label="Поиск по записям помощи" />
          <button className="btn secondary" onClick={() => setFilterOpen(true)} aria-label="Фильтр по типу записи">{type ? helpTypeRu(type) : 'Все типы'}</button>
        </div>
      </div>
      <BottomSheet open={filterOpen} onClose={() => setFilterOpen(false)} title="Тип записи">
        {[{ value: '', label: 'Все' }, ...HELP_TYPES].map((t) => (
          <button key={t.value} className={`sheet-option${type === t.value ? ' on' : ''}`} onClick={() => { setType(t.value as '' | HelpType); setFilterOpen(false); }}>{t.label}</button>
        ))}
      </BottomSheet>
      {!loaded && [0, 1, 2].map((i) => <Skeleton key={i} />)}
      {loaded && filtered.length === 0 && (hasFilter
        ? <EmptyState icon="🔍" title="Ничего не найдено" hint="Попробуйте изменить запрос или сбросить фильтр" action={<button className="btn primary" onClick={resetSearch}>Сбросить поиск</button>} />
        : <EmptyState icon="🤝" title="Записей пока нет" hint="Создайте первую запись — помощь начинается с простого вопроса" action={<button className="btn primary" onClick={() => setCreating(true)}>Создать запись</button>} />)}
      <div className="list stagger">
        {loaded && filtered.map((p) => (
          <article key={p.id} className="card clickable" role="button" tabIndex={0} aria-label={`Открыть запись: ${p.title}`} onClick={() => openPost(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPost(p.id); } }}>
            <div className="p-row">
              <Avatar name={p.author?.name || p.title} seed={p.id} />
              <div className="p-main">
                <div className="p-top">
                  <h2>{p.title}</h2>
                  <span className={`pill help-${p.type}`}>{helpTypeRu(p.type)}</span>
                </div>
                <p className="desc">{p.description}</p>
                <div className="muted">Автор: {p.author?.name || 'Участник'}{!p.isOpen ? ' · Запись закрыта' : ''} · Откликов: {p.responsesCount}</div>
                {p.matchedSkills.length > 0 && <div className="match">Подходит под ваши навыки: {p.matchedSkills.join(', ')}</div>}
                <Tags items={p.skills} />
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
