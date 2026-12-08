/*
 * 音效：全部用 WebAudio 现场合成，不需要任何音频文件。
 * 浏览器要求先有用户操作才能出声，所以在第一次点击时调用 unlock()。
 */
(function () {
  'use strict';

  var ctx = null;
  var master = null;
  var muted = false;
  var VOLUME = 0.55;

  function ensure() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch (e) {
      return null;
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : VOLUME;
    var comp = ctx.createDynamicsCompressor();
    master.connect(comp);
    comp.connect(ctx.destination);
    return ctx;
  }

  function unlock() {
    var c = ensure();
    if (c && c.state === 'suspended') {
      var p = c.resume();
      if (p && p.catch) p.catch(function () {});
    }
  }

  // 一个带包络的音：{ freq, to, type, dur, gain, delay }
  function tone(o) {
    var c = ctx;
    if (!c || muted) return;
    var t0 = c.currentTime + (o.delay || 0);
    var osc = c.createOscillator();
    var g = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.freq, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain || 0.18, t0 + (o.attack || 0.012));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + o.dur + 0.05);
  }

  // 一段滤波噪声：{ dur, gain, delay, from, to, q, type }
  function noise(o) {
    var c = ctx;
    if (!c || muted) return;
    var t0 = c.currentTime + (o.delay || 0);
    var len = Math.max(1, Math.floor(c.sampleRate * o.dur));
    var buf = c.createBuffer(1, len, c.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    var src = c.createBufferSource();
    src.buffer = buf;
    var filter = c.createBiquadFilter();
    filter.type = o.type || 'bandpass';
    filter.frequency.setValueAtTime(o.from || 1200, t0);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
    filter.Q.value = o.q || 0.9;
    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain || 0.15, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + o.dur + 0.05);
  }

  // 五声音阶，走一步升一个音
  var SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];

  var SOUNDS = {
    click: function () {
      tone({ freq: 620, to: 900, type: 'triangle', dur: 0.07, gain: 0.12 });
    },
    roll: function () {
      for (var i = 0; i < 7; i++) {
        noise({ dur: 0.045, gain: 0.16, delay: i * 0.075 + Math.random() * 0.02, from: 2600 + Math.random() * 1500, type: 'highpass', q: 0.6 });
        tone({ freq: 300 + Math.random() * 240, type: 'square', dur: 0.035, gain: 0.05, delay: i * 0.075 });
      }
    },
    hop: function (data) {
      var step = (data && data.step) || 0;
      tone({ freq: SCALE[Math.min(step, SCALE.length - 1)], type: 'triangle', dur: 0.1, gain: 0.17 });
    },
    takeoff: function () {
      tone({ freq: 300, to: 940, type: 'triangle', dur: 0.5, gain: 0.17 });
      noise({ dur: 0.55, gain: 0.1, from: 500, to: 3600, q: 1.4 });
    },
    jump: function () {
      tone({ freq: 392, to: 784, type: 'triangle', dur: 0.16, gain: 0.17 });
      tone({ freq: 784, to: 1175, type: 'sine', dur: 0.2, gain: 0.16, delay: 0.13 });
    },
    fly: function () {
      noise({ dur: 1.0, gain: 0.15, from: 380, to: 4200, q: 1.6 });
      tone({ freq: 392, to: 1318, type: 'sine', dur: 0.95, gain: 0.11 });
      [1318.5, 1568, 2093].forEach(function (fr, i) {
        tone({ freq: fr, type: 'sine', dur: 0.16, gain: 0.1, delay: 0.82 + i * 0.07 });
      });
    },
    capture: function () {
      tone({ freq: 190, to: 62, type: 'square', dur: 0.24, gain: 0.16 });
      noise({ dur: 0.14, gain: 0.2, from: 900, type: 'lowpass', q: 0.7 });
      tone({ freq: 980, to: 240, type: 'sine', dur: 0.46, gain: 0.12, delay: 0.09 });
    },
    star: function () {
      [1046.5, 1318.5, 1568, 2093].forEach(function (fr, i) {
        tone({ freq: fr, type: 'sine', dur: 0.2, gain: 0.13, delay: i * 0.075 });
      });
    },
    finish: function () {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (fr, i) {
        tone({ freq: fr, type: 'triangle', dur: 0.2, gain: 0.17, delay: i * 0.11 });
      });
      [1046.5, 1318.5, 1568].forEach(function (fr) {
        tone({ freq: fr, type: 'sine', dur: 0.6, gain: 0.1, delay: 0.46 });
      });
    },
    bounce: function () {
      tone({ freq: 520, to: 250, type: 'sine', dur: 0.22, gain: 0.16 });
      tone({ freq: 250, to: 420, type: 'sine', dur: 0.18, gain: 0.14, delay: 0.2 });
    },
    turn: function () {
      tone({ freq: 783.99, type: 'sine', dur: 0.12, gain: 0.1 });
      tone({ freq: 1046.5, type: 'sine', dur: 0.18, gain: 0.1, delay: 0.1 });
    },
    six: function () {
      [880, 1174.66, 1568].forEach(function (fr, i) {
        tone({ freq: fr, type: 'triangle', dur: 0.14, gain: 0.13, delay: i * 0.06 });
      });
    },
    nope: function () {
      tone({ freq: 330, to: 220, type: 'triangle', dur: 0.22, gain: 0.12 });
      tone({ freq: 247, to: 196, type: 'triangle', dur: 0.26, gain: 0.1, delay: 0.18 });
    },
    threeSix: function () {
      [440, 392, 349.23, 311.13].forEach(function (fr, i) {
        tone({ freq: fr, to: fr * 0.94, type: 'triangle', dur: 0.24, gain: 0.13, delay: i * 0.17 });
      });
    },
    win: function () {
      var notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
      var times = [0, 0.14, 0.28, 0.42, 0.62, 0.76, 0.9];
      notes.forEach(function (fr, i) {
        tone({ freq: fr, type: 'triangle', dur: i === notes.length - 1 ? 0.7 : 0.18, gain: 0.18, delay: times[i] });
      });
      [523.25, 659.25, 783.99, 1046.5].forEach(function (fr) {
        tone({ freq: fr, type: 'sine', dur: 1.1, gain: 0.09, delay: 1.05 });
      });
    }
  };

  window.FXQSound = {
    unlock: unlock,
    play: function (name, data) {
      var fn = SOUNDS[name];
      if (fn && ctx && !muted) fn(data);
    },
    setMuted: function (m) {
      muted = !!m;
      if (master) master.gain.value = muted ? 0 : VOLUME;
    },
    isMuted: function () {
      return muted;
    }
  };
})();
