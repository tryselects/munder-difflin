import { chatText, prepareChatMessage } from '@shared/officeOutputs';
import { LuArrowUp, LuX } from 'react-icons/lu';
import { ChatTools } from './ChatTools';
import { useStudioDraft, type DispatchDraft } from './useStudioDraft';
import { ClipboardEvent, DragEvent, KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StuckQueueNotice } from './StuckQueueNotice';
import { useTranslation } from 'react-i18next';
import { attachmentsFromPaste } from './pasteAttachments';
import { PixelButton } from './PixelButton';
import { Icon } from './Icon';
import { useStore, type Agent, type QueuedMessage } from '@/store/store';
import { clearTerminalDraft, dismissTerminalPicker, terminalAutomationBlockFor, terminalScreenLines } from './terminalPool';
import { promptOnScreen } from '@shared/providerAutomation';
import type { TerminalAutomationBlock } from './terminalAutomation';
import { useTerminalFontSize } from './terminalFontSize';

/** Dispatched with `{ detail: { id } }` to focus the composer of that agent. */
export const FOCUS_COMPOSER_EVENT = 'cth:focus-composer';
export function requestComposerFocus(id: string): void {
  window.dispatchEvent(new CustomEvent(FOCUS_COMPOSER_EVENT, { detail: { id } }));
}
import { isComposingKey } from '@shared/imeGuard';
import { useRtl } from '@/i18n/useDirection';
import { attachWants, type AttachWant } from '@shared/attachDialog';
import { SeasonCorner } from './season/SeasonCorner';
import { Ignite } from './season/Kit';
import { notePersonSent } from './season/seasonEvents';

const EMPTY_QUEUE: QueuedMessage[] = [];

/** A file/image attached to the draft. Travels to the agent as a PATH it Reads. */
interface Attachment {
  path: string;
  name: string;
}

export interface MessageQueueComposerProps {
  chat?: boolean;
  prefill?: { scope?: string; text?: string };
  onSubmitted?: () => void;
  agent: Agent;
}

/**
 * Lets the user keep messaging an agent whose terminal is mid-run. Typed
 * messages park in a per-agent queue and are submitted to the agent's Claude
 * TUI one-by-one as soon as it goes idle (see useHive's flush loop).
 */
export function MessageQueueComposer(props: MessageQueueComposerProps) {
  if (!props.chat) return <Composer {...props} />;
  const { agent, prefill } = props;
  // Keep existing first-run and unsent task drafts. A prefilled issue or
  // follow-up must not replace the lead's general chat draft.
  const scope = agent.isGod
    ? prefill?.scope
      ? 'dispatch:' + prefill.scope
      : 'dispatch'
    : 'chat:' + agent.id;
  return <ChatComposer key={scope} {...props} scope={scope} />;
}

function ChatComposer(props: MessageQueueComposerProps & { scope: string }) {
  const draft = useStudioDraft<DispatchDraft>(props.scope, {
    text: props.prefill?.text ?? '',
    to: '',
    deliver: true,
  });
  return <Composer {...props} studio={draft} />;
}

