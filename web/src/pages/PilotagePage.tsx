import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Anchor,
  ArrowCircleDown,
  ArrowCircleUp,
  Clock,
  FileArrowUp,
  ShippingContainer,
  CalendarBlank,
  ArrowUpRight,
  CaretRight,
  Truck,
} from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import {
  operationService,
  type OperationPeriod,
  type OperationStats,
  type CurrentPiaStock,
  type Conteneur,
} from '../services/api';
import { operationPeriodLabel, transferLabel } from '../utils/operation-period';
import { statusLabel } from '../components/StatusChip';

const dateTime = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'UTC',
  dateStyle: 'short',
  timeStyle: 'short',
});

function Metrics({ stats }: { stats: OperationStats }) {
  const items = [
    ['Attendus PIA', stats.attendus, ShippingContainer, 'Prévisions'],
    ['Vus à quai', stats.vusAQuai, Anchor, 'Débarquements'],
    ['Sorties terminaux', stats.sortiesTerminal, Truck, 'LCT et Togo Terminal'],
    ['Entrées PIA', stats.entreesPia, ArrowCircleDown, 'Réceptions'],
    ['Sorties PIA', stats.sortiesPia, ArrowCircleUp, 'Séjours terminés'],
  ] as const;
  return (
    <div className="metrics">
      {items.map(([label, value, Icon, caption], i) => (
        <div key={label} className="m">
          <div className="label">
            <i>
              <Icon size={20} />
            </i>
            {label}
          </div>
          <b>{value.toLocaleString('fr-FR')}</b>
          <small>{caption}</small>
          {i === 0 && <img className="art" src="/conteneurs-ocre.svg" alt="" />}
        </div>
      ))}
    </div>
  );
}

