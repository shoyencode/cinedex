import { type FormEvent, useEffect, useRef, useState } from 'react';
import { post, sentence, sessionIsStale } from '../api';
import { nextChunk, type Row, readArchive, readExport } from '../letterboxd';
import { Poster } from '../Poster';
import { ZipError } from '../zip';
import { ChooseFilm } from './ChooseFilm';

type Reason = 'none' | 'several' | 'series' | 'values' | 'review';
type Film = { id: number; title: string; year: number | null; poster: string | null };
type Answer = { processed: number; refused: number[]; reasons: Reason[]; chosen: Film[]; retryAfter?: number };

type Listed = Pick<Row, 'name' | 'year' | 'undated'>;
type Refused = { row: Listed; reason: Reason };

/**
 * How far an import is. `viewings` rows go to the diary and `toSee` to the list of films to see; `refused` and
 * `missed` are those that did not reach them, `chosen` and `chosenToSee` the films of each that have namesakes.
 */
type Progress = {
  done: number;
  viewings: number;
  toSee: number;
  refused: Refused[];
  missed: Refused[];
  waiting: boolean;
  undated?: boolean;
  chosen?: Film[];
  chosenToSee?: Film[];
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
  series: 'c’est une série, et cinedex ne garde que les films.',
  values: "l'année, la date, la note ou la critique manque ou n'est pas acceptée par le journal.",
  review: "sa critique sans date n'a pas pu être gardée.",
};
const severalToSee = 'plusieurs films ont ce titre et cette année, et rien ne dit lequel vous voulez voir.';
const noTitle = "le titre ou l'année manque ou n'est pas accepté.";
// What a film to see says differently.
const toSeeReasons: Partial<Record<Reason, string>> = { values: noTitle, several: severalToSee };
const noDiary = "Le .zip n'a pas de diary.csv : les films de ratings.csv et watched.csv ne sont pas importés.";
/** Whether choosing the film by hand can settle a row: it has no film, or lacks the year that would name one. */
const choosable = ({ row, reason }: Refused) =>
  reason === 'none' || reason === 'several' || (reason === 'values' && !/^\d{4}$/.test(row.year));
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
    const refused: Refused[] = [];
    const missed: Refused[] = [];
    const chosen = new Map<number, Film>();
    const chosenToSee = new Map<number, Film>();
    let before = 0;
    const show = (done: number, waiting: boolean, end?: Pick<Progress, 'undated' | 'chosen' | 'chosenToSee'>) => {
      const counts = { viewings: rows.length, toSee: toSee.length, refused: [...refused], missed: [...missed] };
      setProgress({ done, waiting, ...counts, ...end });
    };
    // Each list has its own address: a film to see is never a viewing.
    async function sendList(address: string, list: Listed[], leftOut: Refused[], namesakes: Map<number, Film>) {
      let done = 0;
      let refusals = 0;
      while (done < list.length && !left.current) {
        show(before + done, refusals > 0);
        const chunk = list.slice(done, done + nextChunk(list, done));
        const answer = await post<Answer>(address, { rows: chunk });
        answer.refused.forEach((index, at) => {
          leftOut.push({ row: chunk[index] as Listed, reason: answer.reasons[at] as Reason });
        });
        for (const film of answer.chosen) namesakes.set(film.id, film);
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
    await sendList('/api/import', rows, refused, chosen);
    await sendList('/api/watchlist', toSee, missed, chosenToSee);
    const out = new Set(refused.map(({ row }) => row));
    show(before, false, {
      undated: rows.some((row) => row.undated && !out.has(row)),
      chosen: [...chosen.values()],
      chosenToSee: [...chosenToSee.values()],
    });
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
  const checks = finished
    ? [
        ...(progress.chosen ?? []).map((film) => ({ film, toSee: false })),
        ...(progress.chosenToSee ?? []).map((film) => ({ film, toSee: true })),
      ]
    : [];
  let status = '';
  if (finished) {
    const added = progress.viewings - progress.refused.length;
    status = `Import terminé : ${added} sur ${progress.viewings} lignes dans votre journal.`;
    if (progress.toSee) {
      status += ` ${progress.toSee - progress.missed.length} sur ${progress.toSee} films dans «\u00a0Films à voir\u00a0».`;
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
      {finished && checks.length > 0 && (
        <>
          <h2 id="chosen">Films à vérifier</h2>
          <p className="muted">
            Le titre ou l'année ne désignaient pas un seul film avec certitude : voici celui qui a été choisi. Si ce
            n'est pas le vôtre,
            {progress.chosen?.length ? ' supprimez-le de votre journal et ajoutez le bon à la main.' : ' retirez-le.'}
            {!!progress.chosen?.length && !!progress.chosenToSee?.length && (
              <> Un film de la liste à voir se retire de «&nbsp;Films à voir&nbsp;».</>
            )}
          </p>
          <ul className="chosen" aria-labelledby="chosen">
            {checks.map(({ film, toSee }) => (
              <li key={`${film.id} ${toSee}`}>
                <Poster address={film.poster} />
                <span>
                  {film.year ? `${film.title} (${film.year})` : film.title}
                  {toSee && <span className="muted"> · liste à voir</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {finished && progress.refused.length + progress.missed.length > 0 && (
        <>
          <h2 id="refused">Lignes non importées</h2>
          <p className="muted">
            {progress.missed.length
              ? 'Choisissez le film tant que cette page est ouverte, ou ajoutez à la main ceux que vous avez vus.'
              : 'Choisissez le film tant que cette page est ouverte, ou ajoutez-les à la main si besoin.'}
          </p>
          <ul className="refused" aria-labelledby="refused">
            {[...progress.refused, ...progress.missed].map(({ row, reason }, index) => (
              // The list is shown once and never reordered, and two rows may be the same.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <li key={index}>
                <span>{row.year ? `${row.name} (${row.year})` : row.name}</span>
                {index >= progress.refused.length && <span className="muted"> · liste à voir</span>}
                <span className="muted">
                  {` : ${(index >= progress.refused.length && toSeeReasons[reason]) || reasons[reason]}`}
                </span>
                {choosable({ row, reason }) && (
                  <ChooseFilm row={row} toSee={index >= progress.refused.length} onSessionChanged={onSessionChanged} />
                )}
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
