// GallazosTV VIDAA OS — Cloudflare Worker (Edge-Cached Static Assets + CORS Metadata Proxy)
// Serves the HTML5 TV app at https://gallazostv-vidaa.choriro.workers.dev
// and proxies lightweight JSON/HTML/text API requests (Xtream player_api.php, EPG,
// Rotten Tomatoes, ESPN US/MX, MLB Stats, 6 worldwide sports guides, OpenSubtitles)
// so Hisense VIDAA TVs never hit CORS blocks.
// Video streams play directly over HTTPS from the IPTV provider to the TV.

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
    const maxBytes = parseInt(reqUrl.searchParams.get('max_bytes') || '0', 10) || 0;
    const lowHost = target.hostname.toLowerCase();
    const isRt = lowHost.includes('rottentomatoes.com');
    const isXtreamApi = target.pathname.toLowerCase().includes('player_api.php');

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

    const timeoutMs = isXtreamApi ? 24000 : (lowHost.includes('espn.com') || lowHost.includes('mlb.com') || isRt ? 9000 : 14000);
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

            const outHeaders = corsHeaders({
                'Content-Type': upstream.headers.get('Content-Type') || 'application/octet-stream',
                'Cache-Control': isXtreamApi ? 'no-store' : 'public, max-age=120'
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

    // Reject path traversal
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
            cacheTtl: isMediaAsset ? 86400 : 180
        }
    });

    if (!upstreamResp.ok) {
        return new Response('Not Found', { status: 404, headers: corsHeaders({ 'Content-Type': 'text/plain' }) });
    }

    const headers = corsHeaders({
        'Content-Type': contentTypeForPath(pathname),
        'Cache-Control': isMediaAsset ? 'public, max-age=86400' : 'public, max-age=180'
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
                version: '1.0.0',
                reference: 'Android TV v1.7.16 (1048f80)'
            }), {
                status: 200,
                headers: corsHeaders({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            });
        }

        return handleStaticAsset(request, env);
    }
};
