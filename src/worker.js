// GallazosTV VIDAA OS — Cloudflare Worker (Edge-Cached Static Assets + CORS/HLS/Range/Raw-IP Proxy)
// Uses Cloudflare's official `cloudflare:sockets` TCP API to seamlessly follow
// Xtream IPTV 302 redirects to raw IPv4 media balancers (e.g. http://<IP>:25461/...)
// that standard Workers fetch() rejects with error 1003.

import { connect } from 'cloudflare:sockets';

const STATIC_ORIGINS = [
    'https://raw.githubusercontent.com/choriro/GallazosTV-VIDAA/main/public',
    'https://choriro.github.io/GallazosTV-VIDAA',
    'https://cdn.jsdelivr.net/gh/choriro/GallazosTV-VIDAA@main/public'
];

const WEB_BROWSER_HOSTS = [
    'rottentomatoes.com',
    'espn.com',
    'mlb.com',
    'futbolenvivomexico.com',
    'futbolenvivousa.com',
    'futbolenlatv.com',
    'wheresthematch.com',
    'ondebola.com',
    'themoviedb.org',
    'opensubtitles.com'
];

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VLC_UA = 'VLC/3.0.20 LibVLC/3.0.20';
const ALT_PLAYER_UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 ExoPlayer/1.5';
const XTREAM_UA = 'okhttp/4.12.0';

function corsHeaders(extra) {
    const h = new Headers({
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Expose-Headers': 'Content-Type, Content-Length, Content-Range, Accept-Ranges'
    });
    if (extra) {
        for (const [k, v] of Object.entries(extra)) {
            if (v !== undefined && v !== null) h.set(k, String(v));
        }
    }
    return h;
}

function contentTypeForPath(pathname) {
    const p = pathname.toLowerCase();
    if (p.endsWith('.html')) return 'text/html; charset=utf-8';
    if (p.endsWith('.js')) return 'application/javascript; charset=utf-8';
    if (p.endsWith('.css')) return 'text/css; charset=utf-8';
    if (p.endsWith('.json')) return 'application/json; charset=utf-8';
    if (p.endsWith('.png')) return 'image/png';
    if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg';
    if (p.endsWith('.svg')) return 'image/svg+xml';
    if (p.endsWith('.ico')) return 'image/x-icon';
    return 'application/octet-stream';
}

function isIpv4Literal(hostname) {
    return /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(String(hostname || ''));
}

function isBlockedPrivateHost(hostname) {
    const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (!h) return true;
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
    if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
    if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^0\./.test(h)) return true;
    const m172 = /^172\.(\d+)\./.exec(h);
    if (m172) {
        const oct = parseInt(m172[1], 10);
        if (oct >= 16 && oct <= 31) return true;
    }
    return false;
}

function selectUserAgent(targetUrl, hostname, useAltUa) {
    if (useAltUa) return ALT_PLAYER_UA;
    const lowHost = (hostname || '').toLowerCase();
    for (let i = 0; i < WEB_BROWSER_HOSTS.length; i++) {
        if (lowHost === WEB_BROWSER_HOSTS[i] || lowHost.endsWith('.' + WEB_BROWSER_HOSTS[i])) {
            return CHROME_UA;
        }
    }
    if (targetUrl.toLowerCase().includes('player_api.php')) {
        return XTREAM_UA;
    }
    return VLC_UA;
}

function rewriteM3u8Text(playlistText, baseUrl, altFlag) {
    const lines = playlistText.split(/\r?\n/);
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed) {
            out.push('');
        } else if (trimmed.startsWith('#')) {
            out.push(line.replace(/URI="([^"]+)"/g, (_m, uri) => {
                try {
                    const abs = new URL(uri, baseUrl).toString();
                    return 'URI="/__proxy__?url=' + encodeURIComponent(abs) + altFlag + '"';
                } catch {
                    return _m;
                }
            }));
        } else {
            try {
                const abs = new URL(trimmed, baseUrl).toString();
                out.push('/__proxy__?url=' + encodeURIComponent(abs) + altFlag);
            } catch {
                out.push(line);
            }
        }
    }
    return out.join('\n') + '\n';
}

function concatBytes(a, b) {
    if (!a || a.byteLength === 0) return b;
    if (!b || b.byteLength === 0) return a;
    const out = new Uint8Array(a.byteLength + b.byteLength);
    out.set(a, 0);
    out.set(b, a.byteLength);
    return out;
}

