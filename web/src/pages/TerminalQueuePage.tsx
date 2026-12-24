import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowCounterClockwise,
  MagnifyingGlass,
  Clock,
  ShippingContainer,
  WarningCircle,
} from '@phosphor-icons/react';
import { QueueCard, QueueReference, queueTime, terminalLabel } from '../components/QueueCard';
import { useAuth } from '../contexts/AuthContext';
import { batchLimit, TerminalExitBatch } from '../components/TerminalExitBatch';
import { conteneurService, type Conteneur } from '../services/api';
import { OpsHeader, OpsMetricStrip, OpsPage, OpsPanel, OpsState } from '../components/OperationsUI';
import {
  isPendingTerminal,
  manifestAge,
  manifestLabels,
  terminalQueueAge,
  queueAgeLabels,
  type QueueAge,
} from '../utils/terminal-queue';
import { operationRange } from '../utils/operation-period';

export default function TerminalQueuePage() {
  const { user } = useAuth();
  const [comparison, setDate] = useState<string>();
  const date = comparison ?? new Date().toISOString().slice(0, 10);
  const [age, setAge] = useState<QueueAge | 'tous'>('tous');
  const [params] = useSearchParams();
  const [batch, setBatch] = useState(params.get('manifeste') || 'tous');
  const initial = params.get('import');
  const [imports, setImports] = useState<QueueAge | 'tous'>(
    initial && Object.hasOwn(manifestLabels, initial) ? (initial as QueueAge) : 'tous',
  );
  const [checked, setChecked] = useState<Conteneur[]>([]);
  const filter = (action: () => void) => {
    setChecked([]);
    action();
  };
  const [search, setSearch] = useState('');
  const query = useQuery({
    queryKey: ['conteneurs', 'file-terminal', user?.id],
    queryFn: () => conteneurService.getAll(),
    refetchInterval: 60_000,
  });
  const pending = (query.data?.data.conteneurs ?? [])
    .filter(isPendingTerminal)
    .sort(
      (a, b) => (Date.parse(a.createdAt) || Infinity) - (Date.parse(b.createdAt) || Infinity) || a.id - b.id,
    );
  const batches = [
    ...new Map(
      pending.filter((row) => row.manifeste).map((row) => [String(row.manifeste!.id), row.manifeste!]),
    ).values(),
  ];
  const rows = pending.filter(
    (row) =>
      (imports === 'tous' || manifestAge(row, date) === imports) &&
      (age === 'tous' || terminalQueueAge(row, date) === age) &&
      (batch === 'tous' || (batch === 'aucun' ? !row.manifeste : String(row.manifeste?.id) === batch)) &&
      [row.numeroConteneur, row.numeroBL, row.atp].some((value) =>
        value?.toLocaleLowerCase('fr-FR').includes(search.trim().toLocaleLowerCase('fr-FR')),
      ),
  );

  const [selectedId, select] = useState<number>();
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0];
  const terminal =
    user?.role === 'CONTROLEUR_LCT'
      ? 'LCT'
      : user?.role === 'CONTROLEUR_TOGO'
        ? 'Togo Terminal'
        : 'Tous les terminaux';
  const valid = operationRange('jour', date);
  return (
    <OpsPage>
      <div className="queue-heading">
        <OpsHeader
          title={`Restant à sortir · ${terminal}`}
          subtitle="File actuelle, du premier enregistrement au plus récent. La date de comparaison ne reconstitue pas un stock historique."
          actions={
            <Link to="/manifestes" className="ops-button ops-button-primary">
              Importer un manifeste
            </Link>
          }
        />
        {query.isSuccess && valid && (
          <OpsMetricStrip
            items={[
              {
                label: 'À sortir',
                value: pending.length,
                icon: ShippingContainer,
                caption: 'File actuelle',
                onSelect: () =>
                  filter(() => {
                    setAge('tous');
                    setBatch('tous');
                    setImports('tous');
                    setSearch('');
                  }),
                selected: age === 'tous' && imports === 'tous' && batch === 'tous' && !search,
              },
              {
                label: 'Antérieurs',
                value: pending.filter((row) => terminalQueueAge(row, date) === 'anciens').length,
                icon: Clock,
                tone: 'warning',
                caption:
                  'Enregistrés avant le ' + new Date(date).toLocaleDateString('fr-FR', { timeZone: 'UTC' }),
                onSelect: () => filter(() => setAge('anciens')),
                selected: age === 'anciens',
              },
              {
                label: 'Du jour',
                value: pending.filter((row) => terminalQueueAge(row, date) === 'nouveaux').length,
                icon: ShippingContainer,
                tone: 'success',
                caption: 'Enregistrés le ' + new Date(date).toLocaleDateString('fr-FR', { timeZone: 'UTC' }),
                onSelect: () => filter(() => setAge('nouveaux')),
                selected: age === 'nouveaux',
              },
            ]}
          />
        )}
      </div>
      {query.isLoading ? (
        <OpsState icon={Clock} title="Chargement de la file" />
      ) : query.isError ? (
        <OpsState icon={WarningCircle} title="File indisponible" tone="danger" />
      ) : (
        <>
          <div className="ops-inline-actions">
            <label htmlFor="queue-date">Date de comparaison (Lomé / UTC)</label>
            <input
              className="ops-input"
              id="queue-date"
              type="date"
              value={date}
              onChange={(e) => filter(() => setDate(e.target.value))}
            />
          </div>
          {!valid ? (
            <p role="alert">Choisissez une date valide.</p>
          ) : (
            <div className="queue-layout">
              <OpsPanel
                title={`File de traitement · ${rows.length} sur ${pending.length}`}
                subtitle="Les compteurs du haut indiquent le premier enregistrement. Le filtre d’import utilise la date du manifeste associé."
              >
                <div className="queue-tools">
                  <select
                    className="ops-select"
                    aria-label="Date d’import du manifeste"
                    value={imports}
                    onChange={(e) => filter(() => setImports(e.target.value as typeof imports))}
                  >
                    <option value="tous">Toutes les dates d’import</option>
                    {Object.entries(manifestLabels).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label} ({pending.filter((row) => manifestAge(row, date) === key).length})
                      </option>
                    ))}
                  </select>
                  <div className="ops-search">
                    <MagnifyingGlass size={17} />
                    <input
                      className="ops-input"
                      aria-label="Rechercher dans la file terminal"
                      placeholder="Conteneur, B/L ou ATP"
                      value={search}
                      onChange={(e) => filter(() => setSearch(e.target.value))}
                    />
                  </div>
                  <select
                    className="ops-select"
                    aria-label="Ancienneté des conteneurs"
                    value={age}
                    onChange={(e) => filter(() => setAge(e.target.value as typeof age))}
                  >
                    <option value="tous">Toutes les anciennetés</option>
                    {Object.entries(queueAgeLabels).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    className="ops-select"
                    aria-label="Manifeste associé"
                    value={batch}
                    onChange={(e) => filter(() => setBatch(e.target.value))}
                  >
                    <option value="tous">Tous les manifestes</option>
                    {batch !== 'tous' &&
                      batch !== 'aucun' &&
                      !batches.some((item) => String(item.id) === batch) && (
                        <option value={batch}>#{batch} · Aucune unité restante</option>
                      )}
                    <option value="aucun">Sans manifeste associé</option>
                    {batches.map((item) => (
                      <option key={item.id} value={item.id}>
                        #{item.id} — {item.nomFichier}
                      </option>
                    ))}
                  </select>
                  <button
                    className="ops-icon-button"
                    aria-label="Réinitialiser les filtres"
                    title="Réinitialiser les filtres"
                    onClick={() => {
                      setChecked([]);
                      setImports('tous');
                      setAge('tous');
                      setBatch('tous');
                      setSearch('');
                      select(undefined);
                    }}
                  >
                    <ArrowCounterClockwise size={19} />
                  </button>
                </div>
                <TerminalExitBatch rows={rows} checked={checked} onChange={setChecked} />
                {!rows.length ? (
                  <OpsState icon={ShippingContainer} title="Aucun conteneur pour ces filtres" />
                ) : (
                  <div className="ops-table-wrap">
                    <table className="ops-table queue-list">
                      <thead>
                        <tr>
                          <th>Conteneur / B/L</th>
                          <th>ATP / Terminal</th>
                          <th>Enregistré le</th>
                          <th>Ancienneté</th>
                          <th>Manifeste</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => {
                          const cohort = terminalQueueAge(row, date);
                          const marked = checked.some((item) => item.id === row.id);
                          const disabled =
                            !row.terminalAffecte ||
                            checked.length >= batchLimit ||
                            (checked.length > 0 && checked[0].terminalAffecte !== row.terminalAffecte);
                          return (
                            <tr key={row.id} className={row === selected ? 'selected' : ''}>
                              <td>
                                <div className="batch-reference">
                                  <input
                                    type="checkbox"
                                    checked={marked}
                                    disabled={!marked && disabled}
                                    aria-label={'Sélectionner ' + (row.numeroConteneur || row.numeroBL)}
                                    onChange={() =>
                                      setChecked(
                                        marked
                                          ? checked.filter((item) => item.id !== row.id)
                                          : [...checked, row],
                                      )
                                    }
                                  />
                                  <QueueReference
                                    id={row.id}
                                    number={row.numeroConteneur || row.numeroBL}
                                    selected={row === selected}
                                    onSelect={select}
                                  />
                                </div>
                                <small>{row.numeroBL}</small>
                              </td>
                              <td data-label="ATP / Terminal">
                                {row.atp || 'Non renseigné'}
                                <small>{terminalLabel(row.terminalAffecte)}</small>
                              </td>
                              <td data-label="Premier enregistrement">{queueTime(row.createdAt)}</td>
                              <td>
                                <span
                                  className={`status-chip ${cohort === 'anciens' ? 'status-warning' : cohort === 'nouveaux' ? 'status-success' : 'status-neutral'}`}
                                >
                                  {cohort === 'anciens'
                                    ? 'Antérieur'
                                    : cohort === 'nouveaux'
                                      ? 'Du jour'
                                      : queueAgeLabels[cohort]}
                                </span>
                              </td>
                              <td data-label="Manifeste">
                                {row.manifeste ? (
                                  <>
                                    <small>{manifestLabels[manifestAge(row, date)]}</small>
                                    <details>
                                      <summary>#{row.manifeste.id}</summary>
                                      <small>
                                        {row.manifeste.nomFichier}
                                        <br />
                                        Import : {queueTime(row.manifeste.importedAt)}
                                      </small>
                                    </details>
                                  </>
                                ) : (
                                  'Sans manifeste associé'
                                )}
                              </td>
                              <td>
                                <Link
                                  className="ops-button ops-button-primary"
                                  to={`/conteneurs/${row.id}?action=traiter`}
                                >
                                  Traiter
                                </Link>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </OpsPanel>
              {selected && (
                <QueueCard
                  row={selected}
                  action={
                    <Link
                      className="ops-button ops-button-primary"
                      to={`/conteneurs/${selected.id}?action=traiter`}
                    >
                      Traiter la sortie
                    </Link>
                  }
                >
                  <div>
                    <dt>ATP</dt>
                    <dd>{selected.atp || 'Non renseigné'}</dd>
                  </div>
                  <div>
                    <dt>Enregistré le</dt>
                    <dd>{queueTime(selected.createdAt)}</dd>
                  </div>
                  <div>
                    <dt>Manifeste</dt>
                    <dd>{selected.manifeste?.nomFichier || 'Non associé'}</dd>
                  </div>
                  {selected.manifeste && (
                    <div>
                      <dt>Import</dt>
                      <dd>{queueTime(selected.manifeste.importedAt)}</dd>
                    </div>
                  )}
                </QueueCard>
              )}
            </div>
          )}
        </>
      )}
    </OpsPage>
  );
}
