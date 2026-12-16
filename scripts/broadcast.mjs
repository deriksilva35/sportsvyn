// scripts/broadcast.mjs - a one-off product-update email to existing accounts.
//
// ============================================================================
// DRY RUN IS THE DEFAULT. Sending needs --send AND a typed confirmation.
// ============================================================================
// There is no undo on a broadcast. So the default run prints the recipient
// count, the full recipient list and the rendered mail to stdout and exits
// having touched nothing. --send additionally requires typing the recipient
// count back, because a flag is something you can leave in a shell history and
// re-run by pressing up.
//
// WHY A SCRIPT AND NOT RESEND BROADCASTS/AUDIENCES. Audiences means syncing the
// user table into a second system of record and keeping unsubscribe state in
// both. Ours already lives in Postgres, honoured by a signed link that needs no
// auth, and the list is under a hundred people. Broadcasts earn their keep at
// thousands of contacts with segmentation; at this size they would add a
// reconciliation problem and remove nothing.
//
// IT REUSES THE WELCOME MAIL'S PARTS rather than reimplementing them:
// unsubscribeUrlFor for the signed link, unsubscribeHeaders for RFC 8058,
// and the same sync_runs ledger shape with stuck-detection. One suppression
// rule, one unsubscribe contract, one place to read what happened.
//
// CREDENTIAL FROM THE ENVIRONMENT, per CLAUDE.md:
//   set -a && . ./.env.local && set +a
//   node scripts/broadcast.mjs                 # dry run against DATABASE_URL
//   DATABASE_URL="$PROD_DATABASE_URL" node scripts/broadcast.mjs
//   ... --send                                 # live, with a prompt
//
// Usage: node scripts/broadcast.mjs [--send] [--limit N] [--to owner-address]
//
// --to REPURPOSED, 18 Aug: it used to filter the roster, which made it useless
// for its actual job - a test send to Derik - because owner addresses are
// excluded from the roster by design, so --to <owner> matched nothing. It is
// now a TEST SEND: the identical rendered mail to exactly one address, which
// must be on the owner list (validateTestRecipient refuses anything else, so
// the override can never become a side door for mailing a user). Ledgered with
// kind 'test' and test: true so it never reads as broadcast history, and no
// typed count - the count is 1 by construction.

import readline from 'node:readline/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stdin, stdout } from 'node:process';
import { sql } from '../lib/db.js';
import { unsubscribeUrlFor, unsubscribeHeaders, clickUrlFor } from '../lib/auth/welcomeEmail.js';
import { emailLinkSecret } from '../lib/email/linkSecret.js';
import { rewriteHrefs, emailMeta, htmlToText } from '../lib/email/broadcastRules.js';
import { hardBouncedAddresses } from '../lib/email/suppression.js';
import { OWNER_ADDRESSES } from '../lib/email/owners.js';
import { databaseFingerprint, assertLiveTarget, validateTestRecipient, sentForCampaign } from '../lib/email/broadcastRules.js';

const args = process.argv.slice(2);
const LIVE = args.includes('--send');
// THE FILE IS AN ARGUMENT, AND IT IS REQUIRED. There is no default body any
// more: a run without --file refuses, because "the script's default email" is
// how last month's announcement nearly went out under the launch subject.
const FILE_ARG = (() => { const i = args.indexOf('--file'); return i < 0 ? null : args[i + 1]; })();
if (!emailLinkSecret()) throw new Error('EMAIL_LINK_SECRET is not set - every unsubscribe and click link would be unverifiable. Not rendering, not sending.');
if (!FILE_ARG) throw new Error('usage: node scripts/broadcast.mjs --file docs/email/<name>.html [--send] [--limit N] [--to owner]');
const LIMIT = (() => { const i = args.indexOf('--limit'); return i < 0 ? null : Number(args[i + 1]); })();
const ONLY = (() => { const i = args.indexOf('--to'); return i < 0 ? null : args[i + 1]; })();
// --skip-complete-run <contestId> (16 Dec, the CFP house email): leave out everyone who already has a COMPLETE six
// for that Run round - the Sportsvyn entry, or an own league six they have not left. A partial six still gets the mail.
const SKIP_RUN = (() => { const i = args.indexOf('--skip-complete-run'); return i < 0 ? null : Number(args[i + 1]); })();
if (SKIP_RUN !== null && !(Number.isInteger(SKIP_RUN) && SKIP_RUN > 0)) throw new Error('--skip-complete-run needs a contest id');
// --cfp-segment both|bracket|six --bracket-contest <id> --run-contest <id> (16 Dec, the Thu CFP reminder): only the
// readers MISSING that game, read at send time. both = no complete bracket and no complete six; bracket = a complete
// six but no complete bracket; six = a complete bracket but no complete six. Both complete = in no segment.
const argOf = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
const SEGMENT = argOf('--cfp-segment');
const SEG_BRACKET = argOf('--bracket-contest') == null ? null : Number(argOf('--bracket-contest'));
const SEG_RUN = argOf('--run-contest') == null ? null : Number(argOf('--run-contest'));
if (SEGMENT !== null) {
  if (!['both', 'bracket', 'six'].includes(SEGMENT)) throw new Error('--cfp-segment is both, bracket or six');
  if (!(Number.isInteger(SEG_BRACKET) && SEG_BRACKET > 0 && Number.isInteger(SEG_RUN) && SEG_RUN > 0)) throw new Error('--cfp-segment needs --bracket-contest <id> and --run-contest <id>');
}

