// Conative check page. Everything comes from the link's #fragment, which browsers never
// send to a server: the signed token and the email's text. The page checks one against
// the other and shows the email exactly as signed. Nothing here can be typed into.

const $ = id => document.getElementById(id);
const R = globalThis.ConativeReceipt, M = globalThis.ConativeMarks;

async function run() {
  const token = R.tokenFrom(location.href);
  if (!token) {
    $('intro').textContent = 'Open this page from a "Check this email" link in an email.';
    $('result').hidden = true;
    return;
  }
  const res = await R.open(token, R.packedFrom(location.href));
  $('intro').textContent = res.state === 'ok'
    ? "Here’s the email exactly as the sender’s Mac signed it, marked to show how each part was entered."
    : 'This link could not be checked.';
  M.signed(res, null, {
    tag: $('rTag'), pct: $('rPct'), bar: $('rBar'), line: $('rLine'), signed: $('rSigned'), tier: $('rTier'),
    key: $('rKey'), doc: $('rDoc'), rest: $('rRest'), restBox: $('rRestBox'),
  });
}
addEventListener('hashchange', run);
run();
