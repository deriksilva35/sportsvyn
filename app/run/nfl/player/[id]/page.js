/** /run/nfl/player/[id]?slot= - screen 3, the player card: the CFP's page for sport 'nfl'. */

import CfpPlayerPage from '../../../cfp/player/[id]/page';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Player · The Run · NFL - Sportsvyn' };

export default function NflPlayerPage(props) {
  return CfpPlayerPage({ ...props, sport: 'nfl' });
}
