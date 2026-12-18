/* Google Maps BROWSER key (optional).
   Recommended: leave this empty and set GOOGLE_MAPS_BROWSER_KEY in server/.env - the site then reads it from /api/public-config,
   so the key is not stored in the Git repository. Either way the key is visible to browsers (that is how Maps JavaScript works),
   so in Google Cloud console restrict it: Application restrictions > Websites > your Vercel domain(s) and localhost,
   API restrictions > Maps JavaScript API only. Without any key the site uses OpenStreetMap. */
window.GOOGLE_MAPS_KEY = window.GOOGLE_MAPS_KEY || '';