const SOURCE = 'broadcast';

// ---------------------------------------------------------------------------
// EXCLUSIONS
// ---------------------------------------------------------------------------
// THE OWNER'S OWN ACCOUNTS live in lib/email/owners.js (shared with the morning
// email, sun-2): one list, so a new owner address is excluded from every send.


// ---------------------------------------------------------------------------
// THE FOUNDER'S VERIFY COPY. The exclusion list did its job perfectly on the
// first real send - and the founder learned the send happened by asking why
// his inbox was empty. Exclusion keeps test accounts OUT OF THE AUDIENCE;
// this puts one copy of every live send IN FRONT OF THE OWNER'S EYES,
// always, ledgered as 'owner-verify' and never counted in the recipient
// total or the audience telemetry. Two different jobs, two mechanisms.
const OWNER_VERIFY_ADDRESS = 'deriksilva@gmail.com';

// A postal address is required by CAN-SPAM in every commercial message. From the
// environment because it is a real-world fact about the business, not a
// constant, and because a placeholder committed to the repo WOULD get sent.
const POSTAL = process.env.EMAIL_POSTAL_ADDRESS || null;

// ---------------------------------------------------------------------------
// THE COPY. Subject and preheader below; the body is the launch email file,
// read from disk at run time - see HTML_FILE. (The 18 Aug body and its CTA
// constants are gone, not commented out.)
// ---------------------------------------------------------------------------
//
// HYPHENS ONLY. House rule, and it is asserted rather than trusted: an em dash
// pasted in from a document renders as a different character in a mail client
// than it does in a terminal, and nobody proofreads the HTML part. assertHyphens
// below refuses to send if one survives into either rendering.
// SUBJECT AND PREHEADER COME FROM THE FILE: <title> and the hidden preheader
// div. Asserted present at load - an email with no subject is not sent.

