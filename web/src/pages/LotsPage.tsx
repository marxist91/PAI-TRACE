import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FileXls, Stack, WarningCircle } from '@phosphor-icons/react';
import { useAuth } from '../contexts/AuthContext';
import { lotService, type LotAction, type LotSummary, type OperationPeriod } from '../services/api';
import { OpsHeader, OpsPage, OpsPanel, OpsState } from '../components/OperationsUI';
import { queueTime, terminalLabel } from '../components/QueueCard';
import { operationPeriodLabel } from '../utils/operation-period';

const labels: Record<LotAction, string> = {
  SORTIE_TERMINAL: 'Sortie du terminal',
  ENTREE_PIA: 'Entrée PIA',
  SORTIE_PIA: 'Sortie PIA',
};
function origins(lot: LotSummary) {
  const unknown = lot.count - lot.lct - lot.togo;
  return [
    lot.lct && 'LCT : ' + lot.lct,
    lot.togo && 'Togo Terminal : ' + lot.togo,
    unknown && 'À préciser : ' + unknown,
  ]
    .filter(Boolean)
    .join(' · ');
}

function Excel({ id }: { id: number }) {
  const save = useMutation({ mutationFn: lotService.download });
  return (
    <div>
      <button
        type="button"
        className="ops-button ops-button-primary"
        disabled={save.isPending}
        aria-label={'Exporter le lot ' + id + ' en Excel'}
        onClick={() => save.mutate(id)}
      >
        <FileXls size={18} />
        {save.isPending ? 'Export…' : 'Excel'}
      </button>
      {save.isError && <small role="alert">Export impossible. Réessayez.</small>}
    </div>
  );
}

