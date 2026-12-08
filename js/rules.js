/*
 * 飞行棋规则引擎
 * 纯逻辑，不依赖 DOM，浏览器和 Node 都能运行（测试用）。
 *
 * 位置表示法（相对某种颜色的“步数”）：
 *   -1        停在机场
 *   0         起飞点
 *   1 … 48    飞行路线上的格子（顺时针）
 *   49 … 54   终点跑道（6 格）
 *   55        终点（到达后回到机场停机位，标记为完成）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FXQRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- 常量

  var COLORS = ['red', 'yellow', 'blue', 'green']; // 顺时针顺序
  var COLOR_NAMES = { red: '红', yellow: '黄', blue: '蓝', green: '绿' };

  var TRACK_LENGTH = 52; // 飞行路线格数
  var START_INDEX = { red: 0, yellow: 13, blue: 26, green: 39 }; // 起飞点
  var MAIN_STEPS = 48; // 从起飞点走到终点跑道入口的步数
  var HOME_CELLS = 6; // 终点跑道格数
  var GOAL = MAIN_STEPS + HOME_CELLS + 1; // 55
  var HANGAR = -1;
  var PLANES_PER_PLAYER = 4;

  // 捷径（飞棋）：每个颜色的捷径格都在自己起飞点后第 16 步，落到第 28 步。
  // 虚线会穿过“对面颜色”的终点跑道第 3 格（相对步数 51）。
  var SHORTCUT_FROM = 16;
  var SHORTCUT_TO = 28;
  var FLIGHT_CROSS_POS = 51;
  var CROSSED_COLOR = { red: 'blue', blue: 'red', yellow: 'green', green: 'yellow' };

  var TAKEOFF_MODES = ['six', 'fiveSix', 'even'];
  var THREE_SIX_MODES = ['end', 'return'];

  // ---------------------------------------------------------------- 棋盘几何
  // 单位网格 17×17，棋盘中心 (8.5, 8.5)。沿用经典飞行棋的排布：
  // 每个角一个 4×4 的机场，十字形航线，拐角处是斜切的三角格和圆角格。

  var SIZE = 17;
  var CENTER = { x: 8.5, y: 8.5 };

  // 按行进顺序（从红方起飞点开始，顺时针）。
  // rect: [x, y, w, h]；tri / quarter: [x, y, 方位]，所在方格为 2×2。
  // 三角格的方位指直角所在的角（br 右下 / bl 左下 / tl 左上 / tr 右上）。
  var CELL_DEFS = [
    ['rect', 4, 14, 2, 1], // 0  红·起飞点
    ['rect', 4, 13, 2, 1], // 1
    ['quarter', 4, 11, 'se'], // 2  蓝·捷径落点
    ['quarter', 4, 11, 'nw'], // 3  绿·捷径起点
    ['rect', 3, 12, 1, 2], // 4
    ['rect', 2, 12, 1, 2], // 5
    ['tri', 0, 11, 'tr'], // 6
    ['rect', 0, 10, 2, 1], // 7
    ['rect', 0, 9, 2, 1], // 8
    ['rect', 0, 8, 1.4, 1], // 9  黄·终点跑道入口
    ['rect', 0, 7, 2, 1], // 10
    ['rect', 0, 6, 2, 1], // 11
    ['tri', 0, 4, 'br'], // 12
    ['rect', 2, 4, 1, 2], // 13 黄·起飞点
    ['rect', 3, 4, 1, 2], // 14
    ['quarter', 4, 4, 'sw'], // 15 绿·捷径落点
    ['quarter', 4, 4, 'ne'], // 16 红·捷径起点
    ['rect', 4, 3, 2, 1], // 17
    ['rect', 4, 2, 2, 1], // 18
    ['tri', 4, 0, 'br'], // 19
    ['rect', 6, 0, 1, 2], // 20
    ['rect', 7, 0, 1, 2], // 21
    ['rect', 8, 0, 1, 1.4], // 22 蓝·终点跑道入口
    ['rect', 9, 0, 1, 2], // 23
    ['rect', 10, 0, 1, 2], // 24
    ['tri', 11, 0, 'bl'], // 25
    ['rect', 11, 2, 2, 1], // 26 蓝·起飞点
    ['rect', 11, 3, 2, 1], // 27
    ['quarter', 11, 4, 'nw'], // 28 红·捷径落点
    ['quarter', 11, 4, 'se'], // 29 黄·捷径起点
    ['rect', 13, 4, 1, 2], // 30
    ['rect', 14, 4, 1, 2], // 31
    ['tri', 15, 4, 'bl'], // 32
    ['rect', 15, 6, 2, 1], // 33
    ['rect', 15, 7, 2, 1], // 34
    ['rect', 15, 8, 1.4, 1], // 35 绿·终点跑道入口
    ['rect', 15, 9, 2, 1], // 36
    ['rect', 15, 10, 2, 1], // 37
    ['tri', 15, 11, 'tl'], // 38
    ['rect', 14, 12, 1, 2], // 39 绿·起飞点
    ['rect', 13, 12, 1, 2], // 40
    ['quarter', 11, 11, 'ne'], // 41 黄·捷径落点
    ['quarter', 11, 11, 'sw'], // 42 蓝·捷径起点
    ['rect', 11, 13, 2, 1], // 43
    ['rect', 11, 14, 2, 1], // 44
    ['tri', 11, 15, 'tl'], // 45
    ['rect', 10, 15, 1, 2], // 46
    ['rect', 9, 15, 1, 2], // 47
    ['rect', 8, 15.6, 1, 1.4], // 48 红·终点跑道入口
    ['rect', 7, 15, 1, 2], // 49
    ['rect', 6, 15, 1, 2], // 50
    ['tri', 4, 15, 'tr'] // 51
  ];

  var INRADIUS = 2 - Math.SQRT2; // 直角边为 2 的等腰直角三角形内切圆半径

  // 三角格 / 圆角格上的落点（相对所在 2×2 方格左上角）。三角格取内心。
  var TRI_SPOT = {
    br: [2 - INRADIUS, 2 - INRADIUS],
    tl: [INRADIUS, INRADIUS],
    tr: [2 - INRADIUS, INRADIUS],
    bl: [INRADIUS, 2 - INRADIUS]
  };
  // 圆角格上的落点（相对所在 2×2 方格左上角），按格子编号给出，
  // 这样四条捷径虚线正好是笔直的横线或竖线。
  var QUARTER_SPOTS = {
    2: [1.386, 1.426], // 蓝·捷径落点
    3: [0.574, 0.614], // 绿·捷径起点
    15: [0.574, 1.386], // 绿·捷径落点
    16: [1.386, 0.574], // 红·捷径起点
    28: [0.614, 0.574], // 红·捷径落点
    29: [1.426, 1.386], // 黄·捷径起点
    41: [1.426, 0.614], // 黄·捷径落点
    42: [0.614, 1.426] // 蓝·捷径起点
  };

  function cellCenter(index) {
    var d = CELL_DEFS[index];
    if (d[0] === 'rect') return { x: d[1] + d[3] / 2, y: d[2] + d[4] / 2 };
    var spot = d[0] === 'tri' ? TRI_SPOT[d[3]] : QUARTER_SPOTS[index];
    return { x: d[1] + spot[0], y: d[2] + spot[1] };
  }

  var HANGAR_ORIGIN = {
    yellow: { x: 0, y: 0 },
    blue: { x: 13, y: 0 },
    green: { x: 13, y: 13 },
    red: { x: 0, y: 13 }
  };

  // 机场里 4 个停机位（相对机场左上角）
  var PAD_SPOTS = [
    [1.25, 1.25],
    [2.75, 1.25],
    [1.25, 2.75],
    [2.75, 2.75]
  ];

  // 起飞区（机场旁的三角格，另一半是航线上的三角格）
  var LAUNCH_TRI = {
    red: { x: 4, y: 15, dir: 'bl' },
    yellow: { x: 0, y: 4, dir: 'tl' },
    blue: { x: 11, y: 0, dir: 'tr' },
    green: { x: 15, y: 11, dir: 'br' }
  };

  function homeCellCenter(color, k) {
    // k = 0 最靠外，5 最靠中心
    var d = 2.6 + k;
    if (color === 'blue') return { x: 8.5, y: d };
    if (color === 'green') return { x: SIZE - d, y: 8.5 };
    if (color === 'red') return { x: 8.5, y: SIZE - d };
    return { x: d, y: 8.5 };
  }

  var BOARD = {
    SIZE: SIZE,
    CENTER: CENTER,
    CELLS: CELL_DEFS,
    TRI_CORNERS: {
      br: [[2, 2], [2, 0], [0, 2]],
      tl: [[0, 0], [0, 2], [2, 0]],
      tr: [[2, 0], [2, 2], [0, 0]],
      bl: [[0, 2], [2, 2], [0, 0]]
    },
    cellCenter: cellCenter,
    hangarOrigin: function (color) {
      return HANGAR_ORIGIN[color];
    },
    padCenter: function (color, i) {
      var o = HANGAR_ORIGIN[color];
      return { x: o.x + PAD_SPOTS[i][0], y: o.y + PAD_SPOTS[i][1] };
    },
    launch: function (color) {
      return LAUNCH_TRI[color];
    },
    homeCellCenter: homeCellCenter,
    shortcutLine: function (color) {
      return {
        from: cellCenter((START_INDEX[color] + SHORTCUT_FROM) % TRACK_LENGTH),
        to: cellCenter((START_INDEX[color] + SHORTCUT_TO) % TRACK_LENGTH)
      };
    }
  };

  // ---------------------------------------------------------------- 小工具

  function trackIndex(color, pos) {
    return (START_INDEX[color] + pos) % TRACK_LENGTH;
  }

  function isMainTrack(pos) {
    return pos >= 0 && pos <= MAIN_STEPS;
  }

  function isOwnColorCell(pos) {
    return isMainTrack(pos) && pos % 4 === 0;
  }

  function colorOfIndex(index) {
    return COLORS[index % 4];
  }

  function canTakeoff(dice, options) {
    if (options.takeoff === 'fiveSix') return dice >= 5;
    if (options.takeoff === 'even') return dice % 2 === 0;
    return dice === 6;
  }

  function defaultRng() {
    return Math.random();
  }

  function normalizeOptions(o) {
    o = o || {};
    return {
      takeoff: TAKEOFF_MODES.indexOf(o.takeoff) >= 0 ? o.takeoff : 'fiveSix',
      stars: o.stars !== false,
      threeSix: THREE_SIX_MODES.indexOf(o.threeSix) >= 0 ? o.threeSix : 'end'
    };
  }

  // 随机挑 4 个幸运星格：避开起飞点、终点入口、捷径格，且彼此间隔至少 6 格。
  function pickStars(rng) {
    var excluded = {};
    COLORS.forEach(function (c) {
      var s = START_INDEX[c];
      [s, s + 1, s + 2, s + MAIN_STEPS, s + SHORTCUT_FROM, s + SHORTCUT_TO].forEach(function (i) {
        excluded[i % TRACK_LENGTH] = true;
      });
    });
    var pool = [];
    for (var i = 0; i < TRACK_LENGTH; i++) if (!excluded[i]) pool.push(i);
    for (var j = pool.length - 1; j > 0; j--) {
      var k = Math.floor(rng() * (j + 1));
      var t = pool[j];
      pool[j] = pool[k];
      pool[k] = t;
    }
    var picked = [];
    for (var n = 0; n < pool.length && picked.length < 4; n++) {
      var cand = pool[n];
      var ok = picked.every(function (p) {
        var d = Math.abs(p - cand);
        return Math.min(d, TRACK_LENGTH - d) >= 6;
      });
      if (ok) picked.push(cand);
    }
    return picked.sort(function (a, b) {
      return a - b;
    });
  }

  function forEachEnemy(state, player, fn) {
    state.players.forEach(function (other) {
      if (other.index === player.index) return;
      other.planes.forEach(function (plane) {
        fn(plane, other);
      });
    });
  }

  // ---------------------------------------------------------------- 走法计算

  /**
   * 计算某架飞机掷出 dice 后怎么走。返回一份“走法计划”：
   *   steps     动画步骤：takeoff / walk / jump / shortcut
   *   captures  会被撞回机场的敌机
   *   to        最终停留的步数
   *   star      是否停在幸运星上
   * 不能走则返回 null。
   */
  function planMove(state, player, plane, dice) {
    var color = player.color;
    var plan = {
      playerIndex: player.index,
      planeId: plane.id,
      color: color,
      dice: dice,
      from: plane.pos,
      to: plane.pos,
      kind: 'move',
      steps: [],
      captures: [],
      star: false,
      finished: false
    };

    function land(pos, stepIndex) {
      if (!isMainTrack(pos)) return;
      var idx = trackIndex(color, pos);
      forEachEnemy(state, player, function (ep, other) {
        if (isMainTrack(ep.pos) && trackIndex(other.color, ep.pos) === idx) {
          plan.captures.push({ playerIndex: other.index, planeId: ep.id, pos: ep.pos, via: 'land', step: stepIndex });
        }
      });
    }

    if (plane.pos === HANGAR) {
      if (!canTakeoff(dice, state.options)) return null;
      plan.kind = 'takeoff';
      plan.steps.push({ type: 'takeoff', to: 0 });
      plan.to = 0;
      land(0, 0);
    } else {
      var target = plane.pos + dice;
      var path = [];
      var bounce = false;
      var i;
      if (target > GOAL) {
        // 点数多了：从终点退回来
        bounce = true;
        var over = target - GOAL;
        for (i = plane.pos + 1; i <= GOAL; i++) path.push(i);
        for (i = GOAL - 1; i >= GOAL - over; i--) path.push(i);
        target = GOAL - over;
      } else {
        for (i = plane.pos + 1; i <= target; i++) path.push(i);
      }
      plan.steps.push({ type: 'walk', from: plane.pos, to: target, path: path, bounce: bounce });
      plan.to = target;
      land(target, 0);

      if (isOwnColorCell(target)) {
        // 飞棋：沿虚线飞到对面。虚线穿过的跑道格上有敌机的话，也会被撞回去。
        var fly = function (stepIndex) {
          var crossed = CROSSED_COLOR[color];
          plan.steps.push({ type: 'shortcut', from: SHORTCUT_FROM, to: SHORTCUT_TO });
          plan.to = SHORTCUT_TO;
          forEachEnemy(state, player, function (ep, other) {
            if (other.color === crossed && ep.pos === FLIGHT_CROSS_POS) {
              plan.captures.push({ playerIndex: other.index, planeId: ep.id, pos: ep.pos, via: 'flight', step: stepIndex });
            }
          });
          land(SHORTCUT_TO, stepIndex);
        };

        if (target === SHORTCUT_FROM) {
          // 掷骰子直接停在捷径格：飞过去后还能再跳 4 格
          fly(1);
          plan.steps.push({ type: 'jump', from: SHORTCUT_TO, to: SHORTCUT_TO + 4 });
          plan.to = SHORTCUT_TO + 4;
          land(plan.to, 2);
        } else {
          // 跳格：向前跳 4 格（每次掷骰只跳一次）
          var jumped = target + 4;
          plan.steps.push({ type: 'jump', from: target, to: jumped });
          plan.to = jumped;
          land(jumped, 1);
          if (jumped === SHORTCUT_FROM) {
            // 跳到捷径格：飞过去就停，不再跳
            fly(2);
          }
        }
      }
    }

    plan.finished = plan.to === GOAL;
    if (isMainTrack(plan.to) && state.stars.indexOf(trackIndex(color, plan.to)) >= 0) plan.star = true;
    return plan;
  }

  function legalMoves(state, playerIndex, dice) {
    if (state.phase === 'over') return [];
    var player = state.players[playerIndex];
    var moves = [];
    player.planes.forEach(function (plane) {
      if (plane.pos === GOAL) return;
      var plan = planMove(state, player, plane, dice);
      if (plan) moves.push(plan);
    });
    return moves;
  }

  // ---------------------------------------------------------------- 对局

  function createGame(config) {
    config = config || {};
    var players = config.players;
    if (!Array.isArray(players) || players.length < 2) throw new Error('至少需要 2 名玩家');
    var seen = {};
    players.forEach(function (p) {
      if (COLORS.indexOf(p.color) < 0) throw new Error('未知颜色：' + p.color);
      if (seen[p.color]) throw new Error('颜色重复：' + p.color);
      seen[p.color] = true;
    });

    var options = normalizeOptions(config.options);
    var rng = config.rng || defaultRng;

    var state = {
      players: players.map(function (p, i) {
        var planes = [];
        for (var k = 0; k < PLANES_PER_PLAYER; k++) planes.push({ id: k, pos: HANGAR });
        return {
          index: i,
          color: p.color,
          name: p.name || COLOR_NAMES[p.color] + '队',
          isAI: !!p.isAI,
          planes: planes,
          stats: { captures: 0, finished: 0 }
        };
      }),
      current: 0,
      dice: null,
      sixStreak: 0,
      movedThisTurn: [],
      phase: 'roll', // roll → move → (roll | 下一位) … → over
      winner: null,
      turn: 1,
      stars: options.stars ? pickStars(rng) : [],
      options: options
    };

    function endTurn() {
      state.current = (state.current + 1) % state.players.length;
      state.sixStreak = 0;
      state.movedThisTurn = [];
      state.dice = null;
      state.phase = 'roll';
      state.turn += 1;
    }

    /** 掷骰子。value 为 1–6。返回 { value, moves, threeSix, returned }。 */
    function rollDice(value) {
      if (state.phase !== 'roll') throw new Error('现在不是掷骰子阶段');
      value = Math.max(1, Math.min(6, Math.floor(value)));
      state.dice = value;
      state.sixStreak = value === 6 ? state.sixStreak + 1 : 0;

      if (state.sixStreak >= 3) {
        // 连续三次 6 点：本回合结束。严格模式下，前两次 6 点走过的飞机返航。
        var returned = [];
        if (state.options.threeSix === 'return') {
          var player = state.players[state.current];
          state.movedThisTurn.forEach(function (id) {
            var plane = player.planes[id];
            if (plane.pos !== GOAL && plane.pos !== HANGAR) {
              plane.pos = HANGAR;
              returned.push(id);
            }
          });
        }
        var wasStrict = state.options.threeSix === 'return';
        endTurn();
        return { value: value, moves: [], threeSix: true, strict: wasStrict, returned: returned };
      }

      state.phase = 'move';
      var moves = legalMoves(state, state.current, value);
      return { value: value, moves: moves, threeSix: false, strict: false, returned: [] };
    }

    /** 当前玩家可以走的全部走法（掷骰子之后调用）。 */
    function getLegalMoves() {
      if (state.phase !== 'move') return [];
      return legalMoves(state, state.current, state.dice);
    }

    /** 执行一个走法。返回 { plan, extraRoll, finished, winner }。 */
    function applyMove(plan) {
      if (state.phase !== 'move') throw new Error('现在不是走棋阶段');
      var player = state.players[state.current];
      if (!plan || plan.playerIndex !== state.current) throw new Error('不是这位玩家的棋');
      var plane = player.planes[plan.planeId];
      if (!plane) throw new Error('没有这架飞机');

      // 重新算一遍，防止传入过期或被改过的走法
      var fresh = planMove(state, player, plane, state.dice);
      if (!fresh || fresh.to !== plan.to || fresh.captures.length !== plan.captures.length) {
        throw new Error('无效的走法');
      }

      plane.pos = fresh.to;
      fresh.captures.forEach(function (cap) {
        var ep = state.players[cap.playerIndex].planes[cap.planeId];
        if (ep.pos !== HANGAR) {
          ep.pos = HANGAR;
          player.stats.captures += 1;
        }
      });
      if (fresh.finished) player.stats.finished += 1;
      if (state.dice === 6) state.movedThisTurn.push(plane.id);

      var allDone = player.planes.every(function (p) {
        return p.pos === GOAL;
      });
      var extraRoll = false;
      if (allDone) {
        state.phase = 'over';
        state.winner = state.current;
      } else if (state.dice === 6 || fresh.star) {
        state.phase = 'roll';
        extraRoll = true;
      } else {
        endTurn();
      }
      return { plan: fresh, extraRoll: extraRoll, finished: fresh.finished, winner: state.winner };
    }

    /** 没有任何飞机能走时，轮到下一位。 */
    function passTurn() {
      if (state.phase !== 'move') throw new Error('现在不是走棋阶段');
      endTurn();
    }

    /** 电脑选棋：给每个走法打分，挑最高的。 */
    function chooseMove(moves) {
      if (!moves.length) return null;
      var player = state.players[state.current];
      var best = null;
      var bestScore = -Infinity;
      moves.forEach(function (plan) {
        var s = 0;
        if (plan.finished) s += 1000;
        s += plan.captures.length * 400;
        if (plan.from === HANGAR) s += 120;
        if (plan.to > MAIN_STEPS) s += 60; // 进了终点跑道就安全了
        if (plan.star) s += 90;
        s += plan.to * 2;
        if (isMainTrack(plan.to)) {
          // 看看会不会停在对手的射程里
          var idx = trackIndex(player.color, plan.to);
          forEachEnemy(state, player, function (ep, other) {
            if (!isMainTrack(ep.pos)) return;
            var dist = (idx - trackIndex(other.color, ep.pos) + TRACK_LENGTH) % TRACK_LENGTH;
            if (dist >= 1 && dist <= 6) s -= 70;
          });
        }
        s += rng() * 12;
        if (s > bestScore) {
          bestScore = s;
          best = plan;
        }
      });
      return best;
    }

    return {
      state: state,
      options: options,
      rng: rng,
      rollDice: rollDice,
      getLegalMoves: getLegalMoves,
      applyMove: applyMove,
      passTurn: passTurn,
      chooseMove: chooseMove
    };
  }

  return {
    COLORS: COLORS,
    COLOR_NAMES: COLOR_NAMES,
    TRACK_LENGTH: TRACK_LENGTH,
    START_INDEX: START_INDEX,
    MAIN_STEPS: MAIN_STEPS,
    HOME_CELLS: HOME_CELLS,
    GOAL: GOAL,
    HANGAR: HANGAR,
    PLANES_PER_PLAYER: PLANES_PER_PLAYER,
    SHORTCUT_FROM: SHORTCUT_FROM,
    SHORTCUT_TO: SHORTCUT_TO,
    FLIGHT_CROSS_POS: FLIGHT_CROSS_POS,
    CROSSED_COLOR: CROSSED_COLOR,
    BOARD: BOARD,
    trackIndex: trackIndex,
    isMainTrack: isMainTrack,
    isOwnColorCell: isOwnColorCell,
    colorOfIndex: colorOfIndex,
    canTakeoff: canTakeoff,
    pickStars: pickStars,
    planMove: planMove,
    legalMoves: legalMoves,
    createGame: createGame
  };
});
