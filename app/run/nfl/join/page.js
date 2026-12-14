/**
 * /run/nfl/join - The Run · NFL's Join step: the CFP's page (app/run/cfp/join) asked about sport 'nfl'.
 */

import RunJoinPage from '../../cfp/join/page';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Join · The Run · NFL - Sportsvyn' };

export default function NflJoinPage(props) {
  return RunJoinPage({ ...props, sport: 'nfl' });
}
