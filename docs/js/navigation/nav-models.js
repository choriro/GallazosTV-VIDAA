(function (global) {
    'use strict';

    var MainSection = {
        HOME: 'HOME',
        LIVE: 'LIVE',
        SPORTS: 'SPORTS',
        MOVIES: 'MOVIES',
        SERIES: 'SERIES',
        SEARCH: 'SEARCH',
        FAVORITES: 'FAVORITES',
        DOWNLOADS: 'DOWNLOADS',
        SETTINGS: 'SETTINGS',
        ABOUT: 'ABOUT'
    };

    var PlaybackMode = {
        LIVE_PREVIEW: 'LIVE_PREVIEW',
        LIVE_FULLSCREEN: 'LIVE_FULLSCREEN',
        VOD_FULLSCREEN: 'VOD_FULLSCREEN'
    };

    var PlayerOverlayState = {
        None: 'None',
        ControlsVisible: 'ControlsVisible',
        AudioTrackMenu: 'AudioTrackMenu',
        SubtitleTrackMenu: 'SubtitleTrackMenu',
        OnlineSubtitleSearch: 'OnlineSubtitleSearch',
        RecentChannelsMenu: 'RecentChannelsMenu',
        AspectMenu: 'AspectMenu',
        NextEpisodePrompt: 'NextEpisodePrompt'
    };

    var BackOutcome = {
        Handled: 'Handled',
        ConfirmExitToast: 'ConfirmExitToast',
        ExitApp: 'ExitApp'
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.MainSection = MainSection;
    global.Gallazos.PlaybackMode = PlaybackMode;
    global.Gallazos.PlayerOverlayState = PlayerOverlayState;
    global.Gallazos.BackOutcome = BackOutcome;
})(typeof window !== 'undefined' ? window : globalThis);
