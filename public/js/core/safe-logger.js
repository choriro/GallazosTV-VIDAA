(function (global) {
    'use strict';

    var STREAM_CRED_REGEX = /(\/(?:live|movie|series)\/)[^/\s]+\/[^/\s]+\//gi;
    var QUERY_CRED_REGEX = /(username|password)=([^&\s]+)/gi;

    var SafeLogger = {
        redact: function (message) {
            if (!message) return '';
            return String(message)
                .replace(STREAM_CRED_REGEX, '$1***/***/')
                .replace(QUERY_CRED_REGEX, '$1=***');
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.SafeLogger = SafeLogger;
})(typeof window !== 'undefined' ? window : globalThis);
