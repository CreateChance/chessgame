'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/rules.js');

const { HANGAR, GOAL, MAIN_STEPS } = R;

function makeGame(opts) {
  opts = opts || {};
  return R.createGame({
    players: opts.players || [{ color: 'red', name: '红队' }, { color: 'blue', name: '蓝队' }],
    options: Object.assign({ takeoff: 'six', stars: false, threeSix: 'end' }, opts.options),
    rng: opts.rng
  });
}

// 直接摆好局面：positions[玩家下标] = [4 架飞机的步数]
function setup(game, positions) {
  positions.forEach((list, pi) => {
    list.forEach((pos, k) => {
      game.state.players[pi].planes[k].pos = pos;
    });
  });
  return game;
}

function seeded(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- 棋盘

test('棋盘：52 格，颜色按 红黄蓝绿 循环', () => {
  assert.equal(R.BOARD.CELLS.length, 52);
  assert.equal(R.TRACK_LENGTH, 52);
  for (let i = 0; i < 52; i++) assert.equal(R.colorOfIndex(i), R.COLORS[i % 4]);
});

function distToSegment(p, a, b) {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p.x - a[0]) * vx + (p.y - a[1]) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(p.x - (a[0] + vx * t), p.y - (a[1] + vy * t));
}

test('棋盘：相邻两格在几何上挨着', () => {
  for (let i = 0; i < 52; i++) {
    const a = R.BOARD.cellCenter(i);
    const b = R.BOARD.cellCenter((i + 1) % 52);
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    assert.ok(d < 2, `格 ${i} → ${(i + 1) % 52} 相距 ${d.toFixed(2)}，太远`);
    assert.ok(a.x >= 0 && a.x <= 17 && a.y >= 0 && a.y <= 17, `格 ${i} 超出棋盘`);
  }
});

test('棋盘：三角格的落点在三角形里面，离三条边都有余量', () => {
  let count = 0;
  R.BOARD.CELLS.forEach((def, i) => {
    if (def[0] !== 'tri') return;
    count++;
    const corners = R.BOARD.TRI_CORNERS[def[3]].map((c) => [def[1] + c[0], def[2] + c[1]]);
    const p = R.BOARD.cellCenter(i);
    for (let k = 0; k < 3; k++) {
      const d = distToSegment(p, corners[k], corners[(k + 1) % 3]);
      assert.ok(d > 0.5, `格 ${i}（${def[3]}）的落点离边太近：${d.toFixed(2)}`);
    }
  });
  assert.equal(count, 8);
  // 四个方位各不相同，没有两个画出同一个三角形
  const keys = Object.keys(R.BOARD.TRI_CORNERS);
  const shapes = keys.map((k) => R.BOARD.TRI_CORNERS[k].map((c) => c.join(',')).sort().join(' '));
  assert.equal(new Set(shapes).size, keys.length);
});

test('棋盘：起飞区正好是同一格里航线三角格的另一半', () => {
  R.COLORS.forEach((c) => {
    const launch = R.BOARD.launch(c);
    const cell = R.BOARD.CELLS.find((d) => d[0] === 'tri' && d[1] === launch.x && d[2] === launch.y);
    assert.ok(cell, `${c} 的起飞区旁边应该有航线三角格`);
    const pair = [launch.dir, cell[3]].sort().join('+');
    assert.ok(pair === 'br+tl' || pair === 'bl+tr', `${c}：起飞区 ${launch.dir} 和航线格 ${cell[3]} 不是互补的两半`);
    assert.notEqual(launch.dir, cell[3]);
  });
});

