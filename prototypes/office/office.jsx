import React, { useState, useEffect, useContext, createContext } from 'react';
import { createRoot } from 'react-dom/client';
import {
  LuChevronRight,
  LuChevronDown,
  LuPlus,
  LuX,
  LuSettings2,
  LuSearch,
  LuActivity,
  LuSquareTerminal,
  LuCircleCheck,
  LuListTodo,
  LuList,
  LuColumns3,
  LuPanelLeft,
  LuLayoutGrid,
  LuMessagesSquare,
  LuMessageCircleQuestion,
  LuZap,
  LuBrain,
  LuNetwork,
  LuBookOpen,
  LuUsers,
  LuHistory,
  LuGitBranch,
  LuEllipsis,
  LuArrowUp,
  LuArrowUpRight,
  LuPaperclip,
  LuMaximize2,
  LuHash,
  LuSend,
  LuPencilLine,
  LuClapperboard,
  LuMonitor,
  LuBot,
  LuChartGantt,
  LuUserPlus,
  LuPanelRightOpen,
  LuInfo,
  LuHouse,
  LuLayers,
  LuSquareCheck,
  LuFolder,
  LuMessageSquare,
} from 'react-icons/lu';
import map from './map.png';
import openai from '../../src/renderer/src/assets/logos/limits/openai-blossom.svg';
import claude from '../../src/renderer/src/assets/logos/limits/claude-code-spark.svg';
import './office.css';

