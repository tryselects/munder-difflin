import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LuActivity,
  LuClapperboard,
  LuMessagesSquare,
  LuBookOpen,
  LuBrain,
  LuChevronRight,
  LuHistory,
  LuHouse,
  LuListTodo,
  LuMessageCircleQuestion,
  LuMonitor,
  LuNetwork,
  LuSearch,
  LuSettings2,
  LuSquareTerminal,
  LuUsers,
  LuUserPlus,
  LuX,
  LuZap,
  LuCode,
  LuPanelLeft,
} from 'react-icons/lu';
import { triggerHistoryVisible, useStore, type Agent } from '@/store/store';
import { useTaskLedger } from '@/store/taskLedger';
import type { HarnessConfig } from '@/store/config';
import { waitsOnHuman } from './TasksKanban';
import { studioLabel, ActivityTab, CommandCenterPanel, TABS, type CCTab } from './CommandCenterPanel';
import { AgentDetailPanel } from './AgentDetailPanel';
import { AgentStrip, workingTeammate } from './AgentStrip';
import { TaskDetailOverlay } from './TaskDetailOverlay';
import { SidebarSplitter } from './SidebarSplitter';
import type { StudioMail } from '@shared/studioChat';
import { StudioChat } from './StudioChat';
import { TeamChat } from './TeamChat';
import { OfficeOutputs } from './OfficeOutputs';
import './officeWorkspace.css';
import './studioPanels.css';
import './outputBrowser.css';
import './studioReview.css';

const icons = {
  office: LuHouse,
  floor: LuMonitor,
  tasks: LuListTodo,
  human: LuMessageCircleQuestion,
  activity: LuActivity,
  memory: LuBrain,
  skills: LuBookOpen,
  triggers: LuZap,
  graph: LuNetwork,
  'trigger-history': LuHistory,
  workers: LuUsers,
  terminal: LuSquareTerminal,
};
const primary: CCTab[] = ['tasks', 'human', 'activity'];
const tools: CCTab[] = ['memory', 'skills', 'triggers', 'graph', 'trigger-history', 'workers', 'terminal'];

function home() {
  useStore.setState({ agentPaneOpen: false, ccTabRequest: null, taskDetailId: null });
}
function navigate(page: CCTab | 'outputs') {
  const state = useStore.getState();
  const leader = state.agents.find((a) => a.isGod);
  if (!leader) return;
  state.select(leader.id);
  state.requestCommandCenterTab(page);
}

interface Props {
  config: HarnessConfig;
  agent?: Agent;
  width: number;
  viewport: number;
  resize: (width: number) => void;
  children: ReactNode;
}

/** A layout for the Classic floor. Keep the Pixi scene and AgentStrip mounted:
 * they own the floor interactions and session restore respectively. */
