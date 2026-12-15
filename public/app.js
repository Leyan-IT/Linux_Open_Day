const socket = io({ transports: ['websocket', 'polling'], reconnection: true });
const $ = (id) => document.getElementById(id);
let identity = JSON.parse(localStorage.getItem('campusIdentity') || 'null');
let player = { tux: 0, usedRewards: [], usedCommands: [], answeredChallenges: [], challengeProgress: [], challengeCompleted: false };
let currentPage = 'home';
let challengeFrame = null;
let latestChallengeQuestion = null;
let serverUnlocked = sessionStorage.getItem('serverUnlocked') === 'true';

function syncDashboardButton() {
  const registerVisible = !$('registerCard')?.classList.contains('hidden');
  const homeVisible = !$('homePage')?.classList.contains('hidden');
  const activityVisible = !$('activityPage')?.classList.contains('hidden');
  const view = registerVisible
    ? 'register'
    : currentPage === 'challenge'
      ? 'challenge'
      : activityVisible
        ? 'activity'
        : homeVisible
          ? 'main'
          : 'register';
  document.body.dataset.view = view;
  $('dashboardJump')?.classList.toggle('hidden', view !== 'main');
}

syncDashboardButton();

if (!history.state?.page) {
  history.replaceState({ page: 'home' }, '', location.href);
  history.pushState({ page: 'home' }, '', location.href);
}

window.addEventListener('message', (event) => {
  if (event.source !== challengeFrame?.contentWindow) return;
  if (event.data?.type === 'challenge-return') {
    showHome();
    return;
  }
  if (event.data?.type === 'challenge-complete') {
    socket.emit('complete-challenge');
    player.challengeCompleted = true;
  }
  if (event.data?.type === 'challenge-answer') {
    latestChallengeQuestion = Number(event.data.questionIndex);
    socket.emit('claim-challenge-answer', {
      questionIndex: Number(event.data.questionIndex),
      answerIndex: Number(event.data.answerIndex),
    });
  }
});

window.addEventListener('popstate', (event) => {
  const page = event.state?.page;
  if (page && page !== 'home') {
    openActivity(page, false);
  } else {
    showHome(false);
    history.pushState({ page: 'home' }, '', location.href);
  }
});

function escapeHtml(value) {
  const el = document.createElement('div');
  el.textContent = value;
  return el.innerHTML;
}

function updateScore(total) {
  if (Number.isFinite(Number(total))) player.tux = Number(total);
  $('tuxScore').textContent = String(player.tux);
}

function showHome(navigate = true) {
  currentPage = 'home';
  $('activityPage').classList.add('hidden');
  $('homePage').classList.remove('hidden');
  syncDashboardButton();
  if (navigate) {
    if (history.state?.page && history.state.page !== 'home') {
      history.back();
    } else {
      history.replaceState({ page: 'home' }, '', location.href);
    }
  }
}

function backButton() {
  return '<button class="back-button" type="button" data-action="back">← العودة إلى الصفحة الرئيسية</button>';
}

function codePanel(code = '', extra = '', title = 'أدخل الكود للحصول على tux!') {
  return `
    <div class="code-panel">
      <h4>${title}</h4>
      ${extra}
      <form class="code-form" data-code-form>
        <input name="code" maxlength="30" placeholder="اكتب الكود السري" autocomplete="off" required>
        <button class="primary" type="submit">تحقق من الكود</button>
      </form>
      <p class="reward-status" data-reward-status></p>
    </div>`;
}

socket.on('connect', () => {
  $('connectionDot').classList.add('online');
  $('connectionText').textContent = 'متصل بالخادم';
});
socket.on('disconnect', () => {
  $('connectionDot').classList.remove('online');
  $('connectionText').textContent = 'إعادة الاتصال...';
});
socket.on('joined', (data) => {
  identity = data;
  localStorage.setItem('campusIdentity', JSON.stringify(data));
  player = {
    tux: data.tux ?? 0,
    usedRewards: data.usedRewards ?? [],
    usedCommands: data.usedCommands ?? [],
    answeredChallenges: data.answeredChallenges ?? [],
    challengeProgress: data.challengeProgress ?? data.answeredChallenges ?? [],
    challengeCompleted: data.challengeCompleted ?? false,
  };
  $('registerCard').classList.add('hidden');
  $('homePage').classList.remove('hidden');
  $('tuxScoreWrap').classList.remove('hidden');
  syncDashboardButton();
  updateScore(player.tux);
  socket.emit('get-leaderboard');
  if (currentPage !== 'home') showHome(false);
});
socket.on('connect_error', () => { $('connectionText').textContent = 'تعذر الاتصال'; });
socket.on('error-message', (message) => {
  $('connectionText').textContent = 'تعذر التسجيل';
  const submitButton = $('registerForm')?.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = false;
  window.alert(message);
});

