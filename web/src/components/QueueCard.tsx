import type { ReactNode } from 'react';
import { ArrowRight } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';

export function terminalLabel(value: string | null) {
  return value === 'TOGO' ? 'Togo Terminal' : value || 'À préciser';
}
export function queueTime(value: string) {
  return Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString('fr-FR', { timeZone: 'UTC', dateStyle: 'short', timeStyle: 'short' })
    : 'Non renseignée';
}

export function QueueCard({
  row,
  action,
  children,
}: {
  row: { id: number; numeroConteneur?: string | null; numeroBL: string; terminalAffecte: string | null };
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside className="ops-panel queue-info" aria-live="polite">
      <h2>Fiche du conteneur</h2>
      <h3>{row.numeroConteneur || row.numeroBL}</h3>
      {action}
      <dl>
        <div>
          <dt>B/L</dt>
          <dd>{row.numeroBL}</dd>
        </div>
        <div>
          <dt>Terminal</dt>
          <dd>{terminalLabel(row.terminalAffecte)}</dd>
        </div>
        {children}
      </dl>
      <Link className="ops-button" to={`/conteneurs/${row.id}`}>
        Voir le parcours <ArrowRight size={16} />
      </Link>
    </aside>
  );
}

export function QueueReference({
  id,
  number,
  selected,
  onSelect,
}: {
  id: number;
  number: string;
  selected: boolean;
  onSelect: (id: number) => void;
}) {
  return (
    <>
      <button className="queue-ref" type="button" onClick={() => onSelect(id)} aria-pressed={selected}>
        {number}
      </button>
      <Link to={`/conteneurs/${id}`} className="queue-direct ops-mono">
        {number}
      </Link>
    </>
  );
}