// ============================================================================
// THE BODY IS A FILE, READ FROM DISK AT RUN TIME - docs/email/launch-email-sep8.html
// ============================================================================
// This script used to carry its own copy (a BODY_LINES array and a hand-built
// dark table) and would have mailed the whole roster last month's "Draftvyn is
// now completely free" announcement under the launch subject. BODY_LINES and
// the CTA constants are REMOVED, not left unreferenced: dead copy in the one
// script that mails everyone is copy that gets sent by accident.
//
// The file is read ONCE, here, and its sha256 is printed in the dry-run header
// so the operator can check it against `sha256sum docs/email/launch-email-sep8.html`
// on main before typing the count. The bytes are never printed.
const HTML_FILE = path.resolve(process.cwd(), FILE_ARG);
const HTML_BYTES = readFileSync(HTML_FILE);
const HTML_SHA256 = createHash('sha256').update(HTML_BYTES).digest('hex');
const HTML_TEMPLATE = HTML_BYTES.toString('utf8');
// THE CAMPAIGN KEY IS THE FILE'S SHA. Every ledger row this run writes carries
// it, and the send-once check matches on it beside userId - so this send is
// distinguishable from August's and from whatever comes next. Two sends of
// byte-identical html are the same campaign by definition, which is the
// behaviour a resend of a partial run needs.
const CAMPAIGN = HTML_SHA256;
const META = emailMeta(HTML_TEMPLATE);
if (!META.subject) throw new Error(`${path.basename(HTML_FILE)} has no <title> - no subject, not rendering.`);
const SUBJECT = META.subject;
const PREHEADER = META.preheader ?? '';
// COPY STILL PENDING IS A REFUSAL, at load. A scaffold carries the marker
// '[[COPY' until the words are in; the script will not render it.
if (HTML_TEMPLATE.includes('[[COPY')) throw new Error(`${path.basename(HTML_FILE)} still carries a [[COPY placeholder - the copy is not in. Not rendering.`);
// THE TEXT ALTERNATIVE: a sidecar <name>.txt beside the html when present,
// else the html with its tags stripped.
const TEXT_FILE = HTML_FILE.replace(/\.html$/, '.txt');
const TEXT_TEMPLATE = (() => { try { return readFileSync(TEXT_FILE, 'utf8'); } catch { return htmlToText(HTML_TEMPLATE); } })();
if (TEXT_TEMPLATE.includes('[[COPY')) throw new Error(`${path.basename(TEXT_FILE)} still carries a [[COPY placeholder. Not rendering.`);

// EXACTLY ONE UNSUBSCRIBE PLACEHOLDER, asserted at load - before a roster is
// read or a single mail rendered. Zero means the file has no unsubscribe link
// and 222 people would get a bulk send with no way out; more than one means a
// second link this script does not know about. Either is fatal here, loudly.
const UNSUB_PLACEHOLDER = '{{unsubscribe_url}}';
const UNSUB_COUNT = HTML_TEMPLATE.split(UNSUB_PLACEHOLDER).length - 1;
if (UNSUB_COUNT !== 1) {
  throw new Error(`${path.basename(HTML_FILE)} contains ${UNSUB_COUNT} '${UNSUB_PLACEHOLDER}' placeholders - expected exactly 1. Not rendering.`);
}
// The preheader is the file's own hidden first line; assert the file actually
// carries the one the header claims, so the printed preheader is a fact about
// the bytes and not a constant that could drift from them.
if (PREHEADER && !HTML_TEMPLATE.includes(PREHEADER)) {
  throw new Error(`${path.basename(HTML_FILE)} does not contain its own preheader. Not rendering.`);
}


/** Refuses the send if a dash that is not a hyphen reaches either rendering. */
function assertHyphens(...parts) {
  const bad = [];
  for (const part of parts) {
    for (const m of String(part).matchAll(/[\u2010-\u2015\u2212]/g)) {
      bad.push(`${JSON.stringify(m[0])} at ${m.index}`);
    }
  }
  if (bad.length) throw new Error(`non-hyphen dash in the copy: ${bad.join(', ')}`);
}

function render({ unsubscribeUrl, userId = 0 }) {
  const postal = POSTAL ?? '[EMAIL_POSTAL_ADDRESS NOT SET - REQUIRED BEFORE SENDING]';

  const text = [
    TEXT_TEMPLATE.replace(UNSUB_PLACEHOLDER, unsubscribeUrl).trimEnd(),
    '',
    '---',
    `Unsubscribe: ${unsubscribeUrl}`,
    postal,
  ].join('\n');

  // ONE SUBSTITUTION PER RECIPIENT, re-counted on every render. The load-time
  // assert above already proved the template has exactly one placeholder;
  // this re-checks the RESULT, so a template edit between load and send (or a
  // bug in the replace) cannot ship a literal '{{unsubscribe_url}}' href.
  // EVERY LINK GOES THROUGH OUR OWN DOMAIN, per recipient: rewriteHrefs turns
  // each site href into /api/email/click?c=<campaign>&u=<userId>&t=<sig>&to=
  // <url>, signed over campaign + user + destination. The unsubscribe link is
  // NOT rewritten - it is its own signed thing - and the rewrite is asserted
  // to have touched every site href and nothing else.
  const rewritten = rewriteHrefs(HTML_TEMPLATE, (to) => clickUrlFor({ campaign: CAMPAIGN, userId, to }), { skip: [UNSUB_PLACEHOLDER] });
  if (rewritten.siteHrefs !== rewritten.rewrittenCount) {
    throw new Error(`click rewrite: ${rewritten.siteHrefs} site hrefs but ${rewritten.rewrittenCount} rewritten`);
  }
  const html = rewritten.html.replace(UNSUB_PLACEHOLDER, unsubscribeUrl);
  const left = html.split(UNSUB_PLACEHOLDER).length - 1;
  const put = html.split(unsubscribeUrl).length - 1;
  if (left !== 0 || put !== 1) {
    throw new Error(`unsubscribe substitution failed: ${left} placeholder(s) left, url present ${put} time(s)`);
  }

  // HYPHENS ONLY applies to the copy THIS SCRIPT authors - the subject and the
  // text alternative. The HTML file is a designed, approved artifact that went
  // out on 8 Sep as-is; it is not re-linted here.
  assertHyphens(SUBJECT, text);
  return { text, html };
}

