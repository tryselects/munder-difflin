import { useState } from 'react';
import { channelBrief, channelUrl } from '@shared/officeOutputs';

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
