/* يَومِيّة — دفتر يومية وسلف. كله محلي، بدون أي شبكة. */
(function () {
  'use strict';

  var AR = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
  function ar(n) { return String(n).replace(/[0-9]/g, function (d) { return AR[+d]; }); }
  /* رقم عشري بأرقام عربية وفاصلة عشرية عربية ٫ */
  function dec(n) { var s = String(Math.round(n * 1000) / 1000); return ar(s).replace(/\./g, '\u066B'); }
  function toLatin(s) {
    return String(s)
      .replace(/[\u0660-\u0669]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x0660 + 48); })
      .replace(/[\u06F0-\u06F9]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x06F0 + 48); });
  }
  var MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  var $ = function (id) { return document.getElementById(id); };

  var KEY = 'yawmiya-v1';
  var state = { hoursPerDay: 8, halfFactor: 0.5, workers: [] };
  var sheetWorker = null;

  /* ---------- أرقام ---------- */
  function num(v) {
    var t = toLatin(String(v == null ? '' : v)).replace(/[٬,\s]/g, '').replace(/٫/g, '.').trim();
    if (!t) return null;
    if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
    return parseFloat(t);
  }
  function money(n) {
    var v = Math.round(n * 100) / 100;
    var s = (Math.abs(v) % 1 === 0) ? String(Math.abs(v)) : Math.abs(v).toFixed(2);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
    return (v < 0 ? '−' : '') + ar(parts.join('٫'));
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function pad(n) { return String(n).padStart(2, '0'); }

  /* ---------- تاريخ ---------- */
  function validYMD(y, m, d) {
    if (!(y >= 1900 && y <= 2200) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return null;
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return y + '-' + pad(m) + '-' + pad(d);
  }
  function parseDate(v) {
    var orig = String(v == null ? '' : v);
    var t = toLatin(orig).trim();
    if (!t) return '';
    var iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (iso) return validYMD(+iso[1], +iso[2], +iso[3]) || '!BAD';
    var sl = t.match(/^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})$/);
    if (sl) return validYMD(+sl[3], +sl[2], +sl[1]) || '!BAD';
    var lg = t.match(/^(\d{1,2})\s+([\u0600-\u06FFa-zA-Z]+)\s+(\d{4})$/);
    if (lg) {
      var idx = MONTHS.findIndex(function (m) { return m === lg[2] || m.indexOf(lg[2]) === 0; });
      if (idx < 0) return null;
      return validYMD(+lg[3], idx + 1, +lg[1]) || '!BAD';
    }
    return null;
  }
  function fmtDate(iso) {
    var p = iso.split('-');
    return ar(+p[2]) + ' ' + MONTHS[+p[1] - 1] + ' ' + ar(+p[0]);
  }
  function shortDate(iso) {
    var p = iso.split('-');
    return ar(+p[2]) + ' ' + MONTHS[+p[1] - 1];
  }

  /* ---------- الحساب ---------- */
  function calc(w) {
    var full = 0, half = 0, absent = 0, extraH = 0, paid = 0;
    w.entries.forEach(function (e) {
      if (e.kind === 'full') full++;
      else if (e.kind === 'half') half++;
      else if (e.kind === 'absent') absent++;
      else if (e.kind === 'extra') extraH += e.hours || 0;
      else if (e.kind === 'pay') paid += e.amount || 0;
    });
    var halfVal = state.halfFactor;
    var dayRate = w.wage;
    var fullAmt = full * dayRate;
    var halfAmt = half * dayRate * halfVal;
    var hourRate = state.hoursPerDay > 0 ? dayRate / state.hoursPerDay : 0;
    var extraAmt = extraH * hourRate;
    var gross = fullAmt + halfAmt + extraAmt;
    var bal = gross - paid;
    return {
      full: full, half: half, absent: absent, extraH: extraH, paid: paid,
      fullAmt: fullAmt, halfAmt: halfAmt, extraAmt: extraAmt, hourRate: hourRate,
      gross: gross, bal: bal
    };
  }

  function breakdownLines(w, c) {
    var lines = [];
    if (c.full) lines.push('أيام كاملة: ' + ar(c.full) + ' × ' + money(w.wage) + ' = ' + money(c.fullAmt));
    if (c.half) lines.push('أنصاف أيام: ' + ar(c.half) + ' × ' + money(w.wage * state.halfFactor) + ' = ' + money(c.halfAmt));
    if (c.extraH) lines.push('إضافي: ' + dec(trimNum(c.extraH)) + ' ساعة × ' + money(c.hourRate) + ' = ' + money(c.extraAmt));
    if (!lines.length) return ['مفيش أيام مسجّلة'];
    lines.push('الإجمالي: ' + money(c.gross) + (c.paid ? ' − مدفوع ' + money(c.paid) + ' = ' + money(c.bal) : ''));
    return lines;
  }

  function trimNum(n) { return Math.round(n * 100) / 100; }

  /* ---------- تخزين ---------- */
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.error(e); }
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var v = JSON.parse(raw);
      if (!v || typeof v !== 'object') return;
      if (typeof v.hoursPerDay === 'number' && v.hoursPerDay > 0) state.hoursPerDay = v.hoursPerDay;
      if (typeof v.halfFactor === 'number' && v.halfFactor > 0 && v.halfFactor <= 1) state.halfFactor = v.halfFactor;
      if (Array.isArray(v.workers)) {
        state.workers = v.workers.filter(function (w) { return w && typeof w.name === 'string'; }).map(function (w) {
          return {
            id: w.id || 'w' + Math.random().toString(36).slice(2, 8),
            name: w.name, wage: +w.wage || 0,
            entries: Array.isArray(w.entries) ? w.entries.filter(function (e) { return e && e.kind; }) : []
          };
        });
      }
    } catch (e) { console.error(e); }
  }

  /* ---------- واجهة ---------- */
  function showErr(msg) {
    var el = $('err');
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.textContent = msg; el.hidden = false;
  }

  function renderTeam() {
    var box = $('team');
    box.innerHTML = '';
    $('empty').hidden = state.workers.length > 0;
    state.workers.forEach(function (w) {
      var c = calc(w);
      var card = document.createElement('section');
      card.className = 'worker';

      var head = document.createElement('div');
      head.className = 'w-head';
      var nm = document.createElement('div');
      nm.className = 'w-name';
      nm.textContent = w.name;
      var wg = document.createElement('div');
      wg.className = 'w-wage';
      wg.textContent = 'الأجر اليومي ' + money(w.wage);
      head.appendChild(nm); head.appendChild(wg);
      card.appendChild(head);

      var bal = document.createElement('div');
      bal.className = 'w-bal ' + (c.bal < 0 ? 'neg' : 'pos');
      bal.textContent = 'الرصيد ' + money(c.bal);
      card.appendChild(bal);

      var calcLine = document.createElement('div');
      calcLine.className = 'w-calc';
      breakdownLines(w, c).forEach(function (ln) {
        var d = document.createElement('div');
        d.textContent = ln;
        calcLine.appendChild(d);
      });
      card.appendChild(calcLine);

      var acts = document.createElement('div');
      acts.className = 'w-actions';
      [['full','يوم كامل'],['half','نص يوم'],['absent','غايب'],['extra','إضافي'],['pay','دفعة']].forEach(function (k) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'mini' + (k[0] === 'full' ? ' primary' : '');
        b.textContent = k[1];
        b.addEventListener('click', function () { openEntry(w.id, k[0]); });
        acts.appendChild(b);
      });
      var sh = document.createElement('button');
      sh.type = 'button'; sh.className = 'mini';
      sh.textContent = 'كشف';
      sh.addEventListener('click', function () { openSheet(w.id); });
      acts.appendChild(sh);
      card.appendChild(acts);

      var form = document.createElement('div');
      form.className = 'entry-form';
      form.id = 'form-' + w.id;
      form.hidden = true;
      card.appendChild(form);

      box.appendChild(card);
    });
  }

  function openEntry(workerId, kind) {
    var w = state.workers.filter(function (x) { return x.id === workerId; })[0];
    if (!w) return;
    var form = $('form-' + workerId);
    if (!form) return;
    form.innerHTML = '';
    form.hidden = false;

    var dIn = document.createElement('input');
    dIn.type = 'text'; dIn.value = fmtDate(todayISO());
    dIn.setAttribute('aria-label', 'التاريخ');
    form.appendChild(dIn);

    var vIn = null;
    if (kind === 'extra' || kind === 'pay') {
      vIn = document.createElement('input');
      vIn.type = 'text'; vIn.inputMode = 'decimal';
      vIn.placeholder = kind === 'extra' ? 'عدد الساعات' : 'المبلغ';
      vIn.setAttribute('aria-label', kind === 'extra' ? 'عدد الساعات' : 'المبلغ');
      form.appendChild(vIn);
    }

    var saveBtn = document.createElement('button');
    saveBtn.type = 'button'; saveBtn.className = 'mini primary'; saveBtn.textContent = 'سجّل';
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'mini'; cancel.textContent = 'إلغاء';
    form.appendChild(saveBtn); form.appendChild(cancel);

    cancel.addEventListener('click', function () { form.hidden = true; form.innerHTML = ''; showErr(''); });
    saveBtn.addEventListener('click', function () {
      var iso = parseDate(dIn.value);
      if (iso === null) { showErr('الصيغة مش مفهومة — اكتب التاريخ زي: ' + fmtDate(todayISO()) + '.'); return; }
      if (iso === '!BAD') { showErr('التاريخ ده مش موجود في التقويم — راجع اليوم والشهر.'); return; }
      var entry = { id: 'e' + Math.random().toString(36).slice(2, 8), date: iso, kind: kind };
      if (kind === 'extra') {
        var h = num(vIn.value);
        if (h === null || h <= 0) { showErr('اكتب عدد ساعات صحيح أكبر من صفر.'); return; }
        if (h > 24) { showErr('عدد الساعات أكبر من ٢٤ — راجع الرقم.'); return; }
        entry.hours = h;
      }
      if (kind === 'pay') {
        var a = num(vIn.value);
        if (a === null || a <= 0) { showErr('اكتب مبلغ صحيح أكبر من صفر.'); return; }
        entry.amount = a;
      }
      w.entries.push(entry);
      w.entries.sort(function (x, y) { return x.date < y.date ? -1 : 1; });
      showErr('');
      save(); renderTeam();
      if (sheetWorker === workerId) openSheet(workerId);
    });
  }

  var KIND_LABEL = { full: 'يوم كامل', half: 'نص يوم', absent: 'غايب', extra: 'إضافي', pay: 'دفعة' };

  function openSheet(workerId) {
    var w = state.workers.filter(function (x) { return x.id === workerId; })[0];
    if (!w) return;
    sheetWorker = workerId;
    var c = calc(w);
    $('sheetTitle').textContent = 'كشف حساب — ' + w.name;
    var body = $('sheetBody');
    body.innerHTML = '';

    var tbl = document.createElement('table');
    tbl.className = 'sheet';
    var thead = document.createElement('thead');
    thead.innerHTML = '<tr><th>التاريخ</th><th>النوع</th><th>التفصيل</th><th>عليه</th><th>له</th></tr>';
    tbl.appendChild(thead);
    var tb = document.createElement('tbody');
    if (!w.entries.length) {
      var tr0 = document.createElement('tr');
      tr0.innerHTML = '<td colspan="5">مفيش حركات مسجّلة.</td>';
      tb.appendChild(tr0);
    }
    w.entries.forEach(function (e) {
      var tr = document.createElement('tr');
      var detail = '', plus = '', minus = '';
      if (e.kind === 'full') { detail = 'أجر يوم'; plus = money(w.wage); }
      else if (e.kind === 'half') { detail = 'نص يوم (' + dec(state.halfFactor) + ')'; plus = money(w.wage * state.halfFactor); }
      else if (e.kind === 'absent') { detail = 'غايب'; plus = money(0); }
      else if (e.kind === 'extra') { detail = dec(trimNum(e.hours)) + ' ساعة × ' + money(c.hourRate); plus = money(e.hours * c.hourRate); }
      else if (e.kind === 'pay') { detail = 'مدفوع'; minus = money(e.amount); }
      tr.innerHTML = '<td>' + shortDate(e.date) + '</td><td>' + KIND_LABEL[e.kind] + '</td><td>' + detail + '</td><td>' + minus + '</td><td>' + plus + '</td>';
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);
    body.appendChild(tbl);

    var eq = document.createElement('div');
    eq.className = 'eq';
    eq.innerHTML = [
      'أيام كاملة: ' + ar(c.full) + ' × ' + money(w.wage) + ' = <strong>' + money(c.fullAmt) + '</strong>',
      'أنصاف أيام: ' + ar(c.half) + ' × ' + money(w.wage * state.halfFactor) + ' = <strong>' + money(c.halfAmt) + '</strong>',
      'إضافي: ' + dec(trimNum(c.extraH)) + ' ساعة × ' + money(c.hourRate) + ' = <strong>' + money(c.extraAmt) + '</strong>',
      'إجمالي المستحق: <strong>' + money(c.gross) + '</strong>',
      'مدفوع: <strong>' + money(c.paid) + '</strong>',
      'الرصيد: <strong>' + money(c.bal) + '</strong>'
    ].join('<br>');
    body.appendChild(eq);
    $('sheetCard').hidden = false;
    $('sheetCard').scrollIntoView({ block: 'start' });
  }

  function csvSheet() {
    var w = state.workers.filter(function (x) { return x.id === sheetWorker; })[0];
    if (!w) return;
    var c = calc(w);
    var rows = [['التاريخ', 'النوع', 'التفصيل', 'عليه', 'له']];
    w.entries.forEach(function (e) {
      var detail = '', plus = '', minus = '';
      if (e.kind === 'full') { detail = 'أجر يوم'; plus = w.wage; }
      else if (e.kind === 'half') { detail = 'نص يوم'; plus = w.wage * state.halfFactor; }
      else if (e.kind === 'absent') { detail = 'غايب'; plus = 0; }
      else if (e.kind === 'extra') { detail = 'ساعات ' + trimNum(e.hours); plus = e.hours * c.hourRate; }
      else if (e.kind === 'pay') { detail = 'مدفوع'; minus = e.amount; }
      rows.push([e.date, KIND_LABEL[e.kind], detail, minus, plus]);
    });
    rows.push([]);
    rows.push(['إجمالي المستحق', c.gross]);
    rows.push(['مدفوع', c.paid]);
    rows.push(['الرصيد', c.bal]);
    var csv = '\ufeff' + rows.map(function (r) {
      return r.map(function (cell) {
        var s = String(cell == null ? '' : cell);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'yawmiya-' + w.name + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  /* ---------- أحداث ---------- */
  $('add').addEventListener('click', function () {
    var name = $('name').value.trim();
    var wage = num($('wage').value);
    if (!name) { showErr('اكتب اسم العامل.'); return; }
    if (wage === null || wage <= 0) { showErr('اكتب أجر يومي صحيح أكبر من صفر.'); return; }
    showErr('');
    state.workers.push({ id: 'w' + Math.random().toString(36).slice(2, 8), name: name, wage: wage, entries: [] });
    $('name').value = ''; $('wage').value = '';
    save(); renderTeam();
  });

  $('settingsBtn').addEventListener('click', function () { $('settingsCard').hidden = !$('settingsCard').hidden; });
  $('closeSheet').addEventListener('click', function () { $('sheetCard').hidden = true; sheetWorker = null; });
  $('printSheet').addEventListener('click', function () { window.print(); });
  $('csvSheet').addEventListener('click', csvSheet);

  $('hours').addEventListener('change', function () {
    var v = num($('hours').value);
    if (v === null || v <= 0 || v > 24) { showErr('ساعات اليوم لازم تكون رقم بين ١ و٢٤.'); $('hours').value = dec(state.hoursPerDay); return; }
    showErr(''); state.hoursPerDay = v; $('hours').value = dec(v); save(); renderTeam();
  });
  $('half').addEventListener('change', function () {
    var v = num($('half').value);
    if (v === null || v <= 0 || v > 1) { showErr('قيمة نص اليوم لازم تكون بين ٠ و١.'); $('half').value = dec(state.halfFactor); return; }
    showErr(''); state.halfFactor = v; $('half').value = dec(v); save(); renderTeam();
  });

  var themeBtn = $('theme');
  var savedTheme = null;
  try { savedTheme = localStorage.getItem('yawmiya-theme'); } catch (e) { console.error(e); }
  if (savedTheme === 'dark') document.documentElement.classList.add('dark');
  themeBtn.addEventListener('click', function () {
    var dark = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem('yawmiya-theme', dark ? 'dark' : 'light'); } catch (e) { console.error(e); }
  });

  /* ---------- تشغيل ---------- */
  load();
  $('hours').value = dec(state.hoursPerDay);
  $('half').value = dec(state.halfFactor);
  renderTeam();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function (e) { console.error(e); });
    });
  }
})();
