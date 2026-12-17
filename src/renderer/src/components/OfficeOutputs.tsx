import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuFolderOpen, LuCheck, LuClapperboard, LuImage, LuFileText, LuMusic } from 'react-icons/lu';
import { useStore, type Agent } from '@/store/store';
import { deliveryBrief, type OfficeOutput, type OutputList } from '@shared/officeOutputs';

const icons = { video: LuClapperboard, image: LuImage, text: LuFileText, audio: LuMusic };
const tag = (id: string) => 'studio.approved.' + id;
function approved(id: string) {
  return localStorage.getItem(tag(id)) === '1';
}
function stamp(seconds: number) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}
type Props = { agents: Agent[]; leader: Agent; onDispatch: () => void };
function Review({
  file,
  agents,
  leader,
  toggle,
}: {
  file: OfficeOutput;
  agents: Agent[];
  leader: Agent;
  toggle: () => void;
}) {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const [error, setError] = useState(false);
  const [sending, setSending] = useState(false);
  const [time, setTime] = useState(0);
  const [comment, setComment] = useState('');
  const [who, setWho] = useState(agents.find((a) => file.relative.startsWith(a.id + '/'))?.id ?? leader.id);
  const [timed, setTimed] = useState(true);
  const url = 'studio-output://preview/' + file.id;
  const media = file.kind === 'video' || file.kind === 'audio';
  const Media = file.kind === 'video' ? 'video' : 'audio';
  useEffect(() => {
    if (file.kind === 'text') void window.cth.outputText(file.id).then(setText, () => setBad(true));
  }, [file.id, file.kind]);
  async function request() {
    if (!comment.trim() || sending) return;
    setSending(true);
    try {
      const folder = await window.cth.outputFolder();
      const list = await window.cth.officeOutputs();
      if (!list.files.some((f) => f.id === file.id) || !useStore.getState().agents.some((a) => a.id === who))
        throw Error();
      const when = media && timed && !bad ? ' @ ' + stamp(time) : '';
      const message =
        (ko ? '수정 요청' : 'Revision request') +
        ' · ' +
        JSON.stringify(file.relative) +
        when +
        '\n' +
        comment.trim() +
        deliveryBrief(folder);
      const state = useStore.getState();
      state.enqueueMessage(who, message, { person: true });
      if (approved(file.id)) toggle();
      state.select(who);
    } catch {
      setError(true);
      setSending(false);
    }
  }
  const done = approved(file.id);
  return (
    <div className="studio-review">
      <header>
        <strong title={file.relative}>{file.relative}</strong>
        <button onClick={() => void window.cth.revealOutput(file.id).catch(() => setError(true))}>
          {ko ? '폴더에서 보기' : 'Reveal'}
        </button>
        <button className={done ? 'approved' : 'studio-action'} aria-pressed={done} onClick={toggle}>
          <LuCheck />
          {done ? (ko ? '승인됨' : 'Approved') : ko ? '승인' : 'Approve'}
        </button>
      </header>
      <div className="studio-preview">
        {bad ? (
          <p>
            {ko
              ? '미리보기를 지원하지 않아요. 폴더에서 열어 주세요.'
              : 'Preview unavailable. Open the file from its folder.'}
          </p>
        ) : media ? (
          <Media
            controls
            src={url}
            onError={() => setBad(true)}
            onSeeked={(e) => setTime(e.currentTarget.currentTime)}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          />
        ) : file.kind === 'image' ? (
          <img alt={file.relative} src={url} onError={() => setBad(true)} />
        ) : (
          <pre>{text}</pre>
        )}
      </div>
      <textarea
        rows={2}
        value={comment}
        onFocus={(e) => {
          if (timed) e.currentTarget.parentElement?.querySelector<HTMLMediaElement>('audio, video')?.pause();
        }}
        onChange={(e) => setComment(e.target.value)}
        placeholder={ko ? '어떤 부분을 수정할까요?' : 'What should change?'}
      />
      <footer>
        <select
          aria-label={ko ? '받는 사람' : 'Send to'}
          value={who}
          onChange={(e) => setWho(e.target.value)}
        >
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        {media && !bad && (
          <label>
            <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
            {stamp(time)}
          </label>
        )}
        <button
          className="studio-action"
          disabled={sending || !comment.trim()}
          onClick={() => void request()}
        >
          {ko ? '수정 요청' : 'Request changes'}
        </button>
      </footer>
      {error && (
        <small role="alert">
          {ko ? '파일이나 팀원을 다시 확인하세요.' : 'Check the file and recipient.'}
        </small>
      )}
    </div>
  );
}