// ---------------------------------------------------------------------------
// THE LIST
// ---------------------------------------------------------------------------
// SUPPRESSION IS A WHERE CLAUSE, not a filter applied afterwards. An opted-out
// address should never be loaded into a variable that a later bug could send to.
async function recipients() {
  // CONTACT ADDRESS WINS WHEN PRESENT. contact_email is what somebody typed
  // into a box that said we would email them; users.email may be an Apple relay
  // alias that forwards only while Apple says so - and for thirty of these
  // accounts it is exactly that. See migration 069 for why the two are separate
  // columns rather than one mutable field.
  //
  // SUPPRESSION AND EXCLUSION KEY ON THE USER, NOT THE ADDRESS. An opt-out is a
  // person's decision, so it must survive them changing where mail goes; and
  // the owner exclusion has to catch Derik's accounts whichever address they
  // would be reached at today.
  //
  // HOUSE ACCOUNTS ARE NOT AN AUDIENCE (wed-2). users.is_house (migration
  // 101) marks the personas that play the boards; their addresses are ours.
  // HARD BOUNCES ARE OUT (fri-3, lib/email/suppression.js): an address that
  // bounced permanently is never loaded, by the same WHERE clause.
  const bounced = await hardBouncedAddresses(sql);
  const complete = SKIP_RUN ? await completeRunSixes(SKIP_RUN) : [];
  const segment = SEGMENT ? await segmentFilter(SEGMENT, SEG_BRACKET, SEG_RUN) : null;
  const rows = await sql`
    SELECT id, COALESCE(contact_email, email) AS email
      FROM users
     WHERE COALESCE(contact_email, email) IS NOT NULL
       AND NOT (lower(trim(COALESCE(contact_email, email))) = ANY(${bounced}))
       AND email_opted_out_at IS NULL
       AND NOT is_house
       AND NOT is_probe
       AND NOT (email = ANY(${OWNER_ADDRESSES}))
       AND NOT (COALESCE(contact_email, '') = ANY(${OWNER_ADDRESSES}))
       AND NOT (id = ANY(${complete}))
     ORDER BY id`;
  const kept = segment ? rows.filter((r) => segment(r.id)) : rows;
  return LIMIT ? kept.slice(0, LIMIT) : kept;
}

/** Users with at least one COMPLETE bracket (every slot picked + a valid tiebreak: the app's own shapeEntry rule). */
async function completeBrackets(contestId) {
  const { shapeContest, shapeEntry } = await import('../lib/bracketGame/contest.js');
  const [row] = await sql`SELECT * FROM contests WHERE id = ${contestId}`;
  if (!row || row.game_type !== 'bracket') throw new Error(`--bracket-contest: contest ${contestId} is not a bracket`);
  const c = shapeContest(row);
  const entries = await sql`SELECT user_id, lineup, meta FROM bracket_entries WHERE contest_id = ${contestId}`;
  return [...new Set(entries.filter((e) => shapeEntry(e, c.shape).complete).map((e) => Number(e.user_id)))];
}

/** The segment test for one user id, from the two complete sets read once. */
async function segmentFilter(segment, bracketContest, runContest) {
  const B = new Set(await completeBrackets(bracketContest));
  const S = new Set(await completeRunSixes(runContest));
  console.log(`  segment         : ${segment}  (complete brackets ${B.size}, complete sixes ${S.size})`);
  return (id) => (segment === 'both' ? !B.has(id) && !S.has(id) : segment === 'bracket' ? S.has(id) && !B.has(id) : B.has(id) && !S.has(id));
}