const modes = ['클래식', '채널', '칸반', '팀 모니터', '타임라인'];
const icons = [LuPanelLeft, LuHash, LuColumns3, LuActivity, LuChartGantt];
const nav = {
  Activity: LuActivity,
  Tasks: LuListTodo,
  'Ask me': LuMessageCircleQuestion,
  Monitor: LuMonitor,
  Memory: LuBrain,
  Skills: LuBookOpen,
  Triggers: LuZap,
  Graph: LuNetwork,
  History: LuHistory,
  Temps: LuUsers,
  Terminal: LuSquareTerminal,
  IDE: LuGitBranch,
};
const team = [
  ['Alex', '총괄 PD', '제작 방향 정리', 72, '#d9d9ff', '#4941a4', 'Claude', 7.8, 18],
  ['Mia', '리서처', '후보 6개 선별 완료', 100, '#c8ecdf', '#176b57', 'GPT', 4.7, 61],
  ['Leo', '카피라이터', '오프닝 문구 확정', 45, '#ffe4b5', '#915312', 'Claude', 17.2, 61],
  ['Jay', '편집자', '세로 화면 리프레임', 61, '#cde3ff', '#1f599c', 'GPT', 29.7, 61],
  ['Zoe', '검수자', '편집본 대기', 0, '#f5d5e5', '#a34672', 'GPT', 42.2, 61],
].map(([name, role, action, progress, bg, fg, model, x, y], id) => ({
  name,
  role,
  action,
  progress,
  bg,
  fg,
  model,
  x,
  y,
  id,
}));
const logs = [
  [3, '14:32', '세로 화면을 맞추고 있어요.', '화자 두 명이 겹치는 00:18부터는 분할 화면으로 편집할게요.'],
  [2, '14:28', '오프닝 문구를 두 가지로 좁혔어요.', '첫 3초에 들어갈 문구를 골라 주세요.'],
  [1, '14:21', '하이라이트 6개를 골랐어요.', '인터뷰 12:08부터 나오는 첫 월급 이야기가 가장 짧고 명확해요.'],
  [0, '14:05', '첫 월급 에피소드로 결정했어요.', '40초 안에 질문과 답이 다 들어오도록 구성할게요.'],
];
const initialTasks = [
  [0, 4, '자막 오탈자 검수', '검수'],
  [0, 4, '최종본 사운드 확인', '검수'],
  [1, 3, '화자별 세로 화면 맞추기', '편집'],
  [1, 0, '쇼츠 구성안 정리', '기획'],
  [2, 2, '첫 3초 오프닝 확정', '카피'],
  [3, 1, '하이라이트 6개 선별', '리서치'],
  [3, 1, '인터뷰 원문 정리', '리서치'],
].map(([state, owner, title, label], i) => ({ state, owner, title, label, id: 38 - i }));
const columns = ['할 일', '진행 중', '답변 대기', '완료'];
const colors = ['#989faa', '#e3aa39', '#e87959', '#7375df'];
const question = '어떤 문구로 시작할까요?';
const options = ['첫 월급, 어디에 썼어요?', '월급날 통장이 비는 이유'];
const project = 'EP. 12  ·  첫 월급 이야기';
const UI = createContext(null);
const useUI = () => useContext(UI);
const readMode = () => Math.min(5, Math.max(1, parseInt(location.hash.slice(1)) || 1));
function App() {
  const [mode, setMode] = useState(readMode);
  const [tab, setTab] = useState('');
  const [modal, show] = useState(null);
  const [tasks, setTasks] = useState(initialTasks);
  const [choice, answer] = useState('');
  const [auto, toggle] = useState(true);
  const [messages, post] = useState([]);
  const [members, hire] = useState(team);
  const [docs, save] = useState({
    Memory: '채널 톤은 담백하고 친근하게 유지해요.\n첫 문장은 질문으로 시작하고 자막은 두 줄 이내로 써요.',
    Skills: '하이라이트 선별\n후킹 문구 작성\n세로 영상 편집 설계\n편집본 검수',
  });
  const [hidden, hide] = useState(false);
  function change(n) {
    location.hash = n;
    setMode(n);
    setTab('');
    show(null);
  }
  function open(key) {
    show(null);
    setTab(key);
  }
  function decide(value) {
    answer(value);
    setTasks((t) => t.map((x) => (x.id === 34 ? { ...x, state: 1 } : x)));
  }
  useEffect(() => {
    const key = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        show({ type: 'search' });
        return;
      }
      if (e.key === 'Escape') {
        if (modal) show(null);
        else if (hidden) hide(false);
        else setTab('');
        return;
      }
      if (e.target.matches('input,textarea,select') || e.altKey || e.ctrlKey || e.metaKey) return;
      if (/^[1-5]$/.test(e.key)) change(+e.key);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
        change(((mode + (e.key === 'ArrowRight' ? 0 : 3)) % 5) + 1);
    };
    const hash = () => {
      setMode(readMode());
      show(null);
      setTab('');
    };
    window.addEventListener('keydown', key);
    window.addEventListener('hashchange', hash);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('hashchange', hash);
    };
  }, [mode, modal, hidden]);
  const ctx = {
    mode,
    tab,
    modal,
    open,
    show,
    tasks,
    setTasks,
    choice,
    decide,
    auto,
    toggle,
    messages,
    post,
    members,
    hire,
    docs,
    save,
  };
  const Layout = [Classic, Channel, Board, Monitor, Timeline][mode - 1];
  return (
    <UI.Provider value={ctx}>
      <div className={'demo v' + mode + (hidden ? ' hide' : '')}>
        <main>
          <Layout />
        </main>
        {modal && <Overlay key={modal.type} />}
        {hidden ? (
          <button className="restore" title="시안 전환" onClick={() => hide(false)}>
            <LuLayoutGrid />
          </button>
        ) : (
          <footer>
            <button onClick={() => show({ type: 'info' })}>
              <LuInfo /> Prototype
            </button>
            <div>
              {modes.map((m, i) => {
                const Icon = icons[i];
                return (
                  <button key={i} aria-pressed={mode === i + 1} onClick={() => change(i + 1)}>
                    <span>0{i + 1}</span>
                    <Icon />
                    {m}
                  </button>
                );
              })}
            </div>
            <button onClick={() => hide(true)} title="시안 메뉴 감추기 · Esc">
              <LuMaximize2 /> <span>화면만 보기</span>
            </button>
          </footer>
        )}
      </div>
    </UI.Provider>
  );
}
const btn = (Icon, title, action, cls = '') => (
  <button className={'icon ' + cls} aria-label={title} title={title} onClick={action}>
    <Icon />
  </button>
);
function Face({ id, size = 32 }) {
  const { members, choice } = useUI(),
    p = members[id];
  return (
    <span
      className="face"
      style={{ background: p.bg, color: p.fg, width: size, height: size, fontSize: size * 0.43 }}
    >
      {p.name[0].toUpperCase()}
      <i style={{ background: id === 2 && !choice ? '#eca630' : id === 4 ? '#9ba3ad' : '#2cb47a' }} />
    </span>
  );
}
function Brand() {
  const { show } = useUI();
  return (
    <button className="brand" onClick={() => show({ type: 'settings' })}>
      <b>
        <i />
        <i />
      </b>
      Chan’s Studio
      <LuChevronDown />
    </button>
  );
}
function Auto() {
  const { auto, toggle } = useUI();
  return (
    <button
      aria-pressed={auto}
      title="대기열 메시지 자동 전달"
      className="auto"
      onClick={() => toggle(!auto)}
    >
      Auto <i />
    </button>
  );
}
function Usage() {
  const { show } = useUI();
  return (
    <button className="usage" onClick={() => show({ type: 'usage' })} title="AI 사용량">
      <img alt="ChatGPT" src={openai} />
      36% <img alt="Claude" src={claude} />
      24%
    </button>
  );
}
function Header({ children }) {
  const { show, mode } = useUI();
  return (
    <header>
      <Brand />
      {children || (
        <>
          <LuChevronRight />
          <span className="crumb">팟캐스트 쇼츠 팀</span>
        </>
      )}
      <div className="grow" />
      <Usage />
      <Auto />
      {mode !== 2 && btn(LuSearch, '검색', () => show({ type: 'search' }))}
      {btn(LuSettings2, '설정', () => show({ type: 'settings' }))}
      <button className="me" onClick={() => show({ type: 'settings' })}>
        C
      </button>
    </header>
  );
}
function Floor() {
  const { show } = useUI();
  return (
    <div className="floor">
      <img src={map} alt="팟캐스트 쇼츠 팀의 픽셀 오피스" />
      {team.map((p) => (
        <button
          className="seat"
          key={p.id}
          style={{ left: p.x + '%', top: p.y + '%' }}
          title={p.name + ' · ' + p.role}
          aria-label={p.name + ' 자리'}
          onClick={() => show({ type: 'member', id: p.id })}
        />
      ))}
    </div>
  );
}
function Stage({ children }) {
  const { show, mode } = useUI();
  return (
    <div className="stage">
      <div className="stagebar">
        {children || (
          <>
            <LuHouse />
            <strong>{mode === 1 ? 'Office' : '팟캐스트 쇼츠 팀'}</strong>
            <span className="live">Live</span>
          </>
        )}
        <div className="grow" />
        {btn(LuMaximize2, '오피스 확대', () => show({ type: 'floor' }))}
      </div>
      <div className="fit">
        <Floor />
      </div>
    </div>
  );
}
function Roster({ compact = false }) {
  const { show, members, choice } = useUI();
  return (
    <div className={'roster' + (compact ? ' compact' : '')}>
      {members.map((p) => (
        <button className="person" key={p.id} onClick={() => show({ type: 'member', id: p.id })}>
          <Face id={p.id} size={compact ? 27 : 32} />
          <div>
            <strong>{p.name}</strong>
            <small>{p.role}</small>
          </div>
          <span className="muted">{p.id === 2 && choice ? '오프닝 문구 반영' : p.action}</span>
          <span className="model">
            <img alt="" src={p.model === 'GPT' ? openai : claude} />
            {p.model === 'GPT' ? 'GPT-5' : 'Sonnet'}
          </span>
          <div className="progress">
            <i
              style={{
                width: p.progress + '%',
                background: p.id === 2 && !choice ? '#e4a03b' : p.id === 1 ? '#36b07c' : undefined,
              }}
            />
          </div>
        </button>
      ))}
      <button className="add" onClick={() => show({ type: 'hire' })}>
        <LuUserPlus />
        팀원 추가
      </button>
    </div>
  );
}
function Nav({ items = Object.keys(nav), vertical = false, active = '', rail = false }) {
  const { open, show, choice } = useUI();
  return (
    <nav className={vertical ? 'vertical' : rail ? 'rail' : 'tabs'}>
      {items.map((n) => {
        const Icon = nav[n] || LuEllipsis;
        return (
          <button
            key={n}
            title={n}
            aria-label={n}
            aria-pressed={active === n}
            onClick={() => (n === 'More' ? show({ type: 'search' }) : open(n))}
          >
            <Icon />
            {!rail && n !== 'More' && n}
            {n === 'Ask me' && !choice && <b className="count">1</b>}
          </button>
        );
      })}
    </nav>
  );
}
function Ask({ mini = false }) {
  const { choice, decide, modal, show } = useUI();
  return (
    <article className={'ask' + (mini ? ' mini' : '')}>
      <div className="line">
        <Face id={2} size={26} />
        <strong>Leo</strong>
        <span className="muted">카피라이터</span>
        <time>14:28</time>
      </div>
      <h3>{question}</h3>
      {!mini && <p>첫 월급을 어디에 썼는지 묻는 장면이에요. 첫 3초에 들어갈 자막을 선택해 주세요.</p>}
      {choice ? (
        <div className="approved">
          <LuCircleCheck />
          {choice}
        </div>
      ) : (
        options.map((o, i) => (
          <button
            className="option"
            key={o}
            onClick={() => {
              decide(o);
              if (modal?.type === 'task') show(null);
            }}
          >
            <b>{'AB'[i]}</b>
            {o}
            <LuChevronRight />
          </button>
        ))
      )}
    </article>
  );
}
function Feed({ short = false }) {
  const { choice, show } = useUI();
  return (
    <div className="feed">
      {(choice ? [[2, '14:34', '선택한 문구로 작업을 재개했어요.', choice], ...logs] : logs)
        .slice(0, short ? 2 : 5)
        .map(([i, time, title, body]) => (
          <button key={time} onClick={() => show({ type: 'member', id: i })}>
            <Face id={i} size={30} />
            <div>
              <strong>{team[i].name}</strong>
              <time>{time}</time>
              <p>{title}</p>
              {!short && <small>{body}</small>}
            </div>
          </button>
        ))}
    </div>
  );
}
function Composer({ target = '팀', channel = false }) {
  const { messages, post } = useUI();
  const [draft, write] = useState('');
  const [file, attach] = useState('');
  const submit = (e) => {
    e.preventDefault();
    if (!draft.trim() && !file) return;
    post((m) => [...m, { target, text: [draft.trim(), file].filter(Boolean).join(' · ') }]);
    write('');
    attach('');
  };
  return (
    <div className="composer">
      {messages
        .filter((x) => x.target === target)
        .slice(-2)
        .map((m, i) => (
          <p className="sent" key={i}>
            {m.text}
          </p>
        ))}
      <form onSubmit={submit}>
        <input
          value={draft}
          onChange={(e) => write(e.target.value)}
          placeholder={channel ? '# 제작실에 메시지 보내기' : target + '에게 메시지 보내기'}
        />
        <div className="line">
          <label title="파일 첨부">
            <LuPaperclip />
            <input hidden type="file" onChange={(e) => attach(e.target.files[0]?.name || '')} />
          </label>
          <span className="muted">{file || (!channel && '메시지 대기열')}</span>
          <button disabled={!draft.trim() && !file} aria-label="보내기">
            {channel ? <LuSend /> : <LuArrowUp />}
          </button>
        </div>
      </form>
    </div>
  );
}

