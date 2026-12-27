(function (global) {
    'use strict';

    var MainSection = global.Gallazos.MainSection;
    var PlaybackMode = global.Gallazos.PlaybackMode;
    var PlayerOverlayState = global.Gallazos.PlayerOverlayState;
    var BackOutcome = global.Gallazos.BackOutcome;

    function createNavController() {
        var ctrl = {
            currentSection: MainSection.HOME,
            activeScreen: { type: 'Home' },
            focusInSidebar: true,
            lastSidebarSection: MainSection.HOME,
            sidebarEntryTick: 1,
            contentEntryTick: 0,
            restoreDeepZoneOnNextEntry: false,
            playerActive: false,
            playbackMode: PlaybackMode.LIVE_PREVIEW,
            playerOverlay: PlayerOverlayState.None,

            moviesContext: {
                categoryId: 'all',
                sortSpec: { field: 'ADDED', descending: true },
                focusedItemIndex: 0,
                focusedItemId: '',
                scrollIndex: 0,
                lastZone1Key: 'cat:all',
                lastActiveZone: 1
            },
            seriesCatalogContext: {
                categoryId: 'all',
                sortSpec: { field: 'ADDED', descending: true },
                focusedItemIndex: 0,
                focusedItemId: '',
                scrollIndex: 0,
                lastZone1Key: 'cat:all',
                lastActiveZone: 1
            },
            seriesDetailContext: null,
            homeContext: {
                scrollIndex: 0,
                heroSlideIndex: 0,
                focusedRowKey: '',
                focusedCardIndex: 0,
                lastTargetKey: 'hero:open'
            },
            searchContext: {
                query: '',
                focusedRowIndex: 0,
                lastTargetKey: 'input'
            },
            sportsContext: {
                selectedFilter: 'EN VIVO',
                lastTargetKey: 'sports:cat:EN VIVO',
                scrollIndex: 0,
                lastFocusedFilter: 'EN VIVO',
                lastFocusedEventId: '',
                lastActiveZone: 1
            },
            sportsPicker: null,
            _closeSportsPicker: null,
            liveContext: {
                activeCategoryId: 'all',
                searchQuery: '',
                selectedChannelId: '',
                focusedChannelIndex: 0,
                lastFocusedCategoryId: 'all',
                lastZone2Target: 'channels',
                lastFocusedChannelId: '',
                lastActiveZone: 1
            },
            lastFavoritesKey: '',
            lastSettingsKey: 'url',
            lastMovieDetailKey: 'btn:play',
            _lastRootBackAtMs: null,
            _listeners: [],

            subscribe: function (fn) {
                this._listeners.push(fn);
            },

            _notify: function (focusOnly) {
                for (var i = 0; i < this._listeners.length; i++) {
                    this._listeners[i](this, !!focusOnly);
                }
            },

            selectSection: function (section, moveFocusToContent) {
                if (moveFocusToContent === undefined) moveFocusToContent = true;
                var changing = this.currentSection !== section;
                if (changing && section === MainSection.HOME) {
                    this.homeContext.scrollIndex = 0;
                    this.homeContext.lastTargetKey = 'hero:open';
                }
                this.currentSection = section;
                this.lastSidebarSection = section;
                var screenMap = {
                    HOME: { type: 'Home' },
                    LIVE: { type: 'Live' },
                    SPORTS: { type: 'Sports' },
                    MOVIES: { type: 'Movies' },
                    SERIES: { type: 'Series' },
                    SEARCH: { type: 'Search' },
                    FAVORITES: { type: 'Favorites' },
                    DOWNLOADS: { type: 'Downloads' },
                    SETTINGS: { type: 'Settings' },
                    ABOUT: { type: 'About' }
                };
                if (changing && section !== MainSection.SPORTS) {
                    this.sportsPicker = null;
                }
                this.activeScreen = screenMap[section] || { type: 'Home' };
                this.focusInSidebar = !moveFocusToContent;
                if (moveFocusToContent) {
                    this.contentEntryTick++;
                } else {
                    this.sidebarEntryTick++;
                }
                this._notify();
            },

            openMovieDetail: function (movieId, origin) {
                origin = origin || this.currentSection;
                this.currentSection = MainSection.MOVIES;
                this.lastMovieDetailKey = 'btn:play';
                this.activeScreen = { type: 'MovieDetail', movieId: movieId, origin: origin };
                this.focusInSidebar = false;
                this.contentEntryTick++;
                this._notify();
            },

            openSeriesDetail: function (seriesId, origin, seasonNumber, episodeId) {
                origin = origin || this.currentSection;
                seasonNumber = seasonNumber || 1;
                episodeId = episodeId || '';
                this.currentSection = MainSection.SERIES;
                this.seriesDetailContext = {
                    seriesId: seriesId,
                    originSection: origin,
                    selectedSeasonNumber: seasonNumber,
                    focusedEpisodeId: episodeId,
                    lastTargetKey: episodeId ? ('ep:' + seasonNumber + ':' + episodeId) : 'btn:play'
                };
                this.activeScreen = { type: 'SeriesDetail', seriesId: seriesId, origin: origin };
                this.focusInSidebar = false;
                this.contentEntryTick++;
                this._notify();
            },

            enterPlayer: function (mode) {
                this.playerActive = true;
                this.playbackMode = mode;
                this.playerOverlay = (mode === PlaybackMode.LIVE_PREVIEW)
                    ? PlayerOverlayState.None
                    : PlayerOverlayState.ControlsVisible;
                this._notify();
            },

            setPlaybackMode: function (mode) {
                this.playbackMode = mode;
                if (mode === PlaybackMode.LIVE_PREVIEW) {
                    this.playerOverlay = PlayerOverlayState.None;
                }
                this._notify();
            },

            exitPlayer: function () {
                this.playerActive = false;
                this.playbackMode = PlaybackMode.LIVE_PREVIEW;
                this.playerOverlay = PlayerOverlayState.None;
                this._notify();
            },

            setPlayerOverlay: function (overlay) {
                this.playerOverlay = overlay;
                this._notify();
            },

            onSidebarItemFocused: function (section) {
                this.lastSidebarSection = section;
                this.focusInSidebar = true;
            },

            onContentItemFocused: function () {
                this.focusInSidebar = false;
            },

            moveFocusToSidebar: function () {
                this.lastSidebarSection = this.currentSection;
                this.focusInSidebar = true;
                this.sidebarEntryTick++;
                this._notify(true);
            },

            exitFullscreenPlayer: function (onExitFullscreenLive, onExitVodPlayer) {
                if (this.playbackMode === PlaybackMode.LIVE_FULLSCREEN && this.activeScreen.type === 'Live') {
                    this.playbackMode = PlaybackMode.LIVE_PREVIEW;
                    this.playerOverlay = PlayerOverlayState.None;
                    this.liveContext.lastActiveZone = 2;
                    this.restoreDeepZoneOnNextEntry = true;
                    this.focusInSidebar = false;
                    this.contentEntryTick++;
                    if (onExitFullscreenLive) onExitFullscreenLive();
                } else {
                    this.playerActive = false;
                    this.playbackMode = PlaybackMode.LIVE_PREVIEW;
                    this.playerOverlay = PlayerOverlayState.None;
                    if (this.activeScreen.type === 'Sports' || this.activeScreen.type === 'Home') {
                        if (this.activeScreen.type === 'Sports') {
                            this.sportsContext.lastActiveZone = 2;
                            this.restoreDeepZoneOnNextEntry = true;
                        }
                        if (this.sportsPicker && global.Gallazos && global.Gallazos.FocusManager) {
                            var targetPickerKey = global.Gallazos.getSportsPickerFocusKey
                                ? global.Gallazos.getSportsPickerFocusKey(this.sportsPicker)
                                : 'picker:close';
                            global.Gallazos.FocusManager.requestFocusKey(targetPickerKey);
                        }
                    }
                    this.focusInSidebar = false;
                    this.contentEntryTick++;
                    if (onExitVodPlayer) onExitVodPlayer();
                }
                this._notify();
            },

            moveFocusToContent: function () {
                this.focusInSidebar = false;
                this.contentEntryTick++;
                this._notify(true);
            },

            consumeDeepZoneRestore: function () {
                var v = this.restoreDeepZoneOnNextEntry;
                this.restoreDeepZoneOnNextEntry = false;
                return v;
            },

            handleBack: function (nowMs, callbacks) {
                nowMs = typeof nowMs === 'number' ? nowMs : Date.now();
                callbacks = callbacks || {};

                if (this.playerActive && this.playbackMode !== PlaybackMode.LIVE_PREVIEW) {
                    if (
                        this.playerOverlay === PlayerOverlayState.AudioTrackMenu ||
                        this.playerOverlay === PlayerOverlayState.SubtitleTrackMenu ||
                        this.playerOverlay === PlayerOverlayState.OnlineSubtitleSearch ||
                        this.playerOverlay === PlayerOverlayState.RecentChannelsMenu ||
                        this.playerOverlay === PlayerOverlayState.AspectMenu
                    ) {
                        this.playerOverlay = PlayerOverlayState.ControlsVisible;
                        this._notify();
                        return BackOutcome.Handled;
                    }
                    if (this.playerOverlay === PlayerOverlayState.NextEpisodePrompt) {
                        if (callbacks.onCancelNextEpisode) callbacks.onCancelNextEpisode();
                        this.playerOverlay = PlayerOverlayState.ControlsVisible;
                        this._notify();
                        return BackOutcome.Handled;
                    }
                    if (this.playerOverlay === PlayerOverlayState.ControlsVisible) {
                        this.playerOverlay = PlayerOverlayState.None;
                        this._notify();
                        return BackOutcome.Handled;
                    }
                    if (this.playerOverlay === PlayerOverlayState.None) {
                        this.exitFullscreenPlayer(callbacks.onExitFullscreenLive, callbacks.onExitVodPlayer);
                        return BackOutcome.Handled;
                    }
                }

                // Intercept Back inside Sports Channel Picker Modal cleanly without leaking
                if ((this.activeScreen.type === 'Sports' || this.activeScreen.type === 'Home') && this.sportsPicker && !this.playerActive) {
                    if (typeof this._closeSportsPicker === 'function') {
                        this._closeSportsPicker();
                    } else {
                        var evId = this.sportsPicker.event ? this.sportsPicker.event.id : this.sportsContext.lastFocusedEventId;
                        this.sportsPicker = null;
                        this.sportsContext.lastActiveZone = 2;
                        if (evId && global.Gallazos && global.Gallazos.FocusManager) {
                            global.Gallazos.FocusManager.requestFocusKey('sports:ev:' + evId);
                        }
                        this._notify();
                    }
                    return BackOutcome.Handled;
                }

                if (this.activeScreen.type === 'MovieDetail') {
                    var mOrigin = this.activeScreen.origin;
                    if (mOrigin === MainSection.MOVIES) {
                        this.moviesContext.lastActiveZone = 2;
                    }
                    this.restoreDeepZoneOnNextEntry = true;
                    if (this.lastOriginFocusKey && global.Gallazos && global.Gallazos.FocusManager) {
                        global.Gallazos.FocusManager.requestFocusKey(this.lastOriginFocusKey);
                    }
                    this.selectSection(mOrigin, true);
                    return BackOutcome.Handled;
                }

                if (this.activeScreen.type === 'SeriesDetail') {
                    var sOrigin = this.activeScreen.origin;
                    if (sOrigin === MainSection.SERIES) {
                        this.seriesCatalogContext.lastActiveZone = 2;
                    }
                    this.restoreDeepZoneOnNextEntry = true;
                    if (this.lastOriginFocusKey && global.Gallazos && global.Gallazos.FocusManager) {
                        global.Gallazos.FocusManager.requestFocusKey(this.lastOriginFocusKey);
                    }
                    this.selectSection(sOrigin, true);
                    return BackOutcome.Handled;
                }

                if (!this.focusInSidebar) {
                    if (this.activeScreen.type === 'Live' && this.liveContext.lastActiveZone === 2) {
                        this.liveContext.lastActiveZone = 1;
                        this.restoreDeepZoneOnNextEntry = false;
                        if (global.Gallazos && global.Gallazos.FocusManager) {
                            global.Gallazos.FocusManager.requestFocusKey('live:cat:' + (this.liveContext.activeCategoryId || 'all'));
                        }
                        this.contentEntryTick++;
                        this._notify();
                        return BackOutcome.Handled;
                    }
                    if (this.activeScreen.type === 'Sports' && this.sportsContext.lastActiveZone === 2) {
                        this.sportsContext.lastActiveZone = 1;
                        this.restoreDeepZoneOnNextEntry = false;
                        if (global.Gallazos && global.Gallazos.FocusManager) {
                            global.Gallazos.FocusManager.requestFocusKey('sports:cat:' + (this.sportsContext.selectedFilter || 'EN VIVO'));
                        }
                        this.contentEntryTick++;
                        this._notify();
                        return BackOutcome.Handled;
                    }
                    if (this.activeScreen.type === 'Movies' && this.moviesContext.lastActiveZone === 2) {
                        this.moviesContext.lastActiveZone = 1;
                        this.restoreDeepZoneOnNextEntry = false;
                        if (global.Gallazos && global.Gallazos.FocusManager) {
                            global.Gallazos.FocusManager.requestFocusKey('cat:' + (this.moviesContext.categoryId || 'all'));
                        }
                        this.contentEntryTick++;
                        this._notify();
                        return BackOutcome.Handled;
                    }
                    if (this.activeScreen.type === 'Series' && this.seriesCatalogContext.lastActiveZone === 2) {
                        this.seriesCatalogContext.lastActiveZone = 1;
                        this.restoreDeepZoneOnNextEntry = false;
                        if (global.Gallazos && global.Gallazos.FocusManager) {
                            global.Gallazos.FocusManager.requestFocusKey('cat:' + (this.seriesCatalogContext.categoryId || 'all'));
                        }
                        this.contentEntryTick++;
                        this._notify();
                        return BackOutcome.Handled;
                    }
                    this.moveFocusToSidebar();
                    return BackOutcome.Handled;
                }

                if (this.currentSection !== MainSection.HOME) {
                    this.selectSection(MainSection.HOME, false);
                    return BackOutcome.Handled;
                }

                var prevBackMs = this._lastRootBackAtMs;
                if (prevBackMs !== null && (nowMs - prevBackMs) >= 0 && (nowMs - prevBackMs) < 2200) {
                    this._lastRootBackAtMs = null;
                    return BackOutcome.ExitApp;
                } else {
                    this._lastRootBackAtMs = nowMs;
                    return BackOutcome.ConfirmExitToast;
                }
            }
        };
        return ctrl;
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.createNavController = createNavController;
})(typeof window !== 'undefined' ? window : globalThis);