function findDoubleCrlf(buf) {
    for (let i = 0; i <= buf.byteLength - 4; i++) {
        if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) {
            return i;
        }
    }
    return -1;
}

function findCrlf(buf, start) {
    for (let i = start; i <= buf.byteLength - 2; i++) {
        if (buf[i] === 13 && buf[i + 1] === 10) return i;
    }
    return -1;
}

// --- Zero-shift Matroska (MKV) EBML Audio Track Reordering ---
// Moves the chosen audio TrackEntry (0xAE) to the FIRST audio slot inside Tracks (0x1654AE6B),
// sets its FlagDefault (0x88) to 1 and other audio tracks' FlagDefault to 0, while preserving
// ALL TrackEntry elements and the EXACT SAME BYTE LENGTH (0 bytes added/removed) so FFmpeg
// never hits demuxer seek errors on SimpleBlocks and SeekHead/Cues/Range offsets stay 100% intact.
function readEbmlVint(bytes, pos, limit, keepMarker) {
    if (pos >= limit) return null;
    const b0 = bytes[pos];
    if (b0 === 0) return null;
    let mask = 0x80;
    let len = 1;
    while (len <= 8 && (b0 & mask) === 0) {
        mask >>= 1;
        len++;
    }
    if (len > 8 || pos + len > limit) return null;
    if (keepMarker) {
        let idVal = 0;
        for (let i = 0; i < len; i++) idVal = idVal * 256 + bytes[pos + i];
        return { value: idVal, length: len, unknown: false };
    }
    const first = b0 & (mask - 1);
    let val = first;
    let allOnes = (first === (mask - 1));
    for (let k = 1; k < len; k++) {
        const bk = bytes[pos + k];
        val = val * 256 + bk;
        if (bk !== 0xFF) allOnes = false;
    }
    return { value: allOnes ? -1 : val, length: len, unknown: allOnes };
}

function readEbmlUint(bytes, start, end) {
    let v = 0;
    for (let i = start; i < end; i++) v = v * 256 + bytes[i];
    return v;
}

