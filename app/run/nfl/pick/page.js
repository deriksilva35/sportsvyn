/** /run/nfl/pick?slot= - screen 2, pick a player: the CFP's page (app/run/cfp/pick) for sport 'nfl'. */

import CfpPickPage from '../../cfp/pick/page';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Pick a player · The Run · NFL - Sportsvyn' };

export default function NflPickPage(props) {
  return CfpPickPage({ ...props, sport: 'nfl' });
}
