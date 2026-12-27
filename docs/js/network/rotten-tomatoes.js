/* GallazosTV Tizen — Rotten Tomatoes (Tomatometer + Popcornmeter) v2
   Clon 1:1 de GallazosTV-Tauri (commit 76583c8, v0.7.3) adaptado a ES5 estricto (Tizen 3.0+):
   Motor ultra-rapido por lotes de 25 peliculas via indice publico de busqueda de RT (Algolia),
   coincidencia multilingue (aka + fallback TMDB en ingles), cache compacto de 12,000 titulos
   en localStorage y pre-indexado silencioso en segundo plano para respuesta inmediata. */
(function (global) {
    'use strict';

    var STORAGE_KEY = 'gallazostv_rt_scores_v2';
    var OLD_STORAGE_KEY = 'gallazostv_rt_scores_v1';
    var HIT_TTL_DAYS = 30;
    var MISS_TTL_DAYS = 3;
    var MAX_CACHE_ENTRIES = 12000;
    var BATCH_SIZE = 25;
    var BATCH_COLLECT_MS = 35;
    var MAX_CONCURRENT_BATCHES = 2;
    var ALGOLIA_URL = 'https://79frdp12pn-dsn.algolia.net/1/indexes/*/queries';
    var ALGOLIA_APP_ID = '79FRDP12PN';
    var ALGOLIA_API_KEY = '175588f6e5f8319b27702e4cc4013561';
    var ALGOLIA_PARAMS = 'filters=typeId%3D1&hitsPerPage=8&attributesToRetrieve=%5B%22title%22%2C%22aka%22%2C%22releaseYear%22%2C%22rottenTomatoes%22%5D';

    /* Formato compacto en cache:
       key -> [critics (int|-1), audience (int|-1), certified (0|1), dayStamp (int)] */
    var cache = {};
    var itemKeyCache = {};
    var saveTimer = null;
    var tmdbRequester = null;

    var inFlight = {};
    var highQueue = [];
    var normalQueue = [];
    var flushTimer = null;
    var activeBatches = 0;
    var queueGeneration = 0;

    var bgItems = null;
    var bgCursor = 0;
    var bgPausedFn = null;
    var bgTimer = null;
    var bgRunning = false;

    function nowDay() {
        return Math.floor(Date.now() / 86400000);
    }

    function loadCache() {
        try { localStorage.removeItem(OLD_STORAGE_KEY); } catch (e0) {}
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) { return; }
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') { cache = parsed; }
        } catch (e) {
            cache = {};
        }
    }

    function scheduleSave(delayMs) {
        if (saveTimer) { return; }
        saveTimer = setTimeout(function () {
            saveTimer = null;
            try {
                var keys = Object.keys(cache);
                if (keys.length > MAX_CACHE_ENTRIES) {
                    keys.sort(function (a, b) {
                        var da = (cache[a] && cache[a][3]) || 0;
                        var db = (cache[b] && cache[b][3]) || 0;
                        return da - db;
                    });
                    var toRemove = keys.length - MAX_CACHE_ENTRIES;
                    for (var i = 0; i < toRemove; i++) { delete cache[keys[i]]; }
                }
                localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
            } catch (e) {}
        }, typeof delayMs === 'number' ? delayMs : 5000);
    }

    function decodeEntry(arr) {
        if (!arr || !(arr instanceof Array) || arr.length < 4) { return null; }
        var c = typeof arr[0] === 'number' && arr[0] >= 0 ? arr[0] : null;
        var a = typeof arr[1] === 'number' && arr[1] >= 0 ? arr[1] : null;
        var cert = !!arr[2];
        var day = Number(arr[3]) || 0;
        var miss = c === null && a === null;
        var ageDays = nowDay() - day;
        if (ageDays > (miss ? MISS_TTL_DAYS : HIT_TTL_DAYS)) { return null; }
        return {
            critics: c,
            audience: a,
            certified: cert,
            miss: miss
        };
    }

    function encodeAndStore(keys, record) {
        var c = (record && typeof record.critics === 'number' && isFinite(record.critics)) ? Math.round(record.critics) : -1;
        var a = (record && typeof record.audience === 'number' && isFinite(record.audience)) ? Math.round(record.audience) : -1;
        var cert = (record && record.certified) ? 1 : 0;
        var arr = [c, a, cert, nowDay()];
        for (var i = 0; i < keys.length; i++) {
            if (keys[i]) { cache[keys[i]] = arr; }
        }
        scheduleSave();
        return decodeEntry(arr);
    }

    function normalizeAscii(text) {
        var str = String(text || '').toLowerCase();
        if (str.normalize) {
            str = str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        }
        return str
            .replace(/&amp;/g, ' and ')
            .replace(/&/g, ' and ')
            .replace(/['\u2019\x60]/g, '')
            .replace(/[^a-z0-9]+/g, ' ')
            .replace(/^\s+|\s+$/g, '');
    }

    function cleanMovieTitle(raw) {
        var value = String(raw || '');
        var releaseTags = 'LAT|LATINO|DUAL|SUB|SUBTITULADO|SUBTITULOS|ESP|ESPANOL|CAST|CASTELLANO|ENG|INGLES|MULTI|MULTI[A-Z]*|CAM|HDCAM|CAMRIP|HQCAM|NEWCAM|TS|TSCREENER|TSSCREENER|TS-SCREENER|T-SCREENER|TSCR|HDTS|HQTS|TSRIP|TELESYNC|TELECINE|TC|SCR|SCREENER|DVDSCR|R5|WORKPRINT|PROPER|REPACK|EXTENDED|REMUX|HDRIP|BRRIP|BDRIP|DVDRIP|WEBRIP|WEB-DL|WEBDL|BLURAY|BLU-RAY|720P|1080P|2160P|4K|UHD|HDR|HEVC|X264|X265|H264|H265|AAC|AC3|DTS|HD|FHD|SD|IMAX|3D|VOSE|60FPS|DOLBY|ATMOS';
        var groupPattern = new RegExp('[\\[(][^\\])]*(?:' + releaseTags + ')[^\\])]*[\\])]', 'ig');
        var tagPattern = new RegExp('\\b(?:' + releaseTags + ')\\b', 'ig');
        /* Prefijos tipicos de proveedores IPTV: "MX - ", "LAT | ", "4K - ", "2024 - " */
        value = value.replace(/^\s*(?:[A-Z]{2,4}|4K|UHD|FHD|HD|SD|LAT|ESP|SUB|DUAL|VOSE|CINE|ESTRENO|ESTRENOS)\s*[-:|/]\s*/i, '');
        value = value.replace(groupPattern, ' ');
        value = value.replace(/\(\s*(?:19|20)\d{2}\s*\)/g, ' ');
        value = value.replace(/\[\s*(?:19|20)\d{2}\s*\]/g, ' ');
        value = value.replace(tagPattern, ' ');
        value = value.replace(/\b(?:19|20)\d{2}\b\s*$/g, ' ');
        value = value.replace(/[._|]+/g, ' ').replace(/\s*-\s*$/g, '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
        return value;
    }

    function extractTitleVariants(raw) {
        var s = String(raw || '');
        var parts = s.split(/\s+\/\s+|\s+\|\s+/);
        var out = [];
        var seen = {};
        for (var i = 0; i < parts.length; i++) {
            var c = cleanMovieTitle(parts[i]);
            var n = normalizeAscii(c);
            if (n && !seen[n]) { seen[n] = true; out.push(c); }
        }
        var full = cleanMovieTitle(s);
        var fullNorm = normalizeAscii(full);
        if (fullNorm && !seen[fullNorm]) { out.unshift(full); }
        return out;
    }

    function getTmdbOriginalTitle(tmdbOpt) {
        if (!tmdbOpt) { return ''; }
        return tmdbOpt.original_title || tmdbOpt.originalTitle || '';
    }

    function getTmdbOriginalLang(tmdbOpt) {
        if (!tmdbOpt) { return ''; }
        return tmdbOpt.original_language || tmdbOpt.originalLanguage || '';
    }

    function extractYear(item, tmdbOpt) {
        var candidates = [
            tmdbOpt && (tmdbOpt.release_date || tmdbOpt.first_air_date || tmdbOpt.year),
            item && item.year,
            item && item.releaseDate,
            item && item.release_date,
            item && item.releasedate,
            item && item.info && (item.info.releasedate || item.info.release_date || item.info.year),
            item && (item.name || item.title)
        ];
        for (var i = 0; i < candidates.length; i++) {
            var m = String(candidates[i] || '').match(/\b(19[2-9]\d|20[0-3]\d)\b/);
            if (m) { return Number(m[1]); }
        }
        return 0;
    }

    function computeItemCacheKey(item, tmdbOpt) {
        if (!item && !tmdbOpt) { return ''; }
        var sid = item && (item.streamId || item.stream_id || item.id);
        if (sid && !tmdbOpt && itemKeyCache[String(sid)]) {
            return itemKeyCache[String(sid)];
        }
        var origT = getTmdbOriginalTitle(tmdbOpt);
        var rawTitle = (item && (item.name || item.title || item.o_name)) ||
            (tmdbOpt && (origT || tmdbOpt.title)) || '';
        var clean = cleanMovieTitle(rawTitle);
        var norm = normalizeAscii(clean);
        if (!norm) { return ''; }
        var year = extractYear(item, tmdbOpt);
        var key = norm + '|' + (year || '');
        if (sid && !tmdbOpt) {
            itemKeyCache[String(sid)] = key;
        }
        return key;
    }

    function getCachedScore(item, tmdbOpt) {
        var key = computeItemCacheKey(item, tmdbOpt);
        if (key && cache[key]) {
            var dec = decodeEntry(cache[key]);
            if (dec) { return dec; }
        }
        if (tmdbOpt) {
            var origT = getTmdbOriginalTitle(tmdbOpt);
            var origLang = getTmdbOriginalLang(tmdbOpt);
            var enTitle = origLang === 'en' ? (origT || tmdbOpt.title) : (tmdbOpt.title || origT);
            var enNorm = normalizeAscii(cleanMovieTitle(enTitle));
            var y = extractYear(item, tmdbOpt);
            var enKey = enNorm ? (enNorm + '|' + (y || '')) : '';
            if (enKey && cache[enKey]) {
                var dec2 = decodeEntry(cache[enKey]);
                if (dec2) { return dec2; }
            }
            if (origT) {
                var origNorm = normalizeAscii(cleanMovieTitle(origT));
                var origKey = origNorm ? (origNorm + '|' + (y || '')) : '';
                if (origKey && cache[origKey]) {
                    var dec3 = decodeEntry(cache[origKey]);
                    if (dec3) { return dec3; }
                }
            }
        }
        return null;
    }

    function hasValidScore(entry) {
        return !!(entry && !entry.miss && (typeof entry.critics === 'number' || typeof entry.audience === 'number'));
    }

    function romanToArabic(normStr) {
        return normStr
            .replace(/\bii\b/g, '2')
            .replace(/\biii\b/g, '3')
            .replace(/\biv\b/g, '4')
            .replace(/\bvi\b/g, '6')
            .replace(/\bvii\b/g, '7')
            .replace(/\bviii\b/g, '8')
            .replace(/\bpart\s+(\d)\b/g, '$1')
            .replace(/\bparte\s+(\d)\b/g, '$1');
    }

    function titleSimilarity(a, b) {
        var na = romanToArabic(normalizeAscii(a));
        var nb = romanToArabic(normalizeAscii(b));
        if (!na || !nb) { return 0; }
        if (na === nb) { return 100; }
        /* Ignorar articulo inicial "the " / "a " / "el " / "la " para empates exactos */
        var naTrim = na.replace(/^(?:the|a|an|el|la|los|las)\s+/, '');
        var nbTrim = nb.replace(/^(?:the|a|an|el|la|los|las)\s+/, '');
        if (naTrim && naTrim === nbTrim) { return 96; }

        var ta = na.split(' ');
        var tb = nb.split(' ');
        var hits = 0;
        for (var i = 0; i < ta.length; i++) {
            if (ta[i] && tb.indexOf(ta[i]) >= 0) { hits++; }
        }
        if (!hits) { return 0; }
        var prec = hits / Math.max(ta.length, tb.length);
        var rec = hits / ta.length;
        var f1 = Math.round(100 * (2 * prec * rec) / Math.max(0.001, prec + rec));
        /* Penalizar fuertemente si una pelicula tiene numero de secuela distinto (ej. "Frozen" vs "Frozen 2") */
        var numA = na.match(/\b([2-9]|1[0-9])\b/g) || [];
        var numB = nb.match(/\b([2-9]|1[0-9])\b/g) || [];
        if (numA.join(',') !== numB.join(',')) {
            f1 -= 32;
        }
        return f1;
    }

    function pickBestAlgoliaHit(hits, wantedTitles, wantedYear) {
        if (!hits || !hits.length) { return null; }
        var best = null;
        var bestTotal = -999;

        for (var i = 0; i < hits.length; i++) {
            var h = hits[i];
            if (!h) { continue; }
            var rt = h.rottenTomatoes || {};
            var critics = (typeof rt.criticsScore === 'number' && isFinite(rt.criticsScore)) ? rt.criticsScore : null;
            var audience = (typeof rt.audienceScore === 'number' && isFinite(rt.audienceScore)) ? rt.audienceScore : null;
            var hasBoth = critics !== null && audience !== null;
            var hasAny = critics !== null || audience !== null;

            var hitNames = [h.title || ''];
            if (h.aka && h.aka instanceof Array) {
                for (var a = 0; a < h.aka.length; a++) {
                    if (h.aka[a]) { hitNames.push(h.aka[a]); }
                }
            }

            var bestSim = 0;
            for (var w = 0; w < wantedTitles.length; w++) {
                var wt = wantedTitles[w];
                if (!wt) { continue; }
                for (var n = 0; n < hitNames.length; n++) {
                    var sim = titleSimilarity(wt, hitNames[n]);
                    if (sim > bestSim) { bestSim = sim; }
                    if (bestSim >= 100) { break; }
                }
                if (bestSim >= 100) { break; }
            }

            if (bestSim < 62) { continue; }

            var total = bestSim;
            var hitYear = Number(h.releaseYear) || 0;
            if (wantedYear && hitYear) {
                var gap = Math.abs(wantedYear - hitYear);
                if (gap === 0) { total += 52; }
                else if (gap === 1) { total += 34; }
                else if (gap === 2) { total += 12; }
                else { total -= 65; }
            } else if (!wantedYear && hitYear) {
                if (hitYear >= 1970 && hitYear <= new Date().getFullYear()) { total += 4; }
            }

            if (hasBoth) { total += 20; }
            else if (hasAny) { total += 7; }
            else { total -= 30; }
            if (rt.certifiedFresh) { total += 8; }

            if (total > bestTotal) {
                bestTotal = total;
                best = {
                    critics: critics,
                    audience: audience,
                    certified: !!rt.certifiedFresh,
                    title: h.title || '',
                    year: hitYear,
                    score: total,
                    sim: bestSim
                };
            }
        }

        if (!best || best.score < 72) { return null; }
        if (best.critics === null && best.audience === null) { return null; }
        return best;
    }

    function sendAlgoliaBatch(queries) {
        if (!queries || !queries.length) { return Promise.resolve([]); }
        var reqs = [];
        for (var i = 0; i < queries.length; i++) {
            reqs.push({
                indexName: 'content_rt',
                query: queries[i],
                params: ALGOLIA_PARAMS
            });
        }
        var payload = JSON.stringify({ requests: reqs });
        var headers = {
            'X-Algolia-Application-Id': ALGOLIA_APP_ID,
            'X-Algolia-API-Key': ALGOLIA_API_KEY,
            'Content-Type': 'application/json'
        };
        return global.Gallazos.HttpClient.request({
            method: 'POST',
            url: ALGOLIA_URL,
            headers: headers,
            body: payload,
            preferProxy: false,
            timeoutMs: 8000
        }).then(function (res) {
            if (!res || !res.text) { return []; }
            try {
                var parsed = JSON.parse(res.text);
                return (parsed && parsed.results) ? parsed.results : [];
            } catch (e) {
                return [];
            }
        }).catch(function () { return []; });
    }

    function pickBestTmdbEnglish(results, wantedYear) {
        if (!results || !results.length) { return null; }
        var best = results[0];
        if (wantedYear) {
            var bestGap = 9999;
            var lim = Math.min(results.length, 6);
            for (var i = 0; i < lim; i++) {
                var r = results[i];
                var ry = r && r.release_date ? Number(String(r.release_date).substring(0, 4)) : 0;
                var gap = ry ? Math.abs(wantedYear - ry) : 50;
                if (gap < bestGap) { bestGap = gap; best = r; }
            }
        }
        if (!best) { return null; }
        var title = (best.original_language === 'en' && best.original_title) ? best.original_title : (best.title || best.original_title || '');
        var year = best.release_date ? Number(String(best.release_date).substring(0, 4)) : 0;
        return title ? { title: title, year: year } : null;
    }

    function resolveEnglishViaTmdb(cleanTitle, wantedYear) {
        if (!tmdbRequester || !cleanTitle) { return Promise.resolve(null); }
        return new Promise(function (resolve) {
            var path = 'search/movie?query=' + encodeURIComponent(cleanTitle) + '&language=en-US&include_adult=false';
            if (wantedYear) { path += '&year=' + encodeURIComponent(String(wantedYear)); }
            tmdbRequester(path, function (err, payload) {
                var list = (!err && payload && payload.results) ? payload.results : [];
                if (!list.length && wantedYear) {
                    tmdbRequester('search/movie?query=' + encodeURIComponent(cleanTitle) + '&language=en-US&include_adult=false', function (err2, payload2) {
                        var list2 = (!err2 && payload2 && payload2.results) ? payload2.results : [];
                        resolve(pickBestTmdbEnglish(list2, wantedYear));
                    });
                    return;
                }
                resolve(pickBestTmdbEnglish(list, wantedYear));
            });
        });
    }

    function prepareTaskQuery(task) {
        var item = task.item;
        var tmdbOpt = task.tmdbOpt;
        var origT = getTmdbOriginalTitle(tmdbOpt);
        var origLang = getTmdbOriginalLang(tmdbOpt);
        var rawTitle = (item && (item.name || item.title || item.o_name)) ||
            (tmdbOpt && (origT || tmdbOpt.title)) || '';
        var variants = extractTitleVariants(rawTitle);
        var wantedYear = extractYear(item, tmdbOpt);
        var primaryQuery = variants[0] || '';

        if (tmdbOpt) {
            var enCand = origLang === 'en'
                ? (origT || tmdbOpt.title)
                : (origT || tmdbOpt.title);
            var enClean = cleanMovieTitle(enCand);
            if (enClean) {
                primaryQuery = enClean;
                if (variants.indexOf(enClean) < 0) { variants.unshift(enClean); }
            }
            if (origT) {
                var origClean = cleanMovieTitle(origT);
                if (origClean && variants.indexOf(origClean) < 0) { variants.push(origClean); }
            }
            if (tmdbOpt.title) {
                var tClean = cleanMovieTitle(tmdbOpt.title);
                if (tClean && variants.indexOf(tClean) < 0) { variants.push(tClean); }
            }
        }

        task.primaryQuery = primaryQuery;
        task.variants = variants;
        task.wantedYear = wantedYear;
    }

    function notifyCallbacks(callbacks, entry) {
        for (var i = 0; i < callbacks.length; i++) {
            try { callbacks[i](entry); } catch (e) {}
        }
    }

    function finalizeTask(task, hit, extraTitle, extraYear) {
        var keys = [task.key];
        if (extraTitle) {
            var enNorm = normalizeAscii(cleanMovieTitle(extraTitle));
            if (enNorm) { keys.push(enNorm + '|' + (extraYear || task.wantedYear || '')); }
        }
        var entry = encodeAndStore(keys, hit || {});
        delete inFlight[task.key];
        notifyCallbacks(task.callbacks, entry);
    }

    function processBatch(tasks) {
        activeBatches++;
        var queries = [];
        for (var i = 0; i < tasks.length; i++) {
            prepareTaskQuery(tasks[i]);
            queries.push(tasks[i].primaryQuery);
        }

        sendAlgoliaBatch(queries).then(function (results) {
            var misses = [];
            for (var i = 0; i < tasks.length; i++) {
                var task = tasks[i];
                var res = results[i];
                var hits = (res && res.hits) ? res.hits : [];
                var matched = pickBestAlgoliaHit(hits, task.variants, task.wantedYear);
                if (matched) {
                    finalizeTask(task, matched, matched.title, matched.year);
                } else {
                    misses.push(task);
                }
            }

            if (!misses.length || !tmdbRequester) {
                for (var m0 = 0; m0 < misses.length; m0++) { finalizeTask(misses[m0], null); }
                activeBatches--;
                scheduleFlush(0);
                return;
            }

            var tmdbPromises = [];
            for (var m = 0; m < misses.length; m++) {
                (function (missTask) {
                    if (missTask.tmdbOpt && getTmdbOriginalLang(missTask.tmdbOpt) === 'en') {
                        tmdbPromises.push(Promise.resolve({ task: missTask, en: null }));
                        return;
                    }
                    tmdbPromises.push(
                        resolveEnglishViaTmdb(missTask.primaryQuery, missTask.wantedYear).then(function (enInfo) {
                            return { task: missTask, en: enInfo };
                        })
                    );
                })(misses[m]);
            }

            Promise.all(tmdbPromises).then(function (resolvedList) {
                var retryTasks = [];
                var retryQueries = [];
                for (var r = 0; r < resolvedList.length; r++) {
                    var itemRes = resolvedList[r];
                    var en = itemRes.en;
                    if (en && en.title && normalizeAscii(en.title) !== normalizeAscii(itemRes.task.primaryQuery)) {
                        itemRes.task.enTitle = en.title;
                        itemRes.task.enYear = en.year || itemRes.task.wantedYear;
                        if (itemRes.task.variants.indexOf(en.title) < 0) {
                            itemRes.task.variants.unshift(en.title);
                        }
                        retryTasks.push(itemRes.task);
                        retryQueries.push(en.title);
                    } else {
                        finalizeTask(itemRes.task, null);
                    }
                }

                if (!retryTasks.length) {
                    activeBatches--;
                    scheduleFlush(0);
                    return;
                }

                sendAlgoliaBatch(retryQueries).then(function (retryResults) {
                    for (var k = 0; k < retryTasks.length; k++) {
                        var rtTask = retryTasks[k];
                        var rtRes = retryResults[k];
                        var rtHits = (rtRes && rtRes.hits) ? rtRes.hits : [];
                        var rtMatch = pickBestAlgoliaHit(rtHits, rtTask.variants, rtTask.enYear || rtTask.wantedYear);
                        finalizeTask(rtTask, rtMatch, rtTask.enTitle, rtTask.enYear);
                    }
                    activeBatches--;
                    scheduleFlush(0);
                }, function () {
                    for (var k2 = 0; k2 < retryTasks.length; k2++) { finalizeTask(retryTasks[k2], null); }
                    activeBatches--;
                    scheduleFlush(0);
                });
            });
        }, function () {
            for (var e = 0; e < tasks.length; e++) {
                delete inFlight[tasks[e].key];
                notifyCallbacks(tasks[e].callbacks, null);
            }
            activeBatches--;
            scheduleFlush(0);
        });
    }

    function drainNextBatch() {
        flushTimer = null;
        while (activeBatches < MAX_CONCURRENT_BATCHES) {
            var batch = [];
            while (batch.length < BATCH_SIZE && highQueue.length > 0) {
                var ht = highQueue.shift();
                if (!ht) { continue; }
                if (ht.generation !== queueGeneration && !ht.sticky) { delete inFlight[ht.key]; continue; }
                var hc = cache[ht.key] ? decodeEntry(cache[ht.key]) : null;
                if (hc) { delete inFlight[ht.key]; notifyCallbacks(ht.callbacks, hc); continue; }
                batch.push(ht);
            }
            while (batch.length < BATCH_SIZE && normalQueue.length > 0) {
                var nt = normalQueue.shift();
                if (!nt) { continue; }
                if (nt.generation !== queueGeneration && !nt.sticky) { delete inFlight[nt.key]; continue; }
                var nc = cache[nt.key] ? decodeEntry(cache[nt.key]) : null;
                if (nc) { delete inFlight[nt.key]; notifyCallbacks(nt.callbacks, nc); continue; }
                batch.push(nt);
            }
            if (!batch.length) { break; }
            processBatch(batch);
        }
    }

    function scheduleFlush(delayMs) {
        if (flushTimer) { return; }
        if (highQueue.length >= BATCH_SIZE || normalQueue.length >= BATCH_SIZE) {
            delayMs = 0;
        }
        flushTimer = setTimeout(drainNextBatch, typeof delayMs === 'number' ? delayMs : BATCH_COLLECT_MS);
    }

    function enqueue(item, tmdbOpt, callback, priority) {
        var cached = getCachedScore(item, tmdbOpt);
        if (cached) {
            if (typeof callback === 'function') { callback(cached); }
            return;
        }
        var key = computeItemCacheKey(item, tmdbOpt);
        if (!key) {
            if (typeof callback === 'function') { callback(null); }
            return;
        }
        if (inFlight[key]) {
            if (typeof callback === 'function') { inFlight[key].callbacks.push(callback); }
            if (priority === 'sticky') { inFlight[key].sticky = true; }
            return;
        }
        var task = {
            key: key,
            item: item,
            tmdbOpt: tmdbOpt || null,
            callbacks: typeof callback === 'function' ? [callback] : [],
            generation: queueGeneration,
            sticky: priority === 'sticky'
        };
        inFlight[key] = task;
        if (priority === 'high' || priority === 'sticky') {
            highQueue.push(task);
        } else {
            normalQueue.push(task);
        }
        scheduleFlush(priority === 'sticky' ? 0 : BATCH_COLLECT_MS);
    }

    function cancelQueue() {
        queueGeneration++;
        var keptHigh = [];
        for (var i = 0; i < highQueue.length; i++) {
            if (highQueue[i].sticky) { keptHigh.push(highQueue[i]); }
            else { delete inFlight[highQueue[i].key]; }
        }
        for (var j = 0; j < normalQueue.length; j++) {
            delete inFlight[normalQueue[j].key];
        }
        highQueue = keptHigh;
        normalQueue = [];
    }

    function clearItemKeyCache() {
        itemKeyCache = {};
    }

    function startBackgroundPrewarmHome(homePayload, movieById, allMovies, isLowRam, isPausedFn) {
        if (bgTimer) { clearTimeout(bgTimer); bgTimer = null; }
        var queue = [];
        var seenKeys = {};
        var maxPassive = isLowRam ? 40 : 180;
        var mMap = movieById || {};

        if (homePayload && Array.isArray(homePayload.rows)) {
            for (var r = 0; r < homePayload.rows.length && queue.length < maxPassive; r++) {
                var row = homePayload.rows[r];
                var rItems = (row && Array.isArray(row.items)) ? row.items : [];
                for (var c = 0; c < rItems.length && queue.length < maxPassive; c++) {
                    var card = rItems[c];
                    if (!card || card.mediaType !== 'movie') continue;
                    var matched = mMap[card.providerId] || {
                        streamId: card.providerId,
                        name: card.title,
                        year: card.year
                    };
                    var tOpt = {
                        title: card.title,
                        original_title: card.originalTitle || '',
                        original_language: card.originalLanguage || '',
                        release_date: card.year || ''
                    };
                    if (getCachedScore(matched, tOpt)) continue;
                    var key = computeItemCacheKey(matched, tOpt);
                    if (key && !seenKeys[key]) {
                        seenKeys[key] = true;
                        queue.push({ item: matched, tmdbOpt: tOpt });
                    }
                }
            }
        }

        if (!isLowRam && Array.isArray(allMovies) && allMovies.length > 0 && queue.length < maxPassive) {
            var remaining = Math.min(120, maxPassive - queue.length);
            var newest = allMovies.slice().sort(function (a, b) {
                var aa = parseInt((a && a.added) || '0', 10) || 0;
                var ab = parseInt((b && b.added) || '0', 10) || 0;
                return ab - aa;
            }).slice(0, remaining);
            for (var ni = 0; ni < newest.length && queue.length < maxPassive; ni++) {
                var mv = newest[ni];
                if (!mv || getCachedScore(mv, null)) continue;
                var mk = computeItemCacheKey(mv, null);
                if (mk && !seenKeys[mk]) {
                    seenKeys[mk] = true;
                    queue.push({ item: mv, tmdbOpt: null });
                }
            }
        }

        if (!queue.length) { bgRunning = false; return; }
        bgItems = queue;
        bgCursor = 0;
        bgPausedFn = typeof isPausedFn === 'function' ? isPausedFn : null;
        bgRunning = true;
        bgTimer = setTimeout(stepBackgroundIndex, isLowRam ? 10000 : 8000);
    }

    function stepBackgroundIndex() {
        bgTimer = null;
        if (!bgItems || !bgItems.length) { bgRunning = false; return; }
        if ((bgPausedFn && bgPausedFn()) || activeBatches > 0 || highQueue.length > 0 || normalQueue.length > 0) {
            bgTimer = setTimeout(stepBackgroundIndex, 2000);
            return;
        }
        var chunk = [];
        var seenChunk = {};
        while (bgCursor < bgItems.length && chunk.length < BATCH_SIZE) {
            var entry = bgItems[bgCursor++];
            if (!entry) { continue; }
            var movie = entry.item ? entry.item : entry;
            var tOpt = entry.item ? (entry.tmdbOpt || null) : null;
            var key = computeItemCacheKey(movie, tOpt);
            if (!key || seenChunk[key] || inFlight[key]) { continue; }
            if (cache[key] && decodeEntry(cache[key])) { continue; }
            seenChunk[key] = true;
            chunk.push({
                key: key,
                item: movie,
                tmdbOpt: tOpt,
                callbacks: [],
                generation: queueGeneration,
                sticky: true
            });
            inFlight[key] = chunk[chunk.length - 1];
        }
        if (!chunk.length) {
            if (bgCursor >= bgItems.length) { bgRunning = false; return; }
            bgTimer = setTimeout(stepBackgroundIndex, 1000);
            return;
        }
        processBatch(chunk);
        bgTimer = setTimeout(stepBackgroundIndex, 2200);
    }

    function startBackgroundIndex(items, isPausedFn) {
        startBackgroundPrewarmHome(null, null, items, false, isPausedFn);
    }

    var ROTTEN_SPLAT_SVG = '<svg class="rt-splat-svg" viewBox="0 0 16 16" aria-hidden="true"><path fill="#5fd35f" d="M8 1.4c.9 0 1.4 1.3 2.2 1.6.9.3 2.1-.6 2.8.1.7.7-.1 1.9.2 2.8.3.8 1.6 1.2 1.6 2.1s-1.3 1.4-1.6 2.2c-.3.9.5 2-.2 2.7-.7.7-1.9-.1-2.8.2-.8.3-1.3 1.5-2.2 1.5s-1.4-1.2-2.2-1.5c-.9-.3-2.1.5-2.8-.2-.7-.7.1-1.8-.2-2.7C2.5 9.4 1.2 8.9 1.2 8s1.3-1.3 1.6-2.1c.3-.9-.5-2.1.2-2.8.7-.7 1.9.2 2.8-.1.8-.3 1.3-1.6 2.2-1.6Z"/></svg>';

    function renderBadgeContent(el, score, compact) {
        if (!el) { return false; }
        if (!hasValidScore(score)) {
            el.hidden = true;
            el.innerHTML = '';
            return false;
        }
        var parts = [];
        if (typeof score.critics === 'number') {
            var cFresh = score.critics >= 60;
            var cClass = 'rt-pill rt-critics ' + (score.certified ? 'rt-certified' : (cFresh ? 'rt-fresh' : 'rt-rotten'));
            var cTitle = compact ? '' : 'Crítica ';
            var cIcon = cFresh ? '🍅' : ROTTEN_SPLAT_SVG;
            parts.push('<span class="' + cClass + '" title="Rotten Tomatoes Crítica (Tomatometer)">' +
                '<span class="rt-ico" aria-hidden="true">' + cIcon + '</span>' +
                '<span class="rt-val">' + cTitle + score.critics + '%</span></span>');
        }
        if (typeof score.audience === 'number') {
            var aFresh = score.audience >= 60;
            var aClass = 'rt-pill rt-audience ' + (aFresh ? 'rt-pop-fresh' : 'rt-pop-spilled');
            var aTitle = compact ? '' : 'Audiencia ';
            parts.push('<span class="' + aClass + '" title="Rotten Tomatoes Audiencia (Popcornmeter)">' +
                '<span class="rt-ico" aria-hidden="true">🍿</span>' +
                '<span class="rt-val">' + aTitle + score.audience + '%</span></span>');
        }
        if (!parts.length) {
            el.hidden = true;
            el.innerHTML = '';
            return false;
        }
        el.innerHTML = parts.join('');
        el.hidden = false;
        return true;
    }

    loadCache();

    var api = {
        setTmdbRequester: function (fn) { tmdbRequester = typeof fn === 'function' ? fn : null; },
        getCachedScore: getCachedScore,
        hasValidScore: hasValidScore,
        enqueue: enqueue,
        cancelQueue: cancelQueue,
        clearItemKeyCache: clearItemKeyCache,
        startBackgroundPrewarmHome: startBackgroundPrewarmHome,
        startBackgroundIndex: startBackgroundIndex,
        renderBadgeContent: renderBadgeContent
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.RottenTomatoes = api;
    global.GallazosRT = api;
})(typeof window !== 'undefined' ? window : globalThis);