function TaskList({ wide = false }) {
  const { tasks, show, setTasks, choice } = useUI();
  function drop(e, state) {
    e.preventDefault();
    const id = Number(e.dataTransfer.getData('text/plain'));
    if (id === 34 && !choice) {
      show({ type: 'task', id });
      return;
    }
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, state } : t)));
  }
  const [list, setList] = useState(!wide);
  return (
    <div className="tasklist">
      <div className="line tool">
        <strong>{project}</strong>
        <div className="grow" />
        {wide &&
          btn(list ? LuColumns3 : LuList, list ? '보드로 보기' : '목록으로 보기', () => setList(!list))}
        <button className="primary" onClick={() => show({ type: 'new' })}>
          <LuPlus />
          작업 추가
        </button>
      </div>
      <div className={list ? 'groups' : 'groups board'}>
        {columns.map((name, s) => (
          <div className="group" key={s} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, s)}>
            <div className="line">
              <i className="dot" style={{ background: colors[s] }} />
              {name}
              <small>{tasks.filter((t) => t.state === s).length}</small>
              {btn(LuPlus, name + '에 추가', () => show({ type: 'new', state: s }))}
            </div>
            {tasks
              .filter((t) => t.state === s)
              .map((t) => (
                <button
                  className="task"
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.id))}
                  key={t.id}
                  onClick={() => show({ type: 'task', id: t.id })}
                >
                  <small>STU-{t.id}</small>
                  <strong>{t.title}</strong>
                  <span className="label" style={{ color: team[t.owner]?.bg }}>
                    {t.label}
                  </span>
                  <Face id={t.owner} size={22} />
                </button>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
function Document({ name }) {
  const { docs, save } = useUI();
  const [text, edit] = useState(docs[name]);
  return (
    <div className="editor">
      <h3>{name === 'Skills' ? '팀 스킬' : '채널 편집 원칙'}</h3>
      <textarea aria-label={name} value={text} onChange={(e) => edit(e.target.value)} />
      <button
        className="primary"
        disabled={docs[name] === text}
        onClick={() => save({ ...docs, [name]: text })}
      >
        {docs[name] === text ? '저장됨' : '저장'}
      </button>
    </div>
  );
}
const other = {
  Triggers: [
    '월 · 수 · 금   09:00   새 에피소드 확인',
    '매일   17:00   검수 대기 목록 정리',
    '웹훅   새 원본 업로드',
  ],
  Graph: [
    'Alex → Mia   하이라이트 선별',
    'Mia → Leo   오프닝 문구',
    'Alex → Jay   세로 영상 편집',
    'Jay → Zoe   자막 검수',
  ],
  Temps: ['Sam   음성 전사 · 완료', '전사 파일   ep12.txt'],
  History: ['14:02   원본 업로드 · 수신', '14:03   전사 요청 · 승인', '14:05   처리 완료'],
  IDE: ['EP12 / edit.json', 'EP12 / captions.srt', 'EP12 / brief.md'],
  Terminal: [
    '14:21   Mia   6 highlights selected',
    '14:28   Leo   waiting for feedback',
    '14:32   Jay   reframing   61%',
  ],
};
function Content({ name, wide = false }) {
  const { mode, open, choice } = useUI();
  if (name === 'Tasks') return <TaskList wide={wide} />;
  if (name === 'Monitor')
    return (
      <div className="pad">
        <div className="line section">
          <strong>팀원별 현황</strong>
          <Usage />
        </div>
        <Roster />
      </div>
    );
  if (name === 'Ask me')
    return (
      <div className="pad">
        <div className="line section">
          <strong>{choice ? '답변 완료' : '답변 대기'}</strong>
          <span className="muted">{project}</span>
        </div>
        <Ask />
      </div>
    );
  if (name === 'Memory' || name === 'Skills') return <Document key={name} name={name} />;
  if (name === 'Activity')
    return (
      <div className="pad">
        {mode === 1 && !choice && (
          <>
            <div className="line section">
              <strong>답변 대기</strong>
              <button onClick={() => open('Ask me')}>
                Ask me <LuChevronRight />
              </button>
            </div>
            <Ask mini />
          </>
        )}
        <div className="line section">
          <strong>최근 활동</strong>
          <small>오늘</small>
        </div>
        <Feed short={mode === 1 && !choice} />
      </div>
    );
  return (
    <div className="pad other">
      <h3>{name}</h3>
      {other[name]?.map((t) => (
        <p key={t}>{t}</p>
      ))}
    </div>
  );
}
function Classic() {
  const { tab, open, show, members } = useUI(),
    active = tab || 'Activity';
  return (
    <>
      <Header />
      <div className="classic">
        <section className="classicLeft">
          <Stage>
            <h2>팟캐스트 쇼츠 팀</h2>
            <span className="live">Live</span>
            <small>팀원 {members.length}명</small>
          </Stage>
          <div className="line under">
            <button onClick={() => open('Tasks')}>
              <LuClapperboard />
              {project}
            </button>
            <div className="grow" />
            <button onClick={() => open('Monitor')}>
              <LuActivity />
              Monitor
            </button>
          </div>
        </section>
        <section className="panel">
          <div className="panehead">
            <LuLayers />
            <h2>Command Center</h2>
            <div className="grow" />
            {btn(LuPanelRightOpen, '패널 확대', () => show({ type: 'expand', name: active }))}
          </div>
          <Nav items={['Activity', 'Tasks', 'Ask me', 'Memory', 'Skills', 'More']} active={active} />
          <div className="scroll">
            <Content name={active} />
          </div>
          <Composer target="Alex" />
        </section>
      </div>
      <Roster />
    </>
  );
}
function Channel() {
  const { show, open, tab, choice, members } = useUI();
  return (
    <>
      <Header>
        <button className="searchbox" onClick={() => show({ type: 'search' })}>
          <LuSearch />
          Chan’s Studio 검색 <kbd>⌘ K</kbd>
        </button>
      </Header>
      <div className="channel">
        <aside>
          <div className="panehead">
            <h2>Shorts Studio</h2>
            {btn(LuPencilLine, '새 작업', () => show({ type: 'new' }))}
          </div>
          <Nav vertical items={['Activity', 'Tasks', 'Ask me', 'Monitor']} active={tab || 'Ask me'} />
          <h4>
            <LuChevronDown />
            채널
          </h4>
          <button className="room" onClick={() => open('Ask me')}>
            <LuHash />
            제작실
          </button>
          <button onClick={() => open('Memory')}>
            <LuHash />
            편집 가이드
          </button>
          <button onClick={() => open('Skills')}>
            <LuHash />
            스킬 라이브러리
          </button>
          <h4>
            <LuChevronDown />
            다이렉트 메시지
          </h4>
          {members.map((p) => (
            <button key={p.id} onClick={() => show({ type: 'member', id: p.id })}>
              <Face id={p.id} size={22} />
              {p.name}
              <small>{p.role}</small>
            </button>
          ))}
          <button onClick={() => show({ type: 'hire' })}>
            <LuPlus />
            팀원 추가
          </button>
          <button onClick={() => show({ type: 'search' })}>
            <LuEllipsis />
            모든 도구
          </button>
        </aside>
        <section className="middle">
          <div className="panehead">
            <LuHash />
            <h2>제작실</h2>
            <span className="muted">{project}</span>
            <div className="grow" />
            <LuUsers />
            {members.length}
          </div>
          <Stage>
            <LuHouse />
            <strong>Office</strong>
            <span className="live">Live</span>
          </Stage>
          <div className="divider">오늘</div>
          <div className="scroll">
            <Feed short />
          </div>
          <Composer target="제작실" channel />
        </section>
        <section className="panel">
          <div className="panehead">
            <LuMessagesSquare />
            <h2>{tab || 'Ask me'}</h2>
            {!choice && !tab && <b className="count">1</b>}
            <div className="grow" />
            {btn(LuEllipsis, '모든 도구', () => show({ type: 'search' }))}
          </div>
          <div className="scroll">
            <Content name={tab || 'Ask me'} />
            {(!tab || tab === 'Ask me') && (
              <div className="pad reply">
                <strong>스레드</strong>
                <div className="line">
                  <Face id={0} />
                  <strong>Alex</strong>
                  <time>14:30</time>
                </div>
                <p>첫 장면에서 바로 질문을 던지는 A안이 영상 흐름에 잘 맞을 것 같아요.</p>
              </div>
            )}
          </div>
          <Composer target="Leo" />
        </section>
      </div>
    </>
  );
}
function Board() {
  const { tab, open, show, members } = useUI(),
    active = tab || 'Tasks';
  return (
    <>
      <Header>
        <LuChevronRight />
        <span>프로젝트</span>
        <LuChevronRight />
        <strong>팟캐스트 쇼츠</strong>
      </Header>
      <div className="boardLayout">
        <Nav rail active={active} />
        <section className="sideBoard">
          <Stage />
          <div className="line teamtitle">
            <strong>Team</strong>
            <small>{members.length}</small>
            <div className="grow" />
            {btn(LuActivity, 'Monitor 열기', () => open('Monitor'))}
          </div>
          <Roster compact />
        </section>
        <section className="panel">
          <div className="panehead">
            <LuFolder />
            <h2>{active}</h2>
            <div className="grow" />
            <Nav items={['Tasks', 'Ask me', 'Activity', 'More']} active={active} />
          </div>
          <div className="scroll">
            <Content name={active} wide />
          </div>
          <button className="quick" onClick={() => show({ type: 'member', id: 0 })}>
            <LuMessageSquare />
            Alex에게 작업 지시하기 <LuArrowUpRight />
          </button>
        </section>
      </div>
    </>
  );
}
function Monitor() {
  const { show, tab, open, members, choice } = useUI(),
    active = tab || 'Monitor';
  return (
    <div className="monitor">
      <aside>
        <Brand />
        <button className="find" onClick={() => show({ type: 'search' })}>
          <LuSearch />
          검색 <kbd>⌘ K</kbd>
        </button>
        <h4>워크스페이스</h4>
        <Nav items={['Monitor', 'Tasks', 'Ask me', 'Activity']} active={active} vertical />
        <h4>도구</h4>
        <Nav
          items={['Memory', 'Skills', 'Triggers', 'Graph', 'History', 'Temps', 'Terminal', 'IDE']}
          active={active}
          vertical
        />
        <div className="grow" />
        <button onClick={() => show({ type: 'settings' })}>
          <LuSettings2 />
          설정
        </button>
      </aside>
      <section className="workspace">
        <header>
          <strong>팟캐스트 쇼츠 팀</strong>
          <LuChevronRight />
          {active}
          <div className="grow" />
          <Usage />
          <Auto />
          <button className="primary" onClick={() => show({ type: 'hire' })}>
            <LuUserPlus />
            팀원 추가
          </button>
        </header>
        <div className="overview">
          <div className="ops">
            <Stage>
              <LuHouse />
              <h2>Office</h2>
              <span className="live">Live</span>
            </Stage>
            <div className="activity">
              <div className="line">
                <h3>최근 활동</h3>
                <div className="grow" />
                <button onClick={() => open('Activity')}>
                  전체 보기
                  <LuChevronRight />
                </button>
              </div>
              <Feed short />
            </div>
          </div>
          <section className="panel">
            <div className="panehead">
              <h2>{active === 'Monitor' ? 'Team monitor' : active}</h2>
              <div className="grow" />
              <small>{members.length}명</small>
            </div>
            <div className="scroll">
              {active === 'Monitor' ? (
                <>
                  <div className="summary">
                    <div>
                      <strong>{members.length}</strong>전체 팀원
                    </div>
                    <div>
                      <strong>{choice ? 3 : 2}</strong>작업 중
                    </div>
                    <div>
                      <strong>{choice ? 0 : 1}</strong>확인 필요
                    </div>
                  </div>
                  <Roster />
                </>
              ) : (
                <Content name={active} />
              )}
            </div>
          </section>
        </div>
      </section>
    </div>
  );
}
function Timeline() {
  const { show, tab, open, choice } = useUI();
  const [pick, select] = useState(2);
  const tracks = ['구간 선별', '구성안', '오프닝 카피', '세로 편집', '최종 검수'];
  const order = [1, 0, 2, 3, 4];
  const owner = order[pick];
  return (
    <>
      <Header>
        <LuChevronRight />
        <LuClapperboard />
        <strong>{project}</strong>
      </Header>
      <div className="timeline">
        <section className="timelineTop">
          <Stage>
            <LuHouse />
            <h2>Studio</h2>
            <span className="live">Live</span>
          </Stage>
          <section className="panel">
            <Nav items={['Ask me', 'Tasks', 'Activity', 'Monitor', 'More']} active={tab || 'Ask me'} />
            <div className="scroll">
              {tab ? (
                <Content name={tab} />
              ) : (
                <div className="pad">
                  <div className="line section">
                    <strong>{tracks[pick]}</strong>
                    <small>STEP 0{pick + 1}</small>
                  </div>
                  {pick === 2 ? (
                    <Ask />
                  ) : (
                    <>
                      <div className="line">
                        <Face id={owner} />
                        {team[owner].name} · {team[owner].role}
                      </div>
                      <h3>{team[owner].action}</h3>
                    </>
                  )}
                </div>
              )}
            </div>
            <Composer key={owner} target={team[owner].name} />
          </section>
        </section>
        <section className="trackPanel">
          <div className="line">
            <LuChartGantt />
            <h3>제작 타임라인</h3>
            <small>오늘</small>
            <div className="grow" />
            <button onClick={() => open('Tasks')}>
              <LuList />
              Tasks
            </button>
            {btn(LuPlus, '작업 추가', () => show({ type: 'new' }))}
          </div>
          <div className="gridTime">
            <div />
            {['14:00', '14:10', '14:20', '14:30', '14:40', '14:50'].map((t) => (
              <time key={t}>{t}</time>
            ))}
          </div>
          {order.map((id, j) => (
            <div className="row" key={id}>
              <button onClick={() => show({ type: 'member', id })}>
                <Face id={id} size={20} />
                {team[id].name}
                <small>{team[id].role}</small>
              </button>
              <div className="track">
                <button
                  aria-pressed={!tab && j === pick}
                  style={{
                    left: [1, 17, 32, 48, 77][j] + '%',
                    width: [29, 26, 26, 30, 21][j] + '%',
                    background: team[id].bg,
                    color: team[id].fg,
                  }}
                  onClick={() => {
                    open('');
                    select(j);
                  }}
                >
                  {tracks[j]}
                  {j === 2 && !choice ? ' · 답변 대기' : ''}
                </button>
              </div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

function Overlay() {
  const { modal, show, open, members, hire, tasks, setTasks, choice } = useUI();
  const { type, id, name } = modal;
  const [find, search] = useState(''),
    [detail, view] = useState('Messages');
  const close = () => show(null);
  const t = tasks.find((item) => item.id === id);
  const p = members[id];
  const ask = id === 34 && !choice;
  const title = {
    usage: 'AI 사용량',
    info: 'Shorts Studio · Prototype',
    settings: '스튜디오 설정',
    expand: name,
    hire: '팀원 추가',
    floor: '팟캐스트 쇼츠 팀',
    member: p?.name,
    search: 'Command Center',
    new: '작업 추가',
    task: 'STU-' + id,
  }[type];
  function submit(e) {
    e.preventDefault();
    const data = new FormData(e.target),
      text = String(data.get('title')).trim();
    if (!text) return;
    if (type === 'hire') {
      const role = String(data.get('role')).trim();
      if (!role) return;
      hire([...members, { ...team[4], id: members.length, name: text, role, action: '새 팀원' }]);
      open('Monitor');
      return;
    }
    const item = {
      title: text,
      owner: +data.get('owner'),
      state: +data.get('state'),
      id: t?.id || Math.max(...tasks.map((x) => x.id)) + 1,
      label: t?.label || '제작',
    };
    setTasks(t ? tasks.map((x) => (x.id === id ? item : x)) : [item, ...tasks]);
    open('Tasks');
  }
  const links = [
    ...Object.keys(nav).map((n) => [n, nav[n], () => open(n)]),
    ...members.map((m) => [m.name + ' · ' + m.role, LuBot, () => show({ type: 'member', id: m.id })]),
    ...tasks.map((j) => [j.title, LuSquareCheck, () => show({ type: 'task', id: j.id })]),
  ];
  return (
    <div
      className="mask"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section role="dialog" aria-label={title} className={'popup ' + type}>
        <div className="panehead">
          {type === 'member' && <Face id={id} />}
          <h2>{title}</h2>
          {type === 'member' && <small>{p.role}</small>}
          <div className="grow" />
          {btn(LuX, '닫기', close)}
        </div>
        {type === 'search' && (
          <div className="pad">
            <input
              autoFocus
              value={find}
              placeholder="메뉴, 팀원, 작업 검색"
              onChange={(e) => search(e.target.value)}
            />
            <div className="results">
              {links
                .filter(([label]) => label.toLowerCase().includes(find.toLowerCase()))
                .map(([label, Icon, fn], i) => (
                  <button key={i} onClick={fn}>
                    <Icon />
                    {label}
                  </button>
                ))}
            </div>
          </div>
        )}
        {type === 'floor' && <Floor />}
        {type === 'expand' && <Content name={name} wide />}
        {type === 'member' && (
          <>
            <div className="pad">
              <div className="line">
                {p.action}
                <div className="grow" />
                {p.model}
              </div>
            </div>
            <nav className="tabs">
              {['Messages', 'History', 'Git', 'Traces', 'Terminal'].map((k) => (
                <button key={k} aria-pressed={detail === k} onClick={() => view(k)}>
                  {k}
                </button>
              ))}
            </nav>
            <div className="pad">
              <p>
                {detail === 'Messages'
                  ? logs.find((l) => l[0] === id)?.[3] || '새 작업을 기다리고 있어요.'
                  : detail === 'History'
                    ? tasks
                        .filter((x) => x.owner === id)
                        .map((x) => x.title)
                        .join(' · ') || '기록 없음'
                    : detail === 'Git'
                      ? 'EP12 / brief.md  ·  captions.srt'
                      : detail === 'Traces'
                        ? p.model + '  ·  ' + p.progress + '%'
                        : '$ studio status  ·  ' + p.action}
              </p>
            </div>
            <Composer target={p.name} />
          </>
        )}
        {['new', 'task', 'hire'].includes(type) &&
          (ask ? (
            <div className="pad">
              <Ask />
            </div>
          ) : (
            <form className="pad fields" onSubmit={submit}>
              <label>
                {type === 'hire' ? '이름' : '작업명'}
                <input required maxLength={48} autoFocus name="title" defaultValue={t?.title} />
              </label>
              {type === 'hire' ? (
                <label>
                  역할
                  <input name="role" required maxLength={24} />
                </label>
              ) : (
                <>
                  <label>
                    담당자
                    <select name="owner" defaultValue={t?.owner ?? 0}>
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    상태
                    <select name="state" defaultValue={t?.state ?? modal.state ?? 0}>
                      {columns.map((k, i) => (
                        <option key={i} value={i}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <button className="primary">저장</button>
            </form>
          ))}
        {['settings', 'info', 'usage'].includes(type) && (
          <div className="pad about">
            {type !== 'info' && (
              <>
                <h3>Chan’s Studio</h3>
                <p>ChatGPT　36% 사용</p>
                <progress value="36" max="100" />
                <p>Claude　24% 사용</p>
                <progress value="24" max="100" />
                <div className="line">
                  <Auto />
                  대기열 메시지 자동 전달
                </div>
              </>
            )}
            <p>
              화면 비교용 샘플이에요. 메시지와 파일은 전송되지 않아요. 변경 내용은 새로고침하면 초기화돼요.
            </p>
            <p>숫자 1–5 · 시안 전환　 ⌘ K · 검색　 Esc · 닫기</p>
            <small>
              Pixel art by{' '}
              <a href="https://limezu.itch.io/" target="_blank" rel="noreferrer">
                LimeZu
              </a>{' '}
              · Munder Difflin
            </small>
          </div>
        )}
      </section>
    </div>
  );
}
createRoot(document.getElementById('root')).render(<App />);
