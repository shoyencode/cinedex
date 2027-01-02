/** What cinedex keeps about its members: to keep in step with docs/SECURITY.md. */
export function Privacy() {
  return (
    <>
      <h1>Confidentialité</h1>
      <h2>Ce que cinedex garde</h2>
      <p>
        Votre nom affiché, la partie publique de vos clés d'accès, vos visionnages, vos notes, vos catégories de
        notation, vos critiques, les cœurs que vous donnez à celles des autres, votre liste à voir, vos amis et les
        demandes d'ami envoyées ou reçues, et les films dont vous avez réservé une critique à vos amis. Un cookie vous
        garde connecté. Ni adresse e-mail, ni vrai nom, ni date de naissance, ni adresse IP, ni mesure d'audience.
      </p>
      <h2>Qui le voit</h2>
      <p>
        Les membres connectés voient votre nom, votre journal, vos notes (avec le nom de vos catégories) et vos
        critiques, sauf celles que vous réservez à vos amis : seuls vos amis et vous lisez ces critiques, et plus
        d'anciens amis. Le nombre de cœurs d'une critique est montré à qui peut la lire, jamais le nom de ceux qui les
        ont donnés. Votre liste à voir n'est montrée qu'à vous. Vos amis ne sont montrés qu'à vous, et une demande d'ami
        qu'aux deux personnes concernées. La personne qui héberge cinedex a accès à la base de données, chez Cloudflare.
        Un lien de partage de catégories montre leurs noms et leurs genres à toute personne qui le possède.
      </p>
      <p>
        Les affiches sont chargées directement depuis TMDB, qui voit l'adresse IP de votre appareil. Le texte de vos
        recherches, et les titres d'un import Letterboxd, lui sont transmis sans votre nom. Du .zip, votre appareil ne
        lit que diary.csv, reviews.csv, ratings.csv, watched.csv et watchlist.csv. Du fichier importé, cinedex ne reçoit
        que les titres, les années, les dates, les notes et les critiques, et n'en garde pas de copie.
      </p>
      <h2>Vos droits</h2>
      <p>
        Sur la page <a href="/data">Mes données</a>, vous pouvez télécharger une copie de vos données ou supprimer votre
        compte.
      </p>
      <h2>Après une suppression</h2>
      <p>
        Le compte et le journal sont supprimés aussitôt. Si vous avez réservé à vos amis la critique d'un film, cinedex
        retient ce film, même après la suppression de la critique ou du visionnage : les critiques de ce film importées
        ensuite restent réservées à vos amis. Cette information disparaît avec votre compte, ou quand vous faites passer
        une critique de ce film de « Mes amis » à « Tous les membres » et qu'aucune autre n'y est réservée à vos amis.
        Les sauvegardes de la base de données gardent encore les données supprimées pendant 7 jours, puis elles
        disparaissent. Les fiches des films restent : elles ne disent rien de vous.
      </p>
    </>
  );
}
