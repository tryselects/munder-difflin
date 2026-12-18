import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuArrowLeft, LuArrowRight, LuCheck, LuFolderOpen, LuRefreshCw, LuVideo } from 'react-icons/lu';
import { hasSavedLanguage, setLanguage } from '@/i18n';
import {
  firstDispatch,
  setupTerminal,
  shortsTeam,
  sourceKind,
  type AccountStatus,
} from '@shared/shortsOffice';
import type { LoginPrompt } from '@shared/cliLogin';
import type { StudioProvider } from '@shared/studio';
import type { EngineLimits } from '@shared/usageLimits';
import { ProviderLogo } from './ProviderLogo';
import { saveDispatch } from '../store/studioDrafts';
import './shortsOnboarding.css';

function Example({ ko }: { ko: boolean }) {
  const cues = ko
    ? [
        ['00:00', '긴 인터뷰에서 딱 한 장면만 고른다면?'],
        ['00:04', '가장 먼저 사람들의 표정이 바뀌는 순간을 찾아요.'],
        ['00:12', '그 직전 질문을 붙이면 짧은 이야기가 되죠.'],
      ]
    : [
        ['00:00', 'One moment from an hour-long interview?'],
        ['00:04', 'Look for the moment their expression changes.'],
        ['00:12', 'Add the question that came just before it.'],
      ];
  const [selected, setSelected] = useState(0);
  return (
    <div className="so-example">
      <div className="so-frame">
        <b>9:16</b>
        <strong>{ko ? '인터뷰에서 한 장면 고르는 법' : 'Picking an interview highlight'}</strong>
        <p>{cues[selected][1]}</p>
        <time>{cues[selected][0]} / 00:20</time>
      </div>
      <div>
        <h2>{ko ? '결과물 예시' : 'Sample output'}</h2>
        <p>
          {ko
            ? '영상과 함께 자막을 확인하고, 원하는 대사에 수정 의견을 남겨요.'
            : 'Review the video and captions together. Attach feedback to a line.'}
        </p>
        {cues.map(([time, line], i) => (
          <button key={time} aria-pressed={i === selected} onClick={() => setSelected(i)}>
            <time>{time}</time>
            {line}
          </button>
        ))}
        <small>
          {ko
            ? '자막 선택 예시예요. AI 사용량이 발생하지 않아요.'
            : 'Interactive caption example. No AI usage.'}
        </small>
      </div>
    </div>
  );
}

