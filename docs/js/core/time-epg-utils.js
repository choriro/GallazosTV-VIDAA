(function (global) {
    'use strict';

    function pad2(n) {
        return n < 10 ? '0' + n : String(n);
    }

    var TimeAndEpgUtils = {
        formatPlaybackTime: function (ms) {
            var totalSeconds = Math.max(0, Math.floor((ms || 0) / 1000));
            var hours = Math.floor(totalSeconds / 3600);
            var minutes = Math.floor((totalSeconds % 3600) / 60);
            var seconds = totalSeconds % 60;
            if (hours > 0) {
                return hours + ':' + pad2(minutes) + ':' + pad2(seconds);
            }
            return pad2(minutes) + ':' + pad2(seconds);
        },

        formatClock: function (timestampMs) {
            var d = new Date(timestampMs);
            return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
        },

        formatWatchedDate: function (timestampMs) {
            var d = new Date(timestampMs);
            var dd = pad2(d.getDate());
            var mm = pad2(d.getMonth() + 1);
            var yy = pad2(d.getFullYear() % 100);
            return 'Visto el ' + dd + '/' + mm + '/' + yy;
        },

        decodeBase64Epg: function (raw) {
            if (!raw || !String(raw).trim()) return '';
            var trimmed = String(raw).trim();
            try {
                var binary = atob(trimmed);
                var bytes = new Uint8Array(binary.length);
                for (var i = 0; i < binary.length; i++) {
                    bytes[i] = binary.charCodeAt(i);
                }
                if (typeof TextDecoder !== 'undefined') {
                    return new TextDecoder('utf-8').decode(bytes);
                }
                return decodeURIComponent(escape(binary));
            } catch (e) {
                return raw;
            }
        },

        parseEpgTimestamp: function (primary, secondary) {
            var raw = (primary && String(primary).trim()) ? String(primary).trim()
                : ((secondary && String(secondary).trim()) ? String(secondary).trim() : '');
            if (!raw) return 0;
            if (/^\d+$/.test(raw)) {
                var n = parseInt(raw, 10);
                return n < 100000000000 ? n * 1000 : n;
            }
            try {
                var normalized = raw.replace(' ', 'T');
                var parsed = Date.parse(normalized);
                return isNaN(parsed) ? 0 : parsed;
            } catch (e) {
                return 0;
            }
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.TimeAndEpgUtils = TimeAndEpgUtils;
})(typeof window !== 'undefined' ? window : globalThis);
