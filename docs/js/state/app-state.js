(function (global) {
    'use strict';

    var G = global.Gallazos;

    function createAppState(navController, playerController) {
        var listeners = [];
        var toastListeners = [];
        var searchTimer = null;
        var epgInFlight = {};
        var epgActiveCount = 0;
        var epgQueue = [];
        var posterActiveCount = 0;
        var posterQueue = [];
        var nextEpisodeTimer = null;
        var triggeredNextForEpisodeId = '';
        var cancelledNextForEpisodeId = '';

        var lastSportsFetchMs = 0;
        var lastSportsFetchDate = '';
        var lastLoadedCatalogCycle = '';
        var pendingDailyCatalogRefresh = false;
        var dailyRefreshTimer = null;
        var catalogLoadSerial = 0;
        var epgOrder = [];
        var EPG_MAX_RAM_CHANNELS = 120;
        var uaStr = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
        var isLowRamDevice = /VIDAA|Hisense|SmartTV|Odin|Opera TV/i.test(uaStr) ||
            (typeof navigator !== 'undefined' && typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 2);

        function pad2(n) {
            return n < 10 ? '0' + n : String(n);
        }

        function currentCalendarDateString() {
            var d = new Date();
            return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
        }

        if (G.RottenTomatoes && typeof G.RottenTomatoes.setTmdbRequester === 'function' && G.TmdbApiClient && typeof G.TmdbApiClient.requestJson === 'function') {
            G.RottenTomatoes.setTmdbRequester(function (apiPath, cb) {
                G.TmdbApiClient.requestJson(apiPath).then(function (data) {
                    cb(null, data);
                }, function (err) {
                    cb(err || new Error('TMDB error'), null);
                });
            });
        }

        var state = {
            providerConfig: G.CredentialsStore.loadProvider(),
            openSubtitlesConfig: G.CredentialsStore.loadOpenSubtitles(),
            providerStatus: 'Listo',
            providerExpiry: 'No consultado',
            isConnected: false,
            isLowRamDevice: isLowRamDevice,
            autoplayNextEpisode: G.UserStateStore.getAutoplayNextEpisode(),
            uiScale: G.UserStateStore.getUiScale(),
            isLoadingCatalog: false,
            homeLoading: false,
            sportsLoading: false,
            sportEvents: [],
            sportEventsVer: 0,
            epgVer: 0,
            favoritesVer: 0,
            watchedVer: 0,
            continueWatchingVer: 0,
            catalogError: null,
            liveCategories: [],
            liveChannels: [],
            liveChannelsByCat: {},
            liveChannelCountsByCat: {},
            vodCategories: [],
            movies: [],
            moviesByCat: {},
            movieById: {},
            movieCountsByCat: {},
            seriesCategories: [],
            series: [],
            seriesByCat: {},
            seriesById: {},
            seriesCountsByCat: {},
            homePayload: null,
            continueWatching: G.UserStateStore.getContinueWatching(),
            favorites: G.UserStateStore.getFavorites(),
            watchedMap: G.UserStateStore.getWatchedMap(),
            activeLiveChannel: null,
            epgByChannel: {},
            seriesDetailCache: {},
            currentMovieDetail: null, // { movie, meta }
            currentSeriesDetail: null, // { detail, meta }
            searchResults: { channels: [], movies: [], series: [], programs: [] },
            isSearching: false,
            currentMedia: null,
            episodeQueue: [],
            episodeQueueIndex: -1,
            nextEpisodeTitle: null,
            nextEpisodeCountdown: 0,
            onlineSubResults: [],
            onlineSubStatus: '',
            currentVodTmdbId: 0,
            currentVodSeason: 0,
            currentVodEpisode: 0,
            activeFavoriteTarget: null,
            toastMessage: null
        };

        function notify() {
            for (var i = 0; i < listeners.length; i++) {
                listeners[i](state);
            }
        }

        function isValidConfig(cfg) {
            return !!(cfg && cfg.serverUrl && cfg.username && cfg.password &&
                (/^https?:\/\//i.test(cfg.serverUrl.trim())));
        }

        function notifyToast() {
            for (var i = 0; i < toastListeners.length; i++) {
                toastListeners[i](state.toastMessage);
            }
        }

        function showToast(msg) {
            state.toastMessage = msg;
            if (toastListeners.length > 0) notifyToast();
            else notify();
            setTimeout(function () {
                if (state.toastMessage === msg) {
                    state.toastMessage = null;
                    if (toastListeners.length > 0) notifyToast();
                    else notify();
                }
            }, 2500);
        }

        function isAppHidden() {
            return typeof document !== 'undefined' && !!document.hidden;
        }

        function startDaily3AmScheduler() {
            if (dailyRefreshTimer) {
                clearTimeout(dailyRefreshTimer);
                dailyRefreshTimer = null;
            }
            var waitMs = G.CatalogSnapshotStore.msUntilNextDailyRefresh();
            // JS setTimeout max 32-bit signed int (~24.8 days); 24h is always safe (~86,400,000 ms)
            dailyRefreshTimer = setTimeout(function () {
                dailyRefreshTimer = null;
                var cfg = state.providerConfig;
                if (isValidConfig(cfg)) {
                    if (navController.playerActive || isAppHidden()) {
                        pendingDailyCatalogRefresh = true;
                    } else {
                        pendingDailyCatalogRefresh = false;
                        refreshCatalogs(cfg);
                        refreshHomeFeaturedSportsToday(true);
                    }
                }
                startDaily3AmScheduler();
            }, waitMs);
        }

        function checkDailyCatalogRefreshIfDue() {
            var cfg = state.providerConfig;
            if (!isValidConfig(cfg) || state.isLoadingCatalog || navController.playerActive || isAppHidden()) return;
            var currentCycle = G.CatalogSnapshotStore.todayString();
            var cycleRolled = !!lastLoadedCatalogCycle && lastLoadedCatalogCycle !== currentCycle;
            if (pendingDailyCatalogRefresh || cycleRolled) {
                pendingDailyCatalogRefresh = false;
                refreshCatalogs(cfg);
            }
        }

        function onAppForegrounded() {
            checkDailyCatalogRefreshIfDue();
            var todayCal = currentCalendarDateString();
            if (lastSportsFetchDate && lastSportsFetchDate !== todayCal) {
                refreshHomeFeaturedSportsToday(true);
            }
        }

        function onHomeResumed() {
            checkDailyCatalogRefreshIfDue();
            if (isValidConfig(state.providerConfig) && state.liveChannels.length > 0) {
                refreshHomeFeaturedSportsToday(true);
            }
        }

        function init() {
            startDaily3AmScheduler();
            var cfg = state.providerConfig;
            if (!isValidConfig(cfg)) {
                state.providerStatus = 'Configura tu proveedor Xtream Codes en Ajustes.';
                notify();
                return;
            }
            var snap = G.CatalogSnapshotStore.load(cfg);
            if (snap) {
                applySnapshot(snap);
                lastLoadedCatalogCycle = snap.date || '';
                state.isConnected = true;
                if (snap.date === G.CatalogSnapshotStore.todayString()) {
                    state.providerStatus = 'Catálogos recuperados: ' + state.liveChannels.length + ' canales, ' + state.movies.length + ' películas, ' + state.series.length + ' series.';
                    notify();
                    loadHomeRecommendations(cfg);
                    return;
                }
            }
            refreshCatalogs(cfg);
        }

        function dedupByKey(arr, keyFn) {
            var out = [];
            var seen = {};
            if (!Array.isArray(arr)) return out;
            for (var i = 0; i < arr.length; i++) {
                var item = arr[i];
                if (!item) continue;
                var k = keyFn(item);
                if (!k || seen[k]) continue;
                seen[k] = true;
                out.push(item);
            }
            return out;
        }

        function applySnapshot(snap) {
            var liveCats = dedupByKey(snap.liveCategories, function (c) { return c.id; });
            var liveChannels = dedupByKey(snap.liveChannels, function (c) { return c.streamId; });
            var liveByCat = {};
            var liveCounts = {};
            for (var li = 0; li < liveChannels.length; li++) {
                var ch = liveChannels[li];
                var cid = ch.categoryId || '';
                if (!liveByCat[cid]) liveByCat[cid] = [];
                liveByCat[cid].push(ch);
                liveCounts[cid] = (liveCounts[cid] || 0) + 1;
            }

            var vodCats = dedupByKey(snap.vodCategories, function (c) { return c.id; });
            var movies = dedupByKey(snap.movies, function (m) { return m.streamId; });
            var moviesByCat = {};
            var movieById = {};
            var movieCounts = {};
            for (var mi = 0; mi < movies.length; mi++) {
                var mv = movies[mi];
                movieById[mv.streamId] = mv;
                var mcid = mv.categoryId || '';
                if (!moviesByCat[mcid]) moviesByCat[mcid] = [];
                moviesByCat[mcid].push(mv);
                movieCounts[mcid] = (movieCounts[mcid] || 0) + 1;
            }

            var seriesCats = dedupByKey(snap.seriesCategories, function (c) { return c.id; });
            var series = dedupByKey(snap.series, function (s) { return s.seriesId; });
            var seriesByCat = {};
            var seriesById = {};
            var seriesCounts = {};
            for (var si = 0; si < series.length; si++) {
                var sr = series[si];
                seriesById[sr.seriesId] = sr;
                var scid = sr.categoryId || '';
                if (!seriesByCat[scid]) seriesByCat[scid] = [];
                seriesByCat[scid].push(sr);
                seriesCounts[scid] = (seriesCounts[scid] || 0) + 1;
            }

            state.liveCategories = liveCats;
            state.liveChannels = liveChannels;
            state.liveChannelsByCat = liveByCat;
            state.liveChannelCountsByCat = liveCounts;
            state.vodCategories = vodCats;
            state.movies = movies;
            state.moviesByCat = moviesByCat;
            state.movieById = movieById;
            state.movieCountsByCat = movieCounts;
            state.seriesCategories = seriesCats;
            state.series = series;
            state.seriesByCat = seriesByCat;
            state.seriesById = seriesById;
            state.seriesCountsByCat = seriesCounts;

            // Release stale sports live index & RT item key cache so GC reclaims RAM immediately
            if (liveChannelIndexCache) {
                liveChannelIndexCache.channelsRef = null;
                liveChannelIndexCache.catsRef = null;
                liveChannelIndexCache.entries = [];
            }
            if (G.RottenTomatoes && typeof G.RottenTomatoes.clearItemKeyCache === 'function') {
                G.RottenTomatoes.clearItemKeyCache();
            }
            notify();
        }

        function triggerRtBackgroundPrewarm() {
            if (!G.RottenTomatoes) return;
            var isPaused = function () {
                var recentlyTyped = G._lastUserInputMs && (Date.now() - G._lastUserInputMs < 3500);
                return !!(state.isLoadingCatalog || state.homeLoading || navController.playerActive || recentlyTyped || isAppHidden());
            };
            if (typeof G.RottenTomatoes.startBackgroundPrewarmHome === 'function') {
                G.RottenTomatoes.startBackgroundPrewarmHome(state.homePayload, state.movieById, state.movies, isLowRamDevice, isPaused);
            } else if (typeof G.RottenTomatoes.startBackgroundIndex === 'function' && state.movies.length > 0 && !isLowRamDevice) {
                G.RottenTomatoes.startBackgroundIndex(state.movies, isPaused);
            }
        }

        function refreshCatalogs(cfg) {
            cfg = cfg || state.providerConfig;
            if (!isValidConfig(cfg)) return Promise.resolve();
            var mySerial = ++catalogLoadSerial;
            state.isLoadingCatalog = true;
            state.catalogError = null;
            state.providerStatus = 'Actualizando catálogos del proveedor…';
            notify();
            return G.XtreamApiClient.fetchAllCatalogs(cfg, G.CatalogSnapshotStore).then(function (snap) {
                if (mySerial !== catalogLoadSerial) return;
                G.CatalogSnapshotStore.save(cfg, snap);
                applySnapshot(snap);
                lastLoadedCatalogCycle = snap.date || G.CatalogSnapshotStore.todayString();
                pendingDailyCatalogRefresh = false;
                state.isConnected = true;
                state.isLoadingCatalog = false;
                state.providerStatus = 'Catálogos actualizados: ' + state.liveChannels.length + ' canales, ' + state.movies.length + ' películas, ' + state.series.length + ' series.';
                notify();
                loadHomeRecommendations(cfg, true);
            }).catch(function (err) {
                if (mySerial !== catalogLoadSerial) return;
                state.isLoadingCatalog = false;
                state.catalogError = (err && err.message) || 'Error al cargar catálogo';
                state.providerStatus = 'Error al actualizar: ' + G.SafeLogger.redact(err && err.message) + '. Se conserva la copia local si existe.';
                notify();
                if ((state.movies.length > 0 || state.series.length > 0) && !state.homePayload) {
                    loadHomeRecommendations(cfg, false);
                }
            });
        }

        function ensureHomeLoaded(force) {
            var cfg = state.providerConfig;
            if (!isValidConfig(cfg)) return;
            if (!force && (state.homePayload !== null || state.homeLoading)) return;
            loadHomeRecommendations(cfg, !!force);
        }

        function loadHomeRecommendations(cfg, force) {
            var pKey = G.CatalogSnapshotStore.providerKey(cfg);
            if (!force) {
                var cached = G.TmdbCacheStore.loadHomePayload(pKey);
                if (cached) {
                    state.homePayload = cached;
                    triggerRtBackgroundPrewarm();
                    notify();
                    var hasSeasonal = Array.isArray(cached.rows) && cached.rows.some(function (r) {
                        return r && r.key && r.key.indexOf('seasonal_') === 0;
                    });
                    if (hasSeasonal && (Date.now() - (cached.savedAtMs || 0)) < G.TmdbCacheStore.HOME_TTL_MS) {
                        return;
                    }
                }
            }
            if (state.movies.length === 0 && state.series.length === 0) return;
            state.homeLoading = true;
            notify();
            G.TmdbApiClient.buildHomePayload(state.movies, state.series).then(function (payload) {
                G.TmdbCacheStore.saveHomePayload(pKey, payload);
                state.homePayload = payload;
                state.homeLoading = false;
                triggerRtBackgroundPrewarm();
                notify();
            }).catch(function () {
                state.homeLoading = false;
                notify();
            });
        }

        function resolvePosterFallback(mediaType, itemId, rawTitle, yearHint) {
            var cached = G.TmdbCacheStore.loadMetadata(mediaType, itemId);
            if (cached && cached.posterUrl) return Promise.resolve(cached.posterUrl);
            return new Promise(function (resolve) {
                posterQueue.push({ mediaType: mediaType, itemId: itemId, rawTitle: rawTitle, yearHint: yearHint, resolve: resolve });
                drainPosterQueue();
            });
        }

        function drainPosterQueue() {
            while (posterActiveCount < 3 && posterQueue.length > 0) {
                (function (task) {
                    posterActiveCount++;
                    var cached = G.TmdbCacheStore.loadMetadata(task.mediaType, task.itemId);
                    if (cached && cached.posterUrl) {
                        posterActiveCount--;
                        task.resolve(cached.posterUrl);
                        drainPosterQueue();
                        return;
                    }
                    G.TmdbApiClient.findMetadata(task.rawTitle, task.yearHint, task.mediaType).then(function (meta) {
                        if (meta) G.TmdbCacheStore.saveMetadata(task.mediaType, task.itemId, meta);
                        task.resolve(meta && meta.posterUrl ? meta.posterUrl : null);
                    }).catch(function () {
                        task.resolve(null);
                    }).then(function () {
                        posterActiveCount--;
                        drainPosterQueue();
                    });
                })(posterQueue.shift());
            }
        }

        function isEpgConsumerActive() {
            var st = navController.activeScreen && navController.activeScreen.type;
            return st === 'Live' || st === 'Sports';
        }

        function mergeEpgMapCapped(streamId, programs) {
            if (!streamId) return;
            var idx = epgOrder.indexOf(streamId);
            if (idx !== -1) epgOrder.splice(idx, 1);
            epgOrder.push(streamId);
            state.epgByChannel[streamId] = programs;
            while (epgOrder.length > EPG_MAX_RAM_CHANNELS) {
                var oldest = epgOrder.shift();
                if (oldest && oldest !== streamId) {
                    delete state.epgByChannel[oldest];
                }
            }
        }

        var epgNotifyTimer = null;
        function notifyIfEpgRelevant() {
            if (!isEpgConsumerActive()) return;
            state.epgVer = (state.epgVer || 0) + 1;
            if (epgNotifyTimer) return;
            // Coalesce multiple EPG channel arrivals into ONE single Live TV update every 320ms!
            epgNotifyTimer = setTimeout(function () {
                epgNotifyTimer = null;
                if (isEpgConsumerActive()) notify();
            }, 320);
        }

        function loadEpgForChannel(streamId, silentCacheHit) {
            var cfg = state.providerConfig;
            if (!isValidConfig(cfg) || !isEpgConsumerActive() || epgInFlight[streamId]) return false;
            var pKey = G.CatalogSnapshotStore.providerKey(cfg);
            var cached = G.EpgCacheStore.load(pKey, streamId);
            var populatedFromCache = false;
            if (cached) {
                mergeEpgMapCapped(streamId, cached.programs);
                populatedFromCache = true;
                if (!silentCacheHit) notifyIfEpgRelevant();
                if ((Date.now() - cached.savedAtMs) < G.EpgCacheStore.EPG_TTL_MS) return populatedFromCache;
            }
            epgInFlight[streamId] = true;
            epgQueue.push(streamId);
            drainEpgQueue();
            return populatedFromCache;
        }

        function drainEpgQueue() {
            while (epgActiveCount < 2 && epgQueue.length > 0) {
                (function (streamId) {
                    if (!isEpgConsumerActive()) {
                        delete epgInFlight[streamId];
                        return;
                    }
                    epgActiveCount++;
                    var cfg = state.providerConfig;
                    var pKey = G.CatalogSnapshotStore.providerKey(cfg);
                    G.XtreamApiClient.fetchChannelEpg(cfg, streamId, 16).then(function (programs) {
                        G.EpgCacheStore.save(pKey, streamId, programs);
                        if (isEpgConsumerActive()) {
                            mergeEpgMapCapped(streamId, programs);
                            notifyIfEpgRelevant();
                        }
                    }).catch(function () {}).then(function () {
                        delete epgInFlight[streamId];
                        epgActiveCount--;
                        drainEpgQueue();
                    });
                })(epgQueue.shift());
            }
        }

        function prefetchVisibleEpg(channels) {
            if (!isEpgConsumerActive()) return;
            var anyCacheHit = false;
            var list = channels || [];
            for (var i = 0; i < list.length; i++) {
                var ch = list[i];
                if (ch && !state.epgByChannel[ch.streamId]) {
                    if (loadEpgForChannel(ch.streamId, true)) anyCacheHit = true;
                }
            }
            if (anyCacheHit) {
                setTimeout(notifyIfEpgRelevant, 0);
            }
        }

        function playLiveChannel(channel, fullscreen) {
            if (!channel || !isValidConfig(state.providerConfig)) return;
            var same = state.activeLiveChannel && state.activeLiveChannel.streamId === channel.streamId && navController.playerActive;
            if (same) {
                if (fullscreen) {
                    navController.setPlaybackMode(G.PlaybackMode.LIVE_FULLSCREEN);
                    navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                }
                return;
            }
            state.activeLiveChannel = channel;
            var primaryUrl = G.XtreamApiClient.buildLiveUrl(state.providerConfig, channel.streamId, 'ts');
            var hlsUrl = G.XtreamApiClient.buildLiveUrl(state.providerConfig, channel.streamId, 'm3u8');
            var rawUrl = G.XtreamApiClient.buildLiveRawUrl(state.providerConfig, channel.streamId);
            state.currentMedia = { type: 'live', item: channel, url: primaryUrl };
            state.activeFavoriteTarget = {
                key: 'live:' + channel.streamId,
                type: 'live',
                id: channel.streamId,
                name: channel.name,
                poster: channel.streamIcon,
                categoryId: channel.categoryId
            };
            navController.liveContext.selectedChannelId = channel.streamId;
            G.UserStateStore.recordRecentLiveChannel({ streamId: channel.streamId, name: channel.name });
            navController.enterPlayer(fullscreen ? G.PlaybackMode.LIVE_FULLSCREEN : G.PlaybackMode.LIVE_PREVIEW);
            playerController.playUrl(primaryUrl, {
                isLive: true,
                hlsFallbackUrl: hlsUrl,
                rawFallbackUrl: rawUrl
            });
            loadEpgForChannel(channel.streamId);
            notify();
        }

        function zapLiveChannel(delta) {
            var all = state.liveChannels;
            if (!all || all.length === 0) return false;
            var catId = navController.liveContext.activeCategoryId;
            var list;
            if (catId === 'favs') {
                var favIds = {};
                (state.favorites || []).forEach(function (f) {
                    if (f.type === 'live') favIds[f.id] = true;
                });
                list = all.filter(function (c) { return !!favIds[c.streamId]; });
            } else if (catId === 'all') {
                list = all;
            } else {
                list = (state.liveChannelsByCat && state.liveChannelsByCat[catId]) || [];
            }
            if (list.length === 0) list = all;
            var curId = state.activeLiveChannel ? state.activeLiveChannel.streamId : '';
            var curIdx = -1;
            for (var i = 0; i < list.length; i++) {
                if (list[i].streamId === curId) { curIdx = i; break; }
            }
            var nextIdx = curIdx < 0 ? 0 : (curIdx + delta + list.length) % list.length;
            var full = navController.playerActive && navController.playbackMode === G.PlaybackMode.LIVE_FULLSCREEN;
            playLiveChannel(list[nextIdx], full);
            return true;
        }

        function saveOriginFocus() {
            navController.lastOriginFocusKey = G.FocusManager.getCurrentKey() || null;
            var mc = document.getElementById('main-content');
            navController.lastOriginScrollTop = mc ? mc.scrollTop : 0;
        }

        function openMovie(movie, origin) {
            origin = origin || navController.currentSection;
            saveOriginFocus();
            if (origin === G.MainSection.MOVIES) {
                navController.moviesContext.focusedItemId = movie.streamId;
                navController.moviesContext.lastActiveZone = 2;
            }
            G.FocusManager.requestFocusKey('btn:play');
            navController.openMovieDetail(movie.streamId, origin);
            var cached = G.TmdbCacheStore.loadMetadata('movie', movie.streamId);
            state.currentMovieDetail = { movie: movie, meta: cached || null };
            notify();
            if (!cached) {
                G.TmdbApiClient.findMetadata(movie.name, movie.year, 'movie').then(function (meta) {
                    if (meta) {
                        G.TmdbCacheStore.saveMetadata('movie', movie.streamId, meta);
                        if (state.currentMovieDetail && state.currentMovieDetail.movie.streamId === movie.streamId) {
                            state.currentMovieDetail = { movie: movie, meta: meta };
                            notify();
                        }
                    }
                }).catch(function () {});
            }
        }

        function playMovie(movie, restart) {
            if (!movie || !isValidConfig(state.providerConfig)) return;
            var resumeMs = 0;
            if (restart) {
                G.UserStateStore.clearResumePosition('movie', movie.streamId);
                G.UserStateStore.removeContinueWatching('movie', movie.streamId);
                state.continueWatching = G.UserStateStore.getContinueWatching();
            } else {
                resumeMs = G.UserStateStore.getResumePosition('movie', movie.streamId);
            }
            var meta = state.currentMovieDetail && state.currentMovieDetail.meta;
            var poster = (meta && meta.posterUrl) ? meta.posterUrl : movie.streamIcon;
            state.currentVodTmdbId = (meta && meta.tmdbId) || parseInt(movie.tmdbId, 10) || 0;
            state.currentVodSeason = 0;
            state.currentVodEpisode = 0;
            var url = G.XtreamApiClient.buildMovieUrl(state.providerConfig, movie.streamId, movie.containerExtension);
            state.currentMedia = { type: 'movie', item: movie, url: url };
            state.activeFavoriteTarget = {
                key: 'movie:' + movie.streamId,
                type: 'movie',
                id: movie.streamId,
                name: movie.name,
                poster: poster,
                categoryId: movie.categoryId,
                containerExtension: movie.containerExtension
            };
            navController.enterPlayer(G.PlaybackMode.VOD_FULLSCREEN);
            playerController.playUrl(url, { isLive: false, startPositionMs: resumeMs });
            notify();
        }

        function openSeries(series, origin, initialSeason, initialEpisodeId) {
            origin = origin || navController.currentSection;
            saveOriginFocus();
            if (origin === G.MainSection.SERIES) {
                navController.seriesCatalogContext.focusedItemId = series.seriesId;
                navController.seriesCatalogContext.lastActiveZone = 2;
            }
            var seasonToFocus = initialEpisodeId ? (initialSeason || 1) : 1;
            G.FocusManager.requestFocusKey('btn:play');
            navController.openSeriesDetail(series.seriesId, origin, seasonToFocus, initialEpisodeId || '');
            var cachedMeta = G.TmdbCacheStore.loadMetadata('series', series.seriesId);
            var cachedDetail = state.seriesDetailCache[series.seriesId];
            state.currentSeriesDetail = { detail: cachedDetail || { series: series, seasons: [] }, meta: cachedMeta || null };
            notify();

            G.XtreamApiClient.fetchSeriesDetail(state.providerConfig, series).then(function (detail) {
                state.seriesDetailCache[series.seriesId] = detail;
                var queue = [];
                detail.seasons.forEach(function (s) {
                    s.episodes.forEach(function (ep) {
                        queue.push({ series: series, seasonNumber: s.seasonNumber, episode: ep });
                    });
                });
                state.episodeQueue = queue;
                if (state.currentSeriesDetail && state.currentSeriesDetail.detail.series.seriesId === series.seriesId) {
                    state.currentSeriesDetail = { detail: detail, meta: state.currentSeriesDetail.meta };
                    notify();
                }
            }).catch(function () {});

            if (!cachedMeta) {
                G.TmdbApiClient.findMetadata(series.name, series.releaseDate, 'series').then(function (meta) {
                    if (meta) {
                        G.TmdbCacheStore.saveMetadata('series', series.seriesId, meta);
                        if (state.currentSeriesDetail && state.currentSeriesDetail.detail.series.seriesId === series.seriesId) {
                            state.currentSeriesDetail = { detail: state.currentSeriesDetail.detail, meta: meta };
                            notify();
                        }
                    }
                }).catch(function () {});
            }
        }

        function playEpisode(series, seasonNumber, episode, restart) {
            if (!series || !episode || !isValidConfig(state.providerConfig)) return;
            for (var i = 0; i < state.episodeQueue.length; i++) {
                if (state.episodeQueue[i].episode.id === episode.id) {
                    state.episodeQueueIndex = i;
                    break;
                }
            }
            if (navController.seriesDetailContext) {
                navController.seriesDetailContext.selectedSeasonNumber = seasonNumber;
                navController.seriesDetailContext.focusedEpisodeId = episode.id;
                navController.seriesDetailContext.lastTargetKey = 'ep:' + seasonNumber + ':' + episode.id;
            }
            var resumeMs = 0;
            if (restart) {
                G.UserStateStore.clearResumePosition('episode', episode.id);
                G.UserStateStore.removeContinueWatching('episode', episode.id);
                state.continueWatching = G.UserStateStore.getContinueWatching();
            } else {
                resumeMs = G.UserStateStore.getResumePosition('episode', episode.id);
            }
            var meta = state.currentSeriesDetail && state.currentSeriesDetail.meta;
            var poster = (meta && meta.posterUrl) ? meta.posterUrl : series.cover;
            state.currentVodTmdbId = (meta && meta.tmdbId) || parseInt(series.tmdbId, 10) || 0;
            state.currentVodSeason = seasonNumber;
            state.currentVodEpisode = episode.episodeNum;
            triggeredNextForEpisodeId = '';
            cancelledNextForEpisodeId = '';
            cancelNextEpisodeCountdown();

            var url = G.XtreamApiClient.buildEpisodeUrl(state.providerConfig, episode.id, episode.containerExtension);
            state.currentMedia = { type: 'episode', item: episode, series: series, seasonNumber: seasonNumber, url: url };
            state.activeFavoriteTarget = {
                key: 'series:' + series.seriesId,
                type: 'series',
                id: series.seriesId,
                name: series.name,
                poster: poster,
                categoryId: series.categoryId
            };
            navController.enterPlayer(G.PlaybackMode.VOD_FULLSCREEN);
            playerController.playUrl(url, { isLive: false, startPositionMs: resumeMs });
            notify();
        }

        function cancelNextEpisodeCountdown() {
            if (nextEpisodeTimer) {
                clearInterval(nextEpisodeTimer);
                nextEpisodeTimer = null;
            }
            state.nextEpisodeTitle = null;
            state.nextEpisodeCountdown = 0;
        }

        function triggerNextEpisodePrompt(currentEpisodeId) {
            var nextIdx = state.episodeQueueIndex + 1;
            if (state.episodeQueueIndex < 0 || nextIdx >= state.episodeQueue.length) return;
            triggeredNextForEpisodeId = currentEpisodeId;
            var next = state.episodeQueue[nextIdx];
            state.nextEpisodeTitle = next.series.name + ' · T' + next.seasonNumber + ' E' + next.episode.episodeNum + ' · ' + next.episode.title;
            state.nextEpisodeCountdown = 8;
            navController.setPlayerOverlay(G.PlayerOverlayState.NextEpisodePrompt);
            if (nextEpisodeTimer) clearInterval(nextEpisodeTimer);
            nextEpisodeTimer = setInterval(function () {
                state.nextEpisodeCountdown--;
                if (state.nextEpisodeCountdown <= 0) {
                    playNextEpisodeNow();
                } else {
                    notify();
                }
            }, 1000);
            notify();
        }

        function playNextEpisodeNow() {
            cancelNextEpisodeCountdown();
            var nextIdx = state.episodeQueueIndex + 1;
            if (state.episodeQueueIndex >= 0 && nextIdx < state.episodeQueue.length) {
                var next = state.episodeQueue[nextIdx];
                playEpisode(next.series, next.seasonNumber, next.episode, true);
            }
        }

        function cancelNextEpisodePrompt() {
            var cur = state.episodeQueue[state.episodeQueueIndex];
            cancelledNextForEpisodeId = cur ? cur.episode.id : '';
            cancelNextEpisodeCountdown();
            navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
        }

        function hasNextEpisode() {
            return state.currentMedia && state.currentMedia.type === 'episode' &&
                state.episodeQueueIndex >= 0 && (state.episodeQueueIndex + 1) < state.episodeQueue.length;
        }

        function saveCurrentVodProgress() {
            var m = state.currentMedia;
            if (!m || m.type === 'live') return;
            var pos = playerController.state.currentPositionMs;
            var dur = playerController.state.durationMs;
            if (m.type === 'movie') {
                var mDetailMeta = (state.currentMovieDetail && state.currentMovieDetail.movie &&
                    state.currentMovieDetail.movie.streamId === m.item.streamId)
                    ? state.currentMovieDetail.meta : null;
                var mCachedMeta = (!mDetailMeta || !mDetailMeta.posterUrl)
                    ? G.TmdbCacheStore.loadMetadata('movie', m.item.streamId) : null;
                var moviePoster = (mDetailMeta && mDetailMeta.posterUrl) ||
                    (mCachedMeta && mCachedMeta.posterUrl) ||
                    m.item.streamIcon || '';
                G.UserStateStore.upsertContinueWatching({
                    key: 'movie:' + m.item.streamId,
                    type: 'movie',
                    id: m.item.streamId,
                    title: m.item.name,
                    subtitle: G.TimeAndEpgUtils.formatPlaybackTime(pos),
                    poster: moviePoster,
                    positionMs: pos,
                    durationMs: dur,
                    updatedAt: Date.now()
                });
            } else if (m.type === 'episode') {
                var sDetailMeta = (state.currentSeriesDetail && state.currentSeriesDetail.series &&
                    state.currentSeriesDetail.series.seriesId === m.series.seriesId)
                    ? state.currentSeriesDetail.meta : null;
                var sCachedMeta = (!sDetailMeta || !sDetailMeta.posterUrl)
                    ? G.TmdbCacheStore.loadMetadata('series', m.series.seriesId) : null;
                var seriesPoster = (sDetailMeta && sDetailMeta.posterUrl) ||
                    (sCachedMeta && sCachedMeta.posterUrl) ||
                    m.series.cover || '';
                G.UserStateStore.upsertContinueWatching({
                    key: 'episode:' + m.item.id,
                    type: 'episode',
                    id: m.item.id,
                    title: m.series.name,
                    subtitle: 'T' + m.seasonNumber + ' · E' + m.item.episodeNum + ' · ' + m.item.title,
                    poster: seriesPoster,
                    positionMs: pos,
                    durationMs: dur,
                    updatedAt: Date.now(),
                    seriesId: m.series.seriesId,
                    episodeId: m.item.id,
                    seasonNumber: m.seasonNumber
                });
            }
            state.continueWatching = G.UserStateStore.getContinueWatching();
            state.continueWatchingVer = (state.continueWatchingVer || 0) + 1;
        }

        // Watch player progress for Continue Watching + Next Episode autoplay
        playerController.subscribe(function (ps) {
            var m = state.currentMedia;
            if (!m || m.type === 'live') return;
            if (m.type === 'episode' && state.autoplayNextEpisode && ps.isPlaying && ps.durationMs > 90000) {
                var rem = ps.durationMs - ps.currentPositionMs;
                if (rem > 0 && rem <= 20000 && triggeredNextForEpisodeId !== m.item.id && cancelledNextForEpisodeId !== m.item.id) {
                    triggerNextEpisodePrompt(m.item.id);
                }
            }
        });

        function performSearch(query) {
            navController.searchContext.query = query;
            if (searchTimer) clearTimeout(searchTimer);
            var trimmed = (query || '').trim();
            var norm = G.TitleNormalizer.normalizeSearch(trimmed);
            if (!norm) {
                state.searchResults = { channels: [], movies: [], series: [], programs: [] };
                state.isSearching = false;
                notify();
                return;
            }
            var tokens = norm.split(' ').filter(function (t) { return t.length > 0; });
            function matchDirect(text) {
                var n = G.TitleNormalizer.normalizeSearch(text);
                if (n.indexOf(norm) !== -1) return true;
                return tokens.length > 1 && tokens.every(function (t) { return n.indexOf(t) !== -1; });
            }

            state.searchResults = {
                movies: state.movies.filter(function (m) { return matchDirect(m.name + ' ' + (m.genre || '') + ' ' + (m.year || '')); }).slice(0, 35),
                series: state.series.filter(function (s) { return matchDirect(s.name + ' ' + (s.genre || '') + ' ' + (s.releaseDate || '')); }).slice(0, 35),
                channels: state.liveChannels.filter(function (c) { return matchDirect(c.name); }).slice(0, 35),
                programs: []
            };
            var now = Date.now();
            var progsOut = [];
            for (var ci = 0; ci < state.liveChannels.length && progsOut.length < 35; ci++) {
                var ch = state.liveChannels[ci];
                var evs = state.epgByChannel[ch.streamId] || [];
                for (var ei = 0; ei < evs.length && progsOut.length < 35; ei++) {
                    var p = evs[ei];
                    if (p.endMs <= now) continue;
                    if (matchDirect(p.title + ' ' + ch.name)) {
                        progsOut.push({ channel: ch, program: p, isCurrent: p.startMs <= now && p.endMs > now });
                    }
                }
            }
            state.searchResults.programs = progsOut;

            if (norm.length >= 3) {
                state.isSearching = true;
                notify();
                searchTimer = setTimeout(function () {
                    G.TmdbApiClient.resolveAlternateSearchTitles(trimmed).then(function (altTitles) {
                        if (altTitles && altTitles.length > 0) {
                            function matchAlt(text) {
                                var n = G.TitleNormalizer.normalizeSearch(text);
                                return matchDirect(text) || altTitles.some(function (a) { return n.indexOf(a) !== -1; });
                            }
                            state.searchResults.movies = state.movies.filter(function (m) { return matchAlt(m.name); }).slice(0, 35);
                            state.searchResults.series = state.series.filter(function (s) { return matchAlt(s.name); }).slice(0, 35);
                        }
                        state.isSearching = false;
                        notify();
                    }).catch(function () {
                        state.isSearching = false;
                        notify();
                    });
                }, 320);
            } else {
                state.isSearching = false;
                notify();
            }
        }

        function setUiScale(scale) {
            state.uiScale = Math.max(0.60, Math.min(1.05, scale));
            G.UserStateStore.setUiScale(state.uiScale);
            notify();
        }

        function setAutoplayNextEpisode(enabled) {
            state.autoplayNextEpisode = !!enabled;
            G.UserStateStore.setAutoplayNextEpisode(state.autoplayNextEpisode);
            notify();
        }

        function saveProvider(cfg) {
            G.CredentialsStore.saveProvider(cfg);
            state.providerConfig = G.CredentialsStore.loadProvider();
            state.providerStatus = 'Configuración guardada de forma segura.';
            notify();
            if (isValidConfig(state.providerConfig)) {
                return refreshCatalogs(state.providerConfig);
            }
        }

        function testAndConnect(cfg) {
            if (!isValidConfig(cfg)) {
                state.providerStatus = 'Completa URL (http:// o https://), usuario y contraseña.';
                notify();
                return Promise.resolve();
            }
            G.CredentialsStore.saveProvider(cfg);
            state.providerConfig = G.CredentialsStore.loadProvider();
            state.providerStatus = 'Probando conexión…';
            notify();
            return G.XtreamApiClient.authenticate(state.providerConfig).then(function (res) {
                state.providerExpiry = res.expiryFormatted;
                if (res.authenticated) {
                    state.isConnected = true;
                    state.providerStatus = 'Conexión correcta. Cargando catálogos…';
                    notify();
                    return refreshCatalogs(state.providerConfig);
                } else {
                    state.providerStatus = res.statusMessage;
                    notify();
                }
            }).catch(function (err) {
                state.providerStatus = 'No se pudo conectar: ' + G.SafeLogger.redact(err.message);
                notify();
            });
        }

        function refreshCatalogsManually() {
            if (!isValidConfig(state.providerConfig)) {
                state.providerStatus = 'Configura tu proveedor primero.';
                notify();
                return Promise.resolve();
            }
            return refreshCatalogs(state.providerConfig);
        }

        function toggleFavorite(entry) {
            var added = G.UserStateStore.toggleFavorite(entry);
            state.favorites = G.UserStateStore.getFavorites();
            state.favoritesVer = (state.favoritesVer || 0) + 1;
            notify();
            return added;
        }

        function toggleCurrentPlaybackFavorite() {
            if (!state.activeFavoriteTarget) return null;
            return toggleFavorite(state.activeFavoriteTarget);
        }

        function isCurrentPlaybackFavorite() {
            if (!state.activeFavoriteTarget) return false;
            var key = state.activeFavoriteTarget.key;
            return state.favorites.some(function (f) { return f.key === key; });
        }

        function toggleWatched(type, id, title) {
            var next = !G.UserStateStore.isWatched(type, id);
            G.UserStateStore.setWatched(type, id, title, next);
            state.watchedMap = G.UserStateStore.getWatchedMap();
            state.watchedVer = (state.watchedVer || 0) + 1;
            state.continueWatching = G.UserStateStore.getContinueWatching();
            state.continueWatchingVer = (state.continueWatchingVer || 0) + 1;
            notify();
        }

        function removeContinueWatching(type, id) {
            G.UserStateStore.removeContinueWatching(type, id);
            state.continueWatching = G.UserStateStore.getContinueWatching();
            state.continueWatchingVer = (state.continueWatchingVer || 0) + 1;
            notify();
        }

        function searchOnlineSubtitles(language) {
            var m = state.currentMedia;
            var rawTitle = m ? (m.series ? m.series.name : (m.item.name || m.item.title || '')) : '';
            var clean = G.TitleNormalizer.cleanTmdbTitle(rawTitle);
            state.onlineSubStatus = 'Buscando subtítulos…';
            state.onlineSubResults = [];
            notify();
            G.OpenSubtitlesClient.search(state.openSubtitlesConfig, clean, language, state.currentVodTmdbId, state.currentVodSeason, state.currentVodEpisode)
                .then(function (list) {
                    if (list.length === 0 && state.currentVodTmdbId > 0) {
                        return G.OpenSubtitlesClient.search(state.openSubtitlesConfig, clean, language, 0, state.currentVodSeason, state.currentVodEpisode);
                    }
                    return list;
                })
                .then(function (list) {
                    state.onlineSubResults = list || [];
                    state.onlineSubStatus = state.onlineSubResults.length === 0 ? 'No se encontraron subtítulos.' : (state.onlineSubResults.length + ' resultados');
                    notify();
                })
                .catch(function (err) {
                    state.onlineSubStatus = err.message || 'Error al buscar subtítulos';
                    notify();
                });
        }

        function downloadAndApplySubtitle(item) {
            state.onlineSubStatus = 'Descargando subtítulo…';
            notify();
            G.OpenSubtitlesClient.downloadSrtText(state.openSubtitlesConfig, item.fileId).then(function (srt) {
                playerController.loadExternalSrt(srt);
                state.onlineSubStatus = 'Subtítulo aplicado';
                navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                notify();
            }).catch(function (err) {
                state.onlineSubStatus = err.message || 'No se pudo descargar el subtítulo';
                notify();
            });
        }

        // --- Live Sports Now (Exact 1:1 port of GallazosAppState.kt) ---
        var INT_MIN = -2147483648;

        function clampInt(val, minV, maxV) {
            if (val < minV) return minV;
            if (val > maxV) return maxV;
            return val;
        }

        function truncHalf(n) {
            return (n / 2) | 0;
        }

        function strHas(haystack, needle) {
            return haystack.indexOf(needle) !== -1;
        }

        function anyInList(list, pred) {
            for (var i = 0; i < list.length; i++) {
                if (pred(list[i])) return true;
            }
            return false;
        }

        function makeRule(label, targetRegion, requiredAny, forbiddenAny, priorityBonus, isLocalBroadcastAffiliate) {
            return {
                label: label,
                targetRegion: targetRegion || null,
                requiredAny: requiredAny || [],
                forbiddenAny: forbiddenAny || [],
                priorityBonus: priorityBonus || 0,
                isLocalBroadcastAffiliate: !!isLocalBroadcastAffiliate
            };
        }

        var TEAM_ALIASES = {
            aek: ['aek atenas', 'aek athens'],
            athens: ['atenas'],
            atenas: ['athens'],
            olympiacos: ['olympiakos', 'olimpiacos'],
            olympiakos: ['olympiacos', 'olimpiacos'],
            munich: ['munchen'],
            munchen: ['munich'],
            guadalajara: ['chivas'],
            chivas: ['guadalajara'],
            pumas: ['unam'],
            unam: ['pumas'],
            tigres: ['uanl'],
            uanl: ['tigres'],
            tomateros: ['culiacan'],
            venados: ['mazatlan'],
            naranjeros: ['hermosillo'],
            charros: ['jalisco'],
            yaquis: ['obregon'],
            caneros: ['mochis'],
            aguilas: ['mexicali'],
            algodoneros: ['guasave'],
            sultanes: ['monterrey'],
            mayos: ['navojoa'],
            jaguares: ['nayarit', 'tepic'],
            athletic: ['bilbao'],
            bilbao: ['athletic'],
            tottenham: ['spurs'],
            wolverhampton: ['wolves'],
            nottingham: ['nottm'],
            'manchester united': ['man utd', 'man united'],
            'manchester city': ['man city'],
            'paris saint germain': ['psg'],
            barcelona: ['barca'],
            bayern: ['munich', 'munchen'],
            appalachian: ['app state'],
            'middle tennessee': ['mtsu'],
            // National teams EN <-> ES aliases
            'united states': ['estados unidos', 'eeuu', 'usa'],
            'estados unidos': ['united states', 'usa'],
            'dominican republic': ['republica dominicana', 'dominicana'],
            'republica dominicana': ['dominican republic', 'dominicana'],
            germany: ['alemania'],
            alemania: ['germany'],
            spain: ['espana'],
            espana: ['spain'],
            france: ['francia'],
            francia: ['france'],
            england: ['inglaterra'],
            inglaterra: ['england'],
            italy: ['italia'],
            italia: ['italy'],
            brazil: ['brasil'],
            brasil: ['brazil'],
            netherlands: ['paises bajos', 'holanda'],
            'paises bajos': ['netherlands', 'holanda'],
            holanda: ['netherlands', 'paises bajos'],
            japan: ['japon'],
            japon: ['japan'],
            'south korea': ['corea del sur', 'corea'],
            'corea del sur': ['south korea', 'korea'],
            morocco: ['marruecos'],
            marruecos: ['morocco'],
            switzerland: ['suiza'],
            suiza: ['switzerland'],
            belgium: ['belgica'],
            belgica: ['belgium'],
            croatia: ['croacia'],
            croacia: ['croatia'],
            denmark: ['dinamarca'],
            dinamarca: ['denmark'],
            sweden: ['suecia'],
            suecia: ['sweden'],
            poland: ['polonia'],
            polonia: ['poland'],
            turkey: ['turquia'],
            turquia: ['turkey'],
            'saudi arabia': ['arabia saudita'],
            'arabia saudita': ['saudi arabia'],
            'ivory coast': ['costa de marfil'],
            'costa de marfil': ['ivory coast'],
            'south africa': ['sudafrica'],
            sudafrica: ['south africa'],
            scotland: ['escocia'],
            escocia: ['scotland'],
            wales: ['gales'],
            gales: ['wales'],
            'new zealand': ['nueva zelanda'],
            'nueva zelanda': ['new zealand'],
            'chinese taipei': ['taiwan', 'taipei']
        };

        var SPANISH_CHANNEL_SIGNALS = [
            'espn deportes', 'fox deportes', 'tudn', 'univision', 'unimas', 'telemundo',
            'universo', 'canal 5', 'canal 9', 'nu9ve', 'azteca', 'estrellas', 'claro sport',
            'caliente', 'afizzionados', 'hi sport', 'multimedios', 'fox sports premium',
            'movistar', 'dazn laliga', 'vamos', 'gol tv', 'goltv', 'espanol', 'latino',
            'mexico', 'espana', 'tvc deportes', 'megasport', 'imagen', 'jonron',
            ' mx ', ' es '
        ];

        // Local US/CA broadcast TV market keywords + affiliate call signs for NFL (32), NBA (30), MLB (30), NHL (32)
        // Keys prefixed with "NFL:", "NBA:", "MLB:", "NHL:" resolve duplicate nicknames (Jets, Giants, Panthers, Cardinals, Rangers, Kings)
        var TEAM_LOCAL_MARKETS = [
            // New England / Boston
            ['patriots', ['new england', 'boston', 'massachusetts', 'providence', 'wbz', 'wfxt', 'whdh', 'wcvb']],
            ['celtics', ['boston', 'new england', 'massachusetts', 'wbz', 'wfxt', 'whdh', 'wcvb']],
            ['red sox', ['boston', 'new england', 'massachusetts', 'wbz', 'wfxt', 'whdh', 'wcvb']],
            ['bruins', ['boston', 'new england', 'massachusetts', 'wbz', 'wfxt', 'whdh', 'wcvb']],
            ['new england', ['new england', 'boston', 'massachusetts', 'providence', 'wbz', 'wfxt', 'whdh', 'wcvb']],
            ['boston', ['boston', 'new england', 'massachusetts', 'wbz', 'wfxt', 'whdh', 'wcvb']],
            // New York / New Jersey
            ['NFL:jets', ['new york', 'nyc', 'ny', 'new jersey', 'wcbs', 'wnyw', 'wnbc', 'wabc']],
            ['NFL:giants', ['new york', 'nyc', 'ny', 'new jersey', 'wcbs', 'wnyw', 'wnbc', 'wabc']],
            ['knicks', ['new york', 'nyc', 'ny', 'wcbs', 'wnyw', 'wnbc', 'wabc']],
            ['nets', ['new york', 'brooklyn', 'nyc', 'ny', 'wcbs', 'wnyw', 'wnbc', 'wabc']],
            ['yankees', ['new york', 'nyc', 'ny', 'wcbs', 'wnyw', 'wnbc', 'wabc']],
            ['mets', ['new york', 'nyc', 'ny', 'wcbs', 'wnyw', 'wnbc', 'wabc']],
            ['NHL:rangers', ['new york', 'nyc', 'ny', 'wcbs', 'wnyw', 'wnbc', 'wabc']],
            ['islanders', ['new york', 'long island', 'nyc', 'ny', 'wcbs', 'wnyw', 'wnbc', 'wabc']],
            ['devils', ['new jersey', 'new york', 'newark', 'wcbs', 'wnyw', 'wnbc', 'wabc']],
            ['new york', ['new york', 'nyc', 'ny', 'wcbs', 'wnyw', 'wnbc', 'wabc']],
            // Buffalo
            ['bills', ['buffalo', 'rochester', 'wivb', 'wutv', 'wgrz', 'wkbw']],
            ['sabres', ['buffalo', 'rochester', 'wivb', 'wutv', 'wgrz', 'wkbw']],
            ['buffalo', ['buffalo', 'rochester', 'wivb', 'wutv', 'wgrz', 'wkbw']],
            // Miami / South Florida
            ['dolphins', ['miami', 'fort lauderdale', 'south florida', 'wfor', 'wsvn', 'wtvj', 'wplg']],
            ['heat', ['miami', 'fort lauderdale', 'south florida', 'wfor', 'wsvn', 'wtvj', 'wplg']],
            ['marlins', ['miami', 'fort lauderdale', 'south florida', 'wfor', 'wsvn', 'wtvj', 'wplg']],
            ['NHL:panthers', ['miami', 'fort lauderdale', 'florida', 'wfor', 'wsvn', 'wtvj', 'wplg']],
            ['miami', ['miami', 'fort lauderdale', 'wfor', 'wsvn', 'wtvj', 'wplg']],
            // Baltimore
            ['ravens', ['baltimore', 'maryland', 'wjz', 'wbff', 'wbal', 'wmar']],
            ['orioles', ['baltimore', 'maryland', 'wjz', 'wbff', 'wbal', 'wmar']],
            ['baltimore', ['baltimore', 'maryland', 'wjz', 'wbff', 'wbal', 'wmar']],
            // Cincinnati
            ['bengals', ['cincinnati', 'wkrc', 'wxix', 'wlwt', 'wcpo']],
            ['reds', ['cincinnati', 'wkrc', 'wxix', 'wlwt', 'wcpo']],
            ['cincinnati', ['cincinnati', 'wkrc', 'wxix', 'wlwt', 'wcpo']],
            // Cleveland
            ['browns', ['cleveland', 'woio', 'wjw', 'wkyc', 'wews']],
            ['cavaliers', ['cleveland', 'woio', 'wjw', 'wkyc', 'wews']],
            ['guardians', ['cleveland', 'woio', 'wjw', 'wkyc', 'wews']],
            ['cleveland', ['cleveland', 'woio', 'wjw', 'wkyc', 'wews']],
            // Pittsburgh
            ['steelers', ['pittsburgh', 'kdka', 'wpgh', 'wpxi', 'wtae']],
            ['pirates', ['pittsburgh', 'kdka', 'wpgh', 'wpxi', 'wtae']],
            ['penguins', ['pittsburgh', 'kdka', 'wpgh', 'wpxi', 'wtae']],
            ['pittsburgh', ['pittsburgh', 'kdka', 'wpgh', 'wpxi', 'wtae']],
            // Houston
            ['texans', ['houston', 'khou', 'kriv', 'kprc', 'ktrk']],
            ['rockets', ['houston', 'khou', 'kriv', 'kprc', 'ktrk']],
            ['astros', ['houston', 'khou', 'kriv', 'kprc', 'ktrk']],
            ['houston', ['houston', 'khou', 'kriv', 'kprc', 'ktrk']],
            // Indianapolis
            ['colts', ['indianapolis', 'indiana', 'indy', 'wttv', 'wxin', 'wthr', 'wrtv']],
            ['pacers', ['indianapolis', 'indiana', 'indy', 'wttv', 'wxin', 'wthr', 'wrtv']],
            ['indianapolis', ['indianapolis', 'indiana', 'wttv', 'wxin', 'wthr', 'wrtv']],
            // Jacksonville
            ['jaguars', ['jacksonville', 'wjax', 'wfox', 'wtlv', 'wjxx']],
            ['jacksonville', ['jacksonville', 'wjax', 'wfox', 'wtlv', 'wjxx']],
            // Nashville / Tennessee
            ['titans', ['nashville', 'tennessee', 'wtvf', 'wztv', 'wsmv', 'wkrn']],
            ['predators', ['nashville', 'tennessee', 'wtvf', 'wztv', 'wsmv', 'wkrn']],
            ['tennessee', ['nashville', 'tennessee', 'wtvf', 'wztv', 'wsmv', 'wkrn']],
            // Denver / Colorado
            ['broncos', ['denver', 'colorado', 'kcnc', 'kdvr', 'kusa', 'kmgh']],
            ['nuggets', ['denver', 'colorado', 'kcnc', 'kdvr', 'kusa', 'kmgh']],
            ['rockies', ['denver', 'colorado', 'kcnc', 'kdvr', 'kusa', 'kmgh']],
            ['avalanche', ['denver', 'colorado', 'kcnc', 'kdvr', 'kusa', 'kmgh']],
            ['denver', ['denver', 'colorado', 'kcnc', 'kdvr', 'kusa', 'kmgh']],
            ['colorado', ['denver', 'colorado', 'kcnc', 'kdvr', 'kusa', 'kmgh']],
            // Kansas City
            ['chiefs', ['kansas city', 'kc', 'kansas', 'kctv', 'wdaf', 'kshb', 'kmbc']],
            ['royals', ['kansas city', 'kc', 'kansas', 'kctv', 'wdaf', 'kshb', 'kmbc']],
            ['kansas city', ['kansas city', 'kc', 'kctv', 'wdaf', 'kshb', 'kmbc']],
            // Las Vegas
            ['raiders', ['las vegas', 'vegas', 'nevada', 'klas', 'kvvu', 'ksnv', 'ktnv']],
            ['golden knights', ['las vegas', 'vegas', 'nevada', 'klas', 'kvvu', 'ksnv', 'ktnv']],
            ['las vegas', ['las vegas', 'vegas', 'klas', 'kvvu', 'ksnv', 'ktnv']],
            // Los Angeles / Anaheim
            ['chargers', ['los angeles', 'la', 'kcbs', 'kttv', 'knbc', 'kabc']],
            ['rams', ['los angeles', 'la', 'kcbs', 'kttv', 'knbc', 'kabc']],
            ['lakers', ['los angeles', 'la', 'kcbs', 'kttv', 'knbc', 'kabc']],
            ['clippers', ['los angeles', 'la', 'kcbs', 'kttv', 'knbc', 'kabc']],
            ['dodgers', ['los angeles', 'la', 'kcbs', 'kttv', 'knbc', 'kabc']],
            ['angels', ['los angeles', 'anaheim', 'la', 'kcbs', 'kttv', 'knbc', 'kabc']],
            ['NHL:kings', ['los angeles', 'la', 'kcbs', 'kttv', 'knbc', 'kabc']],
            ['ducks', ['los angeles', 'anaheim', 'la', 'kcbs', 'kttv', 'knbc', 'kabc']],
            ['los angeles', ['los angeles', 'la', 'kcbs', 'kttv', 'knbc', 'kabc']],
            // Dallas / Fort Worth
            ['cowboys', ['dallas', 'fort worth', 'dfw', 'ktvt', 'kdfw', 'kxas', 'wfaa']],
            ['mavericks', ['dallas', 'fort worth', 'dfw', 'ktvt', 'kdfw', 'kxas', 'wfaa']],
            ['MLB:rangers', ['dallas', 'fort worth', 'dfw', 'ktvt', 'kdfw', 'kxas', 'wfaa']],
            ['stars', ['dallas', 'fort worth', 'dfw', 'ktvt', 'kdfw', 'kxas', 'wfaa']],
            ['dallas', ['dallas', 'fort worth', 'dfw', 'ktvt', 'kdfw', 'kxas', 'wfaa']],
            // Philadelphia
            ['eagles', ['philadelphia', 'philly', 'kyw', 'wtxf', 'wcau', 'wpvi']],
            ['76ers', ['philadelphia', 'philly', 'kyw', 'wtxf', 'wcau', 'wpvi']],
            ['sixers', ['philadelphia', 'philly', 'kyw', 'wtxf', 'wcau', 'wpvi']],
            ['phillies', ['philadelphia', 'philly', 'kyw', 'wtxf', 'wcau', 'wpvi']],
            ['flyers', ['philadelphia', 'philly', 'kyw', 'wtxf', 'wcau', 'wpvi']],
            ['philadelphia', ['philadelphia', 'philly', 'kyw', 'wtxf', 'wcau', 'wpvi']],
            // Washington DC
            ['commanders', ['washington', 'dc', 'wusa', 'wttg', 'wrc', 'wjla']],
            ['wizards', ['washington', 'dc', 'wusa', 'wttg', 'wrc', 'wjla']],
            ['nationals', ['washington', 'dc', 'wusa', 'wttg', 'wrc', 'wjla']],
            ['capitals', ['washington', 'dc', 'wusa', 'wttg', 'wrc', 'wjla']],
            ['washington', ['washington', 'dc', 'wusa', 'wttg', 'wrc', 'wjla']],
            // Chicago
            ['bears', ['chicago', 'illinois', 'wbbm', 'wfld', 'wmaq', 'wls']],
            ['bulls', ['chicago', 'illinois', 'wbbm', 'wfld', 'wmaq', 'wls']],
            ['cubs', ['chicago', 'illinois', 'wbbm', 'wfld', 'wmaq', 'wls']],
            ['white sox', ['chicago', 'illinois', 'wbbm', 'wfld', 'wmaq', 'wls']],
            ['blackhawks', ['chicago', 'illinois', 'wbbm', 'wfld', 'wmaq', 'wls']],
            ['chicago', ['chicago', 'wbbm', 'wfld', 'wmaq', 'wls']],
            // Detroit
            ['lions', ['detroit', 'michigan', 'wwj', 'wjbk', 'wdiv', 'wxyz']],
            ['pistons', ['detroit', 'michigan', 'wwj', 'wjbk', 'wdiv', 'wxyz']],
            ['tigers', ['detroit', 'michigan', 'wwj', 'wjbk', 'wdiv', 'wxyz']],
            ['red wings', ['detroit', 'michigan', 'wwj', 'wjbk', 'wdiv', 'wxyz']],
            ['detroit', ['detroit', 'michigan', 'wwj', 'wjbk', 'wdiv', 'wxyz']],
            // Green Bay / Milwaukee / Wisconsin
            ['packers', ['green bay', 'milwaukee', 'wisconsin', 'wfrv', 'wluk', 'wdjt', 'witi', 'wtmj', 'wisn']],
            ['bucks', ['milwaukee', 'wisconsin', 'wdjt', 'witi', 'wtmj', 'wisn']],
            ['brewers', ['milwaukee', 'wisconsin', 'wdjt', 'witi', 'wtmj', 'wisn']],
            ['green bay', ['green bay', 'milwaukee', 'wisconsin', 'wfrv', 'wluk', 'wdjt', 'witi']],
            ['milwaukee', ['milwaukee', 'wisconsin', 'wdjt', 'witi', 'wtmj', 'wisn']],
            // Minnesota / Minneapolis
            ['vikings', ['minnesota', 'minneapolis', 'st paul', 'twin cities', 'wcco', 'kmsp', 'kare', 'kstp']],
            ['timberwolves', ['minnesota', 'minneapolis', 'st paul', 'wcco', 'kmsp', 'kare', 'kstp']],
            ['twins', ['minnesota', 'minneapolis', 'st paul', 'wcco', 'kmsp', 'kare', 'kstp']],
            ['wild', ['minnesota', 'minneapolis', 'st paul', 'wcco', 'kmsp', 'kare', 'kstp']],
            ['minnesota', ['minnesota', 'minneapolis', 'st paul', 'wcco', 'kmsp', 'kare', 'kstp']],
            // Atlanta
            ['falcons', ['atlanta', 'georgia', 'wanf', 'waga', 'wxia', 'wsb']],
            ['hawks', ['atlanta', 'georgia', 'wanf', 'waga', 'wxia', 'wsb']],
            ['braves', ['atlanta', 'georgia', 'wanf', 'waga', 'wxia', 'wsb']],
            ['atlanta', ['atlanta', 'georgia', 'wanf', 'waga', 'wxia', 'wsb']],
            // Carolina / Charlotte / Raleigh
            ['NFL:panthers', ['charlotte', 'carolina', 'north carolina', 'wbtv', 'wjzy', 'wcnc', 'wsoc']],
            ['hornets', ['charlotte', 'carolina', 'wbtv', 'wjzy', 'wcnc', 'wsoc']],
            ['hurricanes', ['raleigh', 'charlotte', 'carolina', 'wral', 'wncn', 'wbtv']],
            ['carolina', ['charlotte', 'carolina', 'raleigh', 'wbtv', 'wjzy', 'wcnc', 'wsoc']],
            // New Orleans
            ['saints', ['new orleans', 'louisiana', 'wwl', 'wvue', 'wdsu', 'wgno']],
            ['pelicans', ['new orleans', 'louisiana', 'wwl', 'wvue', 'wdsu', 'wgno']],
            ['new orleans', ['new orleans', 'louisiana', 'wwl', 'wvue', 'wdsu', 'wgno']],
            // Tampa Bay
            ['buccaneers', ['tampa', 'tampa bay', 'wtsp', 'wtvt', 'wfla', 'wfts']],
            ['bucs', ['tampa', 'tampa bay', 'wtsp', 'wtvt', 'wfla', 'wfts']],
            ['rays', ['tampa', 'tampa bay', 'wtsp', 'wtvt', 'wfla', 'wfts']],
            ['lightning', ['tampa', 'tampa bay', 'wtsp', 'wtvt', 'wfla', 'wfts']],
            ['tampa', ['tampa', 'tampa bay', 'wtsp', 'wtvt', 'wfla', 'wfts']],
            // Arizona / Phoenix
            ['NFL:cardinals', ['arizona', 'phoenix', 'kpho', 'ksaz', 'kpnx', 'knxv']],
            ['suns', ['phoenix', 'arizona', 'kpho', 'ksaz', 'kpnx', 'knxv']],
            ['diamondbacks', ['phoenix', 'arizona', 'kpho', 'ksaz', 'kpnx', 'knxv']],
            ['arizona', ['arizona', 'phoenix', 'kpho', 'ksaz', 'kpnx', 'knxv']],
            ['phoenix', ['phoenix', 'arizona', 'kpho', 'ksaz', 'kpnx', 'knxv']],
            // San Francisco / Bay Area
            ['49ers', ['san francisco', 'bay area', 'oakland', 'san jose', 'kpix', 'ktvu', 'kntv', 'kgo']],
            ['warriors', ['san francisco', 'bay area', 'oakland', 'san jose', 'kpix', 'ktvu', 'kntv', 'kgo']],
            ['MLB:giants', ['san francisco', 'bay area', 'oakland', 'san jose', 'kpix', 'ktvu', 'kntv', 'kgo']],
            ['sharks', ['san jose', 'san francisco', 'bay area', 'kpix', 'ktvu', 'kntv', 'kgo']],
            ['athletics', ['sacramento', 'oakland', 'bay area', 'kovr', 'ktxl', 'kpix', 'ktvu']],
            ['san francisco', ['san francisco', 'bay area', 'kpix', 'ktvu', 'kntv', 'kgo']],
            // Seattle
            ['seahawks', ['seattle', 'kiro', 'kcpq', 'king', 'komo']],
            ['mariners', ['seattle', 'kiro', 'kcpq', 'king', 'komo']],
            ['kraken', ['seattle', 'kiro', 'kcpq', 'king', 'komo']],
            ['seattle', ['seattle', 'kiro', 'kcpq', 'king', 'komo']],
            // Additional NBA / MLB / NHL markets
            ['magic', ['orlando', 'wkmg', 'wofl', 'wesh', 'wftv']],
            ['spurs', ['san antonio', 'kens', 'kabb', 'woai', 'ksat']],
            ['NBA:kings', ['sacramento', 'kovr', 'ktxl', 'kcra', 'kxtx']],
            ['trail blazers', ['portland', 'oregon', 'koin', 'kptv', 'kgw', 'katu']],
            ['blazers', ['portland', 'oregon', 'koin', 'kptv', 'kgw', 'katu']],
            ['jazz', ['utah', 'salt lake', 'kutv', 'kstu', 'ksl', 'ktvx']],
            ['utah', ['utah', 'salt lake', 'kutv', 'kstu', 'ksl', 'ktvx']],
            ['grizzlies', ['memphis', 'wreg', 'whbq', 'wmc', 'watn']],
            ['thunder', ['oklahoma', 'oklahoma city', 'kwtv', 'kokh', 'kfor', 'koco']],
            ['padres', ['san diego', 'kfmb', 'kswb', 'knsd', 'kgtv']],
            ['MLB:cardinals', ['st louis', 'saint louis', 'missouri', 'kmov', 'ktvi', 'ksdk', 'kdnl']],
            ['blues', ['st louis', 'saint louis', 'missouri', 'kmov', 'ktvi', 'ksdk', 'kdnl']],
            ['blue jackets', ['columbus', 'ohio', 'wbns', 'wsyx', 'wcmh']],
            ['raptors', ['toronto', 'ontario']],
            ['blue jays', ['toronto', 'ontario']],
            ['maple leafs', ['toronto', 'ontario']],
            ['canadiens', ['montreal', 'quebec']],
            ['senators', ['ottawa', 'ontario']],
            ['canucks', ['vancouver', 'british columbia']],
            ['flames', ['calgary', 'alberta']],
            ['oilers', ['edmonton', 'alberta']],
            ['NHL:jets', ['winnipeg', 'manitoba']]
        ];

        var ALL_KNOWN_LOCAL_MARKET_TOKENS = (function () {
            var seen = {};
            var out = [];
            function addTok(tok) {
                if (!seen[tok]) {
                    seen[tok] = true;
                    out.push(tok);
                }
            }
            for (var i = 0; i < TEAM_LOCAL_MARKETS.length; i++) {
                var list = TEAM_LOCAL_MARKETS[i][1];
                for (var j = 0; j < list.length; j++) {
                    var tok = list[j];
                    if (tok.length >= 4 || tok === 'ny' || tok === 'la' || tok === 'kc' || tok === 'dc') {
                        addTok(tok);
                    }
                }
            }
            var extraCities = [
                'west palm', 'fort myers', 'sarasota', 'hartford', 'albany', 'syracuse',
                'norfolk', 'richmond', 'raleigh', 'charleston', 'savannah', 'birmingham',
                'mobile', 'louisville', 'lexington', 'knoxville', 'chattanooga', 'little rock',
                'tulsa', 'wichita', 'omaha', 'des moines', 'albuquerque', 'tucson', 'el paso',
                'austin', 'fresno', 'bakersfield', 'spokane', 'boise', 'honolulu', 'anchorage',
                'grand rapids', 'flint', 'toledo', 'dayton', 'harrisburg', 'scranton'
            ];
            for (var e = 0; e < extraCities.length; e++) addTok(extraCities[e]);
            return out;
        })();

        function extractEventLocalMarketTokens(homeTeam, awayTeam, sportGroup) {
            var out = [];
            var seen = {};
            function addTok(tok) {
                if (tok && !seen[tok]) {
                    seen[tok] = true;
                    out.push(tok);
                }
            }
            var teams = [
                G.TitleNormalizer.normalizeSearch(homeTeam || ''),
                G.TitleNormalizer.normalizeSearch(awayTeam || '')
            ];
            for (var ti = 0; ti < teams.length; ti++) {
                var tNorm = teams[ti];
                if (!tNorm) continue;
                var tPad = ' ' + tNorm + ' ';
                for (var mi = 0; mi < TEAM_LOCAL_MARKETS.length; mi++) {
                    var rawKey = TEAM_LOCAL_MARKETS[mi][0];
                    var marketTokens = TEAM_LOCAL_MARKETS[mi][1];
                    var colonIdx = rawKey.indexOf(':');
                    var keyword = rawKey;
                    if (colonIdx >= 0) {
                        var reqSport = rawKey.slice(0, colonIdx);
                        if (reqSport !== sportGroup) continue;
                        keyword = rawKey.slice(colonIdx + 1);
                    }
                    var hit = keyword.length <= 3
                        ? (tPad.indexOf(' ' + keyword + ' ') !== -1)
                        : (tPad.indexOf(keyword) !== -1);
                    if (hit) {
                        for (var k = 0; k < marketTokens.length; k++) addTok(marketTokens[k]);
                    }
                }
                // NCAA / college cities directly (e.g. "Ohio State", "Miami", "Michigan", "Alabama", "Oregon")
                for (var ai = 0; ai < ALL_KNOWN_LOCAL_MARKET_TOKENS.length; ai++) {
                    var mTok = ALL_KNOWN_LOCAL_MARKET_TOKENS[ai];
                    if (mTok.length >= 5 && tPad.indexOf(mTok) !== -1) addTok(mTok);
                }
            }
            return out;
        }

        function extractTeamTokens(teamName) {
            var norm = G.TitleNormalizer.normalizeSearch(teamName);
            if (!norm) return [];
            var stop = {
                the: 1, and: 1, 'for': 1, pro: 1,
                fc: 1, cf: 1, cd: 1, sc: 1, ac: 1, de: 1, la: 1, el: 1, los: 1, las: 1, del: 1,
                san: 1, santa: 1, club: 1, real: 1, atletico: 1, sporting: 1, united: 1, city: 1,
                inter: 1, olympique: 1, 'new': 1, york: 1, angeles: 1, golden: 1, state: 1,
                tampa: 1, bay: 1, green: 1, kansas: 1
            };
            var out = [];
            var seen = {};
            function add(tok) {
                if (tok && !seen[tok]) {
                    seen[tok] = true;
                    out.push(tok);
                }
            }
            if (norm.length >= 3) add(norm);
            var words = norm.split(' ');
            for (var i = 0; i < words.length; i++) {
                if (words[i].length >= 3 && !stop[words[i]]) add(words[i]);
            }
            if (out.length === 0) {
                var longest = '';
                for (var j = 0; j < words.length; j++) {
                    if (words[j].length > longest.length) longest = words[j];
                }
                if (longest.length >= 3) add(longest);
            }
            for (var k in TEAM_ALIASES) {
                if (Object.prototype.hasOwnProperty.call(TEAM_ALIASES, k) && strHas(norm, k)) {
                    var extra = TEAM_ALIASES[k];
                    for (var ei = 0; ei < extra.length; ei++) add(extra[ei]);
                }
            }
            return out;
        }

        function isCategoryForLeague(catNorm, leagueCode, sportGroup) {
            if (leagueCode === 'fifa.world') return strHas(catNorm, 'mundial') || strHas(catNorm, 'world cup') || strHas(catNorm, 'copa del mundo') || strHas(catNorm, 'fifa');
            if (leagueCode === 'conmebol.america') return strHas(catNorm, 'copa america') || (strHas(catNorm, 'america') && strHas(catNorm, 'copa'));
            if (leagueCode === 'concacaf.gold') return strHas(catNorm, 'copa oro') || strHas(catNorm, 'gold cup');
            if (leagueCode === 'uefa.euro') return strHas(catNorm, 'eurocopa') || strHas(catNorm, 'uefa euro') || strHas(catNorm, 'euro 20');
            if (leagueCode === 'fifa.cwc') return strHas(catNorm, 'mundial de clubes') || strHas(catNorm, 'club world cup') || strHas(catNorm, 'cwc');
            if (leagueCode === 'concacaf.nations.league') return strHas(catNorm, 'nations league') || strHas(catNorm, 'concacaf');
            if (leagueCode === 'concacaf.leagues.cup') return strHas(catNorm, 'leagues cup');
            if (leagueCode === 'uefa.nations') return strHas(catNorm, 'nations league') || strHas(catNorm, 'uefa');
            if (leagueCode === 'fifa.worldq.concacaf' || leagueCode === 'fifa.worldq.conmebol' || leagueCode === 'fifa.worldq.uefa' || leagueCode === 'fifa.friendly') {
                return strHas(catNorm, 'eliminatoria') || strHas(catNorm, 'selecciones') || strHas(catNorm, 'amistoso') || strHas(catNorm, 'mundial') || strHas(catNorm, 'fifa');
            }
            if (leagueCode === 'caribbean_series') return strHas(catNorm, 'serie del caribe') || strHas(catNorm, 'caribe') || strHas(catNorm, 'caribbean') || strHas(catNorm, 'pacifico') || strHas(catNorm, 'lmp') || strHas(catNorm, 'beisbol');
            if (leagueCode === 'wbc') return strHas(catNorm, 'clasico mundial') || strHas(catNorm, 'world baseball') || strHas(catNorm, 'wbc') || strHas(catNorm, 'beisbol');
            if (leagueCode === 'lmp') return strHas(catNorm, 'pacifico') || strHas(catNorm, 'lmp');
            if (leagueCode === 'lmb') {
                return (strHas(catNorm, 'liga mexicana de beisbol') || strHas(catNorm, 'lmb')) ||
                    (strHas(catNorm, 'beisbol') && !strHas(catNorm, 'pacifico') && !strHas(catNorm, 'mlb'));
            }
            if (leagueCode === 'mlb') return strHas(catNorm, 'mlb');
            if (leagueCode === 'nfl') return strHas(catNorm, 'nfl');
            if (leagueCode === 'nba') return strHas(catNorm, 'nba');
            if (leagueCode === 'eng.1' || leagueCode === 'eng.fa' || leagueCode === 'eng.league_cup') {
                return strHas(catNorm, 'premier') || strHas(catNorm, 'epl') || strHas(catNorm, 'inglaterra') || strHas(catNorm, 'england');
            }
            if (leagueCode === 'esp.1' || leagueCode === 'esp.copa_del_rey') {
                return strHas(catNorm, 'laliga') || strHas(catNorm, 'la liga') || strHas(catNorm, 'liga bbva') || strHas(catNorm, 'bbva') || strHas(catNorm, 'liga esp') || strHas(catNorm, 'espana');
            }
            if (leagueCode === 'mex.1') return strHas(catNorm, 'liga mx') || strHas(catNorm, 'ligamx') || strHas(catNorm, 'futbol mx');
            if (leagueCode === 'uefa.champions' || leagueCode === 'uefa.europa') return strHas(catNorm, 'champions') || strHas(catNorm, 'uefa') || strHas(catNorm, 'europa');
            if (leagueCode === 'ita.1' || leagueCode === 'ita.coppa_italia') return strHas(catNorm, 'serie a') || strHas(catNorm, 'italia') || strHas(catNorm, 'calcio');
            if (leagueCode === 'por.1') return strHas(catNorm, 'portugal') || strHas(catNorm, 'primeira');
            if (leagueCode === 'gre.1') return strHas(catNorm, 'grecia') || strHas(catNorm, 'greece');
            if (leagueCode === 'nhl') return strHas(catNorm, 'nhl') || strHas(catNorm, 'hockey');
            if (leagueCode === 'ufc') return strHas(catNorm, 'ufc') || strHas(catNorm, 'mma') || strHas(catNorm, 'ppv');
            if (leagueCode === 'f1') return strHas(catNorm, 'f1') || strHas(catNorm, 'formula') || strHas(catNorm, 'motor');
            if (leagueCode === 'college-football' || leagueCode === 'mens-college-basketball') return strHas(catNorm, 'ncaa') || strHas(catNorm, 'college');
            if (leagueCode === 'ger.1') return strHas(catNorm, 'bundesliga') || strHas(catNorm, 'alemania');
            if (leagueCode === 'fra.1') return strHas(catNorm, 'ligue') || strHas(catNorm, 'francia');
            if (leagueCode === 'usa.1') return strHas(catNorm, 'mls');
            if (leagueCode === 'concacaf.champions' || leagueCode === 'conmebol.libertadores') {
                return strHas(catNorm, 'concacaf') || strHas(catNorm, 'libertadores') || strHas(catNorm, 'futbol');
            }
            if (leagueCode === 'atp' || leagueCode === 'wta') return strHas(catNorm, 'tenis') || strHas(catNorm, 'tennis');
            if (leagueCode === '267979') return strHas(catNorm, 'rugby');
            return sportGroup === 'FÚTBOL' && (strHas(catNorm, 'futbol') || strHas(catNorm, 'soccer'));
        }

        var FUZZY_IGNORE = {
            tv: 1, hd: 1, fhd: 1, uhd: 1, '4k': 1, sd: 1, bar: 1, extra: 1, plus: 1,
            live: 1, ultra: 1, hdr: 1, channel: 1, canal: 1, de: 1, la: 1, el: 1, the: 1
        };

        function hasAnyToken(haystack, tokens) {
            for (var i = 0; i < tokens.length; i++) {
                if (haystack.indexOf(tokens[i]) !== -1) return true;
            }
            return false;
        }

        function matchesFuzzyChannelEntry(entry, targetNorm) {
            if (!targetNorm || targetNorm.length < 3 || !entry.chNorm) return false;
            var targetSplit = targetNorm.replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2');
            if (entry.chSplitPad.indexOf(' ' + targetSplit + ' ') !== -1) return true;

            var rawTargetTokens = targetSplit.split(' ');
            var wordTokens = [];
            var chTokensMap = entry.chTokensMap;
            var chSplit = entry.chSplit;

            for (var ti = 0; ti < rawTargetTokens.length; ti++) {
                var t = rawTargetTokens[ti];
                if (!t || FUZZY_IGNORE[t]) continue;
                if (/^\d+$/.test(t)) {
                    if (!chTokensMap[t]) return false;
                } else {
                    wordTokens.push(t);
                }
            }
            if (wordTokens.length === 0) return false;

            var matchedWords = 0;
            for (var wi = 0; wi < wordTokens.length; wi++) {
                var wt = wordTokens[wi];
                if (chTokensMap[wt] || (wt.length >= 4 && chSplit.indexOf(wt) !== -1)) {
                    matchedWords++;
                }
            }
            if (wordTokens.length === 1) {
                return matchedWords === 1 && (wordTokens[0].length >= 4 || !!chTokensMap[wordTokens[0]]);
            }
            if (wordTokens.length === 2) return matchedWords === 2;
            return matchedWords >= wordTokens.length - 1 && matchedWords >= 2;
        }

        function matchesNetworkRuleEntry(entry, rule) {
            var chNorm = entry.chNorm;
            var chRawLow = entry.chRawLow;
            var padded = entry.chPad;
            var req = rule.requiredAny;
            var hit = false;
            for (var ri = 0; ri < req.length; ri++) {
                var p = req[ri];
                if (p.indexOf('FUZZY:') === 0) {
                    if (matchesFuzzyChannelEntry(entry, p.slice(6))) { hit = true; break; }
                } else if (p.indexOf('+') !== -1) {
                    if (chRawLow.indexOf(p) !== -1) { hit = true; break; }
                } else if (p.length <= 3) {
                    if (padded.indexOf(' ' + p + ' ') !== -1 || chNorm === p) { hit = true; break; }
                } else {
                    if (padded.indexOf(p) !== -1) { hit = true; break; }
                }
            }
            if (!hit) return false;
            var forb = rule.forbiddenAny;
            if (forb && forb.length > 0) {
                for (var fi = 0; fi < forb.length; fi++) {
                    var f = forb[fi];
                    if (f.indexOf('+') !== -1) {
                        if (chRawLow.indexOf(f) !== -1) return false;
                    } else {
                        if (padded.indexOf(f) !== -1) return false;
                    }
                }
            }
            return true;
        }

        function detectChannelRegion(chNorm, catNorm) {
            var combined = ' ' + chNorm + '  ' + catNorm + ' ';
            var latamSouthWords = [
                'colombia', 'argentina', 'chile', 'peru', 'ecuador', 'uruguay', 'paraguay',
                'venezuela', 'bolivia', 'brasil', 'brazil', 'panama', 'costa rica', 'guatemala',
                'honduras', 'salvador', 'nicaragua', 'dominicana', 'caribe', 'sudamerica',
                'latam sur', 'dsports', 'directv', 'tyc sport', 'win sport', 'gol peru',
                'tnt sports ar', 'tnt sports cl', 'puerto rico',
                ' co ', ' col ', ' ar ', ' arg ', ' cl ', ' pe ', ' ec ', ' uy ', ' py ', ' ve ',
                ' br ', ' bo ', ' cr ', ' pa ', ' gt ', ' hn ', ' sv ', ' do ', ' pr ', ' sur '
            ];
            if (anyInList(latamSouthWords, function (w) { return strHas(combined, w); })) return 'LATAM_SOUTH';

            if (anyInList(['espana', 'spain', 'movistar', 'laliga tv', 'dazn laliga', 'gol play', 'teledeporte', ' es '], function (w) { return strHas(combined, w); })) return 'ES';
            if (anyInList(['reino unido', 'england', 'inglaterra', 'bt sport', 'tnt sports uk', 'sky sports uk', 'bbc ', 'itv ', ' uk ', ' gb '], function (w) { return strHas(combined, w); })) return 'UK';
            if (anyInList(['portugal', 'sport tv', 'sporttv', 'benfica tv', ' pt '], function (w) { return strHas(combined, w); })) return 'PT';
            if (anyInList(['grecia', 'greece', 'cosmote', 'nova sport', ' gr '], function (w) { return strHas(combined, w); })) return 'GR';
            if (anyInList(['canada', 'tsn', 'sportsnet', 'rds', ' ca '], function (w) { return strHas(combined, w); })) return 'CA';

            var usSignals = [
                'usa', 'estados unidos', 'espn deportes', 'fox deportes', 'fs1', 'fs2',
                'usa network', 'usa net', 'nbcsn', 'nbc sports', 'cbs sports', 'nba tv',
                'nfl network', 'mlb network', 'nhl network', 'sec network', 'acc network',
                'big ten', 'btn', 'goltv', 'universo', 'telemundo', 'unimas', 'univision',
                'tudn usa', 'east', 'west', ' us '
            ];
            if (anyInList(usSignals, function (w) { return strHas(combined, w); })) return 'US';

            var mxSignals = [
                'mexico', 'mex', ' mx ', 'canal 5', 'canal 9', 'nu9ve', 'azteca', 'estrellas',
                'caliente', 'izzi', 'afizzionados', 'sky sport', 'tvc deportes', 'megasport',
                'hi sport', 'imagen', 'multimedios', 'tudn mx', 'claro sport',
                'fox sports premium', 'fox sport premium', 'pacifico', 'lmp', 'lmb'
            ];
            if (anyInList(mxSignals, function (w) { return strHas(combined, w); })) return 'MX';

            return 'NEUTRAL';
        }

        var NA_LEAGUES = {
            nfl: 1, nba: 1, mlb: 1, lmp: 1, lmb: 1, nhl: 1,
            'college-football': 1, 'mens-college-basketball': 1,
            'usa.1': 1, 'mex.1': 1, 'concacaf.champions': 1, ufc: 1, f1: 1
        };
        var EURO_REGIONS = { UK: 1, ES: 1, PT: 1, GR: 1 };

        function regionScoreAdjustment(chRegion, ruleTargetRegion, leagueCode, chNorm, catNorm) {
            var isNorthAmericaLeague = !!NA_LEAGUES[leagueCode];
            var isLibertadores = leagueCode === 'conmebol.libertadores';

            if (chRegion === 'LATAM_SOUTH' && !isLibertadores && ruleTargetRegion !== 'AR' && ruleTargetRegion !== 'LATAM_SOUTH') {
                if (isNorthAmericaLeague || ruleTargetRegion === 'US' || ruleTargetRegion === 'CA') {
                    return INT_MIN;
                }
                return -24;
            }
            if (isNorthAmericaLeague && EURO_REGIONS[chRegion] && ruleTargetRegion !== chRegion) {
                return INT_MIN;
            }

            var homeRegion = null;
            if (leagueCode === 'eng.1' || leagueCode === 'eng.fa' || leagueCode === 'eng.league_cup') homeRegion = 'UK';
            else if (leagueCode === 'esp.1' || leagueCode === 'esp.copa_del_rey') homeRegion = 'ES';
            else if (leagueCode === 'por.1') homeRegion = 'PT';
            else if (leagueCode === 'gre.1') homeRegion = 'GR';

            var adj;
            if (ruleTargetRegion && chRegion === ruleTargetRegion) adj = 22;
            else if (ruleTargetRegion === 'US' && chRegion === 'MX') adj = 10;
            else if (ruleTargetRegion === 'US' && chRegion === 'NEUTRAL') adj = 9;
            else if (ruleTargetRegion === 'US' && chRegion === 'CA') adj = 6;
            else if (ruleTargetRegion === 'MX' && chRegion === 'US') adj = 10;
            else if (ruleTargetRegion === 'MX' && chRegion === 'NEUTRAL') adj = 8;
            else if (homeRegion && chRegion === homeRegion) adj = 14;
            else if (chRegion === 'US' || chRegion === 'MX') adj = 12;
            else if (chRegion === 'NEUTRAL') adj = 6;
            else if (chRegion === 'CA' && isNorthAmericaLeague) adj = 5;
            else if (isLibertadores && chRegion === 'LATAM_SOUTH') adj = 14;
            else adj = -6;

            if (strHas(catNorm, 'sd') || strHas(catNorm, '2 megas') || strHas(catNorm, '24 7') || strHas(catNorm, '24/7')) {
                adj -= 12;
            }
            if (strHas(chNorm, 'fhd') || strHas(chNorm, '4k') || strHas(chNorm, 'hd')) {
                adj += 3;
            }
            return adj;
        }

        function buildBroadcastMatchers(broadcasts) {
            var out = [];
            var seen = {};
            var regRegex = /\(([A-Z]{2})\)\s*$/;
            var list = broadcasts || [];

            for (var i = 0; i < list.length; i++) {
                var raw = String(list[i] || '');
                var trimmed = raw.trim();
                var regMatch = regRegex.exec(trimmed);
                var region = regMatch ? (regMatch[1] === 'GB' ? 'UK' : regMatch[1]) : null;
                var cleanRaw = trimmed.replace(regRegex, '').trim();
                var cleanRawLow = cleanRaw.toLowerCase();
                var n = G.TitleNormalizer.normalizeSearch(cleanRaw);
                var key = cleanRawLow + '|' + (region || '');
                if (!n || seen[key]) continue;
                seen[key] = true;

                if (n === 'nba league pass' || strHas(n, 'blues app') || cleanRawLow === 'bn+' || n === 'bn') continue;

                var rules = [];
                if (strHas(n, 'espn deportes')) {
                    rules = [makeRule(raw, 'US', ['espn deportes'], [], 18)];
                } else if (strHas(cleanRawLow, 'espn+') || strHas(n, 'espn plus')) {
                    rules = [
                        makeRule(raw, 'US', ['espn+', 'espn plus'], [], 16),
                        makeRule('ESPN Deportes', 'US', ['espn deportes'], [], 10)
                    ];
                } else if (strHas(n, 'espnu') || n === 'espn u') {
                    rules = [makeRule(raw, region || 'US', ['espnu', 'espn u'], [], 16)];
                } else if (strHas(n, 'espn news') || strHas(n, 'espnnews')) {
                    rules = [makeRule(raw, region || 'US', ['espn news', 'espnnews'], [], 16)];
                } else if (strHas(n, 'espn2') || strHas(n, 'espn 2')) {
                    rules = [
                        makeRule(raw, region || 'US', ['espn 2', 'espn2'], [], 16),
                        makeRule('ESPN Deportes', 'US', ['espn deportes'], [], 10)
                    ];
                } else if (strHas(n, 'espn3') || strHas(n, 'espn 3')) {
                    rules = [makeRule(raw, region || 'US', ['espn 3', 'espn3'], [], 16)];
                } else if (strHas(n, 'espn4') || strHas(n, 'espn 4')) {
                    rules = [makeRule(raw, region || 'MX', ['espn 4', 'espn4'], [], 16)];
                } else if (strHas(n, 'espn5') || strHas(n, 'espn 5')) {
                    rules = [makeRule(raw, region || 'MX', ['espn 5', 'espn5'], [], 16)];
                } else if (strHas(n, 'espn extra')) {
                    rules = [makeRule(raw, region || 'MX', ['espn extra'], [], 16)];
                } else if (strHas(n, 'espn premium')) {
                    rules = [makeRule(raw, region || 'MX', ['espn premium'], [], 16)];
                } else if (n === 'espn' || n.indexOf('espn ') === 0) {
                    rules = [
                        makeRule(raw, region || 'US', ['espn'], [
                            'espn 2', 'espn2', 'espn 3', 'espn3', 'espn 4', 'espn4',
                            'espn 5', 'espn5', 'espn 6', 'espn6', 'espn 7', 'espn7',
                            'espn+', 'espn plus', 'espnu', 'espn u', 'espn news',
                            'espn extra', 'espn premium', 'espn deportes'
                        ], 18),
                        makeRule('ESPN Deportes', 'US', ['espn deportes'], [], 16),
                        makeRule('TSN (Canadá)', 'CA', ['tsn 1', 'tsn1', 'tsn '], [], 4)
                    ];
                } else if (strHas(n, 'fox deportes')) {
                    rules = [makeRule(raw, 'US', ['fox deportes'], [], 18)];
                } else if (strHas(n, 'fox sports premium') || strHas(n, 'fox sport premium') || strHas(n, 'fox premium')) {
                    rules = [
                        makeRule(raw, region || 'MX', ['fox sports premium', 'fox sport premium', 'fox premium'], [], 20),
                        makeRule('FOX Sports MX', 'MX', ['fox sports', 'fox sport'], [], 8)
                    ];
                } else if (n === 'fs3' || strHas(n, 'fox sports 3') || strHas(n, 'fox sport 3')) {
                    rules = [
                        makeRule(raw, region || 'MX', ['fox sports 3', 'fox sport 3', 'fs3'], ['fs1', 'fs2', 'fox sports 1', 'fox sports 2', 'fox sports premium', 'fox sport premium'], 18)
                    ];
                } else if (n === 'fs1' || strHas(n, 'fox sports 1') || strHas(n, 'fox sport 1')) {
                    rules = [
                        makeRule(raw, region || 'US', ['fs1', 'fox sports 1', 'fox sport 1'], ['fs2', 'fox sports 2', 'fox sports 3', 'fox sports premium', 'fox sport premium'], 16),
                        makeRule('FOX Deportes', 'US', ['fox deportes'], [], 12)
                    ];
                } else if (n === 'fs2' || strHas(n, 'fox sports 2') || strHas(n, 'fox sport 2')) {
                    rules = [makeRule(raw, region || 'US', ['fs2', 'fox sports 2', 'fox sport 2'], ['fs1', 'fox sports 1', 'fox sports 3', 'fox sports premium', 'fox sport premium'], 16)];
                } else if (strHas(n, 'fox sports') || strHas(n, 'fox sport')) {
                    rules = [
                        makeRule(raw, region || 'MX', ['fox sports', 'fox sport'], [
                            'fox sports 2', 'fox sport 2', 'fox sports 3', 'fox sport 3',
                            'fox sports premium', 'fox sport premium', 'fs2',
                            'fox news', 'fox business', 'fox life', 'fox movies'
                        ], 18),
                        makeRule(raw, region || 'MX', ['fox sports 2', 'fox sport 2', 'fox sports 3', 'fox sport 3', 'fox sports premium'], [], 10),
                        makeRule('FOX Deportes', 'US', ['fox deportes'], [], 12)
                    ];
                } else if (n === 'fox' || strHas(n, 'fox')) {
                    rules = [
                        makeRule(raw, region || 'US',
                            ['fox hd', 'fox east', 'fox west', 'fox'],
                            [
                                'fox deportes', 'fox sports', 'fox sport', 'fs1', 'fs2',
                                'fox news', 'fox business', 'fox life', 'fox movies',
                                'fox action', 'fox comedy', 'fox family', 'fox classics', 'fox cinema'
                            ],
                            14, true),
                        makeRule('FOX Deportes', 'US', ['fox deportes'], [], 14)
                    ];
                } else if (strHas(n, 'sec network') || n === 'secn') {
                    rules = [makeRule(raw, 'US', ['sec network', 'sec net'], [], 18)];
                } else if (strHas(n, 'acc network') || n === 'accn') {
                    rules = [makeRule(raw, 'US', ['acc network', 'acc net'], [], 18)];
                } else if (strHas(n, 'big ten') || n === 'btn') {
                    rules = [makeRule(raw, 'US', ['big ten', 'btn'], [], 18)];
                } else if (strHas(n, 'cbssn') || strHas(n, 'cbs sports')) {
                    rules = [makeRule(raw, 'US', ['cbs sports', 'cbs sport', 'cbssn'], [], 16)];
                } else if (n === 'cbs' || strHas(n, 'paramount')) {
                    rules = [
                        makeRule(raw, region || 'US', ['cbs hd', 'cbs east', 'cbs west', 'cbs'], ['cbs sports', 'cbs sport', 'cbssn', 'cbs news', 'cbs reality'], 14, true),
                        makeRule(raw, region || 'US', ['cbs sports', 'cbs sport', 'paramount'], ['cbs news', 'cbs reality'], 12)
                    ];
                } else if (strHas(n, 'nbcsn') || strHas(n, 'nbc sports')) {
                    rules = [makeRule(raw, 'US', ['nbcsn', 'nbc sports', 'nbc sport', 'usa network', 'peacock'], [], 16)];
                } else if (strHas(n, 'usa net') || n === 'usa') {
                    rules = [makeRule(raw, 'US', ['usa network', 'usa net'], [], 18)];
                } else if (strHas(n, 'universo')) {
                    rules = [makeRule(raw, 'US', ['universo'], [], 18)];
                } else if (strHas(n, 'telemundo')) {
                    rules = [makeRule(raw, 'US', ['telemundo'], [], 16)];
                } else if (n === 'nbc' || strHas(n, 'peacock')) {
                    rules = [
                        makeRule(raw, 'US', ['nbc'], ['nbc sports', 'nbc sport', 'nbcsn', 'nbc news', 'msnbc', 'cnbc'], 14, true),
                        makeRule('Universo / Telemundo / Peacock', 'US', ['universo', 'telemundo', 'peacock', 'usa network'], [], 14)
                    ];
                } else if (n === 'abc') {
                    rules = [
                        makeRule(raw, 'US', ['abc'], ['abc news', 'abc family'], 15, true),
                        makeRule('ESPN Deportes', 'US', ['espn deportes'], [], 15)
                    ];
                } else if (strHas(n, 'tudn') || strHas(n, 'univision') || strHas(n, 'unimas')) {
                    rules = [makeRule(raw, region, ['tudn', 'univision', 'unimas'], [], 17)];
                } else if (strHas(n, 'tnt sport') || strHas(n, 'bt sport')) {
                    rules = [makeRule(raw, region, ['tnt sport', 'bt sport'], [], 16)];
                } else if (n === 'tnt' || strHas(n, 'trutv')) {
                    rules = [makeRule(raw, region || 'US', ['tnt', 'trutv'], ['tnt novelas', 'tnt series'], 14)];
                } else if (n === 'tbs') {
                    rules = [makeRule(raw, 'US', ['tbs'], [], 16)];
                } else if (strHas(n, 'nba tv')) {
                    rules = [makeRule(raw, 'US', ['nba tv', 'nbatv'], [], 18)];
                } else if (strHas(n, 'nfl network') || strHas(n, 'nfl net')) {
                    rules = [makeRule(raw, 'US', ['nfl network', 'nfl net'], [], 18)];
                } else if (strHas(n, 'mlb network') || strHas(n, 'mlb net')) {
                    rules = [makeRule(raw, 'US', ['mlb network', 'mlb net'], [], 18)];
                } else if (strHas(n, 'nhl network') || strHas(n, 'nhl net')) {
                    rules = [makeRule(raw, 'US', ['nhl network', 'nhl net'], [], 18)];
                } else if (strHas(n, 'tsn')) {
                    rules = [makeRule(raw, 'CA', ['tsn'], [], 16)];
                } else if (strHas(n, 'sportsnet')) {
                    rules = [makeRule(raw, 'CA', ['sportsnet'], [], 16)];
                } else if (strHas(n, 'sky sports premier')) {
                    rules = [makeRule(raw, 'UK', ['sky sports premier', 'sky sport premier', 'FUZZY:' + n], [], 20)];
                } else if (strHas(n, 'sky sports main')) {
                    rules = [makeRule(raw, 'UK', ['sky sports main', 'sky sport main', 'FUZZY:' + n], [], 19)];
                } else if (strHas(n, 'sky')) {
                    rules = [makeRule(raw, region, ['sky sport', 'FUZZY:' + n], [], 15)];
                } else if (strHas(n, 'dazn laliga')) {
                    rules = [makeRule(raw, 'ES', ['dazn laliga', 'dazn la liga'], [], 20)];
                } else if (strHas(n, 'dazn 1') || n === 'dazn1') {
                    rules = [makeRule(raw, region || 'ES', ['dazn 1', 'dazn1'], ['dazn 2', 'dazn 3', 'dazn 4'], 19)];
                } else if (strHas(n, 'dazn 2') || n === 'dazn2') {
                    rules = [makeRule(raw, region || 'ES', ['dazn 2', 'dazn2'], ['dazn 1', 'dazn 3', 'dazn 4'], 19)];
                } else if (strHas(n, 'dazn')) {
                    rules = [makeRule(raw, region, ['dazn'], [], 14)];
                } else if (strHas(n, 'vamos')) {
                    rules = [makeRule(raw, 'ES', ['vamos', 'm vamos'], [], 18)];
                } else if (strHas(n, 'premier sports')) {
                    rules = [makeRule(raw, 'UK', ['FUZZY:' + n], [], 20)];
                } else if (strHas(n, 'itv')) {
                    rules = [makeRule(raw, 'UK', ['FUZZY:' + n], [], 19)];
                } else if (strHas(n, 'movistar') || strHas(n, 'laliga tv')) {
                    rules = [makeRule(raw, 'ES', ['FUZZY:' + n, 'movistar', 'laliga tv', 'la liga tv', 'm laliga', 'm campeones'], [], 16)];
                } else if (strHas(n, 'bein')) {
                    if (/\d/.test(n)) {
                        rules = [
                            makeRule(raw, region, ['FUZZY:' + n], [], 20),
                            makeRule('beIN Sports', region, ['bein sport', 'bein'], [], 10)
                        ];
                    } else {
                        rules = [makeRule(raw, region, ['FUZZY:' + n, 'bein sport', 'bein'], [], 15)];
                    }
                } else if (strHas(n, 'sport tv') || strHas(n, 'sporttv')) {
                    if (/\d/.test(n)) {
                        rules = [
                            makeRule(raw, 'PT', ['FUZZY:' + n], [], 22),
                            makeRule('Sport TV', 'PT', ['sport tv', 'sporttv'], [], 10)
                        ];
                    } else {
                        rules = [makeRule(raw, 'PT', ['sport tv', 'sporttv'], [], 16)];
                    }
                } else if (strHas(n, 'cosmote')) {
                    rules = [
                        makeRule(raw, 'GR', ['FUZZY:' + n], [], 20),
                        makeRule('Cosmote Sport', 'GR', ['cosmote'], [], 10)
                    ];
                } else if (strHas(n, 'nova sport')) {
                    rules = [
                        makeRule(raw, 'GR', ['FUZZY:' + n], [], 20),
                        makeRule('Nova Sports', 'GR', ['nova sport'], [], 10)
                    ];
                } else if (strHas(n, 'gol tv') || strHas(n, 'goltv')) {
                    rules = [makeRule(raw, 'US', ['gol tv', 'goltv'], [], 16)];
                } else if (strHas(n, 'dsports') || strHas(n, 'directv')) {
                    rules = [makeRule(raw, 'AR', ['dsports', 'directv sport'], [], 14)];
                } else if (strHas(n, 'tyc')) {
                    rules = [makeRule(raw, 'AR', ['tyc sport'], [], 14)];
                } else if (strHas(n, 'claro')) {
                    rules = [makeRule(raw, 'MX', ['claro sport', 'claro'], [], 17)];
                } else if (strHas(n, 'caliente')) {
                    rules = [makeRule(raw, 'MX', ['caliente'], [], 16)];
                } else if (strHas(n, 'azteca 7') || strHas(n, 'azteca siete') || strHas(n, 'azteca deportes')) {
                    rules = [makeRule(raw, 'MX', ['azteca 7', 'azteca siete', 'tv azteca 7', 'tv azteca', 'azteca deportes'], ['azteca uno', 'azteca 1', 'azteca corazon', 'azteca cinema'], 18)];
                } else if (strHas(n, 'azteca')) {
                    rules = [makeRule(raw, 'MX', ['azteca 7', 'tv azteca', 'azteca uno'], [], 16)];
                } else if (strHas(n, 'canal 5') || strHas(n, 'canal cinco')) {
                    rules = [makeRule(raw, 'MX', ['canal 5', 'canal cinco', 'el 5', 'xhgc'], ['canal 50', 'canal 51', 'canal 52', 'canal 53', 'canal 54', 'canal 55', 'canal 56', 'canal 57', 'canal 58', 'canal 59'], 18)];
                } else if (strHas(n, 'canal 9') || strHas(n, 'nu9ve') || strHas(n, 'el nueve')) {
                    rules = [makeRule(raw, 'MX', ['canal 9', 'nu9ve', 'el nueve', 'nueve'], [], 17)];
                } else if (strHas(n, 'las estrellas')) {
                    rules = [makeRule(raw, 'MX', ['las estrellas', 'estrellas'], [], 18)];
                } else if (strHas(n, 'imagen')) {
                    rules = [makeRule(raw, 'MX', ['imagen tv', 'imagen television', 'imagen'], ['imagen radio'], 17)];
                } else if (strHas(n, 'tvc deportes') || n === 'tvc') {
                    rules = [makeRule(raw, 'MX', ['tvc deportes', 'tvc sport', 'tvc'], [], 18)];
                } else if (strHas(n, 'hi sport') || strHas(n, 'hisport')) {
                    rules = [makeRule(raw, 'MX', ['hi sports', 'hi sport', 'hisports'], [], 18)];
                } else if (strHas(n, 'megasport') || strHas(n, 'mega sport')) {
                    rules = [makeRule(raw, 'MX', ['megasport', 'mega sport'], [], 18)];
                } else if (strHas(n, 'afizzionados') || strHas(n, 'izzi')) {
                    rules = [makeRule(raw, 'MX', ['afizzionados', 'izzi', 'sky sport'], [], 18)];
                } else if (strHas(n, 'multimedios') || strHas(n, 'canal 6')) {
                    rules = [makeRule(raw, 'MX', ['multimedios', 'canal 6'], [], 16)];
                } else if (strHas(n, 'vix')) {
                    rules = [makeRule(raw, 'MX', ['vix', 'tudn'], [], 14)];
                } else if (strHas(n, 'eurosport')) {
                    rules = [makeRule(raw, region, ['FUZZY:' + n, 'eurosport'], [], 14)];
                } else if (n.length >= 3) {
                    rules = [makeRule(raw, region, ['FUZZY:' + n], [], 13)];
                }

                for (var ri = 0; ri < rules.length; ri++) out.push(rules[ri]);
            }
            return out;
        }

        function buildLeagueRightsMatchers(leagueCode) {
            if (leagueCode === 'fifa.world') {
                return [
                    makeRule('TUDN / Canal 5 / Las Estrellas / Azteca 7 / Sky MX', 'MX', ['tudn', 'canal 5', 'las estrellas', 'azteca 7', 'sky sport'], [], 14),
                    makeRule('Telemundo / Universo / FOX / FS1 US', 'US', ['telemundo', 'universo', 'fs1', 'fox deportes', 'fox'], ['fox news', 'fox business', 'fox life', 'fox movies'], 12),
                    makeRule('La 1 / Teledeporte / Gol Mundial ES', 'ES', ['la 1', 'teledeporte', 'gol mundial', 'rtve'], [], 8)
                ];
            }
            if (leagueCode === 'conmebol.america') {
                return [
                    makeRule('TUDN / Canal 5 / Azteca 7 / ViX MX', 'MX', ['tudn', 'canal 5', 'azteca 7', 'vix'], [], 14),
                    makeRule('TUDN / Univision / UniMás / FS1 US', 'US', ['tudn', 'univision', 'unimas', 'fs1', 'fox deportes'], [], 12),
                    makeRule('DSports / TyC Sports', 'LATAM_SOUTH', ['dsports', 'directv sport', 'tyc sport'], [], 8)
                ];
            }
            if (leagueCode === 'concacaf.gold' || leagueCode === 'concacaf.nations.league') {
                return [
                    makeRule('TUDN / Canal 5 / Azteca 7 / ViX MX', 'MX', ['tudn', 'canal 5', 'azteca 7', 'vix'], [], 14),
                    makeRule('TUDN / Univision / UniMás / FS1 / FOX Deportes US', 'US', ['tudn', 'univision', 'unimas', 'fs1', 'fox deportes'], [], 12)
                ];
            }
            if (leagueCode === 'uefa.euro' || leagueCode === 'uefa.nations') {
                return [
                    makeRule('Sky Sports / Izzi / Canal 5 MX', 'MX', ['sky sport', 'izzi', 'canal 5'], [], 14),
                    makeRule('FOX / FS1 / ViX / TUDN US', 'US', ['fs1', 'fox deportes', 'tudn', 'vix'], [], 10),
                    makeRule('La 1 / Teledeporte ES', 'ES', ['la 1', 'teledeporte', 'rtve'], [], 10)
                ];
            }
            if (leagueCode === 'fifa.cwc') {
                return [
                    makeRule('DAZN / TUDN / Canal 5 / ViX MX', 'MX', ['dazn', 'tudn', 'canal 5', 'vix'], [], 14),
                    makeRule('DAZN / TNT / TBS / TUDN US', 'US', ['dazn', 'tnt', 'tbs', 'tudn'], ['tnt novelas', 'tnt series'], 12)
                ];
            }
            if (leagueCode === 'concacaf.leagues.cup') {
                return [
                    makeRule('TUDN / Canal 5 / Azteca 7 / ViX MX', 'MX', ['tudn', 'canal 5', 'azteca 7', 'vix'], [], 14),
                    makeRule('TUDN / Univision / UniMás / FS1 US', 'US', ['tudn', 'univision', 'unimas', 'fs1', 'fox deportes'], [], 12)
                ];
            }
            if (leagueCode === 'fifa.worldq.concacaf' || leagueCode === 'fifa.worldq.conmebol' || leagueCode === 'fifa.worldq.uefa' || leagueCode === 'fifa.friendly') {
                return [
                    makeRule('TUDN / Canal 5 / Azteca 7 / Sky Sports / Claro MX', 'MX', ['tudn', 'canal 5', 'azteca 7', 'sky sport', 'claro sport'], [], 12),
                    makeRule('Telemundo / Universo / TUDN / ESPN Deportes US', 'US', ['telemundo', 'universo', 'tudn', 'espn deportes'], [], 10)
                ];
            }
            if (leagueCode === 'caribbean_series') {
                return [
                    makeRule('TVC Deportes / MegaSports / Sky Sports / ESPN / FOX MX', 'MX', ['tvc deportes', 'megasport', 'sky sport', 'espn', 'fox sport'], ['espn 4', 'espn 5', 'espn 6', 'espn 7'], 14),
                    makeRule('ESPN Deportes / ESPN+ US', 'US', ['espn deportes', 'espn+'], [], 12)
                ];
            }
            if (leagueCode === 'wbc') {
                return [
                    makeRule('Imagen TV / ESPN / FOX Sports / TUDN / Canal 5 MX', 'MX', ['imagen', 'espn', 'fox sport', 'tudn', 'canal 5'], ['imagen radio', 'espn 5', 'espn 6', 'espn 7'], 14),
                    makeRule('FOX Deportes / FS1 / FS2 / FOX US', 'US', ['fox deportes', 'fs1', 'fs2', 'fox'], ['fox news', 'fox business', 'fox life', 'fox movies'], 12)
                ];
            }
            if (leagueCode === 'eng.1' || leagueCode === 'eng.fa' || leagueCode === 'eng.league_cup') {
                return [
                    makeRule('FOX Sports MX / TNT', 'MX', ['fox sport', 'tnt sport', 'caliente'], [], 10),
                    makeRule('USA Network / NBC / Universo', 'US', ['usa network', 'usa net', 'universo', 'telemundo', 'nbc'], ['nbc news', 'msnbc', 'cnbc'], 10),
                    makeRule('Sky Sports UK', 'UK', ['sky sport'], [], 8)
                ];
            }
            if (leagueCode === 'esp.1' || leagueCode === 'esp.copa_del_rey') {
                return [
                    makeRule('Sky Sports MX / Izzi', 'MX', ['sky sport', 'izzi'], [], 12),
                    makeRule('ESPN Deportes', 'US', ['espn deportes', 'espn+'], [], 12),
                    makeRule('Movistar / DAZN LaLiga', 'ES', ['movistar', 'laliga tv', 'dazn laliga'], [], 10)
                ];
            }
            if (leagueCode === 'uefa.champions' || leagueCode === 'uefa.europa') {
                return [
                    makeRule('TNT / Caliente / FOX MX', 'MX', ['tnt', 'caliente', 'fox sport'], ['tnt novelas', 'tnt series'], 12),
                    makeRule('TUDN / CBS / Paramount', 'US', ['tudn', 'cbs sports', 'paramount', 'unimas'], [], 10),
                    makeRule('Movistar Campeones', 'ES', ['campeones', 'movistar'], [], 8)
                ];
            }
            if (leagueCode === 'ita.1' || leagueCode === 'ita.coppa_italia') {
                return [
                    makeRule('ESPN / FOX Deportes', 'US', ['espn deportes', 'fox deportes', 'cbs sports', 'paramount'], [], 10),
                    makeRule('ESPN MX / FOX Sports MX', 'MX', ['espn', 'fox sport'], ['espn 4', 'espn 5', 'espn 6', 'espn 7'], 8)
                ];
            }
            if (leagueCode === 'por.1') {
                return [
                    makeRule('Sport TV PT', 'PT', ['sport tv', 'sporttv'], [], 12),
                    makeRule('GolTV', 'US', ['gol tv', 'goltv'], [], 12),
                    makeRule('ESPN / FOX MX', 'MX', ['espn', 'fox sport'], ['espn 4', 'espn 5', 'espn 6', 'espn 7'], 6)
                ];
            }
            if (leagueCode === 'gre.1') {
                return [
                    makeRule('Claro Sports MX', 'MX', ['claro sport', 'claro sports'], [], 16),
                    makeRule('Cosmote / Nova Sports', 'GR', ['cosmote', 'nova sport'], [], 14),
                    makeRule('ANT1 / ESPN', 'US', ['ant1', 'espn deportes'], [], 8)
                ];
            }
            if (leagueCode === 'mex.1') {
                return [
                    makeRule('TUDN / Canal 5 / Azteca 7', 'MX', ['tudn', 'canal 5', 'azteca 7', 'estrellas'], [], 12),
                    makeRule('FOX / ESPN / Caliente', 'MX', ['fox sport', 'espn', 'caliente'], ['espn 4', 'espn 5', 'espn 6', 'espn 7'], 8)
                ];
            }
            if (leagueCode === 'ger.1') {
                return [
                    makeRule('Sky Sports MX', 'MX', ['sky sport'], [], 12),
                    makeRule('ESPN Deportes / ESPN+', 'US', ['espn deportes', 'espn+'], [], 10)
                ];
            }
            if (leagueCode === 'fra.1') {
                return [
                    makeRule('Caliente TV / beIN', 'MX', ['caliente', 'bein'], [], 12),
                    makeRule('beIN Sports USA', 'US', ['bein'], [], 10)
                ];
            }
            if (leagueCode === 'usa.1' || leagueCode === 'concacaf.champions') {
                return [makeRule('FOX / TUDN / ESPN', 'US', ['fox deportes', 'fs1', 'tudn', 'espn deportes', 'fox sport'], [], 10)];
            }
            if (leagueCode === 'conmebol.libertadores') {
                return [makeRule('ESPN / FOX / TyC / DSports', 'LATAM_SOUTH', ['espn', 'fox sport', 'tyc', 'dsports'], [], 10)];
            }
            if (leagueCode === 'nfl') {
                return [
                    makeRule('NFL Network / FOX / CBS / NBC / ESPN', 'US', ['nfl network', 'nfl redzone', 'espn deportes', 'fox deportes', 'cbs', 'nbc'], ['cbs news', 'nbc news', 'msnbc', 'cnbc'], 10),
                    makeRule('FOX Sports / ESPN / Canal 5 MX', 'MX', ['fox sport', 'espn', 'canal 5', 'tudn'], ['espn 4', 'espn 5', 'espn 6', 'espn 7'], 8)
                ];
            }
            if (leagueCode === 'nba') {
                return [makeRule('NBA TV / ESPN / TNT / ABC', 'US', ['nba tv', 'nbatv', 'espn deportes', 'espn', 'tnt', 'abc'], ['espn 3', 'espn 4', 'espn 5', 'espn 6', 'espn 7', 'tnt novelas', 'tnt series', 'abc news'], 10)];
            }
            if (leagueCode === 'mlb') {
                return [
                    makeRule('MLB Network / ESPN / FS1 / FOX', 'US', ['mlb network', 'espn deportes', 'fs1', 'fox deportes'], [], 10),
                    makeRule('ESPN / FOX / Imagen MX', 'MX', ['espn', 'fox sport', 'imagen'], ['espn 4', 'espn 5', 'espn 6', 'espn 7'], 8)
                ];
            }
            if (leagueCode === 'lmp') {
                return [makeRule('Sky Sports / MegaSports MX', 'MX', ['sky sport', 'megasport'], [], 10)];
            }
            if (leagueCode === 'lmb') {
                return [makeRule('ESPN / FOX / Claro / Jonron', 'MX', ['jonron', 'claro sport', 'tvc deportes', 'espn', 'fox sport'], ['espn 4', 'espn 5', 'espn 6', 'espn 7'], 10)];
            }
            if (leagueCode === 'nhl') {
                return [makeRule('NHL Network / ESPN / TNT', 'US', ['nhl network', 'espn+', 'espn deportes', 'espn', 'tnt'], ['espn 3', 'espn 4', 'espn 5', 'espn 6', 'espn 7', 'tnt novelas', 'tnt series'], 10)];
            }
            if (leagueCode === 'ufc') {
                return [makeRule('UFC / FOX Sports / ESPN / PPV', 'US', ['ufc', 'ppv', 'espn deportes', 'espn', 'fox sport'], ['espn 4', 'espn 5', 'espn 6', 'espn 7'], 10)];
            }
            if (leagueCode === 'f1') {
                return [makeRule('FOX Sports / F1 / ESPN', 'MX', ['fox sport', 'f1', 'formula', 'espn deportes', 'espn'], ['espn 4', 'espn 5', 'espn 6', 'espn 7'], 10)];
            }
            if (leagueCode === 'college-football' || leagueCode === 'mens-college-basketball') {
                return [makeRule('ESPN / ESPN Deportes / FS1 / CBS / ABC', 'US', ['espn deportes', 'espn', 'fs1', 'cbs sports', 'sec network', 'acc network', 'big ten', 'abc'], ['espn 4', 'espn 5', 'espn 6', 'espn 7', 'abc news'], 10)];
            }
            if (leagueCode === 'atp' || leagueCode === 'wta') {
                return [makeRule('Tennis Channel / ESPN', 'US', ['tennis', 'tenis', 'espn deportes', 'espn'], ['espn 5', 'espn 6', 'espn 7'], 10)];
            }
            if (leagueCode === '267979') {
                return [makeRule('Sky Sports / TNT Sports / ESPN', 'UK', ['sky sport', 'tnt sport', 'rugby', 'espn'], [], 10)];
            }
            return [makeRule('ESPN / FOX / TNT', 'US', ['espn deportes', 'fox deportes', 'espn', 'fox sport', 'tnt'], ['espn 4', 'espn 5', 'espn 6', 'espn 7', 'tnt novelas', 'tnt series'], 6)];
        }

        var liveChannelIndexCache = { channelsRef: null, catsRef: null, entries: [] };

        function getLiveChannelIndex() {
            var channels = state.liveChannels;
            var liveCats = state.liveCategories || [];
            if (liveChannelIndexCache.channelsRef === channels && liveChannelIndexCache.catsRef === liveCats) {
                return liveChannelIndexCache.entries;
            }
            var catNamesById = {};
            var catNormById = {};
            var catGeneralSportsById = {};
            for (var ci = 0; ci < liveCats.length; ci++) {
                var cId = liveCats[ci].id;
                var cName = liveCats[ci].name;
                var cNorm = G.TitleNormalizer.normalizeSearch(cName);
                catNamesById[cId] = cName;
                catNormById[cId] = cNorm;
                catGeneralSportsById[cId] = strHas(cNorm, 'deport') || strHas(cNorm, 'sport') ||
                    strHas(cNorm, 'ppv') || strHas(cNorm, 'event') ||
                    strHas(cNorm, 'futbol') || strHas(cNorm, 'soccer');
            }
            var entries = [];
            if (channels && channels.length > 0) {
                for (var i = 0; i < channels.length; i++) {
                    var ch = channels[i];
                    var chNorm = G.TitleNormalizer.normalizeSearch(ch.name);
                    var chRawLow = String(ch.name || '').toLowerCase();
                    var catName = catNamesById[ch.categoryId] || 'TV en vivo';
                    var catNorm = catNormById[ch.categoryId] || '';
                    var chSplit = chNorm.replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2');
                    var chTokensMap = {};
                    var chTokensArr = chSplit.split(' ');
                    for (var ti = 0; ti < chTokensArr.length; ti++) {
                        if (chTokensArr[ti]) chTokensMap[chTokensArr[ti]] = true;
                    }
                    var isLinear =
                        strHas(chNorm, 'nfl network') || strHas(chNorm, 'redzone') || strHas(chNorm, 'red zone') ||
                        strHas(chNorm, 'nba tv') || strHas(chNorm, 'nbatv') ||
                        strHas(chNorm, 'mlb network') || strHas(chNorm, 'nhl network') ||
                        strHas(chNorm, 'laliga tv') || strHas(chNorm, 'dazn laliga') || strHas(chNorm, 'sky sports premier');
                    var chPad = ' ' + chNorm + ' ';
                    var chRegion = detectChannelRegion(chNorm, catNorm);
                    var combinedPad = chPad + '  ' + catNorm + ' ';
                    var isSpanishChannel = chRegion === 'MX' || chRegion === 'ES' || hasAnyToken(combinedPad, SPANISH_CHANNEL_SIGNALS);
                    var hasAnyLocalMarket = false;
                    for (var lmIdx = 0; lmIdx < ALL_KNOWN_LOCAL_MARKET_TOKENS.length; lmIdx++) {
                        var lmTok = ALL_KNOWN_LOCAL_MARKET_TOKENS[lmIdx];
                        var lmHit = lmTok.length <= 3 ? (chPad.indexOf(' ' + lmTok + ' ') !== -1) : (chPad.indexOf(lmTok) !== -1);
                        if (lmHit) {
                            hasAnyLocalMarket = true;
                            break;
                        }
                    }
                    entries.push({
                        ch: ch,
                        chNorm: chNorm,
                        chPad: chPad,
                        chRawLow: chRawLow,
                        chSplit: chSplit,
                        chSplitPad: ' ' + chSplit + ' ',
                        chTokensMap: chTokensMap,
                        catName: catName,
                        catNorm: catNorm,
                        chRegion: chRegion,
                        isGeneralSportsCat: !!catGeneralSportsById[ch.categoryId],
                        isLeagueLinearNetwork: isLinear,
                        isSpanishChannel: isSpanishChannel,
                        hasAnyLocalMarket: hasAnyLocalMarket
                    });
                }
            }
            liveChannelIndexCache.channelsRef = channels;
            liveChannelIndexCache.catsRef = liveCats;
            liveChannelIndexCache.entries = entries;
            return entries;
        }

        function matchesTeamTokensPadded(chNorm, chPad, tokens) {
            for (var i = 0; i < tokens.length; i++) {
                var tok = tokens[i];
                var hit = tok.length <= 3 ? (chPad.indexOf(' ' + tok + ' ') !== -1) : (chNorm.indexOf(tok) !== -1);
                if (hit) return true;
            }
            return false;
        }

        function findCandidateChannelsForSportEvent(event) {
            var entries = getLiveChannelIndex();
            if (!entries || entries.length === 0) return [];

            var homeTokens = extractTeamTokens(event.homeTeam);
            var awayTokens = extractTeamTokens(event.awayTeam);
            var epgSnapshot = state.epgByChannel || {};
            var nowMs = Date.now();

            var networkMatchers = buildBroadcastMatchers(event.broadcasts);
            var leagueFallbackMatchers = buildLeagueRightsMatchers(event.leagueCode);

            var leagueCode = event.leagueCode;
            var sportGroup = event.sportGroup;
            var isNorthAmericaLeague = !!NA_LEAGUES[leagueCode];
            var eventMarketTokens = isNorthAmericaLeague
                ? extractEventLocalMarketTokens(event.homeTeam, event.awayTeam, sportGroup)
                : [];
            var hasEventMarkets = eventMarketTokens.length > 0;

            var candidatesMap = {};
            var candidatesList = [];
            var localMarketStreamIds = {};
            var hasAnyLocalMarketMatch = false;
            var unrelatedLocalAffiliateIds = {};
            var spanishConfirmedIds = {};
            var hasAnySpanishConfirmed = false;

            function offer(ch, catName, reason, score) {
                var prev = candidatesMap[ch.streamId];
                if (!prev) {
                    var item = { channel: ch, categoryName: catName, reason: reason, score: score };
                    candidatesMap[ch.streamId] = item;
                    candidatesList.push(item);
                    return true;
                } else if (score > prev.score) {
                    prev.categoryName = catName;
                    prev.reason = reason;
                    prev.score = score;
                    return true;
                }
                return false;
            }

            for (var i = 0; i < entries.length; i++) {
                var entry = entries[i];
                var ch = entry.ch;
                var chNorm = entry.chNorm;
                var catName = entry.catName;
                var catNorm = entry.catNorm;

                var inLeagueCat = isCategoryForLeague(catNorm, leagueCode, sportGroup);
                var inSportsOrEventCat = inLeagueCat || entry.isGeneralSportsCat;

                var hitsHome = matchesTeamTokensPadded(chNorm, entry.chPad, homeTokens);
                var hitsAway = matchesTeamTokensPadded(chNorm, entry.chPad, awayTokens);

                // 1. TIER 1 (200 pts): Both teams in channel name
                if (hitsHome && hitsAway) {
                    offer(ch, catName, '★ Canal exacto del partido', 200);
                    continue;
                }

                // 2. TIER 2 (180 pts): Exact team channel inside dedicated league category
                if (inLeagueCat && (hitsHome || hitsAway)) {
                    var matchedTeam2 = hitsHome ? event.homeTeam : event.awayTeam;
                    offer(ch, catName, '★ Canal de ' + matchedTeam2, 180);
                    continue;
                }

                // 3. TIER 3 (160 pts): Confirmed in EPG
                var progs = epgSnapshot[ch.streamId];
                if (progs && progs.length > 0) {
                    var epgHit = false;
                    for (var pi = 0; pi < progs.length; pi++) {
                        var p = progs[pi];
                        if (p.endMs > nowMs && p.startMs <= nowMs + 3 * 60 * 60 * 1000) {
                            var pn = G.TitleNormalizer.normalizeSearch((p.title || '') + ' ' + (p.description || ''));
                            if (hasAnyToken(pn, homeTokens) && hasAnyToken(pn, awayTokens)) { epgHit = true; break; }
                        }
                    }
                    if (epgHit) {
                        offer(ch, catName, '★ Confirmado en EPG', 160);
                        continue;
                    }
                }

                // 4. TIER 4 (140 pts): Team match in general sports / PPV / event category
                if (inSportsOrEventCat && (hitsHome || hitsAway)) {
                    var matchedTeam4 = hitsHome ? event.homeTeam : event.awayTeam;
                    offer(ch, catName, 'Posible señal · ' + matchedTeam4, 140);
                    continue;
                }

                // CRITICAL exclusion inside dedicated league category (except league-wide linear networks)
                if (inLeagueCat && !entry.isLeagueLinearNetwork) {
                    continue;
                }

                // 5. TIER 5 (60..135 pts): Confirmed worldwide broadcast network + local market + Spanish priority
                var matchedConfirmed = false;
                var chRegion = entry.chRegion;
                if (networkMatchers.length > 0) {
                    var bestRuleScore = INT_MIN;
                    var bestRuleLabel = '';
                    var bestMatchedLocal = false;
                    var bestIsUnrelatedLocal = false;
                    for (var nmi = 0; nmi < networkMatchers.length; nmi++) {
                        var rule = networkMatchers[nmi];
                        if (!matchesNetworkRuleEntry(entry, rule)) continue;
                        var regAdj = regionScoreAdjustment(chRegion, rule.targetRegion, leagueCode, chNorm, catNorm);
                        if (regAdj === INT_MIN) continue;

                        var localMarketAdj = 0;
                        var hitTeamMarket = false;
                        var hitOtherCity = false;
                        if (rule.isLocalBroadcastAffiliate && hasEventMarkets) {
                            for (var emi = 0; emi < eventMarketTokens.length; emi++) {
                                var emTok = eventMarketTokens[emi];
                                var emHit = emTok.length <= 3
                                    ? (entry.chPad.indexOf(' ' + emTok + ' ') !== -1)
                                    : (entry.chPad.indexOf(emTok) !== -1);
                                if (emHit) {
                                    hitTeamMarket = true;
                                    break;
                                }
                            }
                            if (hitTeamMarket) {
                                localMarketAdj = 28;
                            } else if (entry.hasAnyLocalMarket) {
                                localMarketAdj = -20;
                                hitOtherCity = true;
                            }
                        }

                        var spanishBonus = entry.isSpanishChannel ? 10 : 0;
                        var sc = clampInt(54 + rule.priorityBonus + regAdj + localMarketAdj + spanishBonus + (inSportsOrEventCat ? 6 : 0), 60, 135);
                        if (sc > bestRuleScore) {
                            bestRuleScore = sc;
                            bestRuleLabel = rule.label;
                            bestMatchedLocal = hitTeamMarket;
                            bestIsUnrelatedLocal = hitOtherCity;
                        }
                    }
                    if (bestRuleScore > INT_MIN) {
                        var reason5 = bestMatchedLocal
                            ? ('★ Zona local del partido · ' + bestRuleLabel)
                            : (entry.isSpanishChannel
                                ? ('Español · Transmisión confirmada · ' + bestRuleLabel)
                                : ('Transmisión confirmada · ' + bestRuleLabel));
                        if (offer(ch, catName, reason5, bestRuleScore)) {
                            if (bestMatchedLocal) {
                                localMarketStreamIds[ch.streamId] = true;
                                hasAnyLocalMarketMatch = true;
                            }
                            if (bestIsUnrelatedLocal) unrelatedLocalAffiliateIds[ch.streamId] = true;
                            else delete unrelatedLocalAffiliateIds[ch.streamId];
                            if (entry.isSpanishChannel) {
                                spanishConfirmedIds[ch.streamId] = true;
                                hasAnySpanishConfirmed = true;
                            }
                        }
                        matchedConfirmed = true;
                    }
                }

                // 6. TIER 6 (20..55 pts): Official league TV rights fallback
                if (!matchedConfirmed && leagueFallbackMatchers.length > 0) {
                    var bestFbScore = INT_MIN;
                    var bestFbLabel = '';
                    for (var fbi = 0; fbi < leagueFallbackMatchers.length; fbi++) {
                        var fRule = leagueFallbackMatchers[fbi];
                        if (!matchesNetworkRuleEntry(entry, fRule)) continue;
                        var fRegAdj = regionScoreAdjustment(chRegion, fRule.targetRegion, leagueCode, chNorm, catNorm);
                        if (fRegAdj === INT_MIN) continue;
                        var fbSpanishBonus = entry.isSpanishChannel ? 6 : 0;
                        var fsc = clampInt(26 + truncHalf(fRule.priorityBonus) + truncHalf(fRegAdj) + fbSpanishBonus + (inSportsOrEventCat ? 4 : 0), 20, 55);
                        if (fsc > bestFbScore) {
                            bestFbScore = fsc;
                            bestFbLabel = fRule.label;
                        }
                    }
                    if (bestFbScore > INT_MIN) {
                        var fbReason = entry.isSpanishChannel
                            ? ('Español · Recomendado (' + event.leagueName + ') · ' + bestFbLabel)
                            : ('Recomendado (' + event.leagueName + ') · ' + bestFbLabel);
                        offer(ch, catName, fbReason, bestFbScore);
                    }
                }
            }

            candidatesList.sort(function (a, b) {
                if (b.score !== a.score) return b.score - a.score;
                return a.channel.name < b.channel.name ? -1 : (a.channel.name > b.channel.name ? 1 : 0);
            });

            var exactDirect = [];
            var confirmedNet = [];
            var fallbackRights = [];
            for (var si = 0; si < candidatesList.length; si++) {
                var c = candidatesList[si];
                if (c.score >= 140) exactDirect.push(c);
                else if (c.score >= 60) confirmedNet.push(c);
                else fallbackRights.push(c);
            }

            // Smart assembly (up to 24 channels, exact 1:1 Android TV 1048f80):
            // 1. ALL 100%-sure direct match/team/EPG channels pinned at top
            // 2. Confirmed Spanish signals guaranteed slots (never crowded out by 30+ US affiliates)
            // 3. Matching local-market US affiliates + national feeds
            // 4. Unrelated-city local affiliates strictly capped (max 3 if local match found, else max 6)
            var maxUnrelatedLocals = hasAnyLocalMarketMatch ? 3 : 6;
            var curatedConfirmed = [];
            var addedIds = {};
            for (var ei2 = 0; ei2 < exactDirect.length; ei2++) {
                addedIds[exactDirect[ei2].channel.streamId] = true;
            }
            var unrelatedLocalCount = 0;
            for (var ci2 = 0; ci2 < confirmedNet.length; ci2++) {
                var cn = confirmedNet[ci2];
                var cid = cn.channel.streamId;
                if (addedIds[cid]) continue;
                if (unrelatedLocalAffiliateIds[cid]) {
                    if (unrelatedLocalCount >= maxUnrelatedLocals) continue;
                    unrelatedLocalCount++;
                }
                addedIds[cid] = true;
                curatedConfirmed.push(cn);
                if (curatedConfirmed.length >= 18) break;
            }
            if (hasAnySpanishConfirmed) {
                var extraSpanish = 0;
                for (var ci3 = 0; ci3 < confirmedNet.length; ci3++) {
                    var cSp = confirmedNet[ci3];
                    var spId = cSp.channel.streamId;
                    if (spanishConfirmedIds[spId] && !addedIds[spId]) {
                        addedIds[spId] = true;
                        curatedConfirmed.push(cSp);
                        extraSpanish++;
                        if (extraSpanish >= 6) break;
                    }
                }
            }

            var maxTotal = 24;
            if (exactDirect.length > 0) {
                var combined = exactDirect.concat(curatedConfirmed);
                if (curatedConfirmed.length < 4 && fallbackRights.length > 0) {
                    for (var fi2 = 0; fi2 < fallbackRights.length && combined.length < maxTotal; fi2++) {
                        if (!addedIds[fallbackRights[fi2].channel.streamId]) {
                            addedIds[fallbackRights[fi2].channel.streamId] = true;
                            combined.push(fallbackRights[fi2]);
                        }
                    }
                }
                return combined.slice(0, maxTotal);
            }
            if (curatedConfirmed.length >= 4) return curatedConfirmed.slice(0, maxTotal);
            if (curatedConfirmed.length > 0) {
                var mixed = curatedConfirmed.slice();
                for (var fi3 = 0; fi3 < fallbackRights.length && mixed.length < maxTotal; fi3++) {
                    if (!addedIds[fallbackRights[fi3].channel.streamId]) {
                        addedIds[fallbackRights[fi3].channel.streamId] = true;
                        mixed.push(fallbackRights[fi3]);
                    }
                }
                return mixed.slice(0, maxTotal);
            }
            return fallbackRights.slice(0, 14);
        }

        function findEventGuideChannel() {
            var list = state.liveChannels || [];
            if (list.length === 0) return null;
            for (var i = 0; i < list.length; i++) {
                var n = G.TitleNormalizer.normalizeSearch(list[i].name);
                if (strHas(n, 'guia diaria') || strHas(n, 'guia de eventos') || strHas(n, 'eventos del dia')) {
                    return list[i];
                }
            }
            return list[0];
        }

        var silentSportsRefreshInFlight = false;
        var homeSportsLoading = false;
        var sportsFullLoaded = false;

        var HOME_FEATURED_LEAGUES = {
            // Special international tournaments (empty JSON off-season, #1 priority when active)
            'fifa.world': true, 'conmebol.america': true, 'concacaf.gold': true, 'uefa.euro': true, 'fifa.cwc': true,
            'concacaf.nations.league': true, 'concacaf.leagues.cup': true,
            'fifa.worldq.concacaf': true, 'fifa.worldq.conmebol': true, 'uefa.nations': true,
            'caribbean_series': true, 'wbc': true,
            // Regular marquee leagues
            'uefa.champions': true, 'mex.1': true, 'concacaf.champions': true,
            'eng.1': true, 'esp.1': true, 'uefa.europa': true, 'ita.1': true,
            'eng.fa': true, 'esp.copa_del_rey': true, 'ita.coppa_italia': true,
            'conmebol.libertadores': true, 'eng.league_cup': true,
            'ger.1': true, 'por.1': true, 'gre.1': true, 'fra.1': true, 'usa.1': true,
            'lmp': true, 'mlb': true, 'lmb': true, 'nfl': true,
            'ufc': true, 'f1': true, 'nba': true
        };

        // Exact 1:1 port of GallazosAppState.refreshHomeFeaturedSportsToday (commit 1048f80):
        // - Never gets stuck with yesterday's matches after midnight rollover
        // - Only queries tomorrow (dayOffset=1) if local hour >= 23:00 (00:00–00:30 games)
        // - Silently refreshes live/starting-soon scores every >= 50s without spinner or focus reset
        function refreshHomeFeaturedSportsToday(force) {
            if (state.sportsLoading || homeSportsLoading) return;
            var now = Date.now();
            var todayCal = currentCalendarDateString();
            var dayRolledOver = !!lastSportsFetchDate && lastSportsFetchDate !== todayCal;
            var needFullTodayRefresh = state.sportEvents.length === 0 ||
                dayRolledOver ||
                (!!force && (now - lastSportsFetchMs >= 15 * 60 * 1000));

            if (!needFullTodayRefresh) {
                if (force && (now - lastSportsFetchMs >= 50000)) {
                    refreshActiveLiveScoresSilently();
                }
                return;
            }

            var isSilentRefresh = state.sportEvents.length > 0 && !dayRolledOver;
            homeSportsLoading = true;
            if (!isSilentRefresh) {
                state.sportsLoading = true;
                notify();
            }
            if (dayRolledOver) {
                sportsFullLoaded = false;
            }

            G.SportsApiClient.fetchEventsForLeaguesToday(HOME_FEATURED_LEAGUES, 0).then(function (todayList) {
                todayList = todayList || [];
                var curHour = new Date().getHours();
                if (curHour < 23) {
                    return todayList;
                }
                // Near midnight (>= 23:00): also fetch tomorrow's schedule so 00:00–00:30 games appear in the 30-min Home window
                return G.SportsApiClient.fetchEventsForLeaguesToday(HOME_FEATURED_LEAGUES, 1).then(function (tomorrowList) {
                    var combined = todayList.concat(tomorrowList || []);
                    var dedupMap = {};
                    var dedup = [];
                    for (var i = 0; i < combined.length; i++) {
                        var item = combined[i];
                        if (!item || !item.id) continue;
                        if (dedupMap[item.id] === undefined) {
                            dedupMap[item.id] = dedup.length;
                            dedup.push(item);
                        } else {
                            dedup[dedupMap[item.id]] = item;
                        }
                    }
                    return dedup;
                }, function () { return todayList; });
            }).then(function (list) {
                homeSportsLoading = false;
                state.sportsLoading = false;
                if (list && list.length > 0) {
                    if (dayRolledOver || state.sportEvents.length === 0 || !sportsFullLoaded) {
                        state.sportEvents = list;
                    } else {
                        // Merge updated today's featured games into existing full schedule while dropping previous-day finished games
                        var calStartD = new Date();
                        calStartD.setHours(0, 0, 0, 0);
                        var calStartMs = calStartD.getTime();
                        var mergedMap = {};
                        var merged = [];
                        var prev = state.sportEvents || [];
                        for (var pi = 0; pi < prev.length; pi++) {
                            var pev = prev[pi];
                            if (pev && (pev.statusState === 'in' || pev.startTimeMs >= calStartMs)) {
                                mergedMap[pev.id] = merged.length;
                                merged.push(pev);
                            }
                        }
                        for (var ni = 0; ni < list.length; ni++) {
                            var nev = list[ni];
                            if (!nev || !nev.id) continue;
                            if (mergedMap[nev.id] === undefined) {
                                mergedMap[nev.id] = merged.length;
                                merged.push(nev);
                            } else {
                                merged[mergedMap[nev.id]] = nev;
                            }
                        }
                        state.sportEvents = merged;
                    }
                    lastSportsFetchDate = todayCal;
                    lastSportsFetchMs = Date.now();
                    state.sportEventsVer = (state.sportEventsVer || 0) + 1;
                    notify();
                } else if (dayRolledOver) {
                    state.sportEvents = [];
                    lastSportsFetchDate = todayCal;
                    lastSportsFetchMs = Date.now();
                    state.sportEventsVer = (state.sportEventsVer || 0) + 1;
                    notify();
                } else if (!isSilentRefresh) {
                    notify();
                }
            }, function () {
                homeSportsLoading = false;
                state.sportsLoading = false;
                if (!isSilentRefresh) notify();
            });
        }

        function loadHomeFeaturedSports() {
            refreshHomeFeaturedSportsToday(false);
        }

        function refreshSportEvents(force) {
            // Auto-preload Live TV channels if user entered Sports directly before visiting Live TV
            if (state.liveChannels.length === 0 && isValidConfig(state.providerConfig) && !state.isLoadingCatalog) {
                refreshCatalogs(state.providerConfig);
            }
            var now = Date.now();
            var todayCal = currentCalendarDateString();
            var dayRolledOver = !!lastSportsFetchDate && lastSportsFetchDate !== todayCal;
            if (!force && !dayRolledOver && sportsFullLoaded && state.sportEvents.length > 0 && (now - lastSportsFetchMs) < 120000) return;
            if (state.sportsLoading) return;
            state.sportsLoading = true;
            notify();
            G.SportsApiClient.fetchLiveAndUpcomingEvents().then(function (list) {
                state.sportEvents = list || [];
                state.sportEventsVer = (state.sportEventsVer || 0) + 1;
                sportsFullLoaded = true;
                lastSportsFetchDate = todayCal;
                lastSportsFetchMs = Date.now();
                state.sportsLoading = false;
                notify();
            }, function () {
                state.sportsLoading = false;
                notify();
            });
        }

        // Silent background score/status update for leagues with live or about-to-start games.
        // Never shows a spinner, never resets scroll/focus, and skips notify() if nothing changed.
        // Exact 1:1 port of GallazosAppState.refreshActiveLiveScoresSilently (commit 4f19ddd).
        function arraysEqualStr(a, b) {
            var la = a ? a.length : 0;
            var lb = b ? b.length : 0;
            if (la !== lb) return false;
            for (var i = 0; i < la; i++) {
                if (a[i] !== b[i]) return false;
            }
            return true;
        }

        function refreshActiveLiveScoresSilently() {
            if (state.sportsLoading || silentSportsRefreshInFlight) return;
            var current = state.sportEvents || [];
            if (current.length === 0) return;
            var now = Date.now();
            var activeLeagues = {};
            var activeCount = 0;
            for (var i = 0; i < current.length; i++) {
                var ev = current[i];
                var isLive = ev.statusState === 'in';
                var isAboutToStart = ev.statusState === 'pre' &&
                    ev.startTimeMs >= (now - 30 * 60000) &&
                    ev.startTimeMs <= (now + 15 * 60000);
                if (isLive || isAboutToStart) {
                    if (!activeLeagues[ev.leagueCode]) {
                        activeLeagues[ev.leagueCode] = true;
                        activeCount++;
                    }
                }
            }
            if (activeCount === 0) return;

            silentSportsRefreshInFlight = true;
            G.SportsApiClient.fetchEventsForLeaguesToday(activeLeagues).then(function (updates) {
                silentSportsRefreshInFlight = false;
                if (!updates || updates.length === 0) return;
                var updateById = {};
                for (var ui = 0; ui < updates.length; ui++) {
                    if (updates[ui] && updates[ui].id) updateById[updates[ui].id] = updates[ui];
                }
                var changed = false;
                var prevList = state.sportEvents || [];
                var merged = [];
                for (var mi = 0; mi < prevList.length; mi++) {
                    var existing = prevList[mi];
                    var fresh = updateById[existing.id];
                    if (!fresh) {
                        merged.push(existing);
                        continue;
                    }
                    var nextBroadcasts = (fresh.broadcasts && existing.broadcasts && fresh.broadcasts.length >= existing.broadcasts.length)
                        ? fresh.broadcasts
                        : existing.broadcasts;
                    var nextStartMs = (fresh.startTimeMs && fresh.startTimeMs > 0) ? fresh.startTimeMs : existing.startTimeMs;
                    var itemChanged =
                        fresh.homeScore !== existing.homeScore ||
                        fresh.awayScore !== existing.awayScore ||
                        fresh.statusState !== existing.statusState ||
                        fresh.statusDetail !== existing.statusDetail ||
                        nextStartMs !== existing.startTimeMs ||
                        !arraysEqualStr(nextBroadcasts, existing.broadcasts);
                    if (itemChanged) {
                        changed = true;
                        merged.push({
                            id: existing.id,
                            sportGroup: existing.sportGroup,
                            leagueCode: existing.leagueCode,
                            leagueName: existing.leagueName,
                            homeTeam: existing.homeTeam,
                            awayTeam: existing.awayTeam,
                            homeLogo: existing.homeLogo,
                            awayLogo: existing.awayLogo,
                            homeScore: fresh.homeScore,
                            awayScore: fresh.awayScore,
                            startTimeMs: nextStartMs,
                            statusState: fresh.statusState,
                            statusDetail: fresh.statusDetail,
                            broadcasts: nextBroadcasts
                        });
                    } else {
                        merged.push(existing);
                    }
                }
                if (changed) {
                    state.sportEvents = merged;
                    state.sportEventsVer = (state.sportEventsVer || 0) + 1;
                    notify();
                }
                lastSportsFetchMs = Date.now();
            }, function () {
                silentSportsRefreshInFlight = false;
            });
        }

        function resolveWorldwideSportChannels(event) {
            try {
                return G.SportsApiClient.fetchWorldwideBroadcasts(event).then(function (worldwide) {
                    try {
                        var list = (worldwide && worldwide.length > 0) ? worldwide : (event.broadcasts || []);
                        var enriched = {
                            id: event.id,
                            sportGroup: event.sportGroup,
                            leagueCode: event.leagueCode,
                            leagueName: event.leagueName,
                            homeTeam: event.homeTeam,
                            awayTeam: event.awayTeam,
                            homeLogo: event.homeLogo,
                            awayLogo: event.awayLogo,
                            homeScore: event.homeScore,
                            awayScore: event.awayScore,
                            startTimeMs: event.startTimeMs,
                            statusState: event.statusState,
                            statusDetail: event.statusDetail,
                            broadcasts: list
                        };
                        var candidates = findCandidateChannelsForSportEvent(enriched);
                        return { broadcasts: list, candidates: candidates };
                    } catch (eInner) {
                        return { broadcasts: event.broadcasts || [], candidates: [] };
                    }
                }, function () {
                    try {
                        return {
                            broadcasts: event.broadcasts || [],
                            candidates: findCandidateChannelsForSportEvent(event)
                        };
                    } catch (eFallback) {
                        return { broadcasts: event.broadcasts || [], candidates: [] };
                    }
                });
            } catch (eOuter) {
                return Promise.resolve({ broadcasts: (event && event.broadcasts) || [], candidates: [] });
            }
        }

        return {
            state: state,
            subscribe: function (fn) { listeners.push(fn); },
            onToast: function (fn) { toastListeners.push(fn); },
            init: init,
            refreshCatalogs: refreshCatalogs,
            checkDailyCatalogRefreshIfDue: checkDailyCatalogRefreshIfDue,
            onAppForegrounded: onAppForegrounded,
            onHomeResumed: onHomeResumed,
            ensureHomeLoaded: ensureHomeLoaded,
            resolvePosterFallback: resolvePosterFallback,
            loadEpgForChannel: loadEpgForChannel,
            prefetchVisibleEpg: prefetchVisibleEpg,
            playLiveChannel: playLiveChannel,
            zapLiveChannel: zapLiveChannel,
            refreshSportEvents: refreshSportEvents,
            refreshHomeFeaturedSportsToday: refreshHomeFeaturedSportsToday,
            loadHomeFeaturedSports: loadHomeFeaturedSports,
            refreshActiveLiveScoresSilently: refreshActiveLiveScoresSilently,
            resolveWorldwideSportChannels: resolveWorldwideSportChannels,
            findCandidateChannelsForSportEvent: findCandidateChannelsForSportEvent,
            findEventGuideChannel: findEventGuideChannel,
            openMovie: openMovie,
            playMovie: playMovie,
            openSeries: openSeries,
            playEpisode: playEpisode,
            playNextEpisodeNow: playNextEpisodeNow,
            cancelNextEpisodePrompt: cancelNextEpisodePrompt,
            hasNextEpisode: hasNextEpisode,
            saveCurrentVodProgress: saveCurrentVodProgress,
            performSearch: performSearch,
            setUiScale: setUiScale,
            setAutoplayNextEpisode: setAutoplayNextEpisode,
            saveProvider: saveProvider,
            testAndConnect: testAndConnect,
            refreshCatalogsManually: refreshCatalogsManually,
            toggleFavorite: toggleFavorite,
            toggleCurrentPlaybackFavorite: toggleCurrentPlaybackFavorite,
            isCurrentPlaybackFavorite: isCurrentPlaybackFavorite,
            toggleWatched: toggleWatched,
            removeContinueWatching: removeContinueWatching,
            searchOnlineSubtitles: searchOnlineSubtitles,
            downloadAndApplySubtitle: downloadAndApplySubtitle,
            showToast: showToast,
            notify: notify
        };
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.createAppState = createAppState;
})(typeof window !== 'undefined' ? window : globalThis);
