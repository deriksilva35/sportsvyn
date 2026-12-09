'use client';

// components/bracketGame/ScrollToRound.js - on load, scroll the Bracket tab's tree sideways so the round in
// view is the first column. No render of its own; a scroll that fails (no such column) is nothing.

import { useEffect, useRef } from 'react';

export default function ScrollToRound({ round = null }) {
  const ref = useRef(null);
  useEffect(() => {
    const scroller = ref.current?.parentElement;
    const col = round ? scroller?.querySelector(`[data-round="${round}"]`) : null;
    if (scroller && col) scroller.scrollLeft = col.offsetLeft - scroller.offsetLeft;
  }, [round]);
  return <span ref={ref} hidden data-scroll-to={round ?? ''} />;
}
