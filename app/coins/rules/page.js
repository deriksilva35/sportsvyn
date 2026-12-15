// app/coins/rules/page.js - the coin rules (coins-2 B7). LAUNCH MODE (COINS=on, COINS_DRAW off): only what coins
// are and how they are earned (components/coins/RulesLaunch.js, copy in lib/coins/launchRules.js) - no official
// rules, no placeholders. With COINS_DRAW=on: the full official rules (components/coins/RulesFull.js).
// 404 unless COINS=on. Hyphens only.

import { notFound } from 'next/navigation';
import Link from 'next/link';
import GlobalHeaderServer from '@/components/GlobalHeaderServer';
import SiteFooter from '@/components/SiteFooter';
import { coinsEnabled, coinsDrawEnabled } from '@/lib/coins/mint';
import RulesFull from '@/components/coins/RulesFull';
import RulesLaunch from '@/components/coins/RulesLaunch';
import { resolveShellMode } from '@/lib/shell/shell';
import '@/components/coins/coins.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Coins - Rules - Sportsvyn' };

export default async function RulesPage() {
  if (!coinsEnabled()) notFound();
  const isShell = await resolveShellMode().catch(() => false);
  return (
    <div data-surface="ink">
      <GlobalHeaderServer activeNav="games" />
      <main className="cn cn-rules">
        <div className="cn-top"><Link href="/coins">The Drum</Link><h1 className="cn-mono">{coinsDrawEnabled() ? 'OFFICIAL RULES' : 'HOW COINS WORK'}</h1><span /></div>
        {coinsDrawEnabled() ? <RulesFull /> : <RulesLaunch />}
      </main>
      {!isShell && <SiteFooter />}
    </div>
  );
}
