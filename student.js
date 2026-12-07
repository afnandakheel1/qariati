/* ================= قارئتي الصغيرة — واجهة الطالبة ================= */
(function () {
  'use strict';
  var Q = window.Qariati;
  var $ = function (id) { return document.getElementById(id); };
  var MAX_SECONDS = 180;

  var state = {
    classes: null,
    classIdx: null,
    student: null,       // {id, name, cls}
    data: null,          // حالة الطالبة من الخادم
    surah: null,         // 'asr' | 'fil'
    recording: null,     // {blob, mime, transcript}
    lastResult: null
  };

  /* ---------- التنقل بين الشاشات ---------- */
  function show(name) {
    document.querySelectorAll('.screen').forEach(function (s) { s.classList.add('hidden'); });
    $('screen-' + name).classList.remove('hidden');
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('[data-go]').forEach(function (b) {
    b.addEventListener('click', function () { show(b.getAttribute('data-go')); });
  });
  function showError(id, err) {
    var box = $(id);
    box.textContent = typeof err === 'string' ? err : Q.errorMessage(err);
    box.classList.remove('hidden');
  }
  function hideError(id) { $(id).classList.add('hidden'); }

  /* ================================================================
     المسجّل: يسجل الصوت (MediaRecorder) ويتعرف على الكلام (Web Speech)
     ================================================================ */
  function getSR() { return window.SpeechRecognition || window.webkitSpeechRecognition || null; }

  function support() {
    return {
      mic: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && typeof window.MediaRecorder !== 'undefined',
      speech: !!getSR()
    };
  }

  function normText(t) { return Q.tokenize(t).map(function (x) { return x.n; }).join(' '); }

  function Recorder(opts) {
    this.withAudio = !opts || opts.audio !== false;
    this.text = '';
    this.interim = '';
    this.active = false;
    this.fatal = null;
    this.restarts = 0;
  }

  Recorder.prototype._add = function (t) {
    t = String(t || '').trim();
    var nt = normText(t), cur = normText(this.text);
    if (!nt) return;
    if (cur && nt.indexOf(cur) === 0) { this.text = t; return; }     // بعض أجهزة أندرويد تعيد النص كاملًا
    if (cur && cur.slice(-nt.length) === nt) return;                 // تكرار من المحرك
    this.text = (this.text + ' ' + t).trim();
  };

  Recorder.prototype._startRecognition = function () {
    var self = this, SR = getSR();
    if (!SR) { self._recDone(); return; }
    var rec = new SR();
    self.rec = rec;
    rec.lang = 'ar-SA';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    var seen = {};
    rec.onresult = function (e) {
      var interim = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var res = e.results[i];
        if (res.isFinal) {
          if (!seen[i]) { seen[i] = true; self._add(res[0].transcript); }
        } else {
          interim += ' ' + res[0].transcript;
        }
      }
      self.interim = interim.trim();
    };
    rec.onerror = function (e) {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture' || e.error === 'language-not-supported') {
        self.fatal = e.error;
      }
      self.lastError = e.error;
    };
    rec.onend = function () {
      if (self.interim) { self._add(self.interim); self.interim = ''; }
      if (self.active && !self.fatal && self.restarts < 60) {
        self.restarts++;
        setTimeout(function () { if (self.active) { try { self._startRecognition(); } catch (err) { self._recDone(); } } else self._recDone(); }, 120);
      } else {
        self._recDone();
      }
    };
    try { rec.start(); } catch (err) { self.fatal = 'start-failed'; self._recDone(); }
  };

  Recorder.prototype.start = function () {
    var self = this;
    self.active = true;
    self.recDone = new Promise(function (resolve) { self._recDone = function () { resolve(); self._recDone = function () {}; }; });
    // نبدأ التعرف على الكلام فورًا داخل ضغطة الزر (مطلوب في بعض المتصفحات)
    self._startRecognition();
    if (!self.withAudio) return Promise.resolve();

    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (stream) {
      self.stream = stream;
      var types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      var mime = '';
      for (var i = 0; i < types.length; i++) {
        if (window.MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(types[i])) { mime = types[i]; break; }
      }
      self.mime = mime;
      self.chunks = [];
      self.mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      self.mrDone = new Promise(function (resolve) { self.mr.onstop = resolve; });
      self.mr.ondataavailable = function (e) { if (e.data && e.data.size) self.chunks.push(e.data); };
      self.mr.start(1000);
      self._startMeter(stream);
    }, function (err) {
      self.active = false;
      try { self.rec && self.rec.abort(); } catch (e) {}
      throw err;
    });
  };

  Recorder.prototype._startMeter = function (stream) {
    var self = this;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      self.ac = new AC();
      var src = self.ac.createMediaStreamSource(stream);
      var an = self.ac.createAnalyser();
      an.fftSize = 64;
      src.connect(an);
      var buf = new Uint8Array(an.frequencyBinCount);
      var bars = document.querySelectorAll('#level i');
      (function loop() {
        if (!self.active) return;
        an.getByteFrequencyData(buf);
        for (var i = 0; i < bars.length; i++) {
          var v = buf[i * 2 + 1] || 0;
          bars[i].style.height = Math.max(6, Math.round(v / 255 * 40)) + 'px';
        }
        requestAnimationFrame(loop);
      })();
    } catch (e) { /* المؤشر اختياري */ }
  };

  Recorder.prototype.stop = function () {
    var self = this;
    self.active = false;
    try { self.rec && self.rec.stop(); } catch (e) {}
    if (self.mr && self.mr.state !== 'inactive') { try { self.mr.stop(); } catch (e) {} }
    var timeout = new Promise(function (r) { setTimeout(r, 4000); });
    return Promise.all([
      Promise.race([self.recDone, timeout]),
      self.mrDone || Promise.resolve()
    ]).then(function () {
      if (self.interim) { self._add(self.interim); self.interim = ''; }
      if (self.stream) self.stream.getTracks().forEach(function (t) { t.stop(); });
      try { self.ac && self.ac.close(); } catch (e) {}
      var blob = self.chunks && self.chunks.length ? new Blob(self.chunks, { type: (self.mime || 'audio/webm').split(';')[0] }) : null;
      return { blob: blob, mime: self.mime || (blob && blob.type) || 'audio/webm', transcript: self.text.trim(), fatal: self.fatal };
    });
  };

  Recorder.prototype.cancel = function () {
    this.active = false;
    try { this.rec && this.rec.abort(); } catch (e) {}
    try { this.mr && this.mr.state !== 'inactive' && this.mr.stop(); } catch (e) {}
    if (this.stream) this.stream.getTracks().forEach(function (t) { t.stop(); });
    try { this.ac && this.ac.close(); } catch (e) {}
  };

  function micErrorMessage(err) {
    var n = (err && (err.name || err.message)) || '';
    if (/NotAllowed|Permission|not-allowed/i.test(n)) return 'لم يُسمح باستخدام الميكروفون. اضغطي على رمز القفل 🔒 بجانب رابط الموقع واسمحي بالميكروفون، ثم أعيدي المحاولة.';
    if (/NotFound|audio-capture/i.test(n)) return 'لم نجد ميكروفونًا في هذا الجهاز.';
    return 'تعذّر تشغيل الميكروفون (' + n + ').';
  }

  function fatalMessage(code) {
    if (code === 'not-allowed' || code === 'service-not-allowed') return 'لم يُسمح بخدمة التعرف على الكلام. في الآيفون والآيباد: الإعدادات ← عام ← لوحة المفاتيح ← فعّلي «الإملاء»، ثم اسمحي للموقع بالميكروفون.';
    if (code === 'audio-capture') return 'الجهاز لم يسمح بالتسجيل والتعرف على الكلام معًا. جرّبي متصفح Chrome على أندرويد أو Safari على الآيفون/الآيباد، وأخبري المعلمة.';
    if (code === 'language-not-supported') return 'خدمة التعرف على الكلام في هذا الجهاز لا تدعم العربية.';
    return '';
  }

  /* ================================================================
     الشاشات
     ================================================================ */
  var CLASS_EMOJI = ['🌸', '⭐', '🌷'];

  function loadClasses() {
    if (!Q.apiConfigured()) {
      $('class-loading').classList.add('hidden');
      showError('class-error', new Error('NOT_CONFIGURED'));
      return Promise.resolve();
    }
    return Q.api('getClasses').then(function (data) {
      state.classes = data.classes;
      $('class-loading').classList.add('hidden');
      var list = $('class-list');
      list.innerHTML = '';
      data.classes.forEach(function (c, i) {
        var b = document.createElement('button');
        b.className = 'class-btn';
        b.innerHTML = '<span class="emoji">' + CLASS_EMOJI[i % 3] + '</span><span></span>';
        b.lastChild.textContent = c.name;
        b.addEventListener('click', function () { openClass(i); });
        list.appendChild(b);
      });
    }).catch(function (err) {
      $('class-loading').classList.add('hidden');
      showError('class-error', err);
    });
  }

  function openClass(i) {
    state.classIdx = i;
    var c = state.classes[i];
    $('name-title').textContent = 'اختاري اسمك — ' + c.name;
    var list = $('name-list');
    list.innerHTML = '';
    c.students.forEach(function (s) {
      var b = document.createElement('button');
      b.className = 'name-btn';
      b.textContent = s.name;
      b.addEventListener('click', function () {
        chooseStudent({ id: s.id, name: s.name, cls: c.name });
      });
      list.appendChild(b);
    });
    show('name');
  }

  function firstName(n) { return String(n || '').split(' ')[0]; }

  function chooseStudent(s) {
    state.student = s;
    state.data = null;
    Q.store.set('qariati_student', JSON.stringify(s));
    $('welcome-name').textContent = firstName(s.name);
    hideError('welcome-error');
    show('welcome');
    Q.api('getStudent', { studentId: s.id }).then(function (d) { state.data = d; }).catch(function () {});
  }

  $('not-me').addEventListener('click', function () {
    Q.store.del('qariati_student');
    state.student = null;
    show('class');
  });
  $('surahs-back').addEventListener('click', function () {
    Q.store.del('qariati_student');
    state.student = null;
    show('class');
  });

  $('welcome-go').addEventListener('click', function () {
    var btn = $('welcome-go');
    btn.disabled = true;
    hideError('welcome-error');
    var p = state.data ? Promise.resolve(state.data) : Q.api('getStudent', { studentId: state.student.id });
    p.then(function (d) {
      state.data = d;
      renderSurahs();
      show('surahs');
    }).catch(function (err) {
      if (err && err.message === 'UNKNOWN_STUDENT') { Q.store.del('qariati_student'); }
      showError('welcome-error', err);
    }).then(function () { btn.disabled = false; });
  });

  function scoreText(v) { return v === null || v === undefined ? '—' : v + '%'; }

  function renderSurahs() {
    var d = state.data;
    $('surahs-name').textContent = 'قارئتنا ' + d.student.name;
    var wrap = $('surah-cards');
    wrap.innerHTML = '';
    var both = true;
    Q.SURAH_ORDER.forEach(function (k) {
      var info = d.surahs[k], surah = Q.SURAHS[k];
      if (!info.mastered) both = false;
      var card = document.createElement('div');
      card.className = 'card surah-card ' + k;
      card.innerHTML =
        (info.mastered ? '<div class="crown-float">👑</div>' : '') +
        '<div class="top"><svg class="mushaf"><use href="#mushaf"/></svg><div>' +
        '<h3>📖 ' + Q.esc(surah.name) + '</h3><div class="meta">' + surah.ayat.length + ' آيات</div></div></div>' +
        '<span class="status-badge ' + (info.mastered ? 'mastered">👑 أتقنت' : 'notyet">🌱 لم تتقن بعد') + '</span>' +
        '<div class="stats">' +
        '<div class="stat"><b>' + info.attempts + '</b><span>عدد المحاولات</span></div>' +
        '<div class="stat"><b>' + scoreText(info.last) + '</b><span>آخر نتيجة</span></div>' +
        '<div class="stat"><b>' + scoreText(info.best) + '</b><span>أفضل نتيجة</span></div>' +
        '</div>';
      var btn = document.createElement('button');
      btn.className = 'btn block ' + (k === 'asr' ? '' : 'lavender');
      btn.textContent = info.attempts ? '🎤 سمّعي السورة مرة أخرى' : '🎤 سمّعي السورة';
      btn.addEventListener('click', function () { openRecite(k); });
      card.appendChild(btn);
      wrap.appendChild(card);
    });
    $('both-mastered').classList.toggle('hidden', !both);
  }

  /* ---------- شاشة التسميع ---------- */
  var recorder = null, timerId = null, seconds = 0;

  function ayatHtml(ayat, startNum) {
    return ayat.map(function (a, i) {
      return Q.esc(a) + ' <span class="ayah-num">' + ((startNum || 1) + i) + '</span>';
    }).join(' ');
  }

  function resetRecite() {
    if (recorder) { recorder.cancel(); recorder = null; }
    clearInterval(timerId);
    state.recording = null;
    $('mic-btn').classList.remove('recording');
    $('mic-btn').textContent = '🎤';
    $('mic-btn').disabled = false;
    $('mic-label').textContent = 'اضغطي لتبدئي التسجيل';
    $('timer').classList.add('hidden');
    $('level').classList.add('hidden');
    $('mic-zone').classList.remove('hidden');
    $('audio-box').classList.add('hidden');
    $('no-speech').classList.add('hidden');
    $('sending').classList.add('hidden');
    $('send-btn').disabled = false;
    $('review-card').classList.remove('hidden');
    hideError('recite-error');
    var old = $('audio-player').src;
    if (old && old.indexOf('blob:') === 0) URL.revokeObjectURL(old);
    $('audio-player').removeAttribute('src');
  }

  function openRecite(k) {
    state.surah = k;
    var surah = Q.SURAHS[k];
    $('recite-title').textContent = surah.name;
    $('review-text').innerHTML = ayatHtml(surah.ayat);
    $('review-details').open = false;
    resetRecite();
    var sup = support();
    var warn = $('support-warning');
    if (!sup.mic) {
      warn.className = 'notice warn';
      warn.textContent = 'هذا المتصفح لا يدعم التسجيل الصوتي. افتحي الرابط في Chrome (أندرويد) أو Safari (آيفون وآيباد).';
      warn.classList.remove('hidden');
      $('mic-btn').disabled = true;
    } else if (!sup.speech) {
      warn.className = 'notice info';
      warn.textContent = '🎧 سجّلي تلاوتك وأرسليها، والمعلمة ستستمع لها.';
      warn.classList.remove('hidden');
    } else {
      warn.classList.add('hidden');
    }
    show('recite');
  }

  $('recite-back').addEventListener('click', function () { resetRecite(); renderSurahs(); show('surahs'); });

  function fmt(s) { return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }

  $('mic-btn').addEventListener('click', function () {
    if (recorder && recorder.active) { stopRecording(); return; }
    hideError('recite-error');
    $('review-details').open = false;
    $('review-card').classList.add('hidden');   // نخفي النص أثناء التسميع
    recorder = new Recorder();
    var btn = $('mic-btn');
    btn.disabled = true;
    recorder.start().then(function () {
      btn.disabled = false;
      btn.classList.add('recording');
      btn.textContent = '⏹';
      $('mic-label').textContent = 'أسمعك... اضغطي عندما تنتهين';
      seconds = 0;
      $('timer').textContent = '0:00';
      $('timer').classList.remove('hidden');
      $('level').classList.remove('hidden');
      timerId = setInterval(function () {
        seconds++;
        $('timer').textContent = fmt(seconds);
        if (seconds >= MAX_SECONDS) stopRecording();
      }, 1000);
    }).catch(function (err) {
      btn.disabled = false;
      recorder = null;
      $('review-card').classList.remove('hidden');
      showError('recite-error', micErrorMessage(err));
    });
  });

  function stopRecording() {
    if (!recorder || !recorder.active) return;
    clearInterval(timerId);
    var btn = $('mic-btn');
    btn.disabled = true;
    btn.classList.remove('recording');
    $('mic-label').textContent = 'لحظة...';
    $('level').classList.add('hidden');
    recorder.stop().then(function (res) {
      recorder = null;
      btn.disabled = false;
      btn.textContent = '🎤';
      state.recording = res;
      $('mic-zone').classList.add('hidden');
      $('timer').classList.add('hidden');
      $('audio-box').classList.remove('hidden');
      if (res.blob) {
        var player = $('audio-player');
        player.src = URL.createObjectURL(res.blob);
        player.onloadedmetadata = function () {   // إصلاح مدة تسجيلات webm
          player.onloadedmetadata = null;
          if (player.duration === Infinity) {
            player.currentTime = 1e101;
            player.ontimeupdate = function () { player.ontimeupdate = null; player.currentTime = 0; };
          }
        };
      }
      var ns = $('no-speech');
      var problem = '', info = '';
      res.teacherMode = false;
      if (!res.blob) problem = 'لم يُحفظ صوت في التسجيل. أعيدي التسجيل من فضلك.';
      else if (!res.transcript && seconds < 5) problem = 'التسجيل قصير جدًا 🙈 اقرئي السورة كاملة ثم اضغطي إيقاف.';
      else if (res.fatal || !res.transcript || !support().speech) {
        // الجهاز لم يستطع التصحيح الآلي: نرسل التسجيل لتستمع له المعلمة
        res.teacherMode = true;
        info = '🎧 أحسنتِ! أرسلي تسجيلك، والمعلمة ستستمع له.';
      }
      ns.className = 'notice ' + (info ? 'info' : 'warn');
      if (problem) { ns.textContent = problem; ns.classList.remove('hidden'); $('send-btn').disabled = true; }
      else if (info) { ns.textContent = info; ns.classList.remove('hidden'); $('send-btn').disabled = false; }
      else { ns.classList.add('hidden'); $('send-btn').disabled = false; }
    });
  }

  $('rerecord-btn').addEventListener('click', function () { resetRecite(); $('review-card').classList.add('hidden'); });

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  $('send-btn').addEventListener('click', function () {
    var rec = state.recording;
    if (!rec || !rec.blob || (!rec.transcript && !rec.teacherMode)) return;
    var surah = Q.SURAHS[state.surah];
    var result = rec.teacherMode ? null : Q.compareRecitation(surah.ayat, rec.transcript);
    var errors = result ? result.ayat.filter(function (a) { return !a.ok; }).map(function (a) {
      return { ayah: a.n, missingAll: a.missingAll, errors: a.errors };
    }) : [];
    $('audio-box').classList.add('hidden');
    $('sending').classList.remove('hidden');
    hideError('recite-error');
    blobToBase64(rec.blob).then(function (b64) {
      return Q.api('submitAttempt', {
        studentId: state.student.id,
        surah: state.surah,
        mode: rec.teacherMode ? 'teacher' : 'auto',
        score: result ? result.score : null,
        transcript: rec.transcript,
        errors: errors,
        audioBase64: b64,
        mime: rec.mime
      });
    }).then(function (d) {
      var wasMastered = state.data && state.data.surahs[state.surah].mastered;
      state.data = d;
      state.lastResult = result;
      $('sending').classList.add('hidden');
      var celebrate = !wasMastered && d.surahs[state.surah].mastered;
      if (result) renderResult(result, rec.transcript, d.surahs[state.surah].mastered, celebrate);
      else renderTeacherResult(d.surahs[state.surah].mastered, celebrate);
      show('result');
    }).catch(function (err) {
      $('sending').classList.add('hidden');
      $('audio-box').classList.remove('hidden');
      showError('recite-error', Q.errorMessage(err) + ' تسجيلك ما زال موجودًا، اضغطي «أرسلي للتصحيح» مرة أخرى.');
    });
  });

  /* ---------- النتيجة ---------- */
  function ring(score, color) {
    var r = 70, c = 2 * Math.PI * r, off = c * (1 - score / 100);
    return '<svg viewBox="0 0 170 170"><circle cx="85" cy="85" r="' + r + '" fill="none" stroke="#F3EAD9" stroke-width="16"/>' +
      '<circle cx="85" cy="85" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="16" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg>' +
      '<div class="val"><b>' + score + '%</b><span>الكلمات الصحيحة</span></div>';
  }

  function ayahWordsHtml(result, ayahIdx) {
    return result.words.filter(function (w) { return w.ayah === ayahIdx; }).map(function (w) {
      var cls = w.status === 'wrong' || w.status === 'missing' ? 'w-' + w.status : '';
      return cls ? '<span class="' + cls + '">' + Q.esc(w.raw) + '</span>' : Q.esc(w.raw);
    }).join(' ');
  }

  function errorLine(e) {
    if (e.type === 'missing') return 'نسيتِ كلمة «' + Q.esc(e.expected) + '»';
    if (e.type === 'wrong') return 'سمعنا «' + Q.esc(e.heard) + '» والصحيح «' + Q.esc(e.expected) + '»';
    if (e.type === 'extra') return 'زدتِ كلمة «' + Q.esc(e.heard) + '» ليست في الآية';
    return '';
  }

  function renderResult(result, transcript, mastered, celebrate) {
    var threshold = state.data.threshold;
    $('score-ring').innerHTML = ring(result.score, mastered ? '#F2B33D' : '#2FA597');
    $('result-crown').classList.toggle('hidden', !mastered);
    var msg = $('result-msg');
    if (mastered) {
      msg.className = 'result-msg win';
      msg.textContent = result.score >= threshold ? '👑 ما شاء الله! أتقنتِ ' + Q.SURAHS[state.surah].name : '👑 أنتِ متقنة لهذه السورة';
      $('result-sub').textContent = result.score === 100 ? 'تلاوة كاملة بلا أخطاء، بارك الله فيكِ 🌟' : 'أحسنتِ! راجعي الملاحظات لتكون تلاوتك كاملة 🌟';
    } else {
      msg.className = 'result-msg try';
      msg.textContent = '🌱 لم تتقني السورة بعد';
      $('result-sub').textContent = 'تحتاجين ' + threshold + '% أو أكثر. تدرّبي على الآيات الحمراء ثم سمّعي مرة أخرى 💪';
    }

    $('ayah-card').classList.remove('hidden');
    var box = $('ayah-results');
    box.innerHTML = '';
    result.ayat.forEach(function (a, i) {
      var div = document.createElement('div');
      div.className = 'ayah-result ' + (a.ok ? 'ok' : 'bad');
      if (a.ok) {
        div.innerHTML = '<div class="head">✅ الآية ' + a.n + ' صحيحة</div>';
      } else {
        var items = a.missingAll ? ['لم تقرئي هذه الآية'] : a.errors.map(errorLine);
        div.innerHTML = '<div class="head">❌ الآية ' + a.n + ' تحتاج إعادة</div>' +
          '<ul>' + items.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>' +
          '<div style="font-size:16px;color:var(--ink-soft)">الآية الصحيحة:</div>' +
          '<div class="correct">' + ayahWordsHtml(result, i) + ' <span class="ayah-num">' + a.n + '</span></div>';
        var pb = document.createElement('button');
        pb.className = 'btn pink small block';
        pb.textContent = '🎯 تدرّبي على الآية ' + a.n;
        pb.addEventListener('click', function () { openPractice(i); });
        div.appendChild(pb);
      }
      box.appendChild(div);
    });
    $('heard-text').textContent = transcript;
    if (celebrate) confetti(); else $('confetti').innerHTML = '';
  }

  function renderTeacherResult(mastered, celebrate) {
    $('score-ring').innerHTML = '<div style="font-size:90px;line-height:1.6">🎧</div>';
    $('result-crown').classList.toggle('hidden', !mastered);
    var msg = $('result-msg');
    msg.className = 'result-msg ' + (mastered ? 'win' : 'try');
    msg.textContent = mastered ? '👑 أحسنتِ! سجّلتِ ' + Q.SURAHS[state.surah].name : '✅ وصل تسجيلك';
    $('result-sub').textContent = 'المعلمة ستستمع لتلاوتك 🤍';
    $('ayah-card').classList.add('hidden');
    if (celebrate) confetti(); else $('confetti').innerHTML = '';
  }

  $('again-btn').addEventListener('click', function () { openRecite(state.surah); });
  $('to-surahs-btn').addEventListener('click', function () { renderSurahs(); show('surahs'); });

  function confetti() {
    var c = $('confetti');
    c.innerHTML = '';
    var items = ['⭐', '🌙', '✨', '👑', '💛', '🌟', '🎉'];
    for (var i = 0; i < 60; i++) {
      var s = document.createElement('span');
      s.textContent = items[i % items.length];
      s.style.left = Math.random() * 100 + 'vw';
      s.style.animationDuration = (2.5 + Math.random() * 2.5) + 's';
      s.style.animationDelay = (Math.random() * 1.2) + 's';
      s.style.fontSize = (18 + Math.random() * 22) + 'px';
      c.appendChild(s);
    }
    setTimeout(function () { c.innerHTML = ''; }, 7000);
  }

  /* ---------- التدرّب على آية واحدة (لا يُحفظ) ---------- */
  var practiceIdx = null, practiceRec = null;

  function openPractice(i) {
    practiceIdx = i;
    var ayah = Q.SURAHS[state.surah].ayat[i];
    $('practice-title').textContent = Q.SURAHS[state.surah].name + ' — الآية ' + (i + 1);
    $('practice-text').innerHTML = Q.esc(ayah) + ' <span class="ayah-num">' + (i + 1) + '</span>';
    $('practice-result').innerHTML = '';
    $('practice-label').textContent = 'اضغطي لتقرئي الآية';
    $('practice-mic').classList.remove('recording');
    $('practice-mic').textContent = '🎤';
    show('practice');
  }

  $('practice-back').addEventListener('click', function () {
    if (practiceRec) { practiceRec.cancel(); practiceRec = null; }
    show('result');
  });

  $('practice-mic').addEventListener('click', function () {
    var btn = $('practice-mic');
    if (!support().speech) {
      $('practice-result').innerHTML = '<div class="notice warn">هذا المتصفح لا يدعم التعرف على الكلام.</div>';
      return;
    }
    if (practiceRec && practiceRec.active) {
      btn.disabled = true;
      practiceRec.stop().then(function (res) {
        practiceRec = null;
        btn.disabled = false;
        btn.classList.remove('recording');
        btn.textContent = '🎤';
        $('practice-label').textContent = 'اضغطي لتقرئي الآية مرة أخرى';
        var out = $('practice-result');
        if (res.fatal) { out.innerHTML = '<div class="notice error">' + Q.esc(fatalMessage(res.fatal)) + '</div>'; return; }
        if (!res.transcript) { out.innerHTML = '<div class="notice warn">لم نسمع كلمات واضحة، اقرئي بصوت أوضح 🙈</div>'; return; }
        var r = Q.compareRecitation([Q.SURAHS[state.surah].ayat[practiceIdx]], res.transcript);
        var a = r.ayat[0];
        if (a.ok) {
          out.innerHTML = '<div class="ayah-result ok"><div class="head">✅ أحسنتِ! قرأتِ الآية صحيحة 🌟</div></div>';
        } else {
          var items = a.missingAll ? ['لم نسمع كلمات من الآية'] : a.errors.map(errorLine);
          out.innerHTML = '<div class="ayah-result bad"><div class="head">❌ حاولي مرة أخرى</div><ul>' +
            items.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>' +
            '<div class="correct">' + ayahWordsHtml(r, 0) + '</div></div>';
        }
      });
      return;
    }
    practiceRec = new Recorder({ audio: false });
    $('practice-result').innerHTML = '';
    practiceRec.start();
    btn.classList.add('recording');
    btn.textContent = '⏹';
    $('practice-label').textContent = 'أسمعك... اضغطي عندما تنتهين';
  });

  /* ---------- البداية ---------- */
  function init() {
    var saved = null;
    try { saved = JSON.parse(Q.store.get('qariati_student') || 'null'); } catch (e) { saved = null; }
    loadClasses();
    if (saved && saved.id && Q.apiConfigured()) chooseStudent(saved);
  }
  init();

  // للاختبار فقط
  window.__qariatiStudent = { Recorder: Recorder, state: state };
})();