function Composer({
  agent,
  chat,
  prefill,
  studio,
  onSubmitted,
}: MessageQueueComposerProps & {
  studio?: ReturnType<typeof useStudioDraft<DispatchDraft>>;
}) {
  const { t, i18n } = useTranslation();
  const ko = i18n.language.startsWith('ko');
  const agents = useStore((s) => (studio && agent.isGod ? s.agents : undefined));
  const candidates = agents?.filter((a) => !a.isGod) ?? [];
  const owner = agent.isGod ? studio?.draft.to : undefined;
  const suggested = owner ? candidates.find((a) => a.id === owner) : undefined;
  const missingOwner = !!owner && !suggested;
  const returnToChat = () => {
    const state = useStore.getState();
    if (prefill?.scope && state.ccTabRequest?.chatDraft === prefill) state.requestCommandCenterTab('chat');
  };
  // The agent menu's Message (0.5.3, F25): open the agent, then put the
  // caret here. A window event rather than a store field, because focus is
  // a one-off, not state anyone else reads.
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const onFocus = (e: Event) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      if (!id || id === agent.id) boxRef.current?.focus();
    };
    window.addEventListener(FOCUS_COMPOSER_EVENT, onFocus);
    return () => window.removeEventListener(FOCUS_COMPOSER_EVENT, onFocus);
  }, [agent.id]);
  const rtl = useRtl();
  const queue = useStore((s) => s.messageQueues[agent.id]) ?? EMPTY_QUEUE;
  const visibleQueue = chat ? queue.filter((m) => m.person) : queue;
  const enqueueMessage = useStore((s) => s.enqueueMessage);
  const withdrawQueuedMessage = useStore((s) => s.withdrawQueuedMessage);
  const releaseQueuedMessage = useStore((s) => s.releaseQueuedMessage);
  const clearQueue = useStore((s) => s.clearQueue);

  // Keep the terminal's per-agent draft separate from Studio chat.
  const terminalText = useStore((s) => s.drafts[agent.id] ?? '');
  const text = studio?.draft.text ?? terminalText;
  const setDraft = useStore((s) => s.setDraft);
  const setText = (value: string) => {
    if (studio) studio.update({ text: value });
    else setDraft(agent.id, value);
  };
  useEffect(() => {
    if (prefill) boxRef.current?.focus();
  }, [prefill]);

  // The draft box is the terminal's twin — it should read at the same size the
  // agent's output does, at every zoom level.
  const composerFontSize = useTerminalFontSize();
  const composerLineHeight = Math.round(composerFontSize * 1.4);

  const idle = agent.status === 'idle';

  // Terminal attachments are transient. Studio attachments travel only
  // with the draft for this office, recipient and optional prefill.
  const [files, setFiles] = useState<Attachment[]>([]);
  const attachments = studio ? (studio.draft.attachments ?? []) : files;
  const [dragOver, setDragOver] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(attachments);
  latest.current = attachments;
  function setAttachments(next: Attachment[]) {
    latest.current = next;
    if (studio) studio.update({ attachments: next });
    else setFiles(next);
  }
  function addAttachments(incoming: Attachment[]) {
    const all = new Map(latest.current.map((a) => [a.path, a]));
    for (const file of incoming) if (file.path) all.set(file.path, file);
    setAttachments([...all.values()]);
  }
  const removeAttachment = (path: string) => setAttachments(attachments.filter((a) => a.path !== path));

  // '+' button → OS picker: any file, PDFs and videos included, and folders
  // (0.5.3, I8); where one picker cannot take both, one button per kind.
  const pickFiles = async (want: AttachWant) => {
    try {
      const res = await window.cth.attachFiles(want);
      if (res.ok && res.files.length) addAttachments(res.files);
    } catch {
      setError(ko ? '파일을 첨부하지 못했어요.' : 'Could not attach files.');
    }
  };

  // Drop files onto the composer → resolve each to its absolute path.
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const dropped = Array.from(e.dataTransfer?.files ?? []);
    if (preparing || !dropped.length) return;
    const atts = dropped
      .map((f) => ({ path: window.cth.pathForFile(f), name: f.name }))
      .filter((a) => a.path);
    if (atts.length) addAttachments(atts);
  };

  // Paste a screenshot (no path → persist the native clipboard image to a temp
  // file) or paste files copied from the OS file manager (carry a real path).
  // The rule and the handler are shared with the professional composers
  // (0.5.3, bug 8): components/pasteAttachments.
  const onPaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (preparing) return;
    const atts = await attachmentsFromPaste(e);
    if (atts.length) addAttachments(atts);
  };

  const canSend = !preparing && !missingOwner && (!!text.trim() || attachments.length > 0);
  const queueIt = async () => {
    if (!canSend) return;
    setError('');
    const message = attachments.length
      ? (text.trim() ? text + '\n\n' : '') +
        'Attached files:\n' +
        attachments.map((a) => `- ${a.path} (${a.name})`).join('\n')
      : text;
    let body = message;
    let conversation: string | undefined;
    if (studio) {
      setPreparing(true);
      try {
        ({ body, conversation } = await prepareChatMessage(
          message,
          {
            lead: !!agent.isGod,
            deliver: studio.draft.deliver,
            suggestion:
              suggested && t('commandCenter.dispatchSuggestion', { name: suggested.name, id: suggested.id }),
          },
          window.cth,
        ));
      } catch (cause) {
        setError(
          cause instanceof Error && cause.message === 'output-folder'
            ? ko
              ? '결과물 폴더를 열 수 없어요. 폴더를 확인하거나 저장 옵션을 꺼 주세요.'
              : 'Check the Outputs folder or turn off saving.'
            : ko
              ? '팀 스킬을 불러올 수 없어요.'
              : 'Could not load team skills.',
        );
        return;
      } finally {
        setPreparing(false);
      }
    }
    enqueueMessage(agent.id, body, { person: true, conversation });
    // Counted HERE, at the composer's submit, and NOT inside enqueueMessage:
    // that store action is also how work orders, Slack inbound, nudges and
    // compact commands reach an agent, and none of those is a person sending a
    // message. Past the isComposingKey guard in onKey, so an IME candidate
    // Enter never counts. (TELEMETRY.md → message_sent)
    void window.cth.trackMessageSent('composer');
    notePersonSent(agent.id);
    onSubmitted?.();
    if (studio) {
      studio.clearIfUnchanged();
      returnToChat();
    } else {
      setText('');
      setAttachments([]);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isComposingKey(e)) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      queueIt();
    }
  };

  // Delivery can be held back by the agent's own terminal (a half-typed draft or
  // an open slash-command picker owns the prompt). That used to be invisible —
  // the hint claimed it was sending while nothing moved — so poll it and say so.
  // Poll whenever something is queued, busy or not: a busy agent is exactly when
  // a user might have half-typed in the terminal above, and it is when the queue
  // is in use — so the hold must be reported then, not only once the agent idles.
  const block = useTerminalBlock(agent.ptyId, queue.length > 0);
  // A permission or a question waits for the person on the terminal's screen: nothing is typed into it, and no Enter
  // is pressed there (trigger-prompt-058, main/ptySubmit.ts), so the queue says why it waits.
  const asking = useTerminalAsking(agent.ptyId, queue.length > 0);
  // Mail a wake typed with no proof it was taken (trigger-prompt-058): never typed again by itself, so it is said here,
  // and Type again is the person's word.
  const [doubt, readDoubt] = useWakeUnconfirmed(agent.id);

  // Floor-wide auto-delivery pause (Command Center switch) also holds the queue.
  // Without saying so — and without the per-row "send now" override — messages
  // look permanently stuck with no explanation and no escape hatch.
  const deliveryPaused = useDeliveryPaused(agent.id, queue.length > 0);

  const statusHint = queue.length === 0
    ? null
    : block === 'draft'
    ? t('queueComposer.heldDraft', { name: agent.name })
    : block === 'picker'
    ? t('queueComposer.heldPicker', { name: agent.name })
    : block === 'exited'
    ? t('queueComposer.heldExited', { name: agent.name })
    : asking
    ? t('queueComposer.heldPrompt', { name: agent.name })
    : !idle
    ? t('queueComposer.busyQueued', { name: agent.name, count: queue.length })
    : deliveryPaused && !queue[0]?.manual
    ? t('queueComposer.heldFloor')
    : t('queueComposer.sendingOneByOne', { name: agent.name });

  return (
    <div
      className={studio ? 'chat-composer' : undefined}
      onDragOver={(e) => { e.preventDefault(); if (!dragOver) setDragOver(true); }}
      onDragLeave={(e) => {
        // Only clear when the cursor actually leaves the composer, not on child enter.
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setDragOver(false);
      }}
      onDrop={onDrop}
      style={{
        // The season's corner is placed against this root.
        position: 'relative',
        flexShrink: 0,
        borderTop: '1px solid var(--cth-ink-700)',
        background: 'var(--cth-cream-100)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: 8,
        boxShadow: dragOver ? 'inset 0 0 0 2px var(--cth-lilac)' : undefined
      }}>
      {error && <small role="alert">{error}</small>}
      {studio?.failed && (
        <small role="alert">{ko ? '초안을 저장하지 못했어요.' : 'Could not save draft.'}</small>
      )}
      {missingOwner && <small role="alert">{ko ? '담당자를 다시 선택하세요.' : 'Choose a new owner.'}</small>}
      <SeasonCorner agent={agent} crowded={queue.length > 0} />
      {dragOver && (
        <span style={{
          fontFamily: 'var(--cth-font-display)', fontSize: 9, lineHeight: '12px',
          color: 'var(--cth-ink-700)', textAlign: 'center'
        }}>{t('queueComposer.dropToAttach')}</span>
      )}
      {doubt.length > 0 && (
        <div data-testid="wake-unconfirmed" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontFamily: 'var(--cth-font-ui)', fontSize: 12, lineHeight: '16px', color: 'var(--cth-ink-700)' }}>
            {t('queueComposer.wakeUnconfirmed', { name: agent.name })}
          </span>
          <button
            type="button"
            onClick={() => { void window.cth.hiveWakeRetry(agent.id).then(readDoubt, readDoubt); }}
            title={t('queueComposer.wakeUnconfirmedTitle', { name: agent.name })}
            style={{
              border: 'none', background: 'transparent', cursor: 'pointer', padding: 0,
              fontFamily: 'var(--cth-font-ui)', fontSize: 12, lineHeight: '16px',
              color: 'var(--cth-ink-900)', textDecoration: 'underline'
            }}
          >{t('queueComposer.typeAgain')}</button>
        </div>
      )}
      {/* Header: label, count, status, clear-all */}
      {(!chat || visibleQueue.length>0) && <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{
          fontFamily: 'var(--cth-font-display)',
          fontSize: 9, lineHeight: '12px',
          color: 'var(--cth-ink-700)'
        }}>{t('queueComposer.queue')}</span>
        {queue.length > 0 && (
          <span style={{
            fontSize: 11, padding: '1px 6px 0',
            background: 'var(--cth-cream-200)',
            boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
            fontFamily: 'var(--cth-font-ui)', color: 'var(--cth-ink-900)'
          }}>{visibleQueue.length}</span>
        )}
        {statusHint && (
          <span
            title={deliveryPaused && !queue[0]?.manual
              ? t('queueComposer.pausedTitle')
              : statusHint}
            style={{
              fontSize: 12,
              color: idle ? 'var(--cth-ink-700)' : 'var(--cth-ink-500)',
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
            }}
          >{statusHint}</span>
        )}
        {(block === 'draft' || block === 'picker') && agent.ptyId && (
          <button
            onClick={() => {
              // A picker and a draft are unblocked by different keys: Escape
              // closes the picker, Ctrl-U kills the input line. Sending Ctrl-U
              // at a picker leaves it open while telling automation the prompt
              // is free, which is how a queued message ends up typed into a
              // menu and marked delivered.
              if (block === 'picker') { dismissTerminalPicker(agent.ptyId!); return; }
              // Keep whatever was on the prompt — it lands in this composer so
              // the user can send it properly instead of losing it to Ctrl-U.
              const discarded = clearTerminalDraft(agent.ptyId!);
              if (discarded.trim()) setText(text ? `${text}\n${discarded}` : discarded);
            }}
            title={block === 'picker'
              ? "Close the picker this agent has open so queued messages can be delivered"
              : "Move the leftover text on this agent's prompt into this box so queued messages can be delivered"}
            style={{
              border: 'none', background: 'transparent', cursor: 'pointer', padding: 0,
              fontFamily: 'var(--cth-font-ui)', fontSize: 12,
              color: 'var(--cth-ink-900)', textDecoration: 'underline'
            }}
          >{block === 'picker' ? t('queueComposer.closePicker') : t('queueComposer.recoverPrompt')}</button>
        )}
        {queue.length > 1 && queue.length===visibleQueue.length && (
          <button
            onClick={() => clearQueue(agent.id)}
            title={t('queueComposer.clearAllTitle')}
            style={{
              marginLeft: 'auto', flexShrink: 0, whiteSpace: 'nowrap',
              border: 'none', background: 'transparent', cursor: 'pointer',
              fontFamily: 'var(--cth-font-ui)', fontSize: 12,
              color: 'var(--cth-ink-500)'
            }}
          >{t('queueComposer.clearAll')}</button>
        )}
      </div>

      </>}
      {/* Pending list */}
      {visibleQueue.length > 0 && (
        <div style={{
          display: 'flex', flexDirection: 'column', gap: 4,
          maxHeight: 280, overflowY: 'auto'
        }}>
          {visibleQueue.map((m, i) => (
            <QueuedMessageRow
              key={m.id}
              index={i}
              agentId={agent.id}
              agentName={agent.name}
              message={chat ? {...m,text:chatText(m.text)} : m}
              paused={deliveryPaused}
              onSendNow={() => releaseQueuedMessage(agent.id, m.id)}
              onRemove={() => withdrawQueuedMessage(agent.id, m.id)}
            />
          ))}
        </div>
      )}

      {/* Attached files/images — chips with a remove 'x', above the textarea. */}
      {attachments.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {attachments.map((a) => (
            <span
              key={a.path}
              title={a.path}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                maxWidth: '100%',
                padding: '2px 4px 2px 6px',
                background: 'var(--cth-cream-200)',
                boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
                fontFamily: 'var(--cth-font-mono)', fontSize: 12, lineHeight: '16px',
                color: 'var(--cth-ink-900)'
              }}
            >
              <Icon name="folder" />
              <span style={{
                overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', maxWidth: 180
              }}>{a.name}</span>
              <button
                disabled={preparing}
                onClick={() => removeAttachment(a.path)}
                title={t('queueComposer.removeAttachment')}
                style={{
                  flexShrink: 0, border: 'none', background: 'transparent', cursor: 'pointer',
                  color: 'var(--cth-ink-500)', padding: 0,
                  display: 'inline-flex', alignItems: 'center'
                }}
              >
                <Icon name="x" />
              </button>
            </span>
          ))}
        </div>
      )}

      {studio && (prefill?.scope || studio.restored || owner || !studio.draft.deliver) && (
        <div className="chat-draft-options">
          {prefill?.scope && (
            <button type="button" disabled={preparing} onClick={returnToChat}>
              {ko ? '일반 채팅으로 돌아가기' : 'Back to chat'}
            </button>
          )}
          {studio.restored && (
            <button
              type="button"
              disabled={preparing}
              onClick={() => {
                studio.clear();
                returnToChat();
              }}
            >
              {ko ? '초안 지우기' : 'Clear draft'} <LuX />
            </button>
          )}
          {owner && (
            <button type="button" disabled={preparing} onClick={() => studio.update({ to: '' })}>
              {ko ? '담당자 추천 · ' : 'Suggested · '}
              {suggested?.name ?? owner} <LuX />
            </button>
          )}
          {!studio.draft.deliver && (
            <button type="button" disabled={preparing} onClick={() => studio.update({ deliver: true })}>
              {ko ? '버전별 저장 꺼짐' : 'Version saving off'} <LuX />
            </button>
          )}
        </div>
      )}
      <div
        className={studio ? 'chat-input' : undefined}
        style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
      >
        <textarea
          ref={boxRef}
          readOnly={preparing}
          dir={rtl ? 'auto' : undefined}
          className="cth-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          onPaste={onPaste}
          rows={5}
          aria-label={chat ? (ko ? agent.name + '에게 메시지' : 'Message ' + agent.name) : undefined}
          placeholder={
            chat && agent.isGod
              ? ko
                ? agent.name + '에게 작업을 맡기거나 메시지를 보내세요'
                : 'Ask ' + agent.name + ' to start work or send a message'
              : chat || idle
                ? t('queueComposer.messagePlaceholder', { name: agent.name })
                : t('queueComposer.busyPlaceholder', { name: agent.name })
          }
          style={{
            width: '100%',
            resize: 'vertical',
            // Track the terminal's zoom (Cmd +/- or the terminal's own zoom
            // buttons) instead of a hardcoded 13px. On a large display the
            // terminal text scaled up while this box stayed tiny; box height is
            // derived from the same size so the visible line count is stable.
            minHeight: composerLineHeight * 5 + 14,
            maxHeight: composerLineHeight * 18,
            padding: '6px 8px',
            background: 'var(--cth-paper-100)',
            border: 'none',
            // Border lives in .cth-input so :focus can change it — an inline
            // boxShadow here would outrank the stylesheet and the focus state
            // would silently never apply.
            fontFamily: 'var(--cth-font-mono)',
            fontSize: composerFontSize,
            lineHeight: `${composerLineHeight}px`,
            color: 'var(--cth-ink-900)',
            outline: 'none',
            boxSizing: 'border-box',
          }}
        />
        {studio ? (
          <div className="chat-controls">
            <ChatTools
              ko={ko}
              lead={agent.isGod ? agent.name : undefined}
              draft={studio.draft}
              candidates={candidates}
              change={studio.update}
              attach={pickFiles}
              disabled={preparing}
              focusInput={() => boxRef.current?.focus()}
              onSubmitted={onSubmitted}
            />
            <button
              className="chat-send"
              type="button"
              disabled={!canSend}
              aria-label={t('commandBar.send')}
              title={t('commandBar.send')}
              onClick={() => void queueIt()}
            >
              <LuArrowUp aria-hidden />
            </button>
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              rowGap: 6,
              flexWrap: 'wrap',
              minWidth: 0,
            }}
          >
            {/* Control bar: Attach + Send aligned right. flexWrap so a
              narrow sidebar wraps the buttons onto a second row instead of
              pushing Send off-screen. */}
            <span style={{ flex: 1 }} />
            {attachWants(window.cth.platform).map((w) => (
              <PixelButton
                key={w}
                variant="secondary"
                size="sm"
                onClick={() => {
                  void pickFiles(w);
                }}
              >
                <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                  <Icon name="plus" /> {t(w === 'folders' ? 'queueComposer.folder' : 'queueComposer.files')}
                </span>
              </PixelButton>
            ))}
            {/* Halloween (Track W4a): Send is a candle. */}
            <PixelButton
              variant="primary"
              size="sm"
              onClick={queueIt}
              disabled={!canSend}
              dataAttrs={{ 'data-cth-ignite': '1' }}
              style={{ position: 'relative' }}
            >
              <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                {t('commandBar.send')} <Icon name="arrow-right" />
              </span>
              <Ignite />
            </PixelButton>
          </div>
        )}
      </div>
    </div>
  );
}

