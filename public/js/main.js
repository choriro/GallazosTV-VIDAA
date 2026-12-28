(function (global) {
    'use strict';

    var G = global.Gallazos;
    G.APP_VERSION = '1.1.0';
    var LAST_ERROR_KEY = 'gallazos_last_error_v1';

    // Detect Hisense VIDAA / Smart TV vs Desktop Web Browser (Option A hybrid Web Player)
    var uaStr = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    G.isVidaaTv = (typeof global.Hisense_GetDeviceID === 'function') ||
        (typeof global.Hisense_EnableKeyEvent === 'function') ||
        /VIDAA|Hisense|SmartTV|SMART-TV|Tizen|Web0S|WebOS|NetCast/i.test(uaStr);
    G.isWebDesktop = !G.isVidaaTv;

    G.canUseBrowserFullscreen = function () {
        if (!G.isWebDesktop || typeof document === 'undefined') return false;
        var root = document.documentElement;
        return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled ||
            (root && (root.requestFullscreen || root.webkitRequestFullscreen)));
    };
    G.isBrowserFullscreen = function () {
        if (typeof document === 'undefined') return false;
        return !!(document.fullscreenElement || document.webkitFullscreenElement);
    };
    G.toggleBrowserFullscreen = function () {
        if (typeof document === 'undefined') return;
        try {
            if (G.isBrowserFullscreen()) {
                var ex = document.exitFullscreen || document.webkitExitFullscreen;
                if (ex) {
                    var pr = ex.call(document);
                    if (pr && pr.catch) pr.catch(function () {});
                }
            } else {
                var root = document.documentElement;
                var req = root && (root.requestFullscreen || root.webkitRequestFullscreen);
                if (req) {
                    var pr2 = req.call(root);
                    if (pr2 && pr2.catch) pr2.catch(function () {});
                }
            }
        } catch (e) {}
    };
    G.canUsePictureInPicture = function () {
        if (!G.isWebDesktop || typeof document === 'undefined') return false;
        var v = document.getElementById('html5-fallback-video');
        return !!(document.pictureInPictureEnabled || (v && typeof v.webkitSetPresentationMode === 'function'));
    };
    G.isPictureInPictureActive = function () {
        if (typeof document === 'undefined') return false;
        var v = document.getElementById('html5-fallback-video');
        if (document.pictureInPictureElement) return true;
        if (v && v.webkitPresentationMode === 'picture-in-picture') return true;
        return false;
    };
    G.togglePictureInPicture = function () {
        if (typeof document === 'undefined') return;
        var v = document.getElementById('html5-fallback-video');
        if (!v) return;
        try {
            if (document.pictureInPictureElement) {
                document.exitPictureInPicture().catch(function () {});
            } else if (typeof v.requestPictureInPicture === 'function') {
                v.requestPictureInPicture().catch(function () {});
            } else if (typeof v.webkitSetPresentationMode === 'function') {
                v.webkitSetPresentationMode(v.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
            }
        } catch (e) {}
    };

    // Real viewport lazy-image hydrator for Tizen 3.0–5.5 (Chromium M47–M76 ignores <img loading="lazy">)
    // Pass 1 hydrates ALL strictly on-screen images immediately (zero cap so visible cards never lag behind buffer);
    // Pass 2 preloads up to 16 nearby buffer images for smooth scrolling without RAM spikes.
    var hydrateTimer = null;
    function hydrateVisibleImagesNow(scopeRoot) {
        var root = scopeRoot || document.getElementById('main-content');
        if (!root) return;
        var imgs = root.querySelectorAll('img[data-lazy-src]');
        if (!imgs || imgs.length === 0) return;
        var vw = window.innerWidth || 1920;
        var vh = window.innerHeight || 1080;
        var padX = 280;
        var padY = 320;
        var bufferImgs = [];
        for (var i = 0; i < imgs.length; i++) {
            var im = imgs[i];
            var r = im.getBoundingClientRect();
            if (r.width === 0 && r.height === 0) continue;
            if (r.bottom >= -20 && r.top <= vh + 20 && r.right >= -20 && r.left <= vw + 20) {
                var u = im.getAttribute('data-lazy-src');
                im.removeAttribute('data-lazy-src');
                if (u) im.src = u;
            } else if (r.bottom >= -padY && r.top <= vh + padY && r.right >= -padX && r.left <= vw + padX) {
                bufferImgs.push(im);
            }
        }
        var maxBuf = Math.min(16, bufferImgs.length);
        for (var bi = 0; bi < maxBuf; bi++) {
            var bim = bufferImgs[bi];
            var bu = bim.getAttribute('data-lazy-src');
            bim.removeAttribute('data-lazy-src');
            if (bu) bim.src = bu;
        }
        if (bufferImgs.length > maxBuf) {
            scheduleHydrateImages();
        }
    }
    function scheduleHydrateImages() {
        if (hydrateTimer) return;
        hydrateTimer = setTimeout(function () {
            hydrateTimer = null;
            hydrateVisibleImagesNow();
        }, 28);
    }
    G.hydrateVisibleImagesNow = hydrateVisibleImagesNow;
    G.scheduleHydrateImages = scheduleHydrateImages;

    function recordDiagnosticError(tag, rawMsg) {
        try {
            var redact = (G.SafeLogger && typeof G.SafeLogger.redact === 'function')
                ? G.SafeLogger.redact
                : function (s) { return String(s || ''); };
            var stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
            var text = '[' + stamp + '] ' + tag + ': ' + redact(String(rawMsg || 'Error desconocido'));
            if (text.length > 900) text = text.slice(0, 900);
            localStorage.setItem(LAST_ERROR_KEY, text);
        } catch (e) {}
    }

    if (typeof global.addEventListener === 'function') {
        global.addEventListener('error', function (ev) {
            var msg = (ev && ev.message) || 'Uncaught error';
            var loc = (ev && ev.filename) ? (' (' + ev.filename.split('/').pop() + ':' + (ev.lineno || 0) + ')') : '';
            recordDiagnosticError('JS', msg + loc);
        });
        global.addEventListener('unhandledrejection', function (ev) {
            var r = ev && ev.reason;
            var msg = (r && r.message) ? r.message : String(r || 'Unhandled promise rejection');
            recordDiagnosticError('PROMISE', msg);
        });
    }

    function bootstrap() {
        G.FocusManager.registerVidaaKeys();
        if (G.isWebDesktop && document.body) {
            document.body.classList.add('web-desktop-mode');
        }

        var navController = G.createNavController();
        var playerController = G.createPlayerController();
        var appState = G.createAppState(navController, playerController);

        var sidebarEl = document.getElementById('sidebar');
        var topBarEl = document.getElementById('top-bar');
        var contentEl = document.getElementById('main-content');
        var footerEl = document.getElementById('footer-bar');
        var mainColEl = document.getElementById('main-column');
        var overlayEl = document.getElementById('player-overlay');
        var appRootEl = document.getElementById('app-root');
        var toastEl = document.getElementById('toast-banner');
        var autoHideTimer = null;
        var sportsLiveScoreTimer = null;
        var homeSportsTimer = null;
        var lastWasFullscreen = false;
        var lastScreenType = '';

        function tickClockMinute(notifyIfChanged) {
            var nextMin = Math.floor(Date.now() / 60000);
            if (appState.state.clockMinute !== nextMin) {
                appState.state.clockMinute = nextMin;
                if (notifyIfChanged) appState.notify();
                return true;
            }
            return false;
        }

        function syncHomeSportsTimer() {
            var isFullscreenNow = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
            var isPageVisible = (typeof document.hidden === 'undefined') ? true : !document.hidden;
            var shouldRun = navController.activeScreen &&
                navController.activeScreen.type === 'Home' &&
                !isFullscreenNow &&
                isPageVisible;
            if (shouldRun) {
                if (!homeSportsTimer) {
                    homeSportsTimer = setInterval(function () {
                        var fs = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
                        var vis = (typeof document.hidden === 'undefined') ? true : !document.hidden;
                        if (navController.activeScreen.type === 'Home' && !fs && vis) {
                            tickClockMinute(true);
                            appState.refreshHomeFeaturedSportsToday(true);
                        }
                    }, 60000);
                }
            } else if (homeSportsTimer) {
                clearInterval(homeSportsTimer);
                homeSportsTimer = null;
            }
        }

        function syncSportsLiveScoreTimer() {
            var isFullscreenNow = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
            var isPageVisible = (typeof document.hidden === 'undefined') ? true : !document.hidden;
            var shouldRun = navController.activeScreen &&
                navController.activeScreen.type === 'Sports' &&
                !isFullscreenNow &&
                isPageVisible;
            if (shouldRun) {
                if (!sportsLiveScoreTimer) {
                    sportsLiveScoreTimer = setInterval(function () {
                        var fs = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
                        var vis = (typeof document.hidden === 'undefined') ? true : !document.hidden;
                        if (navController.activeScreen.type === 'Sports' && !fs && vis) {
                            tickClockMinute(true);
                            appState.refreshActiveLiveScoresSilently();
                        }
                    }, 50000);
                }
            } else if (sportsLiveScoreTimer) {
                clearInterval(sportsLiveScoreTimer);
                sportsLiveScoreTimer = null;
            }
        }

        var lastContentKeyBySection = {};
        G.FocusManager.getLastContentKey = function (section) {
            return lastContentKeyBySection[section] || null;
        };

        G.FocusManager.setOnFocusChange(function (el, key) {
            if (sidebarEl && sidebarEl.contains(el)) {
                navController.focusInSidebar = true;
                if (key && key.indexOf('sidebar:') === 0) {
                    navController.lastSidebarSection = key.slice(8);
                }
            } else if (mainColEl && mainColEl.contains(el)) {
                navController.focusInSidebar = false;
                if (key) {
                    lastContentKeyBySection[navController.currentSection] = key;
                    if (key.indexOf('hero:') === 0 && contentEl) {
                        contentEl.scrollTop = 0;
                    }
                    if (key.indexOf('grid:') === 0) {
                        var gridId = key.slice(5);
                        if (navController.activeScreen.type === 'Movies') {
                            navController.moviesContext.focusedItemId = gridId;
                            navController.moviesContext.lastActiveZone = 2;
                        } else if (navController.activeScreen.type === 'Series') {
                            navController.seriesCatalogContext.focusedItemId = gridId;
                            navController.seriesCatalogContext.lastActiveZone = 2;
                        }
                    } else if (key.indexOf('cat:') === 0) {
                        if (navController.activeScreen.type === 'Movies') {
                            navController.moviesContext.lastZone1Key = key;
                            navController.moviesContext.lastActiveZone = 1;
                        } else if (navController.activeScreen.type === 'Series') {
                            navController.seriesCatalogContext.lastZone1Key = key;
                            navController.seriesCatalogContext.lastActiveZone = 1;
                        }
                    } else if (key.indexOf('live:cat:') === 0) {
                        navController.liveContext.lastFocusedCategoryId = key.slice(9);
                        navController.liveContext.lastActiveZone = 1;
                    } else if (key.indexOf('live:ch:') === 0) {
                        navController.liveContext.lastFocusedChannelId = key.slice(8);
                        navController.liveContext.lastActiveZone = 2;
                    } else if (key.indexOf('sports:ev:') === 0) {
                        navController.sportsContext.lastFocusedEventId = key.slice(10);
                        navController.sportsContext.lastActiveZone = 2;
                        navController.sportsContext.lastTargetKey = key;
                    } else if (key.indexOf('sports:cat:') === 0) {
                        navController.sportsContext.lastFocusedFilter = key.slice(11);
                        navController.sportsContext.lastActiveZone = 1;
                        navController.sportsContext.lastTargetKey = key;
                    } else if (key.indexOf('picker:ch:') === 0 && navController.sportsPicker) {
                        navController.sportsPicker.focusedChannelId = key.slice(10);
                    }
                }
            }
        });

        var lastLiveChannelToResume = null;
        var origSelectSection = navController.selectSection.bind(navController);
        navController.selectSection = function (section, moveFocusToContent) {
            if (navController.currentSection === G.MainSection.LIVE && section !== G.MainSection.LIVE) {
                if (navController.playerActive && navController.playbackMode === G.PlaybackMode.LIVE_PREVIEW && appState.state.activeLiveChannel) {
                    lastLiveChannelToResume = appState.state.activeLiveChannel;
                    playerController.stop();
                    navController.exitPlayer();
                }
            }
            var chToResume = (section === G.MainSection.LIVE && lastLiveChannelToResume) ? lastLiveChannelToResume : null;
            if (chToResume) {
                lastLiveChannelToResume = null;
                navController.liveContext.lastActiveZone = 2;
                navController.liveContext.lastFocusedChannelId = chToResume.streamId;
                G.FocusManager.requestFocusKey('live:ch:' + chToResume.streamId);
            } else if (moveFocusToContent === false) {
                G.FocusManager.requestFocusKey('sidebar:' + section);
            } else if (navController.currentSection !== section) {
                if (section === G.MainSection.SPORTS) {
                    var spInitKey = navController.sportsPicker
                        ? (G.getSportsPickerFocusKey ? G.getSportsPickerFocusKey(navController.sportsPicker) : 'picker:close')
                        : ('sports:cat:' + (navController.sportsContext.selectedFilter || 'EN VIVO'));
                    G.FocusManager.requestFocusKey(spInitKey);
                } else if (section === G.MainSection.LIVE) {
                    G.FocusManager.requestFocusKey('live:cat:' + (navController.liveContext.lastFocusedCategoryId || 'all'));
                } else if (section === G.MainSection.MOVIES) {
                    G.FocusManager.requestFocusKey('cat:' + (navController.moviesContext.categoryId || 'all'));
                } else if (section === G.MainSection.SERIES) {
                    G.FocusManager.requestFocusKey('cat:' + (navController.seriesCatalogContext.categoryId || 'all'));
                } else if (section === G.MainSection.HOME) {
                    G.FocusManager.requestFocusKey('hero:open');
                } else if (section === G.MainSection.SEARCH) {
                    G.FocusManager.requestFocusKey('search:input');
                } else if (section === G.MainSection.SETTINGS) {
                    G.FocusManager.requestFocusKey('set:url');
                } else if (section === G.MainSection.ABOUT) {
                    G.FocusManager.requestFocusKey('about:card');
                }
            }
            origSelectSection(section, moveFocusToContent);
            if (chToResume) {
                setTimeout(function () {
                    appState.playLiveChannel(chToResume, false);
                }, 100);
            }
        };
        var origMoveToSidebar = navController.moveFocusToSidebar.bind(navController);
        navController.moveFocusToSidebar = function () {
            G.FocusManager.requestFocusKey('sidebar:' + navController.currentSection);
            origMoveToSidebar();
        };

        function resetAutoHideTimer() {
            if (autoHideTimer) { clearTimeout(autoHideTimer); autoHideTimer = null; }
            var isFullscreen = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
            if (isFullscreen &&
                navController.playerOverlay === G.PlayerOverlayState.ControlsVisible &&
                playerController.state.isPlaying &&
                !playerController.state.isScrubbing) {
                autoHideTimer = setTimeout(function () {
                    if (navController.playerActive &&
                        navController.playerOverlay === G.PlayerOverlayState.ControlsVisible &&
                        playerController.state.isPlaying &&
                        !playerController.state.isScrubbing) {
                        navController.setPlayerOverlay(G.PlayerOverlayState.None);
                    }
                }, 4500);
            }
        }

        function syncDisplayRect() {
            var vEl = document.getElementById('html5-fallback-video');
            if (!navController.playerActive) {
                if (vEl) {
                    vEl.classList.remove('cursor-hidden');
                    vEl.classList.remove('live-preview-clickable');
                }
                return;
            }
            if (navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW) {
                playerController.setDisplayRect(0, 0, window.innerWidth || 1920, window.innerHeight || 1080);
                if (vEl && G.isWebDesktop) {
                    vEl.classList.remove('live-preview-clickable');
                    if (navController.playerOverlay === G.PlayerOverlayState.None) vEl.classList.add('cursor-hidden');
                    else vEl.classList.remove('cursor-hidden');
                }
            } else {
                if (vEl && G.isWebDesktop) {
                    vEl.classList.remove('cursor-hidden');
                    vEl.classList.add('live-preview-clickable');
                }
                var box = document.getElementById('live-preview-box');
                if (box) {
                    var r = box.getBoundingClientRect();
                    if (r.width > 0 && r.height > 0) {
                        playerController.setDisplayRect(r.left, r.top, r.width, r.height);
                    }
                }
            }
        }

        var lastDensitySig = '';
        function applyDensityScale(isFullscreen) {
            var vw = window.innerWidth || 1920;
            var vh = window.innerHeight || 1080;
            var uiScale = appState.state.uiScale || 0.78;
            var sig = (isFullscreen ? '1' : '0') + '|' + vw + '|' + vh + '|' + uiScale;
            if (sig === lastDensitySig) return;
            lastDensitySig = sig;
            if (isFullscreen) {
                appRootEl.style.transform = 'none';
                appRootEl.style.width = '100%';
                appRootEl.style.height = '100%';
                G._effectiveZoom = 1;
                return;
            }
            var effectiveZoom = (vw / 960) * uiScale;
            G._effectiveZoom = effectiveZoom;
            appRootEl.style.transform = 'scale(' + effectiveZoom + ')';
            appRootEl.style.transformOrigin = 'top left';
            appRootEl.style.width = (vw / effectiveZoom) + 'px';
            appRootEl.style.height = (vh / effectiveZoom) + 'px';
        }

        function pickerSig(pk) {
            if (!pk || !pk.event) return '';
            var cands = pk.candidates || [];
            var ids = [];
            for (var i = 0; i < cands.length; i++) ids.push(cands[i].channel.streamId);
            return pk.event.id + ':' + (pk.searchingWorld ? '1' : '0') + ':' + ids.join(',');
        }

        function computeContentSignature(scr) {
            var st = appState.state;
            var t = scr.type;
            var cfgKey = (st.providerConfig && st.providerConfig.serverUrl) ? '1' : '0';
            if (t === 'Home') {
                var p = st.homePayload;
                var pk = pickerSig(navController.sportsPicker);
                return 'Home|' + cfgKey + '|' + (st.homeLoading ? '1' : '0') + '|' + (p ? (p.savedAtMs || p.rows.length) : '0') + '|' +
                    (st.sportEvents ? st.sportEvents.length : 0) + ':' + (st.sportEventsVer || 0) + '|' +
                    (st.clockMinute || 0) + '|' +
                    (st.continueWatching ? st.continueWatching.length : 0) + ':' + (st.continueWatchingVer || 0) + '|' +
                    (st.favorites ? st.favorites.length : 0) + ':' + (st.favoritesVer || 0) + '|' +
                    (st.liveChannels ? st.liveChannels.length : 0) + '|' + pk;
            }
            if (t === 'Live') {
                var act = st.activeLiveChannel ? st.activeLiveChannel.streamId : '';
                return 'Live|' + (navController.liveContext.activeCategoryId || 'all') + '|' +
                    (navController.liveContext.searchQuery || '') + '|' + act + '|' +
                    (navController.playbackMode || '') + '|' + (navController.playerActive ? '1' : '0') + '|' +
                    (st.liveChannels ? st.liveChannels.length : 0) + '|' +
                    (st.epgVer || 0) + '|' + (st.favoritesVer || 0);
            }
            if (t === 'Sports') {
                var spk = pickerSig(navController.sportsPicker);
                return 'Sports|' + (navController.sportsContext.selectedFilter || 'EN VIVO') + '|' +
                    (st.sportsLoading ? '1' : '0') + '|' + (st.sportEvents ? st.sportEvents.length : 0) + ':' + (st.sportEventsVer || 0) + '|' +
                    (st.clockMinute || 0) + '|' +
                    (st.liveChannels ? st.liveChannels.length : 0) + '|' + spk;
            }
            if (t === 'Movies') {
                return 'Movies|' + (navController.moviesContext.categoryId || 'all') + '|' +
                    (st.movies ? st.movies.length : 0) + '|' + (st.favoritesVer || 0);
            }
            if (t === 'Series') {
                return 'Series|' + (navController.seriesCatalogContext.categoryId || 'all') + '|' +
                    (st.series ? st.series.length : 0) + '|' + (st.favoritesVer || 0);
            }
            if (t === 'MovieDetail') {
                var md = st.currentMovieDetail;
                return 'MovieDetail|' + scr.movieId + '|' + (md && md.meta ? '1' : '0') + '|' + (st.favoritesVer || 0) + '|' + (st.watchedVer || 0) + '|' + (st.continueWatchingVer || 0);
            }
            if (t === 'SeriesDetail') {
                var sd = st.currentSeriesDetail;
                var sNum = navController.seriesDetailContext ? navController.seriesDetailContext.selectedSeasonNumber : 1;
                return 'SeriesDetail|' + scr.seriesId + '|' + sNum + '|' + (sd && sd.detail ? sd.detail.seasons.length : '0') + '|' + (sd && sd.meta ? '1' : '0') + '|' + (st.favoritesVer || 0) + '|' + (st.watchedVer || 0);
            }
            if (t === 'Search') {
                var sr = st.searchResults || {};
                return 'Search|' + (navController.searchContext.query || '') + '|' + (st.isSearching ? '1' : '0') + '|' +
                    (sr.movies ? sr.movies.length : 0) + '|' + (sr.series ? sr.series.length : 0) + '|' +
                    (sr.channels ? sr.channels.length : 0) + '|' + (sr.programs ? sr.programs.length : 0);
            }
            if (t === 'Favorites') {
                return 'Favorites|' + (st.favoritesVer || 0) + '|' + (st.favorites ? st.favorites.length : 0);
            }
            if (t === 'Settings') {
                return 'Settings|' + (st.providerStatus || '') + '|' + (st.providerExpiry || '') + '|' +
                    (st.uiScale || 0.78) + '|' + (st.autoplayNextEpisode ? '1' : '0') + '|' + (st.isLoadingCatalog ? '1' : '0');
            }
            return t;
        }

        var lastContentRenderSig = '';
        function focusActiveScope(isFullscreen) {
            var sportsModal = (!isFullscreen && (navController.activeScreen.type === 'Sports' || navController.activeScreen.type === 'Home') && navController.sportsPicker)
                ? document.getElementById('sports-picker-modal')
                : null;
            var scope = isFullscreen ? overlayEl : (sportsModal ? sportsModal : (navController.focusInSidebar ? sidebarEl : contentEl));
            if (!G.FocusManager.restoreFocus(scope)) {
                var first = scope.querySelector('.focusable');
                if (first) G.FocusManager.setFocus(first, true);
            }
        }

        function renderAll(forceContent) {
            var isFullscreen = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
            appRootEl.className = isFullscreen ? 'player-fullscreen-active' : '';
            applyDensityScale(isFullscreen);
            sidebarEl.style.display = isFullscreen ? 'none' : 'flex';
            mainColEl.style.display = isFullscreen ? 'none' : 'flex';

            if (!isFullscreen) {
                G.Components.renderSidebar(sidebarEl, navController, playerController);
                G.Components.renderTopBar(topBarEl, navController.currentSection, appState.state.isConnected);
                G.Components.renderFooter(footerEl);

                var scr = navController.activeScreen;
                var nextSig = computeContentSignature(scr);
                if (forceContent || nextSig !== lastContentRenderSig) {
                    lastContentRenderSig = nextSig;
                    var scrollMap = {};
                    var scrollers = contentEl.querySelectorAll('[data-scroll-id]');
                    for (var si = 0; si < scrollers.length; si++) {
                        var sid = scrollers[si].getAttribute('data-scroll-id');
                        scrollMap[sid] = { top: scrollers[si].scrollTop, left: scrollers[si].scrollLeft };
                    }
                    var mainScrollTopBefore = contentEl.scrollTop;

                    if (scr.type !== 'Home' && G.stopHomeHeroTimer) G.stopHomeHeroTimer();
                    if (scr.type !== 'Sports' && G.stopSportsFooterBatch) G.stopSportsFooterBatch();
                    if (scr.type !== 'Movies' && scr.type !== 'Home' && scr.type !== 'MovieDetail' && G.RottenTomatoes && G.RottenTomatoes.cancelQueue) {
                        G.RottenTomatoes.cancelQueue();
                    }
                    if (scr.type === 'Home') G.renderHomeScreen(contentEl, appState, navController);
                    else if (scr.type === 'Live') G.renderLiveScreen(contentEl, appState, navController, playerController);
                    else if (scr.type === 'Sports') G.renderSportsScreen(contentEl, appState, navController);
                    else if (scr.type === 'Movies') G.renderCatalogScreen(contentEl, appState, navController, false);
                    else if (scr.type === 'Series') G.renderCatalogScreen(contentEl, appState, navController, true);
                    else if (scr.type === 'MovieDetail') G.renderMovieDetailScreen(contentEl, appState, navController, scr.movieId);
                    else if (scr.type === 'SeriesDetail') G.renderSeriesDetailScreen(contentEl, appState, navController, scr.seriesId);
                    else if (scr.type === 'Search') G.renderSearchScreen(contentEl, appState, navController);
                    else if (scr.type === 'Favorites') G.renderFavoritesScreen(contentEl, appState, navController);
                    else if (scr.type === 'Settings') G.renderSettingsScreen(contentEl, appState, navController);
                    else if (scr.type === 'About') G.renderAboutScreen(contentEl, navController);

                    if (navController.consumeDeepZoneRestore() && typeof navController.lastOriginScrollTop === 'number') {
                        contentEl.scrollTop = navController.lastOriginScrollTop;
                    } else if (scr.type === lastScreenType) {
                        contentEl.scrollTop = mainScrollTopBefore;
                    } else {
                        contentEl.scrollTop = 0;
                    }

                    var postScrollers = contentEl.querySelectorAll('[data-scroll-id]');
                    for (var pi = 0; pi < postScrollers.length; pi++) {
                        var psid = postScrollers[pi].getAttribute('data-scroll-id');
                        if (scrollMap[psid]) {
                            postScrollers[pi].scrollTop = scrollMap[psid].top;
                            postScrollers[pi].scrollLeft = scrollMap[psid].left;
                        }
                    }
                    hydrateVisibleImagesNow(contentEl);
                }
            } else {
                lastContentRenderSig = '';
                if (G.stopHomeHeroTimer) G.stopHomeHeroTimer();
                if (G.stopSportsFooterBatch) G.stopSportsFooterBatch();
                if (G.RottenTomatoes && G.RottenTomatoes.cancelQueue) G.RottenTomatoes.cancelQueue();
            }

            G.renderPlayerOverlay(overlayEl, appState, navController, playerController);
            syncDisplayRect();
            resetAutoHideTimer();
            syncSportsLiveScoreTimer();
            syncHomeSportsTimer();

            var curScreenType = (navController.activeScreen && navController.activeScreen.type) || '';
            if (lastWasFullscreen && !isFullscreen) {
                tickClockMinute(false);
                if (curScreenType === 'Home') appState.onHomeResumed();
                else appState.checkDailyCatalogRefreshIfDue();
            } else if (!isFullscreen && curScreenType === 'Home' && lastScreenType && lastScreenType !== 'Home') {
                appState.onHomeResumed();
            }
            lastWasFullscreen = isFullscreen;
            lastScreenType = curScreenType;

            if (appState.state.toastMessage) {
                toastEl.textContent = appState.state.toastMessage;
                toastEl.classList.add('visible');
            } else {
                toastEl.classList.remove('visible');
            }

            focusActiveScope(isFullscreen);
        }

        window.addEventListener('resize', function () {
            var isFullscreen = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
            applyDensityScale(isFullscreen);
            syncDisplayRect();
        });

        document.addEventListener('visibilitychange', function () {
            syncSportsLiveScoreTimer();
            syncHomeSportsTimer();
            if (!document.hidden) {
                tickClockMinute(true);
                appState.onAppForegrounded();
            }
        });

        window.addEventListener('focus', function () {
            appState.onAppForegrounded();
        });

        // Capture scroll events from any nested scroller to hydrate newly visible lazy images
        if (contentEl && contentEl.addEventListener) {
            contentEl.addEventListener('scroll', scheduleHydrateImages, true);
        }

        // Web / Desktop Mouse, PiP & Browser Fullscreen bindings (never affects Hisense VIDAA TV)
        if (G.isWebDesktop) {
            var videoNode = document.getElementById('html5-fallback-video');
            var lastMouseWakeMs = 0;

            function wakePlayerControlsByMouse() {
                var isFs = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
                if (!isFs) return;
                var now = Date.now();
                if (now - lastMouseWakeMs < 140) return;
                lastMouseWakeMs = now;
                if (navController.playerOverlay === G.PlayerOverlayState.None) {
                    navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                } else {
                    resetAutoHideTimer();
                }
            }

            if (videoNode) {
                videoNode.addEventListener('mousemove', wakePlayerControlsByMouse);
                videoNode.addEventListener('click', function () {
                    if (navController.playerActive && navController.playbackMode === G.PlaybackMode.LIVE_PREVIEW && appState.state.activeLiveChannel) {
                        appState.playLiveChannel(appState.state.activeLiveChannel, true);
                        return;
                    }
                    var isFs = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
                    if (isFs && navController.playerOverlay === G.PlayerOverlayState.None) {
                        navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                    }
                });
                videoNode.addEventListener('dblclick', function () {
                    var isFs = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
                    if (isFs && G.toggleBrowserFullscreen) G.toggleBrowserFullscreen();
                });
                videoNode.addEventListener('enterpictureinpicture', function () {
                    G.renderPlayerOverlay(overlayEl, appState, navController, playerController, true);
                });
                videoNode.addEventListener('leavepictureinpicture', function () {
                    G.renderPlayerOverlay(overlayEl, appState, navController, playerController, true);
                    syncDisplayRect();
                });
            }
            if (overlayEl) {
                overlayEl.addEventListener('mousemove', wakePlayerControlsByMouse);
            }

            function onBrowserFsChange() {
                var isFs = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
                applyDensityScale(isFs);
                syncDisplayRect();
                if (isFs) {
                    G.renderPlayerOverlay(overlayEl, appState, navController, playerController, true);
                }
            }
            document.addEventListener('fullscreenchange', onBrowserFsChange);
            document.addEventListener('webkitfullscreenchange', onBrowserFsChange);

            // Sync focus highlight on mouse clicks without breaking D-pad navigation
            document.addEventListener('mousedown', function (ev) {
                G._lastUserInputMs = Date.now();
                var target = ev.target;
                while (target && target !== document.body) {
                    if (target.classList && target.classList.contains('focusable')) {
                        G.FocusManager.setFocus(target, true);
                        break;
                    }
                    target = target.parentElement;
                }
            }, true);

            // Shift+Wheel horizontal scroll on carousels (cards-row)
            if (contentEl) {
                contentEl.addEventListener('wheel', function (ev) {
                    if (!ev.shiftKey || !ev.deltaY) return;
                    var node = ev.target;
                    while (node && node !== contentEl) {
                        if (node.classList && node.classList.contains('cards-row') && node.scrollWidth > node.clientWidth + 4) {
                            ev.preventDefault();
                            node.scrollLeft += ev.deltaY;
                            scheduleHydrateImages();
                            return;
                        }
                        node = node.parentElement;
                    }
                }, { passive: false });
            }
        }

        setInterval(function () {
            if (!(navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW)) {
                G.Components.renderTopBar(topBarEl, navController.currentSection, appState.state.isConnected);
            }
        }, 30000);

        var renderPendingId = null;
        function scheduleAppRender() {
            if (renderPendingId !== null) return;
            var raf = global.requestAnimationFrame;
            if (raf) {
                renderPendingId = raf(function () {
                    renderPendingId = null;
                    renderAll();
                });
            } else {
                renderPendingId = setTimeout(function () {
                    renderPendingId = null;
                    renderAll();
                }, 16);
            }
        }
        function renderAllNow() {
            if (renderPendingId !== null) {
                if (global.cancelAnimationFrame) global.cancelAnimationFrame(renderPendingId);
                else clearTimeout(renderPendingId);
                renderPendingId = null;
            }
            renderAll();
        }

        function updateToastBanner(msg) {
            if (msg) {
                toastEl.textContent = msg;
                toastEl.classList.add('visible');
            } else {
                toastEl.classList.remove('visible');
            }
        }

        navController.subscribe(function (_nc, focusOnly) {
            if (focusOnly) {
                var isFs = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
                focusActiveScope(isFs);
                return;
            }
            renderAllNow();
        });
        appState.subscribe(scheduleAppRender);
        if (appState.onToast) appState.onToast(updateToastBanner);
        var lastPlayerPlayingState = null;
        var lastPlayerScrubbingState = false;
        playerController.subscribe(function () {
            if (navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW) {
                G.renderPlayerOverlay(overlayEl, appState, navController, playerController, false);
                var nowPlaying = !!playerController.state.isPlaying;
                var nowScrubbing = !!playerController.state.isScrubbing;
                if (nowPlaying !== lastPlayerPlayingState || nowScrubbing !== lastPlayerScrubbingState) {
                    lastPlayerPlayingState = nowPlaying;
                    lastPlayerScrubbingState = nowScrubbing;
                    resetAutoHideTimer();
                }
            } else {
                lastPlayerPlayingState = null;
                lastPlayerScrubbingState = false;
                var liveSt = document.getElementById('live-player-status-text');
                if (liveSt) {
                    var hasErr = !!playerController.state.errorText;
                    var nextTxt = hasErr ? playerController.state.errorText : (playerController.state.statusText || '');
                    if (liveSt.textContent !== nextTxt) liveSt.textContent = nextTxt;
                    liveSt.style.color = hasErr ? '#FF8A8A' : '#D9E4F7';
                }
            }
        });

        document.addEventListener('keydown', function (e) {
            G._lastUserInputMs = Date.now();
            var code = e.keyCode || e.which;
            var cur = G.FocusManager.getCurrent();

            // On Web Desktop, never hijack keyboard input while user is typing in an editable text box
            var activeEl = document.activeElement;
            if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') && !activeEl.readOnly) {
                return;
            }

            // Web Desktop player shortcuts (Space=Play/Pause VOD, F=Fullscreen, P=PiP, M=Mute)
            var isFsShortcut = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
            if (G.isWebDesktop && isFsShortcut && !e.ctrlKey && !e.altKey && !e.metaKey) {
                if (code === 32) {
                    e.preventDefault();
                    if (navController.playbackMode === G.PlaybackMode.VOD_FULLSCREEN) {
                        playerController.togglePlayPause();
                        if (navController.playerOverlay === G.PlayerOverlayState.None) {
                            navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                        } else {
                            resetAutoHideTimer();
                        }
                    }
                    return;
                }
                if (code === 70) { // F -> Browser Fullscreen
                    e.preventDefault();
                    if (G.toggleBrowserFullscreen) G.toggleBrowserFullscreen();
                    return;
                }
                if (code === 80) { // P -> Picture-in-Picture
                    e.preventDefault();
                    if (G.togglePictureInPicture) G.togglePictureInPicture();
                    return;
                }
                if (code === 77) { // M -> Mute toggle (Web Desktop only)
                    e.preventDefault();
                    var vMute = document.getElementById('html5-fallback-video');
                    if (vMute) {
                        vMute.muted = !vMute.muted;
                        appState.showToast(vMute.muted ? '🔇 Silenciado' : '🔊 Sonido activado');
                    }
                    return;
                }
            }

            if (code === 8 || code === 27 || code === 461 || code === 10009) {
                e.preventDefault();
                var outcome = navController.handleBack(Date.now(), {
                    onCancelNextEpisode: function () { appState.cancelNextEpisodePrompt(); },
                    onExitFullscreenLive: function () {
                        if (appState.state.activeLiveChannel) {
                            G.FocusManager.requestFocusKey('live:ch:' + appState.state.activeLiveChannel.streamId);
                        }
                        setTimeout(syncDisplayRect, 80);
                    },
                    onExitVodPlayer: function () {
                        appState.saveCurrentVodProgress();
                        playerController.stop();
                    }
                });
                if (outcome === G.BackOutcome.ConfirmExitToast) {
                    appState.showToast('Pulsa ATRÁS de nuevo para salir de GallazosTV');
                } else if (outcome === G.BackOutcome.ExitApp) {
                    try {
                        if (typeof global.Hisense_exit === 'function') global.Hisense_exit();
                        else if (typeof global.close === 'function') global.close();
                    } catch (err) {}
                }
                return;
            }

            if (code === 415 || code === 19 || code === 179 || code === 10252) {
                e.preventDefault();
                if (navController.playerActive && navController.playbackMode === G.PlaybackMode.VOD_FULLSCREEN) {
                    playerController.togglePlayPause();
                }
                return;
            }

            if (code === 427 || code === 33) {
                e.preventDefault();
                if (navController.currentSection === G.MainSection.LIVE ||
                    (navController.playerActive && navController.playbackMode !== G.PlaybackMode.VOD_FULLSCREEN)) {
                    appState.zapLiveChannel(1);
                }
                return;
            }

            if (code === 428 || code === 34) {
                e.preventDefault();
                if (navController.currentSection === G.MainSection.LIVE ||
                    (navController.playerActive && navController.playbackMode !== G.PlaybackMode.VOD_FULLSCREEN)) {
                    appState.zapLiveChannel(-1);
                }
                return;
            }

            if (code === 413) {
                e.preventDefault();
                if (navController.playerActive) {
                    appState.saveCurrentVodProgress();
                    playerController.stop();
                    navController.exitPlayer();
                }
                return;
            }

            var isFullscreen = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
            if (isFullscreen) resetAutoHideTimer();

            if (code === 412 || code === 417) {
                e.preventDefault();
                if (isFullscreen && navController.playbackMode === G.PlaybackMode.VOD_FULLSCREEN) {
                    if (navController.playerOverlay === G.PlayerOverlayState.None) {
                        G.FocusManager.requestFocusKey('player:seek');
                        navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                    }
                    playerController.seekBy(code === 412 ? -10000 : 10000);
                }
                return;
            }

            if (isFullscreen && navController.playerOverlay === G.PlayerOverlayState.None &&
                (code === 37 || code === 38 || code === 39 || code === 40 || code === 13)) {
                e.preventDefault();
                var isVodFs = navController.playbackMode === G.PlaybackMode.VOD_FULLSCREEN;
                if (isVodFs && (code === 37 || code === 39)) {
                    G.FocusManager.requestFocusKey('player:seek');
                    navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                    playerController.seekBy(code === 37 ? -10000 : 10000);
                } else {
                    navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                }
                return;
            }

            var sportsModalKey = (!isFullscreen && (navController.activeScreen.type === 'Sports' || navController.activeScreen.type === 'Home') && navController.sportsPicker)
                ? document.getElementById('sports-picker-modal')
                : null;
            var scope = isFullscreen ? overlayEl : (sportsModalKey ? sportsModalKey : (navController.focusInSidebar ? sidebarEl : contentEl));

            if (code === 37) {
                e.preventDefault();
                var movedL = G.FocusManager.moveDirectional('LEFT', scope);
                if (!movedL && !isFullscreen && !sportsModalKey && !navController.focusInSidebar) {
                    navController.moveFocusToSidebar();
                }
            }
            else if (code === 38) { e.preventDefault(); G.FocusManager.moveDirectional('UP', scope); }
            else if (code === 39) {
                e.preventDefault();
                if (!isFullscreen && !sportsModalKey && navController.focusInSidebar) {
                    var sbCur = G.FocusManager.getCurrent();
                    if (!sbCur || !sidebarEl.contains(sbCur)) {
                        var sbKey = 'sidebar:' + (navController.lastSidebarSection || navController.currentSection);
                        G.FocusManager.focusByKey(sbKey, sidebarEl, true);
                        sbCur = G.FocusManager.getCurrent();
                    }
                    if (sbCur && sbCur._dpad && typeof sbCur._dpad.RIGHT === 'function') {
                        sbCur._dpad.RIGHT(sbCur);
                    } else {
                        G.FocusManager.moveDirectional('RIGHT', scope);
                    }
                } else {
                    G.FocusManager.moveDirectional('RIGHT', scope);
                }
            }
            else if (code === 40) { e.preventDefault(); G.FocusManager.moveDirectional('DOWN', scope); }
            else if (code === 13) {
                e.preventDefault();
                if (cur && typeof cur.click === 'function') cur.click();
            }
        });

        renderAll();
        appState.init();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootstrap);
    } else {
        bootstrap();
    }
})(typeof window !== 'undefined' ? window : globalThis);
