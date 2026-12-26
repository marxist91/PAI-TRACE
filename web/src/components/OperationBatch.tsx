import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { conteneurService, settingsService, type Conteneur } from '../services/api';
import { terminalLabel } from './QueueCard';

const batchLimit = 100;
type Action = 'SORTIE_TERMINAL' | 'ENTREE_PIA' | 'SORTIE_PIA';
export type BatchRow = Pick<
  Conteneur,
  | 'id'
  | 'updatedAt'
  | 'numeroBL'
  | 'numeroConteneur'
  | 'terminalAffecte'
  | 'manifeste'
  | 'paysDestination'
  | 'statut'
  | 'dateEntreePia'
  | 'dateSortiePia'
  | 'dateSortieTerminal'
>;
type Selection = {
  action: Action;
  checked: BatchRow[];
  onChange: (value: BatchRow[]) => void;
};

// Match configuredDestination on the API, including apostrophes and accents.
function countryKey(name: string) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function eligible(row: BatchRow, action: Action) {
  if (!row.updatedAt || row.dateSortiePia) return false;
  if (action === 'ENTREE_PIA')
    return row.statut === 'SORTI_TERMINAL' && !!row.dateSortieTerminal && !row.dateEntreePia;
  if (action === 'SORTIE_PIA') return row.statut === 'ENTRE_PIA' && !!row.dateEntreePia;
  return !!row.terminalAffecte && !row.dateSortieTerminal && !row.dateEntreePia;
}

export function BatchCheckbox({ action, row, checked, onChange }: Selection & { row: BatchRow }) {
  const marked = checked.some((item) => item.id === row.id);
  if (!eligible(row, action)) return null;
  const otherTerminal =
    action === 'SORTIE_TERMINAL' && checked.length > 0 && checked[0].terminalAffecte !== row.terminalAffecte;
  return (
    <input
      type="checkbox"
      checked={marked}
      disabled={!marked && (checked.length >= batchLimit || otherTerminal)}
      aria-label={'Sélectionner ' + (row.numeroConteneur || row.numeroBL)}
      onChange={() => onChange(marked ? checked.filter((item) => item.id !== row.id) : [...checked, row])}
    />
  );
}

