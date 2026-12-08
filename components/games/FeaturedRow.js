// components/games/FeaturedRow.js - Play's FEATURED section (mock B, docs/design/mocks/featured-b.dc.html):
// a pink header ("COLLEGE FOOTBALL PLAYOFF" · "Free · N games"), then one card per featured game
// (lib/featured.js): pink name bar (white stroke icon + name), one sentence, a date line, a button.
// The whole card is the link. Stacked at 390px, side by side from 720px. Nothing to show, nothing drawn. PURE.
import Link from 'next/link';

const ICONS = {
  bracket: <path d="M3 4h5v6h5M3 22h5v-6h5M13 10v6M13 13h4M17 8h6v10h-6z" />,
  football: <><ellipse cx="13" cy="13" rx="10" ry="6" transform="rotate(-35 13 13)" /><path d="M10 16l6-6M11 12l3 3M13 10l3 3" /></>,
};

export function FeaturedIcon({ name }) {
  const body = ICONS[name];
  if (!body) return null;
  return (
    <svg className="pl-fb-i" width="26" height="26" viewBox="0 0 26 26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">{body}</svg>
  );
}

export default function FeaturedRow({ items = [], label = 'COLLEGE FOOTBALL PLAYOFF' }) {
  if (!items?.length) return null;
  return (
    <section className="pl-fb" aria-label={label} data-featured={items.length}>
      <div className="pl-fb-h">
        <span className="pl-fb-dot" aria-hidden="true" />
        <span className="pl-fb-l">{label}</span>
        <span className="pl-fb-n">Free &middot; {items.length} {items.length === 1 ? 'game' : 'games'}</span>
      </div>
      <div className="pl-fb-g">
        {items.map((f) => (
          <Link key={f.key} href={f.href} className="pl-fb-c" data-featured-key={f.key}>
            <span className="pl-fb-bar"><FeaturedIcon name={f.icon} /><span className="pl-fb-name">{f.name}</span></span>
            <span className="pl-fb-body">
              <span className="pl-fb-s">{f.sentence}</span>
              <span className="pl-fb-row">
                <span className="pl-fb-d">{f.date}</span>
                <span className={`pl-fb-b pl-fb-b--${f.button?.tone === 'outline' ? 'outline' : 'volt'}`} data-button={f.button?.label}>
                  {f.button?.label} <span aria-hidden="true">&rarr;</span>
                </span>
              </span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
