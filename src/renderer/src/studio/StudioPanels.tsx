import { useEffect, useState } from 'react';
import { MAX_DOCUMENT, MAX_QUESTION, type StudioDoc, type StudioId, type StudioMember } from '@shared/studio';

export function errorText(err: unknown) {
  return String(err).replace(/^.*?Error invoking remote method '[^']+': Error: /, '');
}

export function DocumentEditor({ member, doc }: { member: StudioMember; doc: StudioDoc }) {
  const [original, setOriginal] = useState<string>();
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const label = { memory: '기억', role: '역할', skill: member.skill }[doc];
  useEffect(() => {
    let current = true;
    void window.cth.studioDocument(member.id, doc).then(content => {
      if (current) { setOriginal(content); setText(content); }
    }).catch(err => { if (current) setError(errorText(err)); });
    return () => { current = false; };
  }, [member.id, doc]);
  async function save() {
    if (original === undefined) return;
    setSaving(true);
    try {
      setOriginal(await window.cth.studioDocument(member.id, doc, { previous: original, value: text }));
      setSaved(true);
      setError('');
    } catch (err) { setError(errorText(err)); }
    finally { setSaving(false); }
  }
  return <section className="studio-document">
    <b>{member.name} · {label}</b>
    <p>{doc === 'memory' ? '채널의 말투나 편집 원칙을 적어 두세요.' : '이 팀원이 작업할 때 따르는 지침이에요.'} 저장하면 다음 대화부터 적용돼요.</p>
    <textarea aria-label={label} value={text} disabled={original === undefined || saving} maxLength={MAX_DOCUMENT}
      onChange={e => { setText(e.target.value); setSaved(false); }} />
    {error && <p role="alert">{error}</p>}
    <button className="studio-primary" disabled={saving || original === undefined || original === text} onClick={() => void save()}>
      {saving ? '저장 중' : saved ? '저장 완료' : '저장'}
    </button>
  </section>;
}

export type WorkItem = { id: string; owner: StudioId; name: string; brief: string; answer: string; waiting: boolean };

export function WorkPanel({ tab, items, member, working, reply, showQuestions }: {
  tab: 'Tasks' | 'Ask me'; items: WorkItem[]; member: StudioMember;
  working: Partial<Record<StudioId, string>>;
  reply: (owner: StudioId, text: string, item?: WorkItem) => Promise<void>;
  showQuestions: () => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const waiting = tab === 'Ask me';
  const visible = waiting ? items.filter(i => i.waiting) : items;
  function composer(item?: WorkItem) {
    const owner = item?.owner ?? member.id;
    const key = item?.id ?? owner;
    const draft = drafts[key] ?? '';
    const placeholder = item ? item.name + '에게 답변하기' : member.name + '에게 맡길 작업';
    return <form onSubmit={e => {
      e.preventDefault();
      setErrors(prev => ({ ...prev, [key]: '' }));
      void reply(owner, draft, item).then(() => setDrafts(prev => ({ ...prev, [key]: '' })))
        .catch(err => setErrors(prev => ({ ...prev, [key]: errorText(err) })));
    }}>
      <textarea rows={2} aria-label={placeholder} placeholder={placeholder} value={draft} maxLength={MAX_QUESTION}
        disabled={!!working[owner]} onChange={e => setDrafts(prev => ({ ...prev, [key]: e.target.value }))} />
      {errors[key] && <p role="alert">{errors[key]}</p>}
      <button className="studio-primary" disabled={!!working[owner] || !draft.trim()}>{item ? '답변하고 계속하기' : '작업 시작'}</button>
    </form>;
  }
  return <div className="studio-work">
    <b>{waiting ? '내 답변을 기다리는 질문' : '팀 전체 작업'}</b>
    {!waiting && composer()}
    {Object.entries(working).map(([owner, brief]) => <p role="status" key={owner}>{brief}</p>)}
    {!visible.length && <p>{waiting ? '지금은 답할 질문이 없어요.' : '직원을 선택하고 첫 작업을 맡겨 보세요.'}</p>}
    {visible.map(item => <article key={item.id}>
      <strong>{item.name} · {item.waiting ? '답변 대기' : '완료'}</strong>
      <p>{item.brief}</p>
      <div>{item.answer}</div>
      {waiting ? composer(item) : item.waiting && <button className="studio-text" onClick={showQuestions}>질문에 답하기 →</button>}
    </article>)}
  </div>;
}
