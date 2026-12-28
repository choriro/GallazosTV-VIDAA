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
        var wantPlaying = false;
        var stallRecoveryTimer = null;
        var currentUrl = '';
        var attempts = [];
        var attemptIdx = 0;
        var attemptWatchdog = null;
        var attemptRetryTimer = null;
        var externalCues = [];
        var subtitlesDisabled = false;
        var currentAudioIdx = -1;
        var currentSubIdx = -1;
        var currentProbedTracks = null;
        var selectedMkvAudioTrackNum = 0;
        var activeNativeTextTrack = null;
        var mkvSubExtractor = (global.Gallazos && typeof global.Gallazos.createMkvSubtitleExtractor === 'function')
            ? global.Gallazos.createMkvSubtitleExtractor()
            : null;
        var openSessionId = 0;
        var lastRect = { x: 0, y: 0, w: 1920, h: 1080 };
        var aspectMode = 'FIT';
        var mpegtsPlayer = null;
        var hlsPlayer = null;
        var scriptLoadQueue = {};
        var trackEventsBound = false;

        function isHttpsPage() {
            return typeof global.location !== 'undefined' && global.location.protocol === 'https:';
        }

        function hasSameOriginProxy() {
            return !!(global.Gallazos && global.Gallazos.HttpClient && typeof global.Gallazos.HttpClient.proxyUrl === 'function' &&
                typeof global.location !== 'undefined' && (global.location.protocol === 'http:' || global.location.protocol === 'https:'));
        }

        function buildProxyMediaUrl(rawUrl, useAltUa, rawTs, audioTrackNum) {
            var base = (global.Gallazos && global.Gallazos.HttpClient && typeof global.Gallazos.HttpClient.proxyUrl === 'function')
                ? global.Gallazos.HttpClient.proxyUrl(rawUrl)
                : ('/__proxy__?url=' + encodeURIComponent(rawUrl));
            if (useAltUa) base += '&alt_ua=1';
            if (rawTs) base += '&raw_ts=1';
            if (audioTrackNum && audioTrackNum > 0) base += '&audio_track=' + encodeURIComponent(String(audioTrackNum));
            return base;
        }

        function bindNativeTrackListeners(v) {
            if (!v || trackEventsBound) return;
            trackEventsBound = true;
            var onTrackChange = function () { refreshTracks(); };
            try {
                if (v.audioTracks && typeof v.audioTracks.addEventListener === 'function') {
                    v.audioTracks.addEventListener('addtrack', onTrackChange);
                    v.audioTracks.addEventListener('removetrack', onTrackChange);
                    v.audioTracks.addEventListener('change', onTrackChange);
                }
            } catch (e) {}
            try {
                if (v.textTracks && typeof v.textTracks.addEventListener === 'function') {
                    v.textTracks.addEventListener('addtrack', onTrackChange);
                    v.textTracks.addEventListener('removetrack', onTrackChange);
                }
            } catch (e2) {}
        }

        function detachNativeCueListener() {
            if (activeNativeTextTrack) {
                try { activeNativeTextTrack.oncuechange = null; } catch (e) {}
                activeNativeTextTrack = null;
            }
        }

        function ensureVideoEl() {
            if (!videoEl && typeof document !== 'undefined') {
                videoEl = document.getElementById('html5-fallback-video');
            }
            if (videoEl) {
                try {
                    videoEl.volume = 1.0;
                    if (!global.Gallazos || !global.Gallazos.isWebDesktop) {
                        videoEl.muted = false;
                    }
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
            var hasAudio = false;
            var hasSubs = false;
            var v = ensureVideoEl();
            var probedAudio = (currentProbedTracks && Array.isArray(currentProbedTracks.audio)) ? currentProbedTracks.audio : [];
            var probedSubs = (currentProbedTracks && Array.isArray(currentProbedTracks.subtitles)) ? currentProbedTracks.subtitles : [];

            // 1. AUDIO TRACKS (HLS -> native video.audioTracks when multi-track -> probed MKV/MP4 tracks)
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
                hasAudio = true;
            } else if (v && v.audioTracks && v.audioTracks.length > 0 &&
                (v.audioTracks.length >= 2 || probedAudio.length <= v.audioTracks.length)) {
                for (var ai = 0; ai < v.audioTracks.length; ai++) {
                    var at = v.audioTracks[ai];
                    if (at.enabled) currentAudioIdx = ai;
                    pseudo.push({
                        type: 'AUDIO',
                        index: ai,
                        extra_info: { language: at.language || '', name: at.label || '' }
                    });
                }
                if (currentAudioIdx < 0) currentAudioIdx = 0;
                hasAudio = true;
            } else if (probedAudio.length > 0) {
                // Expose all MKV/MP4 container audio tracks (indices 200+ switch via zero-shift EBML proxy)
                var chosenOrd = 0;
                for (var pai = 0; pai < probedAudio.length; pai++) {
                    if (selectedMkvAudioTrackNum > 0 && probedAudio[pai].trackNumber === selectedMkvAudioTrackNum) {
                        chosenOrd = pai;
                    } else if (selectedMkvAudioTrackNum === 0 && probedAudio[pai].isDefault && chosenOrd === 0) {
                        chosenOrd = pai;
                    }
                    pseudo.push({
                        type: 'AUDIO',
                        index: 200 + pai,
                        extra_info: {
                            language: probedAudio[pai].language || '',
                            name: probedAudio[pai].name || '',
                            codec: probedAudio[pai].codec || '',
                            channels: probedAudio[pai].channels || 0,
                            isMkvProbed: currentProbedTracks.container === 'mkv'
                        }
                    });
                }
                if (currentAudioIdx < 200 || currentAudioIdx >= 200 + probedAudio.length) {
                    currentAudioIdx = 200 + chosenOrd;
                }
                hasAudio = true;
            }

            // 2. SUBTITLE TRACKS (HLS -> native video.textTracks -> probed MKV/MP4 tracks)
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
                hasSubs = true;
            } else if (v && v.textTracks && v.textTracks.length > 0 &&
                (probedSubs.length === 0 || v.textTracks.length >= probedSubs.length)) {
                for (var ti = 0; ti < v.textTracks.length; ti++) {
                    var tt = v.textTracks[ti];
                    if (tt.mode === 'showing' || tt === activeNativeTextTrack) currentSubIdx = ti;
                    pseudo.push({
                        type: 'TEXT',
                        index: ti,
                        extra_info: { language: tt.language || '', name: tt.label || '' }
                    });
                }
                hasSubs = true;
            } else if (probedSubs.length > 0) {
                // Expose embedded MKV/MP4 subtitle tracks (indices 100+ extracted live via MkvSubtitleExtractor)
                for (var psi = 0; psi < probedSubs.length; psi++) {
                    pseudo.push({
                        type: 'TEXT',
                        index: 100 + psi,
                        extra_info: {
                            language: probedSubs[psi].language || '',
                            name: probedSubs[psi].name || '',
                            codec: probedSubs[psi].codec || '',
                            isMkvProbed: currentProbedTracks.container === 'mkv'
                        }
                    });
                }
                hasSubs = true;
            }

            if (hasAudio || hasSubs || pseudo.length === 0) {
                callbacks.onTracksChanged(pseudo, currentAudioIdx, currentSubIdx, subtitlesDisabled, currentProbedTracks);
            }
        }

        function classifyFriendlyError(rawErr) {
            var s = String(rawErr || '').toUpperCase();
            if (!isLive) {
                if (s.indexOf('MEDIA_ERR_4') !== -1 || s.indexOf('FORMAT') !== -1 || s.indexOf('NOT_SUPPORTED') !== -1) {
                    return 'Este formato de video (MKV/códec) no es compatible con el navegador web o el servidor rechazó el enlace.';
                }
                return 'No se pudo reproducir este contenido (' + String(rawErr || 'Error de red') + ').';
            }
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
            if (stallRecoveryTimer) {
                clearTimeout(stallRecoveryTimer);
                stallRecoveryTimer = null;
            }
        }

        function stopInternal(hideVideo, keepSubtitleExtractor) {
            clearTimers();
            destroyMediaEngines();
            detachNativeCueListener();
            if (!keepSubtitleExtractor && mkvSubExtractor) {
                mkvSubExtractor.stop();
            }
            var v = ensureVideoEl();
            if (v) {
                v.onloadedmetadata = null;
                v.oncanplay = null;
                v.onseeked = null;
                v.onstalled = null;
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

        function startHtml5Attempt(att, startMs, sid, onAttemptFail) {
            var v = ensureVideoEl();
            if (!v || sid !== openSessionId) return;
            bindNativeTrackListeners(v);
            destroyMediaEngines();
            applyAspect(aspectMode);

            var playUrl = att.useProxy
                ? buildProxyMediaUrl(att.url, !!att.useAltUa, !!att.rawTs, att.audioTrackNum || 0)
                : att.url;

            var failedOnce = false;
            var readyFired = false;
            function fail(errMsg) {
                if (sid !== openSessionId || failedOnce || readyFired) return;
                failedOnce = true;
                clearTimers();
                try {
                    var stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
                    var modeTag = (isLive ? 'LIVE' : 'VOD') + (att.useProxy ? '[PROXY]' : '[DIRECT]') + '[' + (att.kind || 'NATIVE') + ']';
                    localStorage.setItem('gallazos_last_error_v1', '[' + stamp + '] ' + modeTag + ': ' + String(errMsg || 'Error'));
                } catch (e) {}
                if (onAttemptFail && onAttemptFail(errMsg)) return;
                if (callbacks.onError) callbacks.onError(classifyFriendlyError(errMsg));
            }
            function safePlay(target) {
                try {
                    var pr = target && target.play ? target.play() : null;
                    if (pr && typeof pr.catch === 'function') {
                        pr.catch(function () {});
                    }
                } catch (e) {}
            }

            clearTimers();
            attemptWatchdog = setTimeout(function () {
                fail(isLive ? 'TIMEOUT_LIVE_ATTEMPT' : 'TIMEOUT_VOD_ATTEMPT');
            }, isLive ? 9500 : 14000);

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
            v.oncanplay = function () {
                if (sid !== openSessionId) return;
                if (stallRecoveryTimer) { clearTimeout(stallRecoveryTimer); stallRecoveryTimer = null; }
                if (wantPlaying && v.paused && !v.ended) {
                    safePlay(v);
                }
                refreshTracks();
            };
            v.onseeked = function () {
                if (sid !== openSessionId) return;
                if (stallRecoveryTimer) { clearTimeout(stallRecoveryTimer); stallRecoveryTimer = null; }
                if (wantPlaying && v.paused && !v.ended) {
                    safePlay(v);
                }
            };
            v.onstalled = function () {
                if (sid !== openSessionId || isLive || !wantPlaying) return;
                if (stallRecoveryTimer) return;
                stallRecoveryTimer = setTimeout(function () {
                    stallRecoveryTimer = null;
                    if (sid !== openSessionId || !wantPlaying || v.ended) return;
                    try {
                        var t = v.currentTime || 0;
                        v.currentTime = t + 0.02;
                        safePlay(v);
                    } catch (e) {}
                }, 5500);
            };
            v.onplaying = function () {
                if (sid !== openSessionId) return;
                readyFired = true;
                clearTimers();
                if (callbacks.onBuffering) callbacks.onBuffering(false);
                refreshTracks();
            };
            v.onwaiting = function () {
                if (sid !== openSessionId) return;
                if (callbacks.onBuffering) callbacks.onBuffering(true);
                if (!isLive && wantPlaying && !stallRecoveryTimer) {
                    stallRecoveryTimer = setTimeout(function () {
                        stallRecoveryTimer = null;
                        if (sid !== openSessionId || !wantPlaying || v.ended) return;
                        if (v.readyState < 3) {
                            try {
                                var t = v.currentTime || 0;
                                v.currentTime = t + 0.02;
                                safePlay(v);
                            } catch (e) {}
                        }
                    }, 7500);
                }
            };
            v.ontimeupdate = function () {
                if (sid !== openSessionId) return;
                if (stallRecoveryTimer && v.readyState >= 3) {
                    clearTimeout(stallRecoveryTimer);
                    stallRecoveryTimer = null;
                }
                var posMs = (v.currentTime || 0) * 1000;
                var durMs = (v.duration && isFinite(v.duration)) ? v.duration * 1000 : 0;
                if (mkvSubExtractor && mkvSubExtractor.isActive() && v.readyState >= 3) {
                    mkvSubExtractor.onTimeUpdate(posMs, durMs);
                }
                if (callbacks.onTimeUpdate) callbacks.onTimeUpdate(posMs);
            };
            v.onended = function () {
                if (sid !== openSessionId) return;
                if (callbacks.onEnded) callbacks.onEnded();
            };
            v.onerror = function () {
                var code = (v.error && v.error.code) ? ('MEDIA_ERR_' + v.error.code) : 'NETWORK_ERROR_HTML5';
                fail(code);
            };

            var forceNative = att.kind === 'NATIVE_VIDEO';
            var forceTs = !forceNative && (att.kind === 'PROGRESSIVE_TS' || (!att.kind && /\.ts(\?|$)/i.test(att.url)));
            var forceHls = !forceNative && (att.kind === 'HLS' || (!att.kind && /\.m3u8(\?|$)/i.test(att.url)));

            if (forceHls) {
                var startHls = function () {
                    if (sid !== openSessionId || failedOnce) return;
                    if (global.Hls && global.Hls.isSupported()) {
                        hlsPlayer = new global.Hls({
                            enableWorker: true,
                            lowLatencyMode: false,
                            backBufferLength: isLive ? 20 : 60,
                            maxBufferLength: isLive ? 18 : 30,
                            manifestLoadingTimeOut: 9500,
                            fragLoadingTimeOut: 12000
                        });
                        hlsPlayer.loadSource(playUrl);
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
                        v.src = playUrl;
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
                            url: playUrl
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
                        v.src = playUrl;
                        safePlay(v);
                    }
                };
                if (global.mpegts) startMpegts();
                else loadScriptOnce('https://cdn.jsdelivr.net/npm/mpegts.js@1.7.3/dist/mpegts.min.js', startMpegts);
            } else {
                v.src = playUrl;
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
                wantPlaying = true;
                currentUrl = url;
                externalCues = [];
                currentAudioIdx = -1;
                currentSubIdx = -1;
                currentProbedTracks = null;
                selectedMkvAudioTrackNum = 0;
                subtitlesDisabled = false;
                if (mkvSubExtractor) mkvSubExtractor.stop();
                var startMs = opts.startPositionMs || 0;
                var canDirectHttps = !isHttpsPage() || /^https:\/\//i.test(url);
                var proxyAvail = hasSameOriginProxy();

                attempts = [];
                attemptIdx = 0;

                if (isLive) {
                    var onHttpPage = !isHttpsPage();
                    if (onHttpPage) {
                        // On http:// (e.g. http://choriro.github.io/GallazosTV-VIDAA/), direct playback avoids Mixed Content
                        // and bypasses Cloudflare Workers' raw-IP 1003 restriction on 302 -> http://<IP>:25461 redirects!
                        if (opts.hlsFallbackUrl) {
                            attempts.push({ url: opts.hlsFallbackUrl, kind: 'HLS', useProxy: false, useAltUa: false, statusLabel: 'Cargando señal HLS…', delayMs: 0 });
                            attempts.push({ url: opts.hlsFallbackUrl, kind: 'NATIVE_VIDEO', useProxy: false, useAltUa: false, statusLabel: 'Probando HLS nativo TV…', delayMs: 150 });
                        }
                        attempts.push({ url: url, kind: 'PROGRESSIVE_TS', useProxy: false, useAltUa: false, statusLabel: 'Probando flujo MPEG-TS…', delayMs: 250 });
                        attempts.push({ url: url, kind: 'NATIVE_VIDEO', useProxy: false, useAltUa: false, statusLabel: 'Probando TS nativo TV…', delayMs: 200 });
                        if (opts.hlsFallbackUrl) {
                            attempts.push({ url: opts.hlsFallbackUrl, kind: 'HLS', useProxy: false, useAltUa: false, statusLabel: 'Reintentando señal HLS…', delayMs: 650 });
                        }
                        if (opts.rawFallbackUrl) {
                            attempts.push({ url: opts.rawFallbackUrl, kind: 'PROGRESSIVE_TS', useProxy: false, useAltUa: false, statusLabel: 'Probando señal directa…', delayMs: 300 });
                        }
                    } else {
                        // On https:// (Cloudflare Edge with cloudflare:sockets raw-IP support),
                        // use same-origin /__proxy__ FIRST so 302 -> http://<IP>:25461 redirects work cleanly over HTTPS!
                        if (opts.hlsFallbackUrl && proxyAvail) {
                            attempts.push({ url: opts.hlsFallbackUrl, kind: 'HLS', useProxy: true, useAltUa: false, statusLabel: 'Cargando señal HLS…', delayMs: 0 });
                        }
                        if (proxyAvail) {
                            attempts.push({ url: url, kind: 'PROGRESSIVE_TS', useProxy: true, useAltUa: false, statusLabel: 'Probando flujo MPEG-TS…', delayMs: 250 });
                        }
                        if (opts.hlsFallbackUrl && proxyAvail) {
                            attempts.push({ url: opts.hlsFallbackUrl, kind: 'HLS', useProxy: true, useAltUa: true, statusLabel: 'Reintentando señal HLS…', delayMs: 650 });
                        }
                        if (proxyAvail) {
                            attempts.push({ url: url, kind: 'PROGRESSIVE_TS', useProxy: true, useAltUa: true, statusLabel: 'Reintentando señal TS…', delayMs: 650 });
                        }
                        if (opts.rawFallbackUrl && proxyAvail) {
                            attempts.push({ url: opts.rawFallbackUrl, kind: 'PROGRESSIVE_TS', useProxy: true, useAltUa: true, statusLabel: 'Probando señal directa…', delayMs: 300 });
                        }
                        if (opts.hlsFallbackUrl && proxyAvail) {
                            attempts.push({ url: opts.hlsFallbackUrl, kind: 'PROGRESSIVE_TS', useProxy: true, useAltUa: true, rawTs: true, statusLabel: 'Forzando formato TS…', delayMs: 300 });
                        }
                    }
                } else {
                    // VOD (Movies & Series):
                    // On https://, go through /__proxy__ first (handles 302 -> http://<IP>:25461 + Range 206 seeking + VLC UA),
                    // with direct HTTPS fallback; on http://, try direct first.
                    if (isHttpsPage() && proxyAvail) {
                        attempts.push({ url: url, kind: 'NATIVE_VIDEO', useProxy: true, useAltUa: false, statusLabel: 'Cargando video…', delayMs: 0 });
                        attempts.push({ url: url, kind: 'NATIVE_VIDEO', useProxy: true, useAltUa: true, statusLabel: 'Reintentando video…', delayMs: 250 });
                        if (canDirectHttps) {
                            attempts.push({ url: url, kind: 'NATIVE_VIDEO', useProxy: false, useAltUa: false, statusLabel: 'Probando enlace directo…', delayMs: 200 });
                        }
                    } else {
                        if (canDirectHttps) {
                            attempts.push({ url: url, kind: 'NATIVE_VIDEO', useProxy: false, useAltUa: false, statusLabel: 'Cargando video…', delayMs: 0 });
                        }
                        if (proxyAvail) {
                            attempts.push({ url: url, kind: 'NATIVE_VIDEO', useProxy: true, useAltUa: false, statusLabel: 'Conectando señal VOD…', delayMs: 150 });
                            attempts.push({ url: url, kind: 'NATIVE_VIDEO', useProxy: true, useAltUa: true, statusLabel: 'Reintentando video…', delayMs: 300 });
                        }
                    }
                }

                // Keep <video> mounted across zaps (never recreate DOM node)
                stopInternal(false);

                function tryNextAttempt() {
                    if (sid !== openSessionId) return true;
                    clearTimers();
                    if (attemptIdx + 1 < attempts.length) {
                        attemptIdx++;
                        var next = attempts[attemptIdx];
                        if (callbacks.onFallback) callbacks.onFallback(next.statusLabel);
                        attemptRetryTimer = setTimeout(function () {
                            attemptRetryTimer = null;
                            if (sid !== openSessionId) return;
                            stopInternal(false);
                            startHtml5Attempt(next, startMs, sid, tryNextAttempt);
                        }, next.delayMs || 200);
                        return true;
                    }
                    return false;
                }

                startHtml5Attempt(attempts[0], startMs, sid, tryNextAttempt);

                if (!isLive && global.Gallazos && global.Gallazos.ContainerProbe) {
                    var probeFn = global.Gallazos.ContainerProbe.probeUrl || global.Gallazos.ContainerProbe.probe;
                    if (typeof probeFn === 'function') {
                        probeFn(url).then(function (probed) {
                            if (sid !== openSessionId || !probed) return;
                            currentProbedTracks = probed;
                            refreshTracks();
                        }).catch(function () {});
                    }
                }
            },

            play: function () {
                wantPlaying = true;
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
                wantPlaying = false;
                var v = ensureVideoEl();
                if (v) {
                    try { v.pause(); } catch (e) {}
                }
            },

            seekTo: function (ms) {
                if (isLive) return;
                var targetMs = Math.max(0, ms);
                if (mkvSubExtractor && mkvSubExtractor.isActive()) {
                    mkvSubExtractor.onSeek(targetMs);
                }
                var v = ensureVideoEl();
                if (v) {
                    try { v.currentTime = targetMs / 1000; } catch (e) {}
                    if (wantPlaying && v.paused && !v.ended) {
                        try {
                            var pr = v.play();
                            if (pr && pr.catch) pr.catch(function () {});
                        } catch (e2) {}
                    }
                }
            },

            stop: function () {
                openSessionId++;
                wantPlaying = false;
                selectedMkvAudioTrackNum = 0;
                stopInternal(true, false);
            },

            refreshTracks: refreshTracks,

            selectAudioTrack: function (trackIndex) {
                var idx = Number(trackIndex);
                currentAudioIdx = idx;
                if (hlsPlayer && Array.isArray(hlsPlayer.audioTracks) && idx >= 0 && idx < hlsPlayer.audioTracks.length) {
                    hlsPlayer.audioTrack = idx;
                    refreshTracks();
                    return;
                }
                var v = ensureVideoEl();
                if (v && v.audioTracks && v.audioTracks.length > 1 && idx >= 0 && idx < v.audioTracks.length) {
                    for (var i = 0; i < v.audioTracks.length; i++) {
                        v.audioTracks[i].enabled = (i === idx);
                    }
                    // Tiny seek nudge flushes hardware audio pipeline on Smart TV Chromium/WebKit engines
                    try {
                        if (!v.paused && v.currentTime > 0.2) {
                            v.currentTime = Math.max(0, v.currentTime - 0.05);
                        }
                    } catch (e) {}
                    refreshTracks();
                    return;
                }
                // Fallback for Chromium/VIDAA without native video.audioTracks:
                // Zero-shift MKV EBML TrackEntry reordering in Cloudflare Worker (&audio_track=<trackNumber>)
                if (idx >= 200 && currentProbedTracks && currentProbedTracks.container === 'mkv' && Array.isArray(currentProbedTracks.audio)) {
                    var probedIdx = idx - 200;
                    var chosen = currentProbedTracks.audio[probedIdx];
                    if (chosen && chosen.trackNumber > 0 && hasSameOriginProxy()) {
                        var resumeMs = (v && v.currentTime && isFinite(v.currentTime)) ? Math.round(v.currentTime * 1000) : 0;
                        selectedMkvAudioTrackNum = chosen.trackNumber;
                        var sid = openSessionId;
                        var activeAtt = attempts[attemptIdx] || { url: currentUrl, kind: 'NATIVE_VIDEO', useProxy: true, useAltUa: false };
                        var chosenCodec = String(chosen.codec || '').toUpperCase();
                        var likelyUnsupportedDesktopCodec = false;
                        if (v && typeof v.canPlayType === 'function') {
                            if (chosenCodec.indexOf('EAC3') !== -1 || chosenCodec.indexOf('EC-3') !== -1) {
                                likelyUnsupportedDesktopCodec = !v.canPlayType('audio/mp4; codecs="ec-3"');
                            } else if (chosenCodec.indexOf('AC3') !== -1 || chosenCodec.indexOf('AC-3') !== -1) {
                                likelyUnsupportedDesktopCodec = !v.canPlayType('audio/mp4; codecs="ac-3"');
                            } else if (chosenCodec.indexOf('DTS') !== -1 || chosenCodec.indexOf('TRUEHD') !== -1) {
                                likelyUnsupportedDesktopCodec = true;
                            }
                        }
                        var reloadAtt = {
                            url: currentUrl,
                            kind: 'NATIVE_VIDEO',
                            useProxy: true,
                            useAltUa: !!activeAtt.useAltUa,
                            audioTrackNum: chosen.trackNumber,
                            statusLabel: likelyUnsupportedDesktopCodec
                                ? 'Cambiando audio (Dolby/DTS: depende de soporte del navegador/TV)…'
                                : 'Cambiando pista de audio…'
                        };
                        if (callbacks.onFallback) callbacks.onFallback(reloadAtt.statusLabel);
                        stopInternal(false, true);
                        startHtml5Attempt(reloadAtt, resumeMs, sid, function () {
                            selectedMkvAudioTrackNum = 0;
                            if (callbacks.onFallback) callbacks.onFallback('Códec de audio no soportado en este navegador; volviendo a pista principal…');
                            stopInternal(false, true);
                            startHtml5Attempt({ url: currentUrl, kind: 'NATIVE_VIDEO', useProxy: true, useAltUa: !!activeAtt.useAltUa, audioTrackNum: 0 }, resumeMs, sid, null);
                            return true;
                        });
                        refreshTracks();
                        return;
                    }
                }
                refreshTracks();
            },

            selectSubtitleTrack: function (trackIndex) {
                var idx = Number(trackIndex);
                externalCues = [];
                subtitlesDisabled = false;
                currentSubIdx = idx;
                detachNativeCueListener();
                if (mkvSubExtractor) mkvSubExtractor.stop();
                if (callbacks.onSubtitleText) callbacks.onSubtitleText('');

                if (hlsPlayer && Array.isArray(hlsPlayer.subtitleTracks) && idx >= 0 && idx < hlsPlayer.subtitleTracks.length) {
                    hlsPlayer.subtitleTrack = idx;
                    refreshTracks();
                    return;
                }
                var v = ensureVideoEl();
                if (v && v.textTracks && v.textTracks.length > 0 && idx >= 0 && idx < v.textTracks.length) {
                    for (var i = 0; i < v.textTracks.length; i++) {
                        v.textTracks[i].mode = (i === idx) ? 'hidden' : 'disabled';
                    }
                    activeNativeTextTrack = v.textTracks[idx];
                    activeNativeTextTrack.oncuechange = function () {
                        if (!activeNativeTextTrack || subtitlesDisabled) return;
                        var cues = activeNativeTextTrack.activeCues;
                        var lines = [];
                        if (cues) {
                            for (var c = 0; c < cues.length; c++) {
                                if (cues[c] && cues[c].text) lines.push(String(cues[c].text).replace(/<[^>]+>/g, '').trim());
                            }
                        }
                        if (callbacks.onSubtitleText) callbacks.onSubtitleText(lines.join('\n'));
                    };
                    refreshTracks();
                    return;
                }

                // Embedded MKV subtitle track (extracted in real time via MkvSubtitleExtractor)
                if (idx >= 100 && currentProbedTracks && currentProbedTracks.container === 'mkv' && Array.isArray(currentProbedTracks.subtitles)) {
                    var subItem = currentProbedTracks.subtitles[idx - 100];
                    if (subItem) {
                        var isText = (global.Gallazos && global.Gallazos.TrackInspector && global.Gallazos.TrackInspector.isTextSubCodec)
                            ? global.Gallazos.TrackInspector.isTextSubCodec(subItem.codec)
                            : true;
                        if (!isText) {
                            subtitlesDisabled = true;
                            currentSubIdx = -1;
                            if (callbacks.onSubtitleNotice) {
                                callbacks.onSubtitleNotice('Subtítulos gráficos (' + (subItem.codec || 'PGS/VobSub') + ') no se dibujan en navegador web. Usa "Buscar subtítulos en línea".');
                            }
                            refreshTracks();
                            return;
                        }
                        if (mkvSubExtractor) {
                            var posMs = (v && v.currentTime && isFinite(v.currentTime)) ? Math.round(v.currentTime * 1000) : 0;
                            var durMs = (v && v.duration && isFinite(v.duration)) ? Math.round(v.duration * 1000) : (currentProbedTracks.durationMs || 0);
                            if (callbacks.onSubtitleNotice) {
                                callbacks.onSubtitleNotice('Cargando subtítulo interno MKV…');
                            }
                            mkvSubExtractor.start(currentUrl, currentProbedTracks, subItem, posMs, durMs, function () {
                                if (!v || subtitlesDisabled) return;
                                var curMs = Math.round((v.currentTime || 0) * 1000);
                                var txt = mkvSubExtractor.getCueAt(curMs);
                                if (txt && callbacks.onSubtitleText) callbacks.onSubtitleText(txt);
                            });
                        }
                    }
                }
                refreshTracks();
            },

            disableSubtitles: function () {
                externalCues = [];
                subtitlesDisabled = true;
                currentSubIdx = -1;
                detachNativeCueListener();
                if (mkvSubExtractor) mkvSubExtractor.stop();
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
                currentSubIdx = -1;
                detachNativeCueListener();
                if (mkvSubExtractor) mkvSubExtractor.stop();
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
                refreshTracks();
            },

            hasExternalSrt: function () {
                return externalCues.length > 0 || !!(mkvSubExtractor && mkvSubExtractor.isActive());
            },

            getExternalCueAt: function (posMs) {
                if (mkvSubExtractor && mkvSubExtractor.isActive()) {
                    return mkvSubExtractor.getCueAt(posMs);
                }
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
