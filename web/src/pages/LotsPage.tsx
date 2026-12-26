import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  FileXls,
  Stack,
  WarningCircle,
  ArrowCircleDown,
  ArrowCircleUp,
  Clock,
} from '@phosphor-icons/react';
import { useAuth } from '../contexts/AuthContext';
import {
  lotService,
  type LotAction,
  type LotDetail,
  type LotSummary,
  type OperationPeriod,
  type LotProgress,
} from '../services/api';
import { OpsHeader, OpsPage, OpsPanel, OpsState, OpsMetricStrip } from '../components/OperationsUI';
import { OperationBatch, BatchCheckbox, type BatchRow } from '../components/OperationBatch';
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

type LineState = LotDetail['lignes'][number]['etat'];
type LineFilter = 'TOUS' | 'RESTANTS' | LineState;
const states: Record<LineState, string> = {
  EN_ROUTE: 'En route',
  EN_SEJOUR: 'En séjour',
  SORTI_PIA: 'Sorti de la PIA',
  A_VERIFIER: 'À vérifier',
};
function searchKey(value: string) {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
const percent = (p: LotProgress) => p.pourcentage.toLocaleString('fr-FR') + ' %';
function Progress({ value: p }: { value: LotProgress }) {
  return (
    <div className="lot-progress">
      <strong>
        {p.statut} · {percent(p)}
      </strong>
      <progress value={p.sorties} max={p.total} aria-label="Part du lot sortie de la PIA" />
      <small>
        {p.sorties} / {p.total} sortis · {p.restants} restants
      </small>
      {!!p.aVerifier && <small>{p.aVerifier} à vérifier</small>}
    </div>
  );
}
function Excel({ id, tracking = false }: { id: number; tracking?: boolean }) {
  const save = useMutation({ mutationFn: tracking ? lotService.tracking : lotService.download });
  return (
    <div>
      <button
        type="button"
        className={tracking ? 'ops-button' : 'ops-button ops-button-primary'}
        disabled={save.isPending}
        aria-label={(tracking ? 'Exporter le suivi du lot ' : 'Exporter le lot ') + id + ' en Excel'}
        onClick={() => save.mutate(id)}
      >
        <FileXls size={18} />
        {save.isPending ? 'Export…' : tracking ? 'Excel de suivi' : 'Excel du lot'}
      </button>
      {save.isError && <small role="alert">Export impossible. Réessayez.</small>}
    </div>
  );
}

function Detail({ id }: { id: number }) {
  const [params] = useSearchParams();
  const [situation, setSituation] = useState<LineFilter>('TOUS');
  const [search, setSearch] = useState('');
  const [checked, setChecked] = useState<BatchRow[]>([]);
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['operations', 'lot', user?.id, user?.role, id],
    queryFn: () => lotService.detail(id),
    refetchInterval: 30_000,
    retry: false,
  });
  const lot = query.data?.data.lot;
  const p = lot?.progression;
  const canExit = !!user && ['ADMIN', 'LOGISTICIEN', 'AGENT_PIA'].includes(user.role);
  const term = searchKey(search);
  const filtered = situation !== 'TOUS' || !!term;
  const visible = (lot?.lignes ?? []).filter((row) => {
    if (situation === 'RESTANTS') {
      if (row.etat !== 'EN_ROUTE' && row.etat !== 'EN_SEJOUR') return false;
    } else if (situation !== 'TOUS' && situation !== row.etat) return false;
    return !term || [
      row.numeroConteneur, row.actuel?.numeroConteneur, row.numeroBL, row.atp,
      terminalLabel(row.terminalAffecte ?? null), row.actuel?.paysDestination || 'À confirmer',
    ].some((value) => value && searchKey(value).includes(term));
  });
  const eligible = visible.flatMap((r) => (r.etat === 'EN_SEJOUR' && r.actuel ? [r.actuel] : []));
  function filterLines(next: LineFilter, text: string) {
    setChecked([]);
    setSituation(next);
    setSearch(text);
  }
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
            {lot && (
              <>
                <Excel id={id} />
                <Excel id={id} tracking />
              </>
            )}
          </>
        }
      />
      {query.isLoading ? (
        <OpsState icon={Stack} title="Chargement du lot" />
      ) : !lot || !p || query.isError ? (
        <OpsState icon={WarningCircle} title="Lot indisponible" tone="danger" />
      ) : (
        <>
          <OpsMetricStrip
            items={[
              {
                label: 'Entrées PIA',
                value: p.entrees,
                icon: ArrowCircleDown,
                caption: p.enRoute + ' en route',
              },
              {
                label: 'Sorties PIA',
                value: p.sorties,
                icon: ArrowCircleUp,
                caption: 'Sur ' + p.total + ' conteneurs',
              },
              { label: 'Restants', value: p.restants, icon: Clock, caption: p.enSejour + ' en séjour' },
              {
                label: 'Progression',
                value: percent(p),
                icon: Stack,
                caption: p.statut,
                tone: p.aVerifier ? 'danger' : p.sorties === p.total ? 'success' : 'warning',
              },
            ]}
          />
          <OpsPanel
            title={lot.lignes.length + ' conteneur' + (lot.lignes.length > 1 ? 's' : '')}
            subtitle={'Enregistré par ' + lot.agent + ' le ' + queueTime(lot.createdAt) + ' (UTC)'}
            action={
              <button
                type="button"
                className="ops-button"
                disabled={!filtered && !p.restants}
                onClick={() => filterLines(filtered ? 'TOUS' : 'RESTANTS', '')}
              >
                {filtered ? 'Voir tout le lot' : 'Voir les restants (' + p.restants + ')'}
              </button>
            }
          >
            <div className="lot-filters">
              <label className="ops-field">
                Rechercher dans ce lot
                <input
                  type="search"
                  className="ops-input"
                  placeholder="Conteneur, B/L, ATP, terminal ou pays"
                  value={search}
                  onChange={(e) => filterLines(situation, e.target.value)}
                />
              </label>
              <label className="ops-field">
                Situation actuelle
                <select
                  className="ops-select"
                  value={situation}
                  onChange={(e) => filterLines(e.target.value as LineFilter, search)}
                >
                  <option value="TOUS">Toutes les situations ({p.total})</option>
                  <option value="RESTANTS">Restants ({p.restants})</option>
                  <option value="EN_ROUTE">En route ({p.enRoute})</option>
                  <option value="EN_SEJOUR">En séjour ({p.enSejour})</option>
                  <option value="SORTI_PIA">Sortis de la PIA ({p.sorties})</option>
                  <option value="A_VERIFIER">À vérifier ({p.aVerifier})</option>
                </select>
              </label>
            </div>
            {p.aVerifier > 0 && (
              <p className="manifest-count-note">
                {p.aVerifier} référence(s) à vérifier : parcours introuvable ou incohérent. Hors sélection.
              </p>
            )}
            {filtered && (
              <p className="manifest-count-note" role="status">
                {visible.length ? 'Conteneurs affichés : ' + visible.length + ' sur ' + p.total : 'Aucun conteneur trouvé'}.
                {' '}Les indicateurs et les exports Excel couvrent tout le lot.
              </p>
            )}
            {lot.reconstitue && (
              <p className="manifest-count-note">
                Lot reconstitué à partir des mouvements. Les références sont celles disponibles lors de la
                reprise.
              </p>
            )}
            {lot.notes && <p className="manifest-count-note">Notes : {lot.notes}</p>}
            {canExit && (
              <OperationBatch
                fromLot={lot.id}
                filteredLot={!!term}
                action="SORTIE_PIA"
                rows={eligible}
                checked={checked}
                onChange={setChecked}
              />
            )}
            <div className="ops-table-wrap">
              <table className="ops-table queue-list">
                <thead>
                  <tr>
                    <th>Conteneur</th>
                    <th>B/L</th>
                    <th>ATP</th>
                    <th>Terminal d’origine</th>
                    <th>Destination actuelle</th>
                    <th>Situation actuelle</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.conteneurId}>
                      <td>
                        <div className="batch-reference">
                          {canExit && row.etat === 'EN_SEJOUR' && row.actuel && (
                            <BatchCheckbox
                              action="SORTIE_PIA"
                              row={row.actuel}
                              checked={checked}
                              onChange={setChecked}
                            />
                          )}
                          <strong className="ops-mono">{row.numeroConteneur || 'Non renseigné'}</strong>
                        </div>
                        {row.actuel && row.numeroConteneur !== row.actuel.numeroConteneur && (
                          <small>Actuel : {row.actuel.numeroConteneur || 'Non renseigné'}</small>
                        )}
                      </td>
                      <td data-label="B/L">{row.numeroBL}</td>
                      <td data-label="ATP">{row.atp || 'Non renseigné'}</td>
                      <td data-label="Terminal">{terminalLabel(row.terminalAffecte ?? null)}</td>
                      <td data-label="Destination">{row.actuel?.paysDestination || 'À confirmer'}</td>
                      <td data-label="Situation">
                        <strong>{states[row.etat]}</strong>
                        {row.actuel?.dateEntreePia && (
                          <small>Entrée : {queueTime(row.actuel.dateEntreePia)}</small>
                        )}
                        {row.actuel?.dateSortiePia && (
                          <small>Sortie : {queueTime(row.actuel.dateSortiePia)}</small>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </OpsPanel>
        </>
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
                  <th>Progression PIA</th>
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
                    <td data-label="Progression PIA">
                      <Progress value={lot.progression} />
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
                        <Excel id={lot.id} tracking />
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
  return id ? <Detail key={id} id={Number(id)} /> : <History />;
}
