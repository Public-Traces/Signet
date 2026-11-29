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

  // The result of checking a link, drawn into the elements in `els`.
  function received(r, ownKid, els) {
    const tag = { match: ['Matches', 'tag ok'], changed: ['Changed', 'tag pre'], 'bad-signature': ['Not valid', 'tag pre'] }[r.state] || ['Unreadable', 'tag'];
    els.tag.textContent = tag[0];
    els.tag.className = tag[1];
    const valid = r.state === 'match' || r.state === 'changed';
    els.key.hidden = els.bar.hidden = !valid;
    if (!valid) {
      els.pct.textContent = 'No valid link';
      els.line.textContent = r.state === 'bad-signature'
        ? "The link's signature doesn't check. Treat this email as having no verification link."
        : "This link can't be read by this version of Conative.";
      els.signed.textContent = '';
      els.tier.textContent = '';
      doc(els.doc, r.covered || '', null);
      els.restBox.hidden = true;
      return;
    }
    const p = r.payload, k = r.counts;
    els.pct.textContent = r.pct + '% typed';
    if (r.state === 'match') {
      els.line.textContent = fmt(k.typed) + ' of ' + fmt(r.len) + " characters were typed on the sender's keyboard." +
        (k.before ? ' ' + fmt(k.before) + " couldn't be measured (there before Conative was watching) and count as not typed." : '');
    } else {
      const ok = r.matched.filter(Boolean).length;
      els.line.textContent = "This email's text is not what was signed. " + ok + ' of ' + r.lines.length +
        ' paragraphs still match' + (r.missing ? ', ' + r.missing + ' signed paragraphs are missing' : '') +
        '. The percentage is for the email as it was sent, not for what is here.';
    }
    const when = r.at.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    els.signed.textContent = (p.kid === ownKid ? 'Signed on this Mac' : 'Signed by key ' + p.kid) + ', ' + when + '.' +
      (p.key === 'enclave' ? ' The key is held in the Secure Enclave.' : '') +
      (p.kid === ownKid ? '' : " This key isn't in a published directory yet, so anyone could make one: check its fingerprint with the sender.");
    els.tier.textContent = 'Measured by Conative on a Mac whose settings were self-reported. Demo build: a key press is not yet matched to the character it made.';
    const c = fromCounts(k);
    bar(els.bar, c);
    key(els.key, c, 'sender');
    if (r.state === 'match') {
      doc(els.doc, r.covered, Array.isArray(p.runs) ? p.runs : null);
      if (!Array.isArray(p.runs)) {
        const n = document.createElement('div');
        n.className = 'note';
        n.textContent = 'The sender shared the percentage only, not which parts were typed.';
        els.doc.prepend(n);
      }
    } else {
      els.doc.replaceChildren();
      r.lines.forEach((l, i) => {
        const d = document.createElement('span');
        d.className = 'ln' + (r.matched[i] ? '' : ' chg');
        if (!r.matched[i]) d.title = 'Changed since it was signed';
        d.textContent = l;
        els.doc.append(d);
      });
    }
    const outside = [r.above, r.rest].filter(Boolean);
    els.restBox.hidden = !outside.length;
    els.rest.textContent = outside.join('\n\n');
  }

  return { fmt, tally, bar, key, doc, received };
})();
