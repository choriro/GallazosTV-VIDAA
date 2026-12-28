(function (global) {
    'use strict';

    var ISO_LANG_NAMES = {
        'es-419': 'Español Latino', 'es-la': 'Español Latino', 'es-mx': 'Español Latino',
        'es-ar': 'Español Latino', 'es-co': 'Español Latino', 'es-cl': 'Español Latino',
        'es-es': 'Español (España)',
        es: 'Español', spa: 'Español', lat: 'Español Latino', esl: 'Español Latino',
        'en-us': 'Inglés', 'en-gb': 'Inglés (UK)',
        en: 'Inglés', eng: 'Inglés',
        'pt-br': 'Portugués (Brasil)', 'pt-pt': 'Portugués',
        pt: 'Portugués', por: 'Portugués', pob: 'Portugués (Brasil)',
        fr: 'Francés', fra: 'Francés', fre: 'Francés', 'fr-ca': 'Francés',
        de: 'Alemán', deu: 'Alemán', ger: 'Alemán',
        it: 'Italiano', ita: 'Italiano',
        ja: 'Japonés', jpn: 'Japonés',
        ko: 'Coreano', kor: 'Coreano',
        zh: 'Chino', zho: 'Chino', chi: 'Chino', 'zh-hans': 'Chino', 'zh-hant': 'Chino',
        ru: 'Ruso', rus: 'Ruso',
        ar: 'Árabe', ara: 'Árabe',
        hi: 'Hindi', hin: 'Hindi',
        ca: 'Catalán', cat: 'Catalán',
        eu: 'Euskera', eus: 'Euskera', baq: 'Euskera',
        gl: 'Gallego', glg: 'Gallego',
        nl: 'Neerlandés', nld: 'Neerlandés', dut: 'Neerlandés',
        pl: 'Polaco', pol: 'Polaco',
        tr: 'Turco', tur: 'Turco',
        sv: 'Sueco', swe: 'Sueco',
        no: 'Noruego', nor: 'Noruego', nb: 'Noruego', nob: 'Noruego',
        da: 'Danés', dan: 'Danés',
        fi: 'Finlandés', fin: 'Finlandés',
        el: 'Griego', ell: 'Griego', gre: 'Griego',
        he: 'Hebreo', heb: 'Hebreo',
        th: 'Tailandés', tha: 'Tailandés',
        vi: 'Vietnamita', vie: 'Vietnamita',
        id: 'Indonesio', ind: 'Indonesio',
        uk: 'Ucraniano', ukr: 'Ucraniano',
        cs: 'Checo', ces: 'Checo', cze: 'Checo',
        hu: 'Húngaro', hun: 'Húngaro',
        ro: 'Rumano', ron: 'Rumano', rum: 'Rumano',
        mul: 'Multi-idioma',
        und: '', unk: '', unknown: '', none: '', zxx: '', mis: ''
    };

    var INVALID_TOKENS = /^(und|unk|unknown|none|null|nil|n\/a|zxx|mis|-?\d+)$/i;

    function cleanString(val) {
        if (val === undefined || val === null) return '';
        var s = String(val).replace(/[\u0000-\u001F]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (!s || INVALID_TOKENS.test(s)) return '';
        return s;
    }

    function formatCodec(raw) {
        var s = cleanString(raw).toLowerCase();
        if (!s) return '';
        if (s.indexOf('eac3') !== -1 || s.indexOf('ec-3') !== -1 || s.indexOf('e-ac3') !== -1) return 'E-AC3';
        if (s.indexOf('ac3') !== -1 || s.indexOf('ac-3') !== -1) return 'AC3';
        if (s.indexOf('aac') !== -1 || s.indexOf('mp4a') !== -1) return 'AAC';
        if (s.indexOf('truehd') !== -1) return 'TrueHD';
        if (s.indexOf('dts') !== -1) return 'DTS';
        if (s.indexOf('opus') !== -1) return 'OPUS';
        if (s.indexOf('flac') !== -1) return 'FLAC';
        if (s.indexOf('mpeg/l3') !== -1 || s === 'mp3') return 'MP3';
        if (s.indexOf('subrip') !== -1 || s.indexOf('srt') !== -1 || s.indexOf('utf8') !== -1 || s.indexOf('tx3g') !== -1) return 'SRT';
        if (s.indexOf('ssa') !== -1 || s.indexOf('ass') !== -1) return 'ASS';
        if (s.indexOf('webvtt') !== -1 || s.indexOf('vtt') !== -1 || s.indexOf('wvtt') !== -1) return 'VTT';
        if (s.indexOf('ttml') !== -1 || s.indexOf('stpp') !== -1) return 'TTML';
        if (s.indexOf('pgs') !== -1) return 'PGS';
        if (s.indexOf('vobsub') !== -1 || s.indexOf('dvd_subtitle') !== -1) return 'VOBSUB';
        if (s.indexOf('dvb') !== -1) return 'DVB';
        if (s.indexOf('cea') !== -1 || s.indexOf('c608') !== -1) return 'CC';
        return '';
    }

    function isTextSubCodec(raw) {
        var c = formatCodec(raw);
        return !c || c === 'SRT' || c === 'ASS' || c === 'VTT' || c === 'TTML' || c === 'CC';
    }

    function formatChannels(ch) {
        var n = parseInt(ch, 10) || 0;
        if (n >= 8) return '7.1';
        if (n >= 6) return '5.1';
        if (n === 2) return '2.0';
        if (n === 1) return '1.0';
        if (n > 0) return n + 'ch';
        return '';
    }

    function buildTrackLabel(title, langName, codec, chLabel, isForced, fallbackPrefix, ordinal) {
        var cleanTitle = cleanString(title).replace(/[_]+/g, ' ').trim();
        var parts = [];
        if (cleanTitle) parts.push(cleanTitle);
        if (langName && (!cleanTitle || cleanTitle.toLowerCase().indexOf(langName.toLowerCase()) === -1)) {
            parts.push(langName);
        }
        if (parts.length === 0) {
            parts.push(fallbackPrefix + ' ' + ordinal);
        }
        if (codec && (!cleanTitle || cleanTitle.toLowerCase().indexOf(codec.toLowerCase()) === -1)) {
            parts.push(codec);
        }
        if (chLabel && (!cleanTitle || cleanTitle.indexOf(chLabel) === -1)) {
            parts.push(chLabel);
        }
        if (isForced && (!cleanTitle || !/forzad|forced/i.test(cleanTitle))) {
            parts.push('Forzado');
        }
        return parts.join(' · ');
    }

    function alignProbedSubtitles(probedSubs, avCount) {
        if (!Array.isArray(probedSubs) || probedSubs.length === 0) return [];
        if (probedSubs.length === avCount) return probedSubs;
        var textOnly = probedSubs.filter(function (s) { return isTextSubCodec(s.codec); });
        if (textOnly.length === avCount) return textOnly;
        return probedSubs;
    }

    var TrackInspector = {
        mapLangName: function (code) {
            var raw = cleanString(code);
            if (!raw) return '';
            var lower = raw.toLowerCase().replace(/_/g, '-');
            if (ISO_LANG_NAMES[lower] !== undefined) return ISO_LANG_NAMES[lower];
            var base = lower.split('-')[0] || '';
            if (ISO_LANG_NAMES[base] !== undefined) return ISO_LANG_NAMES[base];
            return raw.length <= 4 ? raw.toUpperCase() : raw;
        },

        formatCodec: formatCodec,
        isTextSubCodec: isTextSubCodec,

        extractFromAvPlay: function (totalTracks, currentAudioIdx, currentSubIdx, subtitlesDisabled, probedTracks) {
            var audioList = [];
            var subList = [];
            var rawAudio = [];
            var rawSubs = [];

            if (Array.isArray(totalTracks)) {
                for (var i = 0; i < totalTracks.length; i++) {
                    var t = totalTracks[i];
                    if (!t) continue;
                    var tType = String(t.type || '').toUpperCase();
                    if (tType === 'AUDIO') rawAudio.push(t);
                    else if (tType === 'TEXT' || tType === 'SUBTITLE') rawSubs.push(t);
                }
            }

            var probedAudio = (probedTracks && Array.isArray(probedTracks.audio)) ? probedTracks.audio : [];
            var probedSubs = alignProbedSubtitles(probedTracks && probedTracks.subtitles, rawSubs.length);

            for (var ai = 0; ai < rawAudio.length; ai++) {
                var at = rawAudio[ai];
                var aRawExtra = typeof at.extra_info === 'string' ? at.extra_info : '';
                var aExtra = {};
                try { aExtra = aRawExtra ? JSON.parse(aRawExtra) : (at.extra_info || {}); } catch (e) { aExtra = {}; }

                var pa = probedAudio[ai] || null;
                var aLangCode = cleanString(at.language || aExtra.track_lang || aExtra.track_language || aExtra.language || aExtra.lang || aExtra.Language || aExtra.Track_Lang);
                if (!aLangCode && aRawExtra) {
                    var alm = /(?:track_lang|track_language|language|lang)["']?\s*[:=]\s*["']?([a-zA-Z]{2,3}(?:[-_][a-zA-Z0-9]{2,4})?)/i.exec(aRawExtra);
                    if (alm) aLangCode = cleanString(alm[1]);
                }
                if (pa && pa.language && (!aLangCode || aLangCode.length <= 3)) {
                    // Prefer BCP-47 regional tag from container (e.g. es-419 Latino) or fill missing language
                    if (!aLangCode || pa.language.indexOf('-') !== -1) aLangCode = pa.language;
                }

                var aLangName = this.mapLangName(aLangCode);
                var aTitle = cleanString((pa && pa.name) || aExtra.title || aExtra.name || aExtra.track_title);
                var aCodec = formatCodec((pa && pa.codec) || aExtra.codec || aExtra.fourCC);
                var aChNum = parseInt(aExtra.channels, 10) || (pa && pa.channels) || 0;
                var aChLabel = formatChannels(aChNum);
                var aForced = !!(pa && pa.forced);

                var aLabel = buildTrackLabel(aTitle, aLangName, aCodec, aChLabel, aForced, 'Audio', ai + 1);
                audioList.push({
                    groupIndex: 0,
                    trackIndex: Number(at.index),
                    type: 'AUDIO',
                    label: aLabel,
                    languageCode: aLangCode,
                    codec: aCodec,
                    channelCount: aChNum,
                    isSelected: Number(at.index) === Number(currentAudioIdx),
                    isSupported: true,
                    isForced: aForced,
                    isExternal: false
                });
            }

            for (var si = 0; si < rawSubs.length; si++) {
                var st = rawSubs[si];
                var sRawExtra = typeof st.extra_info === 'string' ? st.extra_info : '';
                var sExtra = {};
                try { sExtra = sRawExtra ? JSON.parse(sRawExtra) : (st.extra_info || {}); } catch (e2) { sExtra = {}; }

                var ps = probedSubs[si] || null;
                var sLangCode = cleanString(st.language || sExtra.track_lang || sExtra.track_language || sExtra.subtitle_lang || sExtra.language || sExtra.lang || sExtra.Language || sExtra.Track_Lang);
                if (!sLangCode && sRawExtra) {
                    var slm = /(?:track_lang|track_language|subtitle_lang|language|lang)["']?\s*[:=]\s*["']?([a-zA-Z]{2,3}(?:[-_][a-zA-Z0-9]{2,4})?)/i.exec(sRawExtra);
                    if (slm) sLangCode = cleanString(slm[1]);
                }
                if (ps && ps.language && (!sLangCode || sLangCode.length <= 3)) {
                    if (!sLangCode || ps.language.indexOf('-') !== -1) sLangCode = ps.language;
                }

                var sLangName = this.mapLangName(sLangCode);
                // NEVER read sExtra.subtitle_type here: in Samsung AVPlay subtitle_type is numeric "0"/"1"/"-1"!
                var sTitle = cleanString((ps && ps.name) || sExtra.title || sExtra.name || sExtra.track_title);
                var sCodec = formatCodec((ps && ps.codec) || sExtra.fourCC || sExtra.codec);
                var sForced = !!(ps && ps.forced) || /forzad|forced/i.test(sTitle);
                var sIsBitmap = !!(sExtra && sExtra.isMkvProbed) && !isTextSubCodec((ps && ps.codec) || sCodec);

                var sLabel = buildTrackLabel(sTitle, sLangName, sCodec, '', sForced, 'Subtítulo', si + 1);
                if (sIsBitmap) {
                    sLabel += ' (Imagen · usar OpenSubtitles)';
                }
                subList.push({
                    groupIndex: 0,
                    trackIndex: Number(st.index),
                    type: 'SUBTITLE',
                    label: sLabel,
                    languageCode: sLangCode,
                    codec: sCodec,
                    channelCount: 0,
                    isSelected: !subtitlesDisabled && (Number(st.index) === Number(currentSubIdx)),
                    isSupported: !sIsBitmap,
                    isForced: sForced,
                    isExternal: false
                });
            }

            return { audioTracks: audioList, subtitleTracks: subList };
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.TrackInspector = TrackInspector;
})(typeof window !== 'undefined' ? window : globalThis);
