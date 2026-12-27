(function (global) {
    'use strict';

    // In-memory write-through cache to eliminate synchronous localStorage + JSON.parse
    // overhead during video playback ticks and card/episode rendering on low-end Tizen TVs.
    var cache = {
        continueWatching: null,
        favorites: null,
        favoritesKeyMap: null,
        watchedMap: null,
        recentLive: null,
        autoplayNext: null,
        uiScale: null,
        sortSpecs: {},
        trackPrefs: null,
        resumeMs: {}
    };

    function rebuildFavKeyMap(list) {
        var map = {};
        for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].key) map[list[i].key] = true;
        }
        cache.favoritesKeyMap = map;
    }

    var UserStateStore = {
        getContinueWatching: function () {
            if (cache.continueWatching === null) {
                var raw = localStorage.getItem('continue_watching_v1');
                var list = [];
                if (raw) {
                    try { list = JSON.parse(raw) || []; } catch (e) { list = []; }
                }
                var filtered = list.filter(function (it) {
                    return !(it.durationMs > 0 && it.positionMs >= it.durationMs - 30000);
                });
                cache.continueWatching = filtered;
                if (filtered.length !== list.length) {
                    this._saveContinueWatching(filtered);
                }
            }
            return cache.continueWatching.slice();
        },

        _saveContinueWatching: function (list) {
            var trimmed = (list || []).slice(0, 5);
            cache.continueWatching = trimmed;
            try { localStorage.setItem('continue_watching_v1', JSON.stringify(trimmed)); } catch (e) {}
        },

        upsertContinueWatching: function (entry) {
            var current = this.getContinueWatching().filter(function (it) { return it.key !== entry.key; });
            if (entry.durationMs > 0 && entry.positionMs >= entry.durationMs - 120000) {
                this._saveContinueWatching(current);
                this.clearResumePosition(entry.type, entry.id);
                return;
            }
            current.unshift(entry);
            this._saveContinueWatching(current);
            if (entry.positionMs > 15000 && (entry.durationMs === 0 || entry.durationMs - entry.positionMs > 15000)) {
                this.saveResumePosition(entry.type, entry.id, entry.positionMs);
            }
        },

        removeContinueWatching: function (type, id) {
            var key = type + ':' + id;
            var updated = this.getContinueWatching().filter(function (it) {
                return !(it.key === key || (it.type === type && it.id === id));
            });
            this._saveContinueWatching(updated);
        },

        getResumePosition: function (type, id) {
            var k = 'resume_' + type + '_' + id;
            if (cache.resumeMs.hasOwnProperty(k)) return cache.resumeMs[k];
            var val = localStorage.getItem(k);
            var num = val ? (parseInt(val, 10) || 0) : 0;
            cache.resumeMs[k] = num;
            return num;
        },

        saveResumePosition: function (type, id, positionMs) {
            var k = 'resume_' + type + '_' + id;
            var num = Math.floor(positionMs || 0);
            cache.resumeMs[k] = num;
            try { localStorage.setItem(k, String(num)); } catch (e) {}
        },

        clearResumePosition: function (type, id) {
            var k = 'resume_' + type + '_' + id;
            cache.resumeMs[k] = 0;
            try { localStorage.removeItem(k); } catch (e) {}
        },

        getFavorites: function () {
            if (cache.favorites === null) {
                var raw = localStorage.getItem('favorites_v1');
                var list = [];
                if (raw) {
                    try { list = JSON.parse(raw) || []; } catch (e) { list = []; }
                }
                cache.favorites = list;
                rebuildFavKeyMap(list);
            }
            return cache.favorites.slice();
        },

        isFavorite: function (type, id) {
            if (cache.favoritesKeyMap === null) this.getFavorites();
            return !!cache.favoritesKeyMap[type + ':' + id];
        },

        toggleFavorite: function (entry) {
            var list = this.getFavorites();
            var idx = -1;
            for (var i = 0; i < list.length; i++) {
                if (list[i].key === entry.key) { idx = i; break; }
            }
            var added = idx === -1;
            if (!added) {
                list.splice(idx, 1);
            } else {
                list.unshift(entry);
            }
            cache.favorites = list;
            rebuildFavKeyMap(list);
            try { localStorage.setItem('favorites_v1', JSON.stringify(list)); } catch (e) {}
            return added;
        },

        getWatchedMap: function () {
            if (cache.watchedMap === null) {
                var raw = localStorage.getItem('manually_watched_v1');
                var map = {};
                if (raw) {
                    try { map = JSON.parse(raw) || {}; } catch (e) { map = {}; }
                }
                cache.watchedMap = map;
            }
            return cache.watchedMap;
        },

        isWatched: function (type, id) {
            return !!this.getWatchedMap()[type + ':' + id];
        },

        setWatched: function (type, id, title, watched) {
            var map = this.getWatchedMap();
            var key = type + ':' + id;
            if (watched) {
                map[key] = { watchedAtMs: Date.now(), title: title };
                this.removeContinueWatching(type, id);
                this.clearResumePosition(type, id);
            } else {
                delete map[key];
            }
            try { localStorage.setItem('manually_watched_v1', JSON.stringify(map)); } catch (e) {}
        },

        getRecentLiveChannels: function (excludeStreamId) {
            if (cache.recentLive === null) {
                var raw = localStorage.getItem('recent_live_v1');
                var list = [];
                if (raw) {
                    try { list = JSON.parse(raw) || []; } catch (e) { list = []; }
                }
                cache.recentLive = list;
            }
            return cache.recentLive.filter(function (it) { return it.streamId !== (excludeStreamId || ''); }).slice(0, 3);
        },

        recordRecentLiveChannel: function (entry) {
            if (cache.recentLive === null) this.getRecentLiveChannels('');
            var filtered = cache.recentLive.filter(function (it) { return it.streamId !== entry.streamId; });
            var next = [entry].concat(filtered).slice(0, 4);
            cache.recentLive = next;
            try { localStorage.setItem('recent_live_v1', JSON.stringify(next)); } catch (e) {}
        },

        getAutoplayNextEpisode: function () {
            if (cache.autoplayNext === null) {
                var val = localStorage.getItem('autoplay_next_episode');
                cache.autoplayNext = (val === null ? true : val === 'true');
            }
            return cache.autoplayNext;
        },

        setAutoplayNextEpisode: function (enabled) {
            cache.autoplayNext = !!enabled;
            try { localStorage.setItem('autoplay_next_episode', enabled ? 'true' : 'false'); } catch (e) {}
        },

        getUiScale: function () {
            if (cache.uiScale === null) {
                var val = parseFloat(localStorage.getItem('ui_scale'));
                cache.uiScale = (!isNaN(val) && val >= 0.5 && val <= 1.2) ? val : 0.78;
            }
            return cache.uiScale;
        },

        setUiScale: function (scale) {
            cache.uiScale = scale;
            try { localStorage.setItem('ui_scale', String(scale)); } catch (e) {}
        },

        getSortSpec: function (catalogType) {
            if (!cache.sortSpecs[catalogType]) {
                var raw = localStorage.getItem('sort_' + catalogType);
                var parsed = null;
                if (raw) {
                    try { parsed = JSON.parse(raw); } catch (e) {}
                }
                cache.sortSpecs[catalogType] = parsed || { field: 'ADDED', descending: true };
            }
            var s = cache.sortSpecs[catalogType];
            return { field: s.field, descending: s.descending };
        },

        saveSortSpec: function (catalogType, spec) {
            cache.sortSpecs[catalogType] = { field: spec.field, descending: spec.descending };
            try { localStorage.setItem('sort_' + catalogType, JSON.stringify(spec)); } catch (e) {}
        },

        getTrackPreferences: function () {
            if (cache.trackPrefs === null) {
                var raw = localStorage.getItem('track_prefs_v1');
                var parsed = null;
                if (raw) {
                    try { parsed = JSON.parse(raw); } catch (e) {}
                }
                cache.trackPrefs = parsed || { preferredAudioLang: '', preferredSubtitleLang: '', subtitlesDisabled: false };
            }
            var p = cache.trackPrefs;
            return {
                preferredAudioLang: p.preferredAudioLang,
                preferredSubtitleLang: p.preferredSubtitleLang,
                subtitlesDisabled: p.subtitlesDisabled
            };
        },

        saveTrackPreferences: function (prefs) {
            cache.trackPrefs = {
                preferredAudioLang: prefs.preferredAudioLang || '',
                preferredSubtitleLang: prefs.preferredSubtitleLang || '',
                subtitlesDisabled: !!prefs.subtitlesDisabled
            };
            try { localStorage.setItem('track_prefs_v1', JSON.stringify(cache.trackPrefs)); } catch (e) {}
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.UserStateStore = UserStateStore;
})(typeof window !== 'undefined' ? window : globalThis);
