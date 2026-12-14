// components/coins/RulesLaunch.js - /coins/rules while the drawing is off (launch mode). The copy and the table
// are lib/coins/launchRules.js; nothing here is a placeholder.
import { launchSections, launchTable, LAUNCH_NOTICE, LAUNCH_ADDRESS } from '@/lib/coins/launchRules';

export default function RulesLaunch() {
  return (
    <>
      <p><b>How coins work</b></p>
      {launchSections().map((s) => (
        <section key={s.h}>
          <h2>{s.h}</h2>
          {s.p.map((t) => <p key={t}>{t}</p>)}
          {s.table && (
            <table>
              <thead><tr><th scope="col">Event</th><th scope="col">Points</th></tr></thead>
              <tbody>{launchTable().map(([e, p]) => <tr key={e}><td>{e}</td><td>{p}</td></tr>)}</tbody>
            </table>
          )}
        </section>
      ))}
      <p><b>{LAUNCH_NOTICE}</b></p>
      <p className="cn-addr">{LAUNCH_ADDRESS}</p>
    </>
  );
}
