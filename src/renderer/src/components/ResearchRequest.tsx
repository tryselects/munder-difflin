import { useState } from 'react';
import { channelBrief, channelUrl, referenceBrief } from '@shared/officeOutputs';

export function ResearchRequest({ ko, leader }: { ko: boolean; leader: string }) {
  const [value, setValue] = useState('');
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState('');
  const url = channelUrl(value);
  async function send() {
    if (!url || sending) return;
    setSending(true);
    setStatus('');
    try {
      const skills = await window.cth.skillsLocal();
      const skill = skills.find((s) => s.name === 'channel-research' && s.scope === 'bundled');
      if (!skill) throw Error(ko ? '채널 분석 스킬을 찾지 못했어요.' : 'Channel research skill unavailable.');
      const result = await window.cth.hiveSend(
        {
          to: 'god',
          act: 'request',
          subject: ko ? '채널 분석' : 'Channel research',
          body: channelBrief(url, ko, skill.path),
        },
        'human',
      );
      if (!result.ok) throw Error(result.error);
      setValue('');
      setStatus(
        ko
          ? leader + '에게 전달했어요. 채팅에서 진행 상황을 확인하세요.'
          : 'Sent to ' + leader + '. Follow progress in Chat.',
      );
    } catch (error) {
      setStatus((ko ? '전달 실패 · ' : 'Failed · ') + String(error));
    } finally {
      setSending(false);
    }
  }
  return (
    <details className="studio-research">
      <summary>
        {ko ? '채널 분석' : 'Channel research'} <small>YouTube Shorts</small>
      </summary>
      <p>
        {ko
          ? '최신 100편의 제목·조회수·게시일·길이를 비교해요. PD가 고른 인기작 1~3편만 정밀 분석하고 결과물에 저장해요.'
          : 'Compare metadata for 100 recent Shorts. Analyze only 1–3 top picks from the PD. See Outputs for evidence.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input
          type="url"
          required
          aria-label={ko ? '채널 URL' : 'Channel URL'}
          placeholder="https://www.youtube.com/@channel"
          value={value}
          disabled={sending}
          onChange={(e) => {
            setStatus('');
            setValue(e.target.value);
          }}
        />
        <button disabled={!url || sending}>{ko ? '분석 요청' : 'Request analysis'}</button>
      </form>
      {value && !url && <p>{ko ? '유튜브 채널 주소를 입력하세요.' : 'Enter a YouTube channel URL.'}</p>}
      {status && <p role="status">{status}</p>}
    </details>
  );
}

export function ReferenceRequest({
  ko,
  run,
  id,
  name,
}: {
  ko: boolean;
  run: string;
  id?: string;
  name?: string;
}) {
  const [source, setSource] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function request() {
    if (!source.trim() || busy) return;
    setBusy(true);
    setStatus('');
    try {
      const skills = await window.cth.skillsLocal();
      const skill = skills.find((s) => s.name === 'channel-research' && s.scope === 'bundled');
      if (!skill) throw Error(ko ? '채널 분석 스킬을 찾지 못했어요.' : 'Channel research skill unavailable.');
      const pick = id ? name || id : ko ? 'PD가 선정' : 'PD selects';
      const body =
        (ko
          ? '채널 분석을 적용해 쇼츠 한 편을 만들어 줘.\n분석 프로젝트 · ' +
            run +
            '\n레퍼런스 · ' +
            pick +
            '\n롱폼 · '
          : 'Create one Short using this channel analysis.\nResearch · ' +
            run +
            '\nReference · ' +
            pick +
            '\nSource · ') +
        source.trim() +
        referenceBrief(skill.path, run, id);
      const result = await window.cth.hiveSend(
        {
          to: 'god',
          act: 'request',
          subject: ko ? '레퍼런스 기반 쇼츠 제작' : 'Reference-based Short',
          body,
        },
        'human',
      );
      if (!result.ok) throw Error(result.error);
      setSource('');
      setStatus(
        ko
          ? 'PD에게 전달했어요. 채팅에서 진행 상황을 확인하세요.'
          : 'Sent to the PD. Follow progress in Chat.',
      );
    } catch (error) {
      setStatus((ko ? '전달 실패 · ' : 'Failed · ') + String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="studio-research studio-production">
      <summary>
        {ko ? '이 분석으로 쇼츠 만들기' : 'Create a Short from this analysis'} ·{' '}
        <small>{id ? name || id : ko ? 'PD가 레퍼런스 선정' : 'PD selects a reference'}</small>
      </summary>
      <p>
        {ko
          ? '편집자가 자막과 화면 구성을 재현하고, 매번 새 검수자가 원본 스타일과 비교해요. 연결된 AI 계정의 사용량이 발생해요.'
          : 'The editor matches captions and framing. A fresh reviewer compares each version. Uses your connected AI account.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void request();
        }}
      >
        <input
          aria-label={ko ? '롱폼 원본' : 'Long-form source'}
          placeholder={
            ko ? '영상 URL, 파일 경로 또는 이 채널 최신 롱폼' : 'Video URL, local path or latest upload'
          }
          disabled={busy}
          required
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setStatus('');
          }}
        />
        <button className="studio-action" disabled={!source.trim() || busy}>{ko ? '제작 요청' : 'Request edit'}</button>
      </form>
      {status && <p role="status">{status}</p>}
    </details>
  );
}
