// components/bracketGame/BkMark.js - a club's mark wherever a team appears in The Bracket: the scoreboard's
// TeamMark (the CFB helmet when lib/teams/headgear.js has one for the STORED abbreviation, else TeamMark's
// two-tone circle from the club's colours, else its abbreviation disc). ~28px in pick rows and the
// champion, ~18px in the tree, the board and the tiebreak row. Nothing drawn for an unknown team.
import TeamMark from '@/components/team/TeamMark';

export default function BkMark({ team = null, size = 18 }) {
  if (!team || !team.abbr) return null;
  return (
    <span className="bk-mk" data-mark={team.abbr}>
      <TeamMark abbr={team.abbr} leagueSlug="cfb" size={size} title={team.name ?? team.abbr}
        primary={team.colors?.primary ?? null} secondary={team.colors?.secondary ?? null} />
    </span>
  );
}
