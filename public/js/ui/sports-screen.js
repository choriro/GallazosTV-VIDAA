(function (global) {
    'use strict';

    var G = global.Gallazos;
    var sportsCandidateCache = { channelsRef: null, epgSize: -1, map: {} };
    var footerBatchRenderId = 0;
    var footerBatchTimer = null;

    function cancelFooterBatch() {
        footerBatchRenderId++;
        if (footerBatchTimer) {
            clearTimeout(footerBatchTimer);
            footerBatchTimer = null;
        }
    }

    function formatCardFooter(ev, isPost, candidateCount) {
        if (isPost) return { text: '✓ Partido finalizado', color: '#72819B' };
        if (candidateCount === 1) return { text: '📺 1 señal disponible · Pulsa para ver', color: '#7DD6A5' };
        if (candidateCount > 1) return { text: '📺 ' + candidateCount + ' señales recomendadas', color: '#7DD6A5' };
        if (ev.broadcasts && ev.broadcasts.length > 0) return { text: '📡 ' + ev.broadcasts.slice(0, 3).join(' · '), color: '#8DA2C5' };
        return { text: '📡 Toca para buscar señal', color: '#8DA2C5' };
    }

    function getCachedCandidates(appState, ev, onlyIfCached) {
        var chs = appState.state.liveChannels || [];
        var epgKeys = Object.keys(appState.state.epgByChannel || {}).length;
        if (sportsCandidateCache.channelsRef !== chs || sportsCandidateCache.epgSize !== epgKeys) {
            sportsCandidateCache.channelsRef = chs;
            sportsCandidateCache.epgSize = epgKeys;
            sportsCandidateCache.map = {};
        }
        var bKey = (ev.broadcasts && ev.broadcasts.length) ? ev.broadcasts.join(',') : '';
        var cacheKey = ev.id + '|' + bKey;
        if (!sportsCandidateCache.map.hasOwnProperty(cacheKey)) {
            if (onlyIfCached) return null;
            sportsCandidateCache.map[cacheKey] = appState.findCandidateChannelsForSportEvent(ev);
        }
        return sportsCandidateCache.map[cacheKey];
    }

    function pad2(n) {
        return n < 10 ? '0' + n : String(n);
    }

    // Include games starting within the next hour (+5m cushion) AND games up to 20m past scheduled start
    // that ESPN still marks as "pre" before actual kickoff (exact 1:1 Android TV 1048f80).
    function isStartingWithinHour(ev, nowMs) {
        return ev.statusState === 'pre' &&
            ev.startTimeMs >= (nowMs - 20 * 60 * 1000) &&
            ev.startTimeMs <= (nowMs + 65 * 60 * 1000);
    }

    function getFilters(nowMs) {
        return [
            { key: 'EN VIVO', label: 'EN VIVO', predicate: function (ev) { return ev.statusState === 'in' || isStartingWithinHour(ev, nowMs); } },
            { key: 'TODOS', label: 'TODOS', predicate: function () { return true; } },
            { key: 'FÚTBOL', label: 'FÚTBOL', predicate: function (ev) { return ev.sportGroup === 'FÚTBOL'; } },
            { key: 'NFL', label: 'NFL', predicate: function (ev) { return ev.sportGroup === 'NFL'; } },
            { key: 'NBA', label: 'NBA', predicate: function (ev) { return ev.sportGroup === 'NBA'; } },
            { key: 'BÉISBOL', label: 'BÉISBOL', predicate: function (ev) { return ev.sportGroup === 'BÉISBOL'; } },
            { key: 'NHL', label: 'NHL', predicate: function (ev) { return ev.sportGroup === 'NHL'; } },
            { key: 'UFC', label: 'UFC / MMA', predicate: function (ev) { return ev.sportGroup === 'UFC'; } },
            { key: 'F1', label: 'FÓRMULA 1', predicate: function (ev) { return ev.sportGroup === 'F1'; } },
            { key: 'NCAA', label: 'NCAA', predicate: function (ev) { return ev.sportGroup === 'NCAA'; } },
            { key: 'TENIS', label: 'TENIS', predicate: function (ev) { return ev.sportGroup === 'TENIS'; } },
            { key: 'RUGBY', label: 'RUGBY', predicate: function (ev) { return ev.sportGroup === 'RUGBY'; } }
        ];
    }

    function leaguePriority(code) {
        var map = {
            // Special international tournaments headline at the very top when active
            'fifa.world': 0,
            'conmebol.america': 1,
            'concacaf.gold': 2,
            'uefa.euro': 3,
            'wbc': 4,
            'caribbean_series': 5,
            'fifa.cwc': 6,
            'uefa.champions': 7,
            'concacaf.nations.league': 8, 'concacaf.leagues.cup': 8,
            'fifa.worldq.concacaf': 9, 'fifa.worldq.conmebol': 9, 'fifa.worldq.uefa': 9,
            'uefa.nations': 10,
            'uefa.europa': 11,
            'eng.1': 12, 'eng.fa': 12, 'eng.league_cup': 12,
            'esp.1': 13, 'esp.copa_del_rey': 13,
            'ita.1': 14, 'ita.coppa_italia': 14,
            'por.1': 15,
            'gre.1': 16,
            'mex.1': 17,
            'nfl': 18,
            'nba': 19,
            'mlb': 20,
            'lmp': 21,
            'lmb': 22,
            'nhl': 23,
            'ufc': 24,
            'f1': 25,
            'college-football': 26,
            'mens-college-basketball': 27,
            'ger.1': 28,
            'fra.1': 29,
            'usa.1': 30, 'concacaf.champions': 30, 'conmebol.libertadores': 30, 'fifa.friendly': 30,
            'atp': 31, 'wta': 31,
            '267979': 32
        };
        return map[code] !== undefined ? map[code] : 99;
    }

    function stateOrder(st) {
        if (st === 'in') return 0;
        if (st === 'pre') return 1;
        return 2;
    }

    function buildSections(list, keyPrefix, superHeader) {
        var groupMap = {};
        var groupKeys = [];
        for (var i = 0; i < list.length; i++) {
            var ev = list[i];
            var gk = ev.leagueCode + '||' + ev.leagueName;
            if (!groupMap[gk]) {
                groupMap[gk] = { leagueCode: ev.leagueCode, leagueTitle: ev.leagueName, items: [] };
                groupKeys.push(gk);
            }
            groupMap[gk].items.push(ev);
        }

        var sections = [];
        for (var gi = 0; gi < groupKeys.length; gi++) {
            var grp = groupMap[groupKeys[gi]];
            grp.items.sort(function (a, b) {
                var ra = stateOrder(a.statusState);
                var rb = stateOrder(b.statusState);
                if (ra !== rb) return ra - rb;
                return (a.startTimeMs || 0) - (b.startTimeMs || 0);
            });
            var hasLive = false;
            var hasUpcoming = false;
            var earliestPre = Infinity;
            for (var ii = 0; ii < grp.items.length; ii++) {
                var it = grp.items[ii];
                if (it.statusState === 'in') hasLive = true;
                if (it.statusState === 'pre') {
                    hasUpcoming = true;
                    if (it.startTimeMs < earliestPre) earliestPre = it.startTimeMs;
                }
            }
            sections.push({
                keyPrefix: keyPrefix,
                superHeader: null,
                leagueCode: grp.leagueCode,
                leagueTitle: grp.leagueTitle,
                hasLive: hasLive,
                hasUpcoming: hasUpcoming,
                earliestUpcomingMs: earliestPre,
                priority: leaguePriority(grp.leagueCode),
                items: grp.items
            });
        }

        sections.sort(function (a, b) {
            var ra = a.hasLive ? 0 : (a.hasUpcoming ? 1 : 2);
            var rb = b.hasLive ? 0 : (b.hasUpcoming ? 1 : 2);
            if (ra !== rb) return ra - rb;
            if (a.priority !== b.priority) return a.priority - b.priority;
            if (a.earliestUpcomingMs !== b.earliestUpcomingMs) return a.earliestUpcomingMs - b.earliestUpcomingMs;
            return a.leagueTitle < b.leagueTitle ? -1 : (a.leagueTitle > b.leagueTitle ? 1 : 0);
        });

        if (superHeader && sections.length > 0) {
            sections[0].superHeader = superHeader;
        }
        return sections;
    }

    function getDayPrefix(startTimeMs) {
        if (!startTimeMs || startTimeMs <= 0) return 'HOY';
        var nowD = new Date();
        var evD = new Date(startTimeMs);
        var nowStart = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate()).getTime();
        var evStart = new Date(evD.getFullYear(), evD.getMonth(), evD.getDate()).getTime();
        var diffDays = Math.round((evStart - nowStart) / (24 * 60 * 60 * 1000));
        if (diffDays === 0) return 'HOY';
        if (diffDays === 1) return 'MAÑANA';
        if (diffDays === -1) return 'AYER';
        return pad2(evD.getDate()) + '/' + pad2(evD.getMonth() + 1);
    }

    function computeGroupedSections(events, selectedFilter, filters, nowMs) {
        if (selectedFilter === 'EN VIVO') {
            var liveList = events.filter(function (e) { return e.statusState === 'in'; });
            var nextHourList = events.filter(function (e) { return isStartingWithinHour(e, nowMs); });
            return buildSections(liveList, 'live', null).concat(
                buildSections(nextHourList, 'next1h', '⏱ PRÓXIMOS EN LA SIGUIENTE HORA')
            );
        }
        var activeFilter = filters[0];
        for (var i = 0; i < filters.length; i++) {
            if (filters[i].key === selectedFilter) { activeFilter = filters[i]; break; }
        }
        return buildSections(events.filter(activeFilter.predicate), selectedFilter, null);
    }

    function findFirstEventId(sections) {
        for (var i = 0; i < sections.length; i++) {
            if (sections[i].items && sections[i].items.length > 0) return sections[i].items[0].id;
        }
        return null;
    }

    function containsEventId(sections, eventId) {
        if (!eventId) return false;
        for (var i = 0; i < sections.length; i++) {
            var items = sections[i].items || [];
            for (var j = 0; j < items.length; j++) {
                if (items[j].id === eventId) return true;
            }
        }
        return false;
    }

    var BLANK_PIXEL_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

    function buildTeamSide(el, name, logoUrl, sideCls) {
        var side = el('div', 'sport-side ' + sideCls);
        var logoBox = el('div', 'sport-logo-box');
        if (logoUrl) {
            var img = el('img', 'sport-team-logo');
            img.decoding = 'async';
            img.alt = '';
            img.src = BLANK_PIXEL_GIF;
            img.setAttribute('data-lazy-src', logoUrl);
            img.onerror = function () {
                if (img.getAttribute('data-lazy-src')) return;
                var mono = el('div', 'sport-team-mono', String(name || '?').trim().slice(0, 2).toUpperCase());
                if (img.parentNode) img.parentNode.replaceChild(mono, img);
            };
            logoBox.appendChild(img);
        } else {
            logoBox.appendChild(el('div', 'sport-team-mono', String(name || '?').trim().slice(0, 2).toUpperCase()));
        }
        side.appendChild(logoBox);
        side.appendChild(el('div', 'sport-team-name', name || ''));
        return side;
    }

    function hasValidScore(v) {
        return v !== undefined && v !== null && String(v).trim() !== '';
    }

    function buildSportCardContent(el, card, ev, opts) {
        opts = opts || {};
        var isLive = ev.statusState === 'in';
        var isPost = ev.statusState === 'post';
        var dayPrefix = getDayPrefix(ev.startTimeMs);
        var timeLabel = ev.startTimeMs > 0 ? G.TimeAndEpgUtils.formatClock(ev.startTimeMs) : '--:--';

        // 1. Header: League (top-left) + Match status pill (top-right)
        var hdr = el('div', 'sport-card-hdr');
        hdr.appendChild(el('div', 'sport-card-league', (ev.leagueName || '').toUpperCase()));
        var pillCls = 'sport-status-pill ' + (isLive ? 'live' : (isPost ? 'post' : 'pre'));
        var pillTxt = isLive ? '● EN VIVO' : (isPost ? 'FINAL' : dayPrefix);
        hdr.appendChild(el('div', pillCls, pillTxt));
        card.appendChild(hdr);

        // 2. Horizontal Scoreboard: Home (left) | Score + Clock/Period (center) | Away (right)
        var board = el('div', 'sport-scoreboard');
        board.appendChild(buildTeamSide(el, ev.homeTeam, ev.homeLogo, 'sport-side-home'));

        var center = el('div', 'sport-score-center');
        var detailClean = ev.statusDetail ? String(ev.statusDetail).trim() : '';
        var showScores = (isLive || isPost) && (hasValidScore(ev.homeScore) || hasValidScore(ev.awayScore));
        if (showScores) {
            var hStr = hasValidScore(ev.homeScore) ? String(ev.homeScore).trim() : '0';
            var aStr = hasValidScore(ev.awayScore) ? String(ev.awayScore).trim() : '0';

            var scoreRow = el('div', 'sport-score-row');
            scoreRow.appendChild(el('span', 'sport-score-val' + (isLive ? ' is-live' : ' is-post'), hStr));
            scoreRow.appendChild(el('span', 'sport-score-sep' + (isLive ? ' is-live' : ' is-post'), '-'));
            scoreRow.appendChild(el('span', 'sport-score-val' + (isLive ? ' is-live' : ' is-post'), aStr));
            center.appendChild(scoreRow);

            var centerSub = isLive ? (detailClean || 'EN JUEGO') : (detailClean || dayPrefix);
            center.appendChild(el('div', 'sport-center-sub ' + (isLive ? 'live' : 'post'), centerSub));
        } else {
            var mainCenterText = isLive ? 'VS' : timeLabel;
            center.appendChild(el('div', 'sport-center-clock ' + (isLive ? 'live' : 'pre'), mainCenterText));

            var subCenterText = isLive ? (detailClean || 'EN JUEGO') : 'VS';
            center.appendChild(el('div', 'sport-center-sub ' + (isLive ? 'live' : 'pre'), subCenterText));
        }
        board.appendChild(center);

        board.appendChild(buildTeamSide(el, ev.awayTeam, ev.awayLogo, 'sport-side-away'));
        card.appendChild(board);

        // 3. Footer: Broadcast availability (secondary info)
        var fInfo = opts.footerInfo || formatCardFooter(ev, isPost, opts.candidateCount || 0);
        var footerEl = el('div', 'sport-card-footer', fInfo.text);
        footerEl.style.color = fInfo.color;
        card.appendChild(footerEl);
        return footerEl;
    }

    function getSportsPickerFocusKey(picker) {
        if (!picker) return 'picker:close';
        var cands = picker.candidates || [];
        if (cands.length > 0) {
            var targetId = picker.focusedChannelId || picker.lastChannelId || '';
            if (targetId) {
                for (var i = 0; i < cands.length; i++) {
                    if (cands[i].channel && cands[i].channel.streamId === targetId) {
                        return 'picker:ch:' + targetId;
                    }
                }
            }
            return 'picker:ch:' + cands[0].channel.streamId;
        }
        return 'picker:empty:first';
    }

    function renderSportsPickerModal(parentEl, container, appState, navController, onCloseCb, extraBackdropClass) {
        var el = G.Components.el;
        var picker = navController.sportsPicker;
        if (!picker || !picker.event || picker._closing) {
            navController._closeSportsPicker = null;
            return null;
        }
        var activeEv = picker.event;
        var backdrop = el('div', 'sports-picker-backdrop' + (extraBackdropClass ? (' ' + extraBackdropClass) : ''));
        backdrop.id = 'sports-picker-backdrop';

        function closePicker() {
            if (!navController.sportsPicker || navController.sportsPicker._closing) return;
            if (typeof onCloseCb === 'function') {
                onCloseCb();
            } else {
                navController.sportsPicker._closing = true;
                navController.sportsPicker = null;
                navController._closeSportsPicker = null;
                appState.notify();
            }
        }
        navController._closeSportsPicker = closePicker;

        backdrop.onclick = function (e) {
            if (e.target === backdrop) closePicker();
        };

        var modal = el('div', 'sports-picker-modal');
        modal.id = 'sports-picker-modal';
        modal.onclick = function (e) { if (e && e.stopPropagation) e.stopPropagation(); };

        // Header
        var hdrRow = el('div', 'sports-picker-hdr');
        var hdrLeft = el('div');
        hdrLeft.style.flex = '1';
        hdrLeft.style.minWidth = '0';

        var pLeague = el('div', '', activeEv.leagueName.toUpperCase());
        pLeague.style.color = '#E8BD62';
        pLeague.style.fontSize = '10px';
        pLeague.style.fontWeight = '700';
        pLeague.style.letterSpacing = '1.6px';
        hdrLeft.appendChild(pLeague);

        var pTitle = el('div', '', activeEv.awayTeam + ' vs ' + activeEv.homeTeam);
        pTitle.style.color = '#FFFFFF';
        pTitle.style.fontSize = '18px';
        pTitle.style.fontWeight = '700';
        pTitle.style.whiteSpace = 'nowrap';
        pTitle.style.overflow = 'hidden';
        pTitle.style.textOverflow = 'ellipsis';
        hdrLeft.appendChild(pTitle);

        if (picker.broadcasts && picker.broadcasts.length > 0) {
            var pTv = el('div', '', 'TV mundial: ' + picker.broadcasts.slice(0, 10).join(' · '));
            pTv.style.color = '#9EB0CE';
            pTv.style.fontSize = '11px';
            pTv.style.marginTop = '2px';
            hdrLeft.appendChild(pTv);
        }

        if (picker.searchingWorld) {
            var spinRow = el('div');
            spinRow.style.display = 'flex';
            spinRow.style.flexDirection = 'row';
            spinRow.style.alignItems = 'center';
            spinRow.style.marginTop = '4px';
            spinRow.appendChild(el('span', 'sports-spinner'));
            var spinTxt = el('span', '', 'Buscando señales mundiales (MX / USA / UK / España / Portugal)…');
            spinTxt.style.color = '#E8BD62';
            spinTxt.style.fontSize = '10px';
            spinRow.appendChild(spinTxt);
            hdrLeft.appendChild(spinRow);
        }
        hdrRow.appendChild(hdrLeft);

        var closeBtn = el('div', 'sports-picker-close focusable', '✕ CERRAR');
        closeBtn.setAttribute('data-focus-key', 'picker:close');
        closeBtn.onclick = closePicker;
        hdrRow.appendChild(closeBtn);
        modal.appendChild(hdrRow);

        var guideChannel = appState.findEventGuideChannel();
        var candidates = picker.candidates || [];

        if (candidates.length === 0) {
            var msg = el('div', '', picker.searchingWorld
                ? 'Buscando canales compatibles en tu lista de TV en vivo…'
                : 'No encontramos un canal automático para este partido. Puedes revisar la Guía de Eventos (Canal 01) o abrir TV en vivo.');
            msg.style.color = '#9CAAC3';
            msg.style.fontSize = '13px';
            msg.style.marginBottom = '12px';
            modal.appendChild(msg);

            var actRow = el('div');
            actRow.style.display = 'flex';
            actRow.style.flexDirection = 'row';
            actRow.style.alignItems = 'center';

            var emptyBtns = [];
            if (guideChannel) {
                var guideBtn = el('div', 'sports-pill-btn selected focusable', '📺 VER GUÍA DE EVENTOS (CANAL 01)');
                guideBtn.setAttribute('data-focus-key', 'picker:empty:first');
                guideBtn.style.marginRight = '10px';
                guideBtn.onclick = function () {
                    picker.lastChannelId = '';
                    G.FocusManager.requestFocusKey('player:play');
                    appState.playLiveChannel(guideChannel, true);
                };
                emptyBtns.push(guideBtn);
                actRow.appendChild(guideBtn);
            }

            var openLiveBtn = el('div', 'sports-pill-btn focusable' + (!guideChannel ? ' selected' : ''), 'ABRIR TV EN VIVO');
            openLiveBtn.setAttribute('data-focus-key', guideChannel ? 'picker:open-live' : 'picker:empty:first');
            openLiveBtn.onclick = function () {
                navController.sportsPicker = null;
                navController._closeSportsPicker = null;
                navController.selectSection(G.MainSection.LIVE, true);
            };
            emptyBtns.push(openLiveBtn);
            actRow.appendChild(openLiveBtn);

            emptyBtns.forEach(function (b, bIdx) {
                b._dpad = {
                    UP: function () { G.FocusManager.focusByKey('picker:close', modal); return true; },
                    DOWN: function () { return true; },
                    LEFT: function () {
                        if (bIdx > 0) G.FocusManager.setFocus(emptyBtns[bIdx - 1]);
                        return true;
                    },
                    RIGHT: function () {
                        if (bIdx + 1 < emptyBtns.length) G.FocusManager.setFocus(emptyBtns[bIdx + 1]);
                        return true;
                    }
                };
            });
            closeBtn._dpad = {
                UP: function () { return true; },
                LEFT: function () { return true; },
                RIGHT: function () { return true; },
                DOWN: function () {
                    if (emptyBtns[0]) G.FocusManager.setFocus(emptyBtns[0]);
                    return true;
                }
            };
            modal.appendChild(actRow);
        } else {
            var listLbl = el('div', '', 'SEÑALES ENCONTRADAS EN TU CATÁLOGO (' + candidates.length + '):');
            listLbl.style.color = '#F3C96C';
            listLbl.style.fontSize = '11px';
            listLbl.style.fontWeight = '700';
            listLbl.style.letterSpacing = '1.2px';
            listLbl.style.marginBottom = '8px';
            listLbl.style.flexShrink = '0';
            modal.appendChild(listLbl);

            var pList = el('div', 'sports-picker-list');
            pList.setAttribute('data-scroll-id', 'sports-picker-list');
            var rowEls = [];

            candidates.forEach(function (cand, cIdx) {
                var row = el('div', 'sports-picker-row focusable');
                // Stable per-streamId focus key (never collides with picker:first when list reorders or transitions 0 -> N!)
                var rk = 'picker:ch:' + cand.channel.streamId;
                row.setAttribute('data-focus-key', rk);
                row.setAttribute('data-stream-id', cand.channel.streamId);

                if (cand.channel.streamIcon && /^https?:\/\//i.test(cand.channel.streamIcon)) {
                    var icon = el('img');
                    icon.decoding = 'async';
                    icon.setAttribute('data-lazy-src', cand.channel.streamIcon);
                    icon.style.width = '30px';
                    icon.style.height = '30px';
                    icon.style.borderRadius = '5px';
                    icon.style.objectFit = 'contain';
                    icon.style.marginRight = '10px';
                    icon.style.flexShrink = '0';
                    icon.onerror = function () { icon.style.display = 'none'; };
                    row.appendChild(icon);
                }

                var txtCol = el('div');
                txtCol.style.flex = '1';
                txtCol.style.minWidth = '0';
                var chName = el('div', '', cand.channel.name);
                chName.style.color = '#FFFFFF';
                chName.style.fontSize = '14px';
                chName.style.fontWeight = '700';
                chName.style.whiteSpace = 'nowrap';
                chName.style.overflow = 'hidden';
                chName.style.textOverflow = 'ellipsis';
                txtCol.appendChild(chName);

                var sub = el('div', '', cand.categoryName + ' · ' + cand.reason);
                sub.style.color = '#9EB0CE';
                sub.style.fontSize = '11px';
                sub.style.whiteSpace = 'nowrap';
                sub.style.overflow = 'hidden';
                sub.style.textOverflow = 'ellipsis';
                txtCol.appendChild(sub);
                row.appendChild(txtCol);

                row.appendChild(el('div', 'sports-picker-ver', '▶ VER'));

                row._dpad = {
                    LEFT: function () { return true; },
                    RIGHT: function () { return true; },
                    UP: function () {
                        if (cIdx === 0) G.FocusManager.focusByKey('picker:close', modal);
                        else G.FocusManager.setFocus(rowEls[cIdx - 1]);
                        return true;
                    },
                    DOWN: function () {
                        if (cIdx + 1 < rowEls.length) G.FocusManager.setFocus(rowEls[cIdx + 1]);
                        return true;
                    }
                };

                row.onclick = function () {
                    picker.lastChannelId = cand.channel.streamId;
                    picker.focusedChannelId = cand.channel.streamId;
                    G.FocusManager.requestFocusKey('player:play');
                    appState.playLiveChannel(cand.channel, true);
                };

                rowEls.push(row);
                pList.appendChild(row);
            });

            closeBtn._dpad = {
                UP: function () { return true; },
                LEFT: function () { return true; },
                RIGHT: function () { return true; },
                DOWN: function () {
                    if (rowEls[0]) G.FocusManager.setFocus(rowEls[0]);
                    return true;
                }
            };
            modal.appendChild(pList);
        }

        backdrop.appendChild(modal);
        parentEl.appendChild(backdrop);
        return modal;
    }

    function renderSportsScreen(container, appState, navController) {
        var el = G.Components.el;
        cancelFooterBatch();
        var thisRenderId = footerBatchRenderId;
        container.innerHTML = '';

        var ctx = navController.sportsContext;
        var events = appState.state.sportEvents || [];
        var loading = !!appState.state.sportsLoading;

        // Auto-load full 28-league 2-day schedule + preload Live TV catalog on entering Sports
        if (!loading) {
            setTimeout(function () { appState.refreshSportEvents(false); }, 0);
        } else if (appState.state.liveChannels.length === 0 && !appState.state.isLoadingCatalog) {
            setTimeout(function () { appState.refreshCatalogs(appState.state.providerConfig); }, 0);
        }

        var nowMs = Date.now();
        var filters = getFilters(nowMs);
        var selectedFilter = ctx.selectedFilter || 'EN VIVO';
        var groupedSections = computeGroupedSections(events, selectedFilter, filters, nowMs);

        var root = el('div', 'sports-container');

        // Zone 1: Left Vertical Sports Categories Rail (190px, unified with Live/Movies/Series)
        var catRail = el('div', 'sports-cat-rail');
        catRail.appendChild(el('div', 'g-cat-rail-title', 'DEPORTES'));

        var catList = el('div', 'sports-cat-list');
        catList.setAttribute('data-scroll-id', 'sports-cat-list');

        function selectFilterAndEnterGames(filterKey) {
            var changed = ctx.selectedFilter !== filterKey;
            ctx.lastFocusedFilter = filterKey;

            if (!changed) {
                var sameTargetId = containsEventId(groupedSections, ctx.lastFocusedEventId)
                    ? ctx.lastFocusedEventId
                    : findFirstEventId(groupedSections);
                if (sameTargetId) {
                    ctx.lastActiveZone = 2;
                    ctx.lastFocusedEventId = sameTargetId;
                    ctx.lastTargetKey = 'sports:ev:' + sameTargetId;
                    G.FocusManager.focusByKey('sports:ev:' + sameTargetId, container);
                } else {
                    ctx.lastActiveZone = 1;
                }
                return;
            }

            var savedCatScroll = catList.scrollTop;
            ctx.selectedFilter = filterKey;
            ctx.lastFocusedEventId = '';
            ctx.lastTargetKey = 'sports:cat:' + filterKey;

            var targetSections = computeGroupedSections(events, filterKey, filters, Date.now());
            var targetEvId = findFirstEventId(targetSections);

            if (targetEvId) {
                ctx.lastActiveZone = 2;
                ctx.lastFocusedEventId = targetEvId;
                ctx.lastTargetKey = 'sports:ev:' + targetEvId;
                G.FocusManager.requestFocusKey('sports:ev:' + targetEvId);
            } else {
                ctx.lastActiveZone = 1;
                G.FocusManager.requestFocusKey('sports:cat:' + filterKey);
            }
            renderSportsScreen(container, appState, navController);
            var newCatList = container.querySelector('.sports-cat-list');
            if (newCatList) newCatList.scrollTop = savedCatScroll;
            var rz = container.querySelector('.sports-right-zone');
            if (rz) rz.scrollTop = 0;
            if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
            G.FocusManager.restoreFocus(container);
        }

        var catKeys = [];
        filters.forEach(function (f, fIdx) {
            var count = 0;
            for (var ei = 0; ei < events.length; ei++) {
                if (f.predicate(events[ei])) count++;
            }
            var isLiveCat = f.key === 'EN VIVO' && count > 0;
            var fk = 'sports:cat:' + f.key;
            catKeys.push(fk);

            var item = G.Components.createCategoryItem({
                label: f.label,
                selected: selectedFilter === f.key,
                count: count,
                isAccentLive: isLiveCat,
                focusKey: fk,
                onClick: function () { selectFilterAndEnterGames(f.key); }
            });
            item._dpad = {
                LEFT: function () {
                    navController.moveFocusToSidebar();
                    return true;
                },
                RIGHT: function () {
                    selectFilterAndEnterGames(f.key);
                    return true;
                },
                UP: function () {
                    if (fIdx > 0) G.FocusManager.focusByKey('sports:cat:' + filters[fIdx - 1].key, container);
                    return true;
                },
                DOWN: function () {
                    if (fIdx + 1 < filters.length) {
                        G.FocusManager.focusByKey('sports:cat:' + filters[fIdx + 1].key, container);
                    } else {
                        G.FocusManager.focusByKey('sports:refresh', container);
                    }
                    return true;
                }
            };
            catList.appendChild(item);
        });
        catRail.appendChild(catList);

        var refreshWrap = el('div', 'sports-refresh-wrap');
        var refreshBtn = G.Components.createCategoryItem({
            label: loading ? 'ACTUALIZANDO…' : '↻ ACTUALIZAR',
            selected: false,
            isGoldLabel: true,
            focusKey: 'sports:refresh',
            onClick: function () {
                G.FocusManager.requestFocusKey('sports:refresh');
                appState.refreshSportEvents(true);
            }
        });
        refreshBtn._dpad = {
            LEFT: function () { navController.moveFocusToSidebar(); return true; },
            RIGHT: function () {
                var targetId = containsEventId(groupedSections, ctx.lastFocusedEventId)
                    ? ctx.lastFocusedEventId
                    : findFirstEventId(groupedSections);
                if (targetId) {
                    ctx.lastActiveZone = 2;
                    ctx.lastFocusedEventId = targetId;
                    G.FocusManager.focusByKey('sports:ev:' + targetId, container);
                }
                return true;
            },
            UP: function () {
                G.FocusManager.focusByKey(catKeys[catKeys.length - 1], container);
                return true;
            },
            DOWN: function () { return true; }
        };
        refreshWrap.appendChild(refreshBtn);
        catRail.appendChild(refreshWrap);
        root.appendChild(catRail);

        // Zone 2: Right Grouped-by-League Event Cards
        var rightZone = el('div', 'sports-right-zone');
        rightZone.setAttribute('data-scroll-id', 'sports-right-zone');

        function openEventPicker(ev, freshCandidates) {
            var initCands = freshCandidates || [];
            navController.sportsPicker = {
                event: ev,
                candidates: initCands,
                broadcasts: (ev.broadcasts || []).slice(),
                searchingWorld: true,
                lastChannelId: '',
                focusedChannelId: initCands.length > 0 ? initCands[0].channel.streamId : '',
                _closing: false
            };
            G.FocusManager.requestFocusKey(getSportsPickerFocusKey(navController.sportsPicker));
            renderSportsScreen(container, appState, navController);
            if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
            var modalScope = document.getElementById('sports-picker-modal');
            if (modalScope && !G.FocusManager.restoreFocus(modalScope)) {
                var firstF = modalScope.querySelector('.focusable');
                if (firstF) G.FocusManager.setFocus(firstF, true);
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
                if (navController.activeScreen.type === 'Sports' && !(navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW)) {
                    var curKey = G.FocusManager.getCurrentKey() || '';
                    var targetKey = (curKey === 'picker:close' && !hadNone)
                        ? 'picker:close'
                        : getSportsPickerFocusKey(pk);
                    G.FocusManager.requestFocusKey(targetKey);
                    renderSportsScreen(container, appState, navController);
                    if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
                    var ms = document.getElementById('sports-picker-modal');
                    if (ms && !G.FocusManager.restoreFocus(ms)) {
                        var ff = ms.querySelector('.focusable');
                        if (ff) G.FocusManager.setFocus(ff, true);
                    }
                }
            });
        }

        if (loading && events.length === 0) {
            var loadBox = el('div');
            loadBox.style.width = '100%';
            loadBox.style.height = '100%';
            loadBox.style.display = 'flex';
            loadBox.style.flexDirection = 'column';
            loadBox.style.alignItems = 'center';
            loadBox.style.justifyContent = 'center';
            loadBox.appendChild(el('div', 'sports-spinner-lg'));
            var lt = el('div', '', 'Cargando partidos en vivo y programación de hoy…');
            lt.style.color = '#9CAAC3';
            lt.style.fontSize = '14px';
            loadBox.appendChild(lt);
            rightZone.appendChild(loadBox);
        } else if (groupedSections.length === 0) {
            var emptyBox = el('div');
            emptyBox.style.width = '100%';
            emptyBox.style.height = '100%';
            emptyBox.style.display = 'flex';
            emptyBox.style.alignItems = 'center';
            var et = el('div', '', selectedFilter === 'EN VIVO'
                ? 'No hay partidos en vivo en este momento. Selecciona "TODOS" o cualquier deporte a la izquierda.'
                : 'No hay partidos programados en esta categoría para hoy y mañana.');
            et.style.color = '#9CAAC3';
            et.style.fontSize = '15px';
            emptyBox.appendChild(et);
            rightZone.appendChild(emptyBox);
        } else {
            // 3 cards per row on TV / Desktop (>= 900px screen width), 2 cols on narrower screens (1:1 Android TV 1048f80)
            var vwNow = window.innerWidth || 1920;
            var cols = vwNow >= 900 ? 3 : 2;

            var flatGridRows = [];
            var pendingFooterJobs = [];
            var syncCardBudget = 3;
            var rightFrag = document.createDocumentFragment();

            groupedSections.forEach(function (section) {
                if (section.superHeader) {
                    rightFrag.appendChild(el('div', 'sports-super-header', section.superHeader));
                }

                var lHdr = el('div', 'sports-league-header');
                lHdr.appendChild(el('div', 'sports-league-title', section.leagueTitle.toUpperCase()));
                if (section.hasLive) {
                    lHdr.appendChild(el('div', 'sports-league-live-pill', '● EN VIVO'));
                }
                lHdr.appendChild(el('div', 'sports-league-count', String(section.items.length)));
                rightFrag.appendChild(lHdr);

                for (var rStart = 0; rStart < section.items.length; rStart += cols) {
                    (function (rowItems, flatRowIdx) {
                    var rowEl = el('div', 'sports-cards-row');
                    var rowCardEls = [];

                    rowItems.forEach(function (ev, colIdx) {
                        var isLive = ev.statusState === 'in';
                        var isPost = ev.statusState === 'post';
                        var cachedOrNow = null;
                        if (!isPost) {
                            cachedOrNow = getCachedCandidates(appState, ev, true);
                            if (cachedOrNow === null && syncCardBudget > 0) {
                                syncCardBudget--;
                                cachedOrNow = getCachedCandidates(appState, ev, false);
                            }
                        }
                        var candidateCount = cachedOrNow ? cachedOrNow.length : 0;

                        var slot = el('div', 'sports-card-slot');
                        var card = el('div', 'sport-event-card focusable' + (isLive ? ' is-live' : '') + (isPost ? ' is-post' : ''));
                        card.setAttribute('data-focus-key', 'sports:ev:' + ev.id);

                        var fInfo = formatCardFooter(ev, isPost, candidateCount);
                        var footerEl = buildSportCardContent(el, card, ev, {
                            candidateCount: candidateCount,
                            footerInfo: fInfo
                        });

                        if (!isPost && cachedOrNow === null && appState.state.liveChannels.length > 0) {
                            pendingFooterJobs.push({ ev: ev, footerEl: footerEl });
                        }

                        card._dpad = {
                            LEFT: function () {
                                if (colIdx === 0) {
                                    ctx.lastActiveZone = 1;
                                    G.FocusManager.focusByKey('sports:cat:' + selectedFilter, container);
                                    return true;
                                }
                                G.FocusManager.setFocus(rowCardEls[colIdx - 1]);
                                return true;
                            },
                            RIGHT: function () {
                                // STRICT rightmost clamp per row/league: NEVER jump diagonally to another row/league!
                                if (colIdx === rowCardEls.length - 1) return true;
                                G.FocusManager.setFocus(rowCardEls[colIdx + 1]);
                                return true;
                            },
                            UP: function () {
                                if (flatRowIdx > 0) {
                                    var prevRow = flatGridRows[flatRowIdx - 1];
                                    var targetPrev = prevRow[Math.min(colIdx, prevRow.length - 1)];
                                    if (targetPrev) {
                                        if (flatRowIdx - 1 === 0) rightZone.scrollTop = 0;
                                        G.FocusManager.setFocus(targetPrev);
                                    }
                                }
                                return true;
                            },
                            DOWN: function () {
                                if (flatRowIdx + 1 < flatGridRows.length) {
                                    var nextRow = flatGridRows[flatRowIdx + 1];
                                    var targetNext = nextRow[Math.min(colIdx, nextRow.length - 1)];
                                    if (targetNext) G.FocusManager.setFocus(targetNext);
                                }
                                return true;
                            }
                        };

                        card.onclick = function () {
                            if (isPost) return;
                            ctx.lastFocusedEventId = ev.id;
                            ctx.lastActiveZone = 2;
                            ctx.lastTargetKey = 'sports:ev:' + ev.id;
                            var fresh = getCachedCandidates(appState, ev, false);
                            if (fresh.length === 1 && fresh[0].score >= 180) {
                                G.FocusManager.requestFocusKey('player:play');
                                appState.playLiveChannel(fresh[0].channel, true);
                            } else {
                                openEventPicker(ev, fresh);
                            }
                        };

                        rowCardEls.push(card);
                        slot.appendChild(card);
                        rowEl.appendChild(slot);
                    });

                    // Pad incomplete rows with empty flex slots so cards keep exact column width
                    for (var sp = rowItems.length; sp < cols; sp++) {
                        rowEl.appendChild(el('div', 'sports-card-slot'));
                    }

                    flatGridRows.push(rowCardEls);
                    rightFrag.appendChild(rowEl);
                    })(section.items.slice(rStart, rStart + cols), flatGridRows.length);
                }
            });
            rightZone.appendChild(rightFrag);

            if (pendingFooterJobs.length > 0) {
                var jobIdx = 0;
                function processFooterChunk() {
                    if (thisRenderId !== footerBatchRenderId) return;
                    if (navController.activeScreen.type !== 'Sports') return;
                    var end = Math.min(jobIdx + 2, pendingFooterJobs.length);
                    for (; jobIdx < end; jobIdx++) {
                        var job = pendingFooterJobs[jobIdx];
                        var cands = getCachedCandidates(appState, job.ev, false);
                        var info = formatCardFooter(job.ev, false, cands ? cands.length : 0);
                        if (job.footerEl.textContent !== info.text) job.footerEl.textContent = info.text;
                        job.footerEl.style.color = info.color;
                    }
                    if (jobIdx < pendingFooterJobs.length) {
                        footerBatchTimer = setTimeout(processFooterChunk, 24);
                    } else {
                        footerBatchTimer = null;
                    }
                }
                footerBatchTimer = setTimeout(processFooterChunk, 32);
            }
        }
        root.appendChild(rightZone);

        // Channel Picker Modal (kept open across fullscreen stream playback!)
        renderSportsPickerModal(root, container, appState, navController, function () {
            var pk = navController.sportsPicker;
            if (!pk || pk._closing) return;
            pk._closing = true;
            var returnEvId = (pk.event && pk.event.id) || ctx.lastFocusedEventId;
            navController.sportsPicker = null;
            navController._closeSportsPicker = null;
            ctx.lastActiveZone = 2;
            if (returnEvId) {
                ctx.lastFocusedEventId = returnEvId;
                G.FocusManager.requestFocusKey('sports:ev:' + returnEvId);
            }
            renderSportsScreen(container, appState, navController);
            if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
            G.FocusManager.restoreFocus(container);
        }, '');

        container.appendChild(root);
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.renderSportsScreen = renderSportsScreen;
    global.Gallazos.renderSportsPickerModal = renderSportsPickerModal;
    global.Gallazos.getSportsPickerFocusKey = getSportsPickerFocusKey;
    global.Gallazos.buildSportCardContent = buildSportCardContent;
    global.Gallazos.stopSportsFooterBatch = cancelFooterBatch;
})(typeof window !== 'undefined' ? window : globalThis);