/** Poll the pty's automation block while there is something waiting on it. The
 * flag lives in the terminal pool (a plain module map, not the store), so there
 * is nothing to subscribe to — a 1s tick while the queue is pending is enough. */
function useTerminalBlock(ptyId: string | undefined, active: boolean): TerminalAutomationBlock {
  const [block, setBlock] = useState<TerminalAutomationBlock>(null);
  useEffect(() => {
    if (!ptyId || !active) { setBlock(null); return; }
    const read = () => setBlock(terminalAutomationBlockFor(ptyId));
    read();
    const iv = setInterval(read, 1000);
    return () => clearInterval(iv);
  }, [ptyId, active]);
  // 'settling' is a sub-second gap between writes — not worth telling anyone.
  return block === 'settling' ? null : block;
}

/** Mail a wake typed to this agent with no proof it was taken (main's WakeFiling.unconfirmed), read every 5 s; and a
 *  read now, after the person's Type again. */
function useWakeUnconfirmed(agentId: string): [string[], () => void] {
  const [ids, setIds] = useState<string[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    const read = () => {
      void window.cth.hiveWakeUnconfirmed(agentId).then((v) => { if (live) setIds(Array.isArray(v) ? v : []); }, () => undefined);
    };
    read();
    const iv = setInterval(read, 5000);
    return () => { live = false; clearInterval(iv); };
  }, [agentId, tick]);
  return [ids, () => setTick((n) => n + 1)];
}

