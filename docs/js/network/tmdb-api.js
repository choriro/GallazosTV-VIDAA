(function (global) {
    'use strict';

    var TitleNormalizer = global.Gallazos.TitleNormalizer;
    var TMDB_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiI4ZjU2M2VmNmJlYzA4YzQ2ZDNiMzk0NTc5YjA3Mjk5NyIsIm5iZiI6MTc5NDk4Mjg5OS42LCJzdWIiOiI2YWZkNDNmM2ViMGQ2NjRkZDczN2Y0NzIiLCJzY29wZXMiOlsiYXBpX3JlYWQiXSwidmVyc2lvbiI6MX0.aBLuCpOGSm8rzbzG7b2GrAmr132swDtKp6c7EbER4qk';

    var TMDB_MAX_CONCURRENT = 4;
    var tmdbActive = 0;
    var tmdbQueue = [];

    function runTmdbSlot(fn) {
        return new Promise(function (resolve, reject) {
            tmdbQueue.push({ fn: fn, resolve: resolve, reject: reject });
            drainTmdbQueue();
        });
    }

    function drainTmdbQueue() {
        while (tmdbActive < TMDB_MAX_CONCURRENT && tmdbQueue.length > 0) {
            (function (job) {
                tmdbActive++;
                Promise.resolve().then(job.fn).then(
                    function (val) { tmdbActive--; drainTmdbQueue(); job.resolve(val); },
                    function (err) { tmdbActive--; drainTmdbQueue(); job.reject(err); }
                );
            })(tmdbQueue.shift());
        }
    }

    function getJson(endpoint) {
        return runTmdbSlot(function () {
            return global.Gallazos.HttpClient.getJson('https://api.themoviedb.org/3/' + endpoint, {
                'Authorization': 'Bearer ' + TMDB_TOKEN,
                'Accept': 'application/json'
            }, false);
        });
    }

    function imageUrl(path, size) {
        if (!path) return '';
        return 'https://image.tmdb.org/t/p/' + (size || 'w500') + path;
    }

    function str(obj, key) {
        if (!obj || obj[key] === undefined || obj[key] === null) return null;
        var v = String(obj[key]);
        return v === 'null' ? null : v;
    }

    function fetchPages(basePath, pages) {
        var tasks = [];
        var sep = basePath.indexOf('?') !== -1 ? '&' : '?';
        for (var p = 1; p <= pages; p++) {
            (function (pageNum) {
                tasks.push(
                    getJson(basePath + sep + 'page=' + pageNum).catch(function () { return null; })
                );
            })(p);
        }
        return Promise.all(tasks).then(function (payloads) {
            var out = [];
            var seen = {};
            for (var pi = 0; pi < payloads.length; pi++) {
                var payload = payloads[pi];
                var results = (payload && Array.isArray(payload.results)) ? payload.results : [];
                for (var i = 0; i < results.length; i++) {
                    var obj = results[i];
                    var id = obj && obj.id;
                    if (id && !seen[id]) {
                        seen[id] = true;
                        out.push(obj);
                    }
                }
            }
            return out;
        });
    }

    function buildSeasonalRows(movies, movieIndex) {
        var now = new Date();
        var month = now.getMonth() + 1; // 1..12
        var day = now.getDate();
        var specs;

        if (month === 12 && day <= 26) {
            specs = [{
                key: 'seasonal_christmas',
                title: '🎄 ESPECIAL DE TEMPORADA · NAVIDAD',
                subtitle: 'CLÁSICOS Y ESTRENOS NAVIDEÑOS EN TU CATÁLOGO',
                tmdbPaths: [
                    'discover/movie?language=es-MX&with_keywords=207317&sort_by=popularity.desc',
                    'discover/movie?language=es-MX&with_keywords=65&sort_by=popularity.desc'
                ],
                localKeywords: [
                    'navidad', 'christmas', 'santa claus', 'grinch', 'expreso polar',
                    'polar express', 'mi pobre angelito', 'home alone', 'elf', 'noel',
                    'villancico', 'nochebuena', 'klaus', 'navideno', 'navidena'
                ]
            }];
        } else if ((month === 12 && day >= 27) || (month === 1 && day <= 7)) {
            specs = [{
                key: 'seasonal_newyear',
                title: '✨ ESPECIAL DE TEMPORADA · AÑO NUEVO Y REYES',
                subtitle: 'PELÍCULAS PARA DISFRUTAR EN FAMILIA',
                tmdbPaths: [
                    'discover/movie?language=es-MX&with_genres=10751&sort_by=popularity.desc&vote_average.gte=6.8&vote_count.gte=200'
                ],
                localKeywords: ['ano nuevo', 'new year', 'reyes', 'navidad']
            }];
        } else if (month === 2 && day <= 16) {
            specs = [{
                key: 'seasonal_valentine',
                title: '💘 ESPECIAL DE TEMPORADA · SAN VALENTÍN',
                subtitle: 'ROMANCE Y COMEDIAS ROMÁNTICAS PARA ESTA FECHA',
                tmdbPaths: [
                    'discover/movie?language=es-MX&with_genres=10749&sort_by=popularity.desc&vote_count.gte=200'
                ],
                localKeywords: ['amor', 'love', 'valentin', 'romance', 'enamor', 'boda', 'corazon']
            }];
        } else if ((month === 3 && day >= 20) || (month === 4 && day <= 20)) {
            specs = [{
                key: 'seasonal_spring',
                title: '🌸 ESPECIAL DE TEMPORADA · PRIMAVERA Y SEMANA SANTA',
                subtitle: 'AVENTURAS, ÉPICAS Y CINE PARA TODA LA FAMILIA',
                tmdbPaths: [
                    'discover/movie?language=es-MX&with_genres=12,10751&sort_by=popularity.desc&vote_count.gte=250'
                ],
                localKeywords: ['pascua', 'easter', 'pasion de cristo', 'ben hur', 'diez mandamientos']
            }];
        } else if (month === 5 && day <= 15) {
            specs = [{
                key: 'seasonal_mothers',
                title: '💐 ESPECIAL DE TEMPORADA · MES DE LAS MADRES',
                subtitle: 'HISTORIAS EMOTIVAS Y COMEDIAS EN FAMILIA',
                tmdbPaths: [
                    'discover/movie?language=es-MX&with_genres=10751,35&sort_by=popularity.desc&vote_count.gte=200'
                ],
                localKeywords: []
            }];
        } else if (month === 6 || month === 7) {
            specs = [{
                key: 'seasonal_summer',
                title: '☀️ ESPECIAL DE TEMPORADA · ÉXITOS DE VERANO',
                subtitle: 'ACCIÓN, AVENTURA Y BLOCKBUSTERS EN TU CATÁLOGO',
                tmdbPaths: [
                    'discover/movie?language=es-MX&with_genres=28,12&sort_by=popularity.desc&vote_count.gte=400'
                ],
                localKeywords: []
            }];
        } else if (month === 9 && day <= 20) {
            specs = [{
                key: 'seasonal_mexico',
                title: '🇲🇽 ESPECIAL DE TEMPORADA · MES PATRIO · CINE MEXICANO',
                subtitle: 'LO MEJOR DEL CINE DE MÉXICO DISPONIBLE AQUÍ',
                tmdbPaths: [
                    'discover/movie?language=es-MX&with_origin_country=MX&sort_by=popularity.desc&vote_count.gte=25'
                ],
                localKeywords: ['mexico', 'mexican', 'cantinflas', 'pedro infante']
            }];
        } else if ((month === 10 && day >= 10) || (month === 11 && day <= 3)) {
            specs = [
                {
                    key: 'seasonal_halloween',
                    title: '🎃 ESPECIAL DE TEMPORADA · HALLOWEEN Y TERROR',
                    subtitle: 'TERROR, SUSPENSO Y CLÁSICOS DE HALLOWEEN',
                    tmdbPaths: [
                        'discover/movie?language=es-MX&with_keywords=3335&sort_by=popularity.desc',
                        'discover/movie?language=es-MX&with_genres=27&sort_by=popularity.desc&vote_count.gte=250'
                    ],
                    localKeywords: ['halloween', 'conjuro', 'conjuring', 'exorcista', 'scream', 'terror', 'pesadilla', 'dracula', 'frankenstein', 'hocus pocus']
                },
                {
                    key: 'seasonal_muertos',
                    title: '💀 ESPECIAL DE TEMPORADA · DÍA DE MUERTOS',
                    subtitle: 'TRADICIÓN, LEYENDAS Y CINE DE DÍA DE MUERTOS',
                    tmdbPaths: [
                        'discover/movie?language=es-MX&with_keywords=156866&sort_by=popularity.desc',
                        'discover/movie?language=es-MX&with_origin_country=MX&with_genres=16,14,27&sort_by=popularity.desc'
                    ],
                    localKeywords: ['coco', 'libro de la vida', 'book of life', 'dia de muertos', 'macario', 'leyenda de la nahuala', 'llorona', 'catrina', 'xolo', 'animas']
                }
            ];
        } else if (month === 11 && day >= 15) {
            specs = [{
                key: 'seasonal_autumn',
                title: '🍂 ESPECIAL DE TEMPORADA · CLÁSICOS DE OTOÑO',
                subtitle: 'DRAMAS Y FAVORITAS PARA TARDE DE PELÍCULA',
                tmdbPaths: [
                    'discover/movie?language=es-MX&with_genres=18,10751&sort_by=vote_average.desc&vote_count.gte=400'
                ],
                localKeywords: []
            }];
        } else {
            specs = [{
                key: 'seasonal_featured',
                title: '✨ ESPECIAL DE TEMPORADA · IMPERDIBLES DEL MES',
                subtitle: 'SELECCIÓN CURADA CON ALTA CALIFICACIÓN',
                tmdbPaths: [
                    'discover/movie?language=es-MX&sort_by=popularity.desc&vote_average.gte=7.3&vote_count.gte=400'
                ],
                localKeywords: []
            }];
        }

        var specPromises = specs.map(function (spec) {
            var pathPromises = spec.tmdbPaths.map(function (path) {
                return fetchPages(path, 2);
            });
            return Promise.all(pathPromises).then(function (lists) {
                var cards = [];
                var seen = {};
                for (var li = 0; li < lists.length; li++) {
                    var tmdbItems = lists[li] || [];
                    for (var ti = 0; ti < tmdbItems.length; ti++) {
                        if (cards.length >= 24) break;
                        var item = tmdbItems[ti];
                        var m = findBestMovie(item, movieIndex, null);
                        if (!m) continue;
                        if (!seen[m.streamId]) {
                            seen[m.streamId] = true;
                            cards.push(toCard(item, 'movie', m.streamId));
                        }
                    }
                    if (cards.length >= 24) break;
                }

                if (spec.localKeywords && spec.localKeywords.length > 0 && cards.length < 24) {
                    var allMovies = movies || [];
                    for (var mi = 0; mi < allMovies.length; mi++) {
                        if (cards.length >= 24) break;
                        var mov = allMovies[mi];
                        if (seen[mov.streamId]) continue;
                        var normName = TitleNormalizer.normalizeSearch(mov.name);
                        var kwHit = false;
                        for (var ki = 0; ki < spec.localKeywords.length; ki++) {
                            if (normName.indexOf(spec.localKeywords[ki]) !== -1) {
                                kwHit = true;
                                break;
                            }
                        }
                        if (kwHit) {
                            seen[mov.streamId] = true;
                            cards.push({
                                tmdbId: parseInt(mov.tmdbId, 10) || 0,
                                title: mov.name,
                                posterUrl: mov.streamIcon || '',
                                year: mov.year || '',
                                rating: parseFloat(mov.rating) || 0,
                                mediaType: 'movie',
                                providerId: mov.streamId
                            });
                        }
                    }
                }

                if (cards.length > 0) {
                    return {
                        key: spec.key,
                        title: spec.title,
                        subtitle: spec.subtitle,
                        emptyMessage: '',
                        items: cards
                    };
                }
                return null;
            });
        });

        return Promise.all(specPromises).then(function (rows) {
            return rows.filter(Boolean);
        });
    }

    function findBestMovie(tmdb, index, qualityFilter) {
        var tmdbTitles = [str(tmdb, 'title'), str(tmdb, 'original_title')].filter(Boolean);
        var tmdbYear = (str(tmdb, 'release_date') || '').slice(0, 4);
        var best = null;
        var bestScore = -1;
        for (var i = 0; i < tmdbTitles.length; i++) {
            var key = TitleNormalizer.homeTitleKey(tmdbTitles[i]);
            var entries = index[key] || [];
            for (var j = 0; j < entries.length; j++) {
                var m = entries[j];
                var ym = /(19|20)\d{2}/.exec(m.year || '');
                var mYear = ym ? ym[0] : '';
                if (tmdbYear && mYear && tmdbYear !== mYear) continue;
                var isLow = TitleNormalizer.isLowQualityMovie(m.name, tmdbTitles);
                if (qualityFilter === 'good' && isLow) continue;
                if (qualityFilter === 'low' && !isLow) continue;
                var score = (tmdbYear && mYear === tmdbYear) ? 110 : 100;
                if (!qualityFilter && !isLow) score += 5;
                if (score > bestScore) {
                    bestScore = score;
                    best = m;
                }
            }
        }
        return best;
    }

    function findBestSeries(tmdb, index) {
        var tmdbTitles = [str(tmdb, 'name'), str(tmdb, 'original_name')].filter(Boolean);
        var tmdbYear = (str(tmdb, 'first_air_date') || '').slice(0, 4);
        var best = null;
        var bestScore = -1;
        for (var i = 0; i < tmdbTitles.length; i++) {
            var key = TitleNormalizer.homeTitleKey(tmdbTitles[i]);
            var entries = index[key] || [];
            for (var j = 0; j < entries.length; j++) {
                var s = entries[j];
                var ym = /(19|20)\d{2}/.exec(s.releaseDate || '');
                var sYear = ym ? ym[0] : '';
                if (tmdbYear && sYear && tmdbYear !== sYear) continue;
                var score = (tmdbYear && sYear === tmdbYear) ? 110 : 100;
                if (score > bestScore) {
                    bestScore = score;
                    best = s;
                }
            }
        }
        return best;
    }

    function toCard(tmdb, mediaType, providerId) {
        var date = str(tmdb, 'release_date') || str(tmdb, 'first_air_date') || '';
        return {
            tmdbId: tmdb.id || 0,
            title: str(tmdb, 'title') || str(tmdb, 'name') || 'Contenido',
            originalTitle: str(tmdb, 'original_title') || str(tmdb, 'original_name') || '',
            originalLanguage: str(tmdb, 'original_language') || '',
            posterUrl: imageUrl(str(tmdb, 'poster_path'), 'w185'),
            year: date.slice(0, 4),
            rating: typeof tmdb.vote_average === 'number' ? tmdb.vote_average : 0,
            mediaType: mediaType,
            providerId: providerId
        };
    }

    function buildMovieRow(key, title, tmdbList, index, subtitle, excludeIds) {
        var cards = [];
        var seen = {};
        for (var i = 0; i < tmdbList.length; i++) {
            if (cards.length >= 24) break;
            var item = tmdbList[i];
            var match = findBestMovie(item, index, 'good');
            if (!match) continue;
            if (excludeIds && excludeIds[match.streamId]) continue;
            if (!seen[match.streamId]) {
                seen[match.streamId] = true;
                cards.push(toCard(item, 'movie', match.streamId));
            }
        }
        return {
            key: key,
            title: title,
            subtitle: subtitle || 'DISPONIBLE EN TU CATÁLOGO',
            emptyMessage: 'Todavía no encontramos coincidencias reproducibles en tu catálogo.',
            items: cards
        };
    }

    function buildSeriesRow(key, title, tmdbList, index, subtitle, excludeIds) {
        var cards = [];
        var seen = {};
        for (var i = 0; i < tmdbList.length; i++) {
            if (cards.length >= 24) break;
            var item = tmdbList[i];
            var match = findBestSeries(item, index);
            if (!match) continue;
            if (excludeIds && excludeIds[match.seriesId]) continue;
            if (!seen[match.seriesId]) {
                seen[match.seriesId] = true;
                cards.push(toCard(item, 'series', match.seriesId));
            }
        }
        return {
            key: key,
            title: title,
            subtitle: subtitle || 'DISPONIBLE EN TU CATÁLOGO',
            emptyMessage: 'Todavía no encontramos coincidencias reproducibles en tu catálogo.',
            items: cards
        };
    }

    function scoreCandidate(cand, wanted, providerYear, mediaType, detail) {
        var names = [];
        [str(cand, 'title'), str(cand, 'name'), str(cand, 'original_title'), str(cand, 'original_name')].forEach(function (n) {
            if (n) names.push(n);
        });
        if (detail) {
            [str(detail, 'title'), str(detail, 'name'), str(detail, 'original_title'), str(detail, 'original_name')].forEach(function (n) {
                if (n) names.push(n);
            });
        }
        var score = 0;
        for (var i = 0; i < names.length; i++) {
            var s = TitleNormalizer.matchScore(wanted, names[i]);
            if (s > score) score = s;
        }
        var dateStr = mediaType === 'series' ? str(cand, 'first_air_date') : str(cand, 'release_date');
        var candYear = dateStr ? parseInt(dateStr.slice(0, 4), 10) : NaN;
        if (providerYear && !isNaN(candYear)) {
            var gap = Math.abs(providerYear - candYear);
            if (gap === 0) score += 18;
            else if (gap === 1) score += 8;
            else if (gap > 2) score -= 35;
        }
        if (str(cand, 'poster_path')) score += 1;
        return score;
    }

    var TmdbApiClient = {
        imageUrl: imageUrl,
        _altSearchCache: {},

        resolveAlternateSearchTitles: function (rawQuery) {
            var self = this;
            var normQuery = TitleNormalizer.normalizeSearch(rawQuery);
            if (normQuery.length < 3) return Promise.resolve([]);
            if (self._altSearchCache[normQuery]) return Promise.resolve(self._altSearchCache[normQuery]);

            var encoded = encodeURIComponent((rawQuery || '').trim());
            var collected = {};
            var collectedList = [];
            var topPersonId = null;

            function addTitle(raw) {
                if (!raw) return;
                var n = TitleNormalizer.normalizeSearch(raw);
                if (n.length >= 3 && !collected[n]) {
                    collected[n] = true;
                    collectedList.push(n);
                    var stripped = n.replace(/^(the|los|las|el|la)\s+/, '').trim();
                    if (stripped.length >= 4 && !collected[stripped]) {
                        collected[stripped] = true;
                        collectedList.push(stripped);
                    }
                }
            }

            var langs = ['es-MX', 'en-US'];
            return langs.reduce(function (p, lang) {
                return p.then(function () {
                    return getJson('search/multi?query=' + encoded + '&language=' + lang + '&include_adult=false')
                        .then(function (payload) {
                            var results = (payload && Array.isArray(payload.results)) ? payload.results.slice(0, 5) : [];
                            results.forEach(function (obj) {
                                var mediaType = obj.media_type;
                                if (mediaType === 'person') {
                                    if (topPersonId === null && obj.id) topPersonId = obj.id;
                                    if (Array.isArray(obj.known_for)) {
                                        obj.known_for.forEach(function (kf) {
                                            addTitle(kf.title); addTitle(kf.name);
                                            addTitle(kf.original_title); addTitle(kf.original_name);
                                        });
                                    }
                                } else if (mediaType === 'movie' || mediaType === 'tv') {
                                    addTitle(obj.title); addTitle(obj.name);
                                    addTitle(obj.original_title); addTitle(obj.original_name);
                                }
                            });
                        }).catch(function () {});
                });
            }, Promise.resolve()).then(function () {
                if (topPersonId === null) return;
                return getJson('person/' + topPersonId + '/combined_credits?language=es-MX').then(function (credits) {
                    if (!credits) return;
                    if (Array.isArray(credits.cast)) {
                        credits.cast.slice(0, 30).forEach(function (o) {
                            addTitle(o.title); addTitle(o.name);
                            addTitle(o.original_title); addTitle(o.original_name);
                        });
                    }
                    if (Array.isArray(credits.crew)) {
                        credits.crew.forEach(function (o) {
                            var job = (o.job || '').toLowerCase();
                            if (job === 'director' || job === 'creator') {
                                addTitle(o.title); addTitle(o.name);
                                addTitle(o.original_title); addTitle(o.original_name);
                            }
                        });
                    }
                }).catch(function () {});
            }).then(function () {
                var maxTitles = topPersonId !== null ? 45 : 12;
                var result = collectedList.slice(0, maxTitles);
                self._altSearchCache[normQuery] = result;
                return result;
            });
        },

        findMetadata: function (rawTitle, yearHint, mediaType) {
            var cleaned = TitleNormalizer.cleanTmdbTitle(rawTitle);
            if (!cleaned) return Promise.resolve(null);
            var endpoint = mediaType === 'series' ? 'tv' : 'movie';
            var languages = ['es-MX', 'es-419', 'es-ES', 'en-US'];
            var candidatesMap = {};
            var candidatesList = [];
            var encoded = encodeURIComponent(cleaned);

            return languages.reduce(function (p, lang) {
                return p.then(function () {
                    return getJson('search/' + endpoint + '?query=' + encoded + '&language=' + lang + '&include_adult=false')
                        .then(function (payload) {
                            var results = (payload && Array.isArray(payload.results)) ? payload.results : [];
                            for (var i = 0; i < results.length; i++) {
                                var obj = results[i];
                                if (obj && obj.id && !candidatesMap[obj.id]) {
                                    candidatesMap[obj.id] = obj;
                                    candidatesList.push(obj);
                                }
                            }
                        }).catch(function () {});
                });
            }, Promise.resolve()).then(function () {
                if (candidatesList.length === 0) return null;
                var ym = /(19|20)\d{2}/.exec(yearHint || '');
                var yearNum = ym ? parseInt(ym[0], 10) : null;

                var ranked = candidatesList.slice().sort(function (a, b) {
                    return scoreCandidate(b, cleaned, yearNum, mediaType, null) - scoreCandidate(a, cleaned, yearNum, mediaType, null);
                }).slice(0, 6);

                var best = null;
                var bestDetail = null;
                var bestScore = 0;

                return ranked.reduce(function (p, cand) {
                    return p.then(function () {
                        return getJson(endpoint + '/' + cand.id + '?language=es-MX&append_to_response=credits,alternative_titles')
                            .catch(function () { return null; })
                            .then(function (detail) {
                                var sc = scoreCandidate(cand, cleaned, yearNum, mediaType, detail);
                                if (sc > bestScore) {
                                    bestScore = sc;
                                    best = cand;
                                    bestDetail = detail;
                                }
                            });
                    });
                }, Promise.resolve()).then(function () {
                    if (!best || bestScore < 68) return null;
                    var d = bestDetail || best;
                    var genres = Array.isArray(d.genres) ? d.genres.map(function (g) { return g.name; }).filter(Boolean) : [];
                    var cast = (d.credits && Array.isArray(d.credits.cast))
                        ? d.credits.cast.slice(0, 8).map(function (c) { return c.name; }).filter(Boolean)
                        : [];
                    var director = '';
                    if (d.credits && Array.isArray(d.credits.crew)) {
                        for (var i = 0; i < d.credits.crew.length; i++) {
                            if (d.credits.crew[i].job === 'Director') {
                                director = d.credits.crew[i].name || '';
                                break;
                            }
                        }
                    }
                    var countries = Array.isArray(d.production_countries)
                        ? d.production_countries.map(function (c) { return c.name; }).filter(Boolean)
                        : [];
                    var dateStr = str(d, 'release_date') || str(d, 'first_air_date') || '';
                    return {
                        tmdbId: d.id || 0,
                        title: str(d, 'title') || str(d, 'name') || rawTitle,
                        originalTitle: str(d, 'original_title') || str(d, 'original_name') || '',
                        originalLanguage: str(d, 'original_language') || '',
                        overview: str(d, 'overview') || '',
                        posterUrl: imageUrl(str(d, 'poster_path'), 'w500'),
                        backdropUrl: imageUrl(str(d, 'backdrop_path'), 'w1280'),
                        year: dateStr.slice(0, 4),
                        voteAverage: typeof d.vote_average === 'number' ? d.vote_average : 0,
                        genres: genres,
                        cast: cast,
                        director: director,
                        runtimeMinutes: d.runtime || 0,
                        countries: countries
                    };
                });
            });
        },

        requestJson: function (endpoint) {
            return getJson(endpoint);
        },

        buildHomePayload: function (movies, series) {
            var movieIndex = {};
            var seriesIndex = {};
            (movies || []).forEach(function (m) {
                var k = TitleNormalizer.homeTitleKey(m.name);
                if (!movieIndex[k]) movieIndex[k] = [];
                movieIndex[k].push(m);
            });
            (series || []).forEach(function (s) {
                var k = TitleNormalizer.homeTitleKey(s.name);
                if (!seriesIndex[k]) seriesIndex[k] = [];
                seriesIndex[k].push(s);
            });

            var animeYear = new Date().getFullYear() - 2;
            var animeDate = animeYear + '-01-01';

            var recentAirStart = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
            var recentAirStr = recentAirStart.getFullYear() + '-' +
                ((recentAirStart.getMonth() + 1) < 10 ? '0' : '') + (recentAirStart.getMonth() + 1) + '-' +
                (recentAirStart.getDate() < 10 ? '0' : '') + recentAirStart.getDate();

            return Promise.all([
                fetchPages('movie/now_playing?language=es-MX&region=MX', 3),
                fetchPages('trending/movie/week?language=es-MX', 3),
                fetchPages('movie/popular?language=es-MX&region=MX', 2),
                fetchPages('tv/on_the_air?language=es-MX', 2),
                fetchPages('discover/tv?language=es-MX&sort_by=popularity.desc&air_date.gte=' + recentAirStr + '&vote_count.gte=20', 2),
                fetchPages('trending/tv/week?language=es-MX', 2),
                fetchPages('tv/popular?language=es-MX', 2),
                fetchPages('discover/tv?language=es-MX&with_genres=16&with_origin_country=JP&with_original_language=ja&sort_by=popularity.desc&vote_count.gte=20', 2),
                fetchPages('discover/tv?language=es-MX&with_genres=16&with_origin_country=JP&with_original_language=ja&sort_by=first_air_date.desc&first_air_date.gte=' + animeDate, 1),
                buildSeasonalRows(movies || [], movieIndex)
            ]).then(function (feeds) {
                var movieNowPlaying = feeds[0];
                var movieWeek = feeds[1];
                var moviePopular = feeds[2];
                var tvOnAir = feeds[3];
                var tvNewSeasons = feeds[4];
                var tvTrend = feeds[5];
                var tvPopular = feeds[6];
                var animeTrend = feeds[7];
                var animeNew = feeds[8];
                var seasonalRows = feeds[9] || [];

                function mergeUniqueTmdb(lists) {
                    var out = [];
                    var seen = {};
                    for (var li = 0; li < lists.length; li++) {
                        var arr = lists[li] || [];
                        for (var ai = 0; ai < arr.length; ai++) {
                            var obj = arr[ai];
                            if (obj && obj.id && !seen[obj.id]) {
                                seen[obj.id] = true;
                                out.push(obj);
                            }
                        }
                    }
                    return out;
                }

                var mergedWeeklyMovies = mergeUniqueTmdb([movieWeek, moviePopular]);
                var mergedNewSeries = mergeUniqueTmdb([tvOnAir, tvNewSeasons]);
                var mergedPopularSeries = mergeUniqueTmdb([tvTrend, tvPopular]);
                var mergedAnimeTmdb = mergeUniqueTmdb([animeTrend, animeNew]);

                var heroSlides = [];
                var seenHeroIds = {};
                var heroSources = [
                    { list: movieNowPlaying, type: 'movie' },
                    { list: mergedWeeklyMovies, type: 'movie' },
                    { list: mergedNewSeries, type: 'series' },
                    { list: mergedPopularSeries, type: 'series' },
                    { list: animeTrend, type: 'series' }
                ];
                for (var si = 0; si < heroSources.length; si++) {
                    var src = heroSources[si];
                    for (var ii = 0; ii < src.list.length; ii++) {
                        if (heroSlides.length >= 6) break;
                        var item = src.list[ii];
                        var id = item && item.id;
                        if (!id || seenHeroIds[id]) continue;
                        var backdrop = str(item, 'backdrop_path');
                        if (!backdrop) continue;
                        var matched = src.type === 'movie'
                            ? findBestMovie(item, movieIndex, 'good')
                            : findBestSeries(item, seriesIndex);
                        if (!matched) continue;
                        var matchedId = src.type === 'movie' ? matched.streamId : matched.seriesId;
                        seenHeroIds[id] = true;
                        heroSlides.push({
                            tmdbId: id,
                            title: str(item, 'title') || str(item, 'name') || 'Destacado',
                            overview: str(item, 'overview') || 'Descubre este título disponible en tu catálogo.',
                            backdropUrl: imageUrl(backdrop, 'w780'),
                            mediaType: src.type,
                            providerId: matchedId
                        });
                    }
                }

                // Original CINE row (only good quality, zero CAM/TS low quality)
                var cineGoodCards = [];
                var seenCineGood = {};
                for (var ci = 0; ci < movieNowPlaying.length; ci++) {
                    var cItem = movieNowPlaying[ci];
                    var goodMatch = findBestMovie(cItem, movieIndex, 'good');
                    if (goodMatch && !seenCineGood[goodMatch.streamId] && cineGoodCards.length < 24) {
                        seenCineGood[goodMatch.streamId] = true;
                        cineGoodCards.push(toCard(cItem, 'movie', goodMatch.streamId));
                    }
                }
                var cineRow = {
                    key: 'movieNewGood',
                    title: 'CINE · ESTRENOS RECIENTES — BUENA CALIDAD',
                    subtitle: 'BUENA CALIDAD · DISPONIBLE EN TU CATÁLOGO',
                    emptyMessage: 'Por ahora no encontramos estrenos recientes en buena calidad dentro de tu catálogo.',
                    items: cineGoodCards
                };

                // General movies weekly top row (deduplicated against CINE row)
                var weeklyMoviesRow = buildMovieRow(
                    'movieWeeklyTop',
                    '🔥 PELÍCULAS · LO MÁS VISTO DE LA SEMANA',
                    mergedWeeklyMovies,
                    movieIndex,
                    'TOP SEMANAL EN TU CATÁLOGO · BUENA CALIDAD',
                    seenCineGood
                );

                var newSeriesRow = buildSeriesRow(
                    'seriesNewAndSeasons',
                    '✨ SERIES · NUEVAS Y NUEVAS TEMPORADAS',
                    mergedNewSeries,
                    seriesIndex,
                    'ESTRENOS Y TEMPORADAS RECIENTES EN TU CATÁLOGO'
                );
                var newSeriesSeen = {};
                for (var nsi = 0; nsi < newSeriesRow.items.length; nsi++) {
                    newSeriesSeen[newSeriesRow.items[nsi].providerId] = true;
                }

                var popularSeriesRow = buildSeriesRow(
                    'seriesPopularNow',
                    '🔥 SERIES · MÁS POPULARES DEL MOMENTO',
                    mergedPopularSeries,
                    seriesIndex,
                    'LO MÁS VISTO EN SERIES · SIN REPETIDOS',
                    newSeriesSeen
                );

                var animeRow = buildSeriesRow(
                    'animeFeatured',
                    'ANIME · DESTACADO EN TU CATÁLOGO',
                    mergedAnimeTmdb,
                    seriesIndex,
                    'POPULAR Y RECIENTE · DISPONIBLE EN TU CATÁLOGO'
                );

                var rows = seasonalRows.concat([
                    cineRow,
                    weeklyMoviesRow,
                    newSeriesRow,
                    popularSeriesRow,
                    animeRow
                ]);

                return {
                    savedAtMs: Date.now(),
                    heroSlides: heroSlides,
                    rows: rows
                };
            });
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.TmdbApiClient = TmdbApiClient;
})(typeof window !== 'undefined' ? window : globalThis);
