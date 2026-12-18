import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuCheck } from 'react-icons/lu';
import { flushRosterNow, useStore, type Agent } from '@/store/store';
import {
  AGENT_PROVIDER_PRESETS,
  buildSpawnCommand,
  inferAgentProvider,
  modelsForProvider,
  providerPreset,
  type AgentProvider,
} from '@/store/config';
import { CharacterPicker } from './CharacterPicker';
import { SpritePortrait } from './SpritePortrait';

const accents = ['coral', 'mint', 'sky', 'lemon', 'lilac', 'peach'] as const;
type Profile = Pick<Agent, 'name' | 'character' | 'accent' | 'model'> & { provider: AgentProvider };

// Keep unsaved changes when switching tabs without mounting all the portraits offscreen.
export function TeammateProfile({ agent, active }: { agent: Agent; active: boolean }) {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const developer = useStore((s) => s.developerMode);
  const [draft, setDraft] = useState<Partial<Profile>>({});
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  if (!active) return null;

  const currentProvider = inferAgentProvider(agent.command, agent.provider);
  const { name, character, accent, provider, model } = { ...agent, provider: currentProvider, ...draft };
  const engineChanged = provider !== currentProvider || model !== agent.model;
  const changed =
    name.trim() !== agent.name || accent !== agent.accent || character !== agent.character || engineChanged;
  const saving = status === 'saving';
  const models = modelsForProvider(provider);
  const update = (patch: Partial<Profile>) => {
    setDraft({ ...draft, ...patch });
    setStatus('idle');
  };
  const save = async () => {
    setStatus('saving');
    try {
      const store = useStore.getState();
      if (name.trim() !== agent.name) {
        const renamed = await store.renameAgent(agent.id, name.trim());
        if (!renamed.ok) throw Error(renamed.error);
      }
      const patch: Partial<Agent> = { character, accent };
      if (engineChanged) {
        const config = agent.isGod
          ? await window.cth.updateConfig({ godProvider: provider, godModel: model })
          : await window.cth.getConfig();
        Object.assign(patch, { provider, model, command: buildSpawnCommand(config, model, provider) });
      }
      store.updateAgent(agent.id, patch);
      if (!(await flushRosterNow())) throw Error('Roster write failed');
      setDraft({});
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  };
  return (
    <div className="member-settings member-profile">
      <fieldset className="member-fields" disabled={saving}>
        <div className="member-name">
          <SpritePortrait character={character} scale={2} />
          <label>
            {ko ? '이름' : 'Name'}
            <input value={name} onChange={(e) => update({ name: e.target.value })} />
          </label>
        </div>
        <div className="member-engine">
          <label>
            {ko ? '서비스' : 'Provider'}
            <select
              value={provider}
              onChange={(e) => {
                const next = e.target.value as AgentProvider;
                update({ provider: next, model: next === currentProvider ? agent.model : undefined });
              }}
            >
              {AGENT_PROVIDER_PRESETS.filter(
                (p) => developer || p.id === currentProvider || ['claude', 'codex'].includes(p.id),
              ).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {providerPreset(provider).supportsModel && (
            <label>
              {ko ? '모델' : 'Model'}
              <select value={model ?? ''} onChange={(e) => update({ model: e.target.value || undefined })}>
                <option value="">{ko ? '기본 모델' : 'Default model'}</option>
                {model && !models.some((m) => m.id === model) && <option value={model}>{model}</option>}
                {models.map(
                  (m) =>
                    m.id && (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ),
                )}
              </select>
            </label>
          )}
        </div>
        <div className="member-accent" role="group" aria-label={ko ? '색상' : 'Color'}>
          <strong>{ko ? '색상' : 'Color'}</strong>
          {accents.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              aria-pressed={accent === color}
              style={{ background: 'var(--cth-' + color + ')' }}
              onClick={() => update({ accent: color })}
            >
              {accent === color && <LuCheck />}
            </button>
          ))}
        </div>
        <strong>{ko ? '캐릭터' : 'Character'}</strong>
        <CharacterPicker
          value={character}
          accent={accent}
          scale={1.5}
          showAllPresets
          onPick={(value) => update({ character: value })}
        />
      </fieldset>
      <div className="member-actions">
        <small role={status === 'error' ? 'alert' : 'status'}>
          {status === 'error'
            ? ko
              ? '저장을 완료하지 못했어요. 다시 시도해 주세요.'
              : 'Could not finish saving. Please retry.'
            : status === 'saved'
              ? ko
                ? '저장됨'
                : 'Saved'
              : ko
                ? '서비스와 모델 변경은 팀원을 재시작하면 적용돼요.'
                : 'Provider and model changes take effect on restart.'}
        </small>
        <div>
          <button
            disabled={saving || (!changed && status !== 'error')}
            onClick={() => {
              setDraft({});
              setStatus('idle');
            }}
          >
            {ko ? '변경 취소' : 'Discard'}
          </button>
          <button
            className="studio-action"
            disabled={saving || !name.trim() || (!changed && status !== 'error')}
            onClick={save}
          >
            {ko ? '저장' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
