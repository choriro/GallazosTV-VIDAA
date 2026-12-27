(function (global) {
    'use strict';

    var PREFIX = 'gallazos_epg_';
    var EPG_TTL_MS = 24 * 60 * 60 * 1000;
    var memCache = {};

    function pruneExpired() {
        try {
            var now = Date.now();
            var toRemove = [];
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (!k || k.indexOf(PREFIX) !== 0) continue;
                try {
                    var parsed = JSON.parse(localStorage.getItem(k) || '');
                    if (!parsed || !parsed.savedAtMs || (now - parsed.savedAtMs) > EPG_TTL_MS) {
                        toRemove.push(k);
                    }
                } catch (e1) {
                    toRemove.push(k);
                }
            }
            for (var r = 0; r < toRemove.length; r++) {
                localStorage.removeItem(toRemove[r]);
            }
        } catch (e) {}
    }

    var EpgCacheStore = {
        EPG_TTL_MS: EPG_TTL_MS,
        pruneExpired: pruneExpired,

        load: function (providerKey, streamId) {
            var k = PREFIX + providerKey + '_' + streamId;
            if (memCache.hasOwnProperty(k)) return memCache[k];
            try {
                var raw = localStorage.getItem(k);
                var parsed = raw ? JSON.parse(raw) : null;
                memCache[k] = parsed;
                return parsed;
            } catch (e) {
                return null;
            }
        },

        save: function (providerKey, streamId, programs) {
            var k = PREFIX + providerKey + '_' + streamId;
            var obj = {
                savedAtMs: Date.now(),
                programs: programs || []
            };
            memCache[k] = obj;
            try {
                localStorage.setItem(k, JSON.stringify(obj));
            } catch (e) {
                // Quota exceeded: prune expired EPG entries once
                pruneExpired();
            }
        }
    };

    setTimeout(function () {
        if (global.Gallazos && global.Gallazos._lastUserInputMs && (Date.now() - global.Gallazos._lastUserInputMs) < 5000) {
            setTimeout(pruneExpired, 15000);
            return;
        }
        pruneExpired();
    }, 20000);

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.EpgCacheStore = EpgCacheStore;
})(typeof window !== 'undefined' ? window : globalThis);
