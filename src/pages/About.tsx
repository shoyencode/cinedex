export function About() {
  return (
    <>
      <h1>À propos</h1>
      <p className="brand">cinedex</p>
      <p>cinedex est un journal de films entre amis, sans but lucratif.</p>
      <h2>Films et affiches</h2>
      {/* TMDB's approved logo, unaltered, and smaller than our name. */}
      <img className="tmdb-logo" src="/tmdb-logo.svg" alt="Logo TMDB" />
      <p>Les informations sur les films et leurs affiches viennent de The Movie Database (TMDB).</p>
      <p lang="en">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      <p>Ce produit utilise l'API de TMDB, mais n'est ni approuvé ni certifié par TMDB.</p>
      <p>
        Les affiches sont chargées directement depuis TMDB, qui voit donc l'adresse IP de votre appareil. Le texte de
        vos recherches lui est transmis par le serveur de cinedex, sans votre nom.
      </p>
      <h2>Code source</h2>
      <p>
        cinedex est un logiciel libre, sous licence AGPL-3.0.{' '}
        <a href="https://github.com/shoyencode/cinedex">Voir le code source</a>
      </p>
    </>
  );
}
