import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { conteneurService, type Conteneur } from '../services/api';
import { terminalLabel } from './QueueCard';

export const batchLimit = 100;

export function TerminalExitBatch({
  rows,
  checked,
  onChange,
}: {
  rows: Conteneur[];
  checked: Conteneur[];
  onChange: (value: Conteneur[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const client = useQueryClient();
  const terminal = checked[0]?.terminalAffecte;
  const stale = checked.some(
    (item) => !rows.some((row) => row.id === item.id && row.updatedAt === item.updatedAt),
  );
  const available = rows.filter(
    (row) => row.terminalAffecte && (!terminal || terminal === row.terminalAffecte),
  );
  const mixed = new Set(available.map((row) => row.terminalAffecte)).size > 1;
  const save = useMutation({
    mutationFn: conteneurService.terminalExits,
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
  if (!rows.length && !checked.length && !save.data) return null;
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
          disabled={!checked.length || stale || save.isPending}
          onClick={() => {
            save.reset();
            setDate(new Date().toISOString().slice(0, 16));
            setNotes('');
            dialog.current?.showModal();
          }}
        >
          Sortie groupée · {checked.length}
        </button>
      </div>
      <small>
        {mixed
          ? 'Cochez un premier conteneur pour choisir le terminal.'
          : 'Même terminal et même heure de sortie · 100 maximum. Changer de filtre efface la sélection.'}
      </small>
      {stale && <p role="alert">La file a changé. Désélectionnez le lot et vérifiez les références.</p>}
      {save.data && !checked.length && (
        <p role="status">
          {save.data.data.count} sortie(s) enregistrée(s) · {terminalLabel(save.variables.terminal)}.
        </p>
      )}
      <dialog
        ref={dialog}
        className="batch-dialog"
        aria-labelledby="batch-title"
        onCancel={(event) => {
          if (save.isPending) event.preventDefault();
        }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!terminal || save.isPending || stale) return;
            save.mutate({
              terminal,
              date: new Date(date + 'Z').toISOString(),
              notes,
              rows: checked.map(({ id, updatedAt }) => ({ id, updatedAt })),
            });
          }}
        >
          <h2 id="batch-title">Sortie groupée · {terminalLabel(terminal ?? null)}</h2>
          <p>Vérifiez les {checked.length} conteneurs avant de confirmer leur départ vers la PIA.</p>
          <ul className="batch-review">
            {checked.map((row) => (
              <li key={row.id}>
                <strong>{row.numeroConteneur || row.numeroBL}</strong>
                <small>
                  {row.manifeste ? 'Manifeste #' + row.manifeste.id : 'Sans manifeste'} · B/L {row.numeroBL}
                </small>
              </li>
            ))}
          </ul>
          <label className="ops-field">
            Date et heure de sortie communes (Lomé / UTC)
            <input
              className="ops-input"
              type="datetime-local"
              value={date}
              required
              disabled={save.isPending}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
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
                'Confirmation non reçue. Vérifiez les sorties avant de réessayer.'}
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
              disabled={save.isPending || stale || !checked.length}
            >
              {save.isPending ? 'Enregistrement…' : 'Confirmer la sortie (' + checked.length + ')'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
