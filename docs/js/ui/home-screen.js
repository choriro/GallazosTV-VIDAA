(function (global) {
    'use strict';

    var G = global.Gallazos;
    var heroTimer = null;
    var homeSportBatchTimer = null;
    var homeSportBatchGen = 0;

    function stopHomeSportBatch() {
        homeSportBatchGen++;
        if (homeSportBatchTimer) {
            clearTimeout(homeSportBatchTimer);
            homeSportBatchTimer = null;
        }
    }

    // Exact 1:1 port of GallazosAppState.selectFeaturedTodaySports (commit 1048f80)
    var MARQUEE_LEAGUE_SCORE = {
        // Special international tournaments (always top priority when active)
        'fifa.world': 160,
        'conmebol.america': 150,
        'concacaf.gold': 150,
        'uefa.euro': 150,
        'wbc': 148,
        'caribbean_series': 148,
        'fifa.cwc': 140,
        'concacaf.nations.league': 134,
        'concacaf.leagues.cup': 134,
        'fifa.worldq.concacaf': 128,
        'fifa.worldq.conmebol': 128,
        'fifa.worldq.uefa': 128,
        'uefa.nations': 122,
        // 1. Futbol
        'uefa.champions': 130,
        'mex.1': 125,
        'concacaf.champions': 118,
        'eng.1': 115,
        'esp.1': 112,
        'uefa.europa': 108,
        'ita.1': 105,
        'eng.fa': 102,
        'esp.copa_del_rey': 102,
        'ita.coppa_italia': 100,
        'conmebol.libertadores': 100,
        'eng.league_cup': 98,
        'ger.1': 96,
        'fifa.friendly': 96,
        'por.1': 95,
        'gre.1': 95,
        'fra.1': 94,
        'usa.1': 92,
        // 2. Beisbol
        'lmp': 115,
        'mlb': 104,
        'lmb': 98,
        // 3. NFL
        'nfl': 92,
        // 4. UFC / F1
        'ufc': 84,
        'f1': 84,
        // 5. NBA (never priority over Futbol / Beisbol / NFL)
        'nba': 64,
        // 6. NHL
        'nhl': 50,
        // 7. NCAA
        'college-football': 42,
        'mens-college-basketball': 34,
        // 8. Tenis / Rugby
        'atp': 30,
        'wta': 30,
        '267979': 28
    };

    // Clubs with Mexican footballers abroad / Selección Mexicana (always high priority)
    var MEXICAN_PLAYER_CLUBS = [
        'mexico', 'fulham', 'west ham', 'bournemouth', 'ac milan', 'milan', 'genoa',
        'feyenoord', 'aek athens', 'aek atenas', 'aek', 'anderlecht', 'copenhagen',
        'az alkmaar', 'alkmaar', 'san diego', 'mallorca', 'real betis', 'betis',
        'sevilla', 'real sociedad', 'athletic', 'bilbao', 'celta', 'almeria',
        'psv', 'porto', 'fc porto'
    ];

    var MARQUEE_TEAMS = [
        'real madrid', 'barcelona', 'atletico', 'manchester city', 'man city',
        'liverpool', 'arsenal', 'chelsea', 'manchester united', 'man utd', 'man united',
        'bayern', 'psg', 'paris saint', 'inter', 'milan', 'juventus',
        'america', 'chivas', 'guadalajara', 'cruz azul', 'tigres', 'monterrey',
        'rayados', 'pumas', 'toluca',
        'tomateros', 'naranjeros', 'venados', 'charros', 'yaquis', 'aguilas',
        'caneros', 'algodoneros', 'diablos', 'sultanes',
        'lakers', 'celtics', 'warriors', 'nuggets', 'knicks', 'bulls', 'heat', 'bucks',
        'chiefs', 'cowboys', '49ers', 'eagles', 'bills', 'ravens', 'packers', 'steelers',
        'dodgers', 'yankees', 'astros', 'braves', 'phillies', 'red sox', 'cubs', 'padres',
        'mexico', 'argentina', 'brasil', 'brazil', 'espana', 'spain',
        'francia', 'france', 'alemania', 'germany', 'inglaterra', 'england', 'italia', 'italy',
        'portugal', 'uruguay', 'colombia', 'estados unidos', 'usa'
    ];

    var BIG_STAGE_KEYWORDS = [
        'liguilla', 'playoff', 'playoffs', 'final', 'semifinal', 'cuartos', 'quarterfinal',
        'super bowl', 'world series', 'serie del caribe', 'clasico', 'derby',
        'champions', 'main event', 'wildcard', 'wild card', 'bowl'
    ];

    function strContainsAny(hay, list) {
        for (var i = 0; i < list.length; i++) {
            if (hay.indexOf(list[i]) !== -1) return true;
        }
        return false;
    }

    function matchesAnyClub(teamName, clubs) {
        var padded = ' ' + G.TitleNormalizer.normalizeSearch(teamName || '') + ' ';
        for (var i = 0; i < clubs.length; i++) {
            if (padded.indexOf(' ' + clubs[i] + ' ') !== -1) return true;
        }
        return false;
    }

    // Strict 2-block priority selection for Home "🏆 DEPORTES EN VIVO" (1:1 Android TV 1048f80):
    // - Block 0: ALL LIVE games right now ("in")
    // - Block 1: ALL games starting within next 30 min (including up to 20 min past kickoff if still "pre")
    // Never shows games >30 min away or finished ("post"). No artificial 10-card or 3-per-league cap.
    function selectFeaturedSportsOfTheDay(events, nowMs) {
        if (!events || events.length === 0) return [];
        var soonWindowStartMs = nowMs - 20 * 60 * 1000;
        var next30mMs = nowMs + 35 * 60 * 1000;

        var pool = [];
        for (var i = 0; i < events.length; i++) {
            var ev = events[i];
            if (!ev) continue;
            if (ev.statusState === 'in' ||
                (ev.statusState === 'pre' && ev.startTimeMs >= soonWindowStartMs && ev.startTimeMs <= next30mMs)) {
                pool.push(ev);
            }
        }
        if (pool.length === 0) return [];

        function sportTier(ev) {
            var g = ev.sportGroup;
            if (g === 'FÚTBOL' || g === 'BÉISBOL' || g === 'NFL' || g === 'UFC' || g === 'F1') return 0;
            return 1;
        }

        var scored = [];
        for (var s = 0; s < pool.length; s++) {
            var item = pool[s];
            var timeBlock = item.statusState === 'in' ? 0 : 1;
            var sTier = sportTier(item);

            var pts = MARQUEE_LEAGUE_SCORE[item.leagueCode];
            if (pts === undefined) pts = 32;

            if (item.sportGroup === 'FÚTBOL' &&
                (matchesAnyClub(item.homeTeam, MEXICAN_PLAYER_CLUBS) || matchesAnyClub(item.awayTeam, MEXICAN_PLAYER_CLUBS))) {
                pts += 55;
            }
            var metaNorm = G.TitleNormalizer.normalizeSearch(
                (item.leagueName || '') + ' ' + (item.statusDetail || '') + ' ' + (item.homeTeam || '') + ' ' + (item.awayTeam || '')
            );
            if (strContainsAny(metaNorm, BIG_STAGE_KEYWORDS)) {
                pts += 45;
            }
            var homeBig = matchesAnyClub(item.homeTeam, MARQUEE_TEAMS);
            var awayBig = matchesAnyClub(item.awayTeam, MARQUEE_TEAMS);
            if (homeBig && awayBig) pts += 38;
            else if (homeBig || awayBig) pts += 18;

            scored.push({ ev: item, block: timeBlock, tier: sTier, pts: pts });
        }

        scored.sort(function (a, b) {
            if (a.block !== b.block) return a.block - b.block;
            if (a.tier !== b.tier) return a.tier - b.tier;
            if (b.pts !== a.pts) return b.pts - a.pts;
            return (a.ev.startTimeMs || 0) - (b.ev.startTimeMs || 0);
        });

        var out = [];
        for (var k = 0; k < scored.length; k++) out.push(scored[k].ev);
        return out;
    }

    function stopHomeHeroTimer() {
        stopHomeSportBatch();
        if (heroTimer) {
            clearInterval(heroTimer);
            heroTimer = null;
        }
    }

    function renderHomeScreen(container, appState, navController) {
        var el = G.Components.el;
        container.innerHTML = '';
        stopHomeHeroTimer();

        var cfg = appState.state.providerConfig;
        if (!cfg || !cfg.serverUrl || !cfg.username || !cfg.password) {
            var card = el('div');
            card.style.width = '100%';
            card.style.height = '100%';
            card.style.borderRadius = '16px';
            card.style.background = 'linear-gradient(135deg, #14243D, #0B1322)';
            card.style.padding = '36px';
            card.style.display = 'flex';
            card.style.flexDirection = 'column';
            card.style.justifyContent = 'center';

            var k = el('div', '', 'BIENVENIDO A GALLAZOSTV');
            k.style.color = '#E8BD62';
            k.style.fontSize = '11px';
            k.style.fontWeight = '700';
            k.style.letterSpacing = '2px';
            k.style.marginBottom = '12px';
            card.appendChild(k);

            var h = el('div', '', 'Tu próxima historia comienza aquí.');
            h.style.color = '#FFFFFF';
            h.style.fontSize = '32px';
            h.style.fontWeight = '700';
            h.style.marginBottom = '12px';
            card.appendChild(h);

            var sub = el('div', '', 'Conecta tu proveedor Xtream Codes para descubrir estrenos, series y anime que puedas reproducir.');
            sub.style.color = '#9CAAC3';
            sub.style.fontSize = '15px';
            sub.style.marginBottom = '18px';
            card.appendChild(sub);

            var goBtn = el('div', 'btn-gold focusable focusable-gold', 'CONFIGURAR PROVEEDOR');
            goBtn.setAttribute('data-focus-key', 'hero:setup');
            goBtn._dpad = { LEFT: function () { navController.moveFocusToSidebar(); return true; } };
            goBtn.style.width = 'fit-content';
            goBtn.onclick = function () { navController.selectSection(G.MainSection.SETTINGS, true); };
            card.appendChild(goBtn);

            container.appendChild(card);
            return;
        }

        var moviesById = appState.state.movieById || {};
        var seriesById = appState.state.seriesById || {};
        var focusRows = []; // Ordered list of focusable row element arrays for O(1) UP/DOWN/LEFT/RIGHT D-pad!

        var payload = appState.state.homePayload;
        if (!payload && !appState.state.homeLoading &&
            ((appState.state.movies && appState.state.movies.length > 0) || (appState.state.series && appState.state.series.length > 0))) {
            setTimeout(function () { appState.ensureHomeLoaded(false); }, 0);
        }
        var slides = (payload && payload.heroSlides) ? payload.heroSlides : [];
        if (slides.length > 0) {
            var heroSlot = el('div');
            var heroEl = el('div', 'home-hero');
            var heroBg = el('img', 'home-hero-bg');
            heroBg.decoding = 'async';
            heroEl.appendChild(heroBg);

            var scrim = el('div', 'home-hero-scrim');
            var heroEyebrow = el('div', 'home-hero-eyebrow', '');
            var heroTitle = el('div', 'home-hero-title', '');
            var heroOverview = el('div', 'home-hero-overview', '');
            scrim.appendChild(heroEyebrow);
            scrim.appendChild(heroTitle);
            scrim.appendChild(heroOverview);

            var openBtn = el('div', 'btn-gold focusable focusable-gold', '▶  VER DETALLES');
            openBtn.setAttribute('data-focus-key', 'hero:open');
            openBtn.style.width = 'fit-content';
            openBtn.onclick = function () {
                var sIdx = navController.homeContext.heroSlideIndex % slides.length;
                var curSlide = slides[sIdx];
                if (!curSlide) return;
                if (curSlide.mediaType === 'movie') {
                    var m = moviesById[curSlide.providerId];
                    if (m) appState.openMovie(m, G.MainSection.HOME);
                } else {
                    var s = seriesById[curSlide.providerId];
                    if (s) appState.openSeries(s, G.MainSection.HOME);
                }
            };
            scrim.appendChild(openBtn);
            heroEl.appendChild(scrim);

            var heroRowEls = [openBtn];
            var dotEls = [];
            var prevBtn = null;
            var nextBtn = null;
            if (slides.length > 1) {
                var dotsWrap = el('div', 'hero-dots-wrap');
                prevBtn = el('div', 'hero-arrow-btn focusable', '‹');
                prevBtn.setAttribute('data-focus-key', 'hero:prev');
                prevBtn.onclick = function () {
                    navController.homeContext.heroSlideIndex = (navController.homeContext.heroSlideIndex + slides.length - 1) % slides.length;
                    updateHeroInPlace();
                };
                dotsWrap.appendChild(prevBtn);

                for (var di = 0; di < slides.length; di++) {
                    var dEl = el('div', 'hero-dot');
                    dotEls.push(dEl);
                    dotsWrap.appendChild(dEl);
                }

                nextBtn = el('div', 'hero-arrow-btn focusable', '›');
                nextBtn.setAttribute('data-focus-key', 'hero:next');
                nextBtn.onclick = function () {
                    navController.homeContext.heroSlideIndex = (navController.homeContext.heroSlideIndex + 1) % slides.length;
                    updateHeroInPlace();
                };
                dotsWrap.appendChild(nextBtn);
                heroEl.appendChild(dotsWrap);
                heroRowEls.push(prevBtn, nextBtn);
            }

            // Update Hero slide in-place (zero innerHTML destruction, zero focus loss!)
            function updateHeroInPlace() {
                var idx = navController.homeContext.heroSlideIndex % slides.length;
                var slide = slides[idx];
                if (!slide) return;
                if (slide.backdropUrl) {
                    heroBg.style.display = 'block';
                    if (heroBg.getAttribute('data-cur-src') !== slide.backdropUrl) {
                        heroBg.setAttribute('data-cur-src', slide.backdropUrl);
                        heroBg.src = slide.backdropUrl;
                    }
                } else {
                    heroBg.style.display = 'none';
                }
                heroEyebrow.textContent = (slide.mediaType === 'movie' ? 'PELÍCULA DESTACADA' : 'SERIE DESTACADA') + '  ·  ' + (idx + 1) + '/' + slides.length;
                heroTitle.textContent = slide.title || '';
                heroOverview.textContent = slide.overview || '';
                for (var i = 0; i < dotEls.length; i++) {
                    dotEls[i].className = 'hero-dot' + (i === idx ? ' active' : '');
                }
            }
            updateHeroInPlace();
            heroSlot.appendChild(heroEl);
            focusRows.push({ els: heroRowEls, isHero: true });

            if (slides.length > 1) {
                heroTimer = setInterval(function () {
                    if (navController.activeScreen.type !== 'Home') return;
                    if (typeof document !== 'undefined' && document.hidden) return;
                    // Pause auto-slide while user is actively navigating with D-pad
                    if (G._lastUserInputMs && (Date.now() - G._lastUserInputMs) < 8000) return;
                    navController.homeContext.heroSlideIndex = (navController.homeContext.heroSlideIndex + 1) % slides.length;
                    updateHeroInPlace();
                }, 6000);
            }
            container.appendChild(heroSlot);
        } else {
            var fallbackHero = el('div');
            fallbackHero.style.width = '100%';
            fallbackHero.style.height = '148px';
            fallbackHero.style.borderRadius = '14px';
            fallbackHero.style.background = 'linear-gradient(135deg, #14243D, #0B1322)';
            fallbackHero.style.padding = '16px 22px';
            fallbackHero.style.display = 'flex';
            fallbackHero.style.flexDirection = 'column';
            fallbackHero.style.justifyContent = 'center';
            fallbackHero.style.marginBottom = '14px';

            var fk = el('div', '', 'GALLAZOSTV');
            fk.style.color = '#E8BD62';
            fk.style.fontSize = '10px';
            fk.style.fontWeight = '700';
            fk.style.letterSpacing = '2px';
            fk.style.marginBottom = '4px';
            fallbackHero.appendChild(fk);

            var fh = el('div', '', appState.state.homeLoading ? 'Buscando qué ver esta noche…' : 'Una buena historia te está esperando.');
            fh.style.color = '#FFFFFF';
            fh.style.fontSize = '21px';
            fh.style.fontWeight = '700';
            fh.style.marginBottom = '4px';
            fallbackHero.appendChild(fh);

            var fs = el('div', '', 'Explora deportes destacados, estrenos, grandes series y anime disponible en tu catálogo.');
            fs.style.color = '#9CAAC3';
            fs.style.fontSize = '12px';
            fallbackHero.appendChild(fs);
            container.appendChild(fallbackHero);
        }

        // Featured Sports of the Day (deferred until catalog + Home have loaded so initial boot stays fast!)
        var allSportEvents = appState.state.sportEvents || [];
        if (allSportEvents.length === 0 && !appState.state.sportsLoading && !appState.state.isLoadingCatalog && payload) {
            setTimeout(function () {
                if (appState.refreshHomeFeaturedSportsToday) appState.refreshHomeFeaturedSportsToday(false);
                else if (appState.loadHomeFeaturedSports) appState.loadHomeFeaturedSports();
                else appState.refreshSportEvents(false);
            }, 250);
        }
        var featuredSports = selectFeaturedSportsOfTheDay(allSportEvents, Date.now());
        if (featuredSports.length > 0) {
            var spSec = el('div', 'row-section');
            var spHdr = el('div', 'row-header');
            spHdr.appendChild(el('div', 'row-title', '🏆 DEPORTES EN VIVO'));
            spHdr.appendChild(el('div', 'row-subtitle', 'EN VIVO AHORA Y PRÓXIMOS 30 MIN'));
            spSec.appendChild(spHdr);

            var spRow = el('div', 'cards-row');
            spRow.setAttribute('data-scroll-id', 'row-home-sports');

            var spRowEls = [];
            var pendingHomeSportFooters = [];
            var thisHomeBatchGen = homeSportBatchGen;
            featuredSports.forEach(function (ev) {
                var isLiveEv = ev.statusState === 'in';
                var isPostEv = ev.statusState === 'post';
                var fk = 'home:sport:' + ev.id;

                var sCard = el('div', 'sport-event-card home-compact focusable' + (isLiveEv ? ' is-live' : '') + (isPostEv ? ' is-post' : ''));
                sCard.setAttribute('data-focus-key', fk);

                var initHint;
                if (isPostEv) initHint = '✓ Partido finalizado';
                else if (ev.broadcasts && ev.broadcasts.length > 0) initHint = '📡 ' + ev.broadcasts.slice(0, 2).join(' · ');
                else initHint = '📡 Toca para buscar señal';

                var footerNode = null;
                if (G.buildSportCardContent) {
                    footerNode = G.buildSportCardContent(el, sCard, ev, {
                        candidateCount: 0,
                        footerInfo: {
                            text: initHint,
                            color: isPostEv ? '#72819B' : '#8DA2C5'
                        }
                    });
                }
                if (!isPostEv && footerNode && appState.state.liveChannels.length > 0) {
                    pendingHomeSportFooters.push({ ev: ev, footerEl: footerNode });
                }

                sCard.onclick = function () {
                    var fresh = appState.findCandidateChannelsForSportEvent(ev);
                    if (fresh.length === 1 && fresh[0].score >= 180) {
                        G.FocusManager.requestFocusKey('player:play');
                        appState.playLiveChannel(fresh[0].channel, true);
                        return;
                    }
                    // Open Channel Picker Modal IN-PLACE on Home (never jump to Sports section!)
                    var initCands = fresh || [];
                    navController.sportsPicker = {
                        event: ev,
                        candidates: initCands,
                        broadcasts: (ev.broadcasts || []).slice(),
                        searchingWorld: true,
                        lastChannelId: '',
                        focusedChannelId: initCands.length > 0 ? initCands[0].channel.streamId : '',
                        _closing: false,
                        returnHomeKey: fk
                    };
                    var initTargetKey = G.getSportsPickerFocusKey ? G.getSportsPickerFocusKey(navController.sportsPicker) : 'picker:close';
                    G.FocusManager.requestFocusKey(initTargetKey);
                    renderHomeScreen(container, appState, navController);
                    if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
                    var ms = document.getElementById('sports-picker-modal');
                    if (ms && !G.FocusManager.restoreFocus(ms)) {
                        var ff = ms.querySelector('.focusable');
                        if (ff) G.FocusManager.setFocus(ff, true);
                    }
                    appState.resolveWorldwideSportChannels(ev).then(function (res) {
                        var pk = navController.sportsPicker;
                        if (!pk || pk._closing || pk.event.id !== ev.id) return;
                        var hadNone = !pk.candidates || pk.candidates.length === 0;
                        pk.broadcasts = res.broadcasts || pk.broadcasts;
                        if (res.candidates && res.candidates.length > 0) {
                            pk.candidates = res.candidates;
                        }
                        pk.searchingWorld = false;
                        if (navController.activeScreen.type === 'Home' && !(navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW)) {
                            var curKey = G.FocusManager.getCurrentKey() || '';
                            var targetKey = (curKey === 'picker:close' && !hadNone)
                                ? 'picker:close'
                                : (G.getSportsPickerFocusKey ? G.getSportsPickerFocusKey(pk) : 'picker:close');
                            G.FocusManager.requestFocusKey(targetKey);
                            appState.notify();
                        }
                    });
                };
                spRowEls.push(sCard);
                spRow.appendChild(sCard);
            });

            // Non-blocking micro-batched signal count resolution (1 card per tick, never freezes Home!)
            if (pendingHomeSportFooters.length > 0) {
                var hsIdx = 0;
                function stepHomeSportFooter() {
                    if (thisHomeBatchGen !== homeSportBatchGen) return;
                    if (navController.activeScreen.type !== 'Home') return;
                    var job = pendingHomeSportFooters[hsIdx++];
                    if (job && job.footerEl && job.footerEl.parentNode) {
                        var cands = appState.findCandidateChannelsForSportEvent(job.ev);
                        var cnt = cands ? cands.length : 0;
                        if (cnt > 0) {
                            job.footerEl.textContent = cnt === 1
                                ? '📺 1 señal disponible · Pulsa para ver'
                                : ('📺 ' + cnt + ' señales recomendadas');
                            job.footerEl.style.color = '#7DD6A5';
                        }
                    }
                    if (hsIdx < pendingHomeSportFooters.length) {
                        homeSportBatchTimer = setTimeout(stepHomeSportFooter, 24);
                    } else {
                        homeSportBatchTimer = null;
                    }
                }
                homeSportBatchTimer = setTimeout(stepHomeSportFooter, 40);
            }

            var moreCard = el('div', 'home-sport-more-card focusable');
            moreCard.setAttribute('data-focus-key', 'home:sport:more');
            var mIcon = el('div', '', '⚽');
            mIcon.style.fontSize = '22px';
            mIcon.style.marginBottom = '6px';
            moreCard.appendChild(mIcon);
            var mLbl = el('div', '', 'VER TODOS LOS DEPORTES →');
            mLbl.style.color = '#E8BD62';
            mLbl.style.fontSize = '11px';
            mLbl.style.fontWeight = '800';
            moreCard.appendChild(mLbl);
            moreCard.onclick = function () {
                navController.selectSection(G.MainSection.SPORTS, true);
            };
            spRowEls.push(moreCard);
            spRow.appendChild(moreCard);

            focusRows.push({ els: spRowEls });
            spSec.appendChild(spRow);
            container.appendChild(spSec);
        }

        var rows = (payload && payload.rows) ? payload.rows : [];
        var seasonalRows = [];
        var regularRows = [];
        for (var rSplit = 0; rSplit < rows.length; rSplit++) {
            var rItem = rows[rSplit];
            if (rItem && rItem.key && rItem.key.indexOf('seasonal_') === 0) seasonalRows.push(rItem);
            else regularRows.push(rItem);
        }
        var favs = appState.state.favorites || [];
        var favMap = {};
        for (var fi = 0; fi < favs.length; fi++) {
            if (favs[fi] && favs[fi].key) favMap[favs[fi].key] = true;
        }

        function appendEditorialRow(row) {
            var sec = el('div', 'row-section');
            var hdr = el('div', 'row-header');
            hdr.appendChild(el('div', 'row-title', row.title));
            hdr.appendChild(el('div', 'row-subtitle', row.subtitle));
            sec.appendChild(hdr);

            if (!row.items || row.items.length === 0) {
                var emptyBox = el('div', '', row.emptyMessage || 'Sin coincidencias.');
                emptyBox.style.width = '100%';
                emptyBox.style.height = '72px';
                emptyBox.style.borderRadius = '8px';
                emptyBox.style.border = '1px solid rgba(157, 180, 224, 0.161)';
                emptyBox.style.padding = '0 16px';
                emptyBox.style.display = 'flex';
                emptyBox.style.alignItems = 'center';
                emptyBox.style.color = '#9CAAC3';
                emptyBox.style.fontSize = '13px';
                sec.appendChild(emptyBox);
            } else {
                var rowEl = el('div', 'cards-row');
                rowEl.setAttribute('data-scroll-id', 'row-' + row.key);
                var rowCardEls = [];
                var isLowRam = !!appState.state.isLowRamDevice;
                row.items.forEach(function (card) {
                    var isFav = !!favMap[card.mediaType + ':' + card.providerId];
                    var metaParts = [];
                    if (card.year) metaParts.push(card.year);
                    var ratingNum = Number(card.rating) || 0;
                    if (ratingNum > 0) metaParts.push('★ ' + ratingNum.toFixed(1));

                    var cEl = G.Components.createPosterCard({
                        title: card.title,
                        posterUrl: card.posterUrl,
                        subtitle: metaParts.join(' · '),
                        isFavorite: isFav
                    }, function () {
                        if (card.mediaType === 'movie') {
                            var m = moviesById[card.providerId];
                            if (m) appState.openMovie(m, G.MainSection.HOME);
                        } else {
                            var s = seriesById[card.providerId];
                            if (s) appState.openSeries(s, G.MainSection.HOME);
                        }
                    });

                    if (card.mediaType === 'movie' && G.RottenTomatoes) {
                        var imgBox = cEl.querySelector('.poster-img-box');
                        var subEl = cEl.querySelector('.poster-sub');
                        if (imgBox) {
                            var rtBadge = el('span', 'media-rt-badge home-rt-badge');
                            rtBadge.hidden = true;
                            imgBox.appendChild(rtBadge);
                            var providerMovie = moviesById[card.providerId] || {
                                streamId: card.providerId,
                                name: card.title,
                                year: card.year
                            };
                            var tmdbOpt = {
                                title: card.title,
                                original_title: card.originalTitle || '',
                                original_language: card.originalLanguage || '',
                                release_date: card.year || ''
                            };
                            var cachedRt = G.RottenTomatoes.getCachedScore(providerMovie, tmdbOpt);
                            if (cachedRt) {
                                if (G.RottenTomatoes.renderBadgeContent(rtBadge, cachedRt, true) && subEl) {
                                    subEl.textContent = card.year || 'PELÍCULA';
                                }
                            } else if (!isLowRam) {
                                (function (badgeNode, subNode, cardYear, pMovie, tOpt, cardNode) {
                                    G.RottenTomatoes.enqueue(pMovie, tOpt, function (rtScore) {
                                        if (!cardNode.parentNode) return;
                                        if (G.RottenTomatoes.renderBadgeContent(badgeNode, rtScore, true) && subNode) {
                                            subNode.textContent = cardYear || 'PELÍCULA';
                                        }
                                    }, 'normal');
                                })(rtBadge, subEl, card.year, providerMovie, tmdbOpt, cEl);
                            }
                        }
                    }

                    cEl.setAttribute('data-focus-key', 'home:' + row.key + ':' + card.providerId);
                    rowCardEls.push(cEl);
                    rowEl.appendChild(cEl);
                });
                focusRows.push({ els: rowCardEls });
                sec.appendChild(rowEl);
            }
            container.appendChild(sec);
        }

        // 1) Seasonal special row(s) first (e.g. Navidad)
        for (var sri = 0; sri < seasonalRows.length; sri++) {
            appendEditorialRow(seasonalRows[sri]);
        }

        // 2) Continue Watching (TUS ÚLTIMOS 5) right below seasonal specials
        var cw = appState.state.continueWatching || [];
        if (cw.length > 0) {
            var cwSec = el('div', 'row-section');
            var cwHdr = el('div', 'row-header');
            cwHdr.appendChild(el('div', 'row-title', 'CONTINUAR VIENDO'));
            cwHdr.appendChild(el('div', 'row-subtitle', 'TUS ÚLTIMOS 5'));
            cwSec.appendChild(cwHdr);

            var cwRow = el('div', 'cards-row');
            cwRow.setAttribute('data-scroll-id', 'row-home-cw');
            var cwSlice = cw.slice(0, 5);
            var cwCardEls = [];
            var cwRmEls = [];
            cwSlice.forEach(function (entry, cwIdx) {
                var col = el('div');
                col.style.position = 'relative';
                col.style.flexShrink = '0';

                var cwIsMovie = entry.type === 'movie';
                var cwMediaType = cwIsMovie ? 'movie' : 'series';
                var cwTargetId = cwIsMovie ? entry.id : (entry.seriesId || entry.id);
                var cwCatalogItem = cwIsMovie ? moviesById[entry.id] : seriesById[entry.seriesId];
                var cwCachedMeta = (G.TmdbCacheStore && cwTargetId) ? G.TmdbCacheStore.loadMetadata(cwMediaType, cwTargetId) : null;
                var cwPosterUrl = (cwCachedMeta && cwCachedMeta.posterUrl) ||
                    entry.poster ||
                    (cwCatalogItem && (cwIsMovie ? cwCatalogItem.streamIcon : cwCatalogItem.cover)) ||
                    '';
                var cwYearHint = (cwCatalogItem && cwCatalogItem.year) || '';
                var cwRawTitle = (cwCatalogItem && cwCatalogItem.name) || entry.title || '';

                var card = G.Components.createPosterCard({
                    title: entry.title,
                    posterUrl: cwPosterUrl,
                    subtitle: entry.subtitle,
                    fallbackPosterLoader: function () {
                        return appState.resolvePosterFallback(cwMediaType, cwTargetId, cwRawTitle, cwYearHint);
                    }
                }, function () {
                    if (entry.type === 'movie') {
                        var m = moviesById[entry.id];
                        if (m) appState.openMovie(m, G.MainSection.HOME);
                    } else {
                        var s = seriesById[entry.seriesId];
                        if (s) appState.openSeries(s, G.MainSection.HOME, entry.seasonNumber || 1, entry.episodeId || entry.id);
                    }
                });
                card.setAttribute('data-focus-key', 'cw:' + entry.key);
                cwCardEls.push(card);
                col.appendChild(card);

                var rmBtn = el('div', 'focusable', '×');
                rmBtn.setAttribute('data-focus-key', 'cwrm:' + entry.key);
                cwRmEls.push(rmBtn);
                rmBtn.style.position = 'absolute';
                rmBtn.style.top = '6px';
                rmBtn.style.right = '6px';
                rmBtn.style.width = '24px';
                rmBtn.style.height = '24px';
                rmBtn.style.borderRadius = '12px';
                rmBtn.style.backgroundColor = 'rgba(5, 10, 20, 0.84)';
                rmBtn.style.border = '1px solid rgba(255,255,255,0.35)';
                rmBtn.style.color = '#FFFFFF';
                rmBtn.style.fontSize = '14px';
                rmBtn.style.fontWeight = '700';
                rmBtn.style.display = 'flex';
                rmBtn.style.alignItems = 'center';
                rmBtn.style.justifyContent = 'center';
                rmBtn.style.cursor = 'pointer';
                rmBtn.onclick = function (e) {
                    if (e && e.stopPropagation) e.stopPropagation();
                    appState.removeContinueWatching(entry.type, entry.id);
                };
                col.appendChild(rmBtn);

                var prog = (entry.durationMs > 0 && entry.positionMs > 0)
                    ? Math.max(2, Math.min(100, Math.round((entry.positionMs / entry.durationMs) * 100)))
                    : 2;
                var bar = el('div');
                bar.style.width = '124px';
                bar.style.height = '4px';
                bar.style.borderRadius = '4px';
                bar.style.backgroundColor = 'rgba(255, 255, 255, 0.18)';
                bar.style.marginTop = '4px';
                bar.style.overflow = 'hidden';
                var fill = el('div');
                fill.style.width = prog + '%';
                fill.style.height = '100%';
                fill.style.backgroundColor = '#E8BD62';
                bar.appendChild(fill);
                col.appendChild(bar);

                cwRow.appendChild(col);
            });
            focusRows.push({ els: cwCardEls, rmEls: cwRmEls });
            cwSec.appendChild(cwRow);
            container.appendChild(cwSec);
        }

        // 3) Remaining curated rows (CINE, Películas semanal, Series nuevas/populares, Anime)
        for (var rri = 0; rri < regularRows.length; rri++) {
            appendEditorialRow(regularRows[rri]);
        }

        // Wire O(1) deterministic D-pad across ALL Home rows (ZERO querySelectorAll / getBoundingClientRect scan!)
        for (var fri = 0; fri < focusRows.length; fri++) {
            (function (rowIdx) {
                var rowObj = focusRows[rowIdx];
                var els = rowObj.els;
                var rmEls = rowObj.rmEls || null;
                var prevRow = rowIdx > 0 ? focusRows[rowIdx - 1] : null;
                var nextRow = rowIdx + 1 < focusRows.length ? focusRows[rowIdx + 1] : null;

                function focusInRow(targetRow, colIdx) {
                    if (!targetRow || !targetRow.els || targetRow.els.length === 0) return;
                    if (targetRow.isHero) {
                        container.scrollTop = 0;
                        G.FocusManager.setFocus(targetRow.els[0], true);
                        return;
                    }
                    var tEl = targetRow.els[Math.min(colIdx, targetRow.els.length - 1)];
                    if (tEl) G.FocusManager.setFocus(tEl);
                }

                for (var ci = 0; ci < els.length; ci++) {
                    (function (colIdx, elNode) {
                        elNode._dpad = {
                            LEFT: function () {
                                if (colIdx === 0) navController.moveFocusToSidebar();
                                else G.FocusManager.setFocus(els[colIdx - 1]);
                                return true;
                            },
                            RIGHT: function () {
                                if (colIdx + 1 < els.length) G.FocusManager.setFocus(els[colIdx + 1]);
                                return true;
                            },
                            UP: function () {
                                if (rmEls && rmEls[colIdx]) {
                                    G.FocusManager.setFocus(rmEls[colIdx]);
                                    return true;
                                }
                                if (prevRow) focusInRow(prevRow, colIdx);
                                else container.scrollTop = 0;
                                return true;
                            },
                            DOWN: function () {
                                if (nextRow) focusInRow(nextRow, colIdx);
                                return true;
                            }
                        };
                        if (rmEls && rmEls[colIdx]) {
                            var rmNode = rmEls[colIdx];
                            rmNode._dpad = {
                                DOWN: function () {
                                    G.FocusManager.setFocus(elNode);
                                    return true;
                                },
                                UP: function () {
                                    if (prevRow) focusInRow(prevRow, colIdx);
                                    return true;
                                },
                                LEFT: function () {
                                    if (colIdx === 0) navController.moveFocusToSidebar();
                                    else G.FocusManager.setFocus(els[colIdx - 1]);
                                    return true;
                                },
                                RIGHT: function () {
                                    if (colIdx + 1 < els.length) G.FocusManager.setFocus(els[colIdx + 1]);
                                    return true;
                                }
                            };
                        }
                    })(ci, els[ci]);
                }
            })(fri);
        }

        // In-place Sports Channel Picker Modal when opened from Home Featured Sports (never leaves Home!)
        if (navController.sportsPicker && navController.sportsPicker.event && G.renderSportsPickerModal) {
            G.renderSportsPickerModal(container, container, appState, navController, function () {
                var pk = navController.sportsPicker;
                if (!pk || pk._closing) return;
                pk._closing = true;
                var retKey = pk.returnHomeKey || (pk.event ? ('home:sport:' + pk.event.id) : 'hero:open');
                navController.sportsPicker = null;
                navController._closeSportsPicker = null;
                G.FocusManager.requestFocusKey(retKey);
                renderHomeScreen(container, appState, navController);
                if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
                if (!G.FocusManager.restoreFocus(container)) {
                    G.FocusManager.focusByKey('hero:open', container);
                }
            }, 'home-overlay');
        }
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.renderHomeScreen = renderHomeScreen;
    global.Gallazos.stopHomeHeroTimer = stopHomeHeroTimer;
})(typeof window !== 'undefined' ? window : globalThis);
