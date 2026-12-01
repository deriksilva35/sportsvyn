/**
 * /run/nfl - The Run · NFL, screen 1: your five. The CFP's screens (app/run/cfp)
 * asked about sport 'nfl': the same page body, its own round, its own RUN_NFL
 * gate (app/run/cfp/gate.js) - a closed door is the same 404.
 */

import CfpFivePage from '../cfp/page';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'The Run · NFL - Sportsvyn' };

export default function NflFivePage(props) {
  return CfpFivePage({ ...props, sport: 'nfl' });
}