/** Poll the terminal's screen for a prompt that asks the person (promptOnScreen) while something waits on it. */
export function useTerminalAsking(ptyId: string | undefined, active: boolean): boolean {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!ptyId || !active) { setAsking(false); return; }
    const read = () => { const lines = terminalScreenLines(ptyId); setAsking(!!lines && promptOnScreen(lines)); };
    read();
    const iv = setInterval(read, 1000);
    return () => clearInterval(iv);
  }, [ptyId, active]);
  return asking;
}

/** Poll the floor-wide auto-delivery pause (main-process control state) while
 * this agent has messages waiting. 2s is plenty — the pause flips on human
 * timescales, and the drain re-reads the live snapshot before every send. */
function useDeliveryPaused(agentId: string, active: boolean): boolean {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!active) { setPaused(false); return; }
    let alive = true;
    const read = () => {
      window.cth.controlSnapshot(agentId)
        .then((s) => { if (alive) setPaused(!!s?.autoDeliveryPaused); })
        .catch(() => { /* main not ready — assume not paused */ });
    };
    read();
    const iv = setInterval(read, 2000);
    return () => { alive = false; clearInterval(iv); };
  }, [agentId, active]);
  return paused;
}

/**
 * One pending queue row. Collapsed it clamps to 2 lines; "see more" expands it
 * in place so a long message can be read without hovering for the tooltip. The
 * toggle only renders when the text actually clips, so short messages stay tidy.
 */
