# Privacy

_Last updated: version 4.7.0. The French version ([PRIVACY.md](PRIVACY.md)) is the reference._

Météo Charly requires no account and contains no advertising, no audience analytics and no tracker. There is no Météo Charly server: the app talks directly to the public services listed below, only to show what you ask for.

## Data kept on the phone
Spots (names, descriptions, coordinates, categories, lists, favourites, places to avoid), preferences, the last map view, the weather cache, and the forecasts and water points saved for offline use stay in the app's storage, on the phone. The public version starts with no built-in spots.

**Spot photos.** Photos you attach to a spot (6 at most) stay **on the phone only**, in the app's storage. Each one is resized and re-encoded when added: device metadata (including GPS position, model and date) is removed. They are never sent, nor included in the GPX export or when sharing a spot. The camera and the gallery are opened through Android, without the "Camera" permission or access to your other photos: the app only receives the pictures you take or choose. Deleting a spot keeps its photos for 30 days (in case you import it again), then erases them.

GPX import and export go through the Android file picker: nothing is sent elsewhere. Uninstalling the app or clearing its data erases this information; a GPX export lets you back it up. The full list of spots is never synchronised or sent as a whole.

## Location
On first launch, a screen explains what the location is used for before Android asks; you can answer "Later". After that, Android is asked for the GPS position only when you use a feature that needs it ("Locate me", "Where do we sleep tonight?", "Water", "Move", adding a spot at your position). It is never read in the background. If you have already allowed it, opening the app (to centre the map on you) and opening "Where do we sleep tonight?" read it quietly, without storing anything online.

**Recent trip (travel heading).** To suggest places in the direction you are travelling first, the app keeps **on the phone only** the positions obtained by these features and the "Go there" destinations: a few points rounded to about ten metres, for 14 days at most. This trace is never sent. You can turn the heading off (the "🧭 Cap" chip in the Dormir (sleep) tab) and erase the trace (À propos › Effacer, i.e. About › Erase). Coordinates may be sent to the services below to get the weather or nearby places.

## External services
| Service | What it receives | Why |
|---|---|---|
| [OpenFreeMap](https://openfreemap.org/) | Map areas displayed | Base map |
| [Open-Meteo](https://open-meteo.com/) (forecasts) | Coordinates of the places viewed, of your spots compared or downloaded for offline use, of your position when you use it | Weather forecasts |
| [Open-Meteo](https://open-meteo.com/) (geocoding) | Text of town searches | Place search |
| [Photon (komoot)](https://photon.komoot.io/) (OpenStreetMap data) | Text of searches, and the map centre rounded to about 100 m to rank nearby results first | Address and place search |
| [Postpass / Geofabrik](https://postpass.geofabrik.de/) (OpenStreetMap data) | Rectangle of the area searched | Water points (Water tab, and "Save the water" or "Download" in the Alerts & offline menu: squares of about 50 km around you or your spots), motorhome areas and campsites of "Where do we sleep tonight?", "Update this area" button of the areas (the European areas built into the app are shown without any request) |
| [Wikipedia](https://www.wikipedia.org/) | Coordinates of the centre of the area explored | Places to discover (Discover universe) |
| Chosen navigation app, or [Google Maps](https://maps.google.com/) in the browser otherwise | Chosen destination | "Go there" button |

**Weather alerts (optional).** If you turn them on, Android runs a check about every three hours that sends Open-Meteo the coordinates of the watched places (your favourites and those you chose to watch), then shows a local notification if a threshold is exceeded. If the option "Surveiller aussi là où je dors" (also watch where I sleep) is ticked (it is by default), it also sends the last point already kept on the phone for the travel heading — the last position obtained by the app or the "Y aller" destination — if it is less than 36 hours old, **rounded to about 1 km**. This check never reads your GPS position: without a new position, that point stops being sent after 36 hours. Unticking the option or clearing the trail (About › Clear) stops it. Turning alerts off (Plus › Alertes) stops everything.

As with any network request, these providers receive the IP address and the usual technical metadata. Their terms apply: [Open-Meteo](https://open-meteo.com/en/terms), [OpenFreeMap](https://openfreemap.org/), [Geofabrik](https://www.geofabrik.de/geofabrik/imprint.html), [Wikimedia](https://foundation.wikimedia.org/wiki/Policy:Privacy_policy), [Google](https://policies.google.com/privacy).

## Android permissions
- **Internet**: maps, forecasts, searches.
- **Location (precise or approximate)**: features listed above, when you ask.
- **Notifications**: weather alerts, if you turn them on.
- **Phone start-up**: reschedule the alerts after a restart, if they are on.

## Contact
Questions or requests: open an issue on [the project repository](https://github.com/sbsmpc/Meteo-Charly/issues).
