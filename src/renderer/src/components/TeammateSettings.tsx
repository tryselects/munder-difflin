import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuCheck, LuRefreshCw } from 'react-icons/lu';
import type { TeamDocument, TeamFile, TeamProfile } from '@shared/teamDocuments';
import { isDurableRole } from '@shared/agentRole';
import { flushRosterNow, useStore, type Agent } from '@/store/store';
import { EditAgentModal } from './EditAgentModal';
import './teammateSettings.css';

type Pane = 'prompt' | 'skills' | 'memory';
type Draft = { revision: string; text: string; role: string; goal: string };
const drafts = new Map<string, Draft>();

function useLabel() {
  const ko = useTranslation().i18n.language.startsWith('ko');
  return (en: string, kr: string) => (ko ? kr : en);
}

export function TeammateSettings({ agent, pane }: { agent: Agent; pane: Pane }) {
  const l = useLabel();
  const [profile, setProfile] = useState<TeamProfile>();
  const [error, setError] = useState('');
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [reload, refresh] = useState(0);
  const [choice, choose] = useState('');
  const [file, select] = useState('SKILL.md');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    setError('');
    setConfirmRestart(false);
    if (!window.cth.teamProfile) {
      setError('restart');
      return;
    }
    window.cth.teamProfile(agent.id).then(
      (data) => {
        if (active) setProfile(data);
      },
      (e) => {
        if (active) setError(/No handler registered/.test(String(e)) ? 'restart' : String(e));
      },
    );
    return () => {
      active = false;
    };
  }, [agent.id, reload]);

  if (error === 'restart')
    return (
      <div className="member-notice" role="alert">
        <strong>
          {l('Restart the app to load teammate settings.', '팀원 설정을 사용하려면 앱을 재시작해 주세요.')}
        </strong>
        <p>
          {l(
            'Restarting stops all agent sessions. Save your work first.',
            '재시작하면 모든 팀원의 실행이 중단돼요. 진행 중인 작업을 먼저 저장해 주세요.',
          )}
        </p>
        <button
          className="studio-action"
          onClick={() => {
            if (!confirmRestart) return setConfirmRestart(true);
            void window.cth.graphicsRestart().catch((e) => setError(String(e)));
          }}
        >
          {confirmRestart
            ? l('Stop sessions and restart', '팀원 실행 중단 후 재시작')
            : l('Restart app', '앱 재시작')}
        </button>
        {confirmRestart && <button onClick={() => setConfirmRestart(false)}>{l('Cancel', '취소')}</button>}
      </div>
    );
  if (error)
    return (
      <div className="member-notice" role="alert">
        {l('Could not load this teammate.', '팀원 설정을 불러오지 못했어요.')}
        <details>
          <summary>{l('Details', '오류 상세')}</summary>
          {error}
        </details>
        <button onClick={() => refresh((n) => n + 1)}>{l('Retry', '다시 시도')}</button>
      </div>
    );
  if (!profile) return <p className="member-notice">{l('Loading…', '불러오는 중…')}</p>;
  const skill = profile.skills.find((s) => s.name === choice) ?? profile.skills[0];
  if (pane === 'skills' && !skill)
    return <p className="member-notice">{l('No skills found.', '사용할 수 있는 스킬이 없어요.')}</p>;
  const doc: TeamFile = pane === 'skills' ? { skill: skill.name, file } : pane;
  return (
    <div className="member-settings">
      {pane === 'skills' && (
        <div className="member-pickers">
          <label>
            {l('Skill', '스킬')}
            <select
              value={skill.name}
              disabled={saving}
              onChange={(e) => {
                choose(e.target.value);
                select('SKILL.md');
              }}
            >
              {profile.skills.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                  {s.source === 'personal' ? l(' · Custom', ' · 수정됨') : ''}
                  {s.disabled ? l(' · Off', ' · 꺼짐') : ''}
                </option>
              ))}
            </select>
          </label>
          {skill.files.length > 1 && (
            <label>
              {l('Document', '문서')}
              <select value={file} disabled={saving} onChange={(e) => select(e.target.value)}>
                {skill.files.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <DocumentEditor
        key={JSON.stringify(doc)}
        agent={agent}
        profile={profile}
        doc={doc}
        saving={saving}
        setSaving={setSaving}
        refresh={() => refresh((n) => n + 1)}
        disabled={pane === 'skills' && skill.disabled}
      />
    </div>
  );
}

function DocumentEditor({
  agent,
  profile,
  doc,
  saving,
  setSaving,
  refresh,
  disabled,
}: {
  agent: Agent;
  profile: TeamProfile;
  doc: TeamFile;
  saving: boolean;
  setSaving: (value: boolean) => void;
  refresh: () => void;
  disabled: boolean;
}) {
  const l = useLabel();
  const [basics, setBasics] = useState(false);
  const prompt = doc === 'prompt';
  const memory = doc === 'memory';
  const [record, setRecord] = useState<TeamDocument>();
  const [draft, setDraft] = useState<Draft>();
  const [problem, setProblem] = useState<'stale' | 'load' | 'save'>();
  const [saved, setSaved] = useState(false);
  const [reload, retry] = useState(0);
  // Several agents can start on the same shared SKILL.md. Their drafts are private.
  const key = JSON.stringify([agent.cwd, agent.id, doc]);
  useEffect(() => {
    let active = true;
    setProblem(undefined);
    window.cth.teamRead(agent.id, doc).then(
      (result) => {
        if (!active) return;
        const current = useStore.getState().agents.find((a) => a.id === agent.id);
        const local = drafts.get(key);
        if (local && local.revision !== result.revision) setProblem('stale');
        setRecord(result);
        setDraft(
          local ?? {
            text: result.text,
            revision: result.revision,
            role: current?.description ?? '',
            goal: current?.goal ?? '',
          },
        );
      },
      () => {
        if (active) setProblem('load');
      },
    );
    return () => {
      active = false;
    };
  }, [agent.id, key, reload]);

  if (!record || !draft)
    return (
      <div className="member-notice">
        {problem === 'load' ? (
          <button onClick={() => retry((n) => n + 1)}>
            <LuRefreshCw />
            {l('Failed to load. Retry', '불러오기 실패 · 다시 시도')}
          </button>
        ) : (
          l('Loading…', '불러오는 중…')
        )}
      </div>
    );
  const changed = (v: Draft) =>
    v.text !== record.text || (prompt && (v.role !== agent.description || v.goal !== (agent.goal ?? '')));
  const dirty = changed(draft);
  const invalidRole = prompt && !isDurableRole(draft.role);
  const tooLong = prompt && new TextEncoder().encode(draft.text).length > 16384;
  const canSave =
    (dirty || problem === 'save') &&
    !tooLong &&
    !saving &&
    !disabled &&
    !invalidRole &&
    (memory || draft.text.trim()) &&
    problem !== 'stale';
  const update = (patch: Partial<Draft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (changed(next)) drafts.set(key, next);
    else drafts.delete(key);
    setSaved(false);
    if (problem !== 'stale') setProblem(undefined);
  };
  const discard = () => {
    drafts.delete(key);
    setDraft(undefined);
    setSaved(false);
    retry((n) => n + 1);
  };
  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setProblem(undefined);
    try {
      const role = draft.role.trim(),
        goal = draft.goal.trim();
      const next =
        draft.text !== record.text
          ? await window.cth.teamSave(agent.id, doc, { revision: draft.revision, text: draft.text })
          : record;
      if (prompt) {
        if (next.revision !== draft.revision) {
          setRecord(next);
          setDraft({ ...draft, revision: next.revision });
          drafts.set(key, { ...draft, revision: next.revision });
        }
        if (role !== agent.description || problem === 'save') {
          const result = await window.cth.hivePatchAgentRole(agent.id, role);
          if (!result.ok) throw Error(result.error);
        }
        useStore.getState().updateAgent(agent.id, { description: role, goal: goal || undefined });
        if (!(await flushRosterNow())) throw Error('Roster write failed');
      }
      drafts.delete(key);
      setRecord(next);
      setDraft({ text: next.text, revision: next.revision, role, goal });
      setSaved(true);
      refresh();
    } catch (e) {
      setProblem(String(e).includes('STALE_DOCUMENT') ? 'stale' : 'save');
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <div className={'member-fields' + (prompt ? '' : ' member-single')}>
        {prompt && (
          <label>
            {l('Role', '역할')}
            <input value={draft.role} disabled={saving} onChange={(e) => update({ role: e.target.value })} />
          </label>
        )}
        {invalidRole && (
          <small role="alert">
            {l('Enter a role, not a status.', '업무 상태 대신 역할을 입력해 주세요.')}
          </small>
        )}
        {tooLong && (
          <small role="alert">
            {l('Role prompts must fit in 16 KB.', '역할 프롬프트를 16KB 이내로 줄여 주세요.')}
          </small>
        )}
        <label className="member-editor">
          <span>
            {prompt ? l('Role prompt', '역할 프롬프트') : memory ? 'memory.md' : doc.file}
            {record.personal && <small>{l('Custom', '개인 설정')}</small>}
          </span>
          <textarea
            dir="auto"
            spellCheck={false}
            readOnly={disabled || saving}
            value={draft.text}
            onChange={(e) => update({ text: e.target.value })}
          />
        </label>
        {prompt && (
          <>
            <label>
              {l('Standing instructions', '상시 지시')}
              <textarea
                rows={3}
                disabled={saving}
                value={draft.goal}
                placeholder={l('Optional instructions for every task', '매 작업에 적용할 추가 지시')}
                onChange={(e) => update({ goal: e.target.value })}
              />
            </label>
            <details>
              <summary>{l('View prompt sources', '실제 전달 지침 보기')}</summary>
              {[
                [l('Last startup prompt', '최근 시작 프롬프트'), profile.launch],
                ['identity.md', profile.identity],
                [l('Session identity', '세션 시작 규칙'), profile.session],
                [l('Response style', '공통 응답 방식'), profile.style],
                [l('Saved instructions', '저장된 상시 지침'), profile.instructions],
              ].map(
                ([title, text]) =>
                  text && (
                    <section key={title}>
                      <strong>{title}</strong>
                      <pre>{text}</pre>
                    </section>
                  ),
              )}
            </details>
            {!agent.isGod && (
              <details open={basics} onToggle={(e) => setBasics(e.currentTarget.open)}>
                <summary>{l('Name, character and model', '이름 · 캐릭터 · 모델')}</summary>
                {basics && <EditAgentModal agent={agent} inline onClose={() => setBasics(false)} />}
              </details>
            )}
            {draft.text !== profile.defaultPrompt && (
              <button type="button" disabled={saving} onClick={() => update({ text: profile.defaultPrompt })}>
                {l('Use default prompt', '기본 프롬프트 불러오기')}
              </button>
            )}
          </>
        )}
        {!prompt && (
          <details>
            <summary>{l('File location', '파일 위치')}</summary>
            <pre>{record.path}</pre>
          </details>
        )}
      </div>
      <div className="member-actions">
        <small role={problem ? 'alert' : 'status'}>
          {problem === 'stale' ? (
            l(
              'File changed. Copy your edits before reloading.',
              '원본이 변경됐어요. 수정 내용을 복사한 뒤 다시 불러오세요.',
            )
          ) : problem ? (
            l('Could not finish saving. Retry or reload.', '저장을 완료하지 못했어요. 다시 시도해 주세요.')
          ) : disabled ? (
            l('This skill is off.', '비활성화된 스킬이에요.')
          ) : saved ? (
            <>
              <LuCheck /> {l('Saved', '저장됨')}
            </>
          ) : prompt ? (
            l(
              'Applied on the next turn. Startup text updates on restart.',
              '다음 요청부터 적용돼요. 시작 프롬프트는 재시작 시 바뀌어요.',
            )
          ) : memory ? (
            l(
              'The agent reads Rules at session start.',
              '세션 시작 시 Rules를 읽고 나머지는 필요할 때 찾아봐요.',
            )
          ) : (
            l('Only ' + agent.name + ' will use this copy.', agent.name + '에게만 적용돼요. 원본은 유지돼요.')
          )}
        </small>
        <div>
          <button disabled={saving || (!dirty && !problem)} onClick={discard}>
            {problem ? l('Reload', '다시 불러오기') : l('Discard', '변경 취소')}
          </button>
          <button className="studio-action" disabled={!canSave} onClick={save}>
            {saving ? l('Saving…', '저장 중…') : l('Save', '저장')}
          </button>
        </div>
      </div>
    </>
  );
}
