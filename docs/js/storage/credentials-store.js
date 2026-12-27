(function (global) {
    'use strict';

    var PREFIX = 'gallazos_cred_';

    var CredentialsStore = {
        loadProvider: function () {
            var url = (localStorage.getItem(PREFIX + 'provider_url') || '').trim();
            var user = (localStorage.getItem(PREFIX + 'provider_user') || '').trim();
            var pass = localStorage.getItem(PREFIX + 'provider_pass') || '';
            return { serverUrl: url, username: user, password: pass };
        },

        saveProvider: function (config) {
            localStorage.setItem(PREFIX + 'provider_url', (config.serverUrl || '').trim().replace(/\/+$/, ''));
            localStorage.setItem(PREFIX + 'provider_user', (config.username || '').trim());
            localStorage.setItem(PREFIX + 'provider_pass', config.password || '');
        },

        clearProvider: function () {
            localStorage.removeItem(PREFIX + 'provider_url');
            localStorage.removeItem(PREFIX + 'provider_user');
            localStorage.removeItem(PREFIX + 'provider_pass');
        },

        loadOpenSubtitles: function () {
            var defaultApiKey = 'QpbPxlHQJFKwfq2VbhivNBR7ZMjRvtzE';
            var defaultUser = 'ivanic2806';
            var defaultPass = 'eduardos123';
            var savedKey = (localStorage.getItem(PREFIX + 'os_api_key') || '').trim();
            var savedUser = (localStorage.getItem(PREFIX + 'os_user') || '').trim();
            var savedPass = localStorage.getItem(PREFIX + 'os_pass');
            return {
                apiKey: savedKey || defaultApiKey,
                username: savedUser || defaultUser,
                password: (savedPass && savedPass.length > 0) ? savedPass : defaultPass
            };
        },

        saveOpenSubtitles: function (config) {
            localStorage.setItem(PREFIX + 'os_api_key', (config.apiKey || '').trim());
            localStorage.setItem(PREFIX + 'os_user', (config.username || '').trim());
            localStorage.setItem(PREFIX + 'os_pass', config.password || '');
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.CredentialsStore = CredentialsStore;
})(typeof window !== 'undefined' ? window : globalThis);
