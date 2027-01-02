# Design

The look is "Salle obscure": a dark cinema, posters first, amber for what can be done. The owner chose it, with ratings on stars.

Drawings of every screen and state: <https://claude.ai/artifact/2Tw1XvsYLPQnCBD475ZAxE>, page "Salle obscure". The canvas is private to the owner, so this file must be enough to build from. The page "B (non retenue)" is not to be built.

**This file only changes with the owner's approval.** `.github/CODEOWNERS` makes the gate wait for it.

## Principles

- Phone first (390 px wide), then large screens.
- Posters in the foreground: a screen about films shows them large.
- Dark theme only, whatever the setting of the device.
- Interface in French, in plain words. Acceptance tests rely on names and headings: keep them.
- Colours, spacing and sizes are variables of `src/style.css`. A new value goes there, never in a component.

## Colours

| Variable | Value | Use |
|---|---|---|
| `--background` | `#0b0a0c` | Page |
| `--surface` | `#18161b` | Cards, fields, round buttons |
| `--surface-raised` | `#221f26` | Loading placeholders |
| `--line` | `#26232a` | Separators only: too faint to outline a control |
| `--border` | `#77707c` | Outline of fields and secondary buttons (3.7:1 or more) |
| `--text` | `#f6f1e9` | Text (15:1 or more) |
| `--muted` | `#b5ada3` | Dates, hints (8:1 or more) |
| `--accent` | `#f5b83d` | Main action, links, stars, focus (10:1 or more) |
| `--on-accent` | `#16110a` | Text on amber (10.5:1) |
| `--error` | `#ff9d8a` | Outline of an error |
| `--error-surface` | `#2a1513` | Background of an error, with `--text` on it |

## Type

- Titles, film names, reviews (in italics) and the "cinedex" name: **Instrument Serif**.
- Everything else: **Inter**, 400, 500 and 600.
- Both are under the SIL Open Font License. cinedex serves the files itself: no request to a font service, which would learn each member's IP address. Fall back to Georgia and the system font.
- Sizes on a phone: screen title 2.4rem, section or film title 1.5 to 1.75rem, body 0.95rem, fields 1rem (smaller makes iOS zoom), details 0.8rem.

## Space and shape

- Steps of 4 px. Side margin of a screen: 20 px on a phone, 40 px on a large screen. Between blocks: 16 px.
- Radius: pill for buttons and the search field, 22 px for cards, 16 px for fields, 14 px for posters.
- Posters keep a 2:3 ratio.
- On a large screen, lists fill the width; screens of text and forms keep a column of 44rem or so, centred.

## Components

