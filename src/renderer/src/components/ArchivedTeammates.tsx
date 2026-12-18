import { useTranslation } from 'react-i18next';
import { LuArchive, LuChevronRight, LuRotateCcw, LuX } from 'react-icons/lu';
import { useReopenAgent } from '@/hooks/useReopenAgent';
import { useRtl } from '@/i18n/useDirection';
import { useStore } from '@/store/store';
import { chatName } from './chatNames';

/** Archived people retain their sessions and authorship, but cannot receive work. */
export function ArchivedTeammates() {
  const { t, i18n } = useTranslation();
  const rtl = useRtl();
  const ko = i18n.language.startsWith('ko');
  const archived = useStore((s) => s.archivedAgents);
  const developer = useStore((s) => s.developerMode);
  const forget = useStore((s) => s.removeArchivedAgent);
  const { reopen, reopening, errors } = useReopenAgent();
  if (!archived.length) return null;

  return (
    <details className="office-archive">
      <summary>
        <LuArchive />
        {ko ? '보관된 팀원' : 'Archived teammates'} <span>{archived.length}</span>
        <LuChevronRight />
      </summary>
      {archived.map((agent) => (
        <div key={agent.id}>
          <div className="office-archived-row">
            <span className="office-initial">{Array.from(agent.name)[0]?.toUpperCase()}</span>
            <div>
              <strong dir={rtl ? 'auto' : undefined}>{chatName(agent, ko)}</strong>
              {developer && <small>{agent.cwd}</small>}
            </div>
            {!agent.isGod && (
              <button
                disabled={reopening !== null}
                aria-label={ko ? agent.name + ' 복귀' : 'Restore ' + agent.name}
                title={t('commandCenter.reopenTitle')}
                onClick={() => void reopen(agent)}
              >
                <LuRotateCcw />
                {reopening === agent.id ? (ko ? '복귀 중…' : 'Restoring…') : ko ? '복귀' : 'Restore'}
              </button>
            )}
            <button
              disabled={reopening !== null}
              aria-label={ko ? agent.name + ' 목록에서 제거' : 'Forget ' + agent.name}
              title={ko ? '목록에서 제거' : 'Remove from list'}
              onClick={() => {
                const prompt = ko
                  ? agent.name + ' 팀원을 보관 목록에서 제거할까요? 여기서 다시 복귀시킬 수 없어요.'
                  : 'Remove ' +
                    agent.name +
                    ' from the archive? You will no longer be able to restore them here.';
                if (window.confirm(prompt)) forget(agent.id);
              }}
            >
              <LuX />
            </button>
          </div>
          {errors[agent.id] && <p role="alert">{errors[agent.id]}</p>}
        </div>
      ))}
    </details>
  );
}