socket.on('reward-result', (result) => {
  updateScore(result.total);
  if (result.ok && result.command) {
    if (!player.usedCommands.includes(result.command)) {
      player.usedCommands.push(result.command);
    }
  }
  document.querySelectorAll('[data-reward-status]').forEach((status) => {
    status.textContent = result.message;
    status.className = `reward-status ${result.ok ? 'success' : 'error'}`;
  });
});

socket.on('leaderboard', (leaderboard) => {
  renderLeaderboard(Array.isArray(leaderboard) ? leaderboard : []);
});

socket.on('challenge-progress', (progress) => {
  player.challengeProgress = Array.isArray(progress.challengeProgress)
    ? progress.challengeProgress
    : [];
  player.answeredChallenges = Array.isArray(progress.answeredChallenges)
    ? progress.answeredChallenges
    : [];
  player.challengeCompleted = progress.challengeCompleted === true;
  if (!challengeFrame?.contentWindow) return;
  let resumeIndex = 0;
  while (resumeIndex < 10 && player.challengeProgress.includes(resumeIndex)) resumeIndex++;
  challengeFrame.contentWindow.postMessage({
    type: 'challenge-progress',
    resumeIndex,
    answeredCount: player.answeredChallenges.length,
    answeredChallenges: player.answeredChallenges,
    challengeProgress: player.challengeProgress,
    challengeCompleted: player.challengeCompleted,
  }, '*');
});

function renderLeaderboard(entries) {
  const list = $('leaderboardList');
  if (!list) return;
  if (!entries.length) {
    list.innerHTML = '<p class="leaderboard-empty">لا يوجد مستخدمون في الترتيب بعد.</p>';
    return;
  }
  list.innerHTML = entries.map((entry, index) => {
    const rank = index + 1;
    const rankClass = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : '';
    const isCurrent = identity?.username === entry.username;
    return `
      <div class="leaderboard-row ${rankClass} ${isCurrent ? 'current-player' : ''}">
        <span class="rank-position">${rank}</span>
        <span class="rank-avatar">${escapeHtml(entry.username).slice(0, 1).toUpperCase()}</span>
        <div class="rank-user">
          <b>${escapeHtml(entry.username)}</b>
          <small>${escapeHtml(entry.year || '')}</small>
        </div>
        <span class="rank-score"><b>${Number(entry.tux) || 0}</b> tux</span>
      </div>`;
  }).join('');
}

const dashboardButton = $('dashboardJump');
dashboardButton?.addEventListener('click', () => {
  $('dashboard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

if ('IntersectionObserver' in window) {
  const dashboardObserver = new IntersectionObserver((entries) => {
    const visible = entries[0]?.isIntersecting;
    dashboardButton?.classList.toggle('hidden', Boolean(visible));
  }, { threshold: 0.35 });
  const dashboard = $('dashboard');
  if (dashboard) dashboardObserver.observe(dashboard);
}

$('registerForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!socket.connected) return;
  const firstName = $('firstNameInput').value.trim();
  const lastName = $('lastNameInput').value.trim();
  const year = $('yearInput').value;
  if (!firstName || !lastName || !year) return;
  const submitButton = $('registerForm').querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  socket.emit('join', { firstName, lastName, year });
  
});

document.querySelectorAll('[data-open]').forEach((button) => {
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    openActivity(button.dataset.open);
  });
});