test('棋盘：起飞点、终点入口、捷径格都是自己的颜色，且间隔正确', () => {
  R.COLORS.forEach((c) => {
    const s = R.START_INDEX[c];
    assert.equal(R.colorOfIndex(s), c);
    assert.equal(R.colorOfIndex(s + R.MAIN_STEPS), c, '终点入口');
    assert.equal(R.colorOfIndex(s + R.SHORTCUT_FROM), c, '捷径起点');
    assert.equal(R.colorOfIndex(s + R.SHORTCUT_TO), c, '捷径落点');
    assert.equal(R.SHORTCUT_TO - R.SHORTCUT_FROM, 12, '捷径跨 12 格');
  });
  // 顺时针：红 → 黄 → 蓝 → 绿
  assert.equal(R.START_INDEX.yellow - R.START_INDEX.red, 13);
  assert.equal(R.START_INDEX.blue - R.START_INDEX.yellow, 13);
  assert.equal(R.START_INDEX.green - R.START_INDEX.blue, 13);
  assert.equal(R.START_INDEX.red + 52 - R.START_INDEX.green, 13);
});

test('棋盘：捷径虚线穿过对面颜色的终点跑道第 3 格', () => {
  R.COLORS.forEach((c) => {
    const line = R.BOARD.shortcutLine(c);
    const crossed = R.BOARD.homeCellCenter(R.CROSSED_COLOR[c], 2);
    const vertical = Math.abs(line.from.x - line.to.x) < Math.abs(line.from.y - line.to.y);
    if (vertical) {
      assert.ok(Math.abs(line.from.x - line.to.x) < 1e-9, `${c} 的虚线应该是竖直的`);
    } else {
      assert.ok(Math.abs(line.from.y - line.to.y) < 1e-9, `${c} 的虚线应该是水平的`);
    }
    const d = vertical ? Math.abs(line.from.x - crossed.x) : Math.abs(line.from.y - crossed.y);
    assert.ok(d < 0.1, `${c} 的虚线没有穿过 ${R.CROSSED_COLOR[c]} 的跑道第 3 格（偏差 ${d.toFixed(2)}）`);
  });
});

// ---------------------------------------------------------------- 起飞

test('起飞：6 点才能起飞（经典规则）', () => {
  const g = makeGame();
  for (let d = 1; d <= 5; d++) {
    const res = g.rollDice(d);
    assert.equal(res.moves.length, 0, `掷 ${d} 不应能起飞`);
    g.passTurn();
  }
  const res = g.rollDice(6);
  assert.equal(res.moves.length, 4);
  res.moves.forEach((m) => {
    assert.equal(m.kind, 'takeoff');
    assert.equal(m.to, 0);
  });
});

test('起飞：5 或 6 点起飞；偶数起飞', () => {
  let g = makeGame({ options: { takeoff: 'fiveSix' } });
  assert.equal(g.rollDice(4).moves.length, 0);
  g.passTurn();
  assert.equal(g.rollDice(4).moves.length, 0); // 蓝方掷 4 也不能起飞
  g.passTurn();
  assert.equal(g.rollDice(5).moves.length, 4);
  assert.equal(R.canTakeoff(5, g.options), true);
  assert.equal(R.canTakeoff(4, g.options), false);

  g = makeGame({ options: { takeoff: 'even' } });
  assert.equal(R.canTakeoff(2, g.options), true);
  assert.equal(R.canTakeoff(4, g.options), true);
  assert.equal(R.canTakeoff(6, g.options), true);
  assert.equal(R.canTakeoff(3, g.options), false);
  assert.equal(R.canTakeoff(5, g.options), false);
});

test('起飞：落在起飞点，不触发跳格；掷 6 后可以再掷', () => {
  const g = makeGame();
  const res = g.rollDice(6);
  const out = g.applyMove(res.moves[0]);
  assert.equal(out.plan.to, 0);
  assert.equal(out.extraRoll, true);
  assert.equal(g.state.current, 0);
  assert.equal(g.state.phase, 'roll');
});