// Returns { status: 'patched' | 'unchanged' | 'need_more', neededBytes?: number }
function patchMkvAudioHeaderInPlace(buf, keepTrackNum) {
    const len = buf.byteLength;
    if (len < 16) return { status: 'need_more', neededBytes: 64 };
    if (buf[0] !== 0x1A || buf[1] !== 0x45 || buf[2] !== 0xDF || buf[3] !== 0xA3) {
        return { status: 'unchanged' };
    }

    let pos = 0;
    while (pos < len) {
        const idObj = readEbmlVint(buf, pos, len, true);
        if (!idObj) return { status: 'need_more', neededBytes: len + 4096 };
        pos += idObj.length;
        const szObj = readEbmlVint(buf, pos, len, false);
        if (!szObj) return { status: 'need_more', neededBytes: len + 4096 };
        pos += szObj.length;
        const id = idObj.value;

        if (id === 0x18538067) {
            // Segment: descend into children
            continue;
        }
        if (id === 0x1F43B675) {
            // Cluster reached before Tracks
            return { status: 'unchanged' };
        }
        if (id === 0x1654AE6B) {
            // Tracks element found
            const tracksEnd = szObj.unknown ? len : (pos + szObj.value);
            if (!szObj.unknown && tracksEnd > len) {
                return { status: 'need_more', neededBytes: tracksEnd };
            }
            const limit = Math.min(len, tracksEnd);
            const children = [];
            const audioChildren = [];
            let firstAudioChildIdx = -1;
            let tpos = pos;
            while (tpos < limit) {
                const childStart = tpos;
                const tid = readEbmlVint(buf, tpos, limit, true);
                if (!tid) break;
                tpos += tid.length;
                const tsz = readEbmlVint(buf, tpos, limit, false);
                if (!tsz) break;
                tpos += tsz.length;
                const tEnd = tsz.unknown ? limit : Math.min(limit, tpos + tsz.value);
                let isAudio = false;
                let trackNumber = 0;
                let flagDefaultRelOff = -1;
                if (tid.value === 0xAE && !tsz.unknown) {
                    let trackType = 0;
                    let epos = tpos;
                    while (epos < tEnd) {
                        const eid = readEbmlVint(buf, epos, tEnd, true);
                        if (!eid) break;
                        epos += eid.length;
                        const esz = readEbmlVint(buf, epos, tEnd, false);
                        if (!esz) break;
                        epos += esz.length;
                        const eEnd = esz.unknown ? tEnd : Math.min(tEnd, epos + esz.value);
                        if (eid.value === 0xD7) trackNumber = readEbmlUint(buf, epos, eEnd);
                        else if (eid.value === 0x83) trackType = readEbmlUint(buf, epos, eEnd);
                        else if (eid.value === 0x88 && (eEnd - epos) === 1) flagDefaultRelOff = epos - childStart;
                        epos = eEnd;
                    }
                    if (trackType === 2 && trackNumber > 0) {
                        isAudio = true;
                        if (firstAudioChildIdx < 0) firstAudioChildIdx = children.length;
                    }
                }
                const entry = {
                    start: childStart,
                    end: tEnd,
                    isAudio,
                    trackNumber,
                    flagDefaultRelOff
                };
                children.push(entry);
                if (isAudio) audioChildren.push(entry);
                tpos = tEnd;
            }
            const trailingStart = tpos;
            const targetAudio = audioChildren.find(e => e.trackNumber === keepTrackNum);
            if (targetAudio && audioChildren.length > 1) {
                const payloadLen = limit - pos;
                const rebuilt = new Uint8Array(payloadLen);
                let outOff = 0;

                const appendChild = (ch, forceDefaultVal) => {
                    const slice = buf.slice(ch.start, ch.end);
                    if (forceDefaultVal !== null && ch.flagDefaultRelOff >= 0 && ch.flagDefaultRelOff < slice.byteLength) {
                        slice[ch.flagDefaultRelOff] = forceDefaultVal;
                    }
                    rebuilt.set(slice, outOff);
                    outOff += slice.byteLength;
                };

                // 1. Non-audio children before the first audio track (e.g. CRC-32, Video)
                for (let i = 0; i < firstAudioChildIdx; i++) {
                    if (!children[i].isAudio) appendChild(children[i], null);
                }
                // 2. Chosen audio TrackEntry FIRST with FlagDefault = 1
                appendChild(targetAudio, 1);
                // 3. All other audio TrackEntry elements with FlagDefault = 0
                for (let i = 0; i < audioChildren.length; i++) {
                    if (audioChildren[i] !== targetAudio) appendChild(audioChildren[i], 0);
                }
                // 4. Remaining non-audio children after the first audio track (e.g. Subtitles)
                for (let i = firstAudioChildIdx; i < children.length; i++) {
                    if (!children[i].isAudio) appendChild(children[i], null);
                }
                // 5. Any unparsed trailing bytes (if any) to guarantee exact byte-length preservation
                if (trailingStart < limit) {
                    rebuilt.set(buf.subarray(trailingStart, limit), outOff);
                    outOff += (limit - trailingStart);
                }
                if (outOff === payloadLen) {
                    buf.set(rebuilt, pos);
                    return { status: 'patched' };
                }
            }
            return { status: 'unchanged' };
        }
        if (szObj.unknown) return { status: 'unchanged' };
        const nextPos = pos + szObj.value;
        if (nextPos > len) {
            return { status: 'need_more', neededBytes: nextPos + 4096 };
        }
        pos = nextPos;
    }
    return { status: 'need_more', neededBytes: len + 8192 };
}

