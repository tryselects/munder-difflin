import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuCheck, LuChevronUp, LuPlus, LuSend } from 'react-icons/lu';
import { deliveryBrief, referenceBrief, usesReference } from '@shared/officeOutputs';
import { isComposingKey } from '@shared/imeGuard';
import { useStore } from '@/store/store';
import { useRtl } from '@/i18n/useDirection';
import { chatName } from './chatNames';
import { ResearchRequest } from './ResearchRequest';
import { useStudioDraft, type DispatchDraft } from './useStudioDraft';

function collapse() {
  useStore.getState().requestCommandCenterTab('tasks');
}

export function DispatchToggle() {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const open = useStore((s) => !!s.ccTabRequest?.dispatch);
  return (
    <button
      className="dispatch-toggle"
      aria-expanded={open}
      onClick={() => (open ? collapse() : useStore.getState().openTaskDispatch())}
    >
      {open ? <LuChevronUp /> : <LuPlus />}
      {ko ? '업무 지시' : 'Dispatch'}
    </button>
  );
}

/** Both task views share this route. Reassigning a task starts a scoped draft
 * without overwriting a separate, unfinished instruction. */
export function TaskDispatch() {
  const request = useStore((s) => s.ccTabRequest);
  if (!request?.dispatch) return null;
  return <DispatchForm key={request.seq} {...request.dispatch} />;
}

function DispatchForm({ text = '', scope }: { text?: string; scope?: string }) {
  const { t, i18n } = useTranslation();
  const ko = i18n.language.startsWith('ko');
  const rtl = useRtl();
  const developer = useStore((s) => s.developerMode);
  const agents = useStore((s) => s.agents);
  const lead = agents.find((a) => a.isGod);
  const draft = useStudioDraft<DispatchDraft>(scope ? 'dispatch:' + scope : 'dispatch', {
    text,
    deliver: true,
    to: '',
  });
  const { text: instruction, to, deliver } = draft.draft;
  const candidates = agents.filter((agent) => !agent.isGod);
  const suggested = candidates.find((agent) => agent.id === to);
  const [research, setResearch] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const disabled = sending || !lead || !instruction.trim() || (!!to && !suggested);
  const general = () => useStore.getState().openTaskDispatch();

  // Only the lead creates and assigns work. An owner selection is a suggestion.
  async function send() {
    if (disabled || !lead) return;
    setSending(true);
    setError('');
    try {
      let body = instruction.trim();
      if (!developer && usesReference(body)) {
        const routes = await window.cth.teamRoutes().catch(() => null);
        if (!routes) {
          setError(ko ? '팀 스킬을 불러올 수 없어요.' : 'Could not load team skills.');
          return;
        }
        body += referenceBrief(routes.channel) + routes.instructions;
      }
      if (!developer && deliver) {
        const folder = await window.cth.outputFolder().catch(() => null);
        if (!folder) {
          setError(ko ? '결과물 폴더를 열 수 없어요.' : 'Cannot open the output folder.');
          return;
        }
        body += deliveryBrief(folder);
      }
      if (suggested) {
        body += '\n\n' + t('commandCenter.dispatchSuggestion', { name: suggested.name, id: suggested.id });
      }
      const result = await window.cth.hiveSend(
        { to: 'god', act: 'request', subject: t('commandCenter.taskFromHuman'), body },
        'human',
      );
      if (!result.ok) {
        setError(t('commandCenter.dispatchFailed', { error: result.error ?? '?' }));
        return;
      }
      draft.clearIfUnchanged();
      setSent(
        suggested
          ? t('commandCenter.sentToWithSuggestion', { godName: lead.name, name: suggested.name })
          : t('commandCenter.sentToMichael', { godName: lead.name }),
      );
    } catch {
      setError(
        ko
          ? '보내지 못했어요. 초안을 확인하고 다시 시도하세요.'
          : 'Could not send. Check the draft and retry.',
      );
    } finally {
      setSending(false);
    }
  }

  if (!lead) return null;
  return (
    <section
      className="task-dispatch"
      aria-label={ko ? '업무 지시' : 'Dispatch'}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || isComposingKey(event) || sending) return;
        event.stopPropagation();
        event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('.dispatch-toggle')?.focus();
        collapse();
      }}
    >
      {sent ? (
        <div className="dispatch-sent" role="status">
          <LuCheck /> {sent}
          <button onClick={general}>{ko ? '새 업무 지시' : 'New dispatch'}</button>
        </div>
      ) : (
        <>
          {!developer && (
            <div className="dispatch-modes" role="group" aria-label={ko ? '업무 유형' : 'Task type'}>
              <button aria-pressed={!research} onClick={() => setResearch(false)}>
                {ko ? '일반 업무' : 'General'}
              </button>
              <button aria-pressed={research} disabled={sending} onClick={() => setResearch(true)}>
                {ko ? '채널 분석' : 'Channel research'}
              </button>
            </div>
          )}
          {!developer && (
            <div hidden={!research}>
              <ResearchRequest ko={ko} leader={lead.name} />
            </div>
          )}
          {(developer || !research) && (
            <>
              <textarea
                autoFocus
                dir={rtl ? 'auto' : undefined}
                value={instruction}
                disabled={sending}
                aria-label={ko ? '업무 내용' : 'Task description'}
                onChange={(e) => {
                  setError('');
                  draft.update({ text: e.target.value });
                }}
                className="studio-dispatch"
                rows={3}
                placeholder={
                  developer
                    ? t('commandCenter.dispatchPlaceholder', { godName: lead.name })
                    : ko
                      ? '예) 이번 인터뷰에서 30초 쇼츠 3편을 만들어 줘'
                      : 'Create three 30-second clips from the interview'
                }
              />
              <div className="studio-draft-bar">
                {draft.restored && <span>{ko ? '초안 복원됨' : 'Draft restored'}</span>}
                {draft.failed && (
                  <span role="alert">{ko ? '초안을 저장하지 못했어요.' : 'Draft could not be saved.'}</span>
                )}
                {scope && (
                  <button disabled={sending} onClick={general}>
                    {ko ? '일반 지시로 돌아가기' : 'General dispatch'}
                  </button>
                )}
                {!!instruction && (
                  <button
                    disabled={sending}
                    onClick={() => {
                      draft.clear();
                      setError('');
                      if (scope) general();
                    }}
                  >
                    {ko ? '초안 지우기' : 'Clear draft'}
                  </button>
                )}
              </div>
              <label className="dispatch-owner">
                {t('commandCenter.suggestedOwner')}
                <select value={to} disabled={sending} onChange={(e) => draft.update({ to: e.target.value })}>
                  {to && !suggested && (
                    <option value={to} disabled>
                      {ko ? '담당자를 다시 선택하세요' : 'Choose a new owner'}
                    </option>
                  )}
                  <option value="">{ko ? '팀장이 결정' : 'Let the lead decide'}</option>
                  {candidates.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {chatName(agent, ko)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="dispatch-actions">
                {!developer && (
                  <label className="studio-deliver">
                    <input
                      type="checkbox"
                      disabled={sending}
                      checked={deliver}
                      onChange={(e) => draft.update({ deliver: e.target.checked })}
                    />
                    {ko ? '결과물 폴더에 저장 요청' : 'Request delivery to Outputs'}
                  </label>
                )}
                <button className="studio-action" onClick={send} disabled={disabled}>
                  <LuSend />
                  {sending
                    ? ko
                      ? '보내는 중…'
                      : 'Sending…'
                    : ko
                      ? lead.name + '에게 보내기'
                      : 'Send to ' + lead.name}
                </button>
              </div>
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </>
      )}
    </section>
  );
}
