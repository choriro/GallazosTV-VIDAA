(function (global) {
    'use strict';

    var TrackInspector = global.Gallazos.TrackInspector;

    function createPlayerController() {
        var engine = global.Gallazos.createVidaaEngine ? global.Gallazos.createVidaaEngine() : global.Gallazos.createAvPlayEngine();
        var listeners = [];
        var isLiveMode = false;

        var scrubTimer = null;
        var scrubTargetMs = null;
        var scrubCount = 0;
        var lastScrubAt = 0;
        var seekGuardUntil = 0;

        var state = {
            isPlaying: false,
            isBuffering: false,
            isScrubbing: false,
            scrubTargetMs: 0,
            scrubOriginMs: 0,
            statusText: 'Selecciona un canal',
            errorText: null,
            currentPositionMs: 0,
            durationMs: 0,
            audioTracks: [],
            subtitleTracks: [],
            subtitlesDisabled: false,
            nearEndForNextEpisode: false,
            aspectMode: 'FIT',
            subtitleText: ''
        };

        function notify() {
            for (var i = 0; i < listeners.length; i++) {
                listeners[i](state);
            }
        }

        engine.setCallbacks({
            onBuffering: function (b) {
                state.isBuffering = b;
                if (b) state.statusText = 'Cargando…';
                else state.statusText = state.isPlaying ? 'Reproduciendo' : 'En pausa';
                notify();
            },
            onFallback: function (label) {
                state.statusText = label || 'Probando flujo alternativo (HLS)…';
                state.errorText = null;
                notify();
            },
            onReady: function (durMs) {
                state.isPlaying = true;
                state.isBuffering = false;
                state.statusText = 'Reproduciendo';
                state.durationMs = durMs || 0;
                state.errorText = null;
                notify();
            },
            onTimeUpdate: function (posMs) {
                if (!state.isScrubbing && Date.now() >= seekGuardUntil) {
                    state.currentPositionMs = posMs || 0;
                }
                if (state.durationMs > 0) {
                    state.nearEndForNextEpisode = (state.durationMs - state.currentPositionMs) <= 25000;
                }
                if (engine.hasExternalSrt && engine.hasExternalSrt()) {
                    var extCue = engine.getExternalCueAt(state.currentPositionMs);
                    if (extCue !== state.subtitleText) {
                        state.subtitleText = extCue;
                    }
                }
                notify();
            },
            onEnded: function () {
                state.isPlaying = false;
                state.statusText = 'Reproducción terminada';
                state.nearEndForNextEpisode = true;
                notify();
            },
            onError: function (msg) {
                state.isPlaying = false;
                state.isBuffering = false;
                state.statusText = 'Sin señal';
                state.errorText = msg || 'Error de reproducción';
                notify();
            },
            onSubtitleText: function (txt) {
                state.subtitleText = txt || '';
                notify();
            },
            onSubtitleNotice: function (msg) {
                state.statusText = msg || '';
                notify();
            },
            onTracksChanged: function (totalTracks, aIdx, sIdx, subDisabled, probedTracks) {
                var parsed = TrackInspector.extractFromAvPlay(totalTracks, aIdx, sIdx, subDisabled, probedTracks);
                state.audioTracks = parsed.audioTracks;
                state.subtitleTracks = parsed.subtitleTracks;
                notify();
            }
        });

        return {
            state: state,
            subscribe: function (fn) { listeners.push(fn); },
            setDisplayRect: function (x, y, w, h) { engine.setDisplayRect(x, y, w, h); },
            playUrl: function (url, opts) {
                isLiveMode = !!(opts && opts.isLive);
                state.isBuffering = true;
                state.errorText = null;
                state.currentPositionMs = (opts && opts.startPositionMs) || 0;
                state.durationMs = 0;
                state.nearEndForNextEpisode = false;
                state.subtitleText = '';
                notify();
                engine.openAndPlay(url, opts);
            },
            togglePlayPause: function () {
                if (isLiveMode) return;
                if (state.isPlaying) {
                    engine.pause();
                    state.isPlaying = false;
                } else {
                    engine.play();
                    state.isPlaying = true;
                }
                notify();
            },
            seekBy: function (deltaMs) {
                var now = Date.now();
                if (now - lastScrubAt < 60) {
                    return;
                }
                if (now - lastScrubAt < 650) {
                    scrubCount++;
                } else {
                    scrubCount = 1;
                }
                lastScrubAt = now;

                var sign = deltaMs < 0 ? -1 : 1;
                var mag = 10000;
                if (scrubCount >= 46) mag = 45000;
                else if (scrubCount >= 26) mag = 25000;
                else if (scrubCount >= 11) mag = 15000;

                var base = (state.isScrubbing && scrubTargetMs !== null) ? scrubTargetMs : state.currentPositionMs;
                if (!state.isScrubbing) {
                    state.scrubOriginMs = state.currentPositionMs || 0;
                }
                var target = Math.max(0, base + sign * mag);
                if (state.durationMs > 0) target = Math.min(state.durationMs, target);

                scrubTargetMs = target;
                state.isScrubbing = true;
                state.scrubTargetMs = target;
                state.currentPositionMs = target;
                state.statusText = (sign > 0 ? '⏩ ' : '⏪ ') + global.Gallazos.TimeAndEpgUtils.formatPlaybackTime(target);
                notify();

                if (scrubTimer) clearTimeout(scrubTimer);
                scrubTimer = setTimeout(function () {
                    scrubTimer = null;
                    var finalMs = scrubTargetMs;
                    scrubTargetMs = null;
                    scrubCount = 0;
                    state.isScrubbing = false;
                    state.scrubOriginMs = 0;
                    if (finalMs !== null) {
                        seekGuardUntil = Date.now() + 1500;
                        engine.seekTo(finalMs);
                        state.currentPositionMs = finalMs;
                        state.statusText = state.isPlaying ? 'Reproduciendo' : 'En pausa';
                    }
                    notify();
                }, 600);
            },
            commitScrubNow: function () {
                if (!state.isScrubbing || scrubTargetMs === null) return;
                if (scrubTimer) { clearTimeout(scrubTimer); scrubTimer = null; }
                var finalMs = scrubTargetMs;
                scrubTargetMs = null;
                scrubCount = 0;
                state.isScrubbing = false;
                state.scrubOriginMs = 0;
                seekGuardUntil = Date.now() + 1500;
                engine.seekTo(finalMs);
                state.currentPositionMs = finalMs;
                state.statusText = state.isPlaying ? 'Reproduciendo' : 'En pausa';
                notify();
            },
            seekTo: function (ms) {
                if (scrubTimer) { clearTimeout(scrubTimer); scrubTimer = null; }
                scrubTargetMs = null;
                scrubCount = 0;
                state.isScrubbing = false;
                state.scrubOriginMs = 0;
                seekGuardUntil = Date.now() + 1500;
                engine.seekTo(ms);
                state.currentPositionMs = ms;
                notify();
            },
            stop: function () {
                if (scrubTimer) { clearTimeout(scrubTimer); scrubTimer = null; }
                scrubTargetMs = null;
                scrubCount = 0;
                state.isScrubbing = false;
                state.scrubOriginMs = 0;
                seekGuardUntil = 0;
                engine.stop();
                state.isPlaying = false;
                state.isBuffering = false;
                state.subtitleText = '';
                notify();
            },
            selectAudioTrack: function (trackIndex) {
                engine.selectAudioTrack(trackIndex);
                state.audioTracks.forEach(function (t) { t.isSelected = (t.trackIndex === trackIndex); });
                notify();
            },
            refreshTracks: function () {
                if (engine.refreshTracks) engine.refreshTracks();
            },
            selectSubtitleTrack: function (trackIndex) {
                state.subtitlesDisabled = false;
                engine.selectSubtitleTrack(trackIndex);
                notify();
            },
            disableSubtitles: function () {
                state.subtitlesDisabled = true;
                engine.disableSubtitles();
                state.subtitleTracks.forEach(function (t) { t.isSelected = false; });
                notify();
            },
            loadExternalSrt: function (srtText) {
                state.subtitlesDisabled = false;
                engine.setExternalSrt(srtText);
                notify();
            },
            setAspectMode: function (mode) {
                state.aspectMode = mode;
                engine.setAspectMode(mode);
                notify();
            }
        };
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.createPlayerController = createPlayerController;
})(typeof window !== 'undefined' ? window : globalThis);