function Detail({ id }: { id: number }) {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['operations', 'lot', user?.id, user?.role, id],
    queryFn: () => lotService.detail(id),
    retry: false,
  });
  const lot = query.data?.data.lot;
  return (
    <OpsPage>
      <OpsHeader
        title={'Lot n° ' + id}
        subtitle={
          lot ? labels[lot.action] + ' · ' + queueTime(lot.date) + ' (Lomé / UTC)' : 'Opérations groupées'
        }
        actions={
          <>
            <Link className="ops-button" to={{ pathname: '/lots', search: params.toString() }}>
              <ArrowLeft size={16} />
              Tous les lots
            </Link>
            {lot && <Excel key={id} id={id} />}
          </>
        }
      />
      {query.isLoading ? (
        <OpsState icon={Stack} title="Chargement du lot" />
      ) : !lot || query.isError ? (
        <OpsState icon={WarningCircle} title="Lot indisponible" tone="danger" />
      ) : (
        <OpsPanel
          title={lot.lignes.length + ' conteneur' + (lot.lignes.length > 1 ? 's' : '')}
          subtitle={'Enregistré par ' + lot.agent + ' le ' + queueTime(lot.createdAt) + ' (UTC)'}
        >
          {lot.reconstitue && (
            <p className="manifest-count-note">
              Lot reconstitué à partir des mouvements. Les références sont celles disponibles lors de la
              reprise.
            </p>
          )}
          {lot.notes && <p className="manifest-count-note">Notes : {lot.notes}</p>}
          <div className="ops-table-wrap">
            <table className="ops-table queue-list">
              <thead>
                <tr>
                  <th>Conteneur</th>
                  <th>B/L</th>
                  <th>ATP</th>
                  <th>Terminal d’origine</th>
                  <th>Destination</th>
                </tr>
              </thead>
              <tbody>
                {lot.lignes.map((row) => (
                  <tr key={row.conteneurId}>
                    <td className="ops-mono">{row.numeroConteneur || 'Non renseigné'}</td>
                    <td data-label="B/L">{row.numeroBL}</td>
                    <td data-label="ATP">{row.atp || 'Non renseigné'}</td>
                    <td data-label="Terminal">{terminalLabel(row.terminalAffecte ?? null)}</td>
                    <td data-label="Destination">{row.paysDestination || 'À confirmer'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </OpsPanel>
      )}
    </OpsPage>
  );
}

function History() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [term, setTerm] = useState(params.get('search') || '');
  const action = params.get('action') as LotAction | null;
  const periode = params.get('periode') as OperationPeriod | null;
  const date = params.get('date') || new Date().toISOString().slice(0, 10);
  const page = Number(params.get('page')) || 1;
  const filters = {
    page,
    action: action || undefined,
    periode: periode || undefined,
    date: periode ? date : undefined,
    search: params.get('search') || undefined,
  };
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === 'periode' && value) next.set('date', date);
    setParams(next, { replace: true });
  };
  const query = useQuery({
    queryKey: ['operations', 'lots', user?.id, user?.role, filters],
    queryFn: () => lotService.list(filters),
    refetchInterval: 60000,
  });
  const data = query.data?.data;
  const pages = data ? Math.ceil(data.total / data.pageSize) : 0;
  const terminal = user?.role === 'CONTROLEUR_LCT' || user?.role === 'CONTROLEUR_TOGO';
  return (
    <OpsPage>
      <OpsHeader
        title="Historique des opérations groupées"
        subtitle="Retrouvez un lot par date d’opération. La recherche et les filtres conservent tous les conteneurs du lot."
      />
      <form
        className="lot-filters"
        onSubmit={(e) => {
          e.preventDefault();
          change('search', term.trim());
        }}
      >
        <label className="ops-field">
          Recherche
          <input
            type="search"
            maxLength={100}
            className="ops-input"
            placeholder="Lot, agent, conteneur, B/L, ATP ou pays"
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              if (!e.target.value) change('search', '');
            }}
          />
        </label>
        {!terminal && (
          <label className="ops-field">
            Opération
            <select
              className="ops-select"
              value={action || ''}
              onChange={(e) => change('action', e.target.value)}
            >
              <option value="">Toutes les opérations</option>
              {Object.entries(labels)
                .filter(([key]) => user?.role !== 'AGENT_PIA' || key !== 'SORTIE_TERMINAL')
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label className="ops-field">
          Période
          <select
            className="ops-select"
            value={periode || ''}
            onChange={(e) => change('periode', e.target.value)}
          >
            <option value="">Toutes les dates</option>
            <option value="jour">Jour</option>
            <option value="semaine">Semaine</option>
            <option value="mois">Mois</option>
          </select>
        </label>
        {periode && (
          <label className="ops-field">
            Date de référence
            <input
              type="date"
              className="ops-input"
              value={date}
              onChange={(e) => {
                if (e.target.value) change('date', e.target.value);
              }}
            />
          </label>
        )}
        <button className="ops-button ops-button-primary" type="submit">
          Rechercher
        </button>
        <button
          className="ops-button"
          type="button"
          onClick={() => {
            setTerm('');
            setParams({}, { replace: true });
          }}
        >
          Réinitialiser
        </button>
      </form>
      <OpsPanel
        title={data ? data.total + ' lot' + (data.total > 1 ? 's' : '') : 'Lots traités'}
        subtitle={periode ? operationPeriodLabel(periode, date) : 'Toutes les dates · Lomé / UTC'}
      >
        {query.isLoading ? (
          <OpsState icon={Stack} title="Chargement des lots" />
        ) : !data || query.isError ? (
          <OpsState
            icon={WarningCircle}
            title="Historique indisponible"
            tone="danger"
            description="Vérifiez les filtres ou réessayez."
          />
        ) : !data.lots.length ? (
          <OpsState
            icon={Stack}
            title="Aucun lot trouvé"
            description="Vérifiez vos filtres ou enregistrez une opération groupée."
          />
        ) : (
          <div className="ops-table-wrap">
            <table className="ops-table queue-list">
              <thead>
                <tr>
                  <th>Lot / Opération</th>
                  <th>Date (UTC)</th>
                  <th>Agent</th>
                  <th>Conteneurs</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.lots.map((lot) => (
                  <tr key={lot.id}>
                    <td>
                      <strong>
                        N° {lot.id} · {labels[lot.action]}
                      </strong>
                      {lot.destination && <small>{lot.destination}</small>}
                      {lot.reconstitue && <small>Lot reconstitué</small>}
                    </td>
                    <td data-label="Date (UTC)">{queueTime(lot.date)}</td>
                    <td data-label="Agent">{lot.agent}</td>
                    <td data-label="Conteneurs">
                      <strong>{lot.count}</strong>
                      <small>{origins(lot)}</small>
                    </td>
                    <td>
                      <div className="ops-inline-actions">
                        <Link
                          className="ops-button"
                          aria-label={'Voir le lot ' + lot.id}
                          to={{ pathname: '/lots/' + lot.id, search: params.toString() }}
                        >
                          Détail
                        </Link>
                        <Excel id={lot.id} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(pages > 1 || page > 1) && (
          <div className="lot-filters">
            <button
              className="ops-button"
              disabled={page <= 1}
              onClick={() => change('page', String(page - 1))}
            >
              Précédent
            </button>
            <span>
              Page {page} sur {pages}
            </span>
            <button
              className="ops-button"
              disabled={page >= pages}
              onClick={() => change('page', String(page + 1))}
            >
              Suivant
            </button>
          </div>
        )}
      </OpsPanel>
    </OpsPage>
  );
}

export default function LotsPage() {
  const { id } = useParams();
  return id ? <Detail id={Number(id)} /> : <History />;
}