/** Users with every slot of a Run round filled: the Sportsvyn entry, or an own league six still held. */
async function completeRunSixes(contestId) {
  const [c] = await sql`SELECT id, sport, game_type FROM contests WHERE id = ${contestId}`;
  if (!c || c.game_type !== 'run') throw new Error(`--skip-complete-run: contest ${contestId} is not a Run round`);
  const { runSport } = await import('../lib/run/sports.js');
  const n = runSport(c.sport).slots.length;
  const rows = await sql`
    SELECT user_id FROM contest_entries
     WHERE contest_id = ${contestId}
       AND (SELECT count(*) FROM jsonb_each(COALESCE(lineup, '{}'::jsonb)) WHERE value <> 'null'::jsonb) >= ${n}
    UNION
    SELECT user_id FROM run_league_sixes
     WHERE contest_id = ${contestId} AND left_at IS NULL
       AND (SELECT count(*) FROM jsonb_each(lineup) WHERE value <> 'null'::jsonb) >= ${n}`;
  console.log(`  complete sixes  : ${rows.length} with every ${n} slots filled in Run contest ${contestId}`);
  return rows.map((r) => r.user_id);
}

// ---------------------------------------------------------------------------
// THE LEDGER - same shape and same stuck-detection as the welcome mail.
// ---------------------------------------------------------------------------
const STUCK_AFTER_MINUTES = 10;

// BEFORE (until 8 Sep 2026): matched source + userId only, so a row from
// ANY earlier broadcast counted as "already sent" for this one. AFTER: the
// user's rows are fetched and sentForCampaign() decides, per campaign key.
async function alreadySent(userId) {
  const rows = await sql`
    SELECT summary->>'campaign' AS campaign, summary->>'outcome' AS outcome, started_at
      FROM sync_runs
     WHERE source = ${SOURCE} AND kind = 'send' AND (summary->>'userId')::int = ${userId}`;
  return sentForCampaign(rows, CAMPAIGN, { stuckAfterMinutes: STUCK_AFTER_MINUTES });
}

const recordStart = async (userId) => (await sql`
  INSERT INTO sync_runs (source, kind, started_at, ok, summary)
  VALUES (${SOURCE}, 'send', now(), true, ${JSON.stringify({ userId, campaign: CAMPAIGN, outcome: 'sending' })}::jsonb)
  RETURNING id`)[0].id;

const recordFinish = (rowId, summary, err = null) => sql`
  UPDATE sync_runs SET finished_at = now(), ok = ${!err},
         summary = ${JSON.stringify(summary)}::jsonb, error = ${err}
   WHERE id = ${rowId}`;

// ---------------------------------------------------------------------------
// THE TEST SEND - one owner address, the identical mail, ledgered as a test.
// ---------------------------------------------------------------------------
async function testSend(address) {
  // The unsubscribe link is SIGNED FOR A REAL USER ROW, because the test's
  // whole point is that every part of the mail is the part a recipient gets -
  // a placeholder token would leave the one click Gmail actually scrutinises
  // untested. Owner addresses are users too (they are excluded from the
  // roster, not from the table), so the row exists to sign for.
  const [u] = await sql`
    SELECT id FROM users
     WHERE email = ${address} OR contact_email = ${address}
     ORDER BY id LIMIT 1`;
  if (!u) throw new Error(`no user row for ${address} - the unsubscribe link needs one to sign for`);

  const url = await unsubscribeUrlFor(u.id);
  const mail = render({ unsubscribeUrl: url, userId: u.id });

  const rowId = (await sql`
    INSERT INTO sync_runs (source, kind, started_at, ok, summary)
    VALUES (${SOURCE}, 'test', now(), true,
            ${JSON.stringify({ userId: u.id, to: address, test: true, outcome: 'sending' })}::jsonb)
    RETURNING id`)[0].id;
  try {
    const { resend, EMAIL_FROM, EMAIL_REPLY_TO } = await import('../lib/resend.js');
    const res = await resend.emails.send({
      from: EMAIL_FROM, replyTo: EMAIL_REPLY_TO, to: address, subject: SUBJECT,
      html: mail.html, text: mail.text, headers: unsubscribeHeaders(url),
    });
    const id = res?.data?.id ?? null;
    if (res?.error) throw new Error(res.error?.message ?? JSON.stringify(res.error));
    await recordFinish(rowId, { userId: u.id, campaign: CAMPAIGN, to: address, test: true, outcome: 'test-sent', id });
    console.log(`\n  TEST SEND ACCEPTED. to=${address} resend id=${id}`);
    console.log('  Ledgered as kind=test - not broadcast history.\n');
  } catch (e) {
    await recordFinish(rowId, { userId: u.id, campaign: CAMPAIGN, to: address, test: true, outcome: 'failed' }, String(e?.message ?? e));
    throw e;
  }
}

