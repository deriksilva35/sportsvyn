/** /run/nfl/board?league=<id> - screen 4, the board: the CFP's page (app/run/cfp/board) for sport 'nfl'. */

import CfpBoardPage from '../../cfp/board/page';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Board · The Run · NFL - Sportsvyn' };

export default function NflBoardPage(props) {
  return CfpBoardPage({ ...props, sport: 'nfl' });
}
