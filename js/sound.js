/*
 * 声音：音效 + 背景音乐，全部用 WebAudio 现场合成，不需要任何音频文件。
 * 浏览器要求先有用户操作才能出声，所以在第一次点击时调用 unlock()。
 * 音效和背景音乐各有一条总线，可以分别开关。
 */
(function () {
  'use strict';

  var ctx = null;
  var sfxBus = null; // 音效总线
  var musicBus = null; // 背景音乐音量
  var musicDuck = null; // 背景音乐闪避：遇到大音效时临时压低
  var muted = false; // 音效开关
  var VOLUME = 0.55;
  var MUSIC_VOLUME = 0.3;

  function ensure() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch (e) {
      return null;
    }
    var comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);

    sfxBus = ctx.createGain();
    sfxBus.gain.value = muted ? 0 : VOLUME;
    sfxBus.connect(comp);

    musicBus = ctx.createGain();
    musicBus.gain.value = MUSIC_VOLUME;
    var soften = ctx.createBiquadFilter(); // 削掉一点高频，听起来更柔和
    soften.type = 'lowpass';
    soften.frequency.value = 5200;
    musicDuck = ctx.createGain();
    musicBus.connect(soften);
    soften.connect(musicDuck);
    musicDuck.connect(comp);
    return ctx;
  }

  function unlock() {
    var c = ensure();
    if (c && c.state === 'suspended') {
      var p = c.resume();
      if (p && p.catch) p.catch(function () {});
    }
  }

  // ---------------------------------------------------------------- 发声单元

  // 一个带包络的音：{ freq, to, type, dur, gain, attack }
  function tone(c, dest, t0, o) {
    var osc = c.createOscillator();
    var g = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.freq, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain || 0.18, t0 + (o.attack || 0.012));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(t0);
    osc.stop(t0 + o.dur + 0.05);
  }

  // 一段滤波噪声：{ dur, gain, from, to, q, type }
  function noise(c, dest, t0, o) {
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
    g.connect(dest);
    src.start(t0);
    src.stop(t0 + o.dur + 0.05);
  }

  // ---------------------------------------------------------------- 音效

  // 五声音阶，走一步升一个音
  var SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];

  var SOUNDS = {
    click: function (c, out, t) {
      tone(c, out, t, { freq: 620, to: 900, type: 'triangle', dur: 0.07, gain: 0.12 });
    },
    roll: function (c, out, t) {
      for (var i = 0; i < 7; i++) {
        noise(c, out, t + i * 0.075 + Math.random() * 0.02, { dur: 0.045, gain: 0.16, from: 2600 + Math.random() * 1500, type: 'highpass', q: 0.6 });
        tone(c, out, t + i * 0.075, { freq: 300 + Math.random() * 240, type: 'square', dur: 0.035, gain: 0.05 });
      }
    },
    hop: function (c, out, t, data) {
      var step = (data && data.step) || 0;
      tone(c, out, t, { freq: SCALE[Math.min(step, SCALE.length - 1)], type: 'triangle', dur: 0.1, gain: 0.17 });
    },
    takeoff: function (c, out, t) {
      tone(c, out, t, { freq: 300, to: 940, type: 'triangle', dur: 0.5, gain: 0.17 });
      noise(c, out, t, { dur: 0.55, gain: 0.1, from: 500, to: 3600, q: 1.4 });
    },
    jump: function (c, out, t) {
      tone(c, out, t, { freq: 392, to: 784, type: 'triangle', dur: 0.16, gain: 0.17 });
      tone(c, out, t + 0.13, { freq: 784, to: 1175, type: 'sine', dur: 0.2, gain: 0.16 });
    },
    fly: function (c, out, t) {
      noise(c, out, t, { dur: 1.0, gain: 0.15, from: 380, to: 4200, q: 1.6 });
      tone(c, out, t, { freq: 392, to: 1318, type: 'sine', dur: 0.95, gain: 0.11 });
      [1318.5, 1568, 2093].forEach(function (fr, i) {
        tone(c, out, t + 0.82 + i * 0.07, { freq: fr, type: 'sine', dur: 0.16, gain: 0.1 });
      });
    },
    capture: function (c, out, t) {
      tone(c, out, t, { freq: 190, to: 62, type: 'square', dur: 0.24, gain: 0.16 });
      noise(c, out, t, { dur: 0.14, gain: 0.2, from: 900, type: 'lowpass', q: 0.7 });
      tone(c, out, t + 0.09, { freq: 980, to: 240, type: 'sine', dur: 0.46, gain: 0.12 });
    },
    star: function (c, out, t) {
      [1046.5, 1318.5, 1568, 2093].forEach(function (fr, i) {
        tone(c, out, t + i * 0.075, { freq: fr, type: 'sine', dur: 0.2, gain: 0.13 });
      });
    },
    finish: function (c, out, t) {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (fr, i) {
        tone(c, out, t + i * 0.11, { freq: fr, type: 'triangle', dur: 0.2, gain: 0.17 });
      });
      [1046.5, 1318.5, 1568].forEach(function (fr) {
        tone(c, out, t + 0.46, { freq: fr, type: 'sine', dur: 0.6, gain: 0.1 });
      });
    },
    bounce: function (c, out, t) {
      tone(c, out, t, { freq: 520, to: 250, type: 'sine', dur: 0.22, gain: 0.16 });
      tone(c, out, t + 0.2, { freq: 250, to: 420, type: 'sine', dur: 0.18, gain: 0.14 });
    },
    turn: function (c, out, t) {
      tone(c, out, t, { freq: 783.99, type: 'sine', dur: 0.12, gain: 0.1 });
      tone(c, out, t + 0.1, { freq: 1046.5, type: 'sine', dur: 0.18, gain: 0.1 });
    },
    six: function (c, out, t) {
      [880, 1174.66, 1568].forEach(function (fr, i) {
        tone(c, out, t + i * 0.06, { freq: fr, type: 'triangle', dur: 0.14, gain: 0.13 });
      });
    },
    nope: function (c, out, t) {
      tone(c, out, t, { freq: 330, to: 220, type: 'triangle', dur: 0.22, gain: 0.12 });
      tone(c, out, t + 0.18, { freq: 247, to: 196, type: 'triangle', dur: 0.26, gain: 0.1 });
    },
    threeSix: function (c, out, t) {
      [440, 392, 349.23, 311.13].forEach(function (fr, i) {
        tone(c, out, t + i * 0.17, { freq: fr, to: fr * 0.94, type: 'triangle', dur: 0.24, gain: 0.13 });
      });
    },
    win: function (c, out, t) {
      var notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
      var times = [0, 0.14, 0.28, 0.42, 0.62, 0.76, 0.9];
      notes.forEach(function (fr, i) {
        tone(c, out, t + times[i], { freq: fr, type: 'triangle', dur: i === notes.length - 1 ? 0.7 : 0.18, gain: 0.18 });
      });
      [523.25, 659.25, 783.99, 1046.5].forEach(function (fr) {
        tone(c, out, t + 1.05, { freq: fr, type: 'sine', dur: 1.1, gain: 0.09 });
      });
    }
  };

  // 这些音效比较响，播放时把背景音乐临时压低：[压到多少, 压多久（秒）]
  var DUCK = {
    takeoff: [0.55, 0.45],
    jump: [0.6, 0.3],
    fly: [0.5, 0.9],
    capture: [0.3, 0.6],
    star: [0.45, 0.5],
    finish: [0.25, 1.0],
    threeSix: [0.45, 0.7]
  };

  function play(name, data) {
    var fn = SOUNDS[name];
    if (!fn || !ctx || muted) return;
    fn(ctx, sfxBus, ctx.currentTime, data);
    if (DUCK[name]) duckMusic(DUCK[name][0], DUCK[name][1]);
  }

  // ---------------------------------------------------------------- 背景音乐
  // 一段 16 小节的循环小曲（C 大调，120 拍/分）：八音盒旋律 + 弹跳的贝斯 + 反拍和弦 + 轻打击。
  // 提前一点点把音符排进时间线，计时器不准也不会走调。

  var BPM = 120;
  var STEP = 60 / BPM / 2; // 一个八分音符
  var SWING = STEP * 0.16; // 反拍稍微拖后，听起来更有弹性

  var CHORDS = {
    C: { pluck: [64, 67, 72], bass: [48, 43] },
    F: { pluck: [65, 69, 72], bass: [41, 48] },
    G: { pluck: [62, 67, 71], bass: [43, 50] },
    Am: { pluck: [64, 69, 72], bass: [45, 52] }
  };

  // 每小节 8 个八分音符；数字是 MIDI 音高，0 表示休止。chord 是前半小节 / 后半小节的和弦。
  var SONG = [
    { chord: ['C', 'C'], lead: [76, 0, 79, 0, 84, 0, 79, 76] },
    { chord: ['C', 'C'], lead: [74, 76, 79, 0, 76, 0, 0, 0] },
    { chord: ['F', 'F'], lead: [81, 0, 77, 0, 81, 0, 84, 81] },
    { chord: ['G', 'G'], lead: [79, 0, 83, 0, 86, 0, 83, 79] },
    { chord: ['C', 'C'], lead: [76, 0, 79, 0, 84, 0, 88, 86] },
    { chord: ['Am', 'Am'], lead: [84, 0, 81, 0, 76, 0, 81, 84] },
    { chord: ['F', 'G'], lead: [81, 0, 77, 0, 79, 0, 83, 0] },
    { chord: ['C', 'C'], lead: [84, 0, 0, 0, 79, 0, 84, 0] },
    { chord: ['F', 'F'], lead: [77, 0, 81, 0, 84, 0, 81, 77] },
    { chord: ['F', 'F'], lead: [81, 0, 84, 0, 89, 0, 84, 81] },
    { chord: ['C', 'C'], lead: [79, 0, 76, 0, 72, 0, 76, 79] },
    { chord: ['C', 'C'], lead: [84, 0, 79, 0, 76, 0, 0, 0] },
    { chord: ['G', 'G'], lead: [74, 0, 79, 0, 83, 0, 86, 83] },
    { chord: ['G', 'G'], lead: [79, 0, 83, 0, 86, 0, 91, 0] },
    { chord: ['F', 'G'], lead: [89, 0, 84, 0, 83, 0, 79, 0] },
    { chord: ['C', 'C'], lead: [84, 0, 79, 0, 84, 0, 0, 0] }
  ];
  var TOTAL_STEPS = SONG.length * 8;

  function midi(n) {
    return 440 * Math.pow(2, (n - 69) / 12);
  }

  function leadNote(t, n) {
    var fr = midi(n);
    tone(ctx, musicBus, t, { freq: fr, type: 'sine', dur: 0.42, gain: 0.22, attack: 0.004 });
    tone(ctx, musicBus, t, { freq: fr * 2, type: 'sine', dur: 0.24, gain: 0.06, attack: 0.004 });
    tone(ctx, musicBus, t, { freq: fr * 3, type: 'triangle', dur: 0.1, gain: 0.02, attack: 0.002 });
  }

  function bassNote(t, n) {
    tone(ctx, musicBus, t, { freq: midi(n), type: 'triangle', dur: 0.26, gain: 0.22, attack: 0.006 });
  }

  function pluck(t, notes) {
    notes.forEach(function (n) {
      tone(ctx, musicBus, t, { freq: midi(n), type: 'triangle', dur: 0.13, gain: 0.06, attack: 0.004 });
    });
  }

  function kick(t) {
    tone(ctx, musicBus, t, { freq: 130, to: 46, type: 'sine', dur: 0.14, gain: 0.26, attack: 0.003 });
  }

  function snare(t) {
    noise(ctx, musicBus, t, { dur: 0.09, gain: 0.07, from: 1900, q: 0.8 });
  }

  function hat(t) {
    noise(ctx, musicBus, t, { dur: 0.03, gain: 0.028, from: 7500, type: 'highpass', q: 0.6 });
  }

  function scheduleStep(i, time) {
    var bar = SONG[Math.floor(i / 8)];
    var s = i % 8;
    var beat = Math.floor(s / 2);
    var off = s % 2 === 1;
    var t = time + (off ? SWING : 0);
    var chord = CHORDS[bar.chord[beat < 2 ? 0 : 1]];
    if (bar.lead[s]) leadNote(t, bar.lead[s]);
    if (off) {
      pluck(t, chord.pluck);
      hat(t);
    } else {
      bassNote(t, chord.bass[beat % 2]);
      if (beat % 2 === 0) kick(t);
      else snare(t);
    }
  }

  var music = { playing: false, timer: 0, step: 0, next: 0 };

  function musicTick() {
    if (!ctx || !music.playing) return;
    var now = ctx.currentTime;
    if (music.next < now - 0.05) music.next = now + 0.05; // 落后太多（比如页面被挂起过）就重新对齐
    while (music.next < now + 0.3) {
      scheduleStep(music.step, music.next);
      music.step = (music.step + 1) % TOTAL_STEPS;
      music.next += STEP;
    }
  }

  function musicStart() {
    if (music.playing || !ensure()) return;
    music.playing = true;
    music.step = 0;
    music.next = ctx.currentTime + 0.12;
    var now = ctx.currentTime;
    musicDuck.gain.cancelScheduledValues(now);
    musicDuck.gain.setTargetAtTime(1, now, 0.03);
    music.timer = setInterval(musicTick, 60);
    musicTick();
  }

  function musicStop() {
    if (!music.playing) return;
    music.playing = false;
    clearInterval(music.timer);
    music.timer = 0;
    var now = ctx.currentTime;
    musicDuck.gain.cancelScheduledValues(now);
    musicDuck.gain.setTargetAtTime(0, now, 0.12); // 淡出；已经排好的几个音会跟着一起消失
  }

  function duckMusic(depth, hold) {
    if (!music.playing) return;
    var now = ctx.currentTime;
    musicDuck.gain.cancelScheduledValues(now);
    musicDuck.gain.setTargetAtTime(depth, now, 0.02);
    musicDuck.gain.setTargetAtTime(1, now + hold, 0.25);
  }

  // 页面切到后台时停掉排程，回来再接着播
  document.addEventListener('visibilitychange', function () {
    if (!music.playing) return;
    if (document.hidden) {
      clearInterval(music.timer);
      music.timer = 0;
    } else if (!music.timer && ctx) {
      music.next = ctx.currentTime + 0.05;
      music.timer = setInterval(musicTick, 60);
    }
  });

  window.FXQSound = {
    unlock: unlock,
    play: play,
    setMuted: function (m) {
      muted = !!m;
      if (sfxBus) sfxBus.gain.value = muted ? 0 : VOLUME;
    },
    isMuted: function () {
      return muted;
    },
    musicStart: musicStart,
    musicStop: musicStop,
    isMusicPlaying: function () {
      return music.playing;
    },
    // 给自动化测试量音量用
    nodes: function () {
      return { ctx: ctx, sfxBus: sfxBus, musicBus: musicBus, musicDuck: musicDuck };
    }
  };
})();