function openActivity(type, pushHistory = true) {
  currentPage = type;
  $('homePage').classList.add('hidden');
  $('activityPage').classList.remove('hidden');
  syncDashboardButton();
  if (pushHistory) history.pushState({ page: type }, '', location.href);

  if (type === 'distro') {
    $('activityPage').innerHTML = `
      ${backButton()}
      <div class="modal-hero"><span class="activity-icon large-icon">◉</span><div><p class="eyebrow">DISTRIBUTION CORNER</p><h2>توزيعات لينكس</h2></div></div>
      <p class="activity-lead">جرب تثبيت توزيعتك المفضلة بجانب ويندوز!</p>
      <p class="activity-lead">اكتشف عالم الأمن السيبراني مع تجربة تفاعلية لاختبار قوة كلمات المرور والهندسة الاجتماعية!</p>
      <p class="activity-lead">تعلم كيف تتعامل مع التوزيعات المختلفة وواجهة كل توزيعة!</p>
      ${codePanel('', `
        <label class="distro-count-field">عدد التوزيعات التي جربتها
          <input name="targets" type="number" min="1" max="500" placeholder="أدخل عدد التوزيعات التي جربتها" required>
        </label>
      `, 'أدخل عدد التوزيعات التي جربتها والكود السري للحصول على tux!')}
    `;
  } else if (type === 'gaming') {
    $('activityPage').innerHTML = `
      ${backButton()}<div class="modal-hero"><span class="activity-icon large-icon">🎮</span><div><p class="eyebrow">LINUX GAMING</p><h2>Gaming</h2></div></div>
      <p class="activity-lead">جرب ألعابك المفضلة وهي تعمل على لينكس!</p>
      ${codePanel()}
    `;
  } else if (type === 'workshop') {
    $('activityPage').innerHTML = `
      ${backButton()}<div class="modal-hero"><span class="activity-icon large-icon">⌨</span><div><p class="eyebrow">PROGRAMMER WORKSHOP</p><h2>ورشة Linux for Programmers</h2></div></div>
      <p class="activity-lead">غير نظرتك لنظم التشغيل وارقى بمستواك البرمجي!</p>
      ${codePanel()}
      <p class="reward-hint">الكود الصحيح يمنحك 10 tux</p>
    `;
  } else if (type === 'play') {
    $('activityPage').innerHTML = `
      ${backButton()}<div class="modal-hero"><span class="activity-icon large-icon">🐟</span><div><p class="eyebrow">PLAY WITH TUX</p><h2>ألعاب تفاعلية بانتظارك في الكورنر التفاعلي!</h2></div></div>
      <p class="activity-lead">جرب الألعاب التفاعلية وارفع الأدرينالين!</p>
      <div class="code-panel">
        <h4>أدخل عدد الألعاب التي كسبت بها والكود للحصول على tux!</h4>
        <form class="code-form play-form" data-code-form>
          <input name="targets" type="number" min="1" max="500" placeholder="أدخل عدد الألعاب التي كسبت بها" required>
          <input name="code" maxlength="30" placeholder="الكود السري" autocomplete="off" required>
          <button class="primary" type="submit">تحقق من الكود</button>
        </form>
        <p class="reward-status" data-reward-status></p>
      </div>
    `;
  } else if (type === 'server') {
    renderServer();
  } else if (type === 'challenge') {
    renderChallenge();
  }
}

