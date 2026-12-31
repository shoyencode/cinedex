import { type FormEvent, useEffect, useRef, useState } from 'react';
import { post, sentence, sessionIsStale } from '../api';
import { nextChunk, type Row, readArchive, readExport } from '../letterboxd';
import { ZipError } from '../zip';

type Answer = { processed: number; refused: number[]; retryAfter?: number };

type Listed = Pick<Row, 'name' | 'year'>;

/**
 * How far an import is. `viewings` rows go to the diary and `toSee` to the list of films to see; `refused` and
 * `missed` are those that did not reach them.
 */
type Progress = {
  done: number;
  viewings: number;
  toSee: number;
  refused: Row[];
  missed: Listed[];
  waiting: boolean;
  undated?: boolean;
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

  async function send(rows: Row[], toSee: Listed[]) {
    const refused: Row[] = [];
    const missed: Listed[] = [];
    let before = 0;
    const show = (done: number, waiting: boolean, undated?: boolean) => {
      const counts = { viewings: rows.length, toSee: toSee.length, refused: [...refused], missed: [...missed] };
      setProgress({ done, waiting, undated, ...counts });
    };
    // Each list has its own address: a film to see is never a viewing.
    async function sendList<T extends Listed>(address: string, list: T[], left_out: T[]) {
      let done = 0;
      let refusals = 0;
      while (done < list.length && !left.current) {
        show(before + done, refusals > 0);
        const chunk = list.slice(done, done + nextChunk(list, done));
        const answer = await post<Answer>(address, { rows: chunk });
        for (const index of answer.refused) left_out.push(chunk[index] as T);
        done += answer.processed;
        if (answer.retryAfter === undefined) {
          refusals = 0;
          continue;
        }
        refusals = answer.processed ? 1 : refusals + 1;
        if (refusals > patience) throw new Error('busy');
        show(before + done, true);
        await new Promise((resolve) => setTimeout(resolve, (answer.retryAfter as number) * 1000));
      }
      before += done;
    }
    await sendList('/api/import', rows, refused);
    await sendList('/api/watchlist', toSee, missed);
    show(
      before,
      false,
      rows.some((row) => row.undated && !refused.includes(row)),
    );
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
      if (rows) await send(rows, archive?.toSee ?? []);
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
    const added = progress.viewings - progress.refused.length;
    status = `Import terminé : ${added} sur ${progress.viewings} lignes dans votre journal.`;
    if (progress.toSee) {
      status += ` ${progress.toSee - progress.missed.length} sur ${progress.toSee} films dans « Films à voir ».`;
    }
    if (progress.undated) {
      status += ' Les films sans date qui manquaient à votre journal sont à la fin, en « Date inconnue ».';
    }
    if (skipped) status += ` ${noDiary}`;
  } else if (running && progress) {
    const wait = progress.waiting ? "TMDB est très sollicité, l'import reprend tout seul. " : '';
    status = `${wait}${progress.done} sur ${progress.viewings + progress.toSee} lignes traitées. Restez sur cette page.`;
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
        sont envoyés. De la liste à voir du .zip, seuls le titre et l'année le sont, et vous seul la voyez. Les dossiers
        «&nbsp;deleted&nbsp;» et «&nbsp;orphaned&nbsp;» du .zip ne sont pas importés. Importer deux fois n'ajoute rien
        en double.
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
        <progress aria-label="Avancement de l'import" max={progress.viewings + progress.toSee} value={progress.done} />
      )}
      <p role="status">{status}</p>
      {error && <p role="alert">{error}</p>}
      {finished && zipped && <p>Pas importés : les j’aime, les listes et les commentaires.</p>}
      {finished && progress.refused.length + progress.missed.length > 0 && (
        <>
          <h2 id="refused">Lignes non importées</h2>
          <p className="muted">
            Film introuvable ou ambigu, année ou date de visionnage absente, critique sans date qui n'a pas pu être
            gardée, ou ligne refusée par le journal. Ajoutez à la main ceux que vous avez vus, si besoin.
          </p>
          <ul className="refused" aria-labelledby="refused">
            {[...progress.refused, ...progress.missed].map((row, index) => (
              // The list is shown once and never reordered, and two rows may be the same.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <li key={index}>
                <span>{row.year ? `${row.name} (${row.year})` : row.name}</span>
                {index >= progress.refused.length && <span className="muted"> · liste à voir</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {finished && progress.toSee > 0 && (
        <p>
          <a href="/watchlist">Voir mes films à voir</a>
        </p>
      )}
      {finished && (
        <a className="action" href="/diary">
          Voir mon journal
        </a>
      )}
    </div>
  );
}
