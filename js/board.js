/*
 * 飞行棋棋盘（SVG 渲染 + 动画）
 * 只负责“画”和“动”，不决定规则；所有走法都来自 rules.js。
 */
(function () {
  'use strict';

  var R = window.FXQRules;
  var B = R.BOARD;
  var NS = 'http://www.w3.org/2000/svg';
  var INK = '#27406B';
  var ART = 0.0168; // 飞机图案画在 100×100 的格子里，换算成棋盘单位

  var PALETTE = {
    red: { main: '#FF5A5F', dark: '#D8383F', light: '#FFC3C6', pale: '#FFE7E8' },
    yellow: { main: '#FFC533', dark: '#E09600', light: '#FFE6A0', pale: '#FFF4D2' },
    blue: { main: '#3FA9F5', dark: '#1D7AD4', light: '#B9DEFF', pale: '#E2F2FF' },
    green: { main: '#4CCB6B', dark: '#299B45', light: '#BEEFC8', pale: '#E3F9E8' }
  };

  var HANGAR_ANGLE = { red: 45, yellow: 135, blue: 225, green: 315 };
  var HOME_ANGLE = { blue: 180, green: 270, red: 0, yellow: 90 };
  var HOME_ROTATE = { blue: 0, green: 90, red: 180, yellow: 270 };

  var SLOT_OFFSETS = {
    1: [[0, 0]],
    2: [[-0.27, -0.17], [0.27, 0.17]],
    3: [[0, -0.3], [-0.3, 0.22], [0.3, 0.22]],
    4: [[-0.27, -0.27], [0.27, -0.27], [-0.27, 0.27], [0.27, 0.27]]
  };
  var SLOT_SCALE = { 1: 1, 2: 0.84, 3: 0.76, 4: 0.7 };

  var PLANE_PICK_RADIUS = 1.05; // 离飞机多近算点中（棋盘单位）
  var GHOST_PICK_RADIUS = 0.7; // 离落点圈多近算点中

  var speed = 1; // 动画速度倍率，越大越快

  // ---------------------------------------------------------------- 小工具

  function el(name, attrs, parent) {
    var node = document.createElementNS(NS, name);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] !== undefined && attrs[k] !== null) node.setAttribute(k, attrs[k]);
      });
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function f(n) {
    return (Math.round(n * 1000) / 1000).toString();
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function lerpAngle(a, b, t) {
    var d = ((b - a + 540) % 360) - 180;
    return a + d * t;
  }

  function wait(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms / speed);
    });
  }

  function tween(duration, onUpdate) {
    return new Promise(function (resolve) {
      var start = null;
      var total = Math.max(1, duration / speed);
      function frame(ts) {
        if (start === null) start = ts;
        var t = Math.min(1, (ts - start) / total);
        onUpdate(t);
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      }
      requestAnimationFrame(frame);
    });
  }

  function starPath(cx, cy, outer, inner, points) {
    points = points || 5;
    var d = '';
    for (var i = 0; i < points * 2; i++) {
      var rad = i % 2 === 0 ? outer : inner;
      var a = -Math.PI / 2 + (i * Math.PI) / points;
      d += (i === 0 ? 'M' : 'L') + f(cx + Math.cos(a) * rad) + ',' + f(cy + Math.sin(a) * rad);
    }
    return d + 'Z';
  }

  // ---------------------------------------------------------------- 格子形状

  // 三角格：直角等腰三角形（直角边 2），方位 = 直角所在的角
  var TRI_CORNERS = B.TRI_CORNERS;

  function roundedRectPath(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    return (
      'M' + f(x + r) + ',' + f(y) +
      'h' + f(w - 2 * r) + 'a' + f(r) + ',' + f(r) + ' 0 0 1 ' + f(r) + ',' + f(r) +
      'v' + f(h - 2 * r) + 'a' + f(r) + ',' + f(r) + ' 0 0 1 ' + f(-r) + ',' + f(r) +
      'h' + f(-(w - 2 * r)) + 'a' + f(r) + ',' + f(r) + ' 0 0 1 ' + f(-r) + ',' + f(-r) +
      'v' + f(-(h - 2 * r)) + 'a' + f(r) + ',' + f(r) + ' 0 0 1 ' + f(r) + ',' + f(-r) + 'Z'
    );
  }

  // 直角等腰三角形（直角边 2），三条边各向内收 d
  function triPath(sx, sy, dir, d) {
    var c = TRI_CORNERS[dir];
    var v0 = c[0];
    var gx = (c[0][0] + c[1][0] + c[2][0]) / 3 - v0[0];
    var gy = (c[0][1] + c[1][1] + c[2][1]) / 3 - v0[1];
    var k = 1 - (d * (2 + Math.SQRT2)) / 2;
    var pts = c.map(function (p, i) {
      if (i === 0) return [sx + p[0] + (gx > 0 ? d : -d), sy + p[1] + (gy > 0 ? d : -d)];
      return [sx + v0[0] + (p[0] - v0[0]) * k + (gx > 0 ? d : -d), sy + v0[1] + (p[1] - v0[1]) * k + (gy > 0 ? d : -d)];
    });
    return 'M' + pts.map(function (p) { return f(p[0]) + ',' + f(p[1]); }).join('L') + 'Z';
  }

  // 圆角格：2×2 方格沿对角线切成两半，靠近十字中心的那一角被半径 1 的圆弧修圆
  function quarterPath(sx, sy, dir, d) {
    var s = Math.sqrt(1 + 2 * d);
    var q = (d + s) / Math.SQRT2;
    var p1 = [-1 + d * (1 + Math.SQRT2), -1 + d];
    var p2 = [1 - d, -1 + d];
    var p3 = [1 - d, -2 * Math.sqrt(d)];
    var p4 = [q, (s - d) / Math.SQRT2];
    var sweep = 1;
    if (dir === 'sw') {
      p1 = [-p1[0], -p1[1]];
      p2 = [-p2[0], -p2[1]];
      p3 = [-p3[0], -p3[1]];
      p4 = [-p4[0], -p4[1]];
    } else if (dir === 'nw' || dir === 'se') {
      var flip = dir === 'nw' ? 1 : -1;
      p1 = [-p1[0] * flip, p1[1] * flip];
      p2 = [-p2[0] * flip, p2[1] * flip];
      p3 = [-p3[0] * flip, p3[1] * flip];
      p4 = [-p4[0] * flip, p4[1] * flip];
      sweep = 0;
    }
    var cx = sx + 1;
    var cy = sy + 1;
    return (
      'M' + f(cx + p1[0]) + ',' + f(cy + p1[1]) +
      'L' + f(cx + p2[0]) + ',' + f(cy + p2[1]) +
      'L' + f(cx + p3[0]) + ',' + f(cy + p3[1]) +
      'A' + f(1 + d) + ',' + f(1 + d) + ' 0 0 ' + sweep + ' ' + f(cx + p4[0]) + ',' + f(cy + p4[1]) + 'Z'
    );
  }

  function cellPath(index, d) {
    var def = B.CELLS[index];
    if (def[0] === 'rect') return roundedRectPath(def[1] + d, def[2] + d, def[3] - 2 * d, def[4] - 2 * d, 0.16);
    if (def[0] === 'tri') return triPath(def[1], def[2], def[3], d);
    return quarterPath(def[1], def[2], def[3], d);
  }

  // ---------------------------------------------------------------- 飞机图案

  function planeArt(p) {
    var wing = 'M-20,-12 C-31,-14 -43,-9 -47,2 C-50,12 -46,20 -38,20 C-30,20 -25,16 -20,14 Z M20,-12 C31,-14 43,-9 47,2 C50,12 46,20 38,20 C30,20 25,16 20,14 Z';
    var tail = 'M-11,29 C-17,29 -24,32 -25,38 C-26,43 -22,46 -17,45 C-13,44 -10,42 -9,40 Z M11,29 C17,29 24,32 25,38 C26,43 22,46 17,45 C13,44 10,42 9,40 Z';
    var body = 'M0,-46 C14,-46 21,-34 21,-18 L21,18 C21,34 13,46 0,46 C-13,46 -21,34 -21,18 L-21,-18 C-21,-34 -14,-46 0,-46 Z';
    return (
      '<g class="plane-art">' +
      '<g fill="#fff" stroke="#fff" stroke-width="9" stroke-linejoin="round">' +
      '<path d="' + wing + '"/><path d="' + tail + '"/><path d="' + body + '"/>' +
      '</g>' +
      '<path d="' + tail + '" fill="' + p.dark + '" stroke="' + p.dark + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<path d="' + wing + '" fill="' + p.main + '" stroke="' + p.dark + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<path d="M-41,4 C-39,-3 -33,-7 -26,-7" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="3.2" stroke-linecap="round"/>' +
      '<path d="M41,4 C39,-3 33,-7 26,-7" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="3.2" stroke-linecap="round"/>' +
      '<path d="' + body + '" fill="' + p.main + '" stroke="' + p.dark + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<path d="M-12,17 L12,17 M-11,25 L11,25" fill="none" stroke="' + p.dark + '" stroke-opacity=".45" stroke-width="2.4" stroke-linecap="round"/>' +
      '<ellipse cx="0" cy="-19" rx="15.6" ry="16.6" fill="' + p.pale + '" stroke="' + p.dark + '" stroke-opacity=".35" stroke-width="1.4"/>' +
      '<g class="eyes eyes-open">' +
      '<circle cx="-6.8" cy="-21.5" r="5.9" fill="#fff"/><circle cx="6.8" cy="-21.5" r="5.9" fill="#fff"/>' +
      '<circle cx="-6.2" cy="-23" r="3.1" fill="' + INK + '"/><circle cx="6.2" cy="-23" r="3.1" fill="' + INK + '"/>' +
      '<circle cx="-5.1" cy="-24.2" r="1.1" fill="#fff"/><circle cx="7.3" cy="-24.2" r="1.1" fill="#fff"/>' +
      '</g>' +
      '<g class="eyes eyes-happy" fill="none" stroke="' + INK + '" stroke-width="2.8" stroke-linecap="round">' +
      '<path d="M-11.4,-19 Q-6.8,-25.6 -2.2,-19"/><path d="M2.2,-19 Q6.8,-25.6 11.4,-19"/>' +
      '</g>' +
      '<g class="eyes eyes-dizzy" fill="none" stroke="' + INK + '" stroke-width="2.5" stroke-linecap="round">' +
      '<path d="M-10.4,-25.6 L-3.4,-18.6 M-3.4,-25.6 L-10.4,-18.6"/><path d="M3.4,-25.6 L10.4,-18.6 M10.4,-25.6 L3.4,-18.6"/>' +
      '</g>' +
      '<path class="mouth mouth-smile" d="M-4.6,-9.8 Q0,-5.8 4.6,-9.8" fill="none" stroke="' + INK + '" stroke-width="2.3" stroke-linecap="round"/>' +
      '<path class="mouth mouth-o" d="M-3.2,-9.6 a3.2,3.2 0 1 0 6.4,0 a3.2,3.2 0 1 0 -6.4,0" fill="' + INK + '"/>' +
      '<circle cx="-12.2" cy="-11.6" r="2.7" fill="#FF8FA3" opacity=".75"/><circle cx="12.2" cy="-11.6" r="2.7" fill="#FF8FA3" opacity=".75"/>' +
      '<ellipse cx="0" cy="-48.6" rx="17" ry="2.8" fill="' + p.dark + '" opacity=".5"/>' +
      '<circle cx="0" cy="-46.6" r="4" fill="' + p.dark + '"/>' +
      '</g>'
    );
  }

  // ---------------------------------------------------------------- 棋盘

  function create(svg, options) {
    options = options || {};
    var onSound = options.onSound || function () {};
    var onEvent = options.onEvent || function () {};
    var onConfetti = options.onConfetti || function () {};
    var onPick = null;

    var layers = {};
    var ownerGroups = []; // { color, node }
    var planeViews = [];
    var moves = [];
    var hotPlan = null;
    var generation = 0; // 每次重新摆盘 +1，旧的动画流程到点就停

    function alive(gen) {
      return gen === generation;
    }

    // ---------- 静态部分 ----------
    function build() {
      svg.innerHTML = '';
      svg.setAttribute('viewBox', '-0.9 -0.9 18.8 18.8');
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

      var defs = el('defs', null, svg);
      defs.innerHTML =
        '<filter id="fxq-board-shadow" x="-5%" y="-5%" width="110%" height="114%">' +
        '<feDropShadow dx="0" dy="0.3" stdDeviation="0.26" flood-color="#1D4E89" flood-opacity="0.28"/>' +
        '</filter>';

      ['base', 'tiles', 'owners', 'lines', 'stars', 'ghosts', 'planes', 'fx'].forEach(function (name) {
        layers[name] = el('g', { class: 'fxq-layer fxq-layer-' + name }, svg);
      });

      // 棋盘底板
      el('rect', { x: -0.66, y: -0.66, width: 18.32, height: 18.32, rx: 1.55, fill: '#FFFFFF', filter: 'url(#fxq-board-shadow)' }, layers.base);
      el('rect', { x: -0.44, y: -0.44, width: 17.88, height: 17.88, rx: 1.32, fill: 'none', stroke: '#BFE4FF', 'stroke-width': 0.1 }, layers.base);
      el('rect', { x: -0.2, y: -0.2, width: 17.4, height: 17.4, rx: 1.05, fill: '#FFF6E3' }, layers.base);

      // 白色“跑道底”
      [
        [6, 0, 5, 17], [0, 6, 17, 5],
        [4, 0, 2, 6], [11, 0, 2, 6], [4, 11, 2, 6], [11, 11, 2, 6],
        [0, 4, 6, 2], [11, 4, 6, 2], [0, 11, 6, 2], [11, 11, 6, 2]
      ].forEach(function (r) {
        el('rect', { x: r[0] - 0.03, y: r[1] - 0.03, width: r[2] + 0.06, height: r[3] + 0.06, rx: 0.28, fill: '#FFFFFF' }, layers.base);
      });

      // 52 个航线格
      for (var i = 0; i < R.TRACK_LENGTH; i++) {
        var color = R.colorOfIndex(i);
        var p = PALETTE[color];
        var d = cellPath(i, 0.1);
        el('path', { d: d, fill: p.main, stroke: p.main, 'stroke-width': 0.1, 'stroke-linejoin': 'round', transform: 'translate(0 0.085)' }, layers.tiles);
        el('path', { d: d, fill: p.light, stroke: p.light, 'stroke-width': 0.1, 'stroke-linejoin': 'round' }, layers.tiles);
      }

      // 终点跑道入口格上的小箭头
      R.COLORS.forEach(function (c) {
        var a = B.cellCenter((R.START_INDEX[c] + R.MAIN_STEPS) % R.TRACK_LENGTH);
        var h = B.homeCellCenter(c, 0);
        var len = Math.hypot(h.x - a.x, h.y - a.y);
        var ux = (h.x - a.x) / len;
        var uy = (h.y - a.y) / len;
        var tip = [a.x + ux * 0.26, a.y + uy * 0.26];
        var l = [a.x - ux * 0.1 - uy * 0.24, a.y - uy * 0.1 + ux * 0.24];
        var r = [a.x - ux * 0.1 + uy * 0.24, a.y - uy * 0.1 - ux * 0.24];
        el('path', {
          d: 'M' + f(l[0]) + ',' + f(l[1]) + 'L' + f(tip[0]) + ',' + f(tip[1]) + 'L' + f(r[0]) + ',' + f(r[1]),
          fill: 'none', stroke: '#fff', 'stroke-width': 0.13, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0.95
        }, layers.tiles);
      });

      // 中心终点
      var center = el('g', { class: 'fxq-center' }, layers.tiles);
      el('circle', { cx: 8.5, cy: 8.5, r: 1.66, fill: '#FFFFFF', stroke: '#FFE0A3', 'stroke-width': 0.1 }, center);
      var sectors = { blue: [-135, -45], green: [-45, 45], red: [45, 135], yellow: [135, 225] };
      R.COLORS.forEach(function (c) {
        var a0 = (sectors[c][0] * Math.PI) / 180;
        var a1 = (sectors[c][1] * Math.PI) / 180;
        var rad = 1.5;
        var d =
          'M8.5,8.5L' + f(8.5 + Math.cos(a0) * rad) + ',' + f(8.5 + Math.sin(a0) * rad) +
          'A' + rad + ',' + rad + ' 0 0 1 ' + f(8.5 + Math.cos(a1) * rad) + ',' + f(8.5 + Math.sin(a1) * rad) + 'Z';
        var g = el('g', { class: 'fxq-owner', 'data-color': c }, center);
        el('path', { d: d, fill: PALETTE[c].light, stroke: '#fff', 'stroke-width': 0.07, 'stroke-linejoin': 'round' }, g);
        ownerGroups.push({ color: c, node: g, kind: 'sector' });
      });

      // 四种颜色各自的东西：机场、起飞区、终点跑道
      R.COLORS.forEach(function (c) {
        var p = PALETTE[c];

        // 终点跑道（按“朝上”画好再旋转）
        var home = el('g', { class: 'fxq-owner fxq-home', 'data-color': c }, layers.owners);
        var inner = el('g', { transform: 'rotate(' + HOME_ROTATE[c] + ' 8.5 8.5)' }, home);
        el('rect', { x: 8.13, y: 1.62, width: 0.74, height: 5.5, rx: 0.22, fill: p.main, opacity: 0.9, transform: 'translate(0 0.08)' }, inner);
        el('rect', { x: 8.13, y: 1.62, width: 0.74, height: 5.5, rx: 0.22, fill: p.light, stroke: p.main, 'stroke-width': 0.05 }, inner);
        for (var k = 0; k < 6; k++) {
          el('line', { x1: 8.2, y1: 2.1 + k, x2: 8.8, y2: 2.1 + k, stroke: '#fff', 'stroke-width': 0.07, 'stroke-linecap': 'round' }, inner);
        }
        el('path', { d: 'M7.74,6.9 L9.26,6.9 L8.5,7.86 Z', fill: p.main, stroke: '#fff', 'stroke-width': 0.07, 'stroke-linejoin': 'round' }, inner);
        ownerGroups.push({ color: c, node: home, kind: 'home' });

        // 机场
        var o = B.hangarOrigin(c);
        var hangar = el('g', { class: 'fxq-owner fxq-hangar', 'data-color': c }, layers.owners);
        el('rect', { class: 'hangar-glow', x: o.x - 0.02, y: o.y - 0.06, width: 4.04, height: 4.1, rx: 0.95 }, hangar);
        el('rect', { x: o.x + 0.1, y: o.y + 0.16, width: 3.8, height: 3.76, rx: 0.78, fill: p.dark }, hangar);
        el('rect', { x: o.x + 0.1, y: o.y + 0.08, width: 3.8, height: 3.74, rx: 0.78, fill: p.main }, hangar);
        el('rect', { x: o.x + 0.3, y: o.y + 0.28, width: 3.4, height: 3.34, rx: 0.58, fill: 'none', stroke: '#fff', 'stroke-opacity': 0.5, 'stroke-width': 0.07, 'stroke-dasharray': '0.22 0.17' }, hangar);
        for (var i = 0; i < 4; i++) {
          var pad = B.padCenter(c, i);
          el('circle', { cx: pad.x, cy: pad.y + 0.06, r: 0.8, fill: p.dark, opacity: 0.55 }, hangar);
          el('circle', { cx: pad.x, cy: pad.y, r: 0.8, fill: '#fff', stroke: p.dark, 'stroke-width': 0.06, 'stroke-dasharray': '0.2 0.14' }, hangar);
        }
        ownerGroups.push({ color: c, node: hangar, kind: 'hangar' });

        // 起飞区
        var t = B.launch(c);
        var launch = el('g', { class: 'fxq-owner fxq-launch', 'data-color': c }, layers.owners);
        el('path', { d: triPath(t.x, t.y, t.dir, 0.16), fill: p.pale, stroke: p.main, 'stroke-width': 0.09, 'stroke-dasharray': '0.24 0.17', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, launch);
        var from = { x: t.x + TRI_CORNERS[t.dir][0][0] * 0.42 + 0.3, y: t.y + TRI_CORNERS[t.dir][0][1] * 0.42 + 0.3 };
        var to = B.cellCenter(R.START_INDEX[c]);
        var len = Math.hypot(to.x - from.x, to.y - from.y);
        var ux = (to.x - from.x) / len;
        var uy = (to.y - from.y) / len;
        var s = [from.x + ux * 0.05, from.y + uy * 0.05];
        var e = [from.x + ux * 0.62, from.y + uy * 0.62];
        el('path', {
          d: 'M' + f(s[0]) + ',' + f(s[1]) + 'L' + f(e[0]) + ',' + f(e[1]) +
            'M' + f(e[0] - ux * 0.24 - uy * 0.2) + ',' + f(e[1] - uy * 0.24 + ux * 0.2) + 'L' + f(e[0]) + ',' + f(e[1]) +
            'L' + f(e[0] - ux * 0.24 + uy * 0.2) + ',' + f(e[1] - uy * 0.24 - ux * 0.2),
          fill: 'none', stroke: p.main, 'stroke-width': 0.12, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
        }, launch);
        ownerGroups.push({ color: c, node: launch, kind: 'launch' });
      });

      // 中心的小星星
      el('circle', { cx: 8.5, cy: 8.5, r: 0.66, fill: '#fff' }, center);
      el('path', { d: starPath(8.5, 8.52, 0.48, 0.21), fill: '#FFC533', stroke: '#E09600', 'stroke-width': 0.05, 'stroke-linejoin': 'round' }, center);

      // 捷径虚线
      R.COLORS.forEach(function (c) {
        var line = B.shortcutLine(c);
        var p = PALETTE[c];
        var len = Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y);
        var ux = (line.to.x - line.from.x) / len;
        var uy = (line.to.y - line.from.y) / len;
        var s = [line.from.x + ux * 0.8, line.from.y + uy * 0.8];
        var e = [line.to.x - ux * 0.62, line.to.y - uy * 0.62];
        var g = el('g', { class: 'fxq-owner fxq-shortcut', 'data-color': c }, layers.lines);
        el('path', {
          d: 'M' + f(s[0]) + ',' + f(s[1]) + 'L' + f(e[0]) + ',' + f(e[1]),
          fill: 'none', stroke: '#fff', 'stroke-width': 0.24, 'stroke-linecap': 'round', opacity: 0.9
        }, g);
        el('path', {
          class: 'fxq-shortcut-dash',
          d: 'M' + f(s[0]) + ',' + f(s[1]) + 'L' + f(e[0]) + ',' + f(e[1]),
          fill: 'none', stroke: p.main, 'stroke-width': 0.13, 'stroke-linecap': 'round', 'stroke-dasharray': '0.3 0.26'
        }, g);
        var tip = [line.to.x - ux * 0.2, line.to.y - uy * 0.2];
        el('path', {
          d: 'M' + f(tip[0]) + ',' + f(tip[1]) +
            'L' + f(tip[0] - ux * 0.5 - uy * 0.3) + ',' + f(tip[1] - uy * 0.5 + ux * 0.3) +
            'L' + f(tip[0] - ux * 0.5 + uy * 0.3) + ',' + f(tip[1] - uy * 0.5 - ux * 0.3) + 'Z',
          fill: p.main, stroke: '#fff', 'stroke-width': 0.07, 'stroke-linejoin': 'round'
        }, g);
        ownerGroups.push({ color: c, node: g, kind: 'shortcut' });
      });
    }

    // ---------- 位置 ----------

    function trackAngle(color, pos) {
      var i = R.trackIndex(color, pos);
      var prev = B.cellCenter((i + R.TRACK_LENGTH - 1) % R.TRACK_LENGTH);
      var next = pos === R.MAIN_STEPS ? B.homeCellCenter(color, 0) : B.cellCenter((i + 1) % R.TRACK_LENGTH);
      return (Math.atan2(next.x - prev.x, -(next.y - prev.y)) * 180) / Math.PI;
    }

    function basePlace(color, pos) {
      if (pos === R.GOAL) return { x: B.CENTER.x, y: B.CENTER.y, angle: HOME_ANGLE[color], scale: 0.9 };
      if (pos > R.MAIN_STEPS) {
        var h = B.homeCellCenter(color, pos - R.MAIN_STEPS - 1);
        return { x: h.x, y: h.y, angle: HOME_ANGLE[color], scale: 1 };
      }
      var c = B.cellCenter(R.trackIndex(color, pos));
      return { x: c.x, y: c.y, angle: trackAngle(color, pos), scale: 1 };
    }

    function padPlace(color, k, done) {
      var pad = B.padCenter(color, k);
      return { x: pad.x, y: pad.y, angle: HANGAR_ANGLE[color], scale: done ? 0.82 : 0.9 };
    }

    function cellKey(color, pos) {
      return pos > R.MAIN_STEPS ? color + ':h' + pos : 't' + R.trackIndex(color, pos);
    }

    // 算出当前局面下每架飞机应该在哪（含叠机时的错位）
    function computePlacements(state) {
      var groups = {};
      state.players.forEach(function (player) {
        player.planes.forEach(function (plane) {
          if (plane.pos === R.HANGAR || plane.pos === R.GOAL) return;
          var key = cellKey(player.color, plane.pos);
          (groups[key] = groups[key] || []).push(player.index + ':' + plane.id);
        });
      });
      var result = {};
      state.players.forEach(function (player) {
        player.planes.forEach(function (plane) {
          var id = player.index + ':' + plane.id;
          if (plane.pos === R.HANGAR || plane.pos === R.GOAL) {
            result[id] = padPlace(player.color, plane.id, plane.pos === R.GOAL);
            result[id].done = plane.pos === R.GOAL;
            return;
          }
          var group = groups[cellKey(player.color, plane.pos)];
          var slot = group.indexOf(id);
          var base = basePlace(player.color, plane.pos);
          var off = SLOT_OFFSETS[group.length][slot];
          result[id] = {
            x: base.x + off[0],
            y: base.y + off[1],
            angle: base.angle,
            scale: base.scale * SLOT_SCALE[group.length],
            done: false
          };
        });
      });
      return result;
    }

    // ---------- 飞机 ----------

    function planeView(pi, k) {
      return planeViews[pi * R.PLANES_PER_PLAYER + k];
    }

    function applyPlace(pv, place, lift, spin) {
      pv.place = place;
      var l = lift || 0;
      pv.root.setAttribute('transform', 'translate(' + f(place.x) + ' ' + f(place.y) + ')');
      pv.lift.setAttribute('transform', 'translate(0 ' + f(-l) + ')');
      pv.rot.setAttribute('transform', 'rotate(' + f(place.angle + (spin || 0)) + ') scale(' + f(place.scale * ART) + ')');
      var k = Math.max(0.55, 1 - l * 0.35);
      pv.shadow.setAttribute('rx', f(0.6 * place.scale * k));
      pv.shadow.setAttribute('ry', f(0.5 * place.scale * k));
      pv.shadow.setAttribute('cy', f(0.16 + l * 0.75));
      pv.shadow.setAttribute('opacity', f(0.2 * k));
    }

    function setMood(pv, mood) {
      pv.root.setAttribute('data-mood', mood || '');
    }

    function setDone(pv, done) {
      pv.root.classList.toggle('is-done', !!done);
    }

    function buildPlanes(players) {
      layers.planes.innerHTML = '';
      planeViews = [];
      players.forEach(function (player, pi) {
        var p = PALETTE[player.color];
        for (var k = 0; k < R.PLANES_PER_PLAYER; k++) {
          var root = el('g', { class: 'fxq-plane', 'data-player': pi, 'data-plane': k, 'data-color': player.color }, layers.planes);
          var shadow = el('ellipse', { class: 'plane-shadow', cx: 0, cy: 0.16, rx: 0.55, ry: 0.46, fill: INK, opacity: 0.2 }, root);
          var lift = el('g', { class: 'plane-lift' }, root);
          var rot = el('g', { class: 'plane-rot' }, lift);
          rot.innerHTML = planeArt(p);
          var badge = el('g', { class: 'plane-badge', transform: 'translate(0.46 -0.5)' }, lift);
          badge.innerHTML =
            '<path d="' + starPath(0, 0, 0.36, 0.16) + '" fill="#FFC533" stroke="#fff" stroke-width="0.09" stroke-linejoin="round"/>';
          var markWrap = el('g', { transform: 'translate(0.52 -0.56)' }, root);
          var mark = el('g', { class: 'plane-mark' }, markWrap);
          mark.innerHTML = '<path d="' + starPath(0, 0, 0.4, 0.22, 8) + '" fill="#FF5A5F" stroke="#fff" stroke-width="0.08" stroke-linejoin="round"/>';
          el('circle', { class: 'plane-ring', r: 0.95 }, root);
          var pv = { root: root, shadow: shadow, lift: lift, rot: rot, badge: badge, mark: mark, place: null };
          root.style.animationDelay = (pi * 4 + k) * 0.37 + 's';
          planeViews.push(pv);
        }
      });
    }

    function pick(plan) {
      if (onPick) onPick(plan);
    }

    function hot(plan, on) {
      planeView(plan.playerIndex, plan.planeId).root.classList.toggle('is-hot', on);
      if (plan.ghost) plan.ghost.classList.toggle('is-hot', on);
    }

    // 点哪儿算点中：离哪架能走的飞机（或它的落点圈）近就算哪架。
    // 这样叠在一起的飞机也能分清，不会被旁边的飞机挡住。
    function boardPoint(evt) {
      var ctm = svg.getScreenCTM();
      if (!ctm) return null;
      var pt = svg.createSVGPoint();
      pt.x = evt.clientX;
      pt.y = evt.clientY;
      return pt.matrixTransform(ctm.inverse());
    }

    function nearestPlan(pt) {
      var best = null;
      var bestD = Infinity;
      moves.forEach(function (plan) {
        var pv = planeView(plan.playerIndex, plan.planeId);
        var d = Math.hypot(pv.place.x - pt.x, pv.place.y - pt.y);
        if (d <= PLANE_PICK_RADIUS && d < bestD) {
          bestD = d;
          best = plan;
        }
        if (plan.ghost) {
          var gd = Math.hypot(plan.ghostX - pt.x, plan.ghostY - pt.y);
          if (gd <= GHOST_PICK_RADIUS && gd < bestD) {
            bestD = gd;
            best = plan;
          }
        }
      });
      return best;
    }

    function setHot(plan) {
      if (plan === hotPlan) return;
      if (hotPlan) hot(hotPlan, false);
      hotPlan = plan;
      if (plan) hot(plan, true);
    }

    // ---------- 特效 ----------

    function popup(x, y, text, color, size) {
      var t = el('text', { class: 'fxq-pop', x: f(x), y: f(y), 'text-anchor': 'middle', fill: color || INK, style: 'font-size:' + f(size || 1) }, layers.fx);
      t.textContent = text;
      setTimeout(function () {
        if (t.parentNode) t.parentNode.removeChild(t);
      }, 1300);
      return t;
    }

    function burst(x, y, size, color) {
      var outer = el('g', { transform: 'translate(' + f(x) + ' ' + f(y) + ')' }, layers.fx);
      var g = el('g', { class: 'fxq-burst' }, outer);
      var s = size || 1;
      el('path', { d: starPath(0, 0, 1.25 * s, 0.62 * s, 10), fill: color || '#FFC533', stroke: '#fff', 'stroke-width': 0.1, 'stroke-linejoin': 'round' }, g);
      el('path', { d: starPath(0, 0, 0.78 * s, 0.4 * s, 10), fill: '#FFF4D2' }, g);
      setTimeout(function () {
        if (outer.parentNode) outer.parentNode.removeChild(outer);
      }, 700);
    }

    function sparkle(x, y, color, delay) {
      var outer = el('g', { transform: 'translate(' + f(x) + ' ' + f(y) + ')' }, layers.fx);
      var s = el('path', { class: 'fxq-sparkle', d: starPath(0, 0, 0.3, 0.09, 4), fill: color || '#FFD23F' }, outer);
      s.style.animationDelay = (delay || 0) / speed + 's';
      setTimeout(function () {
        if (outer.parentNode) outer.parentNode.removeChild(outer);
      }, 900);
    }

    function puff(x, y) {
      for (var i = 0; i < 5; i++) {
        var a = (i / 5) * Math.PI * 2;
        var outer = el('g', { transform: 'translate(' + f(x) + ' ' + f(y) + ')' }, layers.fx);
        var c = el('circle', { class: 'fxq-puff', r: 0.26, fill: '#fff' }, outer);
        c.style.setProperty('--dx', f(Math.cos(a) * 0.7));
        c.style.setProperty('--dy', f(Math.sin(a) * 0.7));
        setTimeout(function () {
          if (outer.parentNode) outer.parentNode.removeChild(outer);
        }, 600);
      }
    }

    // ---------- 动画 ----------

    function hop(pv, from, to, duration) {
      return tween(duration, function (t) {
        var arc = Math.sin(Math.PI * t);
        applyPlace(pv, {
          x: lerp(from.x, to.x, t),
          y: lerp(from.y, to.y, t),
          angle: lerpAngle(from.angle, to.angle, t),
          scale: lerp(from.scale, to.scale, t) * (1 + 0.1 * arc)
        }, arc * 0.34);
      });
    }

    // 沿一条抬高的弧线飞过去
    function fly(pv, from, to, o) {
      return tween(o.duration, function (t) {
        var e = easeInOut(t);
        var arc = Math.sin(Math.PI * t);
        applyPlace(pv, {
          x: lerp(from.x, to.x, e),
          y: lerp(from.y, to.y, e),
          angle: lerpAngle(from.angle, to.angle, e),
          scale: lerp(from.scale, to.scale, e) * (1 + (o.boost || 0.2) * arc)
        }, arc * (o.lift || 0.8), arc * (o.spin || 0));
      });
    }

    // 跳格：翻一个跟头
    function jump(pv, from, to) {
      return tween(440, function (t) {
        var e = easeInOut(t);
        var arc = Math.sin(Math.PI * t);
        applyPlace(pv, {
          x: lerp(from.x, to.x, e),
          y: lerp(from.y, to.y, e),
          angle: lerpAngle(from.angle, to.angle, e),
          scale: lerp(from.scale, to.scale, e) * (1 + 0.22 * arc)
        }, arc * 1.05, e * 360);
      });
    }

    // 飞棋：沿虚线横穿棋盘，中途翻一个筋斗
    function loopFly(pv, from, to, onMid) {
      var dx = to.x - from.x;
      var dy = to.y - from.y;
      var len = Math.hypot(dx, dy);
      var fx = dx / len;
      var fy = dy / len;
      var nx = -fy;
      var ny = fx;
      var rad = 1.15;
      var base = Math.atan2(fx, -fy);
      var midFired = false;
      var lastSpark = 0;
      return tween(1050, function (t) {
        var e = easeInOut(t);
        var a = 2 * Math.PI * e;
        var along = len * e + rad * Math.sin(a);
        var side = rad * (1 - Math.cos(a));
        var x = from.x + fx * along + nx * side;
        var y = from.y + fy * along + ny * side;
        var dAlong = len + 2 * Math.PI * rad * Math.cos(a);
        var dSide = 2 * Math.PI * rad * Math.sin(a);
        var heading = base + (Math.atan2(dSide, dAlong) * 180) / Math.PI;
        applyPlace(pv, { x: x, y: y, angle: heading, scale: lerp(from.scale, to.scale, e) * 1.12 }, 0.35 + 0.25 * Math.sin(Math.PI * t));
        if (t - lastSpark > 0.045) {
          lastSpark = t;
          sparkle(x + (Math.random() - 0.5) * 0.3, y + (Math.random() - 0.5) * 0.3, '#FFFFFF');
        }
        if (!midFired && t >= 0.5) {
          midFired = true;
          if (onMid) onMid();
        }
      });
    }

    function captureOne(state, cap, word, color) {
      var victim = planeView(cap.playerIndex, cap.planeId);
      var from = victim.place;
      var to = padPlace(state.players[cap.playerIndex].color, cap.planeId, false);
      popup(from.x, from.y - 0.95, word || '嘭！', color || PALETTE.red.main, 1.15);
      burst(from.x, from.y, 1);
      setMood(victim, 'dizzy');
      victim.root.parentNode.appendChild(victim.root);
      return fly(victim, from, to, { duration: 680, lift: 1.25, boost: 0.1, spin: 720 }).then(function () {
        setMood(victim, '');
        puff(to.x, to.y);
      });
    }

    async function animateMove(plan, state) {
      var gen = generation;
      clearMoves();
      var pv = planeView(plan.playerIndex, plan.planeId);
      var color = plan.color;
      var cur = pv.place;
      var pending = [];
      pv.root.parentNode.appendChild(pv.root);

      function landCaptures(stepIndex) {
        var list = plan.captures.filter(function (c) {
          return c.step === stepIndex && c.via === 'land';
        });
        if (!list.length) return Promise.resolve();
        onEvent('capture', { plan: plan, captures: list });
        onSound('capture', { count: list.length });
        return Promise.all(list.map(function (c) {
          return captureOne(state, c, '嘭！', PALETTE[color].main);
        }));
      }

      for (var s = 0; s < plan.steps.length; s++) {
        var step = plan.steps[s];
        if (step.type === 'takeoff') {
          onEvent('takeoff', { plan: plan });
          onSound('takeoff');
          popup(cur.x, cur.y - 0.95, '起飞！', PALETTE[color].main, 1.1);
          var start = basePlace(color, 0);
          await fly(pv, cur, start, { duration: 600, lift: 1, boost: 0.28 });
          if (!alive(gen)) return;
          cur = start;
          await landCaptures(s);
        } else if (step.type === 'walk') {
          for (var j = 0; j < step.path.length; j++) {
            var pos = step.path[j];
            var to = basePlace(color, pos);
            if (pos === R.GOAL && step.bounce) {
              onEvent('bounce', { plan: plan, over: step.path.length - 1 - j });
              onSound('bounce');
              popup(to.x, to.y - 1.1, '多啦！', PALETTE[color].main, 1.05);
            }
            onSound('hop', { step: j });
            await hop(pv, cur, to, 150);
            if (!alive(gen)) return;
            cur = to;
          }
          await landCaptures(s);
        } else if (step.type === 'jump') {
          onEvent('jump', { plan: plan });
          onSound('jump');
          popup(cur.x, cur.y - 0.95, '跳！', PALETTE[color].main, 1.25);
          setMood(pv, 'happy');
          var jt = basePlace(color, step.to);
          await jump(pv, cur, jt);
          if (!alive(gen)) return;
          setMood(pv, '');
          cur = jt;
          await landCaptures(s);
        } else if (step.type === 'shortcut') {
          onEvent('shortcut', { plan: plan });
          onSound('fly');
          popup(cur.x, cur.y - 0.95, '飞！', PALETTE[color].main, 1.35);
          setMood(pv, 'happy');
          var st = basePlace(color, step.to);
          await loopFly(pv, cur, st, function () {
            var flyers = plan.captures.filter(function (c) {
              return c.step === s && c.via === 'flight';
            });
            if (!flyers.length) return;
            onEvent('capture', { plan: plan, captures: flyers });
            onSound('capture', { count: flyers.length });
            flyers.forEach(function (c) {
              pending.push(captureOne(state, c, '嘭！', PALETTE[color].main));
            });
          });
          if (!alive(gen)) return;
          setMood(pv, '');
          cur = st;
          await landCaptures(s);
        }
        if (!alive(gen)) return;
      }

      if (plan.star) {
        onEvent('star', { plan: plan });
        onSound('star');
        popup(cur.x, cur.y - 1.05, '幸运星！', '#F59E0B', 1.1);
        for (var i = 0; i < 8; i++) {
          var a = (i / 8) * Math.PI * 2;
          sparkle(cur.x + Math.cos(a) * 0.5, cur.y + Math.sin(a) * 0.5, '#FFD23F', i * 0.03);
        }
        await wait(420);
        if (!alive(gen)) return;
      }

      if (plan.finished) {
        onEvent('finish', { plan: plan });
        onSound('finish');
        popup(cur.x, cur.y - 1.15, '到站啦！', PALETTE[color].main, 1.2);
        burst(cur.x, cur.y, 1.25);
        onConfetti();
        setMood(pv, 'happy');
        await wait(460);
        if (!alive(gen)) return;
        var pad = padPlace(color, plan.planeId, true);
        await fly(pv, cur, pad, { duration: 640, lift: 0.9, boost: 0.18 });
        if (!alive(gen)) return;
        setDone(pv, true);
        puff(pad.x, pad.y);
        await wait(160);
        if (!alive(gen)) return;
      }

      await Promise.all(pending);
      if (!alive(gen)) return;
      await relayout(state, 240);
    }

    // 把所有飞机摆到当前局面该在的位置
    function relayout(state, duration) {
      var places = computePlacements(state);
      var jobs = [];
      planeViews.forEach(function (pv, index) {
        var pi = Math.floor(index / R.PLANES_PER_PLAYER);
        var k = index % R.PLANES_PER_PLAYER;
        var place = places[pi + ':' + k];
        setDone(pv, place.done);
        var from = pv.place;
        if (!from || !duration) {
          applyPlace(pv, place);
          return;
        }
        if (Math.abs(from.x - place.x) < 0.001 && Math.abs(from.y - place.y) < 0.001 && Math.abs(from.scale - place.scale) < 0.001) {
          applyPlace(pv, place);
          return;
        }
        jobs.push(
          tween(duration, function (t) {
            var e = easeInOut(t);
            applyPlace(pv, {
              x: lerp(from.x, place.x, e),
              y: lerp(from.y, place.y, e),
              angle: lerpAngle(from.angle, place.angle, e),
              scale: lerp(from.scale, place.scale, e)
            });
          })
        );
      });
      return Promise.all(jobs);
    }

    // ---------- 对外接口 ----------

    function setup(players, stars) {
      generation++;
      var activeColors = players.map(function (p) {
        return p.color;
      });
      ownerGroups.forEach(function (g) {
        g.node.classList.toggle('is-active', activeColors.indexOf(g.color) >= 0);
      });
      // 机场名牌
      layers.owners.querySelectorAll('.fxq-hangar-label').forEach(function (n) {
        n.parentNode.removeChild(n);
      });
      players.forEach(function (player) {
        var o = B.hangarOrigin(player.color);
        var top = o.y < 8;
        var g = el('g', { class: 'fxq-hangar-label', transform: 'translate(' + f(o.x + 2) + ' ' + f(top ? 0.1 : 16.9) + ')' }, layers.owners);
        var pill = el('rect', { class: 'fxq-hangar-pill', y: -0.3, height: 0.72, rx: 0.36, fill: '#fff', stroke: PALETTE[player.color].main, 'stroke-width': 0.07 }, g);
        var text = el('text', { class: 'fxq-hangar-name', 'text-anchor': 'middle', y: 0.2, fill: PALETTE[player.color].dark }, g);
        text.textContent = player.name;
        g._pill = pill;
        g._text = text;
      });
      fitLabels();

      layers.stars.innerHTML = '';
      (stars || []).forEach(function (idx) {
        var c = B.cellCenter(idx);
        var g = el('g', { class: 'fxq-lucky', transform: 'translate(' + f(c.x) + ' ' + f(c.y) + ')' }, layers.stars);
        el('path', { d: starPath(0, 0, 0.5, 0.22), fill: '#FFD23F', stroke: '#fff', 'stroke-width': 0.1, 'stroke-linejoin': 'round' }, g);
        el('path', { d: starPath(0, 0, 0.26, 0.12), fill: '#FFF4D2' }, g);
      });

      buildPlanes(players);
    }

    // 名牌底框跟着文字宽度走（字体加载完要重新量一次）
    function fitLabels() {
      layers.owners.querySelectorAll('.fxq-hangar-label').forEach(function (g) {
        var w = 0;
        try {
          w = g._text.getComputedTextLength();
        } catch (e) {
          w = 0;
        }
        if (!w) {
          w = Array.from(g._text.textContent).reduce(function (sum, ch) {
            return sum + (ch.charCodeAt(0) > 255 ? 0.56 : 0.33);
          }, 0);
        }
        g._pill.setAttribute('x', f(-w / 2 - 0.34));
        g._pill.setAttribute('width', f(w + 0.68));
      });
    }

    function sync(state) {
      relayout(state, 0);
    }

    function showMoves(list, state) {
      clearMoves();
      moves = list;
      list.forEach(function (plan) {
        var pv = planeView(plan.playerIndex, plan.planeId);
        pv.root.classList.add('is-movable');
        var dest = basePlace(plan.color, plan.to);
        var g = el('g', { class: 'fxq-ghost', transform: 'translate(' + f(dest.x) + ' ' + f(dest.y) + ')' }, layers.ghosts);
        g.style.setProperty('--gc', PALETTE[plan.color].main);
        g.innerHTML = '<circle class="ghost-ring" r="0.5"/><circle class="ghost-dot" r="0.17"/>';
        plan.ghost = g;
        plan.ghostX = dest.x;
        plan.ghostY = dest.y;
        plan.captures.forEach(function (cap) {
          planeView(cap.playerIndex, cap.planeId).root.classList.add('is-targeted');
        });
      });
      svg.classList.add('has-moves');
    }

    function clearMoves() {
      moves = [];
      hotPlan = null;
      svg.classList.remove('has-moves');
      planeViews.forEach(function (pv) {
        pv.root.classList.remove('is-movable', 'is-hot', 'is-targeted');
      });
      layers.ghosts.innerHTML = '';
    }

    function setTurn(color) {
      ownerGroups.forEach(function (g) {
        if (g.kind === 'hangar') g.node.classList.toggle('is-turn', g.color === color);
      });
    }

    async function animateReturn(state, playerIndex, planeIds) {
      var gen = generation;
      clearMoves();
      var color = state.players[playerIndex].color;
      onSound('capture', { count: planeIds.length });
      await Promise.all(
        planeIds.map(function (k) {
          var pv = planeView(playerIndex, k);
          var from = pv.place;
          popup(from.x, from.y - 0.95, '返航！', PALETTE[color].main, 1.05);
          setMood(pv, 'dizzy');
          return fly(pv, from, padPlace(color, k, false), { duration: 700, lift: 1.2, boost: 0.1, spin: 720 }).then(function () {
            setMood(pv, '');
            puff(pv.place.x, pv.place.y);
          });
        })
      );
      if (!alive(gen)) return;
      await relayout(state, 200);
    }

    build();

    svg.addEventListener('click', function (e) {
      if (!moves.length) return;
      var pt = boardPoint(e);
      var plan = pt && nearestPlan(pt);
      if (plan) pick(plan);
    });
    svg.addEventListener('pointermove', function (e) {
      if (!moves.length) return;
      var pt = boardPoint(e);
      setHot(pt ? nearestPlan(pt) : null);
    });
    svg.addEventListener('pointerleave', function () {
      setHot(null);
    });

    return {
      PALETTE: PALETTE,
      setup: setup,
      sync: sync,
      relayout: relayout,
      showMoves: showMoves,
      clearMoves: clearMoves,
      cancel: function () {
        generation++;
        clearMoves();
      },
      fitLabels: fitLabels,
      animateMove: animateMove,
      animateReturn: animateReturn,
      setTurn: setTurn,
      popup: popup,
      burst: burst,
      basePlace: basePlace,
      set onPick(fn) {
        onPick = fn;
      },
      get onPick() {
        return onPick;
      }
    };
  }

  window.FXQBoard = {
    create: create,
    PALETTE: PALETTE,
    planeArt: function (color) {
      return planeArt(PALETTE[color]);
    },
    setSpeed: function (k) {
      speed = Math.max(0.25, k);
    },
    getSpeed: function () {
      return speed;
    }
  };
})();