function renderServer() {
  const commands = [
    ['pwd', 'طباعة المسار الحالي'],
    ['ls', 'عرض الملفات والمجلدات'],
    ['whoami', 'معرفة مستخدم الخادم'],
    ['uname', 'عرض معلومات نظام لينكس'],
    ['uptime', 'عرض مدة تشغيل الخادم'],
    ['fastfetch', 'عرض معلومات النظام'],
  ];
  $('activityPage').innerHTML = `
    ${backButton()}
    <div class="server-heading"><p class="eyebrow">LIVE SERVER LAB</p><h2>جرب أوامر تستخدم في السيرفرات واكتشف ماذا سيحدث في السيرفر!</h2><p>كل أمر تجربه تحصل على tux!</p></div>
    <div class="code-panel server-code-lock" data-server-lock>
      <h4>انتقل إلى الكورنر التفاعلي لتحصل على الكود وتشاهد أثر الأوامر على شاشة السيرفر!</h4>
      <form class="code-form" data-server-code-form>
        <input name="serverCode" maxlength="30" placeholder="أدخل كود السيرفر" autocomplete="off" required ${serverUnlocked ? 'disabled' : ''}>
        <button class="primary" type="submit" ${serverUnlocked ? 'disabled' : ''}>${serverUnlocked ? 'تم فتح السيرفر ✓' : 'فتح السيرفر'}</button>
      </form>
      <p class="reward-status" data-server-code-status></p>
    </div>
    <div class="command-grid">
      ${commands.map(([command, description]) => `
        <button class="server-command ${player.usedCommands.includes(command) ? 'used' : ''}" type="button" data-server-command="${escapeHtml(command)}" ${!serverUnlocked || player.usedCommands.includes(command) ? 'disabled' : ''}>
          <span>$ ${escapeHtml(command)}</span><small>${description}</small>
        </button>`).join('')}
    </div>
    <pre class="server-output" id="serverOutput">${serverUnlocked ? '$ اختر أمراً لتجربته في السيرفر' : '$ الأوامر مقفلة حتى إدخال الكود الصحيح'}</pre>
  `;
}

const challengeQuestions = [
  ['أي أمر يعرض المسار الحالي؟', ['ls', 'pwd', 'cd', 'mkdir'], 1],
  ['هل لينكس نظام مفتوح المصدر؟', ['نعم', 'لا'], 0],
  ['أيامر يعرض صلاحيات الملفات؟', ['ls -l', 'pwd', 'whoami', 'touch'], 0],
  ['ما الذي يفعل الأمر cd ..؟', ['ينتقل للمجلد الأب', 'يحذف مجلداً', 'يعرض الوقت', 'يطفئ الجهاز'], 0],
  ['الملفات التي يبدأ اسمها بنقطة تكون عادةً؟', ['مخفية', 'محذوفة', 'برامج فقط', 'مقيدة دائماً'], 0],
  ['أي ملف يحوي إعدادات أنظمة الملفات عند الإقلاع؟', ['/etc/fstab', '/etc/passwd', '/bin/bash', '/var/log/syslog'], 0],
  ['ماذا تعني صلاحيات rwx؟', ['قراءة وكتابة وتنفيذ', 'قراءة فقط', 'حذف فقط', 'تنفيذ على الشبكة فقط'], 0],
  ['ما رقم المجرى الذي يوجّه رسائل الخطأ؟', ['2', '0', '1', '4'], 0],
  ['أي بيئة سطح مكتب معروفة في لينكس؟', ['GNOME', 'Photoshop', 'Office', 'ChromeOS'], 0],
  ['ما اسم تميمة Linux؟', ['Tux', 'Windows', 'Docker', 'Bash'], 0],
];
let challengeIndex = 0;

function renderChallenge() {
  $('activityPage').innerHTML = `
    <iframe id="challengeFrame" class="challenge-frame" src="/challenge.html" title="تحدي Linux GATE"></iframe>
  `;
  challengeFrame = $('challengeFrame');
  challengeFrame.onload = () => {
    socket.emit('get-challenge-progress');
  };
}