- **Buttons.** Main: amber pill, 52 px high. Secondary: transparent with `--border`. In a list of viewings: 44 px. One main button per screen.
- **Navigation, phone.** Bottom bar: Journal, a round amber "+" (name: "Ajouter un film"), Mes cartes, Membres. The current screen is marked with `aria-current="page"`.
- **Navigation, large screen** (from 60rem). Left column 264 px: "cinedex", "Ajouter un film", Journal, Mes cartes, Membres, Mon compte. The screen takes the rest of the window. The column stays in place while the screen scrolls (under 30rem of height, the whole page scrolls).
- **Account.** A screen, "Mon compte": the name, "Inviter un ami" in a card (owner only), then "Films à voir", "Mes catégories", "Mes appareils", "Importer depuis Letterboxd", "Mes données", "Confidentialité" and "À propos" as rows, then "Se déconnecter". On a phone, the round account button of the diary and of the members opens it; on a large screen, the last entry of the column does. Nothing has to be opened on the screen to find its buttons.
- **Friends.** Above the diary, one round initial per member, linking to their profile.
- **A viewing.** One item of the list "Films vus": poster, title, "Vu le 12 décembre 2026", stars with "4,5 / 5" (or "Sans note"), review, then on one's own review "Visible par tous les membres" or "Visible par vos amis", then "Modifier" and "Supprimer" on one's own diary only. The latest one sits in a card with a larger poster. Two columns or more on a large screen.
- **Search.** Field "Titre du film", no button: the results follow the typing, 400 ms after the last key, and Enter searches at once. With an empty field, the heading and list "Films populaires du moment". With a title, the list "Résultats", and the films found before stay while a new title is searched. A status line under the field, always in the page, says what loads and how many films were found ("1 film trouvé", "3 films trouvés"). A failure of the popular films is an alert of its own, shown only with an empty field. Both lists: two columns of posters on a phone, as many as fit on a large screen (10rem each or more: five at 1280 px, eight at 1900 px). On a large screen the title and the field stay at the top while the films scroll. The whole item leads to the page of the film, and its name contains "Voir le film".
- **Hearts.** Under a review of another member, on their profile and on the page of the film, a button with a heart and "2 cœurs": outlined, or filled and amber once given. Under one's own review, "2 cœurs" as plain text. A heart that is not saved leaves the button as it was, with "Le cœur n’a pas été enregistré. Réessayez.".
- **My cards.** One card per film rated and reviewed: poster, title, year, rarity. Two cards a row on a phone, as many as fit on a large screen (10rem each or more). The rarity is written ("Commune", "Peu commune", "Rare", "Très rare"), with one to four filled marks out of four that screen readers skip; "Très rare" also has an amber frame. With no average yet, or too few votes: "Rareté à venir", dashed frame. Cards are not buttons. Empty: "Aucune carte pour l'instant.", how to earn one, "Chercher un film à ajouter". Loading: four placeholders.
- **Member list.** Under "Tous les membres", one line per member: initial, name, then "Demander en ami", "Ami" with "Retirer" (the confirmation of the browser), "Demande envoyée" with "Annuler", "Demande reçue", or "Vous". Received requests sit above, in a card that says what accepting opens, with "Accepter" and "Refuser". Alone: a card "Aucun autre membre pour l'instant.". A failure is said on its line. On a large screen, a column as for text.
- **Page of a film.** Poster, title, "Sorti en 1998". A card "Note globale": "3,9 / 5" with its stars, "d'après TMDB" or "d'après les membres", then "Membres de cinedex : 4,2 / 5 (6 notes)" or "aucune note"; without enough ratings, "Pas encore assez de notes" and no number. Then "Carte à gagner : Rare" with its marks, gone once the card is owned, and "Noter et critiquer", always there: a film seen again is added that way. Under "Critiques", one card per review, friends' first, marked "Ami": author (link to the profile), stars with "4,5 / 5" (or "Sans note"), text; 20 at first, then "Voir plus de critiques". One's own stand apart, above the overall rating: "Votre critique", with who reads it and "Modifier". Back from the form, a status in an amber frame says "Carte gagnée", the rarity and "Voir mes cartes" if the card is new, otherwise "Enregistré dans votre journal.". No review: "Aucune critique pour l'instant.". While it loads, and when it fails, the title is "Film". On a large screen, the poster and "Retour à la recherche" on the left, the rest beside it, the reviews in as many columns of 24rem as fit.
- **Viewing form.** Poster and title, rating, "Date de visionnage", "Critique", "Qui peut lire cette critique ?" with "Tous les membres" (chosen for a new one) and "Mes amis", "Enregistrer". It leads back to where it was opened: the page of the film, or the diary.
- **Import from Letterboxd.** Two numbered steps (get the export, choose the .zip as it is), what is sent, what a .zip adds without a date and who sees it, the field "Fichier diary.csv ou reviews.csv, ou le .zip de Letterboxd" and "Importer". While it runs: a progress bar and a status "180 sur 500 lignes traitées", which also says when TMDB makes it wait. At the end: "Import terminé", a sentence on the viewings without a date or on a missing diary.csv, after a .zip a sentence on what it held that was not imported, how many films of its watchlist are on the list and "Voir mes films à voir", the list "Films à vérifier" (small poster, title, year) of the films chosen among several of the same title and year, the list "Lignes non importées" with name, year and the reason, and "Voir mon journal". A file that cannot be read, or a stopped import, is an alert that says what to do.
- **Films to see.** "Films à voir", from "Mon compte": a sentence saying that a removed film comes back with a new import, then the list in the columns of the search, each film with poster, title, year and "Retirer". A removal is announced. Empty: "Aucun film à voir pour l'instant." and "Importer depuis Letterboxd". Loading: four placeholders.
- **Delete.** The confirmation of the browser.
- **My categories.** One card per category: name, genres or "Tous les genres", "Modifier" (the card becomes its form) and "Supprimer". Below, the form "Nouvelle catégorie": name, "Tous les genres" or "Certains genres" with a box per genre, "Créer la catégorie".
- **Sharing categories.** Under the list, "Partager des catégories" opens a card: who can read the link, one box per category, "Créer le lien", then "Lien à partager" and "Copier le lien". Changing a box removes the link.
- **Proposed categories.** At the end of "Mes catégories", "Catégories proposées": one card per category with its name, genres and "Ajouter", or "Déjà dans vos catégories". A failure is said on its card.
- **A share link.** "Ajouter des catégories": one card per category with its box, name and genres ("Déjà dans vos catégories" when the name is taken), "Ajouter à mes catégories" and "Voir mes catégories". A broken link is an alert.
- **Categories on a viewing.** Under "Mes catégories", the rating stars of each category that applies, with its name; a deleted one says "Catégorie supprimée". As soon as one has a note, "Moyenne : 3,5 / 5" and stars that cannot be set take the place of the note, with "La moyenne de vos catégories remplace votre note." under smaller stars, at the same height. The note set by hand comes back when every score is cleared. A member with no category sees the form as before. A viewing lists its scores, "Image : 4 / 5".

## Rating stars

Five stars in half steps, from 0.5 to 5, or no note.

- A native `input type="range"` (0 to 5, step 0.5) lies over the stars, 230 by 52 px, named "Note", with `aria-valuetext` "4,5 sur 5" or "Sans note". Arrows, Home and End work on it. A tap or a drag on a star sets the note.
- A half star is narrower than a finger, so two round buttons of 48 px flank the stars: "Baisser d'une demi-étoile" and "Monter d'une demi-étoile". They reach every value without aiming.
- The value is also written as text, and announced when it changes.
- Where a note is only shown, the stars are hidden from screen readers and the text "4,5 / 5" says it.

## States

Every screen handles empty, loading and failed.

- **Empty:** a card with one sentence, and the next action when there is one ("Chercher un film à ajouter").
- **Loading:** a sentence with `role="status"`, above still placeholders shaped like what will come.
- **Failed:** `role="alert"`, what to do, and "Réessayer" when trying again can work.
- The screen keeps its title and the navigation in all three.

## Accessibility

- WCAG 2.2 AA. Text 4.5:1 (3:1 from 24 px), outlines of controls and focus 3:1.
- Touch targets of 44 px or more.
- Visible focus: 3 px amber outline, 3 px away.
- Meaning never rests on colour alone.
- Reduced motion when the device asks for it.
- A poster beside its title has no alternative text.
- Every screen is checked with `checkAccessibility`.

## TMDB credit

"À propos" keeps the sentences and the unaltered TMDB logo, smaller than the name "cinedex".
