// components/run/cfp/CfpHow.js - screen 6, How it works: the five rules and
// the scoring card. PURE, and it types no number: the rules are worded off
// the sport registry and the card is lib/fantasy/scoring.js's Weekly PPR table
// (lib/run/cfpView.js cfpRules / scoringCard), so a retune of the Weekly
// retunes this page.

import { cfpRules, scoringCard } from '@/lib/run/cfpView';

export default function CfpHow({ rules = cfpRules(), card = scoringCard() }) {
  return (
    <>
      <div className="cf-sec"><h2>The rules</h2></div>
      <div className="cf-card">
        <ol className="cf-rules">
          {rules.map((r, i) => <li key={i} data-rule={i + 1}>{r}</li>)}
        </ol>
      </div>
      <div className="cf-sec"><h2>Scoring</h2><small>Weekly PPR</small></div>
      <div className="cf-card">
        <div className="cf-score" data-scoring="1">
          {card.flatMap((row) => [
            <div key={`${row.key}-l`} data-score-key={row.key}>{row.label}</div>,
            <div key={`${row.key}-v`} className="v" data-score-value={row.key}>{row.value}</div>,
          ])}
        </div>
      </div>
    </>
  );
}
