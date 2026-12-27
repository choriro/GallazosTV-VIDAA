(function (global) {
    'use strict';

    var PREFIX = 'gallazos_tmdb_';
    var HOME_TTL_MS = 12 * 60 * 60 * 1000;
    var metaMem = {};
    var homeMem = {};

    function pruneLegacy() {
        try {
            var toRemove = [];
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (!k) continue;
                if ((k.indexOf(PREFIX + 'home_') === 0 && k.indexOf(PREFIX + 'home_v6_') !== 0)) {
                    toRemove.push(k);
                }
            }
            for (var r = 0; r < toRemove.length; r++) {
                localStorage.removeItem(toRemove[r]);
            }
        } catch (e) {}
    }

    var TmdbCacheStore = {
        HOME_TTL_MS: HOME_TTL_MS,
        pruneLegacy: pruneLegacy,

        loadHomePayload: function (providerKey) {
            var k = PREFIX + 'home_v6_' + providerKey;
            if (homeMem.hasOwnProperty(k)) return homeMem[k];
            try {
                var raw = localStorage.getItem(k);
                if (!raw) return null;
                var parsed = JSON.parse(raw);
                if (!parsed || !Array.isArray(parsed.rows) || parsed.rows.length < 5) {
                    return null;
                }
                homeMem[k] = parsed;
                return parsed;
            } catch (e) {
                return null;
            }
        },

        saveHomePayload: function (providerKey, payload) {
            var k = PREFIX + 'home_v6_' + providerKey;
            homeMem[k] = payload;
            try {
                localStorage.setItem(k, JSON.stringify(payload));
            } catch (e) {}
        },

        loadMetadata: function (mediaType, itemId) {
            var k = PREFIX + 'meta_' + mediaType + '_' + itemId;
            if (metaMem.hasOwnProperty(k)) return metaMem[k];
            try {
                var raw = localStorage.getItem(k);
                var parsed = raw ? JSON.parse(raw) : null;
                metaMem[k] = parsed;
                return parsed;
            } catch (e) {
                return null;
            }
        },

        saveMetadata: function (mediaType, itemId, metadata) {
            var k = PREFIX + 'meta_' + mediaType + '_' + itemId;
            metaMem[k] = metadata;
            try {
                localStorage.setItem(k, JSON.stringify(metadata));
            } catch (e) {}
        }
    };

    setTimeout(function () {
        if (global.Gallazos && global.Gallazos._lastUserInputMs && (Date.now() - global.Gallazos._lastUserInputMs) < 5000) {
            setTimeout(pruneLegacy, 15000);
            return;
        }
        pruneLegacy();
    }, 22000);

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.TmdbCacheStore = TmdbCacheStore;
})(typeof window !== 'undefined' ? window : globalThis);
