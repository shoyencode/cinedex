import { type FormEvent, useEffect, useRef, useState } from 'react';
import { post, sentence, sessionIsStale } from '../api';
import { nextChunk, type Row, readArchive, readExport } from '../letterboxd';
import { Poster } from '../Poster';
import { ZipError } from '../zip';

type Reason = 'none' | 'several' | 'values' | 'review';
type Film = { id: number; title: string; year: number | null; poster: string | null };
type Answer = { processed: number; refused: number[]; reasons: Reason[]; chosen: Film[]; retryAfter?: number };
type Refused = { row: Row; reason: Reason };

/** How far an import is. `refused` are the rows that did not reach the diary, `chosen` the films with namesakes. */
type Progress = {
  done: number;
  total: number;
  refused: Refused[];
  waiting: boolean;
  undated?: boolean;
  chosen?: Film[];
};

// How many times in a row TMDB may refuse everything before the import stops.
const patience = 5;

const unreadable =
  "Ce fichier n'a pas pu être lu. Choisissez le .zip tel que Letterboxd le donne, ou son fichier diary.csv ou reviews.csv.";
const empty =
  "Ce .zip ne contient ni diary.csv ni reviews.csv. Choisissez le .zip tel que Letterboxd le donne : rien n'a été ajouté.";
const refusedZip = {
  damaged: "Ce fichier .zip est abîmé : rien n'a été ajouté. Téléchargez-le à nouveau sur Letterboxd.",
  files: "Ce .zip contient trop de fichiers pour un export de Letterboxd : rien n'a été ajouté.",
  size: "Ce .zip est trop gros pour un export de Letterboxd : rien n'a été ajouté.",
};
const reasons = {
  none: 'aucun film de ce titre et de cette année sur TMDB.',
  several: 'plusieurs films ont ce titre et cette année, et rien ne dit lequel vous avez vu.',
  values: "l'année, la date, la note ou la critique manque ou n'est pas acceptée par le journal.",
  review: "sa critique sans date n'a pas pu être gardée.",
};
const noDiary = "Le .zip n'a pas de diary.csv : les films de ratings.csv et watched.csv ne sont pas importés.";
const again = "Relancez l'import du même fichier : rien ne sera ajouté deux fois.";

export function Import({ onSessionChanged }: { onSessionChanged: () => void }) {
  const [progress, setProgress] = useState<Progress>();
  const [running, setRunning] = useState(false);
  const [zipped, setZipped] = useState(false);
  const [skipped, setSkipped] = useState(false);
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
    const refused: Refused[] = [];
    const chosen = new Map<number, Film>();
    let done = 0;
    let refusals = 0;
    while (done < rows.length && !left.current) {
      setProgress({ done, total: rows.length, refused: [...refused], waiting: refusals > 0 });
      const chunk = rows.slice(done, done + nextChunk(rows, done));
      const answer = await post<Answer>('/api/import', { rows: chunk });
      answer.refused.forEach((index, at) => {
        refused.push({ row: chunk[index] as Row, reason: answer.reasons[at] as Reason });
      });
      for (const film of answer.chosen) chosen.set(film.id, film);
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
    const out = new Set(refused.map(({ row }) => row));
    const undated = rows.some((row) => row.undated && !out.has(row));
    setProgress({ done, total: rows.length, refused, waiting: false, undated, chosen: [...chosen.values()] });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const chosen = file.current?.files?.[0];
    if (!chosen || running) return;
    setRunning(true);
    setError('');
    setProgress(undefined);
    try {
      const zip = /\.zip$/i.test(chosen.name);
      setZipped(zip);
      // Everything is read before anything is sent.
      const archive = zip ? await readArchive(chosen) : undefined;
      setSkipped(!!archive?.skipped);
      const rows = zip ? archive?.rows : readExport(await chosen.text().catch(() => ''));
      if (rows) await send(rows);
      else setError(zip ? empty : unreadable);
    } catch (failure) {
      if (failure instanceof ZipError) setError(refusedZip[failure.reason]);
      else if (sessionIsStale(failure)) onSessionChanged();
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
    if (progress.undated) {
      status += ' Les films sans date qui manquaient à votre journal sont à la fin, en « Date inconnue ».';
    }
    if (skipped) status += ` ${noDiary}`;
  } else if (running && progress) {
    const wait = progress.waiting ? "TMDB est très sollicité, l'import reprend tout seul. " : '';
    status = `${wait}${progress.done} sur ${progress.total} lignes traitées. Restez sur cette page.`;
  }

  return (
    <div className="import">
      <h1>Importer depuis Letterboxd</h1>
      <ol>
        <li>Sur letterboxd.com, ouvrez « Settings », puis « Data », et choisissez « Export your data ».</li>
        <li>
          Choisissez ici le fichier .zip téléchargé, tel quel : pas besoin de le décompresser. Ou seulement son fichier{' '}
          <b>diary.csv</b> ou <b>reviews.csv</b>.
        </li>
      </ol>
      <p className="muted">
        Le fichier est lu sur votre appareil. Seuls le titre, l'année, la date de visionnage, la note et la critique
        sont envoyés. Les dossiers «&nbsp;deleted&nbsp;» et «&nbsp;orphaned&nbsp;» du .zip ne sont pas importés.
        Importer deux fois n'ajoute rien en double.
      </p>
      <p className="muted">
        Du .zip, les films notés ou vus sans date s'ajoutent aussi, sans date, s'ils manquent à votre journal. Les
        autres membres les voient comme le reste de votre journal.
      </p>
      <form onSubmit={submit}>
        <label>
          Fichier diary.csv ou reviews.csv, ou le .zip de Letterboxd
          <input ref={file} type="file" accept=".csv,text/csv,.zip,application/zip" required />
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
      {finished && zipped && <p>Pas importés : votre liste à voir, les j’aime, les listes et les commentaires.</p>}
      {finished && !!progress.chosen?.length && (
        <>
          <h2 id="chosen">Films à vérifier</h2>
          <p className="muted">
            D'autres films ont le même titre et la même année : le plus connu, de loin, a été choisi. Si ce n'est pas le
            vôtre, supprimez-le de votre journal et ajoutez le bon à la main.
          </p>
          <ul className="chosen" aria-labelledby="chosen">
            {progress.chosen.map((film) => (
              <li key={film.id}>
                <Poster address={film.poster} />
                <span>{film.year ? `${film.title} (${film.year})` : film.title}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {finished && progress.refused.length > 0 && (
        <>
          <h2 id="refused">Lignes non importées</h2>
          <p className="muted">Ajoutez-les à la main si besoin.</p>
          <ul className="refused" aria-labelledby="refused">
            {progress.refused.map(({ row, reason }, index) => (
              // The list is shown once and never reordered, and two rows may be the same.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <li key={index}>
                <span>{row.year ? `${row.name} (${row.year})` : row.name}</span>
                <span className="muted">{` : ${reasons[reason]}`}</span>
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