export function OfficeOutputs({ agents, leader, onDispatch }: Props) {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const [result, setResult] = useState<OutputList>();
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [, refresh] = useState(0);
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const next = await window.cth.officeOutputs();
        if (!active) return;
        setResult(next);
        setSelected((id) => id ?? next.files[0]?.id);
        setError(false);
      } catch {
        if (active) setError(true);
      }
      if (active) timer = setTimeout(load, 4000);
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  const file = result?.files.find((f) => f.id === selected);

  return (
    <div className="studio-outputs">
      <header>
        <strong>{ko ? '결과물' : 'Outputs'}</strong>
        <small>{result?.files.length}</small>
        <button onClick={() => void window.cth.revealOutput().catch(() => setError(true))}>
          <LuFolderOpen />
          {ko ? '폴더 열기' : 'Open folder'}
        </button>
      </header>
      {error && <p role="alert">{ko ? '결과물 폴더를 열 수 없어요.' : 'Unable to access Outputs.'}</p>}
      {result?.limited && (
        <small>
          {ko
            ? '일부 파일만 표시 중입니다. 전체 목록은 폴더에서 확인하세요.'
            : 'Showing a partial list. Open the folder for all files.'}
        </small>
      )}
      {result && !error && !result.files.length && (
        <div className="studio-empty">
          <LuClapperboard />
          <strong>{ko ? '첫 결과물을 기다리고 있어요' : 'No outputs yet'}</strong>
          <p>
            {ko
              ? '팀에 업무를 지시하거나 폴더에 영상, 이미지, 오디오, 문서를 넣으세요.'
              : 'Assign work to the team or add video, images, audio or text files to the folder.'}
          </p>
          <button className="studio-action" onClick={onDispatch}>
            {ko ? '업무 지시' : 'Dispatch'}
          </button>
        </div>
      )}
      {!!result?.files.length && (
        <div className="studio-library">
          <nav>
            {result.files.map((f) => {
              const Icon = icons[f.kind];
              return (
                <button
                  key={f.id}
                  title={f.relative}
                  aria-pressed={selected === f.id}
                  onClick={() => setSelected(f.id)}
                >
                  <Icon />
                  <span>
                    {f.relative.split('/').pop()}
                    <small>
                      {approved(f.id)
                        ? ko
                          ? '승인됨'
                          : 'Approved'
                        : new Date(f.modified).toLocaleDateString()}{' '}
                      ·{' '}
                      {f.size > 1024 * 1024
                        ? (f.size / 1024 / 1024).toFixed(1) + ' MB'
                        : Math.ceil(f.size / 1024) + ' KB'}
                    </small>
                  </span>
                </button>
              );
            })}
          </nav>
          {file ? (
            <Review
              key={file.id}
              file={file}
              leader={leader}
              agents={agents}
              toggle={() => {
                if (approved(file.id)) localStorage.removeItem(tag(file.id));
                else localStorage.setItem(tag(file.id), '1');
                refresh((i) => i + 1);
              }}
            />
          ) : (
            <p>
              {ko
                ? '파일이 변경됐어요. 목록에서 다시 선택하세요.'
                : 'File changed. Select a version from the list.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
