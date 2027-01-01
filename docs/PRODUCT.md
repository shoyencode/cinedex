# What the project does

Outline validated by the owner. It only changes with their agreement.

1. **Goal**: keep a personal movie diary, rate films on several aspects, and earn one card per film.
2. **For whom**: you and your friends, by invitation. Profiles are visible between members. Opening to the public comes later.
3. **Diary**: search for a film, date it, rate it, write a review. Import the Letterboxd history.
4. **Categories**: each member creates their own, for all genres or only some. Share them by link and import those of others.
5. **Public categories**: a selection highlighted by the application, that anyone can add.
6. **Rating**: each category goes from 0.5 to 5 and counts equally. An empty category is ignored. The average is rounded to the nearest 0.5.
7. **Cards**: one per film rated with a review in the diary. The higher the average rating of the film, the rarer its card: TMDB's average, then the members' own once 20 of them have rated it. A collection to browse.
8. **Left out at the start**: free sign-up, app stores, trading and battling cards, money, series.
9. **Technologies**: React and Vite, a site that can be installed on a phone.
10. **Architecture and hosting**: Cloudflare, free tier, for the application and the database.
11. **Data**: films and posters from TMDB, with the source credited. As little personal data as possible, with export and account deletion.
12. **Design**: designed first for phones, in French, dark theme, posters in the foreground.
13. **Repository**: public, AGPL licence, non-profit.
14. **Sensitive points**: sign-in, privacy, TMDB terms of use, limits of the free tier.
15. **First missions**: acceptance tests, sign-in by invitation, then search and diary. Then: categories, cards, import.