export function ShortsOnboarding({ onAdvanced }: { onAdvanced: () => void }) {
  const { i18n } = useTranslation();
  const ko = i18n.language.startsWith('ko');
  const l = (k: string, e: string) => (ko ? k : e);
  const [step, setStep] = useState(0);
  const [example, setExample] = useState(false);
  const [provider, setProvider] = useState<StudioProvider>('codex');
  const [status, setStatus] = useState<AccountStatus>();
  const [probe, retry] = useState(0);
  const [limits, setLimits] = useState<EngineLimits>();
  const [connection, setConnection] = useState<'login' | 'install'>();
  const [prompt, setPrompt] = useState<LoginPrompt>();
  const [home, setHome] = useState('');
  const [source, setSource] = useState('');
  const [autoMode, setAutoMode] = useState(false);
  const [telemetry, setTelemetry] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const stages = [l('팀 만들기', 'Your team'), l('AI 계정 연결', 'AI account'), l('원본 추가', 'Source')];
  const label = provider === 'codex' ? 'ChatGPT · Codex' : 'Claude';
  const kind = sourceKind(source);
  const unlocked = !busy && !connection;
  const allowed = step === 0 || (step === 1 ? status?.state === 'signed-in' : !!(home && kind && consent));

  useEffect(() => {
    if (!hasSavedLanguage()) setLanguage(navigator.language.startsWith('ko') ? 'ko' : 'en');
    void window.cth.shortsDestination().then(setHome, () => setHome(''));
  }, []);
  useEffect(() => {
    setConsent(false);
    heading.current?.focus();
    if (step !== 1) return;
    let live = true;
    setStatus(undefined);
    setLimits(undefined);
    void window.cth.shortsAccount(provider).then(
      (next) => {
        if (!live) return;
        setStatus(next);
        // The terminal can close before the browser sign-in callback finishes.
        // The current account probe takes precedence over that earlier exit.
        if (next.state === 'signed-in') setError('');
      },
      () => {
        if (live) setStatus({ state: 'unknown' });
      },
    );
    void window.cth
      .usageLimits({ fresh: false })
      .then((info) => {
        if (live) setLimits(info.engines.find((engine) => engine.engine === provider));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [step, provider, probe]);

  useEffect(() => {
    const stopLogin = window.cth.onPtyLogin(setupTerminal, (event) => {
      setPrompt('prompt' in event ? event.prompt : undefined);
    });
    const stopExit = window.cth.onPtyExit(setupTerminal, ({ exitCode }) => {
      setPrompt(undefined);
      setConnection(undefined);
      if (exitCode !== 0)
        setError(
          l('연결을 완료하지 못했어요. 다시 확인해 주세요.', 'Setup did not finish. Please check again.'),
        );
      retry((n) => n + 1);
    });
    return () => {
      stopLogin();
      stopExit();
    };
  }, [ko]);
  async function connect() {
    const installer = status?.state === 'missing' ? status.installer.command : undefined;
    setError('');
    setConnection(installer ? 'install' : 'login');
    try {
      const result = await window.cth.connectShortsAccount(provider, installer || undefined);
      if (result === 'ready') {
        setConnection(undefined);
        retry((n) => n + 1);
      }
    } catch {
      setConnection(undefined);
      setError(
        l('계정 연결을 시작할 수 없어요. 다시 확인해 주세요.', 'Could not start setup. Please check again.'),
      );
    }
  }
  async function changeFolder() {
    const picked = await window.cth.chooseFolder();
    if (picked.ok) {
      try {
        setHome(await window.cth.shortsDestination(picked.path));
        setConsent(false);
        setError('');
      } catch {
        setError(l('다른 폴더를 골라 주세요.', 'Choose a different folder.'));
      }
    }
  }
  async function next() {
    if (!unlocked || !allowed) return;
    setError('');
    if (step < 2) {
      setExample(false);
      setStep(step + 1);
      return;
    }
    setBusy(true);
    try {
      const path = source.trim();
      if (kind === 'file' && !(await window.cth.statAbs(path)).isFile) {
        setError(
          l('원본 파일을 찾지 못했어요. 다시 선택해 주세요.', 'Source file not found. Choose it again.'),
        );
        return;
      }
      const opened = await window.cth.createShortsOffice({
        home,
        consent,
        provider,
        autoMode,
        telemetry,
        ko,
        source: path,
      });
      saveDispatch(opened, { text: firstDispatch(path, ko), to: '', deliver: true });
      sessionStorage.setItem('studio.firstDispatch', opened);
      localStorage.setItem('cth.skipHivePickerOnce', '1');
      // Read the native roster with exactly the same restoration path as a restart.
      window.location.reload();
    } catch (e) {
      if (String(e).includes('ACCOUNT_REQUIRED')) {
        setStep(1);
        setError(l('로그인 상태를 다시 확인해 주세요.', 'Check the account connection again.'));
      } else {
        setError(
          l(
            '원본과 저장 위치를 확인하고 다시 시도해 주세요.',
            'Check your source and destination and retry.',
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="so-page">
      <section className="so-panel">
        <header>
          <strong className="office-brand">
            <span aria-hidden />
            Shorts Studio
          </strong>
          <span>{example ? l('결과물 예시', 'Example') : stages[step] + '　' + (step + 1) + ' / 3'}</span>
        </header>
        <div className="so-body">
          {example ? (
            <Example ko={ko} />
          ) : (
            <>
              <h1 ref={heading} tabIndex={-1}>
                {
                  [
                    l('첫 쇼츠를 만들 팀을 고르세요', 'Choose your Shorts team'),
                    l('팀이 사용할 계정을 연결하세요', 'Connect an account for your team'),
                    l('어떤 영상으로 시작할까요?', 'What should the team edit?'),
                  ][step]
                }
              </h1>
              {step === 0 && (
                <>
                  <p>
                    {l(
                      '팀장이 맡을 일을 나누고, 편집한 영상은 직접 확인할 수 있습니다.',
                      'Your lead delegates the work. You review the finished cut.',
                    )}
                  </p>
                  <section className="so-preset">
                    <div>
                      <strong>{l('쇼츠 편집팀　4명', 'Shorts team · 4 people')}</strong>
                      <span>
                        <LuCheck />
                        {l('기본 팀', 'Default')}
                      </span>
                    </div>
                    <ul>
                      {shortsTeam(ko).map((m) => (
                        <li key={m.id}>
                          <b>{m.title}</b> · {m.job}
                        </li>
                      ))}
                    </ul>
                  </section>
                  <div className="so-row">
                    <b>2</b>
                    <div>
                      <strong>{stages[1]}</strong>
                      <small>{l('로그인 상태와 사용 한도 확인', 'Check sign-in and usage limits')}</small>
                    </div>
                  </div>
                  <div className="so-row">
                    <b>3</b>
                    <div>
                      <strong>{l('원본 또는 채널 추가', 'Add a video or channel')}</strong>
                      <small>
                        {l(
                          '작업을 요청하기 전 담당자와 저장 위치 확인',
                          'Check your team and save location before requesting work',
                        )}
                      </small>
                    </div>
                  </div>
                </>
              )}
              {step === 1 && (
                <>
                  <p>
                    {l(
                      '이 컴퓨터에서 사용하는 계정의 로그인 상태를 확인해요.',
                      'Check the account you use on this computer.',
                    )}
                  </p>
                  <div className="so-accounts">
                    {(['codex', 'claude'] as const).map((p) => (
                      <button
                        key={p}
                        disabled={!unlocked}
                        aria-pressed={p === provider}
                        onClick={() => {
                          if (p === provider) return;
                          setProvider(p);
                          setError('');
                          setStatus(undefined);
                        }}
                      >
                        <ProviderLogo provider={p} size={22} />
                        {p === 'codex' ? 'ChatGPT · Codex' : 'Claude'} {p === provider && <LuCheck />}
                      </button>
                    ))}
                  </div>
                  <div className="so-status" aria-live="polite">
                    <div>
                      <strong>
                        {connection
                          ? connection === 'install'
                            ? l('설치하고 있어요…', 'Installing…')
                            : l('브라우저에서 로그인을 마쳐 주세요.', 'Finish signing in in your browser.')
                          : !status
                            ? l('계정 확인 중…', 'Checking…')
                            : {
                                'signed-in': l('로그인됨', 'Signed in'),
                                'signed-out': l('로그인이 필요해요', 'Sign in to continue'),
                                unknown: l('로그인을 확인할 수 없어요', 'Could not verify sign-in'),
                                missing: l('계정 연결 도구가 필요해요', 'Install the account connector'),
                              }[status.state]}
                      </strong>
                      {!connection && (
                        <button
                          disabled={!status}
                          onClick={() => {
                            retry((n) => n + 1);
                            setError('');
                          }}
                        >
                          <LuRefreshCw />
                          {l('다시 확인', 'Recheck')}
                        </button>
                      )}
                    </div>
                    {status?.state === 'signed-in' && (
                      <small>
                        {limits?.apiKey
                          ? l(
                              'API 키 사용으로 표시됩니다. 별도 요금이 발생할 수 있어요.',
                              'An API key was reported. Separate charges may apply.',
                            )
                          : limits?.windows.length
                            ? [
                                limits.plan,
                                ...limits.windows.map(
                                  (w) =>
                                    (w.kind === '5h'
                                      ? l('5시간', '5 hours')
                                      : w.kind === 'weekly'
                                        ? l('주간', 'Weekly')
                                        : w.name || l('한도', 'Limit')) +
                                    ' ' +
                                    Math.round(w.usedPercent) +
                                    l('% 사용', '% used'),
                                ),
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : l(
                                '이 계정의 사용 한도 정보는 아직 없어요.',
                                'No usage reading available for this account yet.',
                              )}
                      </small>
                    )}
                    {status?.state === 'missing' && (
                      <>
                        <p>
                          {l('이 컴퓨터에', 'Install')} {status.installer.label}{' '}
                          {l('도구를 설치한 후 로그인하세요.', 'on this computer, then sign in.')}
                        </p>
                        {status.installer.command ? (
                          <details>
                            <summary>{l('설치 방법 확인', 'Installation details')}</summary>
                            <code>{status.installer.command}</code>
                          </details>
                        ) : (
                          status.installer.docsUrl && (
                            <button onClick={() => void window.cth.openExternal(status.installer.docsUrl!)}>
                              {l('설치 안내 열기', 'Installation guide')}
                            </button>
                          )
                        )}
                      </>
                    )}
                    {connection ? (
                      <div>
                        {prompt?.trusted && prompt.url && (
                          <button onClick={() => void window.cth.loginAct(setupTerminal, 'open-link')}>
                            {l('로그인 페이지 열기', 'Open login page')}
                          </button>
                        )}
                        {prompt?.code && <code>{prompt.code}</code>}
                        {prompt?.kind === 'paste-code' && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const field = e.currentTarget.elements.namedItem('code') as HTMLInputElement;
                              void window.cth.loginAct(setupTerminal, 'paste', field.value);
                              field.value = '';
                            }}
                          >
                            <input
                              name="code"
                              aria-label={l('인증 코드', 'Sign-in code')}
                              autoComplete="off"
                              required
                            />
                            <button>{l('확인', 'Continue')}</button>
                          </form>
                        )}
                        <button onClick={() => void window.cth.killPty(setupTerminal)}>
                          {l('취소', 'Cancel')}
                        </button>
                      </div>
                    ) : (
                      status &&
                      status.state !== 'signed-in' &&
                      (status.state !== 'missing' || status.installer.command) && (
                        <button className="so-next" onClick={connect}>
                          {status.state === 'missing' ? l('설치하기', 'Install') : l('로그인', 'Sign in')}
                        </button>
                      )
                    )}
                  </div>
                  <p>
                    {l(
                      '팀을 만들면 팀장이 실행되고 선택한 계정의 사용량이 발생할 수 있어요. 영상 제작 요청은 초안을 확인한 뒤 직접 보내세요.',
                      'Starting the lead can use your account allowance. You can review the production request before sending it.',
                    )}
                  </p>
                </>
              )}
              {step === 2 && (
                <>
                  <p>
                    {l(
                      '원본 파일, 영상 링크 또는 YouTube 채널 주소를 추가하세요.',
                      'Choose a local video, paste a video link or enter a YouTube channel.',
                    )}
                  </p>
                  <div className="so-source">
                    <input
                      aria-label={l('원본 또는 채널', 'Video or channel')}
                      placeholder={l('영상 링크 또는 채널 주소', 'Video or channel URL')}
                      value={source}
                      disabled={busy}
                      onChange={(e) => {
                        setSource(e.target.value);
                        setConsent(false);
                        setError('');
                      }}
                    />
                    <input
                      ref={input}
                      type="file"
                      hidden
                      accept="video/*,.mkv,.mxf,.mts"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setSource(window.cth.pathForFile(file));
                          setConsent(false);
                          setError('');
                        }
                        e.target.value = '';
                      }}
                    />
                    <button disabled={busy} onClick={() => input.current?.click()}>
                      <LuVideo />
                      {l('파일 선택', 'Choose file')}
                    </button>
                  </div>
                  {source && !kind && (
                    <small>
                      {l(
                        '영상 파일이나 https 링크를 입력해 주세요.',
                        'Choose a video or enter an https link.',
                      )}
                    </small>
                  )}
                  {kind === 'channel' && (
                    <small>
                      {l(
                        '최신 쇼츠 100개를 비교하고, 참고작 1~3편과 최신 롱폼으로 한 편을 기획합니다.',
                        'Compare 100 Shorts, study 1–3 references and use the latest long-form upload.',
                      )}
                    </small>
                  )}
                  <dl>
                    <dt>{l('담당자', 'Team')}</dt>
                    <dd>
                      {shortsTeam(ko)
                        .map((m) => m.name + ' · ' + m.title)
                        .join('　')}
                    </dd>
                    <dt>{l('사용 계정', 'Account')}</dt>
                    <dd>{label}</dd>
                    <dt>{l('결과물', 'Outputs')}</dt>
                    <dd>
                      {home && home + '/outputs'}{' '}
                      <button disabled={busy} onClick={changeFolder}>
                        <LuFolderOpen />
                        {l('변경', 'Change')}
                      </button>
                    </dd>
                  </dl>
                  <details>
                    <summary>{l('고급 설정', 'Advanced settings')}</summary>
                    <label>
                      <input
                        type="checkbox"
                        checked={autoMode}
                        disabled={busy}
                        onChange={(e) => {
                          setAutoMode(e.target.checked);
                          setConsent(false);
                        }}
                      />
                      {l('도구 사용 전 확인 생략', 'Skip tool confirmations')}
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={telemetry}
                        disabled={busy}
                        onChange={(e) => setTelemetry(e.target.checked)}
                      />
                      {l('익명 사용 통계 공유', 'Share anonymous usage data')}
                    </label>
                  </details>
                  <label className="so-consent">
                    <input
                      type="checkbox"
                      checked={consent}
                      disabled={busy}
                      onChange={(e) => setConsent(e.target.checked)}
                    />
                    <span>
                      {autoMode
                        ? l('도구를 자동으로 사용합니다.', 'Tools will run automatically.')
                        : l('도구 사용 전 확인합니다.', 'Tool confirmations are on.')}{' '}
                      {l(
                        '오피스 폴더 접근과 팀장 실행에 동의합니다. 이때부터 계정 사용량이 발생할 수 있어요.',
                        'Allow access to the office folder and start the lead. Your account allowance may be used from this point.',
                      )}
                    </span>
                  </label>
                  <small>
                    {l(
                      '채팅에서 초안을 확인한 후 팀장에게 보내세요.',
                      'Review your draft in Chat and send it to the team lead.',
                    )}
                  </small>
                </>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <footer>
          {example ? (
            <button onClick={() => setExample(false)}>
              <LuArrowLeft />
              {l('팀으로 돌아가기', 'Back to team')}
            </button>
          ) : step === 0 ? (
            <button onClick={() => setExample(true)}>{l('예시 결과 먼저 보기', 'Preview an example')}</button>
          ) : (
            <button
              disabled={!unlocked}
              onClick={() => {
                setStep(step - 1);
                setError('');
              }}
            >
              <LuArrowLeft />
              {l('이전', 'Back')}
            </button>
          )}
          <button className="so-next" disabled={!allowed || !unlocked} onClick={next}>
            {busy
              ? l('팀 만드는 중…', 'Creating team…')
              : step === 2
                ? l('팀 만들고 초안 보기', 'Create team and review draft')
                : l('다음', 'Next')}
            <LuArrowRight />
          </button>
        </footer>
      </section>
      {step === 0 && !example && (
        <button className="so-advanced" onClick={onAdvanced}>
          {l('기존 오피스 열기 · 고급 설정', 'Existing office or advanced setup')}
        </button>
      )}
    </main>
  );
}
