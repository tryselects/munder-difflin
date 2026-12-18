import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ProviderLogo } from '@/components/ProviderLogo';
import { useStore, type Agent } from '@/store/store';
import { classifyEngineAvailability } from '@shared/engineAvailability';
import { presetAvatarId } from '@shared/avatars';
import { latestTasks, MAX_QUESTION, podcastTeam, type StudioId, type StudioMember, type StudioProvider, type StudioSetup, type StudioState } from '@shared/studio';
import { DocumentEditor, WorkPanel, errorText, type WorkItem } from './StudioPanels';
import './studio.css';

const OfficeFloor = lazy(async () => ({ default: (await import('@/scene/office/OfficeFloor')).OfficeFloor }));
const engines = { codex: 'ChatGPT', claude: 'Claude' };
const questions: Record<StudioId, string> = {
  producer: '첫 팟캐스트 쇼츠를 만들려면 어떤 자료가 필요해?',
  researcher: '인터뷰에서 좋은 쇼츠 구간을 고르는 기준을 알려줘.',
  copywriter: '“퇴사하고 첫 고객을 만난 날”을 주제로 제목 3개를 써줘.',
  editor: '이 대본으로 쇼츠 제목과 장면별 자막을 포함한 세로 편집안을 만들어 줘.',
  reviewer: '쇼츠를 올리기 전에 확인할 항목을 정리해 줘.'
};
function Portrait({ member }: { member: StudioMember }) {
  return <span className="studio-face" aria-hidden="true" data-color={member.accent}>{member.name[0]}</span>;
}

function StudioLabel() {
  return <div className="studio-tag">
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="currentColor">
      <path d="M2 5a2 2 0 0 1 2-2h11L6 21H4a2 2 0 0 1-2-2zM18 3h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9z" />
    </svg> Shorts Studio
  </div>;
}

function Setup({ existing, onSave, onBack }: {
  existing?: StudioState;
  onSave: (state: StudioState) => void;
  onBack: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? '');
  const [provider, setProvider] = useState<StudioProvider>(existing?.provider ?? 'codex');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [installed, setInstalled] = useState<StudioProvider[]>();
  useEffect(() => {
    void window.cth.toolsStatus().then(tools => {
      const available = (['codex', 'claude'] as const).filter(id => classifyEngineAvailability(tools, id).state === 'installed');
      setInstalled(available);
    }).catch(() => {});
  }, []);
  async function create() {
    const setup: StudioSetup = { name, provider, preset: 'podcast' };
    setBusy(true);
    try { onSave(existing ? await window.cth.studioUpdate(setup) : await window.cth.studioCreate(setup)); }
    catch (err) { setError(errorText(err)); setBusy(false); }
  }
  return <div className="studio-setup">
    <section className="studio-sheet">
      <form onSubmit={e => { e.preventDefault(); if (!busy) void create(); }}>
        <StudioLabel />
        <h1>{existing ? '스튜디오 설정' : '스튜디오 만들기'}</h1>
        <p>{existing ? 'AI를 바꾸면 다음 메시지부터 최근 대화도 새 AI에 전달돼요.' : '회사 이름과 팀이 사용할 AI를 정해 주세요.'}</p>
        <label htmlFor="company">회사 이름</label>
        <input id="company" placeholder="예) 오후 세 시 스튜디오" maxLength={40} required autoFocus
          value={name} onChange={e => setName(e.target.value)} />
        <fieldset>
          <legend>팀이 사용할 AI</legend>
          <div className="studio-options">
            {(['codex', 'claude'] as const).map(id => <button type="button" key={id}
              aria-pressed={provider === id} onClick={() => setProvider(id)}>
              <ProviderLogo provider={id} size={21} />{engines[id]}{provider === id && <span aria-hidden="true">✓</span>}
            </button>)}
          </div>
        </fieldset>
        <p className="studio-help">{provider === 'codex' ? 'Codex' : 'Claude Code'}
          {installed && !installed.includes(provider) ? ' 설치 후 로그인하면 대화할 수 있어요.' : '에 로그인한 계정으로 대화할 때만 사용량이 발생해요.'}</p>
        {error && <p role="alert">{error}</p>}
        <button className="studio-primary" disabled={!name.trim() || busy}>{busy ? '저장 중…' : existing ? '설정 저장' : '팀 만들기'} <span aria-hidden="true">→</span></button>
        <button type="button" className="studio-text" onClick={onBack} disabled={busy}>{existing ? '취소' : '기존 Munder Difflin 설정 열기'}</button>
      </form>
      <aside>
        <div className="studio-tag">{existing ? '현재 팀' : '기본 팀'}</div>
        <h2>팟캐스트 쇼츠 팀</h2>
        <p>대화에서 한 편의 쇼츠를 기획하는 팀이에요.</p>
        <ul>{(existing?.members ?? podcastTeam).map(m => <li key={m.id}>
          <Portrait member={m} />
          <div><strong>{m.name}</strong> <span>{m.title}</span><p>{m.skill}</p></div>
        </li>)}</ul>
      </aside>
    </section>
  </div>;
}

