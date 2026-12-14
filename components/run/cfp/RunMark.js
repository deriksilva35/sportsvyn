// components/run/cfp/RunMark.js - the team's mark on a Run · CFP / NFL player row: the same TeamMark the
// scoreboard draws (the helmet when lib/teams/headgear.js has one for this league + abbreviation, else
// TeamMark's own fallback). The rows carry the club's STORED abbreviation (teams.abbreviation), which is
// the headgear key; they carry no colours, so a club with no helmet gets TeamMark's abbreviation disc.
import TeamMark from '@/components/team/TeamMark';

export default function RunMark({ team = null, sport = 'cfb', size = 28 }) {
  if (!team) return null;
  return (
    <span className="cf-mk" data-mark={team}>
      <TeamMark abbr={team} leagueSlug={sport} size={size} title={team} />
    </span>
  );
}
