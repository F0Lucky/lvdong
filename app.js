/* ============================================================
 * 律动 · 自律记录 —— 移动端 Web App
 * 纯前端 / localStorage 本地保存 / 无外部依赖
 * ============================================================ */
(function () {
  'use strict';

  const STORE_KEY = 'lyudong_v1';
  const DAY = 86400000;

  /* ---------------- 默认数据 ---------------- */
  function todayKey(d) {
    const t = d ? new Date(d) : new Date();
    const y = t.getFullYear(), m = String(t.getMonth() + 1).padStart(2, '0'), dd = String(t.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
  }
  function defaultData() {
    return {
      settings: { focus: 25, short: 5, long: 15, cycles: 4, sound: true, vibe: true },
      tasks: [],
      habits: [
        { id: uid(), name: '早起', icon: '🌅', color: '#ff8a5b', created: todayKey(), done: {} },
        { id: uid(), name: '阅读 30 分钟', icon: '📖', color: '#5b8def', created: todayKey(), done: {} },
        { id: uid(), name: '运动', icon: '🏃', color: '#22c55e', created: todayKey(), done: {} }
      ],
      sessions: [],
      checkins: {},
      theme: 'light'
    };
  }

  function uid() {
    return 'id_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultData();
      const d = JSON.parse(raw);
      // 兼容性补全
      const def = defaultData();
      for (const k in def) if (!(k in d)) d[k] = def[k];
      return d;
    } catch (e) { return defaultData(); }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(DB)); } catch (e) {}
  }
  let DB = load();

  /* ---------------- 工具 ---------------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  function fmtMin(sec) {
    const m = Math.floor(sec / 60);
    if (m < 60) return m + ' 分钟';
    const h = Math.floor(m / 60), mm = m % 60;
    return h + ' 小时' + (mm ? ' ' + mm + ' 分钟' : '');
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function toast(msg, type) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show' + (type ? ' ' + type : '');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.className = 'toast', 2000);
  }
  function confirmBox(title, msg, onOk) {
    $('#cf-title').textContent = title;
    $('#cf-msg').textContent = msg;
    $('#confirm').classList.add('show');
    $('#confirm-ok').onclick = () => { $('#confirm').classList.remove('show'); onOk(); };
    $('#confirm-cancel').onclick = () => $('#confirm').classList.remove('show');
  }
  function beep() {
    if (!DB.settings.sound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.type = 'sine'; o.frequency.setValueAtTime(880, ctx.currentTime);
      g.gain.setValueAtTime(0.2, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
      o.start(); o.stop(ctx.currentTime + 0.5);
    } catch (e) {}
  }
  function vibrate() {
    if (DB.settings.vibe && navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }

  /* ============================================================
   * 番茄钟
   * ============================================================ */
  const Timer = {
    mode: 'focus',      // focus | short | long
    remaining: 0,
    total: 0,
    running: false,
    tick: null,
    endAt: 0,
    taskId: null,
    sessionStart: null,

    duration() {
      const s = DB.settings;
      if (this.mode === 'focus') return s.focus * 60;
      if (this.mode === 'short') return s.short * 60;
      return s.long * 60;
    },
    setMode(m, reset) {
      this.mode = m;
      this.total = this.duration();
      this.remaining = this.total;
      if (reset !== false) this.running = false;
      this.render();
    },
    start() {
      if (this.running) return;
      if (this.remaining <= 0) this.remaining = this.total;
      this.running = true;
      this.endAt = Date.now() + this.remaining * 1000;
      if (this.mode === 'focus' && !this.sessionStart) this.sessionStart = Date.now();
      clearInterval(this.tick);
      this.tick = setInterval(() => this.update(), 250);
      this.notifyStart();
      this.render();
    },
    pause() {
      if (!this.running) return;
      this.update();
      this.running = false;
      clearInterval(this.tick);
      this.remaining = Math.max(0, Math.round((this.endAt - Date.now()) / 1000));
      this.render();
    },
    stop() {
      this.running = false;
      clearInterval(this.tick);
      this.sessionStart = null;
      this.setMode(this.mode);
    },
    update() {
      if (!this.running) return;
      this.remaining = Math.max(0, Math.round((this.endAt - Date.now()) / 1000));
      if (this.remaining <= 0) { this.complete(); return; }
      this.renderTime();
    },
    complete() {
      this.running = false;
      clearInterval(this.tick);
      beep(); vibrate();
      if (this.mode === 'focus') {
        const dur = this.total;
        DB.sessions.push({ id: uid(), date: todayKey(), ts: Date.now(), duration: dur, taskId: this.taskId });
        const t = DB.tasks.find(x => x.id === this.taskId);
        if (t) t.done += 1;
        // 决定下一段休息
        const todaySessions = DB.sessions.filter(s => s.date === todayKey()).length;
        let next = 'short';
        if (todaySessions > 0 && todaySessions % DB.settings.cycles === 0) next = 'long';
        save();
        this.setMode(next);
        toast('专注完成！休息一下 ' + (next === 'long' ? DB.settings.long : DB.settings.short) + ' 分钟');
      } else {
        this.setMode('focus');
        toast('休息结束，开始下一轮专注吧');
      }
      this.sessionStart = null;
      renderAll();
    },
    notifyStart() {
      //  Mantle 通知（若用户授权）
      try {
        if (Notification.permission === 'granted' && this.running) {
          new Notification('律动 · 专注开始', { body: this.mode === 'focus' ? '专注时间到，加油！' : '休息时间，放松一下' });
        }
      } catch (e) {}
    },
    renderTime() {
      const t = $('#timer-time');
      if (t) t.textContent = fmt(this.remaining);
      const p = $('#ring-progress');
      if (p) {
        const pct = this.total ? (this.total - this.remaining) / this.total : 0;
        p.style.strokeDashoffset = String(2 * Math.PI * 120 * (1 - pct));
      }
      document.title = (this.running ? fmt(this.remaining) + ' · ' : '') + '律动 · 自律记录';
    },
    render() {
      const label = { focus: '专注时间', short: '短休息', long: '长休息' }[this.mode];
      const l = $('#timer-label'); if (l) l.textContent = label;
      const s = $('#timer-status'); if (s) s.textContent = this.running ? '进行中' : '准备就绪';
      const btn = $('#timer-toggle');
      if (btn) {
        btn.textContent = this.running ? '暂停' : (this.remaining < this.total ? '继续' : '开始专注');
        btn.classList.toggle('paused', this.running);
      }
      $$('.mode-tab').forEach(b => b.classList.toggle('active', b.dataset.mode === this.mode));
      const sel = $('#timer-task');
      if (sel) {
        const cur = this.taskId;
        const active = DB.tasks.filter(x => !x.done || x.done < x.est);
        sel.innerHTML = '<option value="">不关联任务</option>' + active.map(t =>
          `<option value="${t.id}" ${t.id === cur ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
      }
      this.renderTime();
    }
  };

  /* ============================================================
   * 各页面渲染
   * ============================================================ */
  function renderHome() {
    const today = todayKey();
    const sess = DB.sessions.filter(s => s.date === today);
    const focusSec = sess.reduce((a, s) => a + s.duration, 0);
    const doneTasks = DB.tasks.filter(t => t.done >= t.est && t.est > 0).length;
    const habits = DB.habits;
    const todayChecked = habits.filter(h => h.done[today]).length;
    const streak = calcStreak();

    $('#stat-focus').textContent = fmtMin(focusSec);
    $('#stat-pomo').textContent = sess.length + ' 个';
    $('#stat-habit').textContent = todayChecked + '/' + habits.length;

    $('#hero-streak').textContent = streak;
    $('#hero-tasks').textContent = doneTasks;
    $('#hero-date').textContent = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });

    // 今日任务预览
    const active = DB.tasks.filter(t => t.done < t.est).slice(0, 4);
    const box = $('#home-tasks');
    if (!active.length) {
      box.innerHTML = '<div class="empty-tip">今天的任务都完成了 🎉<br><span>去「任务」页添加新目标吧</span></div>';
    } else {
      box.innerHTML = active.map(t => {
        const pct = Math.round(t.done / t.est * 100);
        return `<div class="mini-task">
          <span class="mini-dot" style="background:${t.color}"></span>
          <div class="mini-info"><div class="mini-name">${esc(t.name)}</div>
            <div class="mini-bar"><i style="width:${pct}%;background:${t.color}"></i></div></div>
          <span class="mini-count">${t.done}/${t.est}</span>
        </div>`;
      }).join('');
    }

    // 今日习惯预览
    const hbox = $('#home-habits');
    if (!habits.length) {
      hbox.innerHTML = '<div class="empty-tip">还没有习惯，去「习惯」页创建</div>';
    } else {
      hbox.innerHTML = habits.map(h => {
        const on = !!h.done[today];
        return `<button class="habit-chip ${on ? 'on' : ''}" data-hid="${h.id}">
          <span>${h.icon}</span>${esc(h.name)}<b>${on ? '✓' : ''}</b></button>`;
      }).join('');
      $$('.habit-chip', hbox).forEach(b => b.onclick = () => toggleHabit(b.dataset.hid));
    }
    renderWeekChart();
    Timer.render();
  }

  function calcStreak() {
    // 连续有专注记录或全部习惯完成的天数
    let streak = 0;
    const d = new Date();
    for (let i = 0; i < 400; i++) {
      const k = todayKey(d.getTime() - i * DAY);
      const has = DB.sessions.some(s => s.date === k) || Object.values(DB.checkins).some(v => v[k]);
      if (has) streak++;
      else if (i > 0) break;
      else if (i === 0) continue; // 今天还没记录不算断
    }
    return streak;
  }

  function renderWeekChart() {
    const days = [];
    const d = new Date();
    for (let i = 6; i >= 0; i--) {
      const t = new Date(d.getTime() - i * DAY);
      const k = todayKey(t);
      const sec = DB.sessions.filter(s => s.date === k).reduce((a, s) => a + s.duration, 0);
      days.push({ label: '日一二三四五六'[t.getDay()], min: Math.round(sec / 60), key: k, today: i === 0 });
    }
    const max = Math.max(1, ...days.map(x => x.min));
    const box = $('#week-chart');
    box.innerHTML = days.map(x => `
      <div class="wb"><div class="bar" style="height:${Math.max(4, x.min / max * 78)}px"></div>
      <div class="lb">${x.label}</div></div>`).join('');
  }

  function renderTasks() {
    const list = $('#task-list');
    const active = DB.tasks.filter(t => t.done < t.est);
    const done = DB.tasks.filter(t => t.done >= t.est);
    $('#task-count').textContent = done.length + '/' + DB.tasks.length + ' 完成';
    const item = t => {
      const pct = Math.min(100, Math.round(t.done / t.est * 100));
      return `<div class="task-card ${t.done >= t.est ? 'finished' : ''}">
        <div class="task-top">
          <div class="task-title-wrap"><span class="task-color" style="background:${t.color}"></span>
            <span class="task-name">${esc(t.name)}</span></div>
          <div class="task-actions">
            <button class="icon-btn" data-act="inc" data-id="${t.id}" title="完成一个番茄">＋</button>
            <button class="icon-btn" data-act="del" data-id="${t.id}" title="删除">✕</button>
          </div>
        </div>
        <div class="task-meta"><span>已完成 ${t.done} / ${t.est} 个番茄</span><span>${pct}%</span></div>
        <div class="task-bar"><i style="width:${pct}%;background:${t.color}"></i></div>
      </div>`;
    };
    list.innerHTML = (active.length ? active.map(item).join('') : '<div class="empty-tip">暂无进行中的任务</div>') +
      (done.length ? '<div class="section-label">已完成</div>' + done.map(item).join('') : '');
    $$('[data-act]', list).forEach(b => b.onclick = () => {
      const t = DB.tasks.find(x => x.id === b.dataset.id);
      if (!t) return;
      if (b.dataset.act === 'inc') {
        if (t.done < t.est) { t.done++; save(); renderAll(); toast('完成一个番茄 +1 🍅'); }
      } else {
        confirmBox('删除任务', '确定删除「' + t.name + '」吗？', () => {
          DB.tasks = DB.tasks.filter(x => x.id !== t.id); save(); renderAll();
        });
      }
    });
  }

  function renderHabits() {
    const today = todayKey();
    const grid = $('#habit-grid');
    const week = ['日', '一', '二', '三', '四', '五', '六'];
    grid.innerHTML = DB.habits.map(h => {
      const cells = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * DAY);
        const k = todayKey(d);
        cells.push(`<div class="day-cell ${h.done[k] ? 'checked' : ''} ${i === 0 ? 'today' : ''}" title="${k}">
          <span class="dc-w">${week[d.getDay()]}</span><span class="dc-d">${d.getDate()}</span>
          <span class="dc-mark">${h.done[k] ? '✓' : ''}</span></div>`);
      }
      const done = !!h.done[today];
      const st = habitStreak(h);
      return `<div class="habit-card">
        <div class="habit-head">
          <div class="habit-icon" style="background:${h.color}22;color:${h.color}">${h.icon}</div>
          <div class="habit-title"><b>${esc(h.name)}</b><span>连续 ${st} 天</span></div>
          <button class="check-btn ${done ? 'done' : ''}" data-check="${h.id}">${done ? '✓ 已打卡' : '打卡'}</button>
        </div>
        <div class="habit-week">${cells.join('')}</div>
        <button class="habit-del" data-del="${h.id}">删除习惯</button>
      </div>`;
    }).join('') || '<div class="empty-tip">还没有习惯，点击下方按钮创建</div>';

    $$('[data-check]', grid).forEach(b => b.onclick = () => toggleHabit(b.dataset.check));
    $$('[data-del]', grid).forEach(b => b.onclick = () => {
      const h = DB.habits.find(x => x.id === b.dataset.del);
      confirmBox('删除习惯', '删除「' + h.name + '」及其所有打卡记录？', () => {
        DB.habits = DB.habits.filter(x => x.id !== h.id); save(); renderAll();
      });
    });
  }

  function habitStreak(h) {
    let n = 0;
    for (let i = 0; i < 400; i++) {
      const k = todayKey(Date.now() - i * DAY);
      if (h.done[k]) n++;
      else if (i > 0) break;
    }
    return n;
  }
  function toggleHabit(id) {
    const h = DB.habits.find(x => x.id === id);
    if (!h) return;
    const k = todayKey();
    if (h.done[k]) { delete h.done[k]; toast('已取消今日打卡'); }
    else { h.done[k] = true; DB.checkins[id] = DB.checkins[id] || {}; DB.checkins[id][k] = true; toast('打卡成功，坚持就是胜利！'); beep(); }
    save(); renderAll();
  }

  function renderStats() {
    const today = todayKey();
    const weekSec = [], labels = [];
    for (let i = 6; i >= 0; i--) {
      const t = new Date(Date.now() - i * DAY);
      labels.push((t.getMonth() + 1) + '/' + t.getDate());
      weekSec.push(DB.sessions.filter(s => s.date === todayKey(t)).reduce((a, s) => a + s.duration, 0) / 60);
    }
    const max = Math.max(1, ...weekSec);
    $('#chart-week').innerHTML = weekSec.map((v, i) => `
      <div class="chart-col"><div class="chart-val">${v ? Math.round(v) : ''}</div>
      <div class="chart-bar" style="height:${Math.max(3, v / max * 130)}px"></div>
      <div class="chart-lb">${labels[i]}</div></div>`).join('');

    const allSec = DB.sessions.reduce((a, s) => a + s.duration, 0);
    $('#stat-total').textContent = fmtMin(allSec);
    $('#stat-count').textContent = DB.sessions.length + ' 次';
    $('#stat-avg').textContent = DB.sessions.length ? fmtMin(allSec / DB.sessions.length) : '—';
    $('#stat-streak').textContent = calcStreak() + ' 天';

    // 近 30 天热力图
    let heat = '';
    for (let i = 29; i >= 0; i--) {
      const k = todayKey(Date.now() - i * DAY);
      const min = DB.sessions.filter(s => s.date === k).reduce((a, s) => a + s.duration, 0) / 60;
      const lv = min === 0 ? 0 : min < 25 ? 1 : min < 60 ? 2 : min < 120 ? 3 : 4;
      heat += `<div class="heat-cell lv${lv}" title="${k} · ${Math.round(min)} 分钟"></div>`;
    }
    $('#heatmap').innerHTML = heat;
  }

  function renderSettings() {
    const s = DB.settings;
    $('#set-focus').value = s.focus;
    $('#set-short').value = s.short;
    $('#set-long').value = s.long;
    $('#set-cycles').value = s.cycles;
    $('#set-sound').checked = s.sound;
    $('#set-vibe').checked = s.vibe;
    $('#set-focus-v').textContent = s.focus;
    $('#set-short-v').textContent = s.short;
    $('#set-long-v').textContent = s.long;
  }

  function renderAll() {
    renderHome(); renderTasks(); renderHabits(); renderStats(); renderSettings(); Timer.render();
  }

  /* ============================================================
   * 事件绑定
   * ============================================================ */
  function switchTab(name) {
    $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + name));
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    window.scrollTo(0, 0);
  }

  /* ============================================================
   * PWA：Service Worker 注册 + 安装引导
   * ============================================================ */
  const PWA = {
    deferred: null,
    dismissed: false,
    isStandalone() {
      return window.matchMedia('(display-mode: standalone)').matches ||
             window.navigator.standalone === true;
    },
    isIOS() {
      return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
             (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    },
    registerSW() {
      if (!('serviceWorker' in navigator)) return;
      // file:// 协议不支持 SW，静默跳过
      if (location.protocol !== 'https:' && location.protocol !== 'http:') return;
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    },
    init() {
      this.registerSW();
      const banner = $('#install-banner');
      // 已安装 / 已忽略则不再提示
      try { this.dismissed = localStorage.getItem('lyudong_install_dismissed') === '1'; } catch (e) {}

      const doInstall = () => {
        if (this.isIOS()) { $('#ios-guide').classList.add('show'); return; }
        if (this.deferred) {
          this.deferred.prompt();
          this.deferred.userChoice.then(choice => {
            if (choice.outcome === 'accepted') toast('正在安装律动…');
            this.deferred = null;
            banner.classList.remove('show');
          });
        } else {
          toast('请用浏览器菜单中的「添加到主屏幕」安装');
        }
      };

      $('#ib-install').onclick = doInstall;
      $('#install-btn').onclick = doInstall;
      $('#ib-close').onclick = () => {
        banner.classList.remove('show');
        this.dismissed = true;
        try { localStorage.setItem('lyudong_install_dismissed', '1'); } catch (e) {}
      };
      $('#ios-ok').onclick = () => $('#ios-guide').classList.remove('show');

      // Android/Chrome：捕获 beforeinstallprompt
      window.addEventListener('beforeinstallprompt', e => {
        e.preventDefault();
        this.deferred = e;
        if (!this.isStandalone() && !this.dismissed) {
          setTimeout(() => banner.classList.add('show'), 2500);
        }
      });
      window.addEventListener('appinstalled', () => {
        banner.classList.remove('show');
        toast('律动已安装到主屏幕 🎉');
      });

      // iOS Safari：无 beforeinstallprompt，延时显示引导横幅
      if (this.isIOS() && !this.isStandalone() && !this.dismissed) {
        setTimeout(() => banner.classList.add('show'), 3500);
      }
    }
  };

  function init() {
    // 底部导航
    $$('.tab').forEach(t => t.onclick = () => switchTab(t.dataset.tab));

    // PWA 安装引导
    PWA.init();

    // 计时器
    $('#timer-toggle').onclick = () => Timer.running ? Timer.pause() : Timer.start();
    $('#timer-reset').onclick = () => { Timer.stop(); toast('已重置'); };
    $$('.mode-tab').forEach(b => b.onclick = () => Timer.setMode(b.dataset.mode));
    $('#timer-task').onchange = e => { Timer.taskId = e.target.value || null; };

    // 任务
    $('#add-task-btn').onclick = () => $('#task-modal').classList.add('show');
    $('#task-cancel').onclick = () => $('#task-modal').classList.remove('show');
    $('#task-save').onclick = () => {
      const name = $('#task-name').value.trim();
      const est = Math.max(1, parseInt($('#task-est').value) || 1);
      if (!name) { toast('请输入任务名称', 'err'); return; }
      const colors = ['#ff6b5b', '#5b8def', '#22c55e', '#a855f7', '#f59e0b', '#ec4899'];
      DB.tasks.push({ id: uid(), name, est, done: 0, color: colors[DB.tasks.length % colors.length] });
      save(); renderAll(); $('#task-modal').classList.remove('show');
      $('#task-name').value = ''; $('#task-est').value = '2';
      toast('任务已添加');
    };

    // 习惯
    $('#add-habit-btn').onclick = () => $('#habit-modal').classList.add('show');
    $('#habit-cancel').onclick = () => $('#habit-modal').classList.remove('show');
    $('#habit-save').onclick = () => {
      const name = $('#habit-name').value.trim();
      if (!name) { toast('请输入习惯名称', 'err'); return; }
      const icons = ['✨', '📚', '🏃', '💧', '🧘', '🌅', '🎯', '💪'];
      const colors = ['#ff8a5b', '#5b8def', '#22c55e', '#a855f7', '#f59e0b', '#ec4899'];
      DB.habits.push({ id: uid(), name, icon: icons[DB.habits.length % icons.length], color: colors[DB.habits.length % colors.length], created: todayKey(), done: {} });
      save(); renderAll(); $('#habit-modal').classList.remove('show');
      $('#habit-name').value = ''; toast('习惯已创建');
    };

    // 设置
    const bindRange = (id, key) => {
      $(id).oninput = e => { $(id + '-v').textContent = e.target.value; };
      $(id).onchange = e => {
        DB.settings[key] = parseInt(e.target.value); save();
        if (!Timer.running) Timer.setMode(Timer.mode);
        toast('已保存设置');
      };
    };
    bindRange('#set-focus', 'focus');
    bindRange('#set-short', 'short');
    bindRange('#set-long', 'long');
    bindRange('#set-cycles', 'cycles');
    $('#set-sound').onchange = e => { DB.settings.sound = e.target.checked; save(); };
    $('#set-vibe').onchange = e => { DB.settings.vibe = e.target.checked; save(); };
    $('#reset-data').onclick = () => confirmBox('重置数据', '将清空所有任务、习惯和专注记录，且无法恢复。确定继续？', () => {
      localStorage.removeItem(STORE_KEY); DB = load(); renderAll(); toast('数据已重置');
    });
    $('#export-data').onclick = () => {
      const blob = new Blob([JSON.stringify(DB, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'lyudong-backup-' + todayKey() + '.json'; a.click();
      toast('备份已导出');
    };

    // 通知权限
    if ('Notification' in window && Notification.permission === 'default') {
      setTimeout(() => Notification.requestPermission().catch(() => {}), 1500);
    }

    // 页面可见性：切后台按真实时间更新
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Timer.running) Timer.update();
    });

    Timer.setMode('focus');
    renderAll();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
