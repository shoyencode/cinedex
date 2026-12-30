import { type FormEvent, useEffect, useRef, useState } from 'react';
import { post, sentence, sessionIsStale } from '../api';
import { nextChunk, type Row, readExport } from '../letterboxd';

type Answer = { processed: number; refused: number[]; retryAfter?: number };

/** How far an import is. `refused` are the rows that did not reach the diary. */
type Progress = { done: number; total: number; refused: Row[]; waiting: boolean };

// How many times in a row TMDB may refuse everything before the import stops.
const patience = 5;

const unreadable =
  "Ce fichier n'a pas pu être lu. Décompressez le fichier .zip de Letterboxd, puis choisissez diary.csv ou reviews.csv.";
const again = "Relancez l'import du même fichier : rien ne sera ajouté deux fois.";

export function Import({ onSessionChanged }: { onSessionChanged: () => void }) {
  const [progress, setProgress] = useState<Progress>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const left = useRef(false);
  // Leaving the screen stops the import: importing again finishes it.
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  async function send(rows: Row[]) {
    const refused: Row[] = [];
    let done = 0;
    let refusals = 0;
    while (done < rows.length && !left.current) {
      setProgress({ done, total: rows.length, refused: [...refused], waiting: refusals > 0 });
      const chunk = rows.slice(done, done + nextChunk(rows, done));
      const answer = await post<Answer>('/api/import', { rows: chunk });
      for (const index of answer.refused) refused.push(chunk[index] as Row);
      done += answer.processed;
      if (answer.retryAfter === undefined) {
        refusals = 0;
        continue;
      }
      refusals = answer.processed ? 1 : refusals + 1;
      if (refusals > patience) throw new Error('busy');
      setProgress({ done, total: rows.length, refused: [...refused], waiting: true });
      await new Promise((resolve) => setTimeout(resolve, (answer.retryAfter as number) * 1000));
    }
    setProgress({ done, total: rows.length, refused, waiting: false });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const chosen = file.current?.files?.[0];
    if (!chosen || running) return;
    setRunning(true);
    setError('');
    setProgress(undefined);
    try {
      const rows = readExport(await chosen.text().catch(() => ''));
      if (rows) await send(rows);
      else setError(unreadable);
    } catch (failure) {
      if (sessionIsStale(failure)) onSessionChanged();
      else if (failure instanceof Error && failure.message === 'busy') {
        setError(`TMDB reçoit trop de demandes. Attendez une minute. ${again}`);
      } else setError(`L'import s'est arrêté. ${sentence(failure)} ${again}`);
    }
    setRunning(false);
  }

  const finished = !running && !error && progress;
  let status = '';
  if (finished) {
    const added = progress.total - progress.refused.length;
    status = `Import terminé : ${added} sur ${progress.total} lignes dans votre journal.`;
  } else if (running && progress) {
    const wait = progress.waiting ? "TMDB est très sollicité, l'import reprend tout seul. " : '';
    status = `${wait}${progress.done} sur ${progress.total} lignes traitées. Restez sur cette page.`;
  }

  return (
    <div className="import">
      <h1>Importer depuis Letterboxd</h1>
      <ol>
        <li>Sur letterboxd.com, ouvrez « Settings », puis « Data », et choisissez « Export your data ».</li>
        <li>Décompressez le fichier .zip téléchargé.</li>
        <li>
          Choisissez ici <b>diary.csv</b>, puis <b>reviews.csv</b> pour ajouter vos critiques. Prenez ceux de la racine,
          pas ceux des dossiers «&nbsp;deleted&nbsp;» ou «&nbsp;orphaned&nbsp;».
        </li>
      </ol>
      <p className="muted">
        Le fichier est lu sur votre appareil. Seuls le titre, l'année, la date de visionnage, la note et la critique
        sont envoyés. Importer deux fois n'ajoute rien en double.
      </p>
      <form onSubmit={submit}>
        <label>
          Fichier diary.csv ou reviews.csv
          <input ref={file} type="file" accept=".csv,text/csv" required />
        </label>
        <button type="submit" disabled={running}>
          Importer
        </button>
      </form>
      {running && progress && (
        <progress aria-label="Avancement de l'import" max={progress.total} value={progress.done} />
      )}
      <p role="status">{status}</p>
      {error && <p role="alert">{error}</p>}
      {finished && progress.refused.length > 0 && (
        <>
          <h2 id="refused">Lignes non importées</h2>
          <p className="muted">
            Film introuvable ou ambigu, date de visionnage absente, ou ligne refusée par le journal. Ajoutez-les à la
            main si besoin.
          </p>
          <ul className="refused" aria-labelledby="refused">
            {progress.refused.map((row, index) => (
              // The list is shown once and never reordered, and two rows may be the same.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <li key={index}>
                <span>{row.year ? `${row.name} (${row.year})` : row.name}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {finished && (
        <a className="action" href="/diary">
          Voir mon journal
        </a>
      )}
    </div>
  );
}
