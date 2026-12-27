(function (global) {
    'use strict';

    var PREFIX = 'gallazos_snapshot_';

    function fnv1aHash(str) {
        var hash = 2166136261 >>> 0;
        for (var i = 0; i < str.length; i++) {
            hash = (hash ^ str.charCodeAt(i)) >>> 0;
            hash = Math.imul(hash, 16777619) >>> 0;
        }
        return hash >>> 0;
    }

    var DAILY_REFRESH_HOUR = 3;

    function pad2(n) {
        return n < 10 ? '0' + n : String(n);
    }

    function catalogCycleDate(nowMs) {
        var ts = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
        var d = new Date(ts - DAILY_REFRESH_HOUR * 3600000);
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }

    function msUntilNextDailyRefresh(nowMs) {
        var ts = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
        var next = new Date(ts);
        next.setHours(DAILY_REFRESH_HOUR, 0, 5, 0);
        if (next.getTime() <= ts) {
            next.setDate(next.getDate() + 1);
        }
        return Math.max(1000, next.getTime() - ts);
    }

    var CatalogSnapshotStore = {
        DAILY_REFRESH_HOUR: DAILY_REFRESH_HOUR,
        catalogCycleDate: catalogCycleDate,
        msUntilNextDailyRefresh: msUntilNextDailyRefresh,

        todayString: function () {
            return catalogCycleDate(Date.now());
        },

        providerKey: function (config) {
            var source = (config.serverUrl || '') + '|' + (config.username || '') + '|' + (config.password || '');
            return fnv1aHash(source).toString(16);
        },

        load: function (config) {
            try {
                var raw = localStorage.getItem(PREFIX + this.providerKey(config));
                return raw ? JSON.parse(raw) : null;
            } catch (e) {
                return null;
            }
        },

        save: function (config, snapshot) {
            // Avoid 2-4s synchronous JSON.stringify main-thread freeze on huge IPTV catalogs (>5 MB localStorage quota)
            var totalItems = ((snapshot && snapshot.liveChannels && snapshot.liveChannels.length) || 0) +
                ((snapshot && snapshot.movies && snapshot.movies.length) || 0) +
                ((snapshot && snapshot.series && snapshot.series.length) || 0);
            if (totalItems > 6000) return;
            var key = PREFIX + this.providerKey(config);
            setTimeout(function () {
                try {
                    localStorage.setItem(key, JSON.stringify(snapshot));
                } catch (e) {
                    // Ignore quota exceeded
                }
            }, 1500);
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.CatalogSnapshotStore = CatalogSnapshotStore;
})(typeof window !== 'undefined' ? window : globalThis);
