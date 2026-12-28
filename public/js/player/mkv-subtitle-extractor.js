(function (global) {
    'use strict';

    // Streaming Matroska (EBML) Subtitle Extractor for HTML5 / VIDAA OS
    // Extracts embedded SRT (S_TEXT/UTF8), ASS/SSA (S_TEXT/ASS, S_TEXT/SSA), and WebVTT (S_TEXT/WEBVTT)
    // cues directly from .mkv files via HTTP Range requests using the MKV Cues seek index,
    // skipping video & audio frames in O(1) without touching their bytes.

    var CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB rolling window (~5-12s of typical 1080p MKV)
    var BUFFER_AHEAD_MS = 28000;       // Keep ~28s of subtitles buffered ahead of playback
    var MAX_STORED_CUES = 450;         // Cap RAM usage on low-RAM TVs
    var FETCH_TIMEOUT_MS = 12000;

    function readVint(bytes, pos, limit, keepMarker) {
        if (pos >= limit) return null;
        var b0 = bytes[pos];
        if (b0 === 0) return null;
        var mask = 0x80;
        var len = 1;
        while (len <= 8 && (b0 & mask) === 0) {
            mask = mask >> 1;
            len++;
        }
        if (len > 8 || pos + len > limit) return null;
        if (keepMarker) {
            var idVal = 0;
            for (var i = 0; i < len; i++) idVal = idVal * 256 + bytes[pos + i];
            return { value: idVal, length: len, unknown: false };
        }
        var first = b0 & (mask - 1);
        var val = first;
        var allOnes = (first === (mask - 1));
        for (var k = 1; k < len; k++) {
            var bk = bytes[pos + k];
            val = val * 256 + bk;
            if (bk !== 0xFF) allOnes = false;
        }
        return { value: allOnes ? -1 : val, length: len, unknown: allOnes };
    }

    function readUint(bytes, start, end) {
        var val = 0;
        for (var i = start; i < end; i++) val = val * 256 + bytes[i];
        return val;
    }

    function decodeUtf8(bytes) {
        if (!bytes || bytes.length === 0) return '';
        if (typeof TextDecoder !== 'undefined') {
            try {
                return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
            } catch (e) {}
        }
        var s = '';
        for (var i = 0; i < bytes.length; i++) {
            if (bytes[i] !== 0) s += String.fromCharCode(bytes[i]);
        }
        try { return decodeURIComponent(escape(s)); } catch (e2) { return s; }
    }

    function cleanSubtitlePayload(rawText, codecId) {
        if (!rawText) return '';
        var c = String(codecId || '').toUpperCase();
        var text = String(rawText).replace(/\u0000/g, '');

        // ASS/SSA embedded in MKV Block payload has format:
        // ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text
        if (c.indexOf('ASS') !== -1 || c.indexOf('SSA') !== -1) {
            var commas = 0;
            var cutIdx = -1;
            for (var i = 0; i < text.length; i++) {
                if (text.charCodeAt(i) === 44) {
                    commas++;
                    if (commas === 8) {
                        cutIdx = i + 1;
                        break;
                    }
                }
            }
            if (cutIdx > 0) {
                text = text.slice(cutIdx);
            }
            // Strip ASS override tags {\an8}, {\i1}, etc. and convert line breaks
            text = text
                .replace(/\{[^}]*\}/g, '')
                .replace(/\\N/g, '\n')
                .replace(/\\n/g, '\n')
                .replace(/\\h/g, ' ');
        } else {
            // SRT / WebVTT: strip HTML formatting tags & decode entities
            text = text
                .replace(/<[^>]+>/g, '')
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'");
        }
        return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    }

    function inflateZlib(uint8) {
        if (typeof DecompressionStream === 'undefined') {
            return Promise.resolve(null);
        }
        try {
            var ds = new DecompressionStream('deflate');
            var writer = ds.writable.getWriter();
            writer.write(uint8);
            writer.close();
            var reader = ds.readable.getReader();
            var chunks = [];
            var total = 0;
            function pump() {
                return reader.read().then(function (step) {
                    if (step.done) {
                        var out = new Uint8Array(total);
                        var off = 0;
                        for (var i = 0; i < chunks.length; i++) {
                            out.set(chunks[i], off);
                            off += chunks[i].byteLength;
                        }
                        return out;
                    }
                    if (step.value) {
                        chunks.push(step.value);
                        total += step.value.byteLength;
                    }
                    return pump();
                });
            }
            return pump().catch(function () { return null; });
        } catch (e) {
            return Promise.resolve(null);
        }
    }

    function parseCuesElement(bytes, segmentDataOffset, timestampScale) {
        var points = [];
        var len = bytes.length;
        // Locate Cues element ID 0x1C53BB6B
        var start = -1;
        for (var i = 0; i <= len - 4; i++) {
            if (bytes[i] === 0x1C && bytes[i + 1] === 0x53 && bytes[i + 2] === 0xBB && bytes[i + 3] === 0x6B) {
                start = i;
                break;
            }
        }
        if (start < 0) return points;

        var pos = start + 4;
        var csz = readVint(bytes, pos, len, false);
        if (!csz) return points;
        pos += csz.length;
        var cuesEnd = csz.unknown ? len : Math.min(len, pos + csz.value);

        while (pos < cuesEnd) {
            var idObj = readVint(bytes, pos, cuesEnd, true);
            if (!idObj) break;
            pos += idObj.length;
            var szObj = readVint(bytes, pos, cuesEnd, false);
            if (!szObj) break;
            pos += szObj.length;
            var childEnd = szObj.unknown ? cuesEnd : Math.min(cuesEnd, pos + szObj.value);
            if (idObj.value === 0xBB) {
                // CuePoint
                var cueTime = -1;
                var clusterPos = -1;
                var p = pos;
                while (p < childEnd) {
                    var cid = readVint(bytes, p, childEnd, true);
                    if (!cid) break;
                    p += cid.length;
                    var csz2 = readVint(bytes, p, childEnd, false);
                    if (!csz2) break;
                    p += csz2.length;
                    var ce = csz2.unknown ? childEnd : Math.min(childEnd, p + csz2.value);
                    if (cid.value === 0xB3) {
                        cueTime = readUint(bytes, p, ce);
                    } else if (cid.value === 0xB7 && clusterPos < 0) {
                        // CueTrackPositions
                        var tp = p;
                        while (tp < ce) {
                            var tid = readVint(bytes, tp, ce, true);
                            if (!tid) break;
                            tp += tid.length;
                            var tsz = readVint(bytes, tp, ce, false);
                            if (!tsz) break;
                            tp += tsz.length;
                            var te = tsz.unknown ? ce : Math.min(ce, tp + tsz.value);
                            if (tid.value === 0xF1) {
                                clusterPos = readUint(bytes, tp, te);
                            }
                            tp = te;
                        }
                    }
                    p = ce;
                }
                if (cueTime >= 0 && clusterPos >= 0) {
                    var timeMs = Math.round((cueTime * timestampScale) / 1000000);
                    points.push({ timeMs: timeMs, byteOffset: segmentDataOffset + clusterPos });
                }
            }
            pos = childEnd;
        }
        points.sort(function (a, b) { return a.timeMs - b.timeMs; });
        return points;
    }

    function findClusterSync(bytes, startPos) {
        var len = bytes.length;
        for (var i = startPos; i <= len - 8; i++) {
            if (bytes[i] === 0x1F && bytes[i + 1] === 0x43 && bytes[i + 2] === 0xB6 && bytes[i + 3] === 0x75) {
                var sz = readVint(bytes, i + 4, len, false);
                if (sz) {
                    var after = i + 4 + sz.length;
                    // Validate first child inside Cluster is Timestamp (0xE7) or Position (0xA7) or PrevSize (0xAB)
                    if (after < len && (bytes[after] === 0xE7 || bytes[after] === 0xA7 || bytes[after] === 0xAB)) {
                        return i;
                    }
                }
            }
        }
        return -1;
    }

    function createMkvSubtitleExtractor() {
        var sessionId = 0;
        var active = false;
        var rawUrl = '';
        var mkvMeta = null;
        var targetTrack = null;
        var cuesIndex = [];
        var cuesIndexLoaded = false;
        var extractedCues = [];
        var scanByteOffset = -1;
        var currentClusterTimeMs = 0;
        var bufferedUntilMs = -1;
        var windowStartMs = -1;
        var inFlightXhr = null;
        var isFetching = false;
        var lastPosMs = 0;
        var totalDurationMs = 0;
        var onNewCueCb = null;

        function abortInFlight() {
            if (inFlightXhr) {
                try { inFlightXhr.abort(); } catch (e) {}
                inFlightXhr = null;
            }
            isFetching = false;
        }

        function fetchRange(startByte, byteLen, sid, cb) {
            if (!active || sid !== sessionId) { cb(null); return; }
            abortInFlight();
            isFetching = true;

            var endByte = startByte + byteLen - 1;
            if (mkvMeta && mkvMeta.totalSize > 0 && endByte >= mkvMeta.totalSize) {
                endByte = mkvMeta.totalSize - 1;
            }
            if (startByte > endByte) {
                isFetching = false;
                cb(null);
                return;
            }

            var reqLen = (endByte - startByte) + 1;
            var proxyUrl = (global.Gallazos && global.Gallazos.HttpClient && global.Gallazos.HttpClient.hasProxy())
                ? global.Gallazos.HttpClient.proxyUrl(rawUrl, reqLen)
                : rawUrl;

            var xhr = new XMLHttpRequest();
            inFlightXhr = xhr;
            var done = false;
            var timer = setTimeout(function () {
                if (done) return;
                done = true;
                if (inFlightXhr === xhr) inFlightXhr = null;
                isFetching = false;
                try { xhr.abort(); } catch (e) {}
                cb(null);
            }, FETCH_TIMEOUT_MS);

            function finish(buf) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                if (inFlightXhr === xhr) inFlightXhr = null;
                isFetching = false;
                cb(buf);
            }

            try {
                xhr.open('GET', proxyUrl, true);
                xhr.responseType = 'arraybuffer';
                xhr.setRequestHeader('Range', 'bytes=' + startByte + '-' + endByte);
                xhr.onload = function () {
                    if (sid !== sessionId || !active) { finish(null); return; }
                    if ((xhr.status === 200 || xhr.status === 206) && xhr.response && xhr.response.byteLength > 0) {
                        finish(new Uint8Array(xhr.response));
                    } else {
                        finish(null);
                    }
                };
                xhr.onerror = function () { finish(null); };
                xhr.ontimeout = function () { finish(null); };
                xhr.send(null);
            } catch (e) {
                finish(null);
            }
        }

        function addCue(startMs, endMs, text) {
            if (!text) return;
            // Deduplicate identical startMs + text
            for (var i = extractedCues.length - 1; i >= Math.max(0, extractedCues.length - 12); i--) {
                var c = extractedCues[i];
                if (Math.abs(c.start - startMs) <= 20 && c.text === text) return;
            }
            extractedCues.push({ start: startMs, end: endMs, text: text });
            if (extractedCues.length > MAX_STORED_CUES) {
                extractedCues.splice(0, extractedCues.length - MAX_STORED_CUES);
            }
            if (onNewCueCb) onNewCueCb();
        }

        function processSubtitleBlock(blockBytes, blockDurationRaw, clusterTimeMs, tsScale, sid) {
            if (!blockBytes || blockBytes.length < 4 || !targetTrack) return;
            var tn = readVint(blockBytes, 0, blockBytes.length, false);
            if (!tn || tn.value !== targetTrack.trackNumber) return;

            var off = tn.length;
            if (off + 3 > blockBytes.length) return;
            var rel = (blockBytes[off] << 8) | blockBytes[off + 1];
            if (rel >= 0x8000) rel -= 0x10000;
            // Skip 1-byte flags at off + 2
            var payload = blockBytes.subarray(off + 3);
            if (payload.length === 0) return;

            var startMs = clusterTimeMs + Math.round((rel * tsScale) / 1000000);
            var durMs = (blockDurationRaw > 0) ? Math.round((blockDurationRaw * tsScale) / 1000000) : 3800;
            if (durMs < 400) durMs = 1500;
            if (durMs > 15000) durMs = 15000;
            var endMs = startMs + durMs;

            if (targetTrack.compAlgo === 3 && targetTrack.compSettings && targetTrack.compSettings.length > 0) {
                var merged = new Uint8Array(targetTrack.compSettings.length + payload.length);
                merged.set(targetTrack.compSettings, 0);
                merged.set(payload, targetTrack.compSettings.length);
                payload = merged;
            }

            if (targetTrack.compAlgo === 0) {
                inflateZlib(payload).then(function (inflated) {
                    if (!active || sid !== sessionId || !inflated) return;
                    var txt = cleanSubtitlePayload(decodeUtf8(inflated), targetTrack.codec);
                    if (txt) addCue(startMs, endMs, txt);
                });
            } else {
                var txt = cleanSubtitlePayload(decodeUtf8(payload), targetTrack.codec);
                if (txt) addCue(startMs, endMs, txt);
            }
        }

        // Walks EBML elements inside a 2 MB chunk starting at absChunkStart.
        // Handles both whole Clusters and partial multi-MB Clusters cleanly across chunk boundaries.
        function parseChunk(bytes, absChunkStart, needSync, sid) {
            var len = bytes.length;
            var tsScale = (mkvMeta && mkvMeta.timestampScale) || 1000000;
            var pos = 0;

            if (needSync) {
                var synced = findClusterSync(bytes, 0);
                if (synced < 0) {
                    // Advance almost to end keeping 16-byte overlap so a 4-byte Cluster magic isn't split
                    return { nextOffset: absChunkStart + Math.max(1, len - 16), stillNeedSync: true };
                }
                pos = synced;
            }

            var lastGoodAbsOffset = absChunkStart + pos;
            var sawClusterTime = currentClusterTimeMs;

            while (pos < len) {
                var elemStart = pos;
                var idObj = readVint(bytes, pos, len, true);
                if (!idObj) {
                    lastGoodAbsOffset = absChunkStart + elemStart;
                    break;
                }
                pos += idObj.length;
                var szObj = readVint(bytes, pos, len, false);
                if (!szObj) {
                    lastGoodAbsOffset = absChunkStart + elemStart;
                    break;
                }
                pos += szObj.length;
                var id = idObj.value;

                // Cluster (0x1F43B675): descend directly into its children!
                if (id === 0x1F43B675) {
                    lastGoodAbsOffset = absChunkStart + pos;
                    continue;
                }

                // End-of-clusters top-level elements (Cues / Tags / Attachments)
                if (id === 0x1C53BB6B || id === 0x1254C367 || id === 0x1941A469) {
                    return { nextOffset: mkvMeta && mkvMeta.totalSize ? mkvMeta.totalSize : (absChunkStart + len), stillNeedSync: false };
                }

                // If this child element extends past our 2 MB chunk buffer:
                if (!szObj.unknown && (pos + szObj.value > len)) {
                    // Huge non-subtitle block (e.g. a 3 MB 4K video keyframe): jump right past it on next fetch!
                    if (id === 0xA3) {
                        // Peek the first VINT of SimpleBlock to see if it's our subtitle track
                        var peekTn = (pos < len) ? readVint(bytes, pos, len, false) : null;
                        if (peekTn && targetTrack && peekTn.value !== targetTrack.trackNumber) {
                            lastGoodAbsOffset = absChunkStart + pos + szObj.value;
                            break;
                        }
                    }
                    // Otherwise (or if it IS our subtitle BlockGroup/SimpleBlock), start next chunk right at this element
                    lastGoodAbsOffset = absChunkStart + elemStart;
                    break;
                }

                var elemEnd = szObj.unknown ? len : (pos + szObj.value);

                if (id === 0xE7) {
                    // Cluster Timestamp
                    var rawTs = readUint(bytes, pos, elemEnd);
                    currentClusterTimeMs = Math.round((rawTs * tsScale) / 1000000);
                    sawClusterTime = currentClusterTimeMs;
                    if (windowStartMs < 0) windowStartMs = currentClusterTimeMs;
                    if (currentClusterTimeMs > bufferedUntilMs) bufferedUntilMs = currentClusterTimeMs;
                } else if (id === 0xA3) {
                    // SimpleBlock: fast O(1) trackNumber check before copying anything
                    var sbTn = readVint(bytes, pos, elemEnd, false);
                    if (sbTn && targetTrack && sbTn.value === targetTrack.trackNumber) {
                        processSubtitleBlock(bytes.subarray(pos, elemEnd), 0, currentClusterTimeMs, tsScale, sid);
                    }
                } else if (id === 0xA0) {
                    // BlockGroup: contains Block (0xA1) + optional BlockDuration (0x9B)
                    var blockSlice = null;
                    var blockDur = 0;
                    var isOurTrack = false;
                    var gp = pos;
                    while (gp < elemEnd) {
                        var gid = readVint(bytes, gp, elemEnd, true);
                        if (!gid) break;
                        gp += gid.length;
                        var gsz = readVint(bytes, gp, elemEnd, false);
                        if (!gsz) break;
                        gp += gsz.length;
                        var ge = gsz.unknown ? elemEnd : Math.min(elemEnd, gp + gsz.value);
                        if (gid.value === 0xA1) {
                            var bgTn = readVint(bytes, gp, ge, false);
                            if (bgTn && targetTrack && bgTn.value === targetTrack.trackNumber) {
                                isOurTrack = true;
                                blockSlice = bytes.subarray(gp, ge);
                            } else {
                                // Not our subtitle track — exit BlockGroup immediately!
                                break;
                            }
                        } else if (gid.value === 0x9B) {
                            blockDur = readUint(bytes, gp, ge);
                        }
                        gp = ge;
                    }
                    if (isOurTrack && blockSlice) {
                        processSubtitleBlock(blockSlice, blockDur, currentClusterTimeMs, tsScale, sid);
                    }
                }

                pos = elemEnd;
                lastGoodAbsOffset = absChunkStart + pos;
            }

            if (sawClusterTime > bufferedUntilMs) {
                bufferedUntilMs = sawClusterTime;
            }
            // Guarantee forward progress even on corrupted/unexpected bytes
            if (lastGoodAbsOffset <= absChunkStart) {
                lastGoodAbsOffset = absChunkStart + Math.max(1, len - 16);
                return { nextOffset: lastGoodAbsOffset, stillNeedSync: true };
            }
            return { nextOffset: lastGoodAbsOffset, stillNeedSync: false };
        }

        function findByteOffsetForTime(targetMs) {
            var safeMs = Math.max(0, targetMs - 4000);
            if (cuesIndex.length > 0) {
                var lo = 0;
                var hi = cuesIndex.length - 1;
                var best = 0;
                while (lo <= hi) {
                    var mid = (lo + hi) >> 1;
                    if (cuesIndex[mid].timeMs <= safeMs) {
                        best = mid;
                        lo = mid + 1;
                    } else {
                        hi = mid - 1;
                    }
                }
                return { offset: cuesIndex[best].byteOffset, needSync: false };
            }
            var startOff = (mkvMeta && mkvMeta.firstClusterOffset > 0) ? mkvMeta.firstClusterOffset : ((mkvMeta && mkvMeta.segmentDataOffset) || 0);
            if (safeMs < 15000 || !mkvMeta || !mkvMeta.totalSize || totalDurationMs <= 0) {
                return { offset: startOff, needSync: startOff === 0 };
            }
            var dataBytes = Math.max(0, mkvMeta.totalSize - startOff);
            var ratio = Math.max(0, Math.min(0.98, safeMs / totalDurationMs));
            var est = startOff + Math.floor(dataBytes * ratio);
            return { offset: est, needSync: true };
        }

        var needSyncNext = false;

        function pumpNextChunk(sid) {
            if (!active || sid !== sessionId || isFetching) return;
            if (mkvMeta && mkvMeta.totalSize > 0 && scanByteOffset >= mkvMeta.totalSize) return;
            if (bufferedUntilMs >= lastPosMs + BUFFER_AHEAD_MS) return;

            var fetchStart = scanByteOffset;
            var useSync = needSyncNext;
            fetchRange(fetchStart, CHUNK_BYTES, sid, function (bytes) {
                if (!active || sid !== sessionId || !bytes || bytes.length === 0) return;
                var step = parseChunk(bytes, fetchStart, useSync, sid);
                scanByteOffset = step.nextOffset;
                needSyncNext = !!step.stillNeedSync;

                // Keep pumping gently if we still haven't reached buffer target ahead of playback
                if (active && sid === sessionId && bufferedUntilMs < lastPosMs + BUFFER_AHEAD_MS &&
                    (!mkvMeta || !mkvMeta.totalSize || scanByteOffset < mkvMeta.totalSize)) {
                    setTimeout(function () { pumpNextChunk(sid); }, 400);
                }
            });
        }

        function jumpAndPump(targetMs, sid) {
            abortInFlight();
            extractedCues = [];
            bufferedUntilMs = -1;
            windowStartMs = -1;
            currentClusterTimeMs = Math.max(0, targetMs - 4000);
            var loc = findByteOffsetForTime(targetMs);
            scanByteOffset = loc.offset;
            needSyncNext = loc.needSync;
            pumpNextChunk(sid);
        }

        function loadCuesIndexThenPump(initialMs, sid) {
            if (cuesIndexLoaded) {
                jumpAndPump(initialMs, sid);
                return;
            }
            var tsScale = (mkvMeta && mkvMeta.timestampScale) || 1000000;
            var segOff = (mkvMeta && mkvMeta.segmentDataOffset) || 0;

            if (mkvMeta && mkvMeta.cuesOffset > 0) {
                fetchRange(mkvMeta.cuesOffset, 524288, sid, function (bytes) {
                    if (!active || sid !== sessionId) return;
                    if (bytes) {
                        cuesIndex = parseCuesElement(bytes, segOff, tsScale);
                    }
                    cuesIndexLoaded = true;
                    jumpAndPump(lastPosMs || initialMs, sid);
                });
                return;
            }
            // Fallback: peek last 256 KB of file where most MKV muxers place Cues
            if (mkvMeta && mkvMeta.totalSize > 524288) {
                var tailStart = mkvMeta.totalSize - 262144;
                fetchRange(tailStart, 262144, sid, function (bytes) {
                    if (!active || sid !== sessionId) return;
                    if (bytes) {
                        cuesIndex = parseCuesElement(bytes, segOff, tsScale);
                    }
                    cuesIndexLoaded = true;
                    jumpAndPump(lastPosMs || initialMs, sid);
                });
                return;
            }
            cuesIndexLoaded = true;
            jumpAndPump(initialMs, sid);
        }

        return {
            start: function (url, meta, trackInfo, initialPosMs, durationMs, onCueCb) {
                sessionId++;
                var sid = sessionId;
                abortInFlight();
                var sameFile = (rawUrl === url && mkvMeta === meta);
                rawUrl = url;
                mkvMeta = meta;
                targetTrack = trackInfo;
                totalDurationMs = durationMs || (meta && meta.durationMs) || 0;
                lastPosMs = initialPosMs || 0;
                onNewCueCb = onCueCb || null;
                active = true;
                if (!sameFile) {
                    cuesIndex = [];
                    cuesIndexLoaded = false;
                }
                loadCuesIndexThenPump(lastPosMs, sid);
            },

            stop: function () {
                sessionId++;
                active = false;
                abortInFlight();
                extractedCues = [];
                bufferedUntilMs = -1;
                windowStartMs = -1;
            },

            isActive: function () {
                return active;
            },

            onTimeUpdate: function (posMs, durationMs) {
                if (!active) return;
                lastPosMs = posMs || 0;
                if (durationMs && durationMs > 0) totalDurationMs = durationMs;

                // Detect significant seek outside our scanned window
                if (windowStartMs >= 0 && bufferedUntilMs >= 0) {
                    if (lastPosMs < windowStartMs - 5000 || lastPosMs > bufferedUntilMs + 15000) {
                        jumpAndPump(lastPosMs, sessionId);
                        return;
                    }
                }
                if (!isFetching && cuesIndexLoaded && bufferedUntilMs < lastPosMs + BUFFER_AHEAD_MS) {
                    pumpNextChunk(sessionId);
                }
            },

            onSeek: function (targetMs) {
                if (!active) return;
                lastPosMs = targetMs || 0;
                if (!cuesIndexLoaded) return;
                if (windowStartMs >= 0 && bufferedUntilMs >= 0 && lastPosMs >= windowStartMs && lastPosMs <= bufferedUntilMs) {
                    return;
                }
                jumpAndPump(lastPosMs, sessionId);
            },

            getCueAt: function (posMs) {
                if (!active || extractedCues.length === 0) return '';
                var lines = [];
                for (var i = 0; i < extractedCues.length; i++) {
                    var c = extractedCues[i];
                    if (posMs >= c.start && posMs <= c.end) {
                        lines.push(c.text);
                    }
                }
                return lines.join('\n');
            }
        };
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.createMkvSubtitleExtractor = createMkvSubtitleExtractor;
})(typeof window !== 'undefined' ? window : globalThis);
