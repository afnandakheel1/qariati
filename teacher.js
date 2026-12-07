/* ================= قارئتي الصغيرة — لوحة المعلمة ================= */
(function () {
  'use strict';
  var Q = window.Qariati;
  var $ = function (id) { return document.getElementById(id); };
  var S = { token: null, data: null, cls: 'all', filter: 'all', search: '' };

  function ss(k, v) {
    try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; }
  }
  function err(id, e) { $(id).textContent = typeof e === 'string' ? e : Q.errorMessage(e); $(id).classList.remove('hidden'); }
  function hide(id) { $(id).classList.add('hidden'); }

  function call(action, payload) {
    return Q.api(action, Object.assign({ token: S.token }, payload || {})).catch(function (e) {
      if (e && e.message === 'SESSION_EXPIRED') logout();
      throw e;
    });
  }

  /* ---------- الدخول ---------- */
  $('login-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    hide('login-error');
    var btn = $('login-btn');
    btn.disabled = true;
    Q.api('teacherLogin', { password: $('password').value }).then(function (d) {
      S.token = d.token;
      ss('qariati_token', d.token);
      $('password').value = '';
      return load();
    }).catch(function (e) { err('login-error', e); }).then(function () { btn.disabled = false; });
  });

  function logout() {
    S.token = null; S.data = null;
    ss('qariati_token', null);
    $('dash').classList.add('hidden');
    $('login-screen').classList.remove('hidden');
  }
  $('logout-btn').addEventListener('click', logout);

  function load() {
    hide('dash-error');
    $('refresh-btn').disabled = true;
    return call('teacherData').then(function (d) {
      S.data = d;
      $('login-screen').classList.add('hidden');
      $('dash').classList.remove('hidden');
      render();
    }).catch(function (e) {
      if (S.token) err('dash-error', e);
    }).then(function () { $('refresh-btn').disabled = false; });
  }
  $('refresh-btn').addEventListener('click', load);

  /* ---------- التصنيفات ---------- */
  function category(s) {
    if (s.asr.mastered && s.fil.mastered) return 'both';
    if (s.asr.attempts + s.fil.attempts === 0) return 'none';
    return 'follow';
  }
  var FILTERS = [
    { key: 'all', label: 'كل الطالبات', cls: 'all' },
    { key: 'both', label: '👑 أتقنّ السورتين', cls: 'gold' },
    { key: 'follow', label: '🌱 يحتجن متابعة', cls: 'red' },
    { key: 'none', label: '⏳ لم يبدأن بعد', cls: 'gray' }
  ];

  function render() {
    var d = S.data;
    $('threshold-info').textContent = 'نسبة الإتقان الحالية: ' + d.threshold + '%';

    var tabs = $('class-tabs');
    tabs.innerHTML = '';
    [{ k: 'all', n: 'كل الفصول' }].concat(d.classes.map(function (c) { return { k: c, n: c }; })).forEach(function (t) {
      var b = document.createElement('button');
      b.className = 'tab' + (S.cls === t.k ? ' active' : '');
      b.textContent = t.n;
      b.addEventListener('click', function () { S.cls = t.k; render(); });
      tabs.appendChild(b);
    });

    var inClass = d.students.filter(function (s) { return S.cls === 'all' || s.cls === S.cls; });
    var chips = $('chips');
    chips.innerHTML = '';
    FILTERS.forEach(function (f) {
      var count = f.key === 'all' ? inClass.length : inClass.filter(function (s) { return category(s) === f.key; }).length;
      var b = document.createElement('button');
      b.className = 'chip ' + f.cls + (S.filter === f.key ? ' active' : '');
      b.innerHTML = '<b>' + count + '</b>' + f.label;
      b.addEventListener('click', function () { S.filter = f.key; render(); });
      chips.appendChild(b);
    });

    var q = Q.normalizeWord(S.search.replace(/\s+/g, ''));
    var rows = inClass.filter(function (s) {
      if (S.filter !== 'all' && category(s) !== S.filter) return false;
      if (q && Q.normalizeWord(s.name.replace(/\s+/g, '')).indexOf(q) < 0) return false;
      return true;
    });

    var tb = $('tbody');
    tb.innerHTML = '';
    rows.forEach(function (s, i) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td>' + (i + 1) + '</td><td class="name">' + Q.esc(s.name) + '</td><td>' + Q.esc(s.cls) + '</td>' +
        cells(s.asr) + cells(s.fil) + '<td></td>';
      var b = document.createElement('button');
      b.className = 'btn small light';
      b.textContent = '🔎 عرض';
      b.addEventListener('click', function () { openDetail(s.id); });
      tr.lastChild.appendChild(b);
      tb.appendChild(tr);
    });
    $('empty-msg').classList.toggle('hidden', rows.length > 0);
  }

  function statusHtml(x) {
    var tag = x.manual ? '<span class="manual-tag">(قرار المعلمة)</span>'
      : (x.pendingTeacher ? '<span class="manual-tag">(🎧 بلا تصحيح آلي — استمعي لها)</span>' : '');
    if (x.mastered) return '<span class="st m">👑 أتقنت</span>' + tag;
    if (!x.attempts) return '<span class="st z">لم تبدأ</span>' + tag;
    return '<span class="st n">🌱 لم تتقن بعد</span>' + tag;
  }
  function pct(v) { return v === null || v === undefined ? '—' : v + '%'; }
  function cells(x) {
    return '<td>' + statusHtml(x) + '</td><td>' + x.attempts + '</td><td>' + pct(x.last) + '</td><td>' + pct(x.best) + '</td>';
  }

  $('search').addEventListener('input', function () { S.search = this.value; if (S.data) render(); });

  /* ---------- تفاصيل الطالبة ---------- */
  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { b.closest('.modal-bg').classList.add('hidden'); stopAudio(); });
  });
  document.querySelectorAll('.modal-bg').forEach(function (m) {
    m.addEventListener('click', function (e) { if (e.target === m) { m.classList.add('hidden'); stopAudio(); } });
  });
  function stopAudio() { document.querySelectorAll('#detail-body audio').forEach(function (a) { a.pause(); }); }

  function errorItems(errors) {
    var out = [];
    (errors || []).forEach(function (a) {
      if (a.missingAll) { out.push('الآية ' + a.ayah + ': لم تُقرأ'); return; }
      (a.errors || []).forEach(function (e) {
        if (e.type === 'missing') out.push('الآية ' + a.ayah + ': نقص «' + e.expected + '»');
        else if (e.type === 'wrong') out.push('الآية ' + a.ayah + ': «' + e.heard + '» بدل «' + e.expected + '»');
        else if (e.type === 'extra') out.push('الآية ' + a.ayah + ': زيادة «' + e.heard + '»');
      });
    });
    return out;
  }

  function openDetail(id) {
    var s = S.data.students.filter(function (x) { return x.id === id; })[0];
    if (!s) return;
    $('detail-title').textContent = s.name + ' — ' + s.cls;
    var body = $('detail-body');
    body.innerHTML = '';
    Q.SURAH_ORDER.forEach(function (k) {
      var info = s[k];
      var block = document.createElement('div');
      block.className = 'card surah-block';
      block.innerHTML = '<h3>📖 ' + Q.esc(Q.SURAHS[k].name) + ' ' + statusHtml(info) + '</h3>' +
        '<div style="color:var(--ink-soft)">المحاولات: ' + info.attempts + ' · آخر نتيجة: ' + pct(info.last) + ' · أفضل نتيجة: ' + pct(info.best) + '</div>';

      var field = document.createElement('div');
      field.className = 'field';
      field.innerHTML = '<label>حالة الإتقان</label>';
      var sel = document.createElement('select');
      [['', 'تلقائي حسب النسبة (' + (info.auto ? 'أتقنت' : 'لم تتقن') + ')'], ['mastered', '👑 أتقنت (اعتماد المعلمة)'], ['not', '🌱 لم تتقن (قرار المعلمة)']].forEach(function (o) {
        var op = document.createElement('option');
        op.value = o[0]; op.textContent = o[1];
        if (info.manual === o[0]) op.selected = true;
        sel.appendChild(op);
      });
      sel.addEventListener('change', function () {
        sel.disabled = true;
        call('setManual', { studentId: s.id, surah: k, value: sel.value }).then(function () {
          return load();
        }).then(function () { openDetail(id); }).catch(function (e) { alertBox(block, e); sel.disabled = false; });
      });
      field.appendChild(sel);
      block.appendChild(field);

      var list = S.data.attempts.filter(function (a) { return a.studentId === s.id && a.surah === k; })
        .sort(function (a, b) { return a.time < b.time ? 1 : -1; });
      if (!list.length) {
        var p = document.createElement('p');
        p.textContent = 'لا توجد محاولات بعد.';
        p.style.color = 'var(--ink-soft)';
        block.appendChild(p);
      }
      list.forEach(function (a, i) {
        var div = document.createElement('div');
        div.className = 'attempt';
        var errs = errorItems(a.errors);
        div.innerHTML =
          '<div class="row1"><span>المحاولة ' + (list.length - i) + ' · ' + Q.esc(Q.formatDate(a.time)) + '</span>' +
          (a.score === null
            ? '<span class="score" style="color:var(--lavender-dark)">🎧 للاستماع</span></div>' +
              '<div class="tr">لم يستطع جهاز الطالبة التصحيح الآلي، فحُسبت متقنة. استمعي للتسجيل، ويمكنك تغيير حالتها من الأعلى.</div>'
            : '<span class="score" style="color:' + (a.score >= S.data.threshold ? '#B07A00' : 'var(--teal-dark)') + '">' + a.score + '%</span></div>' +
              '<div class="tr">ما سمعه الجهاز: ' + Q.esc(a.transcript) + '</div>' +
              (errs.length ? '<ul>' + errs.map(function (t) { return '<li>' + Q.esc(t) + '</li>'; }).join('') + '</ul>' : '<div class="tr">✅ لا أخطاء مكتشفة</div>'));
        if (a.audioId) {
          var pb = document.createElement('button');
          pb.className = 'btn small';
          pb.textContent = '▶️ استماع للتسجيل';
          pb.addEventListener('click', function () { playAudio(a, div, pb); });
          div.appendChild(pb);
        }
        div.appendChild(deleteButton(a, div, id));
        block.appendChild(div);
      });
      body.appendChild(block);
    });
    $('detail-modal').classList.remove('hidden');
  }

  // زر حذف التسميع: يحتاج ضغطتين للتأكيد
  function deleteButton(a, div, studentId) {
    var del = document.createElement('button');
    var label = '🗑️ حذف هذا التسميع';
    del.className = 'btn small light';
    del.style.margin = '6px';
    del.textContent = label;
    var armed = false, timer = null;
    function reset() { armed = false; del.textContent = label; del.className = 'btn small light'; }
    del.addEventListener('click', function () {
      if (!armed) {
        armed = true;
        del.className = 'btn small pink';
        del.textContent = '⚠️ اضغطي مرة أخرى لتأكيد الحذف';
        timer = setTimeout(reset, 5000);
        return;
      }
      clearTimeout(timer);
      del.disabled = true;
      del.textContent = '⏳ جاري الحذف...';
      call('deleteAttempt', { attemptId: a.id }).then(function () {
        return load();
      }).then(function () { openDetail(studentId); }).catch(function (e) {
        del.disabled = false; reset(); alertBox(div, e);
      });
    });
    return del;
  }

  function alertBox(parent, e) {
    var n = document.createElement('div');
    n.className = 'notice error';
    n.textContent = Q.errorMessage(e);
    parent.appendChild(n);
  }

  function playAudio(a, div, btn) {
    btn.disabled = true;
    btn.textContent = '⏳ جاري التحميل...';
    call('getAudio', { fileId: a.audioId }).then(function (d) {
      var bin = atob(d.base64), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      var url = URL.createObjectURL(new Blob([arr], { type: d.mime || a.mime || 'audio/webm' }));
      var au = document.createElement('audio');
      au.controls = true;
      au.src = url;
      fixDuration(au);
      btn.replaceWith(au);
      var p = au.play();
      if (p && p.catch) p.catch(function () {});
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = '▶️ استماع للتسجيل';
      alertBox(div, e);
    });
  }

  // تسجيلات webm من Chrome لا تحمل مدتها، فنحسبها لتعمل شريط التقديم
  function fixDuration(au) {
    au.addEventListener('loadedmetadata', function f() {
      au.removeEventListener('loadedmetadata', f);
      if (au.duration === Infinity) {
        au.currentTime = 1e101;
        au.addEventListener('timeupdate', function g() { au.removeEventListener('timeupdate', g); au.currentTime = 0; });
      }
    });
  }

  /* ---------- الإعدادات ---------- */
  $('settings-btn').addEventListener('click', function () {
    $('threshold-input').value = S.data ? S.data.threshold : 50;
    hide('settings-msg');
    $('settings-modal').classList.remove('hidden');
  });
  $('save-threshold').addEventListener('click', function () {
    var v = Number($('threshold-input').value);
    var msg = $('settings-msg');
    if (!(v >= 1 && v <= 100)) { msg.className = 'notice error'; msg.textContent = 'اكتبي رقمًا من 1 إلى 100.'; return; }
    $('save-threshold').disabled = true;
    call('setThreshold', { threshold: v }).then(function () {
      msg.className = 'notice info'; msg.textContent = '✅ تم الحفظ';
      return load();
    }).catch(function (e) { msg.className = 'notice error'; msg.textContent = Q.errorMessage(e); })
      .then(function () { $('save-threshold').disabled = false; });
  });

  /* ---------- التصدير إلى Excel ---------- */
  function statusText(x) { return x.mastered ? 'أتقنت' : (x.attempts ? 'لم تتقن بعد' : 'لم تبدأ'); }
  function catText(s) { return { both: 'أتقنت السورتين', follow: 'تحتاج متابعة', none: 'لم تبدأ' }[category(s)]; }
  function num(v) { return v === null || v === undefined ? '' : v; }

  $('export-btn').addEventListener('click', function () {
    var d = S.data;
    if (!d) return;
    var byId = {};
    d.students.forEach(function (s) { byId[s.id] = s; });
    var summary = [['الفصل', 'اسم الطالبة', 'حالة العصر', 'محاولات العصر', 'آخر نتيجة العصر %', 'أفضل نتيجة العصر %',
      'حالة الفيل', 'محاولات الفيل', 'آخر نتيجة الفيل %', 'أفضل نتيجة الفيل %', 'التصنيف']];
    d.students.forEach(function (s) {
      summary.push([s.cls, s.name, statusText(s.asr), s.asr.attempts, num(s.asr.last), num(s.asr.best),
        statusText(s.fil), s.fil.attempts, num(s.fil.last), num(s.fil.best), catText(s)]);
    });
    var log = [['التاريخ', 'الفصل', 'اسم الطالبة', 'السورة', 'الدرجة %', 'ما سمعه الجهاز', 'الأخطاء']];
    d.attempts.slice().sort(function (a, b) { return a.time < b.time ? -1 : 1; }).forEach(function (a) {
      var s = byId[a.studentId] || { cls: '', name: a.studentId };
      log.push([Q.formatDate(a.time), s.cls, s.name, Q.SURAHS[a.surah] ? Q.SURAHS[a.surah].name : a.surah,
        a.score === null ? 'استماع المعلمة' : a.score, a.transcript, errorItems(a.errors).join(' | ')]);
    });
    var date = new Date().toISOString().slice(0, 10);
    if (window.XLSX) {
      var wb = XLSX.utils.book_new();
      var ws1 = XLSX.utils.aoa_to_sheet(summary);
      ws1['!cols'] = [{ wch: 14 }, { wch: 32 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 16 }];
      var ws2 = XLSX.utils.aoa_to_sheet(log);
      ws2['!cols'] = [{ wch: 20 }, { wch: 14 }, { wch: 32 }, { wch: 12 }, { wch: 9 }, { wch: 60 }, { wch: 60 }];
      XLSX.utils.book_append_sheet(wb, ws1, 'ملخص النتائج');
      XLSX.utils.book_append_sheet(wb, ws2, 'سجل المحاولات');
      wb.Workbook = { Views: [{ RTL: true }] };
      XLSX.writeFile(wb, 'qariati-results-' + date + '.xlsx');
    } else {
      var csv = '﻿' + summary.map(function (r) {
        return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(',');
      }).join('\r\n');
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = 'qariati-results-' + date + '.csv';
      document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); }, 1000);
    }
  });

  /* ---------- البداية ---------- */
  if (!Q.apiConfigured()) {
    err('login-error', new Error('NOT_CONFIGURED'));
    $('login-btn').disabled = true;
  } else {
    var t = ss('qariati_token');
    if (t) { S.token = t; load(); }
  }
})();