// Streaming HTTP/1.1 client over Cloudflare Workers official TCP socket API (`cloudflare:sockets`).
// Handles raw public IPv4 URLs (including non-standard IPTV ports like 25461), Range 206, and chunked transfer decoding.
async function socketHttpFetch(targetUrl, method, headersObj, timeoutMs) {
    const u = new URL(targetUrl);
    if (isBlockedPrivateHost(u.hostname)) {
        throw new Error('Blocked private host');
    }
    const isHttps = u.protocol === 'https:';
    const port = u.port ? parseInt(u.port, 10) : (isHttps ? 443 : 80);
    if (port === 25) throw new Error('Port 25 blocked');

    const socket = connect(
        { hostname: u.hostname, port },
        { secureTransport: isHttps ? 'on' : 'off', allowHalfOpen: false }
    );

    const pathAndQuery = (u.pathname || '/') + (u.search || '');
    const hostHeader = u.port ? `${u.hostname}:${u.port}` : u.hostname;
    let reqLines = `${method} ${pathAndQuery} HTTP/1.1\r\nHost: ${hostHeader}\r\nConnection: close\r\nAccept-Encoding: identity\r\n`;
    for (const [k, v] of Object.entries(headersObj || {})) {
        if (v !== undefined && v !== null && k.toLowerCase() !== 'accept-encoding') {
            const cleanVal = String(v).replace(/[\r\n]/g, '');
            reqLines += `${k}: ${cleanVal}\r\n`;
        }
    }
    reqLines += '\r\n';

    const hdrTimeout = Math.max(4000, timeoutMs || 15000);
    let timedOut = false;
    const hdrTimer = setTimeout(() => {
        timedOut = true;
        try { socket.close(); } catch {}
    }, hdrTimeout);

    const writer = socket.writable.getWriter();
    await writer.write(new TextEncoder().encode(reqLines));
    writer.releaseLock();

    const reader = socket.readable.getReader();
    let headerBuf = new Uint8Array(0);
    let headerEnd = -1;
    try {
        while (headerEnd === -1) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
                headerBuf = concatBytes(headerBuf, value);
                headerEnd = findDoubleCrlf(headerBuf);
                if (headerBuf.byteLength > 65536) {
                    try { socket.close(); } catch {}
                    throw new Error('HTTP response header too large');
                }
            }
        }
    } finally {
        clearTimeout(hdrTimer);
    }
    if (timedOut) {
        throw new Error('Upstream TCP timeout');
    }
    if (headerEnd === -1) {
        try { socket.close(); } catch {}
        throw new Error('Incomplete HTTP response headers');
    }

    const headStr = new TextDecoder('latin1').decode(headerBuf.subarray(0, headerEnd));
    const initialBody = headerBuf.subarray(headerEnd + 4);
    const lines = headStr.split('\r\n');
    const statusMatch = /^HTTP\/\d+\.\d+\s+(\d{3})/.exec(lines[0] || '');
    const status = statusMatch ? parseInt(statusMatch[1], 10) : 502;
    const respHeaders = new Headers();
    for (let i = 1; i < lines.length; i++) {
        const colon = lines[i].indexOf(':');
        if (colon > 0) {
            const name = lines[i].slice(0, colon).trim();
            const val = lines[i].slice(colon + 1).trim();
            if (name) {
                try { respHeaders.append(name, val); } catch {}
            }
        }
    }

    if (method === 'HEAD' || (status >= 300 && status < 400)) {
        try { await reader.cancel(); } catch {}
        try { socket.close(); } catch {}
        return { status, headers: respHeaders, url: targetUrl, body: null, ok: status >= 200 && status < 300 };
    }

    const isChunked = (respHeaders.get('transfer-encoding') || '').toLowerCase().includes('chunked');
    let bodyStream;

    if (!isChunked) {
        // Release reader lock and pipe socket.readable natively in C++ (zero per-packet JS pull overhead!)
        reader.releaseLock();
        const { readable, writable } = new TransformStream();
        const pipePromise = (async () => {
            try {
                if (initialBody.byteLength > 0) {
                    const w = writable.getWriter();
                    await w.write(initialBody);
                    w.releaseLock();
                }
                await socket.readable.pipeTo(writable);
            } catch {
                try { await writable.abort(); } catch {}
            } finally {
                try { socket.close(); } catch {}
            }
        })();
        bodyStream = readable;
        bodyStream._pipeDone = pipePromise;
    } else {
        // Streaming HTTP/1.1 chunked transfer decoder (preserves pure MPEG-TS / HLS / MP4 bytes)
        let pending = initialBody;
        let state = 'SIZE'; // SIZE | DATA | TRAILING_CRLF | DONE
        let chunkRemaining = 0;

        bodyStream = new ReadableStream({
            async pull(ctrl) {
                try {
                    while (true) {
                        if (state === 'DONE') {
                            try { socket.close(); } catch {}
                            ctrl.close();
                            return;
                        }
                        if (state === 'SIZE') {
                            const nl = findCrlf(pending, 0);
                            if (nl >= 0) {
                                const sizeLine = new TextDecoder('ascii').decode(pending.subarray(0, nl)).split(';')[0].trim();
                                pending = pending.subarray(nl + 2);
                                const sz = parseInt(sizeLine, 16);
                                if (isNaN(sz) || sz <= 0) {
                                    state = 'DONE';
                                    continue;
                                }
                                chunkRemaining = sz;
                                state = 'DATA';
                                continue;
                            }
                        } else if (state === 'DATA') {
                            if (pending.byteLength > 0) {
                                const take = Math.min(chunkRemaining, pending.byteLength);
                                const out = pending.subarray(0, take);
                                pending = pending.subarray(take);
                                chunkRemaining -= take;
                                if (chunkRemaining === 0) state = 'TRAILING_CRLF';
                                ctrl.enqueue(out);
                                return;
                            }
                        } else if (state === 'TRAILING_CRLF') {
                            if (pending.byteLength >= 2) {
                                pending = pending.subarray(2);
                                state = 'SIZE';
                                continue;
                            }
                        }
                        const { done, value } = await reader.read();
                        if (done) {
                            state = 'DONE';
                            continue;
                        }
                        if (value && value.byteLength > 0) {
                            pending = concatBytes(pending, value);
                        }
                    }
                } catch (e) {
                    try { socket.close(); } catch {}
                    ctrl.error(e);
                }
            },
            cancel() {
                try { reader.cancel(); } catch {}
                try { socket.close(); } catch {}
            }
        });
    }

    return {
        status,
        headers: respHeaders,
        url: targetUrl,
        body: bodyStream,
        ok: status >= 200 && status < 300
    };
}

