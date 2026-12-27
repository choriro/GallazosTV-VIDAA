(function (global) {
    'use strict';

    var TitleNormalizer = global.Gallazos.TitleNormalizer;
    var HttpClient = global.Gallazos.HttpClient;

    var ESPN_HOSTS = [
        'https://site.web.api.espn.com',
        'https://site.api.espn.com'
    ];
    var ESPN_MAX_CONCURRENT = 4;
    var GUIDE_MAX_CONCURRENT = 2;
    var GUIDE_MAX_BYTES = 850000;
    var GUIDE_TTL_MS = 25 * 60 * 1000;
    var guideCache = {};

    // Official PNG overrides where MLB midfield CDN only serves a generic baseball icon
    var MLB_TEAM_LOGO_OVERRIDES = {
        '6303': 'https://r2.thesportsdb.com/images/media/team/badge/au7syy1740582371.png', // Conspiradores de Querétaro
        '5567': 'https://r2.thesportsdb.com/images/media/team/badge/cgnj091740582388.png'  // El Águila de Veracruz
    };

    // Fallback lookup by normalized team name (all 10 LMP + 20 LMB teams)
    var MEXICAN_BASEBALL_LOGO_BY_KEYWORD = [
        // LMP (10)
        ['tomateros', 'https://midfield.mlbstatic.com/v1/team/678/spots/128'],
        ['culiacan', 'https://midfield.mlbstatic.com/v1/team/678/spots/128'],
        ['naranjeros', 'https://midfield.mlbstatic.com/v1/team/677/spots/128'],
        ['hermosillo', 'https://midfield.mlbstatic.com/v1/team/677/spots/128'],
        ['venados', 'https://midfield.mlbstatic.com/v1/team/679/spots/128'],
        ['mazatlan', 'https://midfield.mlbstatic.com/v1/team/679/spots/128'],
        ['yaquis', 'https://midfield.mlbstatic.com/v1/team/680/spots/128'],
        ['obregon', 'https://midfield.mlbstatic.com/v1/team/680/spots/128'],
        ['aguilas de mexicali', 'https://midfield.mlbstatic.com/v1/team/673/spots/128'],
        ['mexicali', 'https://midfield.mlbstatic.com/v1/team/673/spots/128'],
        ['caneros', 'https://midfield.mlbstatic.com/v1/team/675/spots/128'],
        ['mochis', 'https://midfield.mlbstatic.com/v1/team/675/spots/128'],
        ['mayos', 'https://midfield.mlbstatic.com/v1/team/676/spots/128'],
        ['navojoa', 'https://midfield.mlbstatic.com/v1/team/676/spots/128'],
        ['guasave', 'https://midfield.mlbstatic.com/v1/team/5482/spots/128'],
        ['jaguares', 'https://midfield.mlbstatic.com/v1/team/6483/spots/128'],
        ['nayarit', 'https://midfield.mlbstatic.com/v1/team/6483/spots/128'],
        ['charros', 'https://midfield.mlbstatic.com/v1/team/674/spots/128'],
        ['jalisco', 'https://midfield.mlbstatic.com/v1/team/674/spots/128'],
        // LMB (20)
        ['diablos', 'https://midfield.mlbstatic.com/v1/team/532/spots/128'],
        ['sultanes', 'https://midfield.mlbstatic.com/v1/team/562/spots/128'],
        ['toros', 'https://midfield.mlbstatic.com/v1/team/5010/spots/128'],
        ['acereros', 'https://midfield.mlbstatic.com/v1/team/560/spots/128'],
        ['saraperos', 'https://midfield.mlbstatic.com/v1/team/502/spots/128'],
        ['tecos', 'https://midfield.mlbstatic.com/v1/team/536/spots/128'],
        ['dos laredos', 'https://midfield.mlbstatic.com/v1/team/536/spots/128'],
        ['union laguna', 'https://midfield.mlbstatic.com/v1/team/447/spots/128'],
        ['rieleros', 'https://midfield.mlbstatic.com/v1/team/528/spots/128'],
        ['dorados', 'https://midfield.mlbstatic.com/v1/team/575/spots/128'],
        ['caliente', 'https://midfield.mlbstatic.com/v1/team/4444/spots/128'],
        ['durango', 'https://midfield.mlbstatic.com/v1/team/4444/spots/128'],
        ['pericos', 'https://midfield.mlbstatic.com/v1/team/520/spots/128'],
        ['leones', 'https://midfield.mlbstatic.com/v1/team/496/spots/128'],
        ['yucatan', 'https://midfield.mlbstatic.com/v1/team/496/spots/128'],
        ['guerreros', 'https://midfield.mlbstatic.com/v1/team/579/spots/128'],
        ['oaxaca', 'https://midfield.mlbstatic.com/v1/team/579/spots/128'],
        ['olmecas', 'https://midfield.mlbstatic.com/v1/team/442/spots/128'],
        ['tabasco', 'https://midfield.mlbstatic.com/v1/team/442/spots/128'],
        ['piratas', 'https://midfield.mlbstatic.com/v1/team/523/spots/128'],
        ['campeche', 'https://midfield.mlbstatic.com/v1/team/523/spots/128'],
        ['tigres', 'https://midfield.mlbstatic.com/v1/team/569/spots/128'],
        ['quintana roo', 'https://midfield.mlbstatic.com/v1/team/569/spots/128'],
        ['bravos', 'https://midfield.mlbstatic.com/v1/team/434/spots/128'],
        ['conspiradores', 'https://r2.thesportsdb.com/images/media/team/badge/au7syy1740582371.png'],
        ['queretaro', 'https://r2.thesportsdb.com/images/media/team/badge/au7syy1740582371.png'],
        ['aguila de veracruz', 'https://r2.thesportsdb.com/images/media/team/badge/cgnj091740582388.png'],
        ['el aguila', 'https://r2.thesportsdb.com/images/media/team/badge/cgnj091740582388.png'],
        ['veracruz', 'https://r2.thesportsdb.com/images/media/team/badge/cgnj091740582388.png']
    ];

    function resolveMlbStatsTeamLogo(teamId, teamName) {
        var idNum = parseInt(teamId, 10);
        if (!isNaN(idNum) && idNum > 0) {
            var idKey = String(idNum);
            if (MLB_TEAM_LOGO_OVERRIDES[idKey]) return MLB_TEAM_LOGO_OVERRIDES[idKey];
            return 'https://midfield.mlbstatic.com/v1/team/' + idKey + '/spots/128';
        }
        var norm = TitleNormalizer.normalizeSearch(teamName || '');
        if (norm) {
            for (var i = 0; i < MEXICAN_BASEBALL_LOGO_BY_KEYWORD.length; i++) {
                if (norm.indexOf(MEXICAN_BASEBALL_LOGO_BY_KEYWORD[i][0]) !== -1) {
                    return MEXICAN_BASEBALL_LOGO_BY_KEYWORD[i][1];
                }
            }
        }
        return '';
    }

    var ESPN_FEEDS = [
        { sportPath: 'soccer', leagueCode: 'eng.1', leagueName: 'Premier League', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'eng.fa', leagueName: 'FA Cup', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'eng.league_cup', leagueName: 'Carabao Cup', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'esp.1', leagueName: 'LaLiga', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'esp.copa_del_rey', leagueName: 'Copa del Rey', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'uefa.champions', leagueName: 'Champions League', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'uefa.europa', leagueName: 'Europa League', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'mex.1', leagueName: 'Liga MX', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'ita.1', leagueName: 'Serie A', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'ita.coppa_italia', leagueName: 'Coppa Italia', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'por.1', leagueName: 'Primeira Liga', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'gre.1', leagueName: 'Superliga Griega', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'football', leagueCode: 'nfl', leagueName: 'NFL', sportGroup: 'NFL', supportsDateParam: true },
        { sportPath: 'basketball', leagueCode: 'nba', leagueName: 'NBA', sportGroup: 'NBA', supportsDateParam: true },
        { sportPath: 'baseball', leagueCode: 'mlb', leagueName: 'MLB', sportGroup: 'BÉISBOL', supportsDateParam: true },
        { sportPath: 'hockey', leagueCode: 'nhl', leagueName: 'NHL', sportGroup: 'NHL', supportsDateParam: true },
        { sportPath: 'mma', leagueCode: 'ufc', leagueName: 'UFC / MMA', sportGroup: 'UFC', supportsDateParam: false },
        { sportPath: 'racing', leagueCode: 'f1', leagueName: 'Fórmula 1', sportGroup: 'F1', supportsDateParam: false },
        { sportPath: 'football', leagueCode: 'college-football', leagueName: 'NCAA Football', sportGroup: 'NCAA', supportsDateParam: true },
        { sportPath: 'basketball', leagueCode: 'mens-college-basketball', leagueName: 'NCAA Basketball', sportGroup: 'NCAA', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'ger.1', leagueName: 'Bundesliga', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'fra.1', leagueName: 'Ligue 1', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'usa.1', leagueName: 'MLS', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'concacaf.champions', leagueName: 'Concachampions', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'conmebol.libertadores', leagueName: 'Libertadores', sportGroup: 'FÚTBOL', supportsDateParam: true },
        // Special international tournaments (auto-appear only when in season; empty JSON otherwise)
        { sportPath: 'soccer', leagueCode: 'fifa.world', leagueName: 'Mundial FIFA', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'conmebol.america', leagueName: 'Copa América', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'concacaf.gold', leagueName: 'Copa Oro', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'uefa.euro', leagueName: 'Eurocopa', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'fifa.cwc', leagueName: 'Mundial de Clubes', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'concacaf.nations.league', leagueName: 'Concacaf Nations League', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'concacaf.leagues.cup', leagueName: 'Leagues Cup', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'uefa.nations', leagueName: 'UEFA Nations League', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'fifa.worldq.concacaf', leagueName: 'Eliminatorias Concacaf', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'fifa.worldq.conmebol', leagueName: 'Eliminatorias Conmebol', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'fifa.worldq.uefa', leagueName: 'Eliminatorias UEFA', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'soccer', leagueCode: 'fifa.friendly', leagueName: 'Amistosos Internacionales', sportGroup: 'FÚTBOL', supportsDateParam: true },
        { sportPath: 'tennis', leagueCode: 'atp', leagueName: 'ATP Tenis', sportGroup: 'TENIS', supportsDateParam: false },
        { sportPath: 'tennis', leagueCode: 'wta', leagueName: 'WTA Tenis', sportGroup: 'TENIS', supportsDateParam: false },
        { sportPath: 'rugby', leagueCode: '267979', leagueName: 'Rugby', sportGroup: 'RUGBY', supportsDateParam: false }
    ];

    var GUIDE_STOP_WORDS = {
        fc: 1, cf: 1, cd: 1, sc: 1, ac: 1, de: 1, la: 1, el: 1, los: 1, las: 1, del: 1,
        san: 1, santa: 1, club: 1, real: 1, atletico: 1, sporting: 1, united: 1, city: 1,
        inter: 1, olympique: 1, 'new': 1, york: 1, angeles: 1, golden: 1, state: 1,
        tampa: 1, bay: 1, green: 1, kansas: 1, st: 1, the: 1, and: 1, 'for': 1, pro: 1
    };

    var DROP_STREAMING_APPS = [
        'youtube', 'netflix', 'disney+', 'disney plus', 'sling tv', 'fanatiz',
        'nba league pass', 'nfl+', 'nhl.tv', 'hbo max', 'espn unlimited', 'espn select',
        'dazn app gratis', 'prime video', 'amazon prime', 'apple tv', 'fubo', 'tubi',
        'spursplay', 'evertontv', 'afcb', 'cfc+', 'safc', 'itvx'
    ];

    function pad2(n) {
        return n < 10 ? '0' + n : String(n);
    }

    function formatEspnDate(d) {
        return String(d.getFullYear()) + pad2(d.getMonth() + 1) + pad2(d.getDate());
    }

    function formatMlbDate(d) {
        return String(d.getFullYear()) + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }

    function parseIsoDate(raw) {
        if (!raw) return 0;
        var t = Date.parse(String(raw));
        return isNaN(t) ? 0 : t;
    }

    function str(obj, key) {
        if (!obj || obj[key] === undefined || obj[key] === null) return null;
        var v = String(obj[key]);
        return v === 'null' ? null : v;
    }

    // Simple ES5 concurrency semaphore (limit = 8)
    function createSemaphore(limit) {
        var active = 0;
        var queue = [];
        function next() {
            if (active >= limit || queue.length === 0) return;
            var job = queue.shift();
            active++;
            Promise.resolve().then(job.fn).then(
                function (val) { active--; next(); job.resolve(val); },
                function (err) { active--; next(); job.reject(err); }
            );
        }
        return {
            run: function (fn) {
                return new Promise(function (resolve, reject) {
                    queue.push({ fn: fn, resolve: resolve, reject: reject });
                    next();
                });
            }
        };
    }

    var espnSem = createSemaphore(ESPN_MAX_CONCURRENT);
    var guideSem = createSemaphore(GUIDE_MAX_CONCURRENT);

    function getJsonUrl(url) {
        return HttpClient.getJson(url, { 'Accept': 'application/json' }, true, 8000);
    }

    function getTextUrl(url) {
        return HttpClient.getText(url, {
            'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8'
        }, true, 12000, GUIDE_MAX_BYTES);
    }

    function getEspnJson(pathAndQuery) {
        var idx = 0;
        function tryNext() {
            if (idx >= ESPN_HOSTS.length) return Promise.resolve(null);
            var host = ESPN_HOSTS[idx++];
            return getJsonUrl(host + pathAndQuery).then(function (res) {
                return res || tryNext();
            }, function () {
                return tryNext();
            });
        }
        return tryNext();
    }

    function fetchEspnScoreboard(feed, dateYmd) {
        var dateSuffix = dateYmd ? ('&dates=' + dateYmd) : '';
        var path = '/apis/site/v2/sports/' + feed.sportPath + '/' + feed.leagueCode + '/scoreboard?lang=es&region=us' + dateSuffix;
        return getEspnJson(path).then(function (root) {
            var events = (root && Array.isArray(root.events)) ? root.events : [];
            var out = [];

            for (var ei = 0; ei < events.length; ei++) {
                var ev = events[ei];
                if (!ev) continue;
                var evId = str(ev, 'id');
                if (!evId) continue;
                var evName = str(ev, 'shortName') || str(ev, 'name') || feed.leagueName;
                var evDateMs = parseIsoDate(str(ev, 'date') || '');

                var rawComps = [];
                if (Array.isArray(ev.competitions)) {
                    for (var rc = 0; rc < ev.competitions.length; rc++) rawComps.push(ev.competitions[rc]);
                }
                if (rawComps.length === 0 && Array.isArray(ev.groupings)) {
                    for (var gi = 0; gi < ev.groupings.length; gi++) {
                        var grp = ev.groupings[gi];
                        if (grp && Array.isArray(grp.competitions)) {
                            var takeG = Math.min(8, grp.competitions.length);
                            for (var gci = 0; gci < takeG; gci++) rawComps.push(grp.competitions[gci]);
                        }
                    }
                }

                var compsToParse;
                if (feed.sportPath === 'racing') {
                    compsToParse = rawComps.slice(Math.max(0, rawComps.length - 4));
                } else if (feed.sportPath === 'mma') {
                    compsToParse = rawComps.slice(Math.max(0, rawComps.length - 5));
                } else if (feed.sportPath === 'tennis') {
                    compsToParse = rawComps.slice(0, 8);
                } else {
                    compsToParse = rawComps.slice(0, 1);
                }

                for (var cIdx = 0; cIdx < compsToParse.length; cIdx++) {
                    var comp = compsToParse[cIdx];
                    if (!comp) continue;
                    var compId = str(comp, 'id') || (evId + '_' + cIdx);
                    var cDateMs = parseIsoDate(str(comp, 'date') || '');
                    var startMs = cDateMs > 0 ? cDateMs : evDateMs;

                    var statusObj = comp.status || ev.status || null;
                    var statusType = (statusObj && statusObj.type) ? statusObj.type : null;
                    var state = (statusType && str(statusType, 'state')) || 'pre';
                    var detail = (statusType && (str(statusType, 'shortDetail') || str(statusType, 'detail'))) || '';

                    var broadcastNames = [];
                    var seenExact = {};
                    var seenNetBase = {};
                    if (Array.isArray(comp.geoBroadcasts)) {
                        for (var gbi = 0; gbi < comp.geoBroadcasts.length; gbi++) {
                            var gbObj = comp.geoBroadcasts[gbi];
                            if (!gbObj) continue;
                            var media = gbObj.media;
                            var shortName = (media && str(media, 'shortName')) ? str(media, 'shortName').trim() : '';
                            var reg = (str(gbObj, 'region') || '').trim().toUpperCase();
                            if (shortName) {
                                var tagged = reg ? (shortName + ' (' + reg + ')') : shortName;
                                if (!seenExact[tagged]) {
                                    seenExact[tagged] = true;
                                    broadcastNames.push(tagged);
                                }
                                seenNetBase[shortName.toLowerCase()] = true;
                            }
                        }
                    }
                    if (Array.isArray(comp.broadcasts)) {
                        for (var bi = 0; bi < comp.broadcasts.length; bi++) {
                            var bEl = comp.broadcasts[bi];
                            var bNames = (bEl && Array.isArray(bEl.names)) ? bEl.names : [];
                            for (var bni = 0; bni < bNames.length; bni++) {
                                var sn = bNames[bni] ? String(bNames[bni]).trim() : '';
                                if (sn && !seenNetBase[sn.toLowerCase()]) {
                                    var tUs = sn + ' (US)';
                                    if (!seenExact[tUs]) {
                                        seenExact[tUs] = true;
                                        broadcastNames.push(tUs);
                                    }
                                    seenNetBase[sn.toLowerCase()] = true;
                                }
                            }
                        }
                    }

                    if (feed.sportPath === 'racing') {
                        var sessionType = (comp.type && str(comp.type, 'text')) || 'Sesión';
                        out.push({
                            id: feed.leagueCode + '_' + compId,
                            sportGroup: feed.sportGroup,
                            leagueCode: feed.leagueCode,
                            leagueName: feed.leagueName,
                            homeTeam: evName,
                            awayTeam: sessionType,
                            homeLogo: '',
                            awayLogo: '',
                            homeScore: '',
                            awayScore: '',
                            startTimeMs: startMs,
                            statusState: state,
                            statusDetail: detail,
                            broadcasts: broadcastNames.length > 0 ? broadcastNames : ['FOX Sports', 'ESPN']
                        });
                        continue;
                    }

                    var competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
                    if (competitors.length < 2) continue;
                    var homeObj = null;
                    var awayObj = null;
                    for (var ki = 0; ki < competitors.length; ki++) {
                        if (competitors[ki] && competitors[ki].homeAway === 'home' && !homeObj) homeObj = competitors[ki];
                        if (competitors[ki] && competitors[ki].homeAway === 'away' && !awayObj) awayObj = competitors[ki];
                    }
                    if (!homeObj) homeObj = competitors[0];
                    if (!awayObj) awayObj = competitors[1];

                    var homeTeamObj = homeObj.team || null;
                    var awayTeamObj = awayObj.team || null;
                    var homeAthleteObj = homeObj.athlete || null;
                    var awayAthleteObj = awayObj.athlete || null;

                    var homeName = (homeTeamObj && (str(homeTeamObj, 'shortDisplayName') || str(homeTeamObj, 'displayName'))) ||
                        (homeAthleteObj && (str(homeAthleteObj, 'shortName') || str(homeAthleteObj, 'displayName'))) || 'Local';
                    var awayName = (awayTeamObj && (str(awayTeamObj, 'shortDisplayName') || str(awayTeamObj, 'displayName'))) ||
                        (awayAthleteObj && (str(awayAthleteObj, 'shortName') || str(awayAthleteObj, 'displayName'))) || 'Visitante';

                    out.push({
                        id: feed.leagueCode + '_' + compId,
                        sportGroup: feed.sportGroup,
                        leagueCode: feed.leagueCode,
                        leagueName: feed.sportPath === 'tennis' ? (feed.leagueName + ' · ' + evName) : feed.leagueName,
                        homeTeam: homeName,
                        awayTeam: awayName,
                        homeLogo: (homeTeamObj && str(homeTeamObj, 'logo')) || '',
                        awayLogo: (awayTeamObj && str(awayTeamObj, 'logo')) || '',
                        homeScore: str(homeObj, 'score') || '',
                        awayScore: str(awayObj, 'score') || '',
                        startTimeMs: startMs,
                        statusState: state,
                        statusDetail: detail,
                        broadcasts: broadcastNames
                    });
                }
            }
            return out;
        });
    }

    function fetchMlbStatsMultiSchedule(sportId, startDate, endDate, classifiers) {
        var url = 'https://statsapi.mlb.com/api/v1/schedule?sportId=' + sportId +
            '&startDate=' + startDate + '&endDate=' + endDate + '&hydrate=linescore,team';
        return getJsonUrl(url).then(function (root) {
            var dates = (root && Array.isArray(root.dates)) ? root.dates : [];
            var out = [];

            for (var di = 0; di < dates.length; di++) {
                var games = (dates[di] && Array.isArray(dates[di].games)) ? dates[di].games : [];
                for (var gi = 0; gi < games.length; gi++) {
                    var g = games[gi];
                    if (!g || g.gamePk === undefined || g.gamePk === null) continue;
                    var teams = g.teams;
                    if (!teams || !teams.home || !teams.away || !teams.home.team || !teams.away.team) continue;
                    var homeTeamObj = teams.home.team;
                    var awayTeamObj = teams.away.team;

                    var homeLeagueName = ((homeTeamObj.league && homeTeamObj.league.name) ? String(homeTeamObj.league.name) : '').toLowerCase();
                    var awayLeagueName = ((awayTeamObj.league && awayTeamObj.league.name) ? String(awayTeamObj.league.name) : '').toLowerCase();
                    var seriesDesc = (str(g, 'seriesDescription') || '').toLowerCase();
                    var gameDesc = (str(g, 'description') || '').toLowerCase();
                    var combinedMeta = homeLeagueName + ' ' + awayLeagueName + ' ' + seriesDesc + ' ' + gameDesc;

                    var matched = null;
                    for (var ci = 0; ci < classifiers.length; ci++) {
                        var cls = classifiers[ci];
                        var kws = cls.keywords || [];
                        var hit = kws.length === 0;
                        for (var kwIdx = 0; !hit && kwIdx < kws.length; kwIdx++) {
                            if (combinedMeta.indexOf(kws[kwIdx]) !== -1) hit = true;
                        }
                        if (hit) {
                            matched = cls;
                            break;
                        }
                    }
                    if (!matched) continue;

                    var homeName = str(homeTeamObj, 'teamName') || str(homeTeamObj, 'name') || 'Local';
                    var awayName = str(awayTeamObj, 'teamName') || str(awayTeamObj, 'name') || 'Visitante';
                    var homeScore = str(teams.home, 'score') || '';
                    var awayScore = str(teams.away, 'score') || '';
                    var startMs = parseIsoDate(str(g, 'gameDate') || '');

                    var statusObj = g.status || {};
                    var abstractState = String(statusObj.abstractGameState || 'Preview').toLowerCase();
                    var detailedState = str(statusObj, 'detailedState') || '';
                    var state = 'pre';
                    if (abstractState.indexOf('live') !== -1) state = 'in';
                    else if (abstractState.indexOf('final') !== -1) state = 'post';

                    var linescore = g.linescore || {};
                    var inningState = str(linescore, 'inningState') || '';
                    var inningOrdinal = str(linescore, 'currentInningOrdinal') || '';
                    var detail = (state === 'in' && inningOrdinal) ? (inningState + ' ' + inningOrdinal).trim() : detailedState;

                    var homeLogoUrl = resolveMlbStatsTeamLogo(homeTeamObj.id, str(homeTeamObj, 'name') || homeName);
                    var awayLogoUrl = resolveMlbStatsTeamLogo(awayTeamObj.id, str(awayTeamObj, 'name') || awayName);

                    out.push({
                        id: matched.leagueCode + '_' + g.gamePk,
                        sportGroup: 'BÉISBOL',
                        leagueCode: matched.leagueCode,
                        leagueName: matched.leagueName,
                        homeTeam: homeName,
                        awayTeam: awayName,
                        homeLogo: homeLogoUrl,
                        awayLogo: awayLogoUrl,
                        homeScore: homeScore,
                        awayScore: awayScore,
                        startTimeMs: startMs,
                        statusState: state,
                        statusDetail: detail,
                        broadcasts: []
                    });
                }
            }
            return out;
        });
    }

    function decodeHtmlEntities(s) {
        var out = String(s || '')
            .replace(/&amp;/g, '&')
            .replace(/&nbsp;/g, ' ')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, '\'')
            .replace(/&apos;/g, '\'');
        out = out.replace(/&#(\d+);/g, function (_, numStr) {
            var code = parseInt(numStr, 10);
            if (!isNaN(code) && code >= 32 && code <= 65535) return String.fromCharCode(code);
            return ' ';
        });
        return out;
    }

    function cleanGuideChannelName(raw) {
        var s = String(raw || '')
            .replace(/\s*\([^)]*(?:ver en directo|ver gratis|watch it live|míralo en vivo|miralo en vivo|m\d+|o\d+|\d+\s*y\s*\d+|^\d+$)[^)]*\)/gi, '')
            .replace(/\s*\(\d+\)\s*/g, ' ')
            .replace(/:\s*VER PARTIDO.*$/i, '')
            .replace(/\s+/g, ' ')
            .trim();
        var low = s.toLowerCase();
        for (var i = 0; i < DROP_STREAMING_APPS.length; i++) {
            if (low.indexOf(DROP_STREAMING_APPS[i]) !== -1) return '';
        }
        if (s.length < 2) return '';
        return s;
    }

    var GUIDE_TEAM_ALIASES = {
        'aek': ['aek atenas', 'aek athens'],
        'athens': ['atenas'],
        'atenas': ['athens'],
        'olympiacos': ['olympiakos', 'olimpiacos'],
        'olympiakos': ['olympiacos', 'olimpiacos'],
        'munich': ['munchen'],
        'munchen': ['munich'],
        'athletic': ['bilbao'],
        'bilbao': ['athletic'],
        'tottenham': ['spurs'],
        'wolverhampton': ['wolves'],
        'guadalajara': ['chivas'],
        'chivas': ['guadalajara'],
        'pumas': ['unam'],
        'unam': ['pumas'],
        'tigres': ['uanl'],
        'uanl': ['tigres'],
        // National teams EN <-> ES aliases (World Cup, Copa América, Gold Cup, Euro, WBC, Serie del Caribe)
        'united states': ['estados unidos', 'eeuu', 'usa'],
        'estados unidos': ['united states', 'usa'],
        'dominican republic': ['republica dominicana', 'dominicana'],
        'republica dominicana': ['dominican republic', 'dominicana'],
        'germany': ['alemania'],
        'alemania': ['germany'],
        'spain': ['espana'],
        'espana': ['spain'],
        'france': ['francia'],
        'francia': ['france'],
        'england': ['inglaterra'],
        'inglaterra': ['england'],
        'italy': ['italia'],
        'italia': ['italy'],
        'brazil': ['brasil'],
        'brasil': ['brazil'],
        'netherlands': ['paises bajos', 'holanda'],
        'paises bajos': ['netherlands', 'holanda'],
        'holanda': ['netherlands', 'paises bajos'],
        'japan': ['japon'],
        'japon': ['japan'],
        'south korea': ['corea del sur', 'corea'],
        'corea del sur': ['south korea', 'korea'],
        'morocco': ['marruecos'],
        'marruecos': ['morocco'],
        'switzerland': ['suiza'],
        'suiza': ['switzerland'],
        'belgium': ['belgica'],
        'belgica': ['belgium'],
        'croatia': ['croacia'],
        'croacia': ['croatia'],
        'denmark': ['dinamarca'],
        'dinamarca': ['denmark'],
        'sweden': ['suecia'],
        'suecia': ['sweden'],
        'poland': ['polonia'],
        'polonia': ['poland'],
        'turkey': ['turquia'],
        'turquia': ['turkey'],
        'saudi arabia': ['arabia saudita'],
        'arabia saudita': ['saudi arabia'],
        'ivory coast': ['costa de marfil'],
        'costa de marfil': ['ivory coast'],
        'south africa': ['sudafrica'],
        'sudafrica': ['south africa'],
        'scotland': ['escocia'],
        'escocia': ['scotland'],
        'wales': ['gales'],
        'gales': ['wales'],
        'new zealand': ['nueva zelanda'],
        'nueva zelanda': ['new zealand'],
        'chinese taipei': ['taiwan', 'taipei']
    };

    function teamMatchTokens(name) {
        var norm = TitleNormalizer.normalizeSearch(name);
        if (!norm) return [];
        var out = [];
        var seen = {};
        function add(tok) {
            if (tok && !seen[tok]) {
                seen[tok] = true;
                out.push(tok);
            }
        }
        if (norm.length >= 3) add(norm);
        var parts = norm.split(' ');
        for (var i = 0; i < parts.length; i++) {
            var p = parts[i];
            if (p.length >= 3 && !GUIDE_STOP_WORDS[p]) {
                add(p);
            }
        }
        var paddedNorm = ' ' + norm + ' ';
        for (var ak in GUIDE_TEAM_ALIASES) {
            if (Object.prototype.hasOwnProperty.call(GUIDE_TEAM_ALIASES, ak)) {
                if (paddedNorm.indexOf(' ' + ak + ' ') !== -1 || norm.indexOf(ak) !== -1) {
                    var al = GUIDE_TEAM_ALIASES[ak];
                    for (var ai = 0; ai < al.length; ai++) add(al[ai]);
                }
            }
        }
        if (out.length === 0) {
            var longest = '';
            for (var j = 0; j < parts.length; j++) {
                if (parts[j].length > longest.length) longest = parts[j];
            }
            if (longest.length >= 3) add(longest);
        }
        return out;
    }

    function matchEventInGuide(matches, event) {
        var homeTokens = teamMatchTokens(event.homeTeam);
        var awayTokens = teamMatchTokens(event.awayTeam);
        if (homeTokens.length === 0 || awayTokens.length === 0) return [];
        var found = [];
        var seen = {};
        for (var i = 0; i < matches.length; i++) {
            var gm = matches[i];
            var combined = ' ' + gm.team1Norm + ' ' + gm.team2Norm + ' ';
            var hitHome = false;
            var hitAway = false;
            for (var hi = 0; hi < homeTokens.length; hi++) {
                var hTok = homeTokens[hi];
                var hHit = hTok.length <= 3 ? (combined.indexOf(' ' + hTok + ' ') !== -1) : (combined.indexOf(hTok) !== -1);
                if (hHit) { hitHome = true; break; }
            }
            for (var ai = 0; ai < awayTokens.length; ai++) {
                var aTok = awayTokens[ai];
                var aHit = aTok.length <= 3 ? (combined.indexOf(' ' + aTok + ' ') !== -1) : (combined.indexOf(aTok) !== -1);
                if (aHit) { hitAway = true; break; }
            }
            if (hitHome && hitAway) {
                for (var ci = 0; ci < gm.channels.length; ci++) {
                    var ch = gm.channels[ci];
                    if (!seen[ch]) {
                        seen[ch] = true;
                        found.push(ch);
                    }
                }
            }
        }
        return found;
    }

    function getOrFetchGuide(url, parser) {
        var now = Date.now();
        var cached = guideCache[url];
        if (cached && (now - cached.savedAtMs) < GUIDE_TTL_MS) {
            return Promise.resolve(cached.matches);
        }
        return getTextUrl(url).then(function (html) {
            if (!html) return [];
            var parsed = parser(html);
            guideCache[url] = { savedAtMs: Date.now(), matches: parsed };
            return parsed;
        }, function () {
            return [];
        });
    }

    function parseFutbolEnLaTvHtml(html) {
        var out = [];
        var low = html.toLowerCase();
        var rowRegex = /<tr[^>]*>\s*<td class="hora[^"]*">[\s\S]*?<td class="local">([\s\S]*?)<\/td>\s*<td class="visitante">([\s\S]*?)<\/td>\s*<td class="canales">([\s\S]*?)<\/td>\s*<\/tr>/i;
        var cursor = 0;
        var len = html.length;
        // Slice row-by-row via indexOf to prevent catastrophic regex backtracking on 700 KB HTML
        while (cursor < len) {
            var trStart = low.indexOf('<tr', cursor);
            if (trStart < 0) break;
            var trEnd = low.indexOf('</tr>', trStart);
            if (trEnd < 0) break;
            cursor = trEnd + 5;
            if (trEnd - trStart > 12000) continue;
            if (low.indexOf('canales', trStart) < 0 || low.indexOf('canales', trStart) > trEnd) continue;
            var rowHtml = html.slice(trStart, trEnd + 5);
            var m = rowRegex.exec(rowHtml);
            if (!m) continue;
            var t1 = TitleNormalizer.normalizeSearch(decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ')));
            var t2 = TitleNormalizer.normalizeSearch(decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ')));
            if (!t1 || !t2) continue;
            var chanRegex = /<li[^>]*title="([^"]+)"/gi;
            var cm;
            var chans = [];
            var seen = {};
            while ((cm = chanRegex.exec(m[3])) !== null) {
                var clean = cleanGuideChannelName(decodeHtmlEntities(cm[1]));
                if (clean && !seen[clean]) {
                    seen[clean] = true;
                    chans.push(clean);
                }
            }
            if (chans.length > 0) {
                out.push({ team1Norm: t1, team2Norm: t2, channels: chans });
            }
        }
        return out;
    }

    function lookupFutbolEnLaTvGuide(url, regionTag, event) {
        return getOrFetchGuide(url, parseFutbolEnLaTvHtml).then(function (matches) {
            return matchEventInGuide(matches, event).map(function (c) {
                return c + ' (' + regionTag + ')';
            });
        });
    }

    function parseWheresTheMatchHtml(html) {
        var out = [];
        var low = html.toLowerCase();
        var rowRegex = /<td class="fixture-details">([\s\S]*?)<\/td>[\s\S]*?<td class="channel-details">([\s\S]*?)<\/td>/i;
        var cursor = 0;
        var len = html.length;
        while (cursor < len) {
            var fixPos = low.indexOf('fixture-details', cursor);
            if (fixPos < 0) break;
            var sliceStart = Math.max(0, fixPos - 24);
            var trEnd = low.indexOf('</tr>', fixPos);
            var sliceEnd = (trEnd > fixPos && (trEnd - sliceStart) <= 8000) ? (trEnd + 5) : Math.min(len, fixPos + 4000);
            cursor = sliceEnd;
            var rowHtml = html.slice(sliceStart, sliceEnd);
            var m = rowRegex.exec(rowHtml);
            if (!m) continue;
            var teamRegex = /<em[^>]*>([\s\S]*?)<\/em>/gi;
            var tm;
            var ems = [];
            while ((tm = teamRegex.exec(m[1])) !== null) {
                var norm = TitleNormalizer.normalizeSearch(decodeHtmlEntities(tm[1].replace(/<[^>]+>/g, ' ')));
                if (norm && norm !== 'v' && norm !== 'vs') ems.push(norm);
            }
            if (ems.length < 2) continue;
            var chanRegex = /<span class="sr-only">([^<]+)<\/span>/gi;
            var cm;
            var chans = [];
            var seen = {};
            while ((cm = chanRegex.exec(m[2])) !== null) {
                var clean = cleanGuideChannelName(decodeHtmlEntities(cm[1]));
                if (clean && !seen[clean]) {
                    seen[clean] = true;
                    chans.push(clean);
                }
            }
            if (chans.length > 0) {
                out.push({ team1Norm: ems[0], team2Norm: ems[1], channels: chans });
            }
        }
        return out;
    }

    function lookupWheresTheMatchUk(event) {
        return getOrFetchGuide('https://www.wheresthematch.com/live-sport-on-tv/', parseWheresTheMatchHtml).then(function (matches) {
            return matchEventInGuide(matches, event).map(function (c) {
                return c + ' (UK)';
            });
        });
    }

    function parseOndeBolaHtml(html) {
        var out = [];
        var low = html.toLowerCase();
        var rowRegex = /<td class="col-desc">([\s\S]*?)<\/td>\s*<td class="col-channel">([\s\S]*?)<\/td>/i;
        var cursor = 0;
        var len = html.length;
        while (cursor < len) {
            var descPos = low.indexOf('col-desc', cursor);
            if (descPos < 0) break;
            var sliceStart = Math.max(0, descPos - 24);
            var trEnd = low.indexOf('</tr>', descPos);
            var sliceEnd = (trEnd > descPos && (trEnd - sliceStart) <= 6000) ? (trEnd + 5) : Math.min(len, descPos + 3000);
            cursor = sliceEnd;
            var rowHtml = html.slice(sliceStart, sliceEnd);
            var m = rowRegex.exec(rowHtml);
            if (!m) continue;
            var teamRegex = /<span class="team">([^<]+)<\/span>/gi;
            var tm;
            var teams = [];
            while ((tm = teamRegex.exec(m[1])) !== null) {
                var norm = TitleNormalizer.normalizeSearch(decodeHtmlEntities(tm[1]));
                if (norm) teams.push(norm);
            }
            if (teams.length < 2) continue;
            var chanRegex = /<a[^>]*>([^<]+)<\/a>/gi;
            var cm;
            var chans = [];
            var seen = {};
            while ((cm = chanRegex.exec(m[2])) !== null) {
                var normalized = decodeHtmlEntities(cm[1]).replace(/Sport\.Tv/gi, 'Sport TV ');
                var clean = cleanGuideChannelName(normalized);
                if (clean && !seen[clean]) {
                    seen[clean] = true;
                    chans.push(clean);
                }
            }
            if (chans.length > 0) {
                out.push({ team1Norm: teams[0], team2Norm: teams[1], channels: chans });
            }
        }
        return out;
    }

    function lookupOndeBolaPt(event) {
        return getOrFetchGuide('https://www.ondebola.com/', parseOndeBolaHtml).then(function (matches) {
            return matchEventInGuide(matches, event).map(function (c) {
                return c + ' (PT)';
            });
        });
    }

    var SportsApiClient = {
        ESPN_FEEDS: ESPN_FEEDS,

        fetchLiveAndUpcomingEvents: function () {
            var today = new Date();
            today.setHours(0, 0, 0, 0);
            var startOfTodayMs = today.getTime();
            var tomorrow = new Date(today.getTime());
            tomorrow.setDate(tomorrow.getDate() + 1);
            var endOfTomorrow = new Date(tomorrow.getTime());
            endOfTomorrow.setHours(23, 59, 59, 999);
            var endOfTomorrowMs = endOfTomorrow.getTime();

            var espnToday = formatEspnDate(today);
            var espnTomorrow = formatEspnDate(tomorrow);
            var mlbStart = formatMlbDate(today);
            var mlbEnd = formatMlbDate(tomorrow);

            var tasks = [];
            for (var i = 0; i < ESPN_FEEDS.length; i++) {
                (function (feed) {
                    if (feed.supportsDateParam) {
                        tasks.push(espnSem.run(function () {
                            return fetchEspnScoreboard(feed, espnToday).catch(function () { return []; });
                        }));
                        tasks.push(espnSem.run(function () {
                            return fetchEspnScoreboard(feed, espnTomorrow).catch(function () { return []; });
                        }));
                    } else {
                        tasks.push(espnSem.run(function () {
                            return fetchEspnScoreboard(feed, null).catch(function () { return []; });
                        }));
                    }
                })(ESPN_FEEDS[i]);
            }

            // Winter Leagues (sportId=17): single call covers BOTH LMP and Serie del Caribe
            tasks.push(
                fetchMlbStatsMultiSchedule(17, mlbStart, mlbEnd, [
                    { leagueCode: 'caribbean_series', leagueName: 'Serie del Caribe', keywords: ['caribbean', 'caribe', 'serie del caribe'] },
                    { leagueCode: 'lmp', leagueName: 'LMP', keywords: ['pacifico', 'mexican pacific'] }
                ]).catch(function () { return []; })
            );
            tasks.push(
                fetchMlbStatsMultiSchedule(23, mlbStart, mlbEnd, [
                    { leagueCode: 'lmb', leagueName: 'LMB', keywords: ['mexicana', 'mexican'] }
                ]).catch(function () { return []; })
            );
            // International Baseball (sportId=51): Clásico Mundial de Béisbol (WBC) & Serie del Caribe
            tasks.push(
                fetchMlbStatsMultiSchedule(51, mlbStart, mlbEnd, [
                    { leagueCode: 'wbc', leagueName: 'Clásico Mundial', keywords: ['world baseball', 'wbc', 'classic', 'clasico'] },
                    { leagueCode: 'caribbean_series', leagueName: 'Serie del Caribe', keywords: ['caribbean', 'caribe', 'serie del caribe'] }
                ]).catch(function () { return []; })
            );

            return Promise.all(tasks).then(function (lists) {
                var dedupMap = {};
                var dedupList = [];
                for (var li = 0; li < lists.length; li++) {
                    var arr = lists[li] || [];
                    for (var ai = 0; ai < arr.length; ai++) {
                        var ev = arr[ai];
                        if (!ev || !ev.id) continue;
                        if (dedupMap[ev.id] === undefined) {
                            dedupMap[ev.id] = dedupList.length;
                            dedupList.push(ev);
                        } else {
                            dedupList[dedupMap[ev.id]] = ev;
                        }
                    }
                }

                var filtered = dedupList.filter(function (ev) {
                    return ev.statusState === 'in' ||
                        (ev.startTimeMs >= startOfTodayMs && ev.startTimeMs <= endOfTomorrowMs);
                });

                function stateRank(st) {
                    if (st === 'in') return 0;
                    if (st === 'pre') return 1;
                    return 2;
                }

                filtered.sort(function (a, b) {
                    var ra = stateRank(a.statusState);
                    var rb = stateRank(b.statusState);
                    if (ra !== rb) return ra - rb;
                    return (a.startTimeMs || 0) - (b.startTimeMs || 0);
                });
                return filtered;
            });
        },

        // Lightweight refresh fetching ONLY today's (or dayOffset) scoreboard for currently active leagues
        // Exact 1:1 port of SportsApiClient.fetchEventsForLeaguesToday (commit fa8426b).
        fetchEventsForLeaguesToday: function (leagueCodeMap, dayOffset) {
            if (!leagueCodeMap) return Promise.resolve([]);
            var hasAny = false;
            for (var k in leagueCodeMap) {
                if (Object.prototype.hasOwnProperty.call(leagueCodeMap, k) && leagueCodeMap[k]) {
                    hasAny = true;
                    break;
                }
            }
            if (!hasAny) return Promise.resolve([]);

            var targetDay = new Date();
            targetDay.setHours(0, 0, 0, 0);
            if (dayOffset) targetDay.setDate(targetDay.getDate() + dayOffset);
            var espnDate = formatEspnDate(targetDay);
            var mlbDate = formatMlbDate(targetDay);

            var tasks = [];
            for (var i = 0; i < ESPN_FEEDS.length; i++) {
                if (!leagueCodeMap[ESPN_FEEDS[i].leagueCode]) continue;
                (function (feed) {
                    tasks.push(espnSem.run(function () {
                        var d = feed.supportsDateParam ? espnDate : null;
                        return fetchEspnScoreboard(feed, d).catch(function () { return []; });
                    }));
                })(ESPN_FEEDS[i]);
            }

            if (leagueCodeMap.lmp || leagueCodeMap.caribbean_series) {
                var winterCls = [];
                if (leagueCodeMap.caribbean_series) {
                    winterCls.push({ leagueCode: 'caribbean_series', leagueName: 'Serie del Caribe', keywords: ['caribbean', 'caribe', 'serie del caribe'] });
                }
                if (leagueCodeMap.lmp) {
                    winterCls.push({ leagueCode: 'lmp', leagueName: 'LMP', keywords: ['pacifico', 'mexican pacific'] });
                }
                tasks.push(
                    fetchMlbStatsMultiSchedule(17, mlbDate, mlbDate, winterCls)
                        .catch(function () { return []; })
                );
            }
            if (leagueCodeMap.lmb) {
                tasks.push(
                    fetchMlbStatsMultiSchedule(23, mlbDate, mlbDate, [
                        { leagueCode: 'lmb', leagueName: 'LMB', keywords: ['mexicana', 'mexican'] }
                    ]).catch(function () { return []; })
                );
            }
            if (leagueCodeMap.wbc || leagueCodeMap.caribbean_series) {
                var intlCls = [];
                if (leagueCodeMap.wbc) {
                    intlCls.push({ leagueCode: 'wbc', leagueName: 'Clásico Mundial', keywords: ['world baseball', 'wbc', 'classic', 'clasico'] });
                }
                if (leagueCodeMap.caribbean_series) {
                    intlCls.push({ leagueCode: 'caribbean_series', leagueName: 'Serie del Caribe', keywords: ['caribbean', 'caribe', 'serie del caribe'] });
                }
                tasks.push(
                    fetchMlbStatsMultiSchedule(51, mlbDate, mlbDate, intlCls)
                        .catch(function () { return []; })
                );
            }

            if (tasks.length === 0) return Promise.resolve([]);

            return Promise.all(tasks).then(function (lists) {
                var dedupMap = {};
                var dedupList = [];
                for (var li = 0; li < lists.length; li++) {
                    var arr = lists[li] || [];
                    for (var ai = 0; ai < arr.length; ai++) {
                        var ev = arr[ai];
                        if (!ev || !ev.id) continue;
                        if (dedupMap[ev.id] === undefined) {
                            dedupMap[ev.id] = dedupList.length;
                            dedupList.push(ev);
                        } else {
                            dedupList[dedupMap[ev.id]] = ev;
                        }
                    }
                }
                return dedupList;
            });
        },

        resolveMlbStatsTeamLogo: resolveMlbStatsTeamLogo,

        fetchWorldwideBroadcasts: function (event) {
            var feed = null;
            for (var fi = 0; fi < ESPN_FEEDS.length; fi++) {
                if (ESPN_FEEDS[fi].leagueCode === event.leagueCode) {
                    feed = ESPN_FEEDS[fi];
                    break;
                }
            }
            var prefix = event.leagueCode + '_';
            var rawEventId = event.id.indexOf(prefix) === 0 ? event.id.slice(prefix.length) : event.id;
            var underIdx = rawEventId.indexOf('_');
            if (underIdx !== -1) rawEventId = rawEventId.slice(0, underIdx);

            // 1. ESPN summary calls for BOTH region=us AND region=mx&lang=es (strictly throttled by guideSem max 2 concurrent)
            var espnJobs = [];
            if (feed && rawEventId && /^\d+$/.test(rawEventId)) {
                var espnRegions = [
                    { query: '&region=us', fallbackReg: 'US' },
                    { query: '&region=mx&lang=es', fallbackReg: 'MX' }
                ];
                for (var eri = 0; eri < espnRegions.length; eri++) {
                    (function (regSpec) {
                        espnJobs.push(
                            guideSem.run(function () {
                                return getEspnJson('/apis/site/v2/sports/' + feed.sportPath + '/' + feed.leagueCode + '/summary?event=' + rawEventId + regSpec.query)
                                    .then(function (root) {
                                        var found = [];
                                        var comps = (root && root.header && Array.isArray(root.header.competitions)) ? root.header.competitions : [];
                                        for (var ci = 0; ci < comps.length; ci++) {
                                            var c = comps[ci];
                                            if (!c) continue;
                                            if (Array.isArray(c.broadcasts)) {
                                                for (var bi = 0; bi < c.broadcasts.length; bi++) {
                                                    var bObj = c.broadcasts[bi];
                                                    if (!bObj) continue;
                                                    var actualReg = String(bObj.region || regSpec.fallbackReg).trim().toUpperCase();
                                                    if (Array.isArray(bObj.names)) {
                                                        for (var ni = 0; ni < bObj.names.length; ni++) {
                                                            var nm = bObj.names[ni] ? String(bObj.names[ni]).trim() : '';
                                                            if (nm) found.push(nm + ' (' + actualReg + ')');
                                                        }
                                                    }
                                                    var msn = (bObj.media && bObj.media.shortName) ? String(bObj.media.shortName).trim() : '';
                                                    if (msn) found.push(msn + ' (' + actualReg + ')');
                                                }
                                            }
                                            if (Array.isArray(c.geoBroadcasts)) {
                                                for (var gbi = 0; gbi < c.geoBroadcasts.length; gbi++) {
                                                    var gbObj = c.geoBroadcasts[gbi];
                                                    if (!gbObj) continue;
                                                    var gReg = String(gbObj.region || regSpec.fallbackReg).trim().toUpperCase();
                                                    var gsn = (gbObj.media && gbObj.media.shortName) ? String(gbObj.media.shortName).trim() : '';
                                                    if (gsn) found.push(gsn + ' (' + gReg + ')');
                                                }
                                            }
                                        }
                                        return found;
                                    }, function () { return []; });
                            })
                        );
                    })(espnRegions[eri]);
                }
            }

            var sportSlug = null;
            if (event.sportGroup === 'FÚTBOL') sportSlug = '';
            else if (event.sportGroup === 'NFL') sportSlug = 'deporte/futbol-americano';
            else if (event.sportGroup === 'NBA') sportSlug = 'deporte/baloncesto';
            else if (event.sportGroup === 'BÉISBOL') sportSlug = 'deporte/beisbol';
            else if (event.sportGroup === 'TENIS') sportSlug = 'deporte/tenis';
            else if (event.sportGroup === 'RUGBY') sportSlug = 'deporte/rugby';
            else if (event.sportGroup === 'NCAA') {
                sportSlug = event.leagueCode === 'college-football' ? 'deporte/futbol-americano' : 'deporte/baloncesto';
            }

            // 2. Worldwide linear TV guides strictly capped at 2 concurrent via guideSem
            var guideJobs = [];
            if (sportSlug !== null) {
                var suffix = sportSlug === '' ? '/' : ('/' + sportSlug);
                guideJobs.push(guideSem.run(function () { return lookupFutbolEnLaTvGuide('https://www.futbolenvivomexico.com' + suffix, 'MX', event).catch(function () { return []; }); }));
                guideJobs.push(guideSem.run(function () { return lookupFutbolEnLaTvGuide('https://www.futbolenvivousa.com' + suffix, 'US', event).catch(function () { return []; }); }));
                guideJobs.push(guideSem.run(function () { return lookupFutbolEnLaTvGuide('https://www.futbolenlatv.com' + suffix, 'ES', event).catch(function () { return []; }); }));
            }
            guideJobs.push(guideSem.run(function () { return lookupWheresTheMatchUk(event).catch(function () { return []; }); }));
            if (event.sportGroup === 'FÚTBOL') {
                guideJobs.push(guideSem.run(function () { return lookupOndeBolaPt(event).catch(function () { return []; }); }));
            }

            return Promise.all([
                Promise.all(guideJobs),
                Promise.all(espnJobs)
            ]).then(function (pair) {
                var collected = (event.broadcasts || []).slice();
                var guideResults = pair[0] || [];
                var espnResults = pair[1] || [];
                for (var gi = 0; gi < guideResults.length; gi++) {
                    collected = collected.concat(guideResults[gi] || []);
                }
                for (var ei = 0; ei < espnResults.length; ei++) {
                    collected = collected.concat(espnResults[ei] || []);
                }
                var out = [];
                var seen = {};
                for (var ci = 0; ci < collected.length; ci++) {
                    var cleaned = String(collected[ci] || '').trim();
                    var key = cleaned.toLowerCase();
                    if (key && !seen[key]) {
                        seen[key] = true;
                        out.push(cleaned);
                    }
                }
                return out;
            });
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.SportsApiClient = SportsApiClient;
})(typeof window !== 'undefined' ? window : globalThis);