$('activityPage').addEventListener('click', async (event) => {
  const back = event.target.closest('[data-action="back"]');
  if (back) {
    showHome();
    return;
  }

  const serverButton = event.target.closest('[data-server-command]');
  if (serverButton && !serverButton.disabled) {
    if (!serverUnlocked) {
      $('serverOutput').textContent = '$ الأوامر مقفلة حتى إدخال الكود الصحيح';
      return;
    }
    const command = serverButton.dataset.serverCommand;
    serverButton.disabled = true;
    serverButton.classList.add('used');
    $('serverOutput').textContent = `$ ${command}\nجارٍ تنفيذ الأمر...`;
    try {
      const response = await fetch('/terminal/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, code: 'l1nux_d4y{L1nux_M4st3r}' }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'تعذر تنفيذ الأمر');
      $('serverOutput').textContent = `$ ${command}\nتم تنفيذ الأمر بنجاح على الخادم`;
      socket.emit('claim-server-command', { command });
    } catch (error) {
      $('serverOutput').textContent = `$ ${command}\n${error.message || 'تعذر التنفيذ'}`;
      serverButton.disabled = false;
      serverButton.classList.remove('used');
    }
    return;
  }

  const answerButton = event.target.closest('[data-answer]');
  if (answerButton) {
    const answerIndex = Number(answerButton.dataset.answer);
    socket.emit('claim-challenge-answer', { questionIndex: challengeIndex, answerIndex });
  }

  const next = event.target.closest('[data-next-challenge]');
  if (next) {
    challengeIndex = (challengeIndex + 1) % challengeQuestions.length;
    renderChallenge();
  }
});

$('activityPage').addEventListener('submit', (event) => {
  const serverCodeForm = event.target.closest('[data-server-code-form]');
  if (serverCodeForm) {
    event.preventDefault();
    const data = new FormData(serverCodeForm);
    const code = String(data.get('serverCode') || '').trim().toLowerCase();
    const status = document.querySelector('[data-server-code-status]');
    if (code !== 'l1nux_d4y{l1nux_m4st3r}') {
      if (status) {
        status.textContent = 'الكود غير صحيح. انتقل إلى الكورنر التفاعلي للحصول عليه.';
        status.className = 'reward-status error';
      }
      return;
    }
    serverUnlocked = true;
    sessionStorage.setItem('serverUnlocked', 'true');
    if (status) {
      status.textContent = 'تم فتح السيرفر بنجاح!';
      status.className = 'reward-status success';
    }
    serverCodeForm.querySelector('input').disabled = true;
    serverCodeForm.querySelector('button').disabled = true;
    serverCodeForm.querySelector('button').textContent = 'تم فتح السيرفر ✓';
    document.querySelectorAll('[data-server-command]').forEach((button) => {
      const command = button.dataset.serverCommand;
      button.disabled = player.usedCommands.includes(command);
      if (button.disabled && player.usedCommands.includes(command)) button.classList.add('used');
    });
    $('serverOutput').textContent = '$ تم فتح السيرفر. اختر أمراً لتجربته';
    return;
  }

  const form = event.target.closest('[data-code-form]');
  if (!form) return;
  event.preventDefault();
  const data = new FormData(form);
  const code = String(data.get('code') || '').trim();
  const targetsInput = form.closest('.code-panel')?.querySelector('[name="targets"]');
  const targets = targetsInput ? Number(targetsInput.value) : 1;
  if (targetsInput && (!Number.isInteger(targets) || targets < 1 || targets > 500)) {
    const status = form.closest('.code-panel')?.querySelector('[data-reward-status]');
    if (status) {
      status.textContent = 'أدخل عدد التوزيعات من 1 إلى 500.';
      status.className = 'reward-status error';
    }
    return;
  }
  socket.emit('claim-code', { code, targets });
});

socket.on('challenge-result', (result) => {
  if (Number.isFinite(Number(result.total))) {
    updateScore(result.total);
  }
  if (Array.isArray(result.challengeProgress)) {
    player.challengeProgress = result.challengeProgress;
  }
  if (typeof result.challengeCompleted === 'boolean') {
    player.challengeCompleted = result.challengeCompleted;
  }
  if (result.correct && result.ok && latestChallengeQuestion !== null) {
    if (!player.answeredChallenges.includes(latestChallengeQuestion)) {
      player.answeredChallenges.push(latestChallengeQuestion);
    }
  }
  if (challengeFrame?.contentWindow) {
    challengeFrame.contentWindow.postMessage({
      type: 'challenge-reward',
      ok: result.ok,
      correct: result.correct,
      total: result.total,
      message: result.message,
    }, '*');
  }
  const status = document.querySelector('[data-challenge-status]');
  if (status) {
    status.textContent = result.message;
    status.className = `challenge-status ${result.correct ? 'success' : 'error'}`;
  }
  if (result.correct) {
    document.querySelectorAll('[data-answer]').forEach((button) => { button.disabled = true; });
    document.querySelector('[data-next-challenge]')?.classList.remove('hidden');
  }
});

if (identity) {
  $('firstNameInput').value = identity.firstName || '';
  $('lastNameInput').value = identity.lastName || '';
  $('yearInput').value = identity.year || '';
}