// Unified fetch that follows up to 5 redirects manually and automatically switches to
// `socketHttpFetch` whenever the initial URL or any 302 Location points to a raw public IPv4 address.
async function smartUpstreamFetch(initialUrl, method, forwardHeaders, bodyBuf, timeoutMs) {
    let currentUrl = initialUrl;
    for (let hop = 0; hop < 6; hop++) {
        const u = new URL(currentUrl);
        if (isBlockedPrivateHost(u.hostname)) {
            throw new Error('Blocked private redirect target');
        }

        let resp;
        if (isIpv4Literal(u.hostname) && (method === 'GET' || method === 'HEAD')) {
            const hObj = {};
            forwardHeaders.forEach((v, k) => { hObj[k] = v; });
            resp = await socketHttpFetch(currentUrl, method, hObj, timeoutMs);
        } else {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
                const rawResp = await fetch(currentUrl, {
                    method,
                    headers: forwardHeaders,
                    body: hop === 0 ? bodyBuf : undefined,
                    redirect: 'manual',
                    signal: controller.signal
                });
                clearTimeout(timer);
                resp = {
                    status: rawResp.status,
                    headers: rawResp.headers,
                    url: currentUrl,
                    body: rawResp.body,
                    ok: rawResp.ok
                };
            } catch (err) {
                clearTimeout(timer);
                if (u.port && u.port !== '80' && u.port !== '443' && (method === 'GET' || method === 'HEAD')) {
                    const hObj = {};
                    forwardHeaders.forEach((v, k) => { hObj[k] = v; });
                    resp = await socketHttpFetch(currentUrl, method, hObj, timeoutMs);
                } else {
                    throw err;
                }
            }
        }

        if (resp.status >= 300 && resp.status < 400) {
            const loc = resp.headers.get('location');
            if (!loc) return resp;
            try { if (resp.body) await resp.body.cancel(); } catch {}
            currentUrl = new URL(loc, currentUrl).toString();
            if (resp.status === 303) {
                method = 'GET';
                bodyBuf = undefined;
            }
            continue;
        }
        return resp;
    }
    throw new Error('Too many redirects');
}

