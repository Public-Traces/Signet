// Conative check page. The token comes from the link's #fragment, which browsers never
// send to a server; the email text is pasted here and checked in this page.

const $ = id => document.getElementById(id);
const R = globalThis.ConativeReceipt, M = globalThis.ConativeMarks;
const token = R.tokenFrom(location.href);

async function run() {
  if (!token) {
    $('intro').textContent = 'Open this page from a "Check this email" link in an email.';
    $('pasteBox').hidden = true;
    return;
  }
  const raw = $('text').value;
  if (!raw.trim()) { $('result').hidden = true; return; }
  const res = await R.check(token, raw);
  $('result').hidden = false;
  M.received(res, null, {
    tag: $('rTag'), pct: $('rPct'), bar: $('rBar'), line: $('rLine'), signed: $('rSigned'), tier: $('rTier'),
    key: $('rKey'), doc: $('rDoc'), rest: $('rRest'), restBox: $('rRestBox'),
  });
}

let t = 0;
$('text').addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 150); });
run();
