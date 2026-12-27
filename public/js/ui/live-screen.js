(function (global) {
    'use strict';

    var G = global.Gallazos;
    var liveEpgDebounceTimer = null;

    function pad2(n) {
        return n < 10 ? '0' + n : String(n);
    }

    function renderLiveScreen(container, appState, navController, playerController) {
        var el = G.Components.el;
        if (liveEpgDebounceTimer) {
            clearTimeout(liveEpgDebounceTimer);
            liveEpgDebounceTimer = null;
        }
        container.innerHTML = '';

        var layout = el('div', 'live-container');

        // Pre-indexed O(1) Live Favorites & Category Counts (no per-render O(N) full scan)
        var liveFavMap = {};
        var liveFavCount = 0;
        (appState.state.favorites || []).forEach(function (f) {
            if (f.type === 'live' && !liveFavMap[f.id]) {
                liveFavMap[f.id] = true;
                liveFavCount++;
            }
        });
        var channelCountsByCat = appState.state.liveChannelCountsByCat || {};
        var liveChannelsByCat = appState.state.liveChannelsByCat || {};

        function getChannelsForCatSync(catId) {
            if (catId === 'all') return appState.state.liveChannels || [];
            if (catId === 'favs') {
                return (appState.state.liveChannels || []).filter(function (c) { return !!liveFavMap[c.streamId]; });
            }
            return liveChannelsByCat[catId] || [];
        }

        // Left: Categories Rail (190px, unified with Sports/Movies/Series)
        var catRail = el('div', 'live-cat-rail');
        catRail.appendChild(el('div', 'g-cat-rail-title', 'CATEGORÍAS'));

        var catList = el('div', 'live-cat-list');
        catList.setAttribute('data-scroll-id', 'live-cat-list');
        var allCats = [
            { id: 'favs', name: '★ FAVORITOS', count: liveFavCount, isGoldLabel: liveFavCount > 0 },
            { id: 'all', name: 'TODOS LOS CANALES', count: (appState.state.liveChannels || []).length, isGoldLabel: false }
        ].concat((appState.state.liveCategories || []).map(function (c) {
            return { id: c.id, name: c.name, count: channelCountsByCat[c.id] || 0, isGoldLabel: false };
        }));

        allCats.forEach(function (cat, catIdx) {
            var id = cat.id;
            var label = cat.name;
            var selected = navController.liveContext.activeCategoryId === id;
            function enterCat() {
                var changed = navController.liveContext.activeCategoryId !== id;
                navController.liveContext.lastFocusedCategoryId = id;

                if (!changed) {
                    var lastId = navController.liveContext.lastFocusedChannelId;
                    if (lastId && G.FocusManager.focusByKey('live:ch:' + lastId, container)) {
                        navController.liveContext.lastActiveZone = 2;
                        return;
                    }
                    var actCh = appState.state.activeLiveChannel;
                    if (actCh && G.FocusManager.focusByKey('live:ch:' + actCh.streamId, container)) {
                        navController.liveContext.lastActiveZone = 2;
                        return;
                    }
                    var firstChEl = container.querySelector('[data-focus-key^="live:ch:"]');
                    if (firstChEl) {
                        navController.liveContext.lastActiveZone = 2;
                        G.FocusManager.setFocus(firstChEl);
                        return;
                    }
                    // Empty category: keep focus strictly on this category (never escape to sidebar!)
                    navController.liveContext.lastActiveZone = 1;
                    G.FocusManager.focusByKey('live:cat:' + id, container);
                    return;
                }

                var savedCatScroll = catList.scrollTop;
                navController.liveContext.activeCategoryId = id;
                navController.liveContext._renderLimit = 45;
                var list = getChannelsForCatSync(id);
                var activeChNow = appState.state.activeLiveChannel;
                var activeInCat = activeChNow && (
                    id === 'all' ||
                    (id === 'favs' && !!liveFavMap[activeChNow.streamId]) ||
                    activeChNow.categoryId === id
                );
                var targetCh = activeInCat ? activeChNow : list[0];
                if (targetCh) {
                    navController.liveContext.lastActiveZone = 2;
                    navController.liveContext.lastFocusedChannelId = targetCh.streamId;
                    G.FocusManager.requestFocusKey('live:ch:' + targetCh.streamId);
                } else {
                    navController.liveContext.lastActiveZone = 1;
                    G.FocusManager.requestFocusKey('live:cat:' + id);
                }
                renderLiveScreen(container, appState, navController, playerController);
                var newCatList = container.querySelector('.live-cat-list');
                if (newCatList) newCatList.scrollTop = savedCatScroll;
                if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
                G.FocusManager.restoreFocus(container);
            }
            var btn = G.Components.createCategoryItem({
                label: label,
                selected: selected,
                count: cat.count,
                isGoldLabel: cat.isGoldLabel,
                focusKey: 'live:cat:' + id,
                onClick: enterCat
            });
            btn._dpad = {
                UP: function () {
                    if (catIdx === 0) {
                        G.FocusManager.focusByKey('live:search', container);
                    } else {
                        G.FocusManager.focusByKey('live:cat:' + allCats[catIdx - 1].id, container);
                    }
                    return true;
                },
                DOWN: function () {
                    if (catIdx + 1 < allCats.length) {
                        G.FocusManager.focusByKey('live:cat:' + allCats[catIdx + 1].id, container);
                    }
                    return true;
                },
                LEFT: function () {
                    navController.moveFocusToSidebar();
                    return true;
                },
                RIGHT: function () {
                    enterCat();
                    return true;
                }
            };
            catList.appendChild(btn);
        });
        catRail.appendChild(catList);
        layout.appendChild(catRail);

        // Right Zone
        var rightZone = el('div', 'live-right-zone');

        // Top Row (216px): Search + Now Playing Card | 384x216 Live Preview
        var topRow = el('div', 'live-top-row');
        var infoCol = el('div', 'live-info-col');

        var searchField = G.Components.createTvSafeTextField(
            '',
            navController.liveContext.searchQuery,
            'Buscar canal o programa en la próxima hora…',
            false,
            true,
            function (val) {
                navController.liveContext.searchQuery = val;
                renderLiveScreen(container, appState, navController, playerController);
            }
        );
        var searchRow = searchField.querySelector('.tv-safe-field-row');
        if (searchRow) {
            searchRow.setAttribute('data-focus-key', 'live:search');
            searchRow._dpad = {
                UP: function () { return true; },
                LEFT: function () {
                    navController.liveContext.lastActiveZone = 1;
                    G.FocusManager.focusByKey('live:cat:' + (navController.liveContext.activeCategoryId || 'all'), container);
                    return true;
                },
                RIGHT: function () {
                    if (!G.FocusManager.focusByKey('live:fav-btn', container)) {
                        G.FocusManager.focusByKey('live:preview', container);
                    }
                    return true;
                },
                DOWN: function () {
                    var firstCh = container.querySelector('[data-focus-key^="live:ch:"]');
                    if (firstCh) G.FocusManager.setFocus(firstCh);
                    else G.FocusManager.focusByKey('live:cat:' + (navController.liveContext.activeCategoryId || 'all'), container);
                    return true;
                }
            };
        }
        infoCol.appendChild(searchField);

        var activeCh = appState.state.activeLiveChannel;
        var now = Date.now();
        var chEpg = activeCh ? (appState.state.epgByChannel[activeCh.streamId] || []) : [];
        var curProg = chEpg.filter(function (p) { return p.startMs <= now && now < p.endMs; })[0];
        var nextProg = chEpg.filter(function (p) { return p.startMs > now; })[0];
        var progFrac = (curProg && curProg.endMs > curProg.startMs)
            ? Math.max(0, Math.min(100, Math.round(((now - curProg.startMs) / (curProg.endMs - curProg.startMs)) * 100)))
            : 0;

        var progCard = el('div', 'live-program-card');
        var topInfo = el('div');
        var raRow = el('div');
        raRow.style.display = 'flex';
        raRow.style.flexDirection = 'row';
        raRow.style.alignItems = 'center';
        raRow.style.justifyContent = 'space-between';

        var raLbl = el('div', '', 'REPRODUCIENDO AHORA');
        raLbl.style.color = '#E8BD62';
        raLbl.style.fontSize = '10px';
        raLbl.style.fontWeight = '700';
        raLbl.style.letterSpacing = '1.6px';
        raRow.appendChild(raLbl);

        if (activeCh) {
            var isFavCh = !!liveFavMap[activeCh.streamId];
            var favBtn = el('div', 'live-fav-btn focusable' + (isFavCh ? ' is-fav' : ''), isFavCh ? '★ EN FAVORITOS' : '☆ FAVORITO');
            favBtn.setAttribute('data-focus-key', 'live:fav-btn');
            favBtn._dpad = {
                UP: function () { G.FocusManager.focusByKey('live:search', container); return true; },
                LEFT: function () {
                    navController.liveContext.lastActiveZone = 1;
                    G.FocusManager.focusByKey('live:cat:' + (navController.liveContext.activeCategoryId || 'all'), container);
                    return true;
                },
                RIGHT: function () { G.FocusManager.focusByKey('live:preview', container); return true; },
                DOWN: function () {
                    var firstCh = container.querySelector('[data-focus-key^="live:ch:"]');
                    if (firstCh) G.FocusManager.setFocus(firstCh);
                    return true;
                }
            };
            favBtn.onclick = function () {
                G.FocusManager.requestFocusKey('live:fav-btn');
                appState.toggleFavorite({
                    key: 'live:' + activeCh.streamId,
                    type: 'live',
                    id: activeCh.streamId,
                    name: activeCh.name,
                    poster: activeCh.streamIcon,
                    categoryId: activeCh.categoryId
                });
            };
            raRow.appendChild(favBtn);
        }
        topInfo.appendChild(raRow);

        var chNameEl = el('div', '', activeCh ? activeCh.name : 'Sin canal seleccionado');
        chNameEl.style.color = '#FFFFFF';
        chNameEl.style.fontSize = '17px';
        chNameEl.style.fontWeight = '700';
        chNameEl.style.whiteSpace = 'nowrap';
        chNameEl.style.overflow = 'hidden';
        chNameEl.style.textOverflow = 'ellipsis';
        topInfo.appendChild(chNameEl);

        var hasErr = !!playerController.state.errorText;
        var stEl = el('div', '', hasErr ? playerController.state.errorText : (playerController.state.statusText || ''));
        stEl.id = 'live-player-status-text';
        stEl.style.color = hasErr ? '#FF8A8A' : '#D9E4F7';
        stEl.style.fontSize = '11px';
        stEl.style.whiteSpace = 'nowrap';
        stEl.style.overflow = 'hidden';
        stEl.style.textOverflow = 'ellipsis';
        topInfo.appendChild(stEl);

        var curTitleEl = el('div', '', curProg ? curProg.title : 'Transmisión en directo');
        curTitleEl.style.color = '#9CAAC3';
        curTitleEl.style.fontSize = '12px';
        curTitleEl.style.marginTop = '3px';
        curTitleEl.style.whiteSpace = 'nowrap';
        curTitleEl.style.overflow = 'hidden';
        curTitleEl.style.textOverflow = 'ellipsis';
        topInfo.appendChild(curTitleEl);
        progCard.appendChild(topInfo);

        var botInfo = el('div');
        var bar = el('div');
        bar.style.width = '100%';
        bar.style.height = '4px';
        bar.style.borderRadius = '4px';
        bar.style.backgroundColor = '#293650';
        bar.style.overflow = 'hidden';
        var fill = el('div');
        fill.style.width = progFrac + '%';
        fill.style.height = '100%';
        fill.style.backgroundColor = '#E8BD62';
        bar.appendChild(fill);
        botInfo.appendChild(bar);

        var timesRow = el('div');
        timesRow.style.display = 'flex';
        timesRow.style.justifyContent = 'space-between';
        timesRow.style.marginTop = '3px';
        timesRow.style.fontSize = '10px';
        timesRow.style.color = '#72819B';
        timesRow.appendChild(el('span', '', curProg ? G.TimeAndEpgUtils.formatClock(curProg.startMs) : '--:--'));
        timesRow.appendChild(el('span', '', curProg ? G.TimeAndEpgUtils.formatClock(curProg.endMs) : '--:--'));
        botInfo.appendChild(timesRow);

        var nextEl = el('div', '', nextProg ? ('SIGUIENTE · ' + G.TimeAndEpgUtils.formatClock(nextProg.startMs) + ' · ' + nextProg.title) : 'Pulsa OK sobre el canal activo para pantalla completa');
        nextEl.style.color = '#DCE4F2';
        nextEl.style.fontSize = '11px';
        nextEl.style.whiteSpace = 'nowrap';
        nextEl.style.overflow = 'hidden';
        nextEl.style.textOverflow = 'ellipsis';
        botInfo.appendChild(nextEl);
        progCard.appendChild(botInfo);
        infoCol.appendChild(progCard);
        topRow.appendChild(infoCol);

        // Preview Box (384x216)
        var previewBox = el('div', 'live-preview-box focusable');
        previewBox.id = 'live-preview-box';
        previewBox.setAttribute('data-focus-key', 'live:preview');
        previewBox._dpad = {
            UP: function () { return true; },
            RIGHT: function () { return true; },
            LEFT: function () {
                if (!G.FocusManager.focusByKey('live:fav-btn', container)) {
                    G.FocusManager.focusByKey('live:search', container);
                }
                return true;
            },
            DOWN: function () {
                var firstCh = container.querySelector('[data-focus-key^="live:ch:"]');
                if (firstCh) G.FocusManager.setFocus(firstCh);
                return true;
            }
        };
        if (!(navController.playerActive && navController.playbackMode === G.PlaybackMode.LIVE_PREVIEW && activeCh)) {
            var pIcon = el('div', '', '▶');
            pIcon.style.color = '#E8BD62';
            pIcon.style.fontSize = '26px';
            previewBox.appendChild(pIcon);
            var pTitle = el('div', '', 'VISTA PREVIA');
            pTitle.style.color = '#E8BD62';
            pTitle.style.fontSize = '11px';
            pTitle.style.fontWeight = '700';
            pTitle.style.letterSpacing = '1.8px';
            pTitle.style.marginTop = '6px';
            previewBox.appendChild(pTitle);
            var pSub = el('div', '', 'Selecciona un canal para comenzar');
            pSub.style.color = '#AAB8D0';
            pSub.style.fontSize = '12px';
            previewBox.appendChild(pSub);
        }
        previewBox.onclick = function () {
            if (activeCh) appState.playLiveChannel(activeCh, true);
        };
        topRow.appendChild(previewBox);
        rightZone.appendChild(topRow);

        // Filter Channels using O(1) category index when no search query
        var q = G.TitleNormalizer.normalizeSearch(navController.liveContext.searchQuery);
        var words = q ? q.split(' ').filter(function (w) { return w.length > 0; }) : [];
        var horizon = now + 60 * 60 * 1000;
        var baseCatChannels = getChannelsForCatSync(navController.liveContext.activeCategoryId || 'all');
        var filtered = words.length === 0 ? baseCatChannels : baseCatChannels.filter(function (ch) {
            var nameNorm = G.TitleNormalizer.normalizeSearch(ch.name);
            if (words.every(function (w) { return nameNorm.indexOf(w) !== -1; })) return true;
            var evs = appState.state.epgByChannel[ch.streamId] || [];
            return evs.some(function (ev) {
                if (ev.endMs <= now || ev.startMs > horizon) return false;
                var evNorm = G.TitleNormalizer.normalizeSearch((ev.title || '') + ' ' + (ev.description || ''));
                return words.every(function (w) { return evNorm.indexOf(w) !== -1; });
            });
        });

        // Headers
        var hdrs = el('div', 'live-epg-headers');
        var chHdr = el('div', '', 'CANALES (' + filtered.length + ')');
        chHdr.style.width = '38%';
        chHdr.style.color = '#8293B2';
        chHdr.style.fontSize = '11px';
        chHdr.style.fontWeight = '700';
        chHdr.style.letterSpacing = '1.4px';
        chHdr.style.marginRight = '10px';
        hdrs.appendChild(chHdr);

        var epgHdr = el('div', '', 'PROGRAMACIÓN EPG (EN EMISIÓN / SIGUIENTE)');
        epgHdr.style.width = '62%';
        epgHdr.style.color = '#8293B2';
        epgHdr.style.fontSize = '11px';
        epgHdr.style.fontWeight = '700';
        epgHdr.style.letterSpacing = '1.4px';
        hdrs.appendChild(epgHdr);
        rightZone.appendChild(hdrs);

        // Synchronized Channels + EPG List
        var listEl = el('div', 'live-epg-list');
        listEl.setAttribute('data-scroll-id', 'live-epg-list');
        var renderLimit = navController.liveContext._renderLimit || 45;
        var visibleSlice = filtered.slice(0, renderLimit);
        // 350ms debounce before EPG prefetch so fast D-pad channel/category scrolling stays silky smooth
        var epgBatchSlice = visibleSlice.slice(0, 12);
        liveEpgDebounceTimer = setTimeout(function () {
            liveEpgDebounceTimer = null;
            if (navController.activeScreen && navController.activeScreen.type === 'Live') {
                appState.prefetchVisibleEpg(epgBatchSlice);
            }
        }, 350);

        var listFrag = document.createDocumentFragment();
        visibleSlice.forEach(function (ch, idx) {
            var isSelected = activeCh && activeCh.streamId === ch.streamId;
            var pair = el('div', 'live-epg-row-pair');

            var chBtn = el('div', 'live-channel-btn focusable' + (isSelected ? ' active' : ''));
            chBtn.setAttribute('data-focus-key', 'live:ch:' + ch.streamId);
            chBtn._dpad = {
                LEFT: function () {
                    navController.liveContext.lastActiveZone = 1;
                    G.FocusManager.focusByKey('live:cat:' + (navController.liveContext.activeCategoryId || 'all'), container);
                    return true;
                },
                RIGHT: function () {
                    return true;
                },
                UP: function () {
                    if (idx === 0) {
                        G.FocusManager.focusByKey('live:search', container);
                        return true;
                    }
                    G.FocusManager.focusByKey('live:ch:' + visibleSlice[idx - 1].streamId, container);
                    return true;
                },
                DOWN: function () {
                    if (idx + 1 < visibleSlice.length) {
                        G.FocusManager.focusByKey('live:ch:' + visibleSlice[idx + 1].streamId, container);
                    } else if (visibleSlice.length < filtered.length) {
                        navController.liveContext._renderLimit = visibleSlice.length + 45;
                        G.FocusManager.requestFocusKey('live:ch:' + filtered[idx + 1].streamId);
                        renderLiveScreen(container, appState, navController, playerController);
                        if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
                        G.FocusManager.restoreFocus(container);
                    }
                    return true;
                }
            };
            var numEl = el('span', '', pad2(idx + 1));
            numEl.style.color = '#E8BD62';
            numEl.style.fontSize = '11px';
            numEl.style.fontWeight = '700';
            numEl.style.marginRight = '8px';
            chBtn.appendChild(numEl);

            if (ch.streamIcon && /^https?:\/\//i.test(ch.streamIcon)) {
                var logo = el('img');
                logo.decoding = 'async';
                logo.setAttribute('data-lazy-src', ch.streamIcon);
                logo.style.width = '28px';
                logo.style.height = '28px';
                logo.style.borderRadius = '4px';
                logo.style.objectFit = 'contain';
                logo.style.marginRight = '8px';
                logo.onerror = function () { logo.style.display = 'none'; };
                chBtn.appendChild(logo);
            }
            var cName = el('span', '', ch.name);
            cName.style.color = isSelected ? '#FFFFFF' : '#DCE3F2';
            cName.style.fontSize = '14px';
            cName.style.whiteSpace = 'nowrap';
            cName.style.overflow = 'hidden';
            cName.style.textOverflow = 'ellipsis';
            chBtn.appendChild(cName);

            chBtn.onclick = function () {
                navController.liveContext.lastFocusedChannelId = ch.streamId;
                navController.liveContext.lastActiveZone = 2;
                if (isSelected) {
                    G.FocusManager.requestFocusKey('player:play');
                    appState.playLiveChannel(ch, true);
                } else {
                    G.FocusManager.requestFocusKey('live:ch:' + ch.streamId);
                    appState.playLiveChannel(ch, false);
                }
            };
            chBtn.ondblclick = function () {
                navController.liveContext.lastFocusedChannelId = ch.streamId;
                navController.liveContext.lastActiveZone = 2;
                G.FocusManager.requestFocusKey('player:play');
                appState.playLiveChannel(ch, true);
            };
            pair.appendChild(chBtn);

            // EPG Timeline Row
            var epgRow = el('div', 'epg-timeline-row');
            epgRow.appendChild(el('div', 'epg-now-line'));
            var progs = appState.state.epgByChannel[ch.streamId] || [];
            var cur = progs.filter(function (p) { return p.startMs <= now && now < p.endMs; })[0];
            var nxt = progs.filter(function (p) { return p.startMs > now; })[0];

            if (cur) {
                var pct = (cur.endMs > cur.startMs)
                    ? Math.max(2, Math.min(100, Math.round(((now - cur.startMs) / (cur.endMs - cur.startMs)) * 100)))
                    : 2;
                var txtRow = el('div');
                txtRow.style.display = 'flex';
                txtRow.style.flexDirection = 'row';
                txtRow.style.alignItems = 'center';
                var curTxt = el('div', '', G.TimeAndEpgUtils.formatClock(cur.startMs) + '–' + G.TimeAndEpgUtils.formatClock(cur.endMs) + ' · ' + cur.title);
                curTxt.style.color = '#EDF3FF';
                curTxt.style.fontSize = '12px';
                curTxt.style.fontWeight = '600';
                curTxt.style.flex = '1.1';
                curTxt.style.whiteSpace = 'nowrap';
                curTxt.style.overflow = 'hidden';
                curTxt.style.textOverflow = 'ellipsis';
                txtRow.appendChild(curTxt);
                if (nxt) {
                    var nxtTxt = el('div', '', 'Sig ' + G.TimeAndEpgUtils.formatClock(nxt.startMs) + ' · ' + nxt.title);
                    nxtTxt.style.color = '#9CAAC3';
                    nxtTxt.style.fontSize = '11px';
                    nxtTxt.style.flex = '0.9';
                    nxtTxt.style.marginLeft = '10px';
                    nxtTxt.style.whiteSpace = 'nowrap';
                    nxtTxt.style.overflow = 'hidden';
                    nxtTxt.style.textOverflow = 'ellipsis';
                    txtRow.appendChild(nxtTxt);
                }
                epgRow.appendChild(txtRow);

                var eBar = el('div');
                eBar.style.width = '100%';
                eBar.style.height = '3px';
                eBar.style.borderRadius = '2px';
                eBar.style.backgroundColor = 'rgba(255,255,255,0.14)';
                var eFill = el('div');
                eFill.style.width = pct + '%';
                eFill.style.height = '100%';
                eFill.style.backgroundColor = '#E8BD62';
                eBar.appendChild(eFill);
                epgRow.appendChild(eBar);
            } else {
                var noEpg = el('div', '', 'Sin información EPG');
                noEpg.style.color = '#9CAAC3';
                noEpg.style.fontSize = '12px';
                epgRow.appendChild(noEpg);
            }
            pair.appendChild(epgRow);
            listFrag.appendChild(pair);
        });
        listEl.appendChild(listFrag);

        rightZone.appendChild(listEl);
        layout.appendChild(rightZone);
        container.appendChild(layout);

        if (navController.playerActive && navController.playbackMode === G.PlaybackMode.LIVE_PREVIEW) {
            setTimeout(function () {
                var rect = previewBox.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) {
                    playerController.setDisplayRect(rect.left, rect.top, rect.width, rect.height);
                }
            }, 50);
        }
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.renderLiveScreen = renderLiveScreen;
})(typeof window !== 'undefined' ? window : globalThis);