function Terminals({ stats }: { stats: OperationStats }) {
  const terminals = [
    { name: 'LCT', planned: stats.attendusLct, exits: stats.sortiesLct },
    { name: 'Togo Terminal', planned: stats.attendusTogo, exits: stats.sortiesTogo },
  ];
  const max = Math.max(1, ...terminals.flatMap((t) => [t.planned, t.exits]));
  return (
    <>
      <p>Volumes de la période, en conteneurs</p>
      <div className="legend">
        <span>Arrivées prévues à la PIA</span>
        <span>Sorties du terminal</span>
      </div>
      {terminals.map(({ name, planned, exits }) => (
        <div key={name} className="terminal">
          {name}
          <div className="bars">
            {[planned, exits].map((value, i) => (
              <b key={i} style={{ width: (100 * value) / max + '%' }}>
                <span>
                  <span className="sr-only">{i === 0 ? 'Arrivées prévues' : 'Sorties'}</span>
                  {value}
                </span>
              </b>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function Stock({ stock }: { stock: CurrentPiaStock }) {
  const safe = (100 * stock.sansAlerte) / (stock.total || 1);
  const warn = safe + (100 * stock.alertes) / (stock.total || 1);
  const background = stock.total
    ? `conic-gradient(#257052 0 ${safe}%, #e4af19 ${safe}% ${warn}%, #bc422f ${warn}% 100%)`
    : 'var(--line)';
  return (
    <div className="stock">
      <div className="stock-ring" style={{ background }}>
        <div>
          <b>{stock.total}</b>
          <small>{stock.total === 1 ? 'présent' : 'présents'}</small>
        </div>
      </div>
      <div className="stocklabels">
        <div>
          <i />
          Sous le seuil<b>{stock.sansAlerte}</b>
        </div>
        <div>
          <i />
          En alerte<b>{stock.alertes}</b>
        </div>
        <div>
          <i />
          Critiques<b>{stock.critiques}</b>
        </div>
      </div>
    </div>
  );
}

function Arrivals({ items }: { items: Conteneur[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return <p className="notice">Aucun conteneur attendu sur la période.</p>;
  return (
    <>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>Conteneur</th>
              <th>B/L · ATP</th>
              <th>Terminal</th>
              <th>Arrivée prévue (UTC)</th>
              <th>Destination</th>
              <th>Statut actuel</th>
            </tr>
          </thead>
          <tbody>
            {(expanded ? items : items.slice(0, 12)).map((item) => (
              <tr key={item.id}>
                <td>
                  <Link to={`/conteneurs/${item.id}`}>{item.numeroConteneur || item.numeroBL}</Link>
                </td>
                <td>
                  {item.numeroBL}
                  <small>{item.atp || 'ATP non renseigné'}</small>
                </td>
                <td>
                  {item.terminalAffecte === 'TOGO' ? 'Togo Terminal' : item.terminalAffecte || 'À préciser'}
                </td>
                <td>{item.datePrevuePia ? dateTime.format(new Date(item.datePrevuePia)) : '—'}</td>
                <td>{item.paysDestination || item.destination || 'À confirmer'}</td>
                <td>
                  <span className="pill">{statusLabel(item.statut)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {items.length > 12 && (
        <button className="link notice" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Réduire la liste' : `Voir les ${items.length} prévisions`}
        </button>
      )}
    </>
  );
}

function QueryError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="notice" role="alert">
      {message}
      <button onClick={retry}>Réessayer</button>
    </div>
  );
}

export default function PilotagePage() {
  const [periode, setPeriode] = useState<OperationPeriod>('jour');
  const statsQuery = useQuery({
    queryKey: ['operations', 'stats', periode],
    queryFn: () => operationService.getStats(periode),
    refetchInterval: 30_000,
  });
  const expectedQuery = useQuery({
    queryKey: ['operations', 'attendus', periode],
    queryFn: () => operationService.getExpected(periode),
    refetchInterval: 30_000,
  });
  const stats = statsQuery.data?.data.stats;
  const stockQuery = useQuery({
    queryKey: ['operations', 'stock-actuel', 'TOUS'],
    queryFn: () => operationService.getCurrentStock('TOUS'),
    refetchInterval: 60_000,
  });
  const stock = stockQuery.data?.data.stock;
  const attendus = expectedQuery.data?.data.conteneurs;
  const date = (stats?.arreteAu ?? new Date().toISOString()).slice(0, 10);
  const stamp =
    periode === 'jour'
      ? new Date(date).toLocaleDateString('fr-FR', { timeZone: 'UTC', dateStyle: 'long' }) + ' · Lomé / UTC'
      : operationPeriodLabel(periode, date);
  return (
    <div className="ocre pilotage">
      <section className="head">
        <div className="headline">
          <div>
            <h1>Pilotage des flux port–PIA</h1>
            <p className="line">
              <CalendarBlank size={17} />
              {stamp}
            </p>
          </div>
          <div className="dates">
            <select
              aria-label="Période"
              value={periode}
              onChange={(event) => setPeriode(event.target.value as OperationPeriod)}
            >
              <option value="jour">Aujourd’hui</option>
              <option value="semaine">Cette semaine</option>
              <option value="mois">Ce mois</option>
            </select>
            <Link className="btn" to="/manifestes">
              <FileArrowUp size={21} />
              Importer un manifeste
            </Link>
          </div>
        </div>
        {stats && <Metrics stats={stats} />}
        {statsQuery.isLoading && <p role="status">Chargement des indicateurs…</p>}
        {statsQuery.isError && (
          <QueryError message="Indicateurs non actualisés." retry={() => statsQuery.refetch()} />
        )}
      </section>
      <div className="content">
        <section className="card">
          <h2>Activité des terminaux</h2>
          {stats ? (
            <Terminals stats={stats} />
          ) : (
            <p>{statsQuery.isError ? 'Volumes indisponibles.' : 'Chargement…'}</p>
          )}
        </section>
        <section className="card sit">
          <div className="line">
            <h2>Situation PIA</h2>
            <Link className="link end" to="/sejours">
              En séjour <ArrowUpRight size={17} />
            </Link>
          </div>
          {stock ? <Stock stock={stock} /> : <p>{stats ? `${stats.enSejour} en séjour` : 'Stock actuel'}</p>}
          {stockQuery.isLoading && <p role="status">Chargement du stock…</p>}
          {stockQuery.isError && (
            <QueryError message="Répartition non actualisée." retry={() => stockQuery.refetch()} />
          )}
          <div className="line delay">
            <Clock size={19} /> Séjour moyen terminé{' '}
            <b className="end">{transferLabel(stats?.sejourMoyenHeures)}</b>
          </div>
        </section>
        <section className="card arrivals">
          <div className="line">
            <div>
              <h2>Arrivées prévues à la PIA</h2>
              <p>Prévisions des manifestes pour la période</p>
            </div>
            <Link to="/pia" className="link end">
              Voir le registre PIA <CaretRight size={17} />
            </Link>
          </div>
          {expectedQuery.isLoading && (
            <p role="status" className="notice">
              Chargement des prévisions…
            </p>
          )}
          {expectedQuery.isError && (
            <QueryError message="Prévisions non actualisées." retry={() => expectedQuery.refetch()} />
          )}
          {attendus && <Arrivals key={periode} items={attendus} />}
        </section>
      </div>
    </div>
  );
}