export function OfficeWorkspace({ config, agent, width, viewport, resize, children }: Props) {
  const { t, i18n } = useTranslation();
  const label = (en: string, ko: string) => (i18n.language.startsWith('ko') ? ko : en);
  const agents = useStore((s) => s.agents);
  const leader = agents.find((a) => a.isGod);
  const ready = useStore((s) => s.godStatus) === 'ready';
  useEffect(() => {
    // The restored placeholder is replaced when the lead's session starts.
    // Wait for the live row so that replacement cannot close the draft.
    if (
      !ready ||
      !leader ||
      leader.sleeping ||
      sessionStorage.getItem('studio.firstDispatch') !== config.harnessHome
    )
      return;
    sessionStorage.removeItem('studio.firstDispatch');
    useStore.getState().openTaskDispatch();
  }, [ready, leader?.id, leader?.sleeping, config.harnessHome]);
  const fullscreen = useStore((s) => s.fullscreenAgentId);
  const details = useStore((s) => s.agentPaneOpen);
  const request = useStore((s) => s.ccTabRequest);
  const history = useStore(triggerHistoryVisible);
  const { tasks } = useTaskLedger(5000);
  const waiting = tasks?.filter(waitsOnHuman).length ?? 0;
  const busy = agents.filter(workingTeammate).length;
  const [workingOnly, setWorkingOnly] = useState(false);
  const [delivery, setDelivery] = useState<StudioMail>();
  const [focusedJob, focusJob] = useState<string>();
  const [taskFile, setTaskFile] = useState<{ project: string; id: string }>();
  const [reviewing, review] = useState(false);
  const [browserKey, resetBrowser] = useState(0);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [query, setQuery] = useState('');
  const [collapsed, collapse] = useState(viewport < 1060);
  const search = useRef<HTMLInputElement>(null);
  const matches = (s: string) => s.toLowerCase().includes(query.trim().toLowerCase());
  const developer = useStore((s) => s.developerMode);
  const visible = TABS.filter(
    (d) => developer || !['floor', 'graph', 'trigger-history', 'workers', 'terminal'].includes(d.key),
  ).filter((d) => d.key !== 'trigger-history' || history);
  const current = visible.find((d) => d.key === request?.tab);
  const teamChat = !developer && (request?.tab === 'chat' || request?.tab === 'human');
  const page =
    !teamChat && leader && agent?.isGod
      ? request?.tab === 'outputs'
        ? 'outputs'
        : (current?.key ?? (developer && details ? 'terminal' : undefined))
      : undefined;
  const openOutput = (m: StudioMail) => {
    setDelivery(m);
    resetBrowser((k) => k + 1);
    navigate('outputs');
  };
  const requestsLabel = label('Requests', '받은 요청');
  const searchRequests = !!query.trim() && matches(requestsLabel);
  const openRequests = () => useStore.getState().requestCommandCenterTab('human');
  const openTeamChat = () => useStore.getState().requestCommandCenterTab('chat');
  const employee = !teamChat && !page && details && agent && (!agent.isGod || !developer) ? agent : null;

  useEffect(() => {
    const find = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k' || e.defaultPrevented) return;
      const state = useStore.getState();
      if (
        state.fullscreenAgentId ||
        state.ideOpen ||
        state.addAgentOpen ||
        state.taskDetailId ||
        document.querySelector('[role="dialog"],dialog[open]') ||
        (e.target as HTMLElement)?.closest('input,textarea,[contenteditable="true"],.xterm')
      )
        return;
      e.preventDefault();
      collapse(false);
      requestAnimationFrame(() => search.current?.focus());
    };
    window.addEventListener('keydown', find);
    return () => window.removeEventListener('keydown', find);
  }, []);
  const item = (key: CCTab) => {
    const def = visible.find((d) => d.key === key);
    if (!def) return null;
    const text = developer ? t(def.labelKey) : studioLabel(key, i18n.language, t(def.labelKey));
    if (!matches(text) && !matches(key)) return null;
    const Icon = icons[key];
    return (
      <button
        key={key}
        data-page={key}
        title={text}
        disabled={!leader}
        aria-current={page === key ? 'page' : undefined}
        onClick={() => {
          setQuery('');
          if (key === 'tasks') {
            focusJob(undefined);
            setTaskFile(undefined);
            resetBrowser((k) => k + 1);
          }
          navigate(key);
        }}
      >
        <Icon />
        <span>{text}</span>
        {key === 'human' && waiting > 0 && <b>{waiting}</b>}
      </button>
    );
  };

  const browsing = page === 'outputs' || (!developer && page === 'tasks');
  const layout = reviewing ? 'review' : page === 'tasks' ? 'tasks' : 'gallery';
  const rail = collapsed ? 58 : Math.min(224, Math.max(174, viewport * 0.16));
  const room = viewport - rail;
  const preferred =
    layout === 'review'
      ? Math.min(1020, Math.max(630, room * 0.64))
      : layout === 'gallery'
        ? Math.min(820, room * 0.53)
        : Math.min(680, room * 0.46);
  const side = Math.min(
    browsing ? Math.max(320, widths[layout] ?? Math.round(preferred)) : width,
    Math.max(320, room - 390),
  );
  const gallery = () => {
    setDelivery(undefined);
    navigate('outputs');
  };
  const related = (id: string) => {
    setTaskFile(undefined);
    focusJob(id);
    navigate('tasks');
  };
  const settings = label('Settings', '설정');
  const teamMonitor = label('Team monitor', '팀 모니터');
  const back = label('Back to team monitor', '팀 모니터로 돌아가기');
  return (
    <div className="office-layout">
      <nav className={'office-nav' + (collapsed ? ' folded' : '')} style={{ width: rail }}>
        <div className="office-nav-head">
          <button
            title={label('Toggle sidebar', '메뉴 접기 / 펼치기')}
            onClick={() => {
              collapse((value) => !value);
              setQuery('');
            }}
          >
            <LuPanelLeft />
          </button>
          {!collapsed && <strong>{label('Workspace', '워크스페이스')}</strong>}
        </div>
        {!collapsed && (
          <label className="office-search">
            <LuSearch />
            <input
              ref={search}
              value={query}
              placeholder={label('Search', '검색')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setQuery('');
                  e.currentTarget.blur();
                }
              }}
            />
            {query ? (
              <button onClick={() => setQuery('')} aria-label={label('Clear', '지우기')}>
                <LuX />
              </button>
            ) : (
              <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K</kbd>
            )}
          </label>
        )}
        <div className="office-links">
          <button
            title="Office"
            data-page="office"
            aria-current={!page && !teamChat ? 'page' : undefined}
            onClick={() => {
              setQuery('');
              setWorkingOnly(false);
              home();
            }}
          >
            <LuHouse />
            <span>Office</span>
          </button>
          {!developer && (matches(label('Chat', '채팅')) || searchRequests) && (
            <button
              data-page="chat"
              title={label('Chat', '채팅')}
              aria-current={teamChat ? 'page' : undefined}
              onClick={() => {
                setQuery('');
                if (searchRequests) openRequests();
                else openTeamChat();
              }}
            >
              <LuMessagesSquare />
              <span>{searchRequests ? requestsLabel : label('Chat', '채팅')}</span>
              {waiting > 0 && <b aria-label={requestsLabel + ' ' + waiting}>{waiting}</b>}
            </button>
          )}
          {(developer ? primary : (['tasks'] as CCTab[])).map(item)}
          {matches(label('Outputs', '결과물')) && (
            <button
              data-page="outputs"
              title={label('Outputs', '결과물')}
              disabled={!leader}
              aria-current={page === 'outputs' ? 'page' : undefined}
              onClick={() => {
                setQuery('');
                setDelivery(undefined);
                resetBrowser((k) => k + 1);
                navigate('outputs');
              }}
            >
              <LuClapperboard />
              <span>{label('Outputs', '결과물')}</span>
            </button>
          )}
          {!developer && item('activity')}
          {query &&
            agents
              .filter((a) => matches(a.name))
              .map((a) => (
                <button
                  key={a.id}
                  onClick={() => {
                    useStore.getState().select(a.id);
                    setQuery('');
                  }}
                >
                  <LuUsers />
                  <span>{a.name}</span>
                </button>
              ))}
          <h4>{label('Tools', '도구')}</h4>
          {tools.map(item)}
          {developer && matches('IDE') && (
            <button title="IDE" onClick={() => useStore.getState().setIdeOpen(true, agent?.id)}>
              <LuCode />
              <span>IDE</span>
            </button>
          )}
        </div>
        <button title={settings} onClick={() => window.dispatchEvent(new CustomEvent('cth:open-settings'))}>
          <LuSettings2 />
          <span>{settings}</span>
        </button>
      </nav>

      <div className="office-main">
        <div className="office-overview">
          <div className="office-caption">
            <LuHouse />
            <strong>Office</strong>
            {leader && ready && !leader.exit && <span>Live</span>}
          </div>
          {children}
          <section className="office-recent">
            <div>
              <strong>{label('Recent activity', '최근 활동')}</strong>
              <button disabled={!leader} onClick={() => navigate('activity')}>
                {label('View all', '전체 보기')} <LuChevronRight />
              </button>
            </div>
            <ActivityTab preview />
          </section>
        </div>
      </div>
      <SidebarSplitter
        width={side}
        onChange={browsing ? (px) => setWidths((old) => ({ ...old, [layout]: px })) : resize}
        viewportWidth={viewport - rail}
        max={viewport - rail - 390}
      />
      <aside className="office-right" style={{ width: side }}>
        {page && leader && (
          <section className="office-command" data-active={page}>
            {browsing ? (
              <OfficeOutputs
                key={page + ':' + browserKey}
                delivery={page === 'outputs' ? delivery : undefined}
                taskMode={page === 'tasks'}
                focusedJob={focusedJob}
                initialFile={page === 'tasks' ? taskFile : undefined}
                onReview={review}
                onRelated={developer ? undefined : related}
                onGallery={gallery}
                agents={agents}
                leader={leader}
              />
            ) : (
              <CommandCenterPanel agent={leader} workspaceTab={page} />
            )}
          </section>
        )}
        {teamChat && <TeamChat onOutput={openOutput} requestsOnly={request?.tab === 'human'} />}
        {employee && (
          <div className="office-detail">
            {developer ? (
              <>
                <button onClick={home}>
                  <LuX />
                  {teamMonitor}
                </button>
                <AgentDetailPanel key={employee.id} agent={employee} />
              </>
            ) : (
              <StudioChat
                key={employee.id}
                agent={employee}
                initialTab={request?.tab === 'profile' ? 'profile' : 'chat'}
                onBack={openTeamChat}
                onOutput={openOutput}
              />
            )}
          </div>
        )}
        {(teamChat || page || (employee && !developer)) && (
          <button className="office-close" aria-label={back} title={back} onClick={home}>
            <LuX />
          </button>
        )}
        {/* AgentStrip owns session restore, so keep it mounted behind the active panel. */}
        <div className="office-roster" hidden={teamChat || !!employee || !!page}>
          <div className="office-caption">
            <strong>{teamMonitor}</strong>
            {developer && (
              <button
                disabled={!leader}
                title={t('commandCenter.tabs.floor')}
                aria-label={t('commandCenter.tabs.floor')}
                onClick={() => navigate('floor')}
              >
                <LuSettings2 />
              </button>
            )}
            <button className="office-hire" onClick={() => useStore.getState().setAddAgentOpen(true)}>
              <LuUserPlus /> {developer ? t('agentStrip.addAgent') : label('Add teammate', '팀원 추가')}
            </button>
          </div>
          <div className="office-summary">
            <button aria-pressed={!workingOnly} onClick={() => setWorkingOnly(false)}>
              <b>{agents.length}</b>
              {label('Team', '전체 팀원')}
            </button>
            <button aria-pressed={workingOnly} onClick={() => setWorkingOnly(!workingOnly)}>
              <b>{busy}</b>
              {label('Working', '작업 중')}
            </button>
            <button disabled={!leader} onClick={developer ? () => navigate('human') : openRequests}>
              <b>{waiting}</b>
              {label('Ask me', '답변 대기')}
            </button>
          </div>
          <AgentStrip config={config} workingOnly={workingOnly} />
        </div>
        {!(developer && fullscreen) && (
          <TaskDetailOverlay
            onOutput={
              developer
                ? undefined
                : (job, project, id) => {
                    useStore.getState().closeTaskDetail();
                    focusJob(job);
                    setTaskFile({ project, id });
                    resetBrowser((k) => k + 1);
                    navigate('tasks');
                  }
            }
          />
        )}
      </aside>
    </div>
  );
}
