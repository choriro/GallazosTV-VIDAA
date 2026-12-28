(function (global) {
    'use strict';

    var PROBE_BYTES = 262144; // 256 KB covers MKV EBML Tracks/Info/SeekHead & faststart MP4 moov
    var PROBE_TIMEOUT_MS = 9000;
    var cache = {};

    function decodeUtf8(bytes, start, end) {
        var slice = [];
        for (var i = start; i < end; i++) {
            if (bytes[i] === 0) break;
            slice.push(bytes[i]);
        }
        if (slice.length === 0) return '';
        if (typeof TextDecoder !== 'undefined') {
            try {
                return new TextDecoder('utf-8').decode(new Uint8Array(slice)).trim();
            } catch (e) {}
        }
        var raw = '';
        for (var j = 0; j < slice.length; j++) {
            raw += String.fromCharCode(slice[j]);
        }
        try {
            return decodeURIComponent(escape(raw)).trim();
        } catch (e2) {
            return raw.trim();
        }
    }

    function readAscii(bytes, start, end) {
        var s = '';
        for (var i = start; i < end; i++) {
            var b = bytes[i];
            if (b === 0) break;
            if (b >= 32 && b <= 126) s += String.fromCharCode(b);
        }
        return s.trim();
    }

    function readUint(bytes, start, end) {
        var val = 0;
        for (var i = start; i < end; i++) {
            val = val * 256 + bytes[i];
        }
        return val;
    }

    function readFloat(bytes, start, end) {
        var len = end - start;
        if (len !== 4 && len !== 8) return 0;
        try {
            var dv = new DataView(bytes.buffer, bytes.byteOffset + start, len);
            return len === 4 ? dv.getFloat32(0, false) : dv.getFloat64(0, false);
        } catch (e) {
            return 0;
        }
    }

    // Read EBML Variable Size Integer (VINT)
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
            for (var i = 0; i < len; i++) {
                idVal = idVal * 256 + bytes[pos + i];
            }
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

    function parseMkvTrackEntry(bytes, start, end) {
        // Per Matroska EBML spec, Language (0x22B59C) defaults to 'eng' when omitted
        var entry = {
            trackNumber: 0,
            trackType: 0,
            name: '',
            lang: 'eng',
            langBcp47: '',
            codecId: '',
            forced: false,
            isDefault: true,
            channels: 0,
            compAlgo: -1,
            compSettings: null
        };
        var pos = start;
        while (pos < end) {
            var idObj = readVint(bytes, pos, end, true);
            if (!idObj) break;
            pos += idObj.length;
            var szObj = readVint(bytes, pos, end, false);
            if (!szObj) break;
            pos += szObj.length;
            var childEnd = szObj.unknown ? end : Math.min(end, pos + szObj.value);
            var id = idObj.value;

            if (id === 0xD7) {
                entry.trackNumber = readUint(bytes, pos, childEnd);
            } else if (id === 0x83) {
                entry.trackType = readUint(bytes, pos, childEnd);
            } else if (id === 0x88) {
                entry.isDefault = readUint(bytes, pos, childEnd) !== 0;
            } else if (id === 0x55AA) {
                entry.forced = readUint(bytes, pos, childEnd) !== 0;
            } else if (id === 0x536E) {
                entry.name = decodeUtf8(bytes, pos, childEnd);
            } else if (id === 0x22B59C) {
                entry.lang = readAscii(bytes, pos, childEnd);
            } else if (id === 0x22B59D) {
                entry.langBcp47 = readAscii(bytes, pos, childEnd);
            } else if (id === 0x86) {
                entry.codecId = readAscii(bytes, pos, childEnd);
            } else if (id === 0xE1) {
                // Audio master element
                var apos = pos;
                while (apos < childEnd) {
                    var aid = readVint(bytes, apos, childEnd, true);
                    if (!aid) break;
                    apos += aid.length;
                    var asz = readVint(bytes, apos, childEnd, false);
                    if (!asz) break;
                    apos += asz.length;
                    var aEnd = asz.unknown ? childEnd : Math.min(childEnd, apos + asz.value);
                    if (aid.value === 0x9F) {
                        entry.channels = readUint(bytes, apos, aEnd);
                    }
                    apos = aEnd;
                }
            } else if (id === 0x6D80) {
                // ContentEncodings -> ContentEncoding (0x6240) -> ContentCompression (0x5034)
                var epos = pos;
                while (epos < childEnd) {
                    var eid = readVint(bytes, epos, childEnd, true);
                    if (!eid) break;
                    epos += eid.length;
                    var esz = readVint(bytes, epos, childEnd, false);
                    if (!esz) break;
                    epos += esz.length;
                    var eEnd = esz.unknown ? childEnd : Math.min(childEnd, epos + esz.value);
                    if (eid.value === 0x6240) {
                        var cpos = epos;
                        while (cpos < eEnd) {
                            var cid = readVint(bytes, cpos, eEnd, true);
                            if (!cid) break;
                            cpos += cid.length;
                            var csz = readVint(bytes, cpos, eEnd, false);
                            if (!csz) break;
                            cpos += csz.length;
                            var cEnd = csz.unknown ? eEnd : Math.min(eEnd, cpos + csz.value);
                            if (cid.value === 0x5034) {
                                // Default ContentCompAlgo is 0 (zlib) if ContentCompression element is present
                                entry.compAlgo = 0;
                                var ppos = cpos;
                                while (ppos < cEnd) {
                                    var pid = readVint(bytes, ppos, cEnd, true);
                                    if (!pid) break;
                                    ppos += pid.length;
                                    var psz = readVint(bytes, ppos, cEnd, false);
                                    if (!psz) break;
                                    ppos += psz.length;
                                    var pEnd = psz.unknown ? cEnd : Math.min(cEnd, ppos + psz.value);
                                    if (pid.value === 0x4254) {
                                        entry.compAlgo = readUint(bytes, ppos, pEnd);
                                    } else if (pid.value === 0x4255) {
                                        entry.compSettings = bytes.slice(ppos, pEnd);
                                    }
                                    ppos = pEnd;
                                }
                            }
                            cpos = cEnd;
                        }
                    }
                    epos = eEnd;
                }
            }
            pos = childEnd;
        }
        return entry;
    }

    function parseMkvTracksPayload(bytes, start, end, audioOut, subsOut) {
        var tpos = start;
        while (tpos < end) {
            var tid = readVint(bytes, tpos, end, true);
            if (!tid) break;
            tpos += tid.length;
            var tsz = readVint(bytes, tpos, end, false);
            if (!tsz) break;
            tpos += tsz.length;
            var tEnd = tsz.unknown ? end : Math.min(end, tpos + tsz.value);
            if (tid.value === 0xAE) {
                var tr = parseMkvTrackEntry(bytes, tpos, tEnd);
                var bcp = (tr.langBcp47 && tr.langBcp47.toLowerCase() !== 'und') ? tr.langBcp47 : '';
                var iso = (tr.lang && tr.lang.toLowerCase() !== 'und') ? tr.lang : '';
                var chosenLang = bcp || iso || '';
                var item = {
                    trackNumber: tr.trackNumber,
                    name: tr.name,
                    language: chosenLang,
                    codec: tr.codecId,
                    forced: tr.forced,
                    isDefault: tr.isDefault,
                    channels: tr.channels,
                    compAlgo: tr.compAlgo,
                    compSettings: tr.compSettings
                };
                if (tr.trackType === 2) audioOut.push(item);
                else if (tr.trackType === 17) subsOut.push(item);
            }
            tpos = tEnd;
        }
    }

    function parseMkvInfoPayload(bytes, start, end) {
        var timestampScale = 1000000;
        var rawDuration = 0;
        var pos = start;
        while (pos < end) {
            var idObj = readVint(bytes, pos, end, true);
            if (!idObj) break;
            pos += idObj.length;
            var szObj = readVint(bytes, pos, end, false);
            if (!szObj) break;
            pos += szObj.length;
            var childEnd = szObj.unknown ? end : Math.min(end, pos + szObj.value);
            if (idObj.value === 0x2AD7B1) {
                var ts = readUint(bytes, pos, childEnd);
                if (ts > 0) timestampScale = ts;
            } else if (idObj.value === 0x4489) {
                rawDuration = readFloat(bytes, pos, childEnd);
            }
            pos = childEnd;
        }
        return {
            timestampScale: timestampScale,
            durationMs: rawDuration > 0 ? Math.round((rawDuration * timestampScale) / 1000000) : 0
        };
    }

    function parseMkvSeekHeadPayload(bytes, start, end, seekOut) {
        var pos = start;
        while (pos < end) {
            var idObj = readVint(bytes, pos, end, true);
            if (!idObj) break;
            pos += idObj.length;
            var szObj = readVint(bytes, pos, end, false);
            if (!szObj) break;
            pos += szObj.length;
            var childEnd = szObj.unknown ? end : Math.min(end, pos + szObj.value);
            if (idObj.value === 0x4DBB) {
                var targetId = 0;
                var targetPos = -1;
                var spos = pos;
                while (spos < childEnd) {
                    var sid = readVint(bytes, spos, childEnd, true);
                    if (!sid) break;
                    spos += sid.length;
                    var ssz = readVint(bytes, spos, childEnd, false);
                    if (!ssz) break;
                    spos += ssz.length;
                    var sEnd = ssz.unknown ? childEnd : Math.min(childEnd, spos + ssz.value);
                    if (sid.value === 0x53AB) {
                        targetId = readUint(bytes, spos, sEnd);
                    } else if (sid.value === 0x53AC) {
                        targetPos = readUint(bytes, spos, sEnd);
                    }
                    spos = sEnd;
                }
                if (targetPos >= 0) {
                    if (targetId === 0x1654AE6B && seekOut.tracksPos < 0) seekOut.tracksPos = targetPos;
                    else if (targetId === 0x1549A966 && seekOut.infoPos < 0) seekOut.infoPos = targetPos;
                    else if (targetId === 0x1C53BB6B && seekOut.cuesPos < 0) seekOut.cuesPos = targetPos;
                }
            }
            pos = childEnd;
        }
    }

    function parseMkv(bytes, totalSize) {
        var audio = [];
        var subtitles = [];
        var seekHead = { tracksPos: -1, infoPos: -1, cuesPos: -1 };
        var segmentDataOffset = 0;
        var timestampScale = 1000000;
        var durationMs = 0;
        var firstClusterOffset = -1;
        var foundTracks = false;
        var len = bytes.length;
        var pos = 0;

        while (pos < len) {
            var elemStart = pos;
            var idObj = readVint(bytes, pos, len, true);
            if (!idObj) break;
            pos += idObj.length;
            var szObj = readVint(bytes, pos, len, false);
            if (!szObj) break;
            pos += szObj.length;
            var elemEnd = szObj.unknown ? len : Math.min(len, pos + szObj.value);
            var id = idObj.value;

            if (id === 0x18538067) {
                // Segment: record data start and descend directly into children
                segmentDataOffset = pos;
                continue;
            } else if (id === 0x114D9B74) {
                parseMkvSeekHeadPayload(bytes, pos, elemEnd, seekHead);
            } else if (id === 0x1549A966) {
                var info = parseMkvInfoPayload(bytes, pos, elemEnd);
                timestampScale = info.timestampScale;
                if (info.durationMs > 0) durationMs = info.durationMs;
            } else if (id === 0x1654AE6B) {
                foundTracks = true;
                parseMkvTracksPayload(bytes, pos, elemEnd, audio, subtitles);
            } else if (id === 0x1C53BB6B) {
                if (seekHead.cuesPos < 0 && segmentDataOffset > 0) {
                    seekHead.cuesPos = elemStart - segmentDataOffset;
                }
            } else if (id === 0x1F43B675) {
                firstClusterOffset = elemStart;
                break;
            }
            pos = elemEnd;
        }

        return {
            container: 'mkv',
            audio: audio,
            subtitles: subtitles,
            foundTracks: foundTracks,
            segmentDataOffset: segmentDataOffset,
            timestampScale: timestampScale,
            durationMs: durationMs,
            totalSize: totalSize || 0,
            firstClusterOffset: firstClusterOffset,
            seekHead: seekHead,
            cuesOffset: (segmentDataOffset > 0 && seekHead.cuesPos >= 0) ? (segmentDataOffset + seekHead.cuesPos) : -1
        };
    }

    // ISO-BMFF / MP4 box reader
    function readMp4BoxHeader(bytes, pos, end) {
        if (pos + 8 > end) return null;
        var size = readUint(bytes, pos, pos + 4);
        var type = readAscii(bytes, pos + 4, pos + 8);
        var headerLen = 8;
        if (size === 1) {
            if (pos + 16 > end) return null;
            size = readUint(bytes, pos + 8, pos + 16);
            headerLen = 16;
        } else if (size === 0) {
            size = end - pos;
        }
        if (size < headerLen) return null;
        return {
            type: type,
            headerLen: headerLen,
            rawSize: size,
            dataStart: pos + headerLen,
            boxEnd: Math.min(end, pos + size)
        };
    }

    var GENERIC_MP4_HANDLERS = /^(soundhandler|subtitlehandler|videohandler|textmediahandler|soun|sbtl|text|vide|core media.*|iso media.*|gpac.*|lavf.*)$/i;

    function parseMp4Trak(bytes, start, end, ord) {
        var handler = '';
        var lang = '';
        var name = '';
        var codec = '';
        var channels = 0;

        function walk(pStart, pEnd) {
            var p = pStart;
            while (p + 8 <= pEnd) {
                var box = readMp4BoxHeader(bytes, p, pEnd);
                if (!box) break;
                var ds = box.dataStart;
                var be = box.boxEnd;
                if (box.type === 'mdia' || box.type === 'minf' || box.type === 'stbl' || box.type === 'udta') {
                    walk(ds, be);
                } else if (box.type === 'mdhd' && ds + 22 <= be) {
                    var ver = bytes[ds];
                    var langOff = ver === 1 ? (ds + 32) : (ds + 20);
                    if (langOff + 2 <= be) {
                        var packed = (bytes[langOff] << 8) | bytes[langOff + 1];
                        var c1 = ((packed >> 10) & 0x1F) + 0x60;
                        var c2 = ((packed >> 5) & 0x1F) + 0x60;
                        var c3 = (packed & 0x1F) + 0x60;
                        if (c1 >= 0x61 && c1 <= 0x7A && c2 >= 0x61 && c2 <= 0x7A && c3 >= 0x61 && c3 <= 0x7A) {
                            lang = String.fromCharCode(c1, c2, c3);
                        }
                    }
                } else if (box.type === 'hdlr' && ds + 12 <= be) {
                    handler = readAscii(bytes, ds + 8, ds + 12);
                    if (ds + 24 < be) {
                        var hName = decodeUtf8(bytes, ds + 24, be);
                        if (hName && hName.length > 1 && !GENERIC_MP4_HANDLERS.test(hName)) {
                            name = hName;
                        }
                    }
                } else if (box.type === 'name' && ds < be) {
                    var uName = decodeUtf8(bytes, ds, be);
                    if (uName && !GENERIC_MP4_HANDLERS.test(uName)) name = uName;
                } else if (box.type === 'stsd' && ds + 16 <= be) {
                    codec = readAscii(bytes, ds + 12, ds + 16);
                    if (handler === 'soun' && ds + 34 <= be) {
                        channels = (bytes[ds + 32] << 8) | bytes[ds + 33];
                    }
                }
                p = be;
            }
        }

        walk(start, end);
        return {
            trackNumber: ord,
            handler: handler,
            name: name,
            language: lang,
            codec: codec,
            forced: /forced|forzad/i.test(name),
            isDefault: false,
            channels: channels
        };
    }

    function parseMp4(bytes, totalSize) {
        var audio = [];
        var subtitles = [];
        var pos = 0;
        var len = bytes.length;
        var ord = 0;
        var foundMoov = false;
        var nextTopOffset = 0;
        while (pos + 8 <= len) {
            var box = readMp4BoxHeader(bytes, pos, len);
            if (!box) break;
            if (box.type === 'moov') {
                foundMoov = true;
                var mpos = box.dataStart;
                while (mpos + 8 <= box.boxEnd) {
                    var cbox = readMp4BoxHeader(bytes, mpos, box.boxEnd);
                    if (!cbox) break;
                    if (cbox.type === 'trak') {
                        ord++;
                        var tr = parseMp4Trak(bytes, cbox.dataStart, cbox.boxEnd, ord);
                        if (tr.handler === 'soun') audio.push(tr);
                        else if (tr.handler === 'sbtl' || tr.handler === 'text' || tr.handler === 'subp' || tr.handler === 'clcp') {
                            subtitles.push(tr);
                        }
                    }
                    mpos = cbox.boxEnd;
                }
                break;
            }
            if (pos + box.rawSize > len) {
                nextTopOffset = pos + box.rawSize;
                break;
            }
            pos = box.boxEnd;
        }
        return {
            container: 'mp4',
            foundMoov: foundMoov,
            nextTopOffset: nextTopOffset,
            totalSize: totalSize || 0,
            audio: audio,
            subtitles: subtitles
        };
    }

    function parseBuffer(arrayBuffer, totalSize) {
        if (!arrayBuffer) return null;
        var bytes = new Uint8Array(arrayBuffer);
        if (bytes.length < 16) return null;
        // MKV / WebM EBML magic: 1A 45 DF A3
        if (bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3) {
            return parseMkv(bytes, totalSize);
        }
        // MP4 / MOV magic: bytes 4..7 == 'ftyp' or 'moov'
        var b4 = readAscii(bytes, 4, 8);
        if (b4 === 'ftyp' || b4 === 'moov' || b4 === 'wide' || b4 === 'free' || b4 === 'styp') {
            return parseMp4(bytes, totalSize);
        }
        return null;
    }

    function parseContentRangeTotal(hdr) {
        if (!hdr) return 0;
        var m = /\/(\d+)\s*$/.exec(String(hdr));
        return m ? (parseInt(m[1], 10) || 0) : 0;
    }

    function buildRangeUrl(rawUrl, byteCount) {
        if (global.Gallazos && global.Gallazos.HttpClient && global.Gallazos.HttpClient.hasProxy() && /^https?:\/\//i.test(rawUrl)) {
            return global.Gallazos.HttpClient.proxyUrl(rawUrl, byteCount);
        }
        return rawUrl;
    }

    function fetchRangeBuffer(rawUrl, startByte, byteCount, timeoutMs) {
        return new Promise(function (resolve) {
            var done = false;
            var targetUrl = buildRangeUrl(rawUrl, byteCount);
            var xhr = new XMLHttpRequest();
            var timer = setTimeout(function () {
                if (done) return;
                done = true;
                try { xhr.abort(); } catch (e) {}
                resolve(null);
            }, timeoutMs);

            function finish(result) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve(result || null);
            }

            try {
                xhr.open('GET', targetUrl, true);
                xhr.responseType = 'arraybuffer';
                xhr.setRequestHeader('Range', 'bytes=' + startByte + '-' + (startByte + byteCount - 1));
                xhr.onload = function () {
                    if ((xhr.status === 200 || xhr.status === 206) && xhr.response && xhr.response.byteLength >= 16) {
                        var total = parseContentRangeTotal(xhr.getResponseHeader('Content-Range'));
                        if (!total && xhr.status === 200) {
                            total = parseInt(xhr.getResponseHeader('Content-Length') || '0', 10) || 0;
                        }
                        finish({ buffer: xhr.response, totalSize: total });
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
        });
    }

    function probeUrl(url) {
        if (!url) return Promise.resolve(null);
        if (cache[url]) return Promise.resolve(cache[url]);
        if (/\.m3u8(\?|$)|\.ts(\?|$)/i.test(url)) {
            return Promise.resolve(null);
        }

        return fetchRangeBuffer(url, 0, PROBE_BYTES, PROBE_TIMEOUT_MS).then(function (res) {
            if (!res || !res.buffer) return null;
            var parsed = null;
            try { parsed = parseBuffer(res.buffer, res.totalSize); } catch (e) { parsed = null; }
            if (!parsed) return null;

            // MKV with SeekHead pointing to Tracks beyond first 256 KB (e.g. cover art Attachments or trailing Tracks)
            if (parsed.container === 'mkv' && !parsed.foundTracks && parsed.segmentDataOffset > 0 && parsed.seekHead && parsed.seekHead.tracksPos >= 0) {
                var tracksAbs = parsed.segmentDataOffset + parsed.seekHead.tracksPos;
                return fetchRangeBuffer(url, tracksAbs, 131072, 6000).then(function (tRes) {
                    if (tRes && tRes.buffer) {
                        var tb = new Uint8Array(tRes.buffer);
                        var idObj = readVint(tb, 0, tb.length, true);
                        if (idObj && idObj.value === 0x1654AE6B) {
                            var szObj = readVint(tb, idObj.length, tb.length, false);
                            if (szObj) {
                                var start = idObj.length + szObj.length;
                                var end = szObj.unknown ? tb.length : Math.min(tb.length, start + szObj.value);
                                parseMkvTracksPayload(tb, start, end, parsed.audio, parsed.subtitles);
                                parsed.foundTracks = true;
                            }
                        }
                    }
                    if (parsed.audio.length > 0 || parsed.subtitles.length > 0) {
                        cache[url] = parsed;
                    }
                    return parsed;
                });
            }

            // MP4 with moov atom at end of file
            if (parsed.container === 'mp4' && !parsed.foundMoov && parsed.nextTopOffset > 0) {
                return fetchRangeBuffer(url, parsed.nextTopOffset, PROBE_BYTES * 2, 6000).then(function (tailRes) {
                    if (!tailRes || !tailRes.buffer) return parsed;
                    var tailParsed = null;
                    try { tailParsed = parseMp4(new Uint8Array(tailRes.buffer), res.totalSize); } catch (e2) { tailParsed = null; }
                    if (tailParsed && (tailParsed.audio.length > 0 || tailParsed.subtitles.length > 0)) {
                        cache[url] = tailParsed;
                        return tailParsed;
                    }
                    return parsed;
                });
            }

            if (parsed.audio.length > 0 || parsed.subtitles.length > 0) {
                cache[url] = parsed;
            }
            return parsed;
        });
    }

    var ContainerProbe = {
        parseBuffer: parseBuffer,
        parseMp4: parseMp4,
        probeUrl: probeUrl,
        probe: probeUrl
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.ContainerProbe = ContainerProbe;
})(typeof window !== 'undefined' ? window : globalThis);