const tabs = ['Chat', 'Tasks', 'Ask me', 'Memory', 'Skills'] as const;
type Tab = typeof tabs[number];
type Thread = { draft?: string; sending?: string; error?: string };
function Office({ state, fresh, onUpdate }: {
  state: StudioState; fresh: boolean; onUpdate: (state: StudioState) => void;
}) {
  const settings = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  useLayoutEffect(() => { if (editing) settings.current?.showModal(); }, [editing]);
  const [tab, setTab] = useState<Tab>('Chat');
  const [working, setWorking] = useState<Partial<Record<StudioId, string>>>({});
  const ccRequest = useStore(s => s.ccTabRequest);
  useEffect(() => {
    if (ccRequest?.tab === 'tasks') setTab('Tasks');
    if (ccRequest?.tab === 'human') setTab('Ask me');
  }, [ccRequest]);
  const selected = useStore(s => s.selectedId);
  const [members, setMembers] = useState(state.members);
  const [threads, setThreads] = useState<Partial<Record<StudioId, Thread>>>({});
  const items = members.flatMap(m => latestTasks(m.history).map(turn => ({
    ...turn.task, owner: m.id, name: m.name, answer: turn.answer
  })));
  const count = items.filter(item => item.waiting).length;
  const busy = members.filter(m => working[m.id] || threads[m.id]?.sending).length;
  const status = (m: StudioMember) => working[m.id] ? '작업 중' : threads[m.id]?.sending ? '답변 중'
    : items.some(i => i.owner === m.id && i.waiting) ? '답변 대기' : '대기 중';
  const member = members.find(m => m.id === selected) ?? members[0];
  const { id, history } = member;
  const thread = threads[id] ?? {};
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const team = state.members.map((m): Agent => ({
      id: m.id, name: m.name, isGod: m.id === 'producer', character: presetAvatarId(m.avatar),
      accent: m.accent, description: m.job, goal: m.skill, project: state.name, tmuxTarget: '',
      provider: state.provider, cwd: m.cwd, status: 'idle', action: '대기 중', progress: 0, currentStation: 'desk'
    }));
    // The studio manifest owns these seats. Classic's PTY restore and demo loop stay off.
    useStore.setState({ agents: team, selectedId: team[0].id, fullscreenAgentId: null, ideOpen: false });
  }, [state]);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [id, history, thread.sending, thread.error, tab]);

  function patch(change: Thread) {
    setThreads(prev => ({ ...prev, [id]: { ...prev[id], ...change } }));
  }
  async function work(owner: StudioId, text: string, item?: WorkItem) {
    const person = members.find(m => m.id === owner)!;
    const { updateAgent } = useStore.getState();
    setWorking(old => ({ ...old, [owner]: person.name + ' · 작업 중' }));
    updateAgent(owner, { status: 'thinking', action: '작업 중' });
    try {
      const turn = await window.cth.studioAsk(owner, text,
        item ? { kind: 'answer', taskId: item.id, expected: item.answer } : { kind: 'start' });
      setMembers(all => all.map(m => m.id === owner ? { ...m, history: [...m.history, turn] } : m));
      if (item && !turn.task?.waiting) setTab(old => old === 'Ask me' ? 'Tasks' : old);
    } finally {
      setWorking(old => { const next = { ...old }; delete next[owner]; return next; });
      updateAgent(owner, { status: 'idle', action: '대기 중' });
    }
  }
  async function send() {
    const message = thread.draft?.trim();
    if (!message || thread.sending || working[id]) return;
    patch({ sending: message, draft: '', error: '' });
    const { updateAgent } = useStore.getState();
    updateAgent(id, { status: 'thinking', action: '답변 작성 중' });
    try {
      const turn = await window.cth.studioAsk(id, message);
      setMembers(all => all.map(m => m.id === id ? { ...m, history: [...m.history, turn] } : m));
      patch({ sending: undefined });
    } catch (e) {
      patch({ sending: undefined, draft: message, error: errorText(e) });
    } finally {
      updateAgent(id, { status: 'idle', action: '대기 중' });
    }
  }

  return <main className="studio-office">
    <header className="cth-titlebar-drag">
      <StudioLabel />
      <strong>{state.name}</strong>
      <button className="studio-settings" aria-label="스튜디오 설정" disabled={!!Object.keys(working).length || Object.values(threads).some(t => t.sending)}
        onClick={() => setEditing(true)}>
        <ProviderLogo provider={state.provider} /> {engines[state.provider]} <span aria-hidden="true">⌄</span>
      </button>
    </header>
    {editing && <dialog ref={settings} onClose={() => setEditing(false)} aria-label="스튜디오 설정">
      <Setup existing={state} onSave={next => { setEditing(false); onUpdate(next); }} onBack={() => settings.current?.close()} />
    </dialog>}
    <section className="studio-stage">
      <div className="studio-overview">
        <h2>팟캐스트 쇼츠 팀</h2>
        <span>팀원 {members.length}명</span>
        <button onClick={() => setTab('Tasks')}>진행 중 {busy}</button>
        <button onClick={() => setTab('Ask me')}>답변 대기 {count}</button>
      </div>
      <div className="studio-map">
        <Suspense fallback={<p>사무실을 열고 있어요…</p>}><OfficeFloor studio={fresh && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'arrive' : 'restore'} /></Suspense>
      </div>
      <nav aria-label="팟캐스트 쇼츠 팀">{members.map(m =>
        <button key={m.id} aria-pressed={id === m.id} onClick={() => useStore.getState().select(m.id)}>
          <Portrait member={m} />
          <span><strong>{m.name}</strong><small>{m.title}</small><small className="studio-status" data-status={status(m)}>{status(m)}</small></span>
        </button>)}</nav>
    </section>
    <section className="studio-chat" aria-label={member.name + ' 대화'}>
      <header>
        <Portrait member={member} />
        <div><h2>{member.name} <span>{member.title}</span></h2>
          <p>{status(member)} · {member.skill}</p></div>
        <button title="역할과 스킬 폴더 열기" aria-label="역할과 스킬 폴더 열기"
          onClick={() => void window.cth.studioFolder(id).then(error => patch({ error })).catch(e => patch({ error: errorText(e) }))}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true"><path d="M2 7V5a2 2 0 0 1 2-2h6l3 3h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7ZM2 10h20" /></svg></button>
      </header>
      <nav className="studio-tabs" aria-label="팀 운영">{tabs.map(name =>
        <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
          {name}{name === 'Ask me' && count > 0 && ' ' + count}
        </button>)}</nav>
      <div className="studio-chat-body" hidden={tab !== 'Chat'}>
      <div className="studio-thread" ref={list} role="log">
        <div className="studio-bubble">{member.job}</div>
        {history.map((turn, index) => <div className="studio-turn" key={index}>
          <div className="studio-bubble mine">{turn.question}</div>
          <div className="studio-bubble">{turn.answer}</div>
        </div>)}
        {thread.sending && <><div className="studio-bubble mine">{thread.sending}</div><div role="status">{member.name}님이 답변을 쓰고 있어요…</div></>}
        {!history.length && !thread.sending && <button className="studio-suggest" onClick={() => {
          patch({ draft: questions[id] }); input.current?.focus();
        }}>{questions[id]} <span aria-hidden="true">→</span></button>}
        {thread.error && <p role="alert">{thread.error}</p>}
      </div>
      <form onSubmit={e => { e.preventDefault(); void send(); }}>
        <textarea ref={input} rows={3} maxLength={MAX_QUESTION} placeholder={member.name + '에게 메시지 보내기'}
          aria-label={member.name + '에게 메시지 보내기'} disabled={!!thread.sending || !!working[id]} value={thread.draft ?? ''}
          onChange={e => patch({ draft: e.target.value })} onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) { e.preventDefault(); void send(); }
          }} />
        <button className="studio-primary" disabled={!thread.draft?.trim() || !!thread.sending || !!working[id]}>보내기 </button>
      </form>
      </div>
      <div className="studio-tab-content" hidden={tab !== 'Tasks' && tab !== 'Ask me'}>
        <WorkPanel tab={tab === 'Ask me' ? tab : 'Tasks'} items={items} member={member}
          working={working} reply={work} showQuestions={() => setTab('Ask me')} />
      </div>
      {members.map(m => <div className="studio-tab-content" key={m.id}
        hidden={m.id !== id || (tab !== 'Memory' && tab !== 'Skills')}>
        <div hidden={tab !== 'Memory'}><DocumentEditor member={m} doc="memory" /></div>
        <div hidden={tab !== 'Skills'}>
          <DocumentEditor member={m} doc="skill" />
          <DocumentEditor member={m} doc="role" />
        </div>
      </div>)}
    </section>
  </main>;
}

export function StudioApp({ onClassic }: { onClassic: () => void }) {
  const [fresh, setFresh] = useState(false);
  const [studio, setStudio] = useState<StudioState | null>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void window.cth.studioLoad().then(result => { if (current) setStudio(result); })
      .catch(e => { if (current) setError(errorText(e)); });
    return () => { current = false; };
  }, []);
  return <div className="studio" lang="ko" dir="ltr">
    <div className="studio-drag cth-titlebar-drag" />
    {error ? <main className="studio-setup"><p role="alert">{error}</p><button onClick={() => location.reload()}>다시 열기</button></main>
      : studio ? <Office state={studio} fresh={fresh} onUpdate={setStudio} /> : studio === null ? <Setup onSave={next => { setFresh(true); setStudio(next); }} onBack={onClassic} /> : null}
  </div>;
}