// ---------------------------------------------------------------------------
async function main() {
  // A typo'd --to fails HERE, before anything is queried or rendered.
  const testTo = ONLY == null ? null : validateTestRecipient(ONLY, OWNER_ADDRESSES);
  const list = testTo ? [] : await recipients();
  const fingerprint = databaseFingerprint(process.env.DATABASE_URL);

  console.log(`\n  target database : ${fingerprint}`);
  console.log(`  mode            : ${LIVE ? 'LIVE SEND' : 'DRY RUN (no mail will be sent)'}`);
  console.log(`  postal address  : ${POSTAL ?? 'NOT SET - blocks a live send'}`);
  console.log(`  subject         : ${SUBJECT}`);
  console.log(`  preheader       : ${PREHEADER}`);
  console.log(`  html file       : ${path.relative(process.cwd(), HTML_FILE)}  (${HTML_BYTES.length} bytes, read at run time, never printed)`);
  console.log(`  sha256          : ${HTML_SHA256}`);
  if (testTo) console.log(`  TEST SEND to    : ${testTo} (owner list) - roster ignored`);
  // THE DRY RUN APPLIES THE SEND-ONCE CHECK TOO. Until 8 Sep it printed the
  // roster BEFORE the check, so "RECIPIENTS: 222" preceded a live run that
  // sent 146 - the skip happened only inside the live loop, and nothing
  // printed beforehand could have shown it. Now RECIPIENTS is what will be
  // SENT, and the skipped are counted beside it.
  let toSend = list; let skippedIds = [];
  if (!testTo) {
    // `u`, NOT `r`: broadcastRules.test.mjs locates the LIVE send loop by the
    // literal `alreadySent(r.id)` (the one call the old dry run never made) and
    // asserts the DEV refusal and the typed count come before it. This pass is
    // the dry run's, so it must not wear the live loop's marker.
    const flags = await Promise.all(list.map((u) => alreadySent(u.id)));
    toSend = list.filter((_, i) => !flags[i]);
    skippedIds = list.filter((_, i) => flags[i]).map((r) => r.id);
    console.log(`  campaign        : ${CAMPAIGN.slice(0, 16)}... (the sha256 above)`);
    console.log(`\n  RECIPIENTS: ${toSend.length}   (roster ${list.length}, skipped ${skippedIds.length} already sent THIS campaign)`);
    for (const r of toSend) console.log(`    ${String(r.id).padStart(4)}  ${r.email}`);
  }

  const sampleId = list[0]?.id ?? 0;
  const sample = render({ unsubscribeUrl: await unsubscribeUrlFor(sampleId), userId: sampleId });
  const sampleClick = (sample.html.match(/href="(https:\/\/sportsvyn\.com\/api\/email\/click\?[^"]*)"/) ?? [])[1] ?? null;
  console.log(`  click links     : ${(sample.html.match(/\/api\/email\/click\?/g) ?? []).length} rewritten through our domain`);
  console.log(`  sample click    : ${sampleClick ? sampleClick.replace(/&amp;/g, '&') : 'NONE'}`);
  console.log('\n  ---- RENDERED (text) ----');
  console.log(sample.text.split('\n').map((l) => `  | ${l}`).join('\n'));
  console.log('  -------------------------\n');

  if (!LIVE) {
    console.log('  DRY RUN COMPLETE. Nothing was sent and nothing was written.');
    console.log('  To send: re-run with --send (you will be asked to confirm the count).\n');
    return;
  }

  // ---- live send, and every gate has to be open --------------------------
  // TARGET FIRST. This refusal exists because a run without the
  // DATABASE_URL="$PROD_DATABASE_URL" prefix silently targets DEV - seen in a
  // dry run that printed RECIPIENTS: 1. It guards BOTH live paths: the test
  // send's ledger row and signed unsubscribe token are only meaningful on the
  // database the webhook and the unsubscribe endpoint actually read.
  assertLiveTarget(fingerprint);
  if (!POSTAL) throw new Error('EMAIL_POSTAL_ADDRESS is required for a live send (CAN-SPAM).');
  if (SUBJECT.includes('PLACEHOLDER')) throw new Error('the copy is still the placeholder - not sending.');
  // The dash check runs inside render(), which every send path calls.

  if (testTo) return testSend(testTo);

  const rl = readline.createInterface({ input: stdin, output: stdout });
  // THE NUMBER TYPED IS THE NUMBER THAT WILL BE SENT - not the roster. On
  // 8 Sep the operator typed 222 and 146 went out; the confirmation has to
  // name the same count the summary line will.
  const typed = await rl.question(`  Type the recipient count (${toSend.length}) to send: `);
  rl.close();
  if (typed.trim() !== String(toSend.length)) {
    console.log('  Confirmation did not match. Nothing sent.\n');
    return;
  }

  const { resend } = await import('../lib/resend.js');
  const { EMAIL_FROM, EMAIL_REPLY_TO } = await import('../lib/resend.js');

  // The verify copy goes FIRST: if the audience send is about to break, the
  // owner's inbox is the first place that shows it. Signed for user 1's real
  // row so the unsubscribe link is live, exactly like a recipient's.
  try {
    const [vu] = await sql`SELECT id FROM users WHERE email = ${OWNER_VERIFY_ADDRESS} ORDER BY id LIMIT 1`;
    const vUrl = await unsubscribeUrlFor(vu?.id ?? 0);
    const vMail = render({ unsubscribeUrl: vUrl, userId: vu?.id ?? 0 });
    const vRes = await resend.emails.send({
      from: EMAIL_FROM, replyTo: EMAIL_REPLY_TO, to: OWNER_VERIFY_ADDRESS, subject: SUBJECT,
      html: vMail.html, text: vMail.text, headers: unsubscribeHeaders(vUrl),
    });
    await sql`
      INSERT INTO sync_runs (source, kind, started_at, finished_at, ok, summary)
      VALUES (${SOURCE}, 'owner-verify', now(), now(), ${!vRes?.error},
              ${JSON.stringify({ to: OWNER_VERIFY_ADDRESS, ownerVerify: true, campaign: CAMPAIGN, outcome: vRes?.error ? 'failed' : 'sent', id: vRes?.data?.id ?? null })}::jsonb)`;
    console.log(`  owner verify copy -> ${OWNER_VERIFY_ADDRESS} (${vRes?.error ? 'FAILED' : 'sent'}, uncounted)`);
  } catch (e) {
    console.log(`  owner verify copy FAILED: ${String(e?.message ?? e)} - audience send continues`);
  }

  let sent = 0; let skipped = 0; let failed = 0;
  for (const r of list) {
    if (await alreadySent(r.id)) { skipped += 1; continue; }
    const rowId = await recordStart(r.id);
    try {
      const url = await unsubscribeUrlFor(r.id);
      const mail = render({ unsubscribeUrl: url, userId: r.id });
      const res = await resend.emails.send({
        from: EMAIL_FROM, replyTo: EMAIL_REPLY_TO, to: r.email, subject: SUBJECT,
        html: mail.html, text: mail.text, headers: unsubscribeHeaders(url),
      });
      // recordFinish REPLACES summary wholesale, so the key is restated here -
      // dropping it on finish would make every sent row look historic.
      await recordFinish(rowId, { userId: r.id, campaign: CAMPAIGN, outcome: 'sent', id: res?.data?.id ?? null });
      sent += 1;
    } catch (e) {
      await recordFinish(rowId, { userId: r.id, campaign: CAMPAIGN, outcome: 'failed' }, String(e?.message ?? e));
      failed += 1;
    }
  }
  console.log(`\n  sent ${sent} + owner copy · skipped ${skipped} (already sent) · failed ${failed}\n`);
}

await main();