async function handleProxy(request, ctx) {
    if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: corsHeaders() });
    }
    if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405, headers: corsHeaders() });
    }

    const reqUrl = new URL(request.url);
    const targetRaw = reqUrl.searchParams.get('url');
    if (!targetRaw) {
        return new Response(JSON.stringify({ error: 'Missing url parameter' }), {
            status: 400,
            headers: corsHeaders({ 'Content-Type': 'application/json' })
        });
    }

    let target;
    try {
        target = new URL(targetRaw);
    } catch {
        return new Response(JSON.stringify({ error: 'Invalid url parameter' }), {
            status: 400,
            headers: corsHeaders({ 'Content-Type': 'application/json' })
        });
    }

    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        return new Response(JSON.stringify({ error: 'Unsupported protocol' }), {
            status: 400,
            headers: corsHeaders({ 'Content-Type': 'application/json' })
        });
    }
    if (isBlockedPrivateHost(target.hostname)) {
        return new Response(JSON.stringify({ error: 'Target host not allowed' }), {
            status: 403,
            headers: corsHeaders({ 'Content-Type': 'application/json' })
        });
    }

    const useAltUa = reqUrl.searchParams.get('alt_ua') === '1' || request.headers.get('X-Alt-UA') === '1';
    const rawTsMode = reqUrl.searchParams.get('raw_ts') === '1';
    const maxBytes = parseInt(reqUrl.searchParams.get('max_bytes') || '0', 10) || 0;
    const audioTrackNum = parseInt(reqUrl.searchParams.get('audio_track') || '0', 10) || 0;
    const lowHost = target.hostname.toLowerCase();
    const isRt = lowHost.includes('rottentomatoes.com');
    const isXtreamApi = target.pathname.toLowerCase().includes('player_api.php');
    const isLiveStream = /\.(ts|m3u8)(\?|$)/i.test(target.pathname) || target.pathname.includes('/live/');
    const isVodStream = !isLiveStream && (
        /\.(mp4|mkv|avi|mov|webm|m4v)(\?|$)/i.test(target.pathname) ||
        target.pathname.includes('/movie/') || target.pathname.includes('/series/')
    );
    const isMediaStream = isLiveStream || isVodStream;

    const forwardHeaders = new Headers();
    forwardHeaders.set('User-Agent', selectUserAgent(target.toString(), target.hostname, useAltUa));
    if (isRt) {
        forwardHeaders.set('Accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8');
        forwardHeaders.set('Accept-Language', 'en-US,en;q=0.9');
    } else {
        const accept = request.headers.get('Accept');
        if (accept) forwardHeaders.set('Accept', accept);
    }

    for (const hName of ['Range', 'Content-Type', 'Authorization', 'Api-Key', 'X-Algolia-Application-Id', 'X-Algolia-API-Key']) {
        const val = request.headers.get(hName);
        if (val) forwardHeaders.set(hName, val);
    }

    // CRITICAL VOD FIX: Cap open-ended Range requests (e.g. `bytes=0-` or `bytes=10977280-`) to
    // bounded HTTP 206 slices (2 MB at offset 0 for instant startup/header, 8 MB for playback).
    // Prevents 60-second idle TCP socket drops ("Network connection lost"), cuts Worker CPU by ~100x,
    // and immediately frees the Xtream IPTV connection slot so seeking & subtitles never stall!
    if (isVodStream && request.method === 'GET' && maxBytes === 0) {
        const rawRange = forwardHeaders.get('Range');
        if (rawRange) {
            const rm = /^bytes\s*=\s*(\d+)\s*-\s*(\d*)\s*$/i.exec(rawRange.trim());
            if (rm) {
                const rStart = parseInt(rm[1], 10);
                const rEnd = rm[2] ? parseInt(rm[2], 10) : -1;
                const capLen = (rStart === 0) ? (2 * 1024 * 1024) : (8 * 1024 * 1024);
                if (rEnd < 0 || (rEnd - rStart + 1) > capLen) {
                    forwardHeaders.set('Range', `bytes=${rStart}-${rStart + capLen - 1}`);
                }
            }
        }
    }

    let bodyBuf = undefined;
    if (request.method === 'POST') {
        bodyBuf = await request.arrayBuffer();
    }

    const timeoutMs = isMediaStream ? 25000 : (isXtreamApi ? 24000 : (lowHost.includes('espn.com') || lowHost.includes('mlb.com') || isRt ? 9000 : 14000));
    const uaAttempts = [forwardHeaders.get('User-Agent')];
    if (isXtreamApi && uaAttempts[0] !== CHROME_UA) {
        uaAttempts.push(CHROME_UA);
    }

    let lastErr = null;
    for (let i = 0; i < uaAttempts.length; i++) {
        try {
            forwardHeaders.set('User-Agent', uaAttempts[i]);
            const upstream = await smartUpstreamFetch(target.toString(), request.method, forwardHeaders, bodyBuf, timeoutMs);

            const upstreamCt = (upstream.headers.get('Content-Type') || '').toLowerCase();
            const finalUrl = upstream.url || target.toString();
            const looksLikeM3u8 = !rawTsMode && request.method === 'GET' && (
                finalUrl.toLowerCase().includes('.m3u8') ||
                target.pathname.toLowerCase().endsWith('.m3u8') ||
                upstreamCt.includes('mpegurl')
            );

            if (looksLikeM3u8 && upstream.ok && upstream.body) {
                const reader = upstream.body.getReader();
                let firstChunk = new Uint8Array(0);
                let firstDone = false;
                while (firstChunk.byteLength < 16 && !firstDone) {
                    const step = await reader.read();
                    if (step.done) { firstDone = true; break; }
                    if (step.value && step.value.byteLength > 0) {
                        firstChunk = concatBytes(firstChunk, step.value);
                    }
                }
                const headText = new TextDecoder('utf-8', { fatal: false }).decode(firstChunk.subarray(0, 512)).replace(/^\uFEFF/, '').trimStart();
                if (headText.startsWith('#EXTM3U')) {
                    const chunks = [firstChunk];
                    let totalLen = firstChunk.byteLength;
                    while (!firstDone && totalLen < 512 * 1024) {
                        const nxt = await reader.read();
                        if (nxt.done) break;
                        if (nxt.value) {
                            chunks.push(nxt.value);
                            totalLen += nxt.value.byteLength;
                        }
                    }
                    const merged = new Uint8Array(totalLen);
                    let off = 0;
                    for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
                    const fullText = new TextDecoder('utf-8', { fatal: false }).decode(merged);
                    const altFlag = useAltUa ? '&alt_ua=1' : '';
                    const rewritten = rewriteM3u8Text(fullText, finalUrl, altFlag);
                    return new Response(rewritten, {
                        status: upstream.status,
                        headers: corsHeaders({
                            'Content-Type': 'application/vnd.apple.mpegurl',
                            'Cache-Control': 'no-store'
                        })
                    });
                }
                const passthrough = new ReadableStream({
                    start(ctrl) {
                        if (firstChunk.byteLength > 0) ctrl.enqueue(firstChunk);
                    },
                    async pull(ctrl) {
                        try {
                            const { done, value } = await reader.read();
                            if (done) ctrl.close();
                            else if (value) ctrl.enqueue(value);
                        } catch (e) {
                            ctrl.error(e);
                        }
                    },
                    cancel() {
                        try { reader.cancel(); } catch {}
                    }
                });
                return new Response(passthrough, {
                    status: upstream.status,
                    headers: corsHeaders({
                        'Content-Type': upstream.headers.get('Content-Type') || 'video/mp2t',
                        'Cache-Control': 'no-store'
                    })
                });
            }

            const outHeaders = corsHeaders({
                'Content-Type': upstream.headers.get('Content-Type') || 'application/octet-stream',
                'Cache-Control': (isXtreamApi || isMediaStream) ? 'no-store' : 'public, max-age=120'
            });
            for (const pass of ['Content-Range', 'Accept-Ranges']) {
                const v = upstream.headers.get(pass);
                if (v) outHeaders.set(pass, v);
            }

            if (maxBytes > 0 && upstream.body) {
                const reader = upstream.body.getReader();
                const chunks = [];
                let total = 0;
                while (total < maxBytes) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (value) {
                        const remain = maxBytes - total;
                        chunks.push(value.byteLength > remain ? value.subarray(0, remain) : value);
                        total += Math.min(value.byteLength, remain);
                    }
                }
                try { await reader.cancel(); } catch {}
                const merged = new Uint8Array(total);
                let offset = 0;
                for (const c of chunks) {
                    merged.set(c, offset);
                    offset += c.byteLength;
                }
                outHeaders.set('Content-Length', String(merged.byteLength));
                return new Response(merged, { status: upstream.status, headers: outHeaders });
            }

            const cl = upstream.headers.get('Content-Length');
            if (cl) outHeaders.set('Content-Length', cl);
            if (ctx && upstream.body && upstream.body._pipeDone) {
                ctx.waitUntil(upstream.body._pipeDone);
            }

            // Zero-shift MKV audio track selection (when requested via &audio_track=<N> and response starts at byte 0)
            const reqRange = request.headers.get('Range') || '';
            const startsAtZero = !reqRange || /^bytes\s*=\s*0-/i.test(reqRange);
            if (audioTrackNum > 0 && startsAtZero && request.method === 'GET' && upstream.ok && upstream.body) {
                const reader = upstream.body.getReader();
                let prefix = new Uint8Array(0);
                let streamDone = false;
                const MAX_PATCH_SCAN = 524288;
                while (!streamDone && prefix.byteLength < MAX_PATCH_SCAN) {
                    const step = await reader.read();
                    if (step.done) { streamDone = true; break; }
                    if (step.value && step.value.byteLength > 0) {
                        prefix = concatBytes(prefix, step.value);
                        const res = patchMkvAudioHeaderInPlace(prefix, audioTrackNum);
                        if (res.status === 'patched' || res.status === 'unchanged') break;
                        if (res.neededBytes && res.neededBytes > MAX_PATCH_SCAN) break;
                    }
                }
                const patchedStream = new ReadableStream({
                    start(ctrl) {
                        if (prefix.byteLength > 0) ctrl.enqueue(prefix);
                        if (streamDone) ctrl.close();
                    },
                    async pull(ctrl) {
                        if (streamDone) { ctrl.close(); return; }
                        try {
                            const { done, value } = await reader.read();
                            if (done) { streamDone = true; ctrl.close(); }
                            else if (value) ctrl.enqueue(value);
                        } catch (e) {
                            ctrl.error(e);
                        }
                    },
                    cancel() {
                        try { reader.cancel(); } catch {}
                    }
                });
                return new Response(patchedStream, {
                    status: upstream.status,
                    headers: outHeaders
                });
            }

            return new Response(upstream.body, {
                status: upstream.status,
                headers: outHeaders
            });
        } catch (err) {
            lastErr = err;
        }
    }

    return new Response(JSON.stringify({ error: String(lastErr || 'Upstream request failed') }), {
        status: 502,
        headers: corsHeaders({ 'Content-Type': 'application/json' })
    });
}

