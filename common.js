/* =================================================================
   قارئتي الصغيرة — الملف المشترك
   نص السور + خوارزمية مقارنة التلاوة + الاتصال بقاعدة البيانات
   ================================================================= */
(function (global) {
  'use strict';

  // ---------- نص السورتين (بالرسم الإملائي المشكول) ----------
  var SURAHS = {
    asr: {
      id: 'asr',
      name: 'سورة العصر',
      ayat: [
        'وَالْعَصْرِ',
        'إِنَّ الْإِنسَانَ لَفِي خُسْرٍ',
        'إِلَّا الَّذِينَ آمَنُوا وَعَمِلُوا الصَّالِحَاتِ وَتَوَاصَوْا بِالْحَقِّ وَتَوَاصَوْا بِالصَّبْرِ'
      ]
    },
    fil: {
      id: 'fil',
      name: 'سورة الفيل',
      ayat: [
        'أَلَمْ تَرَ كَيْفَ فَعَلَ رَبُّكَ بِأَصْحَابِ الْفِيلِ',
        'أَلَمْ يَجْعَلْ كَيْدَهُمْ فِي تَضْلِيلٍ',
        'وَأَرْسَلَ عَلَيْهِمْ طَيْرًا أَبَابِيلَ',
        'تَرْمِيهِم بِحِجَارَةٍ مِّن سِجِّيلٍ',
        'فَجَعَلَهُمْ كَعَصْفٍ مَّأْكُولٍ'
      ]
    }
  };
  var SURAH_ORDER = ['asr', 'fil'];

  // كلمات لا تُحسب زيادة خاطئة (الاستعاذة والبسملة والختام)
  var IGNORED_EXTRAS = {};
  ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم', 'بسم', 'الله', 'الرحمن', 'الرحيم',
   'صدق', 'العظيم', 'سوره', 'العصر', 'الفيل'].forEach(function (w) { IGNORED_EXTRAS[w] = true; });

  // ---------- توحيد الكتابة العربية للمقارنة ----------
  function normalizeWord(w) {
    return String(w || '')
      .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g, '') // التشكيل والتطويل
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/[^ء-ي]/g, '');
  }

  function tokenize(text) {
    return String(text || '')
      .replace(/[،؛؟۔.,!?؛،:"'()\[\]{}\-–—]/g, ' ')
      .split(/\s+/)
      .map(function (raw) { return { raw: raw, n: normalizeWord(raw) }; })
      .filter(function (t) { return t.n.length > 0; });
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    var m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    var prev = new Array(n + 1), cur = new Array(n + 1), i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      var t = prev; prev = cur; cur = t;
    }
    return prev[n];
  }

  // هل الكلمتان متطابقتان؟ 'exact' أو 'near' (فرق حرف بسيط بسبب محرك التعرف) أو false
  function wordMatch(a, b) {
    if (a === b) return 'exact';
    var maxLen = Math.max(a.length, b.length);
    if (Math.min(a.length, b.length) < 4) return false;
    var sim = 1 - levenshtein(a, b) / maxLen;
    return sim >= 0.8 ? 'near' : false;
  }

  /* مقارنة ما سمعه المحرك بنص السورة.
     ayatList: مصفوفة الآيات. heardText: النص الذي تعرّف عليه المحرك.
     يرجع: { score, totalWords, correctWords, ayat:[{n, text, ok, missingAll, errors:[...]}], words:[...] } */
  function compareRecitation(ayatList, heardText) {
    var ref = [];
    ayatList.forEach(function (ayah, ai) {
      tokenize(ayah).forEach(function (t, wi) { ref.push({ raw: t.raw, n: t.n, ayah: ai, idx: wi }); });
    });
    var hyp = tokenize(heardText);
    var R = ref.length, H = hyp.length, i, j;

    // جدول المسافة بين الكلمات
    var d = [], match = [];
    for (i = 0; i <= R; i++) { d.push(new Array(H + 1)); match.push(new Array(H + 1)); }
    for (i = 0; i <= R; i++) d[i][0] = i;
    for (j = 0; j <= H; j++) d[0][j] = j;
    for (i = 1; i <= R; i++) {
      for (j = 1; j <= H; j++) {
        var m = wordMatch(ref[i - 1].n, hyp[j - 1].n);
        match[i][j] = m;
        d[i][j] = Math.min(
          d[i - 1][j - 1] + (m ? 0 : 1),
          d[i - 1][j] + 1,   // كلمة ناقصة
          d[i][j - 1] + 1    // كلمة زائدة
        );
      }
    }

    // تتبّع المسار
    var ops = [];
    i = R; j = H;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (match[i][j] ? 0 : 1)) {
        ops.push({ type: match[i][j] ? 'ok' : 'wrong', r: i - 1, h: j - 1, near: match[i][j] === 'near' });
        i--; j--;
      } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
        ops.push({ type: 'missing', r: i - 1, h: null }); i--;
      } else {
        ops.push({ type: 'extra', r: null, h: j - 1, before: i }); j--;
      }
    }
    ops.reverse();

    var ayat = ayatList.map(function (text, ai) {
      return { n: ai + 1, text: text, ok: true, missingAll: false, errors: [] };
    });
    var words = ref.map(function (w) { return { raw: w.raw, ayah: w.ayah, status: 'missing', heard: '' }; });
    var correct = 0;
    var refSet = {};
    ref.forEach(function (w) { refSet[w.n] = true; });

    // أول وآخر كلمة صحيحة، لتجاهل الكلام قبل البدء وبعد الانتهاء
    var firstOk = -1, lastOk = -1;
    ops.forEach(function (op, k) { if (op.type === 'ok') { if (firstOk < 0) firstOk = k; lastOk = k; } });

    ops.forEach(function (op, k) {
      if (op.type === 'ok') {
        correct++;
        words[op.r].status = op.near ? 'near' : 'ok';
        words[op.r].heard = hyp[op.h].raw;
      } else if (op.type === 'wrong') {
        words[op.r].status = 'wrong';
        words[op.r].heard = hyp[op.h].raw;
        ayat[ref[op.r].ayah].errors.push({ type: 'wrong', expected: ref[op.r].raw, heard: hyp[op.h].raw, word: ref[op.r].idx + 1 });
      } else if (op.type === 'missing') {
        ayat[ref[op.r].ayah].errors.push({ type: 'missing', expected: ref[op.r].raw, word: ref[op.r].idx + 1 });
      } else if (op.type === 'extra') {
        if (k < firstOk || k > lastOk) return;            // قبل البدء أو بعد الانتهاء
        if (IGNORED_EXTRAS[hyp[op.h].n]) return;           // البسملة ونحوها
        if (refSet[hyp[op.h].n]) return;                   // تكرار كلمة من السورة (تصحيح ذاتي)
        var target = Math.min(Math.max(op.before - 1, 0), R - 1);
        if (R) ayat[ref[target].ayah].errors.push({ type: 'extra', heard: hyp[op.h].raw });
      }
    });

    ayat.forEach(function (a) {
      var ayahWords = words.filter(function (w) { return w.ayah === a.n - 1; });
      a.missingAll = ayahWords.every(function (w) { return w.status === 'missing'; });
      a.ok = a.errors.length === 0;
    });

    return {
      score: R ? Math.round((correct / R) * 100) : 0,
      totalWords: R,
      correctWords: correct,
      heardWords: H,
      ayat: ayat,
      words: words
    };
  }

  // ---------- الاتصال بقاعدة البيانات (Google Apps Script) ----------
  function apiConfigured() {
    var u = global.QARIATI_API_URL || '';
    return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(u.trim()) || global.QARIATI_TEST_MODE === true;
  }

  function api(action, payload) {
    if (!apiConfigured()) return Promise.reject(new Error('NOT_CONFIGURED'));
    var body = Object.assign({ action: action }, payload || {});
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, 60000);
    return fetch(global.QARIATI_API_URL.trim(), {
      method: 'POST',
      body: JSON.stringify(body),       // نص عادي حتى لا يرفض Google الطلب
      redirect: 'follow',
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP_' + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || data.ok !== true) throw new Error((data && data.error) || 'SERVER_ERROR');
      return data;
    }, function (err) { clearTimeout(timer); throw err; });
  }

  function errorMessage(err) {
    var code = (err && err.message) || '';
    if (code === 'NOT_CONFIGURED') return 'لم يتم ربط الموقع بقاعدة البيانات بعد. على المعلمة وضع رابط Apps Script في ملف config.js.';
    if (code === 'BAD_PASSWORD') return 'كلمة المرور غير صحيحة.';
    if (code === 'SESSION_EXPIRED') return 'انتهت الجلسة، سجّلي الدخول مرة أخرى.';
    if (code === 'UNKNOWN_STUDENT') return 'لم نجد هذه الطالبة في القائمة.';
    if (code === 'NOT_FOUND') return 'هذا التسميع محذوف مسبقًا.';
    if (code === 'AbortError' || /abort/i.test(code)) return 'استغرق الاتصال وقتًا طويلًا. تأكدي من الإنترنت وحاولي مرة أخرى.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(code)) return 'تعذّر الاتصال بالإنترنت. تأكدي من الشبكة وحاولي مرة أخرى.';
    return 'حدث خطأ غير متوقع (' + code + '). حاولي مرة أخرى.';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function formatDate(t) {
    if (!t) return '—';
    var d = new Date(t);
    if (isNaN(d)) return '—';
    try {
      return d.toLocaleString('ar-SA-u-nu-latn-ca-gregory', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    } catch (e) { return d.toISOString().slice(0, 16).replace('T', ' '); }
  }

  var store = {
    get: function (k) { try { return global.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { global.localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { global.localStorage.removeItem(k); } catch (e) {} }
  };

  global.Qariati = {
    SURAHS: SURAHS,
    SURAH_ORDER: SURAH_ORDER,
    normalizeWord: normalizeWord,
    tokenize: tokenize,
    compareRecitation: compareRecitation,
    api: api,
    apiConfigured: apiConfigured,
    errorMessage: errorMessage,
    esc: esc,
    formatDate: formatDate,
    store: store
  };
})(typeof window !== 'undefined' ? window : globalThis);
