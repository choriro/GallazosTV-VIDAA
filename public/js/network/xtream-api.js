(function (global) {
    'use strict';

    var TimeAndEpgUtils = global.Gallazos.TimeAndEpgUtils;

    function buildApiUrl(config, action, params) {
        var base = (config.serverUrl || '').trim().replace(/\/+$/, '') + '/player_api.php';
        var query = 'username=' + encodeURIComponent(config.username || '') +
            '&password=' + encodeURIComponent(config.password || '');
        if (action) {
            query += '&action=' + encodeURIComponent(action);
        }
        if (params) {
            for (var k in params) {
                if (Object.prototype.hasOwnProperty.call(params, k)) {
                    query += '&' + encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
                }
            }
        }
        return base + '?' + query;
    }

    function getJson(url) {
        return global.Gallazos.HttpClient.getJson(url, { 'Accept': 'application/json' }, true);
    }

    function str(obj, key) {
        if (!obj || obj[key] === undefined || obj[key] === null) return null;
        var v = String(obj[key]);
        return v === 'null' ? null : v;
    }

    function truncStr(s, maxLen) {
        if (!s) return '';
        return s.length > maxLen ? s.slice(0, maxLen) : s;
    }

    var XtreamApiClient = {
        authenticate: function (config) {
            return getJson(buildApiUrl(config)).then(function (root) {
                var userInfo = root && root.user_info;
                if (!userInfo) {
                    return { authenticated: false, expiryFormatted: 'No disponible', statusMessage: 'El servidor no devolvió user_info.' };
                }
                var auth = String(userInfo.auth) === '1';
                var expRaw = parseInt(userInfo.exp_date, 10) || 0;
                var expText = 'No disponible en el proveedor';
                if (expRaw > 0) {
                    var d = new Date(expRaw * 1000);
                    var dd = d.getDate() < 10 ? '0' + d.getDate() : d.getDate();
                    var mm = (d.getMonth() + 1) < 10 ? '0' + (d.getMonth() + 1) : (d.getMonth() + 1);
                    expText = dd + '/' + mm + '/' + d.getFullYear();
                }
                if (auth) {
                    return { authenticated: true, expiryFormatted: expText, statusMessage: 'Conexión correcta' };
                }
                return { authenticated: false, expiryFormatted: expText, statusMessage: 'El servidor respondió, pero la cuenta no está autenticada.' };
            });
        },

        fetchAllCatalogs: function (config, snapshotStore) {
            var liveCats = [], liveStreams = [], vodCats = [], movies = [], seriesCats = [], series = [];
            return getJson(buildApiUrl(config, 'get_live_categories')).then(function (arr) {
                if (Array.isArray(arr)) {
                    var seenLc = {};
                    for (var i = 0; i < arr.length; i++) {
                        var obj = arr[i];
                        var id = str(obj, 'category_id');
                        if (id && !seenLc[id]) {
                            seenLc[id] = true;
                            liveCats.push({ id: id, name: str(obj, 'category_name') || 'Categoría' });
                        }
                    }
                }
                return getJson(buildApiUrl(config, 'get_live_streams'));
            }).then(function (arr) {
                if (Array.isArray(arr)) {
                    var seenLs = {};
                    for (var i = 0; i < arr.length; i++) {
                        var obj = arr[i];
                        var id = str(obj, 'stream_id');
                        if (id && !seenLs[id]) {
                            seenLs[id] = true;
                            liveStreams.push({
                                streamId: id,
                                name: str(obj, 'name') || 'Canal',
                                categoryId: str(obj, 'category_id') || '',
                                streamIcon: str(obj, 'stream_icon') || '',
                                epgChannelId: str(obj, 'epg_channel_id') || ''
                            });
                        }
                    }
                }
                return getJson(buildApiUrl(config, 'get_vod_categories'));
            }).then(function (arr) {
                if (Array.isArray(arr)) {
                    var seenVc = {};
                    for (var i = 0; i < arr.length; i++) {
                        var obj = arr[i];
                        var id = str(obj, 'category_id');
                        if (id && !seenVc[id]) {
                            seenVc[id] = true;
                            vodCats.push({ id: id, name: str(obj, 'category_name') || 'Categoría' });
                        }
                    }
                }
                return getJson(buildApiUrl(config, 'get_vod_streams'));
            }).then(function (arr) {
                if (Array.isArray(arr)) {
                    var seenMv = {};
                    for (var i = 0; i < arr.length; i++) {
                        var obj = arr[i];
                        var id = str(obj, 'stream_id') || str(obj, 'id');
                        if (id && !seenMv[id]) {
                            seenMv[id] = true;
                            movies.push({
                                streamId: id,
                                name: str(obj, 'name') || str(obj, 'title') || 'Película',
                                categoryId: str(obj, 'category_id') || '',
                                streamIcon: str(obj, 'stream_icon') || str(obj, 'movie_image') || '',
                                containerExtension: str(obj, 'container_extension') || 'mp4',
                                rating: str(obj, 'rating') || str(obj, 'rating_5based') || '',
                                added: str(obj, 'added') || '',
                                year: str(obj, 'year') || '',
                                genre: str(obj, 'genre') || '',
                                plot: truncStr(str(obj, 'plot') || '', 400),
                                cast: truncStr(str(obj, 'cast') || '', 240),
                                director: str(obj, 'director') || '',
                                tmdbId: str(obj, 'tmdb_id') || str(obj, 'tmdb') || ''
                            });
                        }
                    }
                }
                return getJson(buildApiUrl(config, 'get_series_categories'));
            }).then(function (arr) {
                if (Array.isArray(arr)) {
                    var seenSc = {};
                    for (var i = 0; i < arr.length; i++) {
                        var obj = arr[i];
                        var id = str(obj, 'category_id');
                        if (id && !seenSc[id]) {
                            seenSc[id] = true;
                            seriesCats.push({ id: id, name: str(obj, 'category_name') || 'Categoría' });
                        }
                    }
                }
                return getJson(buildApiUrl(config, 'get_series'));
            }).then(function (arr) {
                if (Array.isArray(arr)) {
                    var seenSr = {};
                    for (var i = 0; i < arr.length; i++) {
                        var obj = arr[i];
                        var id = str(obj, 'series_id') || str(obj, 'id');
                        if (id && !seenSr[id]) {
                            seenSr[id] = true;
                            series.push({
                                seriesId: id,
                                name: str(obj, 'name') || str(obj, 'title') || 'Serie',
                                categoryId: str(obj, 'category_id') || '',
                                cover: str(obj, 'cover') || str(obj, 'cover_big') || '',
                                rating: str(obj, 'rating') || str(obj, 'rating_5based') || '',
                                lastModified: str(obj, 'last_modified') || '',
                                releaseDate: str(obj, 'releaseDate') || str(obj, 'release_date') || '',
                                genre: str(obj, 'genre') || '',
                                plot: truncStr(str(obj, 'plot') || '', 400),
                                cast: truncStr(str(obj, 'cast') || '', 240),
                                tmdbId: str(obj, 'tmdb_id') || str(obj, 'tmdb') || ''
                            });
                        }
                    }
                }
                return {
                    key: snapshotStore.providerKey(config),
                    date: snapshotStore.todayString(),
                    liveCategories: liveCats,
                    liveChannels: liveStreams,
                    vodCategories: vodCats,
                    movies: movies,
                    seriesCategories: seriesCats,
                    series: series
                };
            });
        },

        fetchSeriesDetail: function (config, series) {
            return getJson(buildApiUrl(config, 'get_series_info', { series_id: series.seriesId })).then(function (root) {
                var episodesObj = (root && root.episodes) || {};
                var seasons = [];
                Object.keys(episodesObj).forEach(function (seasonKey) {
                    var seasonNum = parseInt(seasonKey, 10);
                    if (isNaN(seasonNum)) return;
                    var rawList = episodesObj[seasonKey];
                    var eps = Array.isArray(rawList) ? rawList.map(function (ep) {
                        var id = str(ep, 'id');
                        if (!id) return null;
                        var epNum = parseInt(str(ep, 'episode_num'), 10) || 0;
                        var info = ep.info || {};
                        return {
                            id: id,
                            episodeNum: epNum,
                            seasonNumber: seasonNum,
                            title: str(ep, 'title') || str(info, 'name') || ('Episodio ' + epNum),
                            containerExtension: str(ep, 'container_extension') || 'mp4',
                            duration: str(info, 'duration') || '',
                            thumbUrl: str(info, 'movie_image') || str(info, 'cover') || str(ep, 'movie_image') || '',
                            plot: str(info, 'plot') || ''
                        };
                    }).filter(Boolean) : [];
                    eps.sort(function (a, b) { return a.episodeNum - b.episodeNum; });
                    seasons.push({ seasonNumber: seasonNum, episodes: eps });
                });
                seasons.sort(function (a, b) { return a.seasonNumber - b.seasonNumber; });
                return { series: series, seasons: seasons };
            });
        },

        fetchChannelEpg: function (config, streamId, limit) {
            var lim = limit || 16;
            return getJson(buildApiUrl(config, 'get_simple_data_table', { stream_id: streamId, limit: String(lim) })).then(function (root) {
                var arr = (root && Array.isArray(root.epg_listings)) ? root.epg_listings : [];
                return arr.map(function (obj) {
                    var startMs = TimeAndEpgUtils.parseEpgTimestamp(str(obj, 'start_timestamp'), str(obj, 'start'));
                    var endMs = TimeAndEpgUtils.parseEpgTimestamp(str(obj, 'stop_timestamp'), str(obj, 'end'));
                    if (startMs <= 0 || endMs <= startMs) return null;
                    return {
                        id: str(obj, 'id') || '',
                        title: TimeAndEpgUtils.decodeBase64Epg(str(obj, 'title')) || 'Programa',
                        description: TimeAndEpgUtils.decodeBase64Epg(str(obj, 'description')),
                        startMs: startMs,
                        endMs: endMs
                    };
                }).filter(Boolean);
            });
        },

        normalizeMediaBase: function (serverUrl) {
            var base = (serverUrl || '').trim().replace(/\/+$/, '');
            // When GallazosTV-VIDAA is hosted on HTTPS (Cloudflare Edge), upgrade http:// media URLs
            // to https:// so video streams directly from the IPTV provider to the Hisense TV without Mixed Content blocking.
            if (typeof global.location !== 'undefined' && global.location.protocol === 'https:' && /^http:\/\//i.test(base)) {
                base = 'https://' + base.slice(7).replace(/:80(\/|$)/, '$1');
            }
            return base;
        },

        buildLiveUrl: function (config, streamId, extension) {
            var base = this.normalizeMediaBase(config.serverUrl);
            var ext = extension || 'ts';
            return base + '/live/' + config.username + '/' + config.password + '/' + streamId + '.' + ext;
        },

        buildLiveRawUrl: function (config, streamId) {
            var base = this.normalizeMediaBase(config.serverUrl);
            return base + '/' + config.username + '/' + config.password + '/' + streamId;
        },

        buildMovieUrl: function (config, streamId, extension) {
            var base = this.normalizeMediaBase(config.serverUrl);
            var ext = (extension && extension.trim()) ? extension.trim() : 'mp4';
            return base + '/movie/' + config.username + '/' + config.password + '/' + streamId + '.' + ext;
        },

        buildEpisodeUrl: function (config, episodeId, extension) {
            var base = this.normalizeMediaBase(config.serverUrl);
            var ext = (extension && extension.trim()) ? extension.trim() : 'mp4';
            return base + '/series/' + config.username + '/' + config.password + '/' + episodeId + '.' + ext;
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.XtreamApiClient = XtreamApiClient;
})(typeof window !== 'undefined' ? window : globalThis);
