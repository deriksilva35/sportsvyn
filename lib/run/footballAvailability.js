// lib/run/footballAvailability.js - the player card's availability rule. It LIVES IN crew/lib/footballAvailability.mjs
// (crew/lib is installed on its own and may not import the app; the app imports the crew copy instead, so the card's
// amber line and the Watcher's cfp-status `missed:` list are the same function).
export { availabilityOf, availabilityLine, summaryLine } from '../../crew/lib/footballAvailability.mjs';
