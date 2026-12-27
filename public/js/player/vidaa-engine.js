(function (global) {
    'use strict';

    function parseSrtTime(str) {
        var m = /(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/.exec(str);
        if (!m) return 0;
        return (parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10)) * 1000 + parseInt(m[4], 10);
    }

    function parseSrt(text) {
        if (!text) return [];
        var blocks = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split(/\n\s*\n/);
        var cues = [];
        for (var i = 0; i < blocks.length; i++) {
            var lines = blocks[i].trim().split('\n');
            if (lines.length < 2) continue;
            var timeIdx = lines[0].indexOf('-->') !== -1 ? 0 : 1;
            if (!lines[timeIdx] || lines[timeIdx].indexOf('-->') === -1) continue;
            var parts = lines[timeIdx].split('-->');
            var start = parseSrtTime(parts[0]);
            var end = parseSrtTime(parts[1]);
            var body = lines.slice(timeIdx + 1).join('\n').replace(/<[^>]+>/g, '');
            if (end > start && body) {
                cues.push({ start: start, end: end, text: body });
            }
        }
        return cues;
    }

    function createVidaaEngine() {
        var videoEl = null;
        var callbacks = {};
        var isLive = false;
        var currentUrl = '';
        var liveAttempts = [];
        var liveAttemptIdx = 0;
        var attemptWatchdog = null;
        var attemptRetryTimer = null;
        var externalCues = [];
        var subtitlesDisabled = false;
        var currentAudioIdx = -1;
        var currentSubIdx = -1;
        var currentProbedTracks = null;
        var openSessionId = 0;
        var lastRect = { x: 0, y: 0, w: 1920, h: 1080 };
        var aspectMode = 'FIT';
        var mpegtsPlayer = null;
        var hlsPlayer = null;
        var scriptLoadQueue = {};

        function ensureVideoEl() {
            if (!videoEl && typeof document !== 'undefined') {
                videoEl = document.getElementById('html5-fallback-video');
            }
            if (videoEl) {
                try {
                    videoEl.volume = 1.0;
                    videoEl.muted = false;
                } catch (e) {}
            }
            return videoEl;
        }

        function destroyMediaEngines() {
            if (mpegtsPlayer) {
                try { mpegtsPlayer.pause(); } catch (e) {}
                try { mpegtsPlayer.unload(); } catch (e) {}
                try { mpegtsPlayer.detachMediaElement(); } catch (e) {}
                try { mpegtsPlayer.destroy(); } catch (e) {}
                mpegtsPlayer = null;
            }
            if (hlsPlayer) {
                try { hlsPlayer.destroy(); } catch (e) {}
                hlsPlayer = null;
            }
        }

        function applyAspect(mode) {
            aspectMode = mode || 'FIT';
            var v = ensureVideoEl();
            if (!v) return;
            if (aspectMode === 'FILL') v.style.objectFit = 'fill';
            else if (aspectMode === 'ZOOM') v.style.objectFit = 'cover';
            else v.style.objectFit = 'contain';
        }

        function loadScriptOnce(src, cb) {
            if (typeof document === 'undefined') { cb(false); return; }
            if (scriptLoadQueue[src] === 'loaded') { cb(true); return; }
            if (Array.isArray(scriptLoadQueue[src])) {
                scriptLoadQueue[src].push(cb);
                return;
            }
            scriptLoadQueue[src] = [cb];
            var s = document.createElement('script');
            s.src = src;
            s.async = true;
            s.onload = function () {
                var list = scriptLoadQueue[src];
                scriptLoadQueue[src] = 'loaded';
                if (Array.isArray(list)) {
                    for (var i = 0; i < list.length; i++) list[i](true);
                }
            };
            s.onerror = function () {
                var list = scriptLoadQueue[src];
                delete scriptLoadQueue[src];
                if (Array.isArray(list)) {
                    for (var i = 0; i < list.length; i++) list[i](false);
                }
            };
            document.head.appendChild(s);
        }

        function refreshTracks() {
            if (!callbacks.onTracksChanged) return;
            var pseudo = [];
            if (hlsPlayer && Array.isArray(hlsPlayer.audioTracks) && hlsPlayer.audioTracks.length > 0) {
                for (var hi = 0; hi < hlsPlayer.audioTracks.length; hi++) {
                    var ht = hlsPlayer.audioTracks[hi];
                    pseudo.push({
                        type: 'AUDIO',
                        index: hi,
                        extra_info: { language: ht.lang || '', name: ht.name || '' }
                    });
                }
                currentAudioIdx = hlsPlayer.audioTrack;
            }
            if (hlsPlayer && Array.isArray(hlsPlayer.subtitleTracks) && hlsPlayer.subtitleTracks.length > 0) {
                for (var si = 0; si < hlsPlayer.subtitleTracks.length; si++) {
                    var st = hlsPlayer.subtitleTracks[si];
                    pseudo.push({
                        type: 'TEXT',
                        index: si,
                        extra_info: { language: st.lang || '', name: st.name || '' }
                    });
                }
                currentSubIdx = hlsPlayer.subtitleTrack;
            }
            var v = ensureVideoEl();
            if (v && pseudo.length === 0) {
                if (v.audioTracks && v.audioTracks.length > 0) {
                    for (var ai = 0; ai < v.audioTracks.length; ai++) {
                        var at = v.audioTracks[ai];
                        if (at.enabled) currentAudioIdx = ai;
                        pseudo.push({
                            type: 'AUDIO',
                            index: ai,
                            extra_info: { language: at.language || '', name: at.label || '' }
                        });
                    }
                }
                if (v.textTracks && v.textTracks.length > 0) {
                    for (var ti = 0; ti < v.textTracks.length; ti++) {
                        var tt = v.textTracks[ti];
                        if (tt.mode === 'showing') currentSubIdx = ti;
                        pseudo.push({
                            type: 'TEXT',
                            index: ti,
                            extra_info: { language: tt.language || '', name: tt.label || '' }
                        });
                    }
                }
            }
            if (pseudo.length === 0 && currentProbedTracks) {
                if (currentAudioIdx < 0 && currentProbedTracks.audio.length > 0) currentAudioIdx = 0;
                for (var pai = 0; pai < currentProbedTracks.audio.length; pai++) {
                    pseudo.push({ type: 'AUDIO', index: pai, extra_info: {} });
                }
                for (var psi = 0; psi < currentProbedTracks.subtitles.length; psi++) {
                    pseudo.push({ type: 'TEXT', index: 100 + psi, extra_info: {} });
                }
            }
            callbacks.onTracksChanged(pseudo, currentAudioIdx, currentSubIdx, subtitlesDisabled, currentProbedTracks);
        }

        function classifyFriendlyError(rawErr) {
            var s = String(rawErr || '').toUpperCase();
            if (s.indexOf('MANIFEST') !== -1 || s.indexOf('CONTAINER') !== -1 ||
                s.indexOf('PARSE') !== -1 || s.indexOf('FORMAT') !== -1 ||
                s.indexOf('INVALID_URI') !== -1 || s.indexOf('NOT_SUPPORTED') !== -1) {
                return 'Canal sin señal activa en el servidor del proveedor. Prueba otra señal.';
            }
            if (s.indexOf('CONNECTION') !== -1 || s.indexOf('NETWORK') !== -1 ||
                s.indexOf('TIMEOUT') !== -1 || s.indexOf('HTTP') !== -1 ||
                s.indexOf('502') !== -1 || s.indexOf('404') !== -1 || s.indexOf('403') !== -1) {
                return 'El servidor del canal no respondió (caído o saturado). Prueba otra señal.';
            }
            return 'Canal sin señal activa en el servidor del proveedor. Prueba otra señal.';
        }

        function clearTimers() {
            if (attemptWatchdog) {
                clearTimeout(attemptWatchdog);
                attemptWatchdog = null;
            }
            if (attemptRetryTimer) {
                clearTimeout(attemptRetryTimer);
                attemptRetryTimer = null;
            }
        }

        function stopInternal(hideVideo) {
            clearTimers();
            destroyMediaEngines();
            var v = ensureVideoEl();
            if (v) {
                v.onloadedmetadata = null;
                v.onplaying = null;
                v.onwaiting = null;
                v.ontimeupdate = null;
                v.onended = null;
                v.onerror = null;
                try { v.pause(); } catch (e) {}
                try { v.removeAttribute('src'); } catch (e2) {}
                try { v.load(); } catch (e3) {}
                if (hideVideo !== false) {
                    v.style.display = 'none';
                }
            }
        }

        function startHtml5Attempt(url, startMs, attemptKind, sid, onAttemptFail) {
            var v = ensureVideoEl();
            if (!v || sid !== openSessionId) return;
            destroyMediaEngines();
            applyAspect(aspectMode);

            var failedOnce = false;
            var readyFired = false;
            function fail(errMsg) {
                if (sid !== openSessionId || failedOnce || readyFired) return;
                failedOnce = true;
                clearTimers();
                if (onAttemptFail && onAttemptFail(errMsg)) return;
                if (callbacks.onError) callbacks.onError(classifyFriendlyError(errMsg));
            }
            function safePlay(target) {
                try {
                    var pr = target && target.play ? target.play() : null;
                    if (pr && typeof pr.catch === 'function') {
                        pr.catch(function (err) {
                            if (err && err.name === 'NotAllowedError') {
                                // Autoplay policy fallback on browsers; keep video ready
                                return;
                            }
                        });
                    }
                } catch (e) {}
            }

            if (isLive) {
                clearTimers();
                attemptWatchdog = setTimeout(function () {
                    fail('TIMEOUT_LIVE_ATTEMPT');
                }, 8500);
            }

            v.style.display = (lastRect.w > 0 && lastRect.h > 0) ? 'block' : 'none';
            v.onloadedmetadata = function () {
                if (sid !== openSessionId) return;
                readyFired = true;
                clearTimers();
                if (!isLive && startMs > 0) {
                    try { v.currentTime = startMs / 1000; } catch (e) {}
                }
                safePlay(v);
                if (callbacks.onReady) callbacks.onReady((v.duration && isFinite(v.duration)) ? v.duration * 1000 : 0);
                refreshTracks();
            };
            v.onplaying = function () {
                if (sid !== openSessionId) return;
                readyFired = true;
                clearTimers();
                if (callbacks.onBuffering) callbacks.onBuffering(false);
            };
            v.onwaiting = function () {
                if (sid !== openSessionId) return;
                if (callbacks.onBuffering) callbacks.onBuffering(true);
            };
            v.ontimeupdate = function () {
                if (sid !== openSessionId) return;
                if (callbacks.onTimeUpdate) callbacks.onTimeUpdate((v.currentTime || 0) * 1000);
            };
            v.onended = function () {
                if (sid !== openSessionId) return;
                if (callbacks.onEnded) callbacks.onEnded();
            };
            v.onerror = function () {
                var code = (v.error && v.error.code) ? ('MEDIA_ERR_' + v.error.code) : 'NETWORK_ERROR_HTML5';
                fail(code);
            };

            var forceTs = attemptKind === 'PROGRESSIVE_TS' || (!attemptKind && /\.ts(\?|$)/i.test(url));
            var forceHls = attemptKind === 'HLS' || (!attemptKind && /\.m3u8(\?|$)/i.test(url));

            if (forceHls) {
                var startHls = function () {
                    if (sid !== openSessionId || failedOnce) return;
                    if (global.Hls && global.Hls.isSupported()) {
                        hlsPlayer = new global.Hls({
                            enableWorker: true,
                            lowLatencyMode: false,
                            backBufferLength: isLive ? 20 : 60,
                            maxBufferLength: isLive ? 18 : 30,
                            manifestLoadingTimeOut: 9000,
                            fragLoadingTimeOut: 12000
                        });
                        hlsPlayer.loadSource(url);
                        hlsPlayer.attachMedia(v);
                        hlsPlayer.on(global.Hls.Events.MANIFEST_PARSED, function () {
                            if (sid !== openSessionId) return;
                            safePlay(v);
                            refreshTracks();
                        });
                        hlsPlayer.on(global.Hls.Events.AUDIO_TRACKS_UPDATED, function () {
                            if (sid === openSessionId) refreshTracks();
                        });
                        hlsPlayer.on(global.Hls.Events.SUBTITLE_TRACKS_UPDATED, function () {
                            if (sid === openSessionId) refreshTracks();
                        });
                        hlsPlayer.on(global.Hls.Events.ERROR, function (_ev, data) {
                            if (data && data.fatal) {
                                fail(data.details || 'MANIFEST_ERROR');
                            }
                        });
                    } else if (v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl')) {
                        v.src = url;
                        safePlay(v);
                    } else {
                        fail('HLS_NOT_SUPPORTED');
                    }
                };
                if (global.Hls) startHls();
                else loadScriptOnce('https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js', startHls);
            } else if (forceTs) {
                var startMpegts = function () {
                    if (sid !== openSessionId || failedOnce) return;
                    if (global.mpegts && global.mpegts.isSupported()) {
                        mpegtsPlayer = global.mpegts.createPlayer({
                            type: 'mpegts',
                            isLive: isLive,
                            url: url
                        }, {
                            enableWorker: true,
                            enableStashBuffer: true,
                            stashInitialSize: 256 * 1024,
                            liveBufferLatencyChasing: false
                        });
                        mpegtsPlayer.attachMediaElement(v);
                        if (global.mpegts.Events && global.mpegts.Events.ERROR) {
                            mpegtsPlayer.on(global.mpegts.Events.ERROR, function (t, d) {
                                fail(String(t || '') + ' ' + String(d || ''));
                            });
                        }
                        mpegtsPlayer.load();
                        safePlay(mpegtsPlayer);
                    } else {
                        v.src = url;
                        safePlay(v);
                    }
                };
                if (global.mpegts) startMpegts();
                else loadScriptOnce('https://cdn.jsdelivr.net/npm/mpegts.js@1.7.3/dist/mpegts.min.js', startMpegts);
            } else {
                v.src = url;
                safePlay(v);
            }
        }

        return {
            hasAvPlay: false,
            isVidaa: true,
            parseSrt: parseSrt,

            setCallbacks: function (cb) {
                callbacks = cb || {};
            },

            setDisplayRect: function (x, y, w, h) {
                lastRect = { x: x, y: y, w: w, h: h };
                var v = ensureVideoEl();
                if (v) {
                    v.style.left = Math.round(x) + 'px';
                    v.style.top = Math.round(y) + 'px';
                    v.style.width = Math.round(w) + 'px';
                    v.style.height = Math.round(h) + 'px';
                    v.style.display = (w > 0 && h > 0) ? 'block' : 'none';
                }
            },

            setAspectMode: function (mode) {
                applyAspect(mode);
            },

            openAndPlay: function (url, opts) {
                var sid = ++openSessionId;
                opts = opts || {};
                isLive = !!opts.isLive;
                currentUrl = url;
                externalCues = [];
                currentAudioIdx = -1;
                currentSubIdx = -1;
                currentProbedTracks = null;
                var startMs = opts.startPositionMs || 0;

                // Hisense VIDAA OS 6-attempt Live TV fallback chain (direct HTTPS, 650ms wakeup pause
                // for cold/on-demand NFL/MLB/LMP team channels, openSessionId cancellation):
                // 1) .m3u8 via HLS.js (highest compatibility in VIDAA Chromium/MSE)
                // 2) .ts via MPEGTS.js
                // 3) .m3u8 retry after 650ms wakeup pause
                // 4) .ts retry after 650ms wakeup pause
                // 5) raw /{user}/{pass}/{id} via MPEGTS.js
                // 6) .m3u8 forced as raw MPEG-TS via MPEGTS.js
                liveAttempts = [];
                liveAttemptIdx = 0;
                if (isLive) {
                    if (opts.hlsFallbackUrl) {
                        liveAttempts.push({ url: opts.hlsFallbackUrl, kind: 'HLS', statusLabel: 'Cargando señal HLS…', delayMs: 0 });
                    }
                    liveAttempts.push({ url: url, kind: 'PROGRESSIVE_TS', statusLabel: 'Probando flujo MPEG-TS…', delayMs: 250 });
                    if (opts.hlsFallbackUrl) {
                        liveAttempts.push({ url: opts.hlsFallbackUrl, kind: 'HLS', statusLabel: 'Reintentando señal HLS…', delayMs: 650 });
                    }
                    liveAttempts.push({ url: url, kind: 'PROGRESSIVE_TS', statusLabel: 'Reintentando señal TS…', delayMs: 650 });
                    if (opts.rawFallbackUrl) {
                        liveAttempts.push({ url: opts.rawFallbackUrl, kind: 'PROGRESSIVE_TS', statusLabel: 'Probando señal directa…', delayMs: 300 });
                    }
                    if (opts.hlsFallbackUrl) {
                        liveAttempts.push({ url: opts.hlsFallbackUrl, kind: 'PROGRESSIVE_TS', statusLabel: 'Forzando formato TS…', delayMs: 300 });
                    }
                }

                // Keep <video> mounted across channel zaps (never recreate DOM element)
                stopInternal(false);

                function tryNextLiveAttempt() {
                    if (sid !== openSessionId) return true;
                    clearTimers();
                    if (isLive && liveAttemptIdx + 1 < liveAttempts.length) {
                        liveAttemptIdx++;
                        var next = liveAttempts[liveAttemptIdx];
                        if (callbacks.onFallback) callbacks.onFallback(next.statusLabel);
                        attemptRetryTimer = setTimeout(function () {
                            attemptRetryTimer = null;
                            if (sid !== openSessionId) return;
                            stopInternal(false);
                            runAttempt(next);
                        }, next.delayMs || 250);
                        return true;
                    }
                    return false;
                }

                function runAttempt(att) {
                    if (sid !== openSessionId) return;
                    var targetUrl = att ? att.url : url;
                    var targetKind = att ? att.kind : null;
                    startHtml5Attempt(targetUrl, startMs, targetKind, sid, tryNextLiveAttempt);
                }

                if (isLive) {
                    runAttempt(liveAttempts[0]);
                } else {
                    runAttempt(null);
                    if (global.Gallazos && global.Gallazos.ContainerProbe && typeof global.Gallazos.ContainerProbe.probe === 'function') {
                        global.Gallazos.ContainerProbe.probe(url).then(function (probed) {
                            if (sid !== openSessionId || !probed) return;
                            currentProbedTracks = probed;
                            refreshTracks();
                        }).catch(function () {});
                    }
                }
            },

            play: function () {
                var v = ensureVideoEl();
                if (v) {
                    try {
                        var pr = v.play();
                        if (pr && pr.catch) pr.catch(function () {});
                    } catch (e) {}
                }
            },

            pause: function () {
                if (isLive) return;
                var v = ensureVideoEl();
                if (v) {
                    try { v.pause(); } catch (e) {}
                }
            },

            seekTo: function (ms) {
                if (isLive) return;
                var v = ensureVideoEl();
                if (v) {
                    try { v.currentTime = Math.max(0, ms) / 1000; } catch (e) {}
                }
            },

            stop: function () {
                openSessionId++;
                stopInternal(true);
            },

            refreshTracks: refreshTracks,

            selectAudioTrack: function (trackIndex) {
                currentAudioIdx = Number(trackIndex);
                if (hlsPlayer && Array.isArray(hlsPlayer.audioTracks)) {
                    hlsPlayer.audioTrack = currentAudioIdx;
                    refreshTracks();
                    return;
                }
                var v = ensureVideoEl();
                if (v && v.audioTracks && v.audioTracks.length > 0) {
                    for (var i = 0; i < v.audioTracks.length; i++) {
                        v.audioTracks[i].enabled = (i === currentAudioIdx);
                    }
                    refreshTracks();
                }
            },

            selectSubtitleTrack: function (trackIndex) {
                externalCues = [];
                subtitlesDisabled = false;
                currentSubIdx = Number(trackIndex);
                if (hlsPlayer && Array.isArray(hlsPlayer.subtitleTracks)) {
                    hlsPlayer.subtitleTrack = currentSubIdx;
                    refreshTracks();
                    return;
                }
                var v = ensureVideoEl();
                if (v && v.textTracks && v.textTracks.length > 0) {
                    for (var i = 0; i < v.textTracks.length; i++) {
                        v.textTracks[i].mode = (i === currentSubIdx) ? 'showing' : 'disabled';
                    }
                    refreshTracks();
                }
            },

            disableSubtitles: function () {
                externalCues = [];
                subtitlesDisabled = true;
                currentSubIdx = -1;
                if (hlsPlayer) {
                    try { hlsPlayer.subtitleTrack = -1; } catch (e) {}
                }
                var v = ensureVideoEl();
                if (v && v.textTracks && v.textTracks.length > 0) {
                    for (var i = 0; i < v.textTracks.length; i++) {
                        v.textTracks[i].mode = 'disabled';
                    }
                }
                if (callbacks.onSubtitleText) callbacks.onSubtitleText('');
                refreshTracks();
            },

            setExternalSrt: function (srtText) {
                subtitlesDisabled = false;
                if (hlsPlayer) {
                    try { hlsPlayer.subtitleTrack = -1; } catch (e) {}
                }
                var v = ensureVideoEl();
                if (v && v.textTracks && v.textTracks.length > 0) {
                    for (var i = 0; i < v.textTracks.length; i++) {
                        v.textTracks[i].mode = 'disabled';
                    }
                }
                externalCues = parseSrt(srtText);
            },

            hasExternalSrt: function () {
                return externalCues.length > 0;
            },

            getExternalCueAt: function (posMs) {
                for (var i = 0; i < externalCues.length; i++) {
                    if (posMs >= externalCues[i].start && posMs <= externalCues[i].end) {
                        return externalCues[i].text;
                    }
                }
                return '';
            }
        };
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.createVidaaEngine = createVidaaEngine;
    global.Gallazos.createAvPlayEngine = createVidaaEngine;
})(typeof window !== 'undefined' ? window : globalThis);
