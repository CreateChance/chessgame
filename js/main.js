/*
 * 飞行棋：界面与流程控制
 * 规则在 rules.js，棋盘画面在 board.js，这里把它们串起来：
 * 开局设置 → 轮流掷骰子 → 选飞机 → 动画 → 换人 / 再掷 / 胜利。
 */
(function () {
  'use strict';

  var R = window.FXQRules;
  var Board = window.FXQBoard;
  var Sound = window.FXQSound;
  var PAL = Board.PALETTE;

  var STORE_KEY = 'feixingqi.settings.v1';
  var DEFAULTS = { names: ['', ''], colors: ['red', 'blue'], p2AI: false, takeoff: 'fiveSix', stars: true, threeSix: 'end', muted: false, musicOff: false };
  var PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  var settings = loadSettings();
  var game = null;
  var board = null;
  var matchId = 0; // 每开一局 +1，用来让上一局残留的异步流程作废
  var busy = false;
  var inGame = false; // 正在对局中（不是开局设置，也不是胜利画面）
  var waitingPick = null;
  var panels = [];
  var rulesReturn = null;

  function $(id) {
    return document.getElementById(id);
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms / Board.getSpeed());
    });
  }

  // ---------------------------------------------------------------- 设置

  function loadSettings() {
    var s = JSON.parse(JSON.stringify(DEFAULTS));
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        if (saved && typeof saved === 'object') {
          if (Array.isArray(saved.names)) {
            s.names = [String(saved.names[0] || ''), String(saved.names[1] || '')];
          }
          if (Array.isArray(saved.colors) && saved.colors.length === 2 && saved.colors[0] !== saved.colors[1] &&
              R.COLORS.indexOf(saved.colors[0]) >= 0 && R.COLORS.indexOf(saved.colors[1]) >= 0) {
            s.colors = saved.colors.slice();
          }
          s.p2AI = !!saved.p2AI;
          if (['six', 'fiveSix', 'even'].indexOf(saved.takeoff) >= 0) s.takeoff = saved.takeoff;
          if (typeof saved.stars === 'boolean') s.stars = saved.stars;
          if (['end', 'return'].indexOf(saved.threeSix) >= 0) s.threeSix = saved.threeSix;
          s.muted = !!saved.muted;
          s.musicOff = !!saved.musicOff;
        }
      }
    } catch (e) {
      // 本地文件模式下可能读不了存储，用默认值即可
    }
    return s;
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(settings));
    } catch (e) {
      // 忽略
    }
  }

  function defaultName(color) {
    return R.COLOR_NAMES[color] + '队';
  }

  function teamName(i) {
    return settings.names[i].trim() || defaultName(settings.colors[i]);
  }

  // ---------------------------------------------------------------- 开局设置界面

  function buildSetup() {
    var wrap = $('setup-players');
    wrap.innerHTML = '';
    [0, 1].forEach(function (i) {
      var card = document.createElement('div');
      card.className = 'setup-player';
      card.dataset.player = i;
      card.innerHTML =
        '<div class="setup-player-top">' +
          '<span class="setup-badge">玩家 ' + (i + 1) + '</span>' +
          (i === 1
            ? '<div class="seg seg-small" data-kind role="radiogroup" aria-label="玩家 2 的类型">' +
              '<button type="button" role="radio" data-value="human">真人</button>' +
              '<button type="button" role="radio" data-value="ai">电脑</button></div>'
            : '') +
        '</div>' +
        '<input class="name-input" type="text" maxlength="8" autocomplete="off" spellcheck="false" aria-label="玩家 ' + (i + 1) + ' 的名字">' +
        '<div class="swatches" role="radiogroup" aria-label="玩家 ' + (i + 1) + ' 的颜色">' +
        R.COLORS.map(function (c) {
          return '<button type="button" class="swatch" role="radio" data-color="' + c + '" style="--c:' + PAL[c].main + ';--c-dark:' + PAL[c].dark + '" aria-label="' + R.COLOR_NAMES[c] + '色"></button>';
        }).join('') +
        '</div>';
      wrap.appendChild(card);
    });

    wrap.addEventListener('click', function (e) {
      var swatch = e.target.closest('.swatch');
      var segBtn = e.target.closest('.seg button');
      var i;
      if (swatch) {
        i = Number(swatch.closest('.setup-player').dataset.player);
        var picked = swatch.dataset.color;
        var other = 1 - i;
        if (settings.colors[other] === picked) settings.colors[other] = settings.colors[i]; // 两人换色
        // 名字如果还是默认的队名，就跟着颜色改
        if (!settings.names[i].trim() || settings.names[i].trim() === defaultName(settings.colors[i])) settings.names[i] = '';
        if (!settings.names[other].trim() || settings.names[other].trim() === defaultName(settings.colors[other])) settings.names[other] = '';
        settings.colors[i] = picked;
        Sound.play('click');
        saveSettings();
        refreshSetup();
      } else if (segBtn) {
        settings.p2AI = segBtn.dataset.value === 'ai';
        Sound.play('click');
        saveSettings();
        refreshSetup();
      }
    });

    wrap.addEventListener('input', function (e) {
      if (!e.target.classList.contains('name-input')) return;
      var i = Number(e.target.closest('.setup-player').dataset.player);
      var typed = e.target.value;
      settings.names[i] = typed.trim() === defaultName(settings.colors[i]) ? '' : typed;
      saveSettings();
      refreshSetup(true);
    });

    document.querySelectorAll('.setup-options .seg').forEach(function (seg) {
      seg.addEventListener('click', function (e) {
        var btn = e.target.closest('button');
        if (!btn) return;
        var key = seg.dataset.option;
        var v = btn.dataset.value;
        if (key === 'stars') settings.stars = v === 'on';
        else settings[key] = v;
        Sound.play('click');
        saveSettings();
        refreshSetup();
      });
    });
  }

  function refreshSetup(skipInputs) {
    document.querySelectorAll('.setup-player').forEach(function (card) {
      var i = Number(card.dataset.player);
      var color = settings.colors[i];
      card.style.setProperty('--c', PAL[color].main);
      card.style.setProperty('--c-dark', PAL[color].dark);
      card.style.setProperty('--c-light', PAL[color].light);
      card.style.setProperty('--c-pale', PAL[color].pale);
      if (!skipInputs) card.querySelector('.name-input').value = teamName(i);
      card.querySelectorAll('.swatch').forEach(function (sw) {
        var on = sw.dataset.color === color;
        sw.classList.toggle('is-selected', on);
        sw.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      card.querySelectorAll('.seg button').forEach(function (btn) {
        var on = (btn.dataset.value === 'ai') === settings.p2AI;
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
      });
    });
    var values = { takeoff: settings.takeoff, stars: settings.stars ? 'on' : 'off', threeSix: settings.threeSix };
    document.querySelectorAll('.setup-options .seg').forEach(function (seg) {
      seg.querySelectorAll('button').forEach(function (btn) {
        var on = btn.dataset.value === values[seg.dataset.option];
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
      });
    });
    var sound = { sfx: settings.muted ? 'off' : 'on', music: settings.musicOff ? 'off' : 'on' };
    document.querySelectorAll('.setup-options .seg[data-sound]').forEach(function (seg) {
      seg.querySelectorAll('button').forEach(function (btn) {
        var on = btn.dataset.value === sound[seg.dataset.sound];
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
      });
    });
  }

  // 中止正在进行的对局流程（重开、换设置时调用）
  function abortGame() {
    matchId++;
    busy = false;
    if (waitingPick) {
      var w = waitingPick;
      waitingPick = null;
      w.resolve(null);
    }
    if (board) board.cancel();
  }

  function openSetup() {
    abortGame();
    inGame = false;
    syncMusic();
    refreshSetup();
    $('overlay-win').hidden = true;
    $('overlay-setup').hidden = false;
    syncInert();
    $('btn-start').focus();
  }

  // ---------------------------------------------------------------- 玩家面板

  function staticPlane(color) {
    return '<svg viewBox="-54 -54 108 108" aria-hidden="true"><g class="fxq-plane" data-mood="">' + Board.planeArt(color) + '</g></svg>';
  }

  function buildPanels() {
    panels = game.state.players.map(function (player, i) {
      var root = $('panel-' + i);
      var p = PAL[player.color];
      root.style.setProperty('--c', p.main);
      root.style.setProperty('--c-dark', p.dark);
      root.style.setProperty('--c-light', p.light);
      root.style.setProperty('--c-pale', p.pale);
      root.innerHTML =
        '<div class="turn-flag" aria-hidden="true">轮到你啦</div>' +
        '<div class="panel-head">' +
          '<div class="avatar">' + staticPlane(player.color) + '</div>' +
          '<div class="panel-title"><div class="panel-name"></div><div class="panel-tag"></div></div>' +
        '</div>' +
        '<div class="fleet" role="img"></div>' +
        '<button class="dice-btn" type="button" aria-label="掷骰子"><span class="dice" data-value="1">' + '<i></i>'.repeat(9) + '</span></button>' +
        '<div class="panel-hint"></div>';
      root.querySelector('.panel-name').textContent = player.name;
      root.querySelector('.panel-tag').textContent = player.isAI ? '电脑' : '玩家 ' + (i + 1);
      var fleet = root.querySelector('.fleet');
      for (var k = 0; k < R.PLANES_PER_PLAYER; k++) {
        var span = document.createElement('span');
        span.className = 'fleet-plane';
        span.innerHTML = staticPlane(player.color);
        fleet.appendChild(span);
      }
      var diceBtn = root.querySelector('.dice-btn');
      diceBtn.addEventListener('click', function () {
        onDiceClick(i);
      });
      return {
        root: root,
        diceBtn: diceBtn,
        dice: root.querySelector('.dice'),
        hint: root.querySelector('.panel-hint'),
        fleet: Array.prototype.slice.call(fleet.children),
        pips: Array.prototype.slice.call(root.querySelectorAll('.dice i'))
      };
    });
  }

  function renderDice(i, value) {
    var panel = panels[i];
    panel.dice.dataset.value = value;
    panel.pips.forEach(function (pip, idx) {
      pip.classList.toggle('on', PIPS[value].indexOf(idx) >= 0);
    });
  }

  function updatePanels() {
    var st = game.state;
    st.players.forEach(function (player, i) {
      var panel = panels[i];
      var active = st.phase !== 'over' && st.current === i;
      var canRoll = active && st.phase === 'roll' && !busy && !player.isAI;
      panel.root.classList.toggle('is-active', active);
      panel.root.classList.toggle('is-rolling', active && busy && st.phase === 'roll');
      panel.diceBtn.disabled = !canRoll;
      panel.fleet.forEach(function (node, k) {
        var pos = player.planes[k].pos;
        var state = pos === R.HANGAR ? 'hangar' : pos === R.GOAL ? 'done' : pos > R.MAIN_STEPS ? 'home' : 'flying';
        node.dataset.state = state;
      });
      var done = player.planes.filter(function (p) {
        return p.pos === R.GOAL;
      }).length;
      panel.root.querySelector('.fleet').setAttribute('aria-label', player.name + '：' + done + ' 架已到终点');
      if (!active) panel.hint.textContent = st.phase === 'over' ? '' : '等一下哦';
      else if (player.isAI) panel.hint.textContent = '电脑思考中…';
      else if (st.phase === 'roll') panel.hint.textContent = busy ? '掷骰子中…' : '点我掷骰子！';
      else panel.hint.textContent = '选一架飞机';
    });
  }

  function say(text) {
    var p = $('narrator-text');
    if (p.textContent === text) return;
    p.textContent = text;
    var bubble = p.parentNode;
    bubble.classList.remove('is-new');
    void bubble.offsetWidth; // 重新触发入场动画
    bubble.classList.add('is-new');
  }

  // ---------------------------------------------------------------- 对局流程

  function startGame() {
    abortGame();
    var players = [0, 1].map(function (i) {
      return { color: settings.colors[i], name: teamName(i), isAI: i === 1 && settings.p2AI };
    });
    game = R.createGame({
      players: players,
      options: { takeoff: settings.takeoff, stars: settings.stars, threeSix: settings.threeSix }
    });
    board.setup(game.state.players, game.state.stars);
    board.sync(game.state);
    buildPanels();
    renderDice(0, 1);
    renderDice(1, 1);
    $('overlay-setup').hidden = true;
    $('overlay-win').hidden = true;
    syncInert();
    inGame = true;
    syncMusic();
    say('新的一局开始啦！');
    beginTurn();
  }

  function beginTurn(again) {
    var st = game.state;
    var player = st.players[st.current];
    busy = false;
    board.setTurn(player.color);
    updatePanels();
    if (player.isAI) {
      say(again ? '电脑 ' + player.name + ' 再掷一次…' : '轮到电脑 ' + player.name + ' 了…');
      var id = matchId;
      sleep(750).then(function () {
        if (id === matchId && game.state.phase === 'roll' && game.state.current === player.index) doRoll();
      });
      return;
    }
    if (again) {
      say(player.name + ' 再掷一次，点一下骰子！');
      return;
    }
    if (st.turn > 1) Sound.play('turn');
    say('轮到 ' + player.name + ' 啦，点一下骰子！');
  }

  function onDiceClick(i) {
    Sound.unlock();
    if (!game || busy) return;
    var st = game.state;
    if (st.phase === 'over') return;
    if (st.current !== i || st.players[i].isAI) {
      say('现在轮到 ' + st.players[st.current].name + ' 哦～');
      Sound.play('nope');
      return;
    }
    if (st.phase !== 'roll') return;
    doRoll();
  }

  function rollAnimation(pi, value) {
    var panel = panels[pi];
    panel.dice.classList.add('is-rolling');
    Sound.play('roll');
    return new Promise(function (resolve) {
      var ticks = 0;
      var timer = setInterval(function () {
        ticks++;
        if (ticks < 9) {
          renderDice(pi, 1 + Math.floor(Math.random() * 6));
          return;
        }
        clearInterval(timer);
        panel.dice.classList.remove('is-rolling');
        renderDice(pi, value);
        panel.dice.classList.add('is-landed');
        setTimeout(function () {
          panel.dice.classList.remove('is-landed');
          resolve();
        }, 280 / Board.getSpeed());
      }, 80 / Board.getSpeed());
    });
  }

  async function doRoll() {
    var id = matchId;
    var st = game.state;
    var pi = st.current;
    var player = st.players[pi];
    busy = true;
    updatePanels();
    try {
      await rollAndMove(id, pi, player);
    } catch (err) {
      // 正常流程不会走到这里；万一出了意外，也别让游戏卡住
      console.error(err);
      if (id !== matchId) return;
      board.clearMoves();
      board.sync(game.state);
      if (game.state.phase === 'over') showWin();
      else {
        if (game.state.phase === 'move') game.passTurn();
        beginTurn();
      }
    }
  }

  async function rollAndMove(id, pi, player) {
    var value = 1 + Math.floor(game.rng() * 6);
    await rollAnimation(pi, value);
    if (id !== matchId) return;

    var res = game.rollDice(value);
    if (value === 6) Sound.play('six');

    if (res.threeSix) {
      Sound.play('threeSix');
      say(res.returned.length ? '连续三个 6！飞机晕乎乎地返航啦～' : '连续三个 6！手气太旺，这回合到此为止～');
      if (res.returned.length) await board.animateReturn(game.state, pi, res.returned);
      if (id !== matchId) return;
      updatePanels();
      await sleep(700);
      if (id !== matchId) return;
      beginTurn();
      return;
    }

    if (!res.moves.length) {
      Sound.play('nope');
      say(player.name + ' 掷出 ' + value + ' 点，没有飞机可以走…');
      await sleep(1400);
      if (id !== matchId) return;
      game.passTurn();
      beginTurn();
      return;
    }

    say(player.name + ' 掷出 ' + value + ' 点！');
    var plan = await chooseMove(res.moves);
    if (id !== matchId || !plan) return;

    var result = game.applyMove(plan);
    busy = true;
    updatePanels();
    await board.animateMove(result.plan, game.state);
    if (id !== matchId) return;
    updatePanels();

    if (result.winner !== null) {
      showWin();
      return;
    }
    if (result.extraRoll) {
      say(game.state.dice === 6 ? '掷出 6 点，再掷一次！' : '踩到幸运星，再掷一次！');
      await sleep(450);
      if (id !== matchId) return;
      beginTurn(true);
      return;
    }
    beginTurn();
  }

  function chooseMove(moves) {
    var player = game.state.players[game.state.current];
    if (player.isAI) {
      return sleep(700).then(function () {
        return game.chooseMove(moves);
      });
    }
    var onlyTakeoff = moves.every(function (m) {
      return m.kind === 'takeoff';
    });
    say(onlyTakeoff ? '选一架飞机起飞吧！' : '选一架飞机，走 ' + game.state.dice + ' 步！');
    board.showMoves(moves, game.state);
    updatePanels();
    return new Promise(function (resolve) {
      waitingPick = { moves: moves, resolve: resolve };
    });
  }

  function pickMove(plan) {
    if (!waitingPick || waitingPick.moves.indexOf(plan) < 0) return;
    var w = waitingPick;
    waitingPick = null;
    board.clearMoves();
    Sound.play('click');
    w.resolve(plan);
  }

  function onBoardEvent(name, data) {
    var st = game.state;
    var player = st.players[data.plan.playerIndex];
    var other = st.players[1 - data.plan.playerIndex];
    if (name === 'takeoff') say(player.name + ' 的飞机起飞啦！');
    else if (name === 'jump') say('跳格！' + player.name + ' 向前跳了 4 格～');
    else if (name === 'shortcut') say('飞棋！' + player.name + ' 沿着虚线飞到对面！');
    else if (name === 'capture') say('嘭！' + player.name + ' 把 ' + other.name + ' 的飞机撞回机场啦！');
    else if (name === 'bounce') say('点数多啦，退回来 ' + data.over + ' 格～');
    else if (name === 'star') say('踩到幸运星！');
    else if (name === 'finish') {
      var left = player.planes.filter(function (p) {
        return p.pos !== R.GOAL;
      }).length;
      say(left ? '到站啦！' + player.name + ' 还有 ' + left + ' 架飞机没到终点～' : '到站啦！' + player.name + ' 的飞机全部到达终点！');
    }
  }

  function showWin() {
    var st = game.state;
    var w = st.players[st.winner];
    inGame = false;
    syncMusic(); // 先把背景音乐停掉，让胜利音乐响起来
    board.setTurn(null);
    busy = false;
    updatePanels();
    say(w.name + ' 赢了！');
    $('win-title').textContent = w.name + ' 获胜！';
    $('win-title').style.color = PAL[w.color].dark;
    $('win-sub').textContent = '4 架飞机全部到达终点';
    $('win-medal').innerHTML =
      '<svg viewBox="0 0 120 120" aria-hidden="true">' +
      '<path d="M40 8 L54 46 L34 50 Z M80 8 L66 46 L86 50 Z" fill="' + PAL[w.color].main + '" stroke="' + PAL[w.color].dark + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<circle cx="60" cy="74" r="38" fill="#FFC533" stroke="#E09600" stroke-width="4"/>' +
      '<circle cx="60" cy="74" r="29" fill="#FFE6A0"/>' +
      '<path d="' + medalStar() + '" fill="#FF8A00" stroke="#E09600" stroke-width="2" stroke-linejoin="round"/>' +
      '</svg>';
    var stats = $('win-stats');
    stats.innerHTML = '';
    var rows = [['回合数', st.turn + ' 回合']];
    st.players.forEach(function (p) {
      rows.push([p.name + ' 撞子', p.stats.captures + ' 次']);
    });
    rows.forEach(function (row) {
      var div = document.createElement('div');
      div.className = 'win-stat';
      var b = document.createElement('b');
      b.textContent = row[1];
      var span = document.createElement('span');
      span.textContent = row[0];
      div.appendChild(span);
      div.appendChild(b);
      stats.appendChild(div);
    });
    Sound.play('win');
    confetti.launch(150);
    var winId = matchId;
    setTimeout(function () {
      if (winId === matchId) confetti.launch(90);
    }, 900);
    $('overlay-win').hidden = false;
    syncInert();
    $('btn-again').focus();
  }

  function medalStar() {
    var d = '';
    for (var i = 0; i < 10; i++) {
      var rad = i % 2 === 0 ? 20 : 8.8;
      var a = -Math.PI / 2 + (i * Math.PI) / 5;
      d += (i === 0 ? 'M' : 'L') + (60 + Math.cos(a) * rad).toFixed(1) + ',' + (75 + Math.sin(a) * rad).toFixed(1);
    }
    return d + 'Z';
  }

  // ---------------------------------------------------------------- 彩纸

  var confetti = (function () {
    var canvas = $('confetti');
    var c = canvas.getContext('2d');
    var parts = [];
    var raf = 0;
    var dpr = 1;
    var COLORS = ['#FF5A5F', '#FFC533', '#3FA9F5', '#4CCB6B', '#FF9FB0', '#FFFFFF'];

    function launch(n) {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      for (var i = 0; i < n; i++) {
        parts.push({
          x: window.innerWidth * (0.1 + Math.random() * 0.8),
          y: -20 - Math.random() * window.innerHeight * 0.35,
          vx: (Math.random() - 0.5) * 5,
          vy: 2.5 + Math.random() * 4.5,
          size: 7 + Math.random() * 8,
          rot: Math.random() * 6.28,
          vr: (Math.random() - 0.5) * 0.3,
          color: COLORS[i % COLORS.length]
        });
      }
      if (!raf) raf = requestAnimationFrame(frame);
    }

    function frame() {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, window.innerWidth, window.innerHeight);
      for (var i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.07;
        p.vx *= 0.995;
        p.rot += p.vr;
        if (p.y > window.innerHeight + 30) {
          parts.splice(i, 1);
          continue;
        }
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.fillStyle = p.color;
        c.fillRect(-p.size / 2, -p.size / 4, p.size, (p.size / 2) * (0.35 + 0.65 * Math.abs(Math.cos(p.rot * 2))));
        c.restore();
      }
      raf = parts.length ? requestAnimationFrame(frame) : 0;
    }

    return { launch: launch };
  })();

  // ---------------------------------------------------------------- 玩法说明

  function tile(x, color, w) {
    return '<rect x="' + x + '" y="30" width="' + (w || 28) + '" height="40" rx="7" fill="' + PAL[color].light + '" stroke="' + PAL[color].main + '" stroke-width="2.5"/>';
  }

  function use(color, x, y, rot, scale, opacity) {
    return '<use href="#fxq-plane-' + color + '" x="-54" y="-54" width="108" height="108" transform="translate(' + x + ' ' + y + ') rotate(' + (rot || 0) + ') scale(' + (scale || 0.36) + ')"' + (opacity ? ' opacity="' + opacity + '"' : '') + '/>';
  }

  function buildRules() {
    var takeoffText = {
      six: '掷到 6 点，飞机就从机场飞到起飞点。',
      fiveSix: '掷到 5 或 6 点，飞机就从机场飞到起飞点。',
      even: '掷到偶数（2、4、6 点），飞机就从机场飞到起飞点。'
    }[settings.takeoff];

    var items = [
      {
        title: '掷骰子',
        text: '轮流掷骰子，点数是几就走几步。掷到 6 点可以再掷一次。',
        art:
          '<rect x="52" y="14" width="56" height="56" rx="14" fill="#fff" stroke="#3FA9F5" stroke-width="4"/>' +
          '<g fill="#3FA9F5"><circle cx="66" cy="28" r="5"/><circle cx="94" cy="28" r="5"/><circle cx="66" cy="42" r="5"/><circle cx="94" cy="42" r="5"/><circle cx="66" cy="56" r="5"/><circle cx="94" cy="56" r="5"/></g>' +
          '<path d="M106 42 A16 16 0 1 1 122 58" fill="none" stroke="#FFC533" stroke-width="5" stroke-linecap="round"/><path d="M113 58 L125 51 L125 65 Z" fill="#FFC533" stroke="#FFC533" stroke-width="2" stroke-linejoin="round"/>'
      },
      {
        title: '起飞',
        text: takeoffText,
        art:
          '<circle cx="32" cy="46" r="24" fill="#fff" stroke="' + PAL.red.main + '" stroke-width="3" stroke-dasharray="6 5"/>' +
          use('red', 32, 46, 90, 0.4) +
          '<path d="M64 46 H96 M86 35 L98 46 L86 57" fill="none" stroke="' + PAL.red.main + '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' +
          tile(106, 'red', 40) + use('red', 126, 50, 90, 0.38)
      },
      {
        title: '跳格',
        text: '停在自己颜色的格子上，向前跳 4 格！',
        art:
          tile(4, 'red') + tile(34, 'yellow') + tile(64, 'blue') + tile(94, 'green') + tile(124, 'red') +
          use('red', 18, 50, 90, 0.34) + use('red', 138, 50, 90, 0.34, 0.45) +
          '<path d="M18 26 Q78 -18 136 24" fill="none" stroke="' + PAL.red.main + '" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="1 9"/>' +
          '<path d="M128 14 L142 27 L122 30 Z" fill="' + PAL.red.main + '"/>'
      },
      {
        title: '飞棋',
        text: '停在带虚线的同色格上，沿着虚线飞到对面，再跳 4 格。',
        art:
          tile(4, 'green') + tile(34, 'red') + tile(96, 'red') + tile(126, 'yellow') +
          use('red', 48, 50, 90, 0.34) + use('red', 110, 50, 90, 0.34, 0.5) +
          '<path d="M62 50 H94" fill="none" stroke="' + PAL.red.main + '" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="7 6"/>' +
          '<path d="M92 41 L104 50 L92 59 Z" fill="' + PAL.red.main + '"/>' +
          '<path d="M112 26 Q130 4 142 26" fill="none" stroke="' + PAL.red.main + '" stroke-width="4" stroke-linecap="round"/>' +
          '<path d="M135 20 L146 30 L130 31 Z" fill="' + PAL.red.main + '"/>'
      },
      {
        title: '撞子',
        text: '停在对手的飞机上，就把它撞回机场。',
        art:
          tile(52, 'blue', 56) + use('blue', 66, 52, 90, 0.36, 0.9) + use('red', 96, 48, 90, 0.38) +
          '<path d="M80 6 L85 20 L98 12 L92 26 L106 28 L93 35 L100 47 L86 42 L80 54 L75 41 L62 46 L69 34 L57 28 L71 26 L65 13 L77 20 Z" fill="#FFC533" stroke="#fff" stroke-width="2" stroke-linejoin="round" transform="translate(0 -2) scale(1 .9)"/>'
      },
      {
        title: '终点',
        text: '点数要刚好到终点，多了要退回来。4 架都到了就赢！',
        art:
          '<rect x="6" y="34" width="84" height="30" rx="9" fill="' + PAL.red.light + '" stroke="' + PAL.red.main + '" stroke-width="2.5"/>' +
          '<path d="M90 26 L118 49 L90 72 Z" fill="' + PAL.red.main + '"/>' +
          '<circle cx="134" cy="49" r="17" fill="#fff" stroke="#FFC533" stroke-width="3"/>' +
          '<path d="M134 37 L138.2 45.6 L147.6 46.8 L140.8 53.4 L142.4 62.8 L134 58.4 L125.6 62.8 L127.2 53.4 L120.4 46.8 L129.8 45.6 Z" fill="#FFC533"/>' +
          use('red', 40, 49, 90, 0.36) +
          '<path d="M84 80 H38 M48 73 L36 80 L48 87" fill="none" stroke="#27406B" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/>'
      },
      {
        title: '幸运星',
        text: '停在星星格上，可以再掷一次骰子。',
        art:
          tile(30, 'green', 44) +
          '<path d="M52 35 L57.6 46.4 L70 48 L61 56.8 L63.2 69.2 L52 63.4 L40.8 69.2 L43 56.8 L34 48 L46.4 46.4 Z" fill="#FFD23F" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>' +
          '<rect x="96" y="22" width="46" height="46" rx="12" fill="#fff" stroke="#4CCB6B" stroke-width="4"/>' +
          '<g fill="#4CCB6B"><circle cx="108" cy="34" r="4.2"/><circle cx="130" cy="34" r="4.2"/><circle cx="108" cy="45" r="4.2"/><circle cx="130" cy="45" r="4.2"/><circle cx="108" cy="56" r="4.2"/><circle cx="130" cy="56" r="4.2"/></g>'
      },
      {
        title: '三个 6',
        text: settings.threeSix === 'return' ? '连续三次掷出 6 点，前两次走过的飞机要返航。' : '连续三次掷出 6 点，这回合就结束啦。',
        art:
          '<rect x="20" y="14" width="56" height="56" rx="14" fill="#fff" stroke="#FF5A5F" stroke-width="4"/>' +
          '<g fill="#FF5A5F"><circle cx="34" cy="28" r="5"/><circle cx="62" cy="28" r="5"/><circle cx="34" cy="42" r="5"/><circle cx="62" cy="42" r="5"/><circle cx="34" cy="56" r="5"/><circle cx="62" cy="56" r="5"/></g>' +
          '<g font-family="inherit" font-size="30" font-weight="700" fill="#27406B" text-anchor="middle"><text x="108" y="40">6</text><text x="108" y="72">6</text><text x="138" y="56">6</text></g>'
      }
    ];

    var grid = $('rules-grid');
    grid.innerHTML = '';
    items.forEach(function (item) {
      var card = document.createElement('div');
      card.className = 'rule-card';
      card.innerHTML =
        '<svg class="rule-art" viewBox="0 0 160 88" aria-hidden="true">' + item.art + '</svg>' +
        '<div class="rule-body"><h3></h3><p></p></div>';
      card.querySelector('h3').textContent = item.title;
      card.querySelector('p').textContent = item.text;
      grid.appendChild(card);
    });
    $('rules-keys').textContent = '键盘也能玩：空格或回车掷骰子，数字键 1–4 选飞机。';
  }

  // 玩法说明里的插图要用到飞机图案，先在页面里放一份（只放一次）
  function installPlaneSymbols() {
    var host = document.createElement('div');
    host.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' +
      R.COLORS.map(function (c) {
        return '<symbol id="fxq-plane-' + c + '" viewBox="-54 -54 108 108"><g class="fxq-plane" data-mood="">' + Board.planeArt(c) + '</g></symbol>';
      }).join('') +
      '</defs></svg>';
    document.body.appendChild(host.firstChild);
  }

  // 有弹窗打开时，让下面的游戏界面不可操作、不可聚焦
  function syncInert() {
    var open = !$('overlay-setup').hidden || !$('overlay-rules').hidden || !$('overlay-win').hidden;
    $('app').inert = open;
  }

  function openRules() {
    rulesReturn = document.activeElement;
    buildRules();
    $('overlay-rules').hidden = false;
    $('overlay-rules').scrollTop = 0;
    syncInert();
    $('btn-rules-close').focus({ preventScroll: true });
  }

  function closeRules() {
    $('overlay-rules').hidden = true;
    syncInert();
    if (rulesReturn && rulesReturn.focus) rulesReturn.focus();
    rulesReturn = null;
  }

  // ---------------------------------------------------------------- 启动

  function setMuted(m) {
    settings.muted = m;
    Sound.setMuted(m);
    var btn = $('btn-sound');
    btn.classList.toggle('is-off', m);
    btn.setAttribute('aria-pressed', m ? 'false' : 'true');
    saveSettings();
    refreshSetup();
  }

  function setMusicOff(off) {
    settings.musicOff = off;
    var btn = $('btn-music');
    btn.classList.toggle('is-off', off);
    btn.setAttribute('aria-pressed', off ? 'false' : 'true');
    syncMusic();
    saveSettings();
    refreshSetup();
  }

  // 背景音乐只在对局中播放；关掉开关、回到设置、或者分出胜负时停
  function syncMusic() {
    if (inGame && !settings.musicOff) Sound.musicStart();
    else Sound.musicStop();
  }

  function init() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) Board.setSpeed(2.4);

    document.querySelectorAll('[data-plane-art]').forEach(function (node) {
      node.innerHTML = staticPlane(node.dataset.planeArt);
    });

    board = Board.create($('board'), {
      onSound: function (name, data) {
        Sound.play(name, data);
      },
      onEvent: onBoardEvent,
      onConfetti: function () {
        confetti.launch(60);
      }
    });
    board.onPick = pickMove;

    buildSetup();
    installPlaneSymbols();
    setMuted(settings.muted);
    setMusicOff(settings.musicOff);

    // 浏览器要求先有用户操作才能出声
    document.addEventListener('pointerdown', Sound.unlock);
    document.addEventListener('click', Sound.unlock);
    document.addEventListener('keydown', Sound.unlock);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        board.fitLabels();
      });
    }

    $('btn-start').addEventListener('click', function () {
      Sound.unlock();
      Sound.play('click');
      saveSettings();
      startGame();
    });
    $('btn-howto').addEventListener('click', openRules);
    $('btn-rules').addEventListener('click', openRules);
    $('btn-rules-close').addEventListener('click', closeRules);
    $('btn-rules-ok').addEventListener('click', closeRules);
    $('btn-sound').addEventListener('click', function () {
      Sound.unlock();
      setMuted(!settings.muted);
      Sound.play('click');
      if (inGame) say(settings.muted ? '音效关掉啦' : '音效打开啦');
    });
    $('btn-music').addEventListener('click', function () {
      Sound.unlock();
      setMusicOff(!settings.musicOff);
      Sound.play('click');
      if (inGame) say(settings.musicOff ? '背景音乐关掉啦' : '背景音乐来啦～');
    });
    $('btn-again').addEventListener('click', function () {
      Sound.play('click');
      startGame();
    });
    $('btn-setup').addEventListener('click', function () {
      Sound.play('click');
      openSetup();
    });

    // 重新开始要点两次，免得误触
    var restart = $('btn-restart');
    var restartTimer = 0;
    restart.addEventListener('click', function () {
      Sound.unlock();
      if (restart.classList.contains('is-confirm')) {
        clearTimeout(restartTimer);
        restart.classList.remove('is-confirm');
        openSetup();
        return;
      }
      restart.classList.add('is-confirm');
      restartTimer = setTimeout(function () {
        restart.classList.remove('is-confirm');
      }, 2600);
    });

    document.querySelectorAll('.setup-options .seg[data-sound]').forEach(function (seg) {
      seg.addEventListener('click', function (e) {
        var btn = e.target.closest('button');
        if (!btn) return;
        var on = btn.dataset.value === 'on';
        Sound.unlock();
        if (seg.dataset.sound === 'music') {
          setMusicOff(!on);
        } else {
          setMuted(!on);
          Sound.play('click');
        }
      });
    });

    // 点遮罩空白处关闭玩法说明
    $('overlay-rules').addEventListener('click', function (e) {
      if (e.target === $('overlay-rules')) closeRules();
    });

    document.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (!$('overlay-rules').hidden) {
        if (e.key === 'Escape') closeRules();
        return;
      }
      if (!$('overlay-setup').hidden || !$('overlay-win').hidden || !game) return;
      var active = document.activeElement;
      if ((e.key === ' ' || e.key === 'Enter') && (tag !== 'BUTTON' || active.disabled)) {
        e.preventDefault();
        var st = game.state;
        if (st.phase === 'roll' && !st.players[st.current].isAI) onDiceClick(st.current);
      } else if (/^[1-4]$/.test(e.key) && waitingPick) {
        var plan = waitingPick.moves[Number(e.key) - 1];
        if (plan) pickMove(plan);
      }
    });

    // 先摆一个默认局面当背景，再弹出开局设置
    game = R.createGame({
      players: [{ color: settings.colors[0], name: teamName(0) }, { color: settings.colors[1], name: teamName(1) }],
      options: { takeoff: settings.takeoff, stars: settings.stars, threeSix: settings.threeSix }
    });
    board.setup(game.state.players, game.state.stars);
    board.sync(game.state);
    buildPanels();
    renderDice(0, 1);
    renderDice(1, 1);
    updatePanels();
    openSetup();
  }

  // 调试 / 自动化测试用的入口
  window.FXQ = {
    get game() {
      return game;
    },
    get board() {
      return board;
    },
    get busy() {
      return busy;
    },
    get waitingPick() {
      return waitingPick;
    },
    settings: settings,
    start: startGame,
    roll: onDiceClick,
    pick: pickMove
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
