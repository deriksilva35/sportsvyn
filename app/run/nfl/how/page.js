/** /run/nfl/how - screen 6, How it works: the CFP's page (app/run/cfp/how) for sport 'nfl'. */

import CfpHowPage from '../../cfp/how/page';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'How it works · The Run · NFL - Sportsvyn' };

export default function NflHowPage(props) {
  return CfpHowPage({ ...props, sport: 'nfl' });
}
