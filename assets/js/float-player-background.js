(function () {
  'use strict';

  var extensionId = 'hlanmpjdcmjffadncpnfcglhajpkdcmo';
  var channel = 'levia-blog-audio-v1';
  if (!['https://l3via.cc.cd', 'https://blog-go3.pages.dev'].includes(location.origin)) return;

  function send(command, value) {
    return window.chrome.runtime.sendMessage(extensionId, { channel: channel, command: command, value: value });
  }

  window.connectBlogBackgroundAudio = async function () {
    if (!window.chrome || !window.chrome.runtime || !window.chrome.runtime.sendMessage) return null;
    try {
      var reply = await send('state');
      if (!reply || reply.error) return null;
      return reply;
    } catch (error) {
      return null;
    }
  };

  // Media Chrome uses the same controls with an element implementing the media API.
  window.createBlogBackgroundAudio = function (initial, getQueue, onTrack) {
    var audio = document.createElement('span');
    audio.id = 'fpAudio';
    audio.slot = 'media';
    audio.hidden = true;
    var idle = { paused: true, ended: false, duration: null, time: 0, volume: 1, muted: false, readyState: 0, error: 0 };
    var state = initial.state || idle;
    var timer = 0;
    var watching = false;
    var pending = 0;
    var controlRevision = 0;
    var watchRun = 0;

    function emit(type) { audio.dispatchEvent(new Event(type)); }
    function update(next) {
      var before = state;
      if (next && before.instance === next.instance && before.serial >= next.serial) return;
      state = next || idle;
      var trackChanged = before.track?.id !== state.track?.id || before.track?.url !== state.track?.url;
      if (trackChanged) {
        if (state.track) audio.src = state.track.url;
        onTrack(state.track);
      }
      if (trackChanged || state.duration !== before.duration) emit('durationchange');
      if (state.muted !== before.muted || state.volume !== before.volume) emit('volumechange');
      if (state.paused !== before.paused) emit(state.paused ? 'pause' : 'play');
      if (!state.paused && (before.paused || state.readyState >= 3 && before.readyState < 3)) emit('playing');
      if (state.error && (state.error !== before.error || trackChanged)) emit('error');
      emit('timeupdate');
    }

    async function command(name, value) {
      var revision = name === 'state' ? controlRevision : ++controlRevision;
      pending++;
      try {
        var response = await send(name, value);
        if (!response) throw new Error('Background audio unavailable');
        if (revision === controlRevision && 'state' in response) update(response.state);
        if (response.error) throw new Error(response.error);
      } finally {
        pending--;
      }
    }

    async function poll(run) {
      if (run !== watchRun || !watching || document.hidden) return;
      if (!pending) {
        try { await command('state'); } catch (error) { /* Try again while the controls are visible. */ }
      }
      if (run === watchRun && watching && !document.hidden) timer = setTimeout(function () { poll(run); }, 450);
    }

    audio.watch = function (enabled) {
      watching = enabled;
      clearTimeout(timer);
      watchRun++;
      if (enabled) poll(watchRun);
    };
    document.addEventListener('visibilitychange', function () { audio.watch(watching); });
    window.addEventListener('pageshow', function (event) {
      if (event.persisted) command('state').catch(function () {});
    });

    function sendControl(name, value) { command(name, value).catch(function () {}); }
    function timeRanges() {
      return { length: state.duration ? 1 : 0, start: function () { return 0; }, end: function () { return state.duration; } };
    }
    Object.defineProperties(audio, {
      src: { get: function () { return audio.getAttribute('src') || ''; }, set: function (value) { audio.setAttribute('src', value); } },
      currentSrc: { get: function () { return state.track?.url || ''; } },
      paused: { get: function () { return state.paused; } },
      ended: { get: function () { return state.ended; } },
      duration: { get: function () { return state.duration ?? NaN; } },
      currentTime: { get: function () { return state.time; }, set: function (value) { sendControl('seek', value); } },
      volume: { get: function () { return state.volume; }, set: function (value) { sendControl('volume', value); } },
      muted: { get: function () { return state.muted; }, set: function (value) { sendControl('mute', value); } },
      error: { get: function () { return state.error ? { code: state.error } : null; } },
      readyState: { get: function () { return state.readyState; } },
      playbackRate: { value: 1 },
      seekable: { get: timeRanges }
    });
    audio.load = function () {};
    audio.play = function () { return command('play', getQueue()); };
    audio.pause = function () { sendControl('pause'); };
    if (state.track) audio.src = state.track.url;
    return audio;
  };
})();