export function OperationBatch({
  action,
  rows,
  checked,
  onChange,
  fromLot,
  filteredLot = false,
}: Selection & { rows: BatchRow[]; fromLot?: number; filteredLot?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const [country, setCountry] = useState('');
  const [open, setOpen] = useState(false);
  const isTerminal = action === 'SORTIE_TERMINAL';
  const entry = action === 'ENTREE_PIA';
  const exit = action === 'SORTIE_PIA';
  const title = entry ? 'Entrée groupée' : 'Sortie groupée';
  const lotAction = checked.length
    ? 'Traiter la sélection'
    : filteredLot ? 'Traiter les sorties visibles' : 'Traiter les sorties restantes';
  const destinations = useQuery({
    queryKey: ['destination-countries'],
    queryFn: settingsService.getCountries,
    enabled: open && exit,
    refetchInterval: 30_000,
  });
  const countries = destinations.data?.data.countries ?? [];
  const conflicts =
    exit && country
      ? checked.filter(
          (row) => row.paysDestination && countryKey(row.paysDestination) !== countryKey(country),
        )
      : [];
  const [excluded, setExcluded] = useState<BatchRow[]>([]);
  const client = useQueryClient();
  const terminal = checked[0]?.terminalAffecte;
  const stale = checked.some(
    (item) =>
      !rows.some((row) => row.id === item.id && row.updatedAt === item.updatedAt && eligible(row, action)),
  );
  const available = rows.filter(
    (row) => eligible(row, action) && (!isTerminal || !terminal || terminal === row.terminalAffecte),
  );
  const mixed = isTerminal && new Set(available.map((row) => row.terminalAffecte)).size > 1;
  const blocked =
    !checked.length ||
    stale ||
    (exit && (destinations.isError || !countries.includes(country) || !!conflicts.length));
  const save = useMutation({
    mutationFn: conteneurService.recordBatch,
    onSuccess: () => {
      dialog.current?.close();
      onChange([]);
    },
    onSettled: async () => {
      await Promise.all(
        [
          'conteneurs',
          'conteneur',
          'checkpoints',
          'mouvements',
          'operations',
          'notifications',
          'manifestes',
          'anomalies',
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
    },
  });
  if (!available.length && !checked.length && !save.data) return null;
  return (
    <div className="batch-bar">
      <div className="ops-inline-actions">
        <button
          type="button"
          className="ops-button"
          disabled={mixed || !available.length || save.isPending}
          onClick={() => onChange(available.slice(0, batchLimit))}
        >
          {available.length > batchLimit
            ? 'Sélectionner les 100 premiers'
            : 'Tout sélectionner (' + available.length + ')'}
        </button>
        {!!checked.length && (
          <button className="ops-button" onClick={() => onChange([])}>
            Désélectionner
          </button>
        )}
        <button
          type="button"
          className="ops-button ops-button-primary"
          disabled={(!checked.length && !fromLot) || stale || save.isPending || !available.length}
          onClick={() => {
            if (fromLot && !checked.length) onChange(available.slice(0, batchLimit));
            save.reset();
            setDate(new Date().toISOString().slice(0, 16));
            setNotes('');
            setCountry('');
            setExcluded([]);
            setOpen(true);
            dialog.current?.showModal();
          }}
        >
          {fromLot ? lotAction : title} ·{' '}
          {checked.length || (fromLot ? Math.min(available.length, batchLimit) : 0)}
        </button>
      </div>
      <small>
        {mixed
          ? 'Cochez un premier conteneur pour choisir le terminal.'
          : (isTerminal
              ? 'Même terminal et même heure de sortie'
              : entry
                ? 'Même heure d’entrée à la PIA'
                : 'Même pays et même heure de sortie') +
            ' · 100 maximum. Changer de filtre efface la sélection.'}
      </small>
      {stale && <p role="alert">La file a changé. Désélectionnez le lot et vérifiez les références.</p>}
      {save.data && !checked.length && (
        <p role="status">
          {save.data.data.count} {entry ? 'entrée(s)' : 'sortie(s)'} enregistrée(s) ·{' '}
          {'terminal' in save.variables ? terminalLabel(save.variables.terminal) : 'PIA'}.
          {save.data.data.lotId && (
            <Link className="ops-button" to={'/lots/' + save.data.data.lotId}>
              Voir le lot n° {save.data.data.lotId}
            </Link>
          )}
        </p>
      )}
      <dialog
        ref={dialog}
        className="batch-dialog"
        aria-labelledby="batch-title"
        onClose={() => setOpen(false)}
        onCancel={(event) => {
          if (save.isPending) event.preventDefault();
        }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (blocked || save.isPending) return;
            const common = {
              date: new Date(date + 'Z').toISOString(),
              notes,
              rows: checked.map(({ id, updatedAt }) => ({ id, updatedAt })),
            };
            if (entry) save.mutate({ ...common, action: 'ENTREE_PIA' });
            else if (exit)
              save.mutate({
                ...common,
                action: 'SORTIE_PIA',
                paysDestination: country,
              });
            else if (terminal) save.mutate({ ...common, terminal });
          }}
        >
          <h2 id="batch-title">
            {title} · {isTerminal ? terminalLabel(terminal ?? null) : 'PIA'}
            {fromLot && ' · Lot n° ' + fromLot}
          </h2>
          <p>
            Vérifiez les {checked.length} conteneurs avant de confirmer leur{' '}
            {entry ? 'entrée à la PIA' : exit ? 'sortie de la PIA' : 'départ vers la PIA'}.
          </p>
          <ul className="batch-review">
            {checked.map((row) => (
              <li key={row.id}>
                <strong>{row.numeroConteneur || row.numeroBL}</strong>
                <small>
                  {isTerminal
                    ? row.manifeste
                      ? 'Manifeste #' + row.manifeste.id
                      : 'Sans manifeste'
                    : terminalLabel(row.terminalAffecte)}{' '}
                  · B/L {row.numeroBL}
                  {exit && ' · ' + (row.paysDestination || 'Pays à confirmer')}
                </small>
              </li>
            ))}
          </ul>
          <label className="ops-field">
            Date et heure {entry ? 'd’entrée' : 'de sortie'} communes (Lomé / UTC)
            <input
              className="ops-input"
              type="datetime-local"
              value={date}
              required
              disabled={save.isPending}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          {exit && (
            <>
              <label className="ops-field">
                Pays de destination commun
                <select
                  className="ops-select"
                  value={country}
                  required
                  disabled={save.isPending || destinations.isError}
                  onChange={(e) => setCountry(e.target.value)}
                >
                  <option value="">{destinations.isLoading ? 'Chargement…' : 'Choisir un pays'}</option>
                  {countries.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              {destinations.isError && (
                <button type="button" className="ops-button" onClick={() => void destinations.refetch()}>
                  Réessayer le chargement des pays
                </button>
              )}
              {!!conflicts.length && (
                <div>
                  <p role="alert">
                    Destination différente :{' '}
                    {conflicts.map((row) => row.numeroConteneur || row.numeroBL).join(', ')}. Ces conteneurs
                    doivent sortir séparément.
                  </p>
                  {conflicts.length < checked.length && (
                    <button
                      type="button"
                      className="ops-button"
                      disabled={save.isPending || stale || !countries.includes(country)}
                      onClick={() => {
                        setExcluded([...excluded, ...conflicts]);
                        onChange(checked.filter((row) => !conflicts.includes(row)));
                        save.reset();
                      }}
                    >
                      Retirer du lot les destinations différentes ({conflicts.length})
                    </button>
                  )}
                </div>
              )}
              {!!excluded.length && (
                <p role="status">
                  Hors du lot, toujours en séjour :{' '}
                  {excluded.map((row) => row.numeroConteneur || row.numeroBL).join(', ')}.
                </p>
              )}
            </>
          )}
          <label className="ops-field">
            Notes communes (facultatif)
            <textarea
              className="ops-textarea"
              maxLength={1000}
              value={notes}
              disabled={save.isPending}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          {stale && <p role="alert">La file a changé. Fermez cette fenêtre et vérifiez votre sélection.</p>}
          {save.isError && (
            <p role="alert">
              {(isAxiosError(save.error) && save.error.response?.data?.error) ||
                (entry
                  ? 'Confirmation non reçue. Vérifiez les entrées avant de réessayer.'
                  : 'Confirmation non reçue. Vérifiez les sorties avant de réessayer.')}
            </p>
          )}
          <div className="ops-form-actions">
            <button
              className="ops-button"
              type="button"
              disabled={save.isPending}
              onClick={() => dialog.current?.close()}
            >
              Annuler
            </button>
            <button
              className="ops-button ops-button-primary"
              type="submit"
              disabled={save.isPending || blocked}
            >
              {save.isPending
                ? 'Enregistrement…'
                : (entry ? 'Confirmer l’entrée (' : 'Confirmer la sortie (') + checked.length + ')'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
