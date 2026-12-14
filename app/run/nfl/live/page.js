/** /run/nfl/live?league=<id> - screen 5, the live round: the CFP's page (app/run/cfp/live) for sport 'nfl'. */

import CfpLivePage from '../../cfp/live/page';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Live · The Run · NFL - Sportsvyn' };

export default function NflLivePage(props) {
  return CfpLivePage({ ...props, sport: 'nfl' });
}
