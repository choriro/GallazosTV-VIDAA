(function (global) {
    'use strict';

    // When served over HTTP/HTTPS (Cloudflare Workers / Pages / local dev),
    // same-origin /__proxy__ resolves CORS + User-Agent for metadata APIs
    // (Xtream player_api.php, EPG, Rotten Tomatoes, ESPN, MLB Stats, 6 worldwide sports guides, OpenSubtitles).
    function hasSameOriginProxy() {
        if (!global.location) return false;
        var proto = global.location.protocol || '';
        return proto === 'http:' || proto === 'https:';
    }

    function proxyUrl(url, maxBytes) {
        var out = '/__proxy__?url=' + encodeURIComponent(url);
        if (maxBytes && maxBytes > 0) {
            out += '&max_bytes=' + encodeURIComponent(String(maxBytes));
        }
        return out;
    }

    function xhrCall(method, url, headers, body, timeoutMs, maxBytes) {
        return new Promise(function (resolve, reject) {
            var done = false;
            var xhr = new XMLHttpRequest();
            xhr.open(method || 'GET', url, true);
            xhr.timeout = (timeoutMs && timeoutMs > 0) ? timeoutMs : 25000;
            if (headers) {
                for (var k in headers) {
                    if (Object.prototype.hasOwnProperty.call(headers, k)) {
                        try { xhr.setRequestHeader(k, headers[k]); } catch (e) {}
                    }
                }
            }
            function finishOk(status, txt) {
                if (done) return;
                done = true;
                var out = txt || '';
                if (maxBytes && maxBytes > 0 && out.length > maxBytes) {
                    out = out.slice(0, maxBytes);
                }
                resolve({ status: status, text: out });
            }
            function finishErr(err) {
                if (done) return;
                done = true;
                reject(err);
            }
            if (maxBytes && maxBytes > 0) {
                xhr.onprogress = function () {
                    if (done) return;
                    try {
                        if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText && xhr.responseText.length >= maxBytes) {
                            var capped = xhr.responseText.slice(0, maxBytes);
                            try { xhr.abort(); } catch (e) {}
                            finishOk(xhr.status, capped);
                        }
                    } catch (e2) {}
                };
            }
            xhr.onreadystatechange = function () {
                if (done || xhr.readyState !== 4) return;
                if (xhr.status >= 200 && xhr.status < 300) {
                    finishOk(xhr.status, xhr.responseText || '');
                } else {
                    finishErr(new Error('HTTP ' + xhr.status));
                }
            };
            xhr.onerror = function () { finishErr(new Error('Network error')); };
            xhr.ontimeout = function () { finishErr(new Error('Timeout')); };
            xhr.send(body || null);
        });
    }

    var HttpClient = {
        isLocalDev: hasSameOriginProxy,
        hasProxy: hasSameOriginProxy,
        proxyUrl: proxyUrl,

        request: function (opts) {
            var method = opts.method || 'GET';
            var url = opts.url;
            var headers = opts.headers || null;
            var body = opts.body || null;
            var preferProxy = !!opts.preferProxy;
            var timeoutMs = opts.timeoutMs || 25000;
            var maxBytes = opts.maxBytes || 0;

            if (hasSameOriginProxy() && preferProxy) {
                return xhrCall(method, proxyUrl(url, maxBytes), headers, body, timeoutMs, maxBytes);
            }
            return xhrCall(method, url, headers, body, timeoutMs, maxBytes).catch(function (err) {
                if (hasSameOriginProxy() && (err.message === 'Network error' || err.message === 'HTTP 0')) {
                    return xhrCall(method, proxyUrl(url, maxBytes), headers, body, timeoutMs, maxBytes);
                }
                throw err;
            });
        },

        getJson: function (url, headers, preferProxy, timeoutMs) {
            return this.request({
                method: 'GET',
                url: url,
                headers: headers,
                preferProxy: preferProxy,
                timeoutMs: timeoutMs
            }).then(function (res) {
                if (!res.text || !res.text.trim()) throw new Error('Respuesta vacía');
                return JSON.parse(res.text);
            });
        },

        getText: function (url, headers, preferProxy, timeoutMs, maxBytes) {
            return this.request({
                method: 'GET',
                url: url,
                headers: headers,
                preferProxy: preferProxy,
                timeoutMs: timeoutMs,
                maxBytes: maxBytes || 0
            }).then(function (res) {
                return res.text || '';
            });
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.HttpClient = HttpClient;
})(typeof window !== 'undefined' ? window : globalThis);
