(function (global) {
    'use strict';

    var RELEASE_TAGS =
        'LAT|LATINO|DUAL|SUB|SUBTITULADO|SUBTITULOS|ESP|ESPANOL|CAST|CASTELLANO|ENG|INGLES|MULTI|MULTI[A-Z]*|' +
        'CAM|HDCAM|CAMRIP|HQCAM|NEWCAM|TS|TSCREENER|TSSCREENER|TS-SCREENER|T-SCREENER|TSCR|HDTS|HQTS|TSRIP|' +
        'TELESYNC|TELECINE|TC|SCR|SCREENER|DVDSCR|R5|WORKPRINT|PROPER|REPACK|EXTENDED|REMUX|HDRIP|BRRIP|' +
        'BDRIP|DVDRIP|WEBRIP|WEB-DL|WEBDL|BLURAY|BLU-RAY|720P|1080P|2160P|4K|UHD|HDR|HEVC|X264|X265|H264|H265|AAC|AC3|DTS';

    var GROUP_PATTERN = new RegExp('[\\[(][^)\\]]*(?:' + RELEASE_TAGS + ')[^)\\]]*[\\])]', 'gi');
    var TAG_PATTERN = new RegExp('\\b(?:' + RELEASE_TAGS + ')\\b', 'gi');
    var YEAR_GROUP_PATTERN = /[\[(]\s*(?:19|20)\d{2}\s*[\])]/g;
    var YEAR_PATTERN = /\b(19|20)\d{2}\b/g;
    var EMPTY_BRACKETS_PATTERN = /[\[(]\s*[\])]/g;
    var EXTRA_HOME_TAGS = /\b(?:1080p|720p|2160p|4k|uhd|hdr|dvdrip|brrip|bdrip|webrip|webdl|web-dl|bluray|blu-ray|h264|h265|x264|x265|aac|dts|proper|repack|extended|remastered)\b/gi;
    var SEASON_EP_PATTERN = /\bS\d{1,2}\s*E\d{1,2}\b|\b(?:temporada|season)\s*\d+\b/gi;
    var LOW_QUALITY_EXPLICIT = new RegExp(
        '\\b(?:HDCAM|CAMRIP|HQCAM|NEWCAM|TSCREENER|TSSCREENER|TSCR|TELESYNC|HDTS|HQTS|TSRIP)\\b|' +
        '\\b(?:HD|HQ)[\\s._-]*CAM\\b|\\bCAM[\\s._-]*RIP\\b|\\b(?:TS|T)[\\s._-]*SCREENER\\b|\\bTELE[\\s._-]*SYNC\\b|\\b(?:HD|HQ)[\\s._-]*TS\\b|\\bTS[\\s._-]*RIP\\b|' +
        '[\\[(][^)\\]]*\\b(?:CAM|TS)\\b[^)\\]]*[\\])]',
        'i'
    );
    var CAM_TS_TOKEN = /\b(?:CAM|TS)\b/gi;

    function countCamTsTokens(value) {
        var normalized = String(value).replace(/[._\-|()\[\]{}/\\:;,+*]+/g, ' ');
        var matches = normalized.match(CAM_TS_TOKEN);
        return matches ? matches.length : 0;
    }

    var TitleNormalizer = {
        normalizeSearch: function (value) {
            if (!value || !String(value).trim()) return '';
            var lower = String(value).toLowerCase();
            var decomposed = typeof lower.normalize === 'function' ? lower.normalize('NFD') : lower;
            var noDiacritics = decomposed.replace(/[\u0300-\u036f]/g, '');
            return noDiacritics.replace(/[^a-z0-9]+/g, ' ').trim();
        },

        cleanTmdbTitle: function (value) {
            if (!value || !String(value).trim()) return '';
            var out = String(value);
            out = out.replace(GROUP_PATTERN, ' ');
            out = out.replace(YEAR_GROUP_PATTERN, ' ');
            out = out.replace(/[._|]+/g, ' ');
            out = out.replace(TAG_PATTERN, ' ');
            out = out.replace(YEAR_PATTERN, ' ');
            out = out.replace(EMPTY_BRACKETS_PATTERN, ' ');
            return out.replace(/\s+/g, ' ').trim();
        },

        homeTitleKey: function (value) {
            var out = TitleNormalizer.cleanTmdbTitle(value);
            out = out.replace(EXTRA_HOME_TAGS, ' ');
            out = out.replace(SEASON_EP_PATTERN, ' ');
            return TitleNormalizer.normalizeSearch(out);
        },

        matchScore: function (wanted, candidate) {
            var a = TitleNormalizer.normalizeSearch(wanted);
            var b = TitleNormalizer.normalizeSearch(candidate);
            if (!a || !b) return 0;
            if (a === b) return 100;
            var aa = a.split(' ').filter(function (t) { return t.length > 0; });
            var bb = b.split(' ').filter(function (t) { return t.length > 0; });
            var hits = 0;
            for (var i = 0; i < aa.length; i++) {
                var token = aa[i];
                if (token.length > 1 && bb.indexOf(token) !== -1) {
                    hits++;
                }
            }
            var precision = hits / Math.max(aa.length, bb.length);
            var recall = hits / aa.length;
            var score = Math.round(100.0 * (2.0 * precision * recall) / Math.max(0.001, precision + recall));
            if (Math.min(aa.length, bb.length) === 1 && a !== b) {
                score = Math.min(score, 45);
            }
            return score;
        },

        isLowQualityMovie: function (providerName, tmdbTitles) {
            if (!providerName || !String(providerName).trim()) return false;
            if (LOW_QUALITY_EXPLICIT.test(providerName)) return true;
            var titles = Array.isArray(tmdbTitles) ? tmdbTitles : [];
            var tmdbCamTs = 0;
            for (var i = 0; i < titles.length; i++) {
                var c = countCamTsTokens(titles[i]);
                if (c > tmdbCamTs) tmdbCamTs = c;
            }
            return countCamTsTokens(providerName) > tmdbCamTs;
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.TitleNormalizer = TitleNormalizer;
})(typeof window !== 'undefined' ? window : globalThis);
