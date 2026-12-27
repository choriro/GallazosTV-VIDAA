// GallazosTV VIDAA OS — Cloudflare Worker (Edge-Cached Static Assets + CORS/HLS/Range Proxy)
// Serves the HTML5 TV app at https://gallazostv-vidaa.choriro.workers.dev
// and proxies API requests + automatic fallback media requests (HLS .m3u8 rewriting,
// HTTP->HTTPS bridge, Range 206 seeking, VLC/Alt User-Agent) so Hisense VIDAA TVs
// never fail on Mixed Content, CORS, or 302 HTTP load-balancer redirects.

const STATIC_ORIGIN = 'https://raw.githubusercontent.com/choriro/GallazosTV-VIDAA/main/public';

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

async function handleProxy(request) {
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
    const lowHost = target.hostname.toLowerCase();
    const isRt = lowHost.includes('rottentomatoes.com');
    const isXtreamApi = target.pathname.toLowerCase().includes('player_api.php');
    const isMediaStream = /\.(ts|m3u8|mp4|mkv|avi|mov|webm|m4v)(\?|$)/i.test(target.pathname) ||
        target.pathname.includes('/live/') || target.pathname.includes('/movie/') || target.pathname.includes('/series/');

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
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            forwardHeaders.set('User-Agent', uaAttempts[i]);
            const upstream = await fetch(target.toString(), {
                method: request.method,
                headers: forwardHeaders,
                body: bodyBuf,
                redirect: 'follow',
                signal: controller.signal
            });
            clearTimeout(timer);

            const upstreamCt = (upstream.headers.get('Content-Type') || '').toLowerCase();
            const finalUrl = upstream.url || target.toString();
            const looksLikeM3u8 = !rawTsMode && request.method === 'GET' && (
                finalUrl.toLowerCase().includes('.m3u8') ||
                target.pathname.toLowerCase().endsWith('.m3u8') ||
                upstreamCt.includes('mpegurl')
            );

            // Inspect first chunk of .m3u8 URLs: rewrite if real #EXTM3U playlist, otherwise stream raw MPEG-TS without buffering!
            if (looksLikeM3u8 && upstream.ok && upstream.body) {
                const reader = upstream.body.getReader();
                const first = await reader.read();
                const firstChunk = first.value || new Uint8Array(0);
                const headText = new TextDecoder('utf-8', { fatal: false }).decode(firstChunk.subarray(0, 512)).replace(/^\uFEFF/, '').trimStart();
                if (headText.startsWith('#EXTM3U')) {
                    const chunks = [firstChunk];
                    let totalLen = firstChunk.byteLength;
                    while (!first.done && totalLen < 512 * 1024) {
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
                // Raw MPEG-TS bytes on an .m3u8 URL: stream firstChunk + remaining bytes live!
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
            return new Response(upstream.body, {
                status: upstream.status,
                headers: outHeaders
            });
        } catch (err) {
            clearTimeout(timer);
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

    const upstreamUrl = STATIC_ORIGIN + pathname;
    const isMediaAsset = pathname.startsWith('/assets/');
    const upstreamResp = await fetch(upstreamUrl, {
        headers: { 'User-Agent': 'GallazosTV-VIDAA-Edge/1.0' },
        cf: {
            cacheEverything: true,
            cacheTtl: isMediaAsset ? 86400 : 120
        }
    });

    if (!upstreamResp.ok) {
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
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname === '/__proxy__' || url.pathname === '/proxy') {
            return handleProxy(request);
        }

        if (url.pathname === '/health') {
            return new Response(JSON.stringify({
                ok: true,
                app: 'GallazosTV-VIDAA',
                version: '1.0.1',
                reference: 'Android TV v1.7.16 (1048f80)'
            }), {
                status: 200,
                headers: corsHeaders({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            });
        }

        return handleStaticAsset(request, env);
    }
};