test('起飞：起飞点上有敌机时把它撞回去', () => {
  const g = setup(makeGame(), [[HANGAR, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  // 蓝方走到红方起飞点：蓝方相对步数 26（26 + 26 = 52 ≡ 0）
  g.state.players[1].planes[0].pos = 26;
  const res = g.rollDice(6);
  const plan = res.moves[0];
  assert.equal(plan.captures.length, 1);
  assert.equal(plan.captures[0].playerIndex, 1);
  g.applyMove(plan);
  assert.equal(g.state.players[1].planes[0].pos, HANGAR);
});

// ---------------------------------------------------------------- 走棋

test('走棋：按点数前进', () => {
  const g = setup(makeGame(), [[0, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const res = g.rollDice(3);
  assert.equal(res.moves.length, 1);
  const plan = res.moves[0];
  assert.equal(plan.to, 3);
  assert.deepEqual(plan.steps, [{ type: 'walk', from: 0, to: 3, path: [1, 2, 3], bounce: false }]);
  const out = g.applyMove(plan);
  assert.equal(out.extraRoll, false);
  assert.equal(g.state.players[0].planes[0].pos, 3);
  assert.equal(g.state.current, 1, '轮到蓝方');
});

test('跳格：停在自己颜色的格子上向前跳 4 格', () => {
  const g = setup(makeGame(), [[1, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(3).moves[0]; // 1 → 4（红格）→ 跳到 8
  assert.equal(plan.to, 8);
  assert.deepEqual(plan.steps.map((s) => s.type), ['walk', 'jump']);
  assert.equal(plan.steps[1].from, 4);
  assert.equal(plan.steps[1].to, 8);
});

test('跳格：每次掷骰只跳一次，不会连环跳', () => {
  const g = setup(makeGame(), [[0, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(4).moves[0]; // 0 → 4 → 8，停
  assert.equal(plan.to, 8);
  assert.equal(plan.steps.length, 2);
});

test('飞棋：掷骰停在捷径格 → 飞到对面 → 再跳 4 格', () => {
  const g = setup(makeGame(), [[13, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(3).moves[0]; // 13 → 16 → 飞 28 → 跳 32
  assert.equal(plan.to, 32);
  assert.deepEqual(plan.steps.map((s) => s.type), ['walk', 'shortcut', 'jump']);
  assert.equal(plan.steps[1].from, 16);
  assert.equal(plan.steps[1].to, 28);
  assert.equal(plan.steps[2].to, 32);
});

test('飞棋：跳格跳到捷径格 → 飞到对面就停，不再跳', () => {
  const g = setup(makeGame(), [[11, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(1).moves[0]; // 11 → 12 → 跳 16 → 飞 28
  assert.equal(plan.to, 28);
  assert.deepEqual(plan.steps.map((s) => s.type), ['walk', 'jump', 'shortcut']);
});

test('跳格：终点入口也是同色格，停在上面跳进跑道 4 格', () => {
  const g = setup(makeGame(), [[45, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(3).moves[0]; // 45 → 48 → 52
  assert.equal(plan.to, 52);
  assert.equal(plan.steps[1].type, 'jump');
});

test('终点跑道里不再跳格', () => {
  const g = setup(makeGame(), [[49, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(3).moves[0];
  assert.equal(plan.to, 52);
  assert.equal(plan.steps.length, 1);
});

// ---------------------------------------------------------------- 终点

test('终点：点数刚好才到达', () => {
  const g = setup(makeGame(), [[51, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(4).moves[0];
  assert.equal(plan.to, GOAL);
  assert.equal(plan.finished, true);
  const out = g.applyMove(plan);
  assert.equal(out.finished, true);
  assert.equal(g.state.players[0].stats.finished, 1);
});

test('终点：点数多了从终点退回来', () => {
  const g = setup(makeGame(), [[53, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(4).moves[0]; // 53 → 57，超过 2 格 → 退到 53
  assert.equal(plan.to, 53);
  assert.equal(plan.finished, false);
  assert.deepEqual(plan.steps[0].path, [54, 55, 54, 53]);
  assert.equal(plan.steps[0].bounce, true);
});

test('胜利：4 架飞机全部到达终点', () => {
  const g = setup(makeGame(), [[GOAL, GOAL, GOAL, 52], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const out = g.applyMove(g.rollDice(3).moves[0]);
  assert.equal(out.winner, 0);
  assert.equal(g.state.phase, 'over');
  assert.equal(g.state.winner, 0);
  assert.throws(() => g.rollDice(1), /不是掷骰子阶段/);
});

// ---------------------------------------------------------------- 撞子

test('撞子：停在敌机上把它撞回机场', () => {
  // 蓝方在相对步数 1 → 航线第 27 格；红方从 25 走 2 也到 27（绿格，不跳）
  const g = setup(makeGame(), [[25, HANGAR, HANGAR, HANGAR], [1, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(2).moves[0];
  assert.equal(plan.to, 27);
  assert.equal(plan.captures.length, 1);
  assert.deepEqual(plan.captures[0], { playerIndex: 1, planeId: 0, pos: 1, via: 'land', step: 0 });
  g.applyMove(plan);
  assert.equal(g.state.players[1].planes[0].pos, HANGAR);
  assert.equal(g.state.players[0].stats.captures, 1);
});

test('撞子：叠在一起的两架敌机一起撞回去', () => {
  const g = setup(makeGame(), [[25, HANGAR, HANGAR, HANGAR], [1, 1, HANGAR, HANGAR]]);
  const plan = g.rollDice(2).moves[0];
  assert.equal(plan.captures.length, 2);
  g.applyMove(plan);
  assert.equal(g.state.players[1].planes[0].pos, HANGAR);
  assert.equal(g.state.players[1].planes[1].pos, HANGAR);
});

test('撞子：路过不算撞，只有停下才算', () => {
  // 蓝方在相对步数 4（航线第 30 格），红方从 26 走 5 到 31，路过 30
  const g = setup(makeGame(), [[26, HANGAR, HANGAR, HANGAR], [4, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(5).moves[0];
  assert.equal(plan.to, 31);
  assert.equal(plan.captures.length, 0);
});

test('撞子：跳格时落在敌机上同样撞', () => {
  // 红方 1 → 4 → 跳 8；蓝方在相对步数 (8 + 52 - 26) % 52 = 34 → 航线第 8 格
  const g = setup(makeGame(), [[1, HANGAR, HANGAR, HANGAR], [34, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(3).moves[0];
  assert.equal(plan.to, 8);
  assert.equal(plan.captures.length, 1);
  assert.equal(plan.captures[0].via, 'land');
  assert.equal(plan.captures[0].step, 1);
});

test('飞棋：虚线穿过的跑道上有敌机也会被撞', () => {
  // 红方走飞棋 16 → 28，虚线穿过蓝方跑道第 3 格（蓝方相对步数 51）
  const g = setup(makeGame(), [[14, HANGAR, HANGAR, HANGAR], [51, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(2).moves[0];
  assert.equal(plan.to, 32);
  assert.equal(plan.captures.length, 1);
  assert.equal(plan.captures[0].via, 'flight');
  assert.equal(plan.captures[0].pos, 51);
  g.applyMove(plan);
  assert.equal(g.state.players[1].planes[0].pos, HANGAR);
});

test('飞棋：停在对面颜色跑道上的敌机不受影响', () => {
  // 黄方在相对步数 51（红方虚线不穿过黄方跑道）
  const g = setup(makeGame(), [[14, HANGAR, HANGAR, HANGAR], [51, HANGAR, HANGAR, HANGAR]]);
  g.state.players[1].color = 'yellow';
  const plan = g.rollDice(2).moves[0];
  assert.equal(plan.captures.length, 0);
});

// ---------------------------------------------------------------- 回合

test('连投：掷 6 可以再掷；掷到不是 6 就换人', () => {
  const g = setup(makeGame(), [[0, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  let out = g.applyMove(g.rollDice(6).moves[0]);
  assert.equal(out.extraRoll, true);
  assert.equal(g.state.current, 0);
  out = g.applyMove(g.rollDice(2).moves[0]);
  assert.equal(out.extraRoll, false);
  assert.equal(g.state.current, 1);
  assert.equal(g.state.turn, 2);
});

test('没有飞机能走时换人', () => {
  const g = makeGame();
  const res = g.rollDice(2);
  assert.equal(res.moves.length, 0);
  g.passTurn();
  assert.equal(g.state.current, 1);
  assert.equal(g.state.phase, 'roll');
});

test('三次 6 点（温和）：本回合直接结束', () => {
  const g = setup(makeGame(), [[1, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  g.applyMove(g.rollDice(6).moves[0]); // 1 → 7
  g.applyMove(g.rollDice(6).moves[0]); // 7 → 13
  const res = g.rollDice(6);
  assert.equal(res.threeSix, true);
  assert.equal(res.moves.length, 0);
  assert.equal(res.returned.length, 0);
  assert.equal(g.state.current, 1, '轮到蓝方');
  assert.equal(g.state.players[0].planes[0].pos, 13, '飞机留在原处');
  assert.equal(g.state.sixStreak, 0);
});

test('三次 6 点（严格）：前两次 6 点走过的飞机返航', () => {
  const g = setup(makeGame({ options: { threeSix: 'return' } }), [[1, 1, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  g.applyMove(g.rollDice(6).moves[0]); // 1 → 7
  g.applyMove(g.rollDice(6).moves[1]); // 1 → 7
  const res = g.rollDice(6);
  assert.equal(res.threeSix, true);
  assert.deepEqual(res.returned.sort(), [0, 1]);
  assert.equal(g.state.players[0].planes[0].pos, HANGAR);
  assert.equal(g.state.players[0].planes[1].pos, HANGAR);
  assert.equal(g.state.current, 1);
});

test('三次 6 点（严格）：已经到达终点的飞机不回机场', () => {
  const g = setup(makeGame({ options: { threeSix: 'return' } }), [[49, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  g.applyMove(g.rollDice(6).moves[0]); // 49 + 6 正好到终点，掷 6 还能再掷
  assert.equal(g.state.players[0].planes[0].pos, GOAL);
  g.applyMove(g.rollDice(6).moves[0]); // 第二架起飞
  const res = g.rollDice(6);
  assert.equal(res.threeSix, true);
  assert.deepEqual(res.returned, [1]);
  assert.equal(g.state.players[0].planes[0].pos, GOAL);
  assert.equal(g.state.players[0].planes[1].pos, HANGAR);
});

test('幸运星：停在星星上再掷一次', () => {
  const g = setup(makeGame({ options: { stars: true } }), [[0, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  g.state.stars = [3];
  const out = g.applyMove(g.rollDice(3).moves[0]);
  assert.equal(out.plan.star, true);
  assert.equal(out.extraRoll, true);
  assert.equal(g.state.current, 0);
  // 没踩到星星就没有
  const g2 = setup(makeGame({ options: { stars: true } }), [[0, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  g2.state.stars = [20];
  assert.equal(g2.applyMove(g2.rollDice(3).moves[0]).extraRoll, false);
});

test('幸运星：4 颗，避开起飞点和捷径格，彼此隔开', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const stars = R.pickStars(seeded(seed));
    assert.equal(stars.length, 4);
    R.COLORS.forEach((c) => {
      const s = R.START_INDEX[c];
      [s, s + 1, s + 2, s + MAIN_STEPS, s + R.SHORTCUT_FROM, s + R.SHORTCUT_TO].forEach((i) => {
        assert.ok(!stars.includes(i % 52), `种子 ${seed}：星星落在敏感格 ${i % 52}`);
      });
    });
    for (let a = 0; a < 4; a++) {
      for (let b = a + 1; b < 4; b++) {
        const d = Math.abs(stars[a] - stars[b]);
        assert.ok(Math.min(d, 52 - d) >= 6);
      }
    }
  }
});

// ---------------------------------------------------------------- 安全性

test('拒绝无效走法', () => {
  const g = setup(makeGame(), [[0, HANGAR, HANGAR, HANGAR], [HANGAR, HANGAR, HANGAR, HANGAR]]);
  const plan = g.rollDice(3).moves[0];
  plan.to = 30; // 篡改
  assert.throws(() => g.applyMove(plan), /无效的走法/);
  assert.throws(() => g.applyMove({ playerIndex: 1, planeId: 0, to: 0 }), /不是这位玩家的棋/);
  assert.equal(g.state.players[0].planes[0].pos, 0);
});

test('创建对局：至少两人，颜色不能重复', () => {
  assert.throws(() => R.createGame({ players: [{ color: 'red' }] }), /至少需要 2 名玩家/);
  assert.throws(() => R.createGame({ players: [{ color: 'red' }, { color: 'red' }] }), /颜色重复/);
  assert.throws(() => R.createGame({ players: [{ color: 'red' }, { color: 'pink' }] }), /未知颜色/);
});

// ---------------------------------------------------------------- 整局模拟

function assertInvariants(state) {
  const occupied = new Map();
  state.players.forEach((p) => {
    p.planes.forEach((plane) => {
      assert.ok(plane.pos === HANGAR || (plane.pos >= 0 && plane.pos <= GOAL), `飞机位置越界：${plane.pos}`);
      if (!R.isMainTrack(plane.pos)) return;
      const idx = R.trackIndex(p.color, plane.pos);
      const owner = occupied.get(idx);
      assert.ok(owner === undefined || owner === p.index, `第 ${idx} 格上同时有不同颜色的飞机`);
      occupied.set(idx, p.index);
    });
  });
}

test('随机乱下 300 局：都能分出胜负，状态始终合法', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const rng = seeded(seed);
    const g = R.createGame({
      players: [{ color: 'red' }, { color: 'blue' }],
      options: { takeoff: ['six', 'fiveSix', 'even'][seed % 3], stars: seed % 2 === 0, threeSix: seed % 5 === 0 ? 'return' : 'end' },
      rng
    });
    let rolls = 0;
    while (g.state.phase !== 'over') {
      assert.ok(rolls < 20000, `种子 ${seed}：对局没有结束`);
      const res = g.rollDice(1 + Math.floor(rng() * 6));
      rolls++;
      if (res.threeSix) {
        assertInvariants(g.state);
        continue;
      }
      if (!res.moves.length) {
        g.passTurn();
      } else {
        g.applyMove(res.moves[Math.floor(rng() * res.moves.length)]);
      }
      assertInvariants(g.state);
    }
    const w = g.state.players[g.state.winner];
    assert.ok(w.planes.every((p) => p.pos === GOAL));
  }
});

test('电脑对电脑 100 局：能下完，并且会撞子、会用捷径', () => {
  let captures = 0;
  let shortcuts = 0;
  let finishes = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const rng = seeded(seed * 7919);
    const g = R.createGame({
      players: [{ color: 'red', isAI: true }, { color: 'blue', isAI: true }],
      options: { takeoff: 'fiveSix', stars: true, threeSix: 'end' },
      rng
    });
    let rolls = 0;
    while (g.state.phase !== 'over') {
      assert.ok(rolls++ < 20000);
      const res = g.rollDice(1 + Math.floor(rng() * 6));
      if (res.threeSix) continue;
      if (!res.moves.length) {
        g.passTurn();
        continue;
      }
      const plan = g.chooseMove(res.moves);
      if (plan.captures.length) captures++;
      if (plan.steps.some((s) => s.type === 'shortcut')) shortcuts++;
      if (plan.finished) finishes++;
      g.applyMove(plan);
      assertInvariants(g.state);
    }
  }
  assert.ok(captures > 20, `撞子次数太少：${captures}`);
  assert.ok(shortcuts > 20, `飞棋次数太少：${shortcuts}`);
  // 每局赢家 4 架，输家可能也已经到了几架
  assert.ok(finishes >= 400 && finishes <= 700, `到达终点的飞机数不对：${finishes}`);
});