function QueuedMessageRow(
  { index, agentId, agentName, message, paused, onSendNow, onRemove }: {
    index: number;
    agentId: string;
    agentName: string;
    message: QueuedMessage;
    /** Floor-wide auto-delivery is paused — offer the per-message override. */
    paused: boolean;
    onSendNow: () => void;
    onRemove: () => void;
  }
) {
  const { t } = useTranslation();
  const rtl = useRtl();
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Measure against the CLAMPED box, so the toggle survives being expanded (the
  // expanded box never overflows and would otherwise report clipped = false).
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const measure = () => {
      if (expanded) return;
      setClipped(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    // The panel is resizable — re-measure on width changes, not just text ones.
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [message.text, expanded]);

  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', gap: 6,
      padding: '4px 6px',
      background: 'var(--cth-paper-100)',
      boxShadow: 'inset 0 0 0 1px var(--cth-ink-300)'
    }}>
      <span style={{
        fontFamily: 'var(--cth-font-mono)', fontSize: 12,
        color: 'var(--cth-ink-500)', lineHeight: '18px', flexShrink: 0
      }}>{`${index + 1}.`}</span>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div
          ref={bodyRef}
          dir={rtl ? 'auto' : undefined}
          title={expanded ? undefined : message.text}
          style={{
            fontSize: 12, lineHeight: '18px',
            color: 'var(--cth-ink-900)',
            whiteSpace: 'pre-wrap', wordBreak: 'break-word',
            ...(expanded
              // Cap the expanded body so one long message can't push the rest of
              // the queue out of the list's own 280px scroll area.
              ? { maxHeight: 220, overflowY: 'auto' as const }
              : {
                  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                  overflow: 'hidden'
                })
          }}
        >{message.text}</div>
        {message.stuck && <StuckQueueNotice agentId={agentId} agentName={agentName} message={message} />}
        {(clipped || expanded || paused) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {(clipped || expanded) && (
              <button
                onClick={() => setExpanded((e) => !e)}
                title={expanded ? t('queueComposer.collapse') : t('queueComposer.showFull')}
                style={{
                  border: 'none', background: 'transparent', cursor: 'pointer', padding: 0,
                  fontFamily: 'var(--cth-font-ui)', fontSize: 12, lineHeight: '16px',
                  color: 'var(--cth-ink-500)', textDecoration: 'underline'
                }}
              >{expanded ? t('queueComposer.seeLess') : t('queueComposer.seeMore')}</button>
            )}
            {paused && !message.manual && !message.stuck && (
              <button
                onClick={onSendNow}
                title={t('queueComposer.sendNowTitle')}
                style={{
                  border: 'none', background: 'transparent', cursor: 'pointer', padding: 0,
                  fontFamily: 'var(--cth-font-ui)', fontSize: 12, lineHeight: '16px',
                  color: 'var(--cth-ink-900)', textDecoration: 'underline'
                }}
              >{t('queueComposer.sendNow')}</button>
            )}
            {paused && message.manual && (
              <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--cth-ink-500)' }}>
                {t('queueComposer.sendingWhenFree')}
              </span>
            )}
          </div>
        )}
      </div>
      <button
        onClick={onRemove}
        title={t('queueComposer.removeFromQueue')}
        style={{
          flexShrink: 0, border: 'none', background: 'transparent',
          cursor: 'pointer',
          color: 'var(--cth-ink-500)', padding: 0,
          display: 'inline-flex', alignItems: 'center'
        }}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}