async function handleStaticAsset(request, env) {
    const url = new URL(request.url);
    let pathname = url.pathname || '/';
    if (pathname === '/' || pathname === '') pathname = '/index.html';
    if (pathname === '/install') pathname = '/install.html';

    if (pathname.includes('..') || pathname.includes('\\')) {
        return new Response('Forbidden', { status: 403 });
    }

    if (env && env.ASSETS) {
        const assetResp = await env.ASSETS.fetch(request);
        if (assetResp && assetResp.status !== 404) {
            const cloned = new Response(assetResp.body, assetResp);
            cloned.headers.set('Access-Control-Allow-Origin', '*');
            if (pathname.endsWith('.html') || pathname.endsWith('.js') || pathname.endsWith('.css')) {
                cloned.headers.set('Cache-Control', 'no-cache, must-revalidate');
            }
            return cloned;
        }
    }

    const isMediaAsset = pathname.startsWith('/assets/');
    const cacheBust = isMediaAsset ? '' : '?v=1.1.0';
    let upstreamResp = null;
    for (let i = 0; i < STATIC_ORIGINS.length; i++) {
        const candidateUrl = STATIC_ORIGINS[i] + pathname + cacheBust;
        try {
            const resp = await fetch(candidateUrl, {
                headers: { 'User-Agent': 'GallazosTV-VIDAA-Edge/1.0' },
                cf: {
                    cacheEverything: true,
                    cacheTtlByStatus: {
                        '200-299': isMediaAsset ? 86400 : 300,
                        '404': 0,
                        '500-599': 0
                    }
                }
            });
            if (resp && resp.ok) {
                upstreamResp = resp;
                break;
            }
            try { if (resp && resp.body) await resp.body.cancel(); } catch {}
        } catch {}
    }

    if (!upstreamResp) {
        return new Response('Not Found', { status: 404, headers: corsHeaders({ 'Content-Type': 'text/plain' }) });
    }

    const headers = corsHeaders({
        'Content-Type': contentTypeForPath(pathname),
        'Cache-Control': isMediaAsset ? 'public, max-age=86400' : 'no-cache, must-revalidate'
    });
    return new Response(upstreamResp.body, {
        status: 200,
        headers
    });
}

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);

        if (url.pathname === '/__proxy__' || url.pathname === '/proxy') {
            return handleProxy(request, ctx);
        }

        if (url.pathname === '/health') {
            return new Response(JSON.stringify({
                ok: true,
                app: 'GallazosTV-VIDAA',
                version: '1.1.0',
                sockets: true,
                mkvAudioReorder: true,
                vodRangeSlicing: true,
                webDesktopMode: true,
                reference: 'Android TV v1.7.16 (1048f80)'
            }), {
                status: 200,
                headers: corsHeaders({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            });
        }

        return handleStaticAsset(request, env);
    }
};
