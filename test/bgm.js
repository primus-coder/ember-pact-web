// 배경 음악을 브라우저가 직접 튼다 (Sound.gd 가 JavaScriptBridge 로 부름).
// Godot 웹은 곡을 처음 틀 때 전체(60~87초)를 한 번에 풀어 화면이 0.5초(폰은 더 길게) 멈추고 곡마다 30MB 를 쓴다.
// 여기서는 <audio> 가 조금씩 받아 풀고, 크기 · 교차는 WebAudio 로 한다(아이폰은 audio.volume 을 못 바꿔서).
(function () {
  let ctx = null, master = null, now = null, volume = 1, unlocked = false;
  const ext = new Audio().canPlayType('audio/ogg; codecs=vorbis') ? 'ogg' : 'mp3';

  function ready() {
    if (ctx) return true;
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return false;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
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
    setTimeout(function () {
      track.el.pause();
      track.el.removeAttribute('src');
      track.el.load();
      track.src.disconnect();
      track.gain.disconnect();
    }, sec * 1000 + 100);
  }
  function wake() {   // 브라우저는 누르기 전에는 소리를 막는다
    unlocked = true;
    if (!ctx || document.hidden) return;
    if (ctx.state !== 'running') ctx.resume().catch(function () {});
    if (now && now.el.paused) now.el.play().catch(function () {});
  }

  window.EmberBgm = {
    play: function (id, sec) {
      if (!ready() || (now && now.id === id)) return;
      if (now) stop(now, sec);
      const el = new Audio('bgm/' + id + '.' + ext);
      el.loop = true;
      const track = { id: id, el: el, src: ctx.createMediaElementSource(el), gain: ctx.createGain() };
      track.gain.gain.value = 0;
      track.src.connect(track.gain);
      track.gain.connect(master);
      ramp(track.gain.gain, 1, sec);
      now = track;
      if (unlocked) wake();
    },
    volume: function (v) {
      volume = v;
      if (master) master.gain.value = v;
    },
    state: function () {
      return now ? { id: now.id, paused: now.el.paused, t: now.el.currentTime, ctx: ctx.state, ext: ext } : null;
    }
  };
  ['pointerup', 'touchend', 'keydown'].forEach(function (e) {
    window.addEventListener(e, wake, { capture: true, passive: true });
  });
  document.addEventListener('visibilitychange', function () {
    if (!now) return;
    if (document.hidden) now.el.pause();
    else if (unlocked) wake();
  });
})();
