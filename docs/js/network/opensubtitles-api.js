(function (global) {
    'use strict';

    var OpenSubtitlesClient = {
        _cachedToken: null,
        _tokenAtMs: 0,

        search: function (config, query, language, tmdbId, seasonNumber, episodeNumber) {
            if (!config || !config.apiKey || !config.apiKey.trim()) {
                return Promise.reject(new Error('Configura tu API Key de OpenSubtitles en Ajustes.'));
            }
            var params = [];
            if (language && language !== 'all') {
                params.push('languages=' + encodeURIComponent(language.toLowerCase()));
            }
            if (seasonNumber > 0 && episodeNumber > 0) {
                params.push('type=episode');
                params.push('season_number=' + seasonNumber);
                params.push('episode_number=' + episodeNumber);
                if (tmdbId > 0) params.push('parent_tmdb_id=' + tmdbId);
                else params.push('query=' + encodeURIComponent((query || '').toLowerCase()));
            } else {
                params.push('type=movie');
                if (tmdbId > 0) params.push('tmdb_id=' + tmdbId);
                else params.push('query=' + encodeURIComponent((query || '').toLowerCase()));
            }
            var url = 'https://api.opensubtitles.com/api/v1/subtitles?' + params.join('&');
            return global.Gallazos.HttpClient.getJson(url, {
                'Api-Key': config.apiKey,
                'Accept': 'application/json'
            }, false).then(function (root) {
                var data = (root && Array.isArray(root.data)) ? root.data.slice(0, 12) : [];
                return data.map(function (el) {
                    var attr = el && el.attributes;
                    if (!attr || !Array.isArray(attr.files) || attr.files.length === 0) return null;
                    var firstFile = attr.files[0];
                    if (!firstFile || !firstFile.file_id) return null;
                    return {
                        fileId: firstFile.file_id,
                        fileName: firstFile.file_name || 'subtitle.srt',
                        language: attr.language || '?',
                        release: attr.release || 'Subtítulo',
                        downloadCount: attr.download_count || 0
                    };
                }).filter(Boolean);
            });
        },

        _ensureToken: function (config) {
            var self = this;
            var now = Date.now();
            if (self._cachedToken && (now - self._tokenAtMs) < 23 * 60 * 60 * 1000) {
                return Promise.resolve(self._cachedToken);
            }
            return global.Gallazos.HttpClient.request({
                method: 'POST',
                url: 'https://api.opensubtitles.com/api/v1/login',
                headers: {
                    'Api-Key': config.apiKey,
                    'Accept': 'application/json',
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ username: config.username, password: config.password })
            }).then(function (res) {
                var root = JSON.parse(res.text);
                if (!root || !root.token) throw new Error('Token OpenSubtitles vacío');
                self._cachedToken = root.token;
                self._tokenAtMs = Date.now();
                return root.token;
            });
        },

        downloadSrtText: function (config, fileId) {
            if (!config || !config.apiKey || !config.username || !config.password) {
                return Promise.reject(new Error('Para descargar subtítulos configura API Key, usuario y contraseña de OpenSubtitles en Ajustes.'));
            }
            return this._ensureToken(config).then(function (token) {
                return global.Gallazos.HttpClient.request({
                    method: 'POST',
                    url: 'https://api.opensubtitles.com/api/v1/download',
                    headers: {
                        'Api-Key': config.apiKey,
                        'Authorization': 'Bearer ' + token,
                        'Accept': 'application/json',
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ file_id: fileId, sub_format: 'srt' })
                });
            }).then(function (res) {
                var root = JSON.parse(res.text);
                if (!root || !root.link) throw new Error('Enlace de descarga no disponible');
                return global.Gallazos.HttpClient.request({ method: 'GET', url: root.link });
            }).then(function (res) {
                return res.text;
            });
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.OpenSubtitlesClient = OpenSubtitlesClient;
})(typeof window !== 'undefined' ? window : globalThis);
