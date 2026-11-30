// Conative receipts for email (2026-11-29). Shared by the content script (making a
// verification link), the side panel (checking one in an email you received) and the
// standalone check page (check/receipt.js is an exact copy; guards.sh compares them).
// No network: checking uses only the public key inside the link, the text in front of
// you, and WebCrypto.
//
// The link. A paragraph that starts "Typed with Conative:" and links to
//   <check page>#r=<token>&t=<text>   token = JWS compact, ES256, signed on the sender's Mac;
//                                     text = the covered text in standard form, deflated
// The check page shows that text, marked, exactly as signed: the reader reviews the
// email the way a teacher reviews a submission, and nothing is pasted.
// It covers exactly the text above it, from the top of the email. Anything below it
// (a quoted thread, a footer added by a mail server, a second link) is not covered and
// is shown as such. Only the first link in an email counts.
//
// Standard form, so a mail client's spacing doesn't break the check: every line is
// trimmed, runs of spaces become one space, blank lines are dropped, lines join with
// "\n", Unicode NFC. Lengths and runs are in UTF-16 code units of that form.
//
// What a check believes: the signature (with the key in the token), the text in the link
// matching the signed hash, the counts recomputed from the signed runs. Never a
// percentage stated anywhere else.

globalThis.ConativeReceipt = (() => {
  const LINE = /^Typed with Conative:[^\n]*/m;
  const FIELDS = new Set(['v', 'typ', 'tier', 'key', 'kid', 'pub', 'doc', 'len', 'salt', 'paras', 'counts', 'pct', 'iat', 'app', 'runs']);
  const NAMES = { t: 'typed', a: 'automated', p: 'pasted', o: 'other', b: 'before' };

  function clean(raw) {
    return String(raw || '').replace(/ /g, ' ').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n')
      .normalize('NFC').replace(/\n{3,}/g, '\n\n');
  }

  // For the sender's own tally: the text with every receipt line taken out, and where
  // the first one was (-1 if none), so the covered part is text.slice(0, cut).
  function strip(raw) {
    let cut = -1;
    let s = clean(raw).replace(/^Typed with Conative:[^\n]*(\n|$)/gm, (m, nl, off) => { if (cut < 0) cut = off; return ''; });
    s = s.replace(/\n{3,}/g, '\n\n');
    const lead = s.length - s.trimStart().length;
    s = s.trim();
    if (cut >= 0) cut = Math.min(s.length, Math.max(0, cut - lead));
    return { text: s, cut };
  }

  // For a reader: the part the first link covers, and what lies below it.
  function split(raw) {
    const s = clean(raw);
    const m = LINE.exec(s);
    if (!m) return { found: false, covered: s.trim(), rest: '' };
    return { found: true, covered: s.slice(0, m.index).trim(), rest: s.slice(m.index + m[0].length).trim() };
  }

  // Standard form, carrying a per-character origin along if one is given.
  function canon(text, origins) {
    let out = '';
    const og = [];
    let nl = false, nlO = null, sp = false, spO = null;
    for (let i = 0; i < text.length; i++) {
      const c = text[i], g = origins ? origins[i] : null;
      if (c === '\n') { if (out && !nl) { nl = true; nlO = g; } sp = false; continue; }
      if (/\s/.test(c)) { if (out && !nl && !sp) { sp = true; spO = g; } continue; }
      if (nl) { out += '\n'; og.push(nlO); nl = false; sp = false; }
      else if (sp) { out += ' '; og.push(spO); sp = false; }
      out += c;
      og.push(g);
    }
    return { text: out, origins: og };
  }

  function toRuns(letters) {
    const out = [];
    for (const l of letters) {
      const last = out[out.length - 1];
      if (last && last[0] === l) last[1]++; else out.push([l, 1]);
    }
    return out;
  }

  const enc = s => new TextEncoder().encode(s);
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  async function sha256hex(s) { return hex(await crypto.subtle.digest('SHA-256', enc(s))); }
  async function paraHash(salt, line) { return (await sha256hex(salt + '\n' + line)).slice(0, 16); }
  function randomHex(bytes) { const b = new Uint8Array(bytes); crypto.getRandomValues(b); return hex(b); }

  function b64urlBytes(s) {
    const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    return Uint8Array.from(b, c => c.charCodeAt(0));
  }

  // The token from a link's address, including one rewritten by Outlook's Safe Links.
  function tokenFrom(href) {
    try {
      let u = new URL(href);
      if (/safelinks\.protection\.outlook\.com$/i.test(u.hostname) && u.searchParams.get('url')) u = new URL(u.searchParams.get('url'));
      const m = /(?:^|[#&])r=([A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)/.exec(u.hash);
      return m ? m[1] : null;
    } catch { return null; }
  }

  function parse(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    try {
      const header = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[0])));
      const payload = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[1])));
      return { header, payload, sig: b64urlBytes(parts[2]), input: parts[0] + '.' + parts[1] };
    } catch { return null; }
  }

  // Counts from the signed runs (or the signed counts when the sender shared no map).
  function countsOf(p) {
    const c = { typed: 0, automated: 0, pasted: 0, other: 0, before: 0 };
    if (Array.isArray(p.runs)) { for (const [l, n] of p.runs) c[NAMES[l]] += n; }
    else for (const k of Object.keys(c)) c[k] = Number(p.counts && p.counts[k]) || 0;
    return c;
  }

  // The email's text travels in the link too, after "&t=": the standard form, deflated,
  // base64url. The token's doc hash binds it, so the check page can show exactly what
  // was signed without anyone pasting anything.
  const MAX_TEXT = 200000;
  function b64url(buf) {
    let s = '';
    for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function pack(text) {
    const z = new Blob([enc(text)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return b64url(await new Response(z).arrayBuffer());
  }
  async function unpack(s) {
    const z = new Blob([b64urlBytes(s)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const rd = z.getReader(), parts = [];
    let n = 0;
    for (;;) {   // stop early on anything that inflates past the size limit
      const { done, value } = await rd.read();
      if (done) break;
      n += value.length;
      if (n > MAX_TEXT * 4) { rd.cancel(); throw new Error('too long'); }
      parts.push(value);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(await new Blob(parts).arrayBuffer());
  }
  function packedFrom(href) {
    try {
      let u = new URL(href);
      if (/safelinks\.protection\.outlook\.com$/i.test(u.hostname) && u.searchParams.get('url')) u = new URL(u.searchParams.get('url'));
      const m = /(?:^|[#&])t=([A-Za-z0-9_\-]+)/.exec(u.hash);
      return m ? m[1] : null;
    } catch { return null; }
  }

  // Open a link: check the signature, then the text it carries against the signed hash.
  // state: malformed | unsupported | bad-signature | no-text | damaged | ok
  // Only "ok" carries a percentage; nothing else is ever shown as a result.
  async function open(token, packed) {
    const t = parse(token);
    if (!t || !t.payload || typeof t.payload !== 'object') return { state: 'malformed' };
    const p = t.payload;
    if (t.header.alg !== 'ES256' || p.v !== 2 || p.typ !== 'email' || Object.keys(p).some(k => !FIELDS.has(k))) return { state: 'unsupported' };
    let sigOk = false, kidOk = false;
    try {
      const pub = b64urlBytes(p.pub);
      kidOk = hex(await crypto.subtle.digest('SHA-256', pub)).slice(0, 16) === p.kid;
      const key = await crypto.subtle.importKey('raw', pub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      sigOk = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, t.sig, enc(t.input));
    } catch { sigOk = false; }
    if (!sigOk || !kidOk) return { state: 'bad-signature' };
    const counts = countsOf(p);
    const total = counts.typed + counts.automated + counts.pasted + counts.other + counts.before;
    if (total !== p.len || (Array.isArray(p.runs) && Object.keys(counts).some(k => counts[k] !== Number(p.counts[k])))) return { state: 'unsupported' };
    if (!packed) return { state: 'no-text' };
    let text;
    try { text = await unpack(packed); } catch { return { state: 'damaged' }; }
    if (text.length !== p.len || canon(text).text !== text || (await sha256hex(text)) !== p.doc) return { state: 'damaged' };
    return {
      state: 'ok', payload: p, counts, len: p.len, text,
      runs: Array.isArray(p.runs) ? p.runs : null,
      pct: Math.round((100 * counts.typed) / p.len),   // recomputed from the signed counts
      at: new Date(p.iat * 1000),
    };
  }

  // Compare the signed text with the email it arrived in (the side panel only). The
  // signed text is what gets shown; this only says whether the email still says it.
  async function compare(signed, raw) {
    const sp = split(raw);
    let lines = canon(sp.covered).text.split('\n').filter(Boolean);
    let above = '';
    // text copied from a mail app can bring lines from above the message (From:, Subject:)
    for (let i = 0; i <= 15 && i < lines.length; i++) {
      if (lines.slice(i).join('\n') === signed) { above = lines.slice(0, i).join('\n'); return { same: true, above, rest: sp.rest }; }
    }
    const have = new Set(lines);
    const want = signed.split('\n');
    return { same: false, found: want.filter(l => have.has(l)).length, total: want.length, rest: sp.rest };
  }

  // Draw text with origin marks into `el`, as text nodes only (email text is untrusted).
  const TITLES = { t: 'Typed', p: 'Pasted', a: 'No key press behind it', o: 'Changed without typing', b: 'From before Conative was watching', w: 'Checking' };
  function drawMarked(el, text, runs) {
    let pos = 0;
    for (const [l, n] of runs || []) {
      const piece = text.slice(pos, pos + n);
      pos += n;
      if (!piece) break;
      if (l === 't' || l === 'w') { el.append(document.createTextNode(piece)); continue; }
      const s = document.createElement('span');
      s.className = 'o-' + l;
      s.title = TITLES[l] || '';
      s.textContent = piece;
      el.append(s);
    }
    if (pos < text.length) el.append(document.createTextNode(text.slice(pos)));
  }

  return { clean, strip, split, canon, toRuns, sha256hex, paraHash, randomHex, tokenFrom, packedFrom, pack, parse, open, compare, countsOf, drawMarked, NAMES, MAX_TEXT };
})();
