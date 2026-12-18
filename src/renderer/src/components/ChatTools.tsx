import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  LuArrowLeft,
  LuChartNoAxesColumn,
  LuChevronRight,
  LuFolder,
  LuFolderCheck,
  LuPaperclip,
  LuPlus,
  LuUserRound,
  LuX,
} from 'react-icons/lu';
import { attachWants, type AttachWant } from '@shared/attachDialog';
import { isComposingKey } from '@shared/imeGuard';
import type { Agent } from '@/store/store';
import { chatName } from './chatNames';
import { ResearchRequest } from './ResearchRequest';
import type { DispatchDraft } from './useStudioDraft';

type Props = {
  ko: boolean;
  lead?: string;
  candidates: Agent[];
  draft: DispatchDraft;
  change: (patch: Partial<DispatchDraft>) => void;
  attach: (want: AttachWant) => Promise<void>;
  disabled: boolean;
  focusInput: () => void;
  onSubmitted?: () => void;
};

/** Use the browser's top layer so the menu clears the scrollable composer.
 * Native light dismissal covers outside clicks, including the message list. */
export function ChatTools({
  ko,
  lead,
  candidates,
  draft,
  change,
  attach,
  disabled,
  focusInput,
  onSubmitted,
}: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [research, setResearch] = useState(false);
  const keyboard = useRef(false);
  const label = ko ? '첨부 및 작업 옵션' : 'Attachments and task options';
  const channel = ko ? '채널 분석' : 'Channel research';

  useEffect(() => {
    const el = menu.current!;
    const sync = () => setOpen(el.matches(':popover-open'));
    el.addEventListener('toggle', sync);
    return () => el.removeEventListener('toggle', sync);
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const el = menu.current!;
    const button = trigger.current!;
    const place = () => {
      const rect = button.getBoundingClientRect();
      el.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - el.offsetWidth - 8)) + 'px';
      el.style.bottom = window.innerHeight - rect.top + 6 + 'px';
      el.style.maxHeight = Math.max(100, rect.top - 14) + 'px';
    };
    place();
    if (keyboard.current || research) {
      el.querySelector<HTMLElement>(research ? 'input[type=url]' : 'button')?.focus({ preventScroll: true });
    }
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const observer = new ResizeObserver(place);
    observer.observe(el);
    const panel = button.closest('.studio-chat');
    if (panel) observer.observe(panel);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      observer.disconnect();
    };
  }, [open, research]);

  function close() {
    menu.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <>
      <button
        type="button"
        className="chat-add"
        ref={trigger}
        disabled={disabled}
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-controls={id}
        aria-expanded={open}
        onClick={(event) => {
          if (open) return close();
          keyboard.current = event.detail === 0;
          setResearch(false);
          menu.current?.showPopover();
          setOpen(true);
        }}
      >
        <LuPlus aria-hidden />
      </button>
      <div
        {...{ popover: 'auto' }}
        ref={menu}
        id={id}
        className="chat-tools"
        role={open ? 'dialog' : undefined}
        aria-label={research ? channel : label}
        onKeyDown={(e) => {
          if (isComposingKey(e)) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
          }
        }}
      >
        <div hidden={research}>
          {attachWants(window.cth.platform).map((want) => (
            <button
              key={want}
              type="button"
              onClick={() => {
                close();
                void attach(want).then(focusInput);
              }}
            >
              {want === 'folders' ? <LuFolder /> : <LuPaperclip />}
              {want === 'any'
                ? ko
                  ? '파일 또는 폴더 첨부'
                  : 'Attach files or folders'
                : want === 'files'
                  ? ko
                    ? '파일 첨부'
                    : 'Attach files'
                  : ko
                    ? '폴더 첨부'
                    : 'Attach folders'}
            </button>
          ))}
          {lead && (
            <button type="button" onClick={() => setResearch(true)}>
              <LuChartNoAxesColumn /> {channel} <LuChevronRight className="chat-end" />
            </button>
          )}
          <hr />
          {lead && (candidates.length > 0 || !!draft.to) && (
            <label>
              <LuUserRound /> {ko ? '담당자 추천' : 'Suggest owner'}
              <select
                className="chat-end"
                aria-label={ko ? '담당자 추천' : 'Suggest owner'}
                value={draft.to}
                onChange={(e) => change({ to: e.target.value })}
              >
                <option value="">{ko ? '팀장이 결정' : 'Lead decides'}</option>
                {draft.to && !candidates.some((a) => a.id === draft.to) && (
                  <option value={draft.to} disabled>
                    {ko ? '다시 선택' : 'Choose again'}
                  </option>
                )}
                {candidates.map((a) => (
                  <option key={a.id} value={a.id}>
                    {chatName(a, ko)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <LuFolderCheck /> {ko ? '결과물에 버전별 저장' : 'Save versions to Outputs'}
            <input
              type="checkbox"
              className="chat-end"
              checked={draft.deliver}
              onChange={(e) => change({ deliver: e.target.checked })}
            />
          </label>
        </div>
        {lead && (
          <div hidden={!research}>
            <div className="chat-tool-title">
              <button
                type="button"
                aria-label={ko ? '뒤로' : 'Back'}
                onClick={(event) => {
                  keyboard.current = event.detail === 0;
                  setResearch(false);
                }}
              >
                <LuArrowLeft />
              </button>
              <strong>{channel}</strong>
              <button type="button" className="chat-end" aria-label={ko ? '닫기' : 'Close'} onClick={close}>
                <LuX />
              </button>
            </div>
            <ResearchRequest
              ko={ko}
              leader={lead}
              onSent={() => {
                close();
                focusInput();
                onSubmitted?.();
              }}
            />
          </div>
        )}
      </div>
    </>
  );
}
