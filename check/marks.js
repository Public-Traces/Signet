// Drawing marks: shared by the side panel and the check page. Email text is untrusted,
// so it is only ever set as text (textContent or text nodes).

globalThis.ConativeMarks = (() => {
  const R = globalThis.ConativeReceipt;
  const fmt = n => Number(n).toLocaleString('en-GB');
  const KINDS = {
    you: [
      { l: 't', name: 'Typed', desc: "On this Mac's keyboard, a key press behind each character" },
      { l: 'p', name: 'Pasted', desc: 'Pasted or dropped in' },
      { l: 'a', name: 'No key press', desc: 'Entered with no key behind it, as an agent does' },
      { l: 'o', name: 'Changed', desc: 'Autocorrect, suggestions, or edits made by Outlook' },
      { l: 'b', name: 'From before', desc: 'There before Conative was watching; not measurable' },
    ],
    sender: [
      { l: 't', name: 'Typed', desc: "On the sender's keyboard, a key press behind each character" },
      { l: 'p', name: 'Pasted', desc: 'Pasted or dropped in' },
      { l: 'a', name: 'No key press', desc: 'Entered with no key behind it, as an agent does' },
      { l: 'o', name: 'Changed', desc: 'Autocorrect, suggestions, or edits made by the mail app' },
      { l: 'b', name: 'Not measured', desc: 'There before Conative was watching; counts as not typed' },
    ],
  };

  function tally(runs) {
    const c = { t: 0, p: 0, a: 0, o: 0, b: 0, w: 0 };
    for (const [l, n] of runs || []) if (l in c) c[l] += n;
    c.t += c.w;   // a key press still being checked counts as typed for a moment
    c.w = 0;
    return c;
  }
  const fromCounts = k => ({ t: k.typed, p: k.pasted, a: k.automated, o: k.other, b: k.before, w: 0 });

  function bar(el, c) {
    el.replaceChildren();
    const all = c.t + c.p + c.a + c.o + c.b;
    for (const k of KINDS.you) {
      if (!c[k.l]) continue;
      const i = document.createElement('i');
      i.className = 'seg-' + k.l;
      i.style.flex = String(c[k.l] / all);
      el.append(i);
    }
  }

  function key(el, c, who) {
    el.replaceChildren();
    for (const k of KINDS[who]) {
      if (!c[k.l] && k.l !== 't') continue;
      const row = document.createElement('div');
      const sw = document.createElement('span');
      sw.className = 'sw' + (k.l === 't' ? '' : ' o-' + k.l);
      sw.textContent = 'Aa';
      const label = document.createElement('span');
      label.textContent = k.name;
      const d = document.createElement('span');
      d.className = 'd';
      d.textContent = k.desc;
      label.append(d);
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = fmt(c[k.l]);
      row.append(sw, label, n);
      el.append(row);
    }
  }

  function doc(el, text, runs, empty) {
    const keep = el.scrollTop;
    el.replaceChildren();
    if (!text) {
      const e = document.createElement('span');
      e.className = 'empty';
      e.textContent = empty || 'Empty.';
      el.append(e);
      return;
    }
    if (runs) R.drawMarked(el, text, runs); else el.append(document.createTextNode(text));
    el.scrollTop = keep;
  }

  // A verification link, opened: the email exactly as its sender's Mac signed it, marked
  // by how each part was entered. `cmp` (side panel only) says whether the email in front
  // of the reader still says the same. A percentage is shown only for intact text.
  const NOPE = {
    'bad-signature': ["The link's signature doesn't check. Treat this email as having no verification link.", 'Not valid'],
    damaged: ["The email's text in this link doesn't match what was signed, so the link was cut short or changed. Treat it as having no verification link.", 'Damaged'],
    'no-text': ["This link was made by an earlier demo build and doesn't carry the email's text. Ask the sender for a new one.", 'Old link'],
  };
  function signed(r, ownKid, els, cmp) {
    const ok = r.state === 'ok';
    els.key.hidden = els.bar.hidden = els.doc.hidden = !ok;
    els.restBox.hidden = true;
    if (els.cmp) { els.cmp.hidden = true; els.cmp.textContent = ''; }
    if (!ok) {
      const [line, tag] = NOPE[r.state] || ["This link can't be read by this version of Conative.", 'Unreadable'];
      els.tag.textContent = tag;
      els.tag.className = 'tag pre';
      els.pct.textContent = 'No valid link';
      els.line.textContent = line;
      els.signed.textContent = els.tier.textContent = '';
      els.doc.replaceChildren();
      return;
    }
    const p = r.payload, k = r.counts;
    els.tag.textContent = !cmp ? 'Signed' : cmp.same ? 'Matches the email' : 'Email differs';
    els.tag.className = !cmp || cmp.same ? 'tag ok' : 'tag pre';
    els.pct.textContent = r.pct + '% typed';
    els.line.textContent = fmt(k.typed) + ' of ' + fmt(r.len) + " characters were typed on the sender's keyboard." +
      (k.before ? ' ' + fmt(k.before) + " couldn't be measured (there before Conative was watching) and count as not typed." : '');
    const when = r.at.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    els.signed.textContent = (p.kid === ownKid ? 'Signed on this Mac' : 'Signed by key ' + p.kid) + ', ' + when + '.' +
      (p.key === 'enclave' ? ' The key is held in the Secure Enclave.' : '') +
      (p.kid === ownKid ? '' : " This key isn't in a published directory yet, so anyone could make one: check its fingerprint with the sender.");
    els.tier.textContent = 'Measured by Conative on a Mac whose settings were self-reported. Demo build: a key press is not yet matched to the character it made.';
    const c = fromCounts(k);
    bar(els.bar, c);
    key(els.key, c, 'sender');
    doc(els.doc, r.text, r.runs);
    if (!r.runs) {
      const n = document.createElement('div');
      n.className = 'note';
      n.textContent = 'The sender shared the percentage only, not which parts were typed.';
      els.doc.prepend(n);
    }
    if (cmp && els.cmp) {
      els.cmp.hidden = false;
      els.cmp.textContent = cmp.same
        ? 'The email you are reading says exactly this.'
        : "The email you are reading is not the same as this signed text: " + cmp.found + ' of ' + cmp.total +
          ' signed paragraphs appear in it unchanged. What is shown here is what was signed.';
      const outside = [cmp.above, cmp.rest].filter(Boolean);
      els.restBox.hidden = !outside.length;
      els.rest.textContent = outside.join('\n\n');
    }
  }

  return { fmt, tally, bar, key, doc, signed };
})();
