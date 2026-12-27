(function (global) {
    'use strict';

    var PROBE_BYTES = 262144; // 256 KB covers MKV EBML Tracks & faststart MP4 moov
    var PROBE_TIMEOUT_MS = 1600;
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
        // Per Matroska EBML spec & AndroidX Media3 MatroskaExtractor, Language (0x22B59C) defaults to 'eng' when omitted
        var entry = {
            trackNumber: 0,
            trackType: 0,
            name: '',
            lang: 'eng',
            langBcp47: '',
            codecId: '',
            forced: false,
            isDefault: true,
            channels: 0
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
            }
            pos = childEnd;
        }
        return entry;
    }

    function parseMkv(bytes) {
        var audio = [];
        var subtitles = [];
        var len = bytes.length;
        var pos = 0;

        while (pos < len) {
            var idObj = readVint(bytes, pos, len, true);
            if (!idObj) break;
            pos += idObj.length;
            var szObj = readVint(bytes, pos, len, false);
            if (!szObj) break;
            pos += szObj.length;
            var elemEnd = szObj.unknown ? len : Math.min(len, pos + szObj.value);
            var id = idObj.value;

            if (id === 0x18538067) {
                // Segment: descend directly into children
                continue;
            } else if (id === 0x1654AE6B) {
                // Tracks master element
                var tpos = pos;
                while (tpos < elemEnd) {
                    var tid = readVint(bytes, tpos, elemEnd, true);
                    if (!tid) break;
                    tpos += tid.length;
                    var tsz = readVint(bytes, tpos, elemEnd, false);
                    if (!tsz) break;
                    tpos += tsz.length;
                    var tEnd = tsz.unknown ? elemEnd : Math.min(elemEnd, tpos + tsz.value);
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
                            channels: tr.channels
                        };
                        if (tr.trackType === 2) audio.push(item);
                        else if (tr.trackType === 17) subtitles.push(item);
                    }
                    tpos = tEnd;
                }
                break;
            } else if (id === 0x1F43B675) {
                // Cluster reached: header finished
                break;
            }
            pos = elemEnd;
        }

        return { container: 'mkv', audio: audio, subtitles: subtitles };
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

    function parseMp4(bytes) {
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
        return { container: 'mp4', foundMoov: foundMoov, nextTopOffset: nextTopOffset, audio: audio, subtitles: subtitles };
    }

    function parseBuffer(arrayBuffer) {
        if (!arrayBuffer) return null;
        var bytes = new Uint8Array(arrayBuffer);
        if (bytes.length < 16) return null;
        // MKV / WebM EBML magic: 1A 45 DF A3
        if (bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3) {
            return parseMkv(bytes);
        }
        // MP4 / MOV magic: bytes 4..7 == 'ftyp' or 'moov'
        var b4 = readAscii(bytes, 4, 8);
        if (b4 === 'ftyp' || b4 === 'moov' || b4 === 'wide' || b4 === 'free' || b4 === 'styp') {
            return parseMp4(bytes);
        }
        return null;
    }

    function binaryStringToBuffer(str, maxBytes) {
        if (!str) return null;
        var len = Math.min(str.length, maxBytes);
        if (len < 16) return null;
        var arr = new Uint8Array(len);
        for (var i = 0; i < len; i++) {
            arr[i] = str.charCodeAt(i) & 0xFF;
        }
        return arr.buffer;
    }

    function fetchRangeBuffer(targetUrl, startByte, byteCount, timeoutMs) {
        return new Promise(function (resolve) {
            var done = false;
            var xhr = new XMLHttpRequest();
            var timer = setTimeout(function () {
                if (done) return;
                var partial = null;
                try {
                    if (xhr.responseText && xhr.responseText.length >= 64) {
                        partial = binaryStringToBuffer(xhr.responseText, byteCount);
                    }
                } catch (e0) {}
                done = true;
                try { xhr.abort(); } catch (e) {}
                resolve(partial);
            }, timeoutMs);

            function finish(buf) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve(buf || null);
            }

            try {
                xhr.open('GET', targetUrl, true);
                if (xhr.overrideMimeType) {
                    xhr.overrideMimeType('text/plain; charset=x-user-defined');
                }
                xhr.setRequestHeader('Range', 'bytes=' + startByte + '-' + (startByte + byteCount - 1));
                xhr.onprogress = function () {
                    if (done) return;
                    try {
                        // If server ignored Range (HTTP 200) and is streaming the full file, stop as soon as we have byteCount
                        if (xhr.status === 200 && xhr.responseText && xhr.responseText.length >= byteCount) {
                            var buf = binaryStringToBuffer(xhr.responseText, byteCount);
                            try { xhr.abort(); } catch (e) {}
                            finish(buf);
                        }
                    } catch (e2) {}
                };
                xhr.onload = function () {
                    if (xhr.status === 200 || xhr.status === 206) {
                        finish(binaryStringToBuffer(xhr.responseText, byteCount * 2));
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

    var ContainerProbe = {
        parseBuffer: parseBuffer,
        parseMp4: parseMp4,

        probeUrl: function (url) {
            if (!url) return Promise.resolve(null);
            if (cache[url]) return Promise.resolve(cache[url]);
            if (/\.m3u8(\?|$)|\.ts(\?|$)/i.test(url)) {
                return Promise.resolve(null);
            }

            var targetUrl = url;
            if (global.Gallazos && global.Gallazos.HttpClient && global.Gallazos.HttpClient.isLocalDev() && /^https?:\/\//i.test(url)) {
                targetUrl = global.Gallazos.HttpClient.proxyUrl(url);
            }

            return fetchRangeBuffer(targetUrl, 0, PROBE_BYTES, PROBE_TIMEOUT_MS).then(function (buf) {
                if (!buf) return null;
                var parsed = null;
                try { parsed = parseBuffer(buf); } catch (e) { parsed = null; }
                if (parsed && parsed.container === 'mp4' && !parsed.foundMoov && parsed.nextTopOffset > 0) {
                    return fetchRangeBuffer(targetUrl, parsed.nextTopOffset, PROBE_BYTES * 2, 1200).then(function (tailBuf) {
                        if (!tailBuf) return parsed;
                        var tailParsed = null;
                        try { tailParsed = parseMp4(new Uint8Array(tailBuf)); } catch (e2) { tailParsed = null; }
                        if (tailParsed && (tailParsed.audio.length > 0 || tailParsed.subtitles.length > 0)) {
                            cache[url] = tailParsed;
                            return tailParsed;
                        }
                        return parsed;
                    });
                }
                if (parsed && (parsed.audio.length > 0 || parsed.subtitles.length > 0)) {
                    cache[url] = parsed;
                }
                return parsed;
            });
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.ContainerProbe = ContainerProbe;
})(typeof window !== 'undefined' ? window : globalThis);
