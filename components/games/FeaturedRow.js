// components/games/FeaturedRow.js - Play's FEATURED row: one pink chip per featured game
// (lib/featured.js). The whole chip is the link. Nothing to show, nothing drawn. PURE.
import Link from 'next/link';

export default function FeaturedRow({ items = [] }) {
  if (!items?.length) return null;
  return (
    <nav className="pl-feat" aria-label="Featured" data-featured={items.length}>
      {items.map((f) => (
        <Link key={f.key} href={f.href} className="pl-feat-c" data-featured-key={f.key}>
          <span className="pl-feat-t">
            <b className="pl-feat-n"><span aria-hidden="true">★ </span>{f.name}</b>
            <span className="pl-feat-s">{f.status}</span>
          </span>
          <span className="pl-feat-a" aria-hidden="true">→</span>
        </Link>
      ))}
    </nav>
  );
}
