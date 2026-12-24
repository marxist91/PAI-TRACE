import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Clock, CheckCircle, DownloadSimple, ShippingContainer, WarningCircle } from '@phosphor-icons/react';
import { operationService } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { OpsHeader, OpsMetricStrip, OpsPanel, OpsState } from './OperationsUI';
import { QueueCard, QueueReference, queueTime, terminalLabel } from './QueueCard';
import { BatchCheckbox, OperationBatch, type BatchRow } from './OperationBatch';

type Terminal = 'TOUS' | 'LCT' | 'TOGO';
function duration(hours: number) {
  const minutes = Math.floor(hours * 60);
  return Math.floor(minutes / 60) + ' h ' + String(minutes % 60).padStart(2, '0') + ' min';
}
function Level({ level }: { level: string }) {
  if (level === 'critical') return <span className="status-chip status-danger">Critique</span>;
  if (level === 'warning') return <span className="status-chip status-warning">Alerte</span>;
  return <span className="status-chip status-success">Sous le seuil</span>;
}
function Exit({ id }: { id: number }) {
  return (
    <Link className="ops-button ops-button-primary" to={`/conteneurs/${id}?action=sortie-pia#operation`}>
      Enregistrer la sortie
    </Link>
  );
}

export function CurrentPiaStockPanel({
  terminal = 'TOUS',
  onTerminalChange,
}: {
  terminal?: Terminal;
  onTerminalChange?: (terminal: Terminal) => void;
}) {
  const { user } = useAuth();
  const canExit = !!user && ['ADMIN', 'LOGISTICIEN', 'AGENT_PIA'].includes(user.role);
  const [filter, setFilter] = useState('tous');
  const [checked, setChecked] = useState<BatchRow[]>([]);
  const [country, setCountry] = useState('');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const query = useQuery({
    queryKey: ['operations', 'stock-actuel', terminal],
    queryFn: () => operationService.getCurrentStock(terminal),
    refetchInterval: 60_000,
  });
  const stock = query.data?.data.stock;
  const rows =
    stock?.conteneurs.filter(
      (row) =>
        (!country || (row.paysDestination || 'À confirmer') === country) &&
        (filter === 'tous' || (filter === 'critiques' ? row.niveau === 'critical' : row.niveau !== 'normal')),
    ) ?? [];
  const download = async () => {
    setExporting(true);
    setError('');
    try {
      await operationService.exportExcel('stock-actuel', 'jour', undefined, filter, terminal);
    } catch {
      setError('Export du stock impossible. Réessayez.');
    } finally {
      setExporting(false);
    }
  };
  const [selectedId, select] = useState<number>();
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0];
  const standalone = !!onTerminalChange;
  const title = 'Stock actuel PIA · Séjours en cours';
  const subtitle = stock
    ? `Arrêté au ${queueTime(stock.arreteAu)} (Lomé / UTC). Actualisation chaque minute, toutes dates d’entrée confondues.`
    : 'Tous les conteneurs actuellement présents à la PIA.';
  const metrics = stock && (
    <OpsMetricStrip
      items={[
        { label: 'En séjour', value: stock.total, icon: ShippingContainer, caption: 'Conteneurs présents' },
        {
          label: 'Critiques',
          value: stock.critiques,
          icon: WarningCircle,
          tone: 'danger',
          caption: `${stock.seuils.criticalAfterHours} h et plus`,
        },
        {
          label: 'En alerte',
          value: stock.alertes,
          icon: WarningCircle,
          tone: 'warning',
          caption: `${stock.seuils.warningAfterHours} h à moins de ${stock.seuils.criticalAfterHours} h`,
        },
        {
          label: 'Sous le seuil',
          value: stock.sansAlerte,
          icon: CheckCircle,
          tone: 'success',
          caption: `Moins de ${stock.seuils.warningAfterHours} h`,
        },
      ]}
    />
  );
  const exportButton = (
    <button
      className="ops-button ops-button-primary"
      type="button"
      onClick={download}
      disabled={exporting || query.isFetching || !stock || query.isError || !!country}
      title={country ? 'Retirez le filtre pays avant d’exporter le stock.' : undefined}
    >
      <DownloadSimple size={17} />
      {exporting ? 'Export en cours…' : 'Exporter le stock filtré'}
    </button>
  );
  const terminalPicker = onTerminalChange && (
    <select
      aria-label="Terminal d’origine"
      className="ops-select"
      value={terminal}
      disabled={exporting}
      onChange={(e) => {
        setChecked([]);
        setCountry('');
        onTerminalChange(e.target.value as Terminal);
      }}
    >
      <option value="TOUS">Tous les terminaux</option>
      <option value="LCT">LCT</option>
      <option value="TOGO">Togo Terminal</option>
    </select>
  );
  return (
    <>
      {standalone && (
        <div className="queue-heading">
          <OpsHeader
            title="En séjour à la PIA"
            subtitle={subtitle}
            actions={
              <>
                <Link className="ops-button" to="/pia">
                  Entrées et sorties PIA
                </Link>
                {exportButton}
              </>
            }
          />
          {metrics}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={standalone ? 'queue-layout' : ''}>
        <OpsPanel
          title={
            standalone
              ? `File de traitement${stock ? ' · ' + rows.length + ' sur ' + stock.total : ''}`
              : title
          }
          subtitle={
            standalone
              ? 'Les plus anciens en premier. Les compteurs portent sur tout le stock du terminal avant filtrage des alertes.'
              : subtitle
          }
        >
          {!standalone && metrics}
          <div className="queue-tools">
            {terminalPicker}
            <select
              className="ops-select"
              aria-label="Filtrer le stock actuel"
              value={filter}
              onChange={(event) => {
                setChecked([]);
                setFilter(event.target.value);
              }}
              disabled={exporting}
            >
              <option value="tous">Tous les présents</option>
              <option value="alertes">En alerte, critiques inclus</option>
              <option value="critiques">Critiques uniquement</option>
            </select>
            {standalone && canExit && (
              <select
                className="ops-select"
                aria-label="Destination des conteneurs à sélectionner"
                value={country}
                disabled={exporting}
                onChange={(event) => {
                  setChecked([]);
                  setCountry(event.target.value);
                }}
              >
                <option value="">Toutes les destinations</option>
                {[
                  ...new Set([
                    ...(stock?.conteneurs ?? []).map((row) => row.paysDestination || 'À confirmer'),
                    ...(country ? [country] : []),
                  ]),
                ]
                  .sort()
                  .map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
              </select>
            )}
            {!standalone && exportButton}
          </div>
          {country && (
            <small className="manifest-count-note">
              Filtre de sélection uniquement. Retirez le filtre pays pour exporter le stock.
            </small>
          )}
          {query.isLoading ? (
            <OpsState icon={Clock} title="Chargement du stock actuel" />
          ) : query.isError || !stock ? (
            <>
              <OpsState icon={WarningCircle} title="Stock actuel indisponible" tone="danger" />
              <button
                type="button"
                className="ops-button"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                Réessayer le stock actuel
              </button>
            </>
          ) : (
            <>
              {!standalone && (
                <p>
                  {rows.length} conteneur(s), les plus anciens en premier. Les compteurs précèdent le filtre
                  d’alerte.
                </p>
              )}
              {standalone && canExit && (
                <OperationBatch action="SORTIE_PIA" rows={rows} checked={checked} onChange={setChecked} />
              )}
              {rows.length ? (
                <div className="ops-table-wrap stock-list">
                  <table className="ops-table queue-list">
                    <thead>
                      <tr>
                        <th>Conteneur / B/L</th>
                        <th>Terminal</th>
                        <th>Entrée PIA (UTC)</th>
                        <th>Séjour</th>
                        <th>Niveau</th>
                        {canExit && <th>Action</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.id} className={standalone && row === selected ? 'selected' : ''}>
                          <td>
                            <div className="batch-reference">
                              {standalone && canExit && (
                                <BatchCheckbox
                                  action="SORTIE_PIA"
                                  row={row}
                                  checked={checked}
                                  onChange={setChecked}
                                />
                              )}
                              {standalone ? (
                                <QueueReference
                                  id={row.id}
                                  number={row.numeroConteneur || row.numeroBL}
                                  selected={row === selected}
                                  onSelect={select}
                                />
                              ) : (
                                <Link className="ops-mono" to={`/conteneurs/${row.id}`}>
                                  {row.numeroConteneur ?? 'Ouvrir la fiche'}
                                </Link>
                              )}
                            </div>
                            <small>{row.numeroBL}</small>
                            {standalone && <small>{row.paysDestination || 'À confirmer'}</small>}
                          </td>
                          <td data-label="Terminal">{terminalLabel(row.terminalAffecte)}</td>
                          <td data-label="Entrée PIA (UTC)">{queueTime(row.dateEntreePia)}</td>
                          <td data-label="Séjour">{duration(row.heuresSejour)}</td>
                          <td>
                            <Level level={row.niveau} />
                          </td>
                          {canExit && (
                            <td>
                              <Exit id={row.id} />
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <OpsState icon={ShippingContainer} title="Aucun conteneur pour ce filtre" />
              )}
              <div className="ops-table-wrap">
                <table className="ops-table">
                  <caption>Ancienneté de tous les séjours en cours (bornes supérieures incluses)</caption>
                  <thead>
                    <tr>
                      {stock.repartition.map((item) => (
                        <th key={item.tranche}>{item.tranche}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      {stock.repartition.map((item) => (
                        <td key={item.tranche}>{item.nombre}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}
        </OpsPanel>
        {standalone && selected && !query.isError && (
          <QueueCard
            row={selected}
            action={
              <>
                <Level level={selected.niveau} />
                {canExit && <Exit id={selected.id} />}
              </>
            }
          >
            <div>
              <dt>Entrée PIA</dt>
              <dd>{queueTime(selected.dateEntreePia)}</dd>
            </div>
            <div>
              <dt>Durée du séjour</dt>
              <dd>{duration(selected.heuresSejour)}</dd>
            </div>
            <div>
              <dt>Destination</dt>
              <dd>{selected.paysDestination || 'À confirmer'}</dd>
            </div>
          </QueueCard>
        )}
      </div>
    </>
  );
}
