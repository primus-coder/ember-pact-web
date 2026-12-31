// 배경 음악을 브라우저가 직접 튼다 (Sound.gd 가 JavaScriptBridge 로 부름).
// Godot 웹은 곡을 처음 틀 때 전체(60~87초)를 그 자리에서 풀어 화면이 멈춘다. 여기서는 브라우저가 뒤에서 푼다.
// 2026-12-26 사용자 '애플뮤직 같은 노래가 꺼져서 안 나와': <audio> 태그는 폰이 '음악 앱'으로 보고 다른 앱의 음악을 끈다
// → 태그를 쓰지 않고 WebAudio 로만 틀고, 아이폰에는 '다른 소리와 섞기(ambient)'라고 알린다. 엔진의 효과음도 같은 규칙을 따른다.
(function () {
  try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) { /* 없는 브라우저 */ }
  const RATE = 32000;   // 푼 곡의 크기를 줄인다 (44.1kHz 스테레오 30MB → 22MB). 지금 곡 하나만 들고 있는다
  const ext = new Audio().canPlayType('audio/ogg; codecs=vorbis') ? 'ogg' : 'mp3';
  let ctx = null, master = null, duck = null, now = null, want = null, volume = 1, unlocked = false, turn = 0;

  function ready() {
    if (ctx) return true;
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return false;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = volume;
    duck = ctx.createGain();   // 큰 효과음이 날 때 잠깐 낮추는 손잡이
    master.connect(duck);
    duck.connect(ctx.destination);
    return true;
  }
  function ramp(gain, to, sec) {
    const t = ctx.currentTime;
    gain.cancelScheduledValues(t);
    gain.setValueAtTime(gain.value, t);
    gain.linearRampToValueAtTime(to, t + sec);
  }
  function stop(track, sec) {
    ramp(track.gain.gain, 0, sec);
    track.src.onended = function () {
      track.src.buffer = null;
      track.src.disconnect();
      track.gain.disconnect();
    };
    track.src.stop(ctx.currentTime + sec + 0.05);
  }
  function decode(data) {
    const O = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    let c = ctx;
    try { c = new O(2, 1, RATE); } catch (e) { /* 이 빠르기를 못 쓰면 그대로 */ }
    return new Promise(function (ok, no) {
      const p = c.decodeAudioData(data, ok, no);   // 옛 사파리는 약속을 돌려주지 않는다
      if (p && p.catch) p.catch(no);
    });
  }
  // 받을 곡이 있고, 소리가 켜져 있고, 한 번이라도 눌렀을 때만 받아서 튼다 (음악을 꺼 두면 아무것도 받지 않음)
  function load() {
    if (!want || !unlocked || volume <= 0 || document.hidden || (now && now.id === want.id && now.rate === want.rate) || want.busy || !ready()) return;
    const w = want, my = ++turn;
    w.busy = true;
    fetch('bgm/' + w.id + '.' + ext).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.arrayBuffer();
    }).then(function (d) { return my === turn ? decode(d) : null; }).then(function (buf) {
      w.busy = false;
      if (!buf || my !== turn || want !== w || volume <= 0) return;
      if (now) stop(now, w.sec);
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = w.rate;   // 계층마다 다른 빠르기 (Sound.bgm_pitch_for)
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(master);
      src.start();
      ramp(gain.gain, 1, w.sec);
      now = { id: w.id, rate: w.rate, src: src, gain: gain };
    }).catch(function () { w.busy = false; });   // 다음 누르기나 다음 곡 때 다시
  }
  function wake() {   // 브라우저는 누르기 전에는 소리를 막는다
    unlocked = true;
    if (document.hidden) return;
    if (volume > 0 && ready() && ctx.state !== 'running') ctx.resume().catch(function () {});
    load();
  }

  window.EmberBgm = {
    play: function (id, sec, rate) {
      rate = rate || 1;
      if (want && want.id === id && want.rate === rate) return;
      want = { id: id, sec: sec, rate: rate, busy: false };
      if (now && now.id === id && now.rate === rate) turn++;   // 받던 곡은 버리고 지금 곡을 이어 간다
      load();
    },
    duck: function (to, down, hold, up) {   // 음악을 to 배로 낮췄다가 되돌린다
      if (!ctx || !now) return;
      const t = ctx.currentTime, g = duck.gain, v = g.value;
      g.cancelScheduledValues(t);
      g.setValueAtTime(v, t);
      g.linearRampToValueAtTime(to, t + down);
      g.setValueAtTime(to, t + down + hold);
      g.linearRampToValueAtTime(1, t + down + hold + up);
    },
    volume: function (v) {
      volume = v;
      if (master) master.gain.value = v;
      if (v <= 0) {   // 음악 끔: 곡을 내려놓고 쉰다
        turn++;
        if (want) want.busy = false;
        if (now) { stop(now, 0); now = null; }
        if (ctx) ctx.suspend().catch(function () {});
      } else if (unlocked) wake();
    },
    state: function () {
      return { id: now && now.id, want: want && want.id, rate: now && now.rate, duck: duck && duck.gain.value, ctx: ctx && ctx.state, ext: ext, sec: now ? now.src.buffer.duration : 0, volume: volume };
    }
  };
  ['pointerup', 'touchend', 'keydown'].forEach(function (e) {
    window.addEventListener(e, wake, { capture: true, passive: true });
  });
  document.addEventListener('visibilitychange', function () {
    if (!ctx) return;
    if (document.hidden) ctx.suspend().catch(function () {});
    else if (unlocked) wake();
  });
})();
