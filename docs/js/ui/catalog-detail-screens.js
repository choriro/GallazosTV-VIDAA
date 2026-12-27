(function (global) {
    'use strict';

    var G = global.Gallazos;
    var rtCatalogRenderSerial = 0;

    function parseCatalogRating(item) {
        if (!item) return null;
        var keys = ['rating', 'rating_5based', 'vote_average', 'imdb_rating', 'rating_average'];
        for (var i = 0; i < keys.length; i++) {
            var raw = item[keys[i]];
            if (raw === null || raw === undefined || raw === '') continue;
            var n = parseFloat(raw);
            if (isFinite(n)) return n;
        }
        return null;
    }

    function catalogSortLabel(field) {
        if (field === 'RT_CRITICS') return 'CRÍTICA RT 🍅';
        if (field === 'RT_AUDIENCE') return 'AUDIENCIA RT 🍿';
        if (field === 'RATING') return 'CALIFICACIÓN';
        if (field === 'RELEASE') return 'ESTRENO';
        return 'AÑADIDO';
    }

    function detailActionButton(label, primary, onClick) {
        var el = G.Components.el;
        var btn = el('div', 'focusable' + (primary ? ' focusable-gold' : ''), label);
        btn.style.height = '46px';
        btn.style.padding = '0 18px';
        btn.style.borderRadius = '9px';
        btn.style.display = 'inline-flex';
        btn.style.alignItems = 'center';
        btn.style.justifyContent = 'center';
        btn.style.fontSize = '12px';
        btn.style.fontWeight = '700';
        btn.style.cursor = 'pointer';
        btn.style.backgroundColor = primary ? '#F3C96C' : '#172B4D';
        btn.style.color = primary ? '#081326' : '#FFFFFF';
        btn.style.border = '1px solid rgba(243, 201, 108, 0.85)';
        btn.onclick = onClick;
        return btn;
    }

    function renderCatalogScreen(container, appState, navController, isSeries) {
        var el = G.Components.el;
        var renderSerial = ++rtCatalogRenderSerial;
        if (!isSeries && G.RottenTomatoes && typeof G.RottenTomatoes.cancelQueue === 'function') {
            G.RottenTomatoes.cancelQueue();
        }
        container.innerHTML = '';

        var ctx = isSeries ? navController.seriesCatalogContext : navController.moviesContext;
        var cats = isSeries ? appState.state.seriesCategories : appState.state.vodCategories;
        var items = isSeries ? appState.state.series : appState.state.movies;
        var catalogType = isSeries ? 'series' : 'movies';
        var sortSpec = G.UserStateStore.getSortSpec(catalogType);
        if (isSeries && (sortSpec.field === 'RT_CRITICS' || sortSpec.field === 'RT_AUDIENCE')) {
            sortSpec = { field: 'ADDED', descending: true };
        }
        var isRtSort = !isSeries && (sortSpec.field === 'RT_CRITICS' || sortSpec.field === 'RT_AUDIENCE');

        var layout = el('div', 'catalog-layout');

        // Left Category Rail (190px, unified with Sports/Live TV) + Bottom Gold Sort Buttons
        var leftRail = el('div', 'catalog-cats');
        leftRail.appendChild(el('div', 'g-cat-rail-title', 'CATEGORÍAS'));
        var catsList = el('div', 'catalog-cats-list');
        catsList.setAttribute('data-scroll-id', 'catalog-cats-list');

        var countsByCat = (isSeries ? appState.state.seriesCountsByCat : appState.state.movieCountsByCat) || {};
        var itemsByCat = (isSeries ? appState.state.seriesByCat : appState.state.moviesByCat) || {};

        var gridWrap = el('div', 'catalog-grid-wrap');
        gridWrap.setAttribute('data-scroll-id', 'catalog-grid-wrap');

        function getSortedForCat(catId) {
            var base = catId === 'all' ? items : (itemsByCat[catId] || []);
            var n = base.length;
            if (n <= 1) return base.slice();
            var desc = !!sortSpec.descending;
            // O(N) precomputation of RT scores & numeric keys before .sort() (zero regex/cache lookups inside comparator!)
            if (!isSeries && (sortSpec.field === 'RT_CRITICS' || sortSpec.field === 'RT_AUDIENCE')) {
                var primaryKey = sortSpec.field === 'RT_CRITICS' ? 'critics' : 'audience';
                var secondaryKey = sortSpec.field === 'RT_CRITICS' ? 'audience' : 'critics';
                var decorated = new Array(n);
                for (var i = 0; i < n; i++) {
                    var mv = base[i];
                    var rt = G.RottenTomatoes ? G.RottenTomatoes.getCachedScore(mv) : null;
                    var hasP = !!(rt && !rt.miss && typeof rt[primaryKey] === 'number');
                    var pv = hasP ? rt[primaryKey] : -1;
                    var sv = (rt && !rt.miss && typeof rt[secondaryKey] === 'number') ? rt[secondaryKey] : -1;
                    var rr = parseCatalogRating(mv);
                    decorated[i] = { item: mv, hasP: hasP, pv: pv, sv: sv, r: rr !== null ? rr : -1 };
                }
                decorated.sort(function (a, b) {
                    if (a.hasP !== b.hasP) return a.hasP ? -1 : 1;
                    if (a.hasP) {
                        if (a.pv !== b.pv) return desc ? (b.pv - a.pv) : (a.pv - b.pv);
                        if (a.sv !== b.sv) return b.sv - a.sv;
                    }
                    return b.r - a.r;
                });
                var outRt = new Array(n);
                for (var j = 0; j < n; j++) outRt[j] = decorated[j].item;
                return outRt;
            }
            var decStd = new Array(n);
            for (var k = 0; k < n; k++) {
                var it = base[k];
                var keyVal = 0;
                if (sortSpec.field === 'RATING') {
                    keyVal = parseFloat(it.rating) || 0;
                } else if (sortSpec.field === 'RELEASE') {
                    keyVal = String(isSeries ? (it.releaseDate || '') : (it.year || ''));
                } else {
                    keyVal = parseInt(isSeries ? (it.lastModified || '0') : (it.added || '0'), 10) || 0;
                }
                decStd[k] = { item: it, k: keyVal };
            }
            decStd.sort(function (a, b) {
                var cmp = sortSpec.field === 'RELEASE'
                    ? (a.k < b.k ? -1 : (a.k > b.k ? 1 : 0))
                    : (a.k - b.k);
                return desc ? -cmp : cmp;
            });
            var outStd = new Array(n);
            for (var m = 0; m < n; m++) outStd[m] = decStd[m].item;
            return outStd;
        }

        function enterGridForCategory(catId) {
            var changed = ctx.categoryId !== catId;
            ctx.lastZone1Key = 'cat:' + catId;

            if (!changed) {
                if (ctx.focusedItemId && G.FocusManager.focusByKey('grid:' + ctx.focusedItemId, container)) {
                    ctx.lastActiveZone = 2;
                    return;
                }
                var firstCard = container.querySelector('[data-focus-key^="grid:"]');
                if (firstCard) {
                    ctx.lastActiveZone = 2;
                    G.FocusManager.setFocus(firstCard);
                } else {
                    ctx.lastActiveZone = 1;
                    G.FocusManager.focusByKey('cat:' + catId, container);
                }
                return;
            }

            var savedCatScroll = catsList.scrollTop;
            ctx.categoryId = catId;
            ctx.focusedItemId = '';
            ctx._renderLimit = 48;
            var list = getSortedForCat(catId);
            var targetId = list.length > 0 ? (isSeries ? list[0].seriesId : list[0].streamId) : '';
            if (targetId) {
                ctx.lastActiveZone = 2;
                ctx.focusedItemId = targetId;
                G.FocusManager.requestFocusKey('grid:' + targetId);
            } else {
                ctx.lastActiveZone = 1;
                G.FocusManager.requestFocusKey('cat:' + catId);
            }
            renderCatalogScreen(container, appState, navController, isSeries);
            var newCatsList = container.querySelector('.catalog-cats-list');
            if (newCatsList) newCatsList.scrollTop = savedCatScroll;
            var newGridWrap = container.querySelector('.catalog-grid-wrap');
            if (newGridWrap) newGridWrap.scrollTop = 0;
            if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
            G.FocusManager.restoreFocus(container);
        }

        var allCatEntries = [{ id: 'all', name: 'TODOS', count: items.length }].concat(
            cats.map(function (c) { return { id: c.id, name: c.name, count: countsByCat[c.id] || 0 }; })
        );
        allCatEntries.forEach(function (entry, cIdx) {
            var pill = G.Components.createCategoryItem({
                label: entry.name,
                selected: ctx.categoryId === entry.id,
                count: entry.count,
                focusKey: 'cat:' + entry.id,
                onClick: function () { enterGridForCategory(entry.id); }
            });
            pill._dpad = {
                LEFT: function () { navController.moveFocusToSidebar(); return true; },
                RIGHT: function () { enterGridForCategory(entry.id); return true; },
                UP: function () {
                    if (cIdx > 0) G.FocusManager.focusByKey('cat:' + allCatEntries[cIdx - 1].id, container);
                    return true;
                },
                DOWN: function () {
                    if (cIdx + 1 < allCatEntries.length) G.FocusManager.focusByKey('cat:' + allCatEntries[cIdx + 1].id, container);
                    else G.FocusManager.focusByKey('sort:field', container);
                    return true;
                }
            };
            catsList.appendChild(pill);
        });
        leftRail.appendChild(catsList);

        var sortBox = el('div', 'catalog-sort-box');
        var sortLabel = 'ORDEN: ' + catalogSortLabel(sortSpec.field);
        var sortFieldBtn = G.Components.createCategoryItem({
            label: sortLabel,
            selected: false,
            isGoldLabel: true,
            focusKey: 'sort:field',
            onClick: function () {
                var fields = isSeries
                    ? ['ADDED', 'RATING', 'RELEASE']
                    : ['ADDED', 'RT_CRITICS', 'RT_AUDIENCE', 'RATING', 'RELEASE'];
                var curIdx = fields.indexOf(sortSpec.field);
                var nextField = fields[(curIdx + 1) % fields.length];
                var nextDesc = (nextField === 'RT_CRITICS' || nextField === 'RT_AUDIENCE') ? true : sortSpec.descending;
                G.UserStateStore.saveSortSpec(catalogType, { field: nextField, descending: nextDesc });
                G.FocusManager.requestFocusKey('sort:field');
                renderCatalogScreen(container, appState, navController, isSeries);
                if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
                G.FocusManager.restoreFocus(container);
            }
        });
        sortFieldBtn._dpad = {
            LEFT: function () { navController.moveFocusToSidebar(); return true; },
            RIGHT: function () { enterGridForCategory(ctx.categoryId); return true; },
            UP: function () {
                var lastEntry = allCatEntries[allCatEntries.length - 1];
                if (lastEntry) G.FocusManager.focusByKey('cat:' + lastEntry.id, container);
                return true;
            },
            DOWN: function () { G.FocusManager.focusByKey('sort:dir', container); return true; }
        };
        sortBox.appendChild(sortFieldBtn);

        var sortDirBtn = G.Components.createCategoryItem({
            label: sortSpec.descending ? 'DESCENDENTE ↓' : 'ASCENDENTE ↑',
            selected: false,
            isGoldLabel: true,
            focusKey: 'sort:dir',
            onClick: function () {
                G.UserStateStore.saveSortSpec(catalogType, { field: sortSpec.field, descending: !sortSpec.descending });
                G.FocusManager.requestFocusKey('sort:dir');
                renderCatalogScreen(container, appState, navController, isSeries);
                if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
                G.FocusManager.restoreFocus(container);
            }
        });
        sortDirBtn._dpad = {
            LEFT: function () { navController.moveFocusToSidebar(); return true; },
            RIGHT: function () { enterGridForCategory(ctx.categoryId); return true; },
            UP: function () { G.FocusManager.focusByKey('sort:field', container); return true; },
            DOWN: function () { return true; }
        };
        sortBox.appendChild(sortDirBtn);

        var rtSortStatusEl = null;
        if (isRtSort) {
            rtSortStatusEl = el('div', 'rt-sort-status', '');
            sortBox.appendChild(rtSortStatusEl);
        }
        leftRail.appendChild(sortBox);
        layout.appendChild(leftRail);

        var sorted = getSortedForCat(ctx.categoryId);
        var renderLimit = ctx._renderLimit || 48;
        var visibleSorted = sorted.slice(0, renderLimit);

        if (visibleSorted.length === 0) {
            var empty = el('div', '', isSeries ? 'No hay series en esta categoría.' : 'No hay películas en esta categoría.');
            empty.style.color = '#9CAAC3';
            empty.style.padding = '24px';
            gridWrap.appendChild(empty);
        } else {
            var grid = el('div', 'catalog-grid');
            var gridFrag = document.createDocumentFragment();
            var favMap = {};
            var favs = appState.state.favorites || [];
            for (var fi = 0; fi < favs.length; fi++) {
                if (favs[fi] && favs[fi].key) favMap[favs[fi].key] = true;
            }
            var cardEls = [];
            var cachedCols = 0;
            function getCols() {
                if (cachedCols > 0) return cachedCols;
                if (cardEls.length < 2) return 1;
                var top0 = cardEls[0].offsetTop;
                var c = 0;
                for (var k = 0; k < cardEls.length; k++) {
                    if (cardEls[k].offsetTop === top0) c++;
                    else break;
                }
                cachedCols = Math.max(1, c);
                return cachedCols;
            }
            visibleSorted.forEach(function (it, idx) {
                var id = isSeries ? it.seriesId : it.streamId;
                var type = isSeries ? 'series' : 'movie';
                var isFav = !!favMap[type + ':' + id];
                var card = G.Components.createPosterCard({
                    title: it.name,
                    posterUrl: isSeries ? it.cover : it.streamIcon,
                    isFavorite: isFav,
                    fallbackPosterLoader: function () {
                        return appState.resolvePosterFallback(type, id, it.name, isSeries ? it.releaseDate : it.year);
                    }
                }, function () {
                    ctx.focusedItemId = id;
                    ctx.lastActiveZone = 2;
                    G.FocusManager.requestFocusKey('btn:play');
                    if (isSeries) appState.openSeries(it, G.MainSection.SERIES);
                    else appState.openMovie(it, G.MainSection.MOVIES);
                });
                card.setAttribute('data-focus-key', 'grid:' + id);
                if (!isSeries && G.RottenTomatoes) {
                    var imgBox = card.querySelector('.poster-img-box');
                    if (imgBox) {
                        var rtBadge = el('span', 'media-rt-badge');
                        rtBadge.hidden = true;
                        imgBox.appendChild(rtBadge);
                        var cachedRt = G.RottenTomatoes.getCachedScore(it);
                        if (cachedRt) {
                            G.RottenTomatoes.renderBadgeContent(rtBadge, cachedRt, true);
                        } else {
                            imgBox.setAttribute('data-rt-pending', String(idx));
                        }
                    }
                }
                card._dpad = {
                    LEFT: function () {
                        var cols = getCols();
                        if (idx % cols === 0) {
                            ctx.lastActiveZone = 1;
                            G.FocusManager.focusByKey('cat:' + (ctx.categoryId || 'all'), container);
                            return true;
                        }
                        G.FocusManager.setFocus(cardEls[idx - 1]);
                        return true;
                    },
                    RIGHT: function () {
                        if (idx + 1 < cardEls.length) G.FocusManager.setFocus(cardEls[idx + 1]);
                        return true;
                    },
                    UP: function () {
                        var cols = getCols();
                        if (idx - cols >= 0) G.FocusManager.setFocus(cardEls[idx - cols]);
                        return true;
                    },
                    DOWN: function () {
                        var cols = getCols();
                        if (idx + cols < cardEls.length) {
                            G.FocusManager.setFocus(cardEls[idx + cols]);
                        } else if (visibleSorted.length < sorted.length) {
                            ctx._renderLimit = visibleSorted.length + 48;
                            var nextItem = sorted[Math.min(sorted.length - 1, idx + cols)];
                            var nextId = isSeries ? nextItem.seriesId : nextItem.streamId;
                            G.FocusManager.requestFocusKey('grid:' + nextId);
                            renderCatalogScreen(container, appState, navController, isSeries);
                            if (G.hydrateVisibleImagesNow) G.hydrateVisibleImagesNow(container);
                            G.FocusManager.restoreFocus(container);
                        }
                        return true;
                    }
                };
                cardEls.push(card);
                gridFrag.appendChild(card);
            });
            grid.appendChild(gridFrag);
            gridWrap.appendChild(grid);
        }

        layout.appendChild(gridWrap);
        container.appendChild(layout);

        // On low-RAM Tizen TVs, cached RT badges still show instantly on grid cards while avoiding
        // network bursts on every fast scroll (Movie Detail & RT Sort still fetch on demand).
        if (!isSeries && G.RottenTomatoes && visibleSorted.length > 0 && !appState.state.isLowRamDevice) {
            var loadVisibleRtBadges = function () {
                if (renderSerial !== rtCatalogRenderSerial) return;
                var pending = gridWrap.querySelectorAll('.poster-img-box[data-rt-pending]');
                if (!pending || pending.length === 0) return;
                var listRect = gridWrap.getBoundingClientRect();
                var scaleY = (listRect.height > 0 && gridWrap.clientHeight > 0) ? (listRect.height / gridWrap.clientHeight) : 1;
                if (scaleY <= 0.1 || !isFinite(scaleY)) scaleY = 1;
                var viewTop = listRect.top - (200 * scaleY);
                var viewBottom = listRect.bottom + (350 * scaleY);
                for (var pi = 0; pi < pending.length; pi++) {
                    var boxEl = pending[pi];
                    var r = boxEl.getBoundingClientRect();
                    if (r.top < viewBottom && r.bottom > viewTop) {
                        var mIdx = parseInt(boxEl.getAttribute('data-rt-pending'), 10);
                        boxEl.removeAttribute('data-rt-pending');
                        var movieObj = visibleSorted[mIdx];
                        var badgeNode = boxEl.querySelector('.media-rt-badge');
                        if (movieObj && badgeNode) {
                            (function (bNode, mObj) {
                                G.RottenTomatoes.enqueue(mObj, null, function (rtScore) {
                                    if (renderSerial !== rtCatalogRenderSerial || !bNode.parentNode) return;
                                    G.RottenTomatoes.renderBadgeContent(bNode, rtScore, true);
                                }, 'high');
                            })(badgeNode, movieObj);
                        }
                    }
                }
            };
            gridWrap.addEventListener('scroll', loadVisibleRtBadges);
            setTimeout(loadVisibleRtBadges, 0);
        }

        if (isRtSort && G.RottenTomatoes && rtSortStatusEl && sorted.length > 0) {
            var uncachedForSort = [];
            var alreadyScoredCount = 0;
            for (var rs = 0; rs < sorted.length; rs++) {
                var cs = G.RottenTomatoes.getCachedScore(sorted[rs]);
                if (cs) {
                    if (G.RottenTomatoes.hasValidScore(cs)) alreadyScoredCount++;
                } else if (uncachedForSort.length < 250) {
                    uncachedForSort.push(sorted[rs]);
                }
            }
            if (uncachedForSort.length > 0) {
                var fetchedSortCount = 0;
                var totalSortFetch = uncachedForSort.length;
                var newlyValidCount = 0;
                var activeCatAtStart = ctx.categoryId;
                var activeFieldAtStart = sortSpec.field;
                rtSortStatusEl.textContent = '🍅 Indexando RT (0/' + totalSortFetch + ')…';
                for (var uf = 0; uf < totalSortFetch; uf++) {
                    (function (movieObj) {
                        G.RottenTomatoes.enqueue(movieObj, null, function (rtScore) {
                            if (renderSerial !== rtCatalogRenderSerial) return;
                            fetchedSortCount++;
                            if (G.RottenTomatoes.hasValidScore(rtScore)) newlyValidCount++;
                            if (rtSortStatusEl) {
                                rtSortStatusEl.textContent = '🍅 Indexando RT (' + fetchedSortCount + '/' + totalSortFetch + ')…';
                            }
                            if (fetchedSortCount >= totalSortFetch) {
                                var curSpec = G.UserStateStore.getSortSpec('movies');
                                if (newlyValidCount > 0 &&
                                    navController.activeScreen.type === 'Movies' &&
                                    ctx.categoryId === activeCatAtStart &&
                                    curSpec.field === activeFieldAtStart) {
                                    var curKey = G.FocusManager.getCurrentKey();
                                    var onSortOrCat = !curKey || curKey.indexOf('sort:') === 0 || curKey.indexOf('cat:') === 0;
                                    if (onSortOrCat || gridWrap.scrollTop < 40) {
                                        var savedCatS = catsList.scrollTop;
                                        if (curKey) G.FocusManager.requestFocusKey(curKey);
                                        renderCatalogScreen(container, appState, navController, false);
                                        var ncl = container.querySelector('.catalog-cats-list');
                                        if (ncl) ncl.scrollTop = savedCatS;
                                        G.FocusManager.restoreFocus(container);
                                        return;
                                    }
                                }
                                if (rtSortStatusEl) {
                                    var totalWithRt = alreadyScoredCount + newlyValidCount;
                                    rtSortStatusEl.textContent = totalWithRt > 0
                                        ? ('🍅 ' + totalWithRt + ' con puntaje RT')
                                        : 'Sin puntajes RT en esta categoría';
                                }
                            }
                        }, 'high');
                    })(uncachedForSort[uf]);
                }
            } else {
                rtSortStatusEl.textContent = alreadyScoredCount > 0
                    ? ('🍅 ' + alreadyScoredCount + ' con puntaje RT')
                    : 'Sin puntajes RT en esta categoría';
            }
        }
    }

    function renderMovieDetailScreen(container, appState, navController) {
        var el = G.Components.el;
        container.innerHTML = '';
        var pair = appState.state.currentMovieDetail;
        if (!pair || !pair.movie) return;
        var movie = pair.movie;
        var meta = pair.meta;

        var resumeMs = G.UserStateStore.getResumePosition('movie', movie.streamId);
        var hasResume = resumeMs > 15000;
        var isFav = (appState.state.favorites || []).some(function (f) { return f.key === ('movie:' + movie.streamId); });
        var watchedRec = (appState.state.watchedMap || {})['movie:' + movie.streamId];

        var year = (meta && meta.year) ? meta.year : (movie.year || 'Año N/D');
        var rating = (meta && meta.voteAverage > 0) ? (meta.voteAverage.toFixed(1) + '/10') : (movie.rating || 'S/C');
        var genres = (meta && meta.genres && meta.genres.length) ? meta.genres.join(' · ') : (movie.genre || 'Película');
        var overview = (meta && meta.overview) ? meta.overview : (movie.plot || 'Sinopsis no disponible.');
        var cast = (meta && meta.cast && meta.cast.length) ? meta.cast.join(' · ') : (movie.cast || 'Reparto no disponible');

        var box = el('div');
        box.style.position = 'relative';
        box.style.width = '100%';
        box.style.height = '100%';
        box.style.borderRadius = '14px';
        box.style.overflow = 'hidden';
        box.style.backgroundColor = '#071020';

        var backdrop = (meta && meta.backdropUrl) ? meta.backdropUrl : movie.streamIcon;
        if (backdrop) {
            var bg = el('img');
            bg.decoding = 'async';
            bg.src = backdrop;
            bg.style.width = '100%';
            bg.style.height = '100%';
            bg.style.objectFit = 'cover';
            box.appendChild(bg);
        }

        var scrim = el('div');
        scrim.style.position = 'absolute';
        scrim.style.top = '0'; scrim.style.right = '0'; scrim.style.bottom = '0'; scrim.style.left = '0';
        scrim.style.background = 'linear-gradient(90deg, rgba(4, 9, 19, 0.97) 0%, rgba(4, 9, 19, 0.88) 45%, rgba(4, 9, 19, 0.2) 100%)';
        scrim.style.display = 'flex';
        scrim.style.flexDirection = 'column';
        scrim.style.justifyContent = 'flex-end';
        scrim.style.padding = '32px';

        var tag = el('div', '', 'PELÍCULA');
        tag.style.color = '#F3C96C';
        tag.style.fontSize = '12px';
        tag.style.fontWeight = '800';
        tag.style.letterSpacing = '2.2px';
        tag.style.marginBottom = '10px';
        scrim.appendChild(tag);

        var titleEl = el('div', '', movie.name);
        titleEl.style.color = '#FFFFFF';
        titleEl.style.fontSize = '32px';
        titleEl.style.fontWeight = '700';
        titleEl.style.lineHeight = '36px';
        titleEl.style.maxWidth = '75%';
        titleEl.style.marginBottom = '10px';
        scrim.appendChild(titleEl);

        var hasDetailRt = false;
        var metaEl = el('div', '');
        metaEl.style.color = '#F3D58E';
        metaEl.style.fontSize = '14px';
        metaEl.style.fontWeight = '700';
        metaEl.style.marginBottom = '10px';
        function updateDetailMetaLine() {
            var parts = [year];
            if (!hasDetailRt) parts.push('★ ' + rating);
            parts.push(genres);
            if (watchedRec) parts.push(G.TimeAndEpgUtils.formatWatchedDate(watchedRec.watchedAtMs));
            metaEl.textContent = parts.join('   •   ');
        }
        updateDetailMetaLine();
        scrim.appendChild(metaEl);

        var rtDetailRow = el('div', 'gathin-rt-detail-row');
        rtDetailRow.hidden = true;
        scrim.appendChild(rtDetailRow);
        if (G.RottenTomatoes) {
            var detailTmdbOpt = meta ? {
                title: meta.title || '',
                original_title: meta.originalTitle || '',
                original_language: meta.originalLanguage || '',
                release_date: meta.year || ''
            } : null;
            var applyDetailRt = function (rtScore) {
                if (G.RottenTomatoes.renderBadgeContent(rtDetailRow, rtScore, false)) {
                    hasDetailRt = true;
                    updateDetailMetaLine();
                }
            };
            var cachedDetailRt = G.RottenTomatoes.getCachedScore(movie, detailTmdbOpt);
            if (cachedDetailRt) {
                applyDetailRt(cachedDetailRt);
            } else {
                G.RottenTomatoes.enqueue(movie, detailTmdbOpt, function (rtScore) {
                    if (!box.parentNode) return;
                    applyDetailRt(rtScore);
                }, 'sticky');
            }
        }

        var ovEl = el('div', '', overview);
        ovEl.style.color = '#F1F4FA';
        ovEl.style.fontSize = '15px';
        ovEl.style.lineHeight = '22px';
        ovEl.style.maxWidth = '75%';
        ovEl.style.maxHeight = '110px';
        ovEl.style.overflow = 'hidden';
        ovEl.style.marginBottom = '10px';
        scrim.appendChild(ovEl);

        var castEl = el('div', '', 'REPARTO · ' + cast);
        castEl.style.color = '#E0E8F5';
        castEl.style.fontSize = '13px';
        castEl.style.maxWidth = '75%';
        castEl.style.marginBottom = '16px';
        scrim.appendChild(castEl);

        var btnRow = el('div', 'player-buttons-row');
        btnRow.style.justifyContent = 'flex-start';
        var movieBtns = [];
        function addMovieBtn(key, label, primary, onClick) {
            var b = detailActionButton(label, primary, onClick);
            b.setAttribute('data-focus-key', key);
            var mIdx = movieBtns.length;
            b._dpad = {
                UP: function () { return true; },
                DOWN: function () { return true; },
                LEFT: function () {
                    if (mIdx > 0) G.FocusManager.setFocus(movieBtns[mIdx - 1]);
                    else navController.moveFocusToSidebar();
                    return true;
                },
                RIGHT: function () {
                    if (mIdx + 1 < movieBtns.length) G.FocusManager.setFocus(movieBtns[mIdx + 1]);
                    return true;
                }
            };
            movieBtns.push(b);
            btnRow.appendChild(b);
        }
        addMovieBtn('btn:back', 'VOLVER', false, function () { navController.handleBack(); });
        addMovieBtn('btn:play', hasResume ? ('▶  REANUDAR · ' + G.TimeAndEpgUtils.formatPlaybackTime(resumeMs)) : '▶  REPRODUCIR', true, function () {
            G.FocusManager.requestFocusKey('player:play');
            appState.playMovie(movie, false);
        });
        if (hasResume) {
            addMovieBtn('btn:restart', '↺  DESDE EL INICIO', false, function () {
                G.FocusManager.requestFocusKey('player:play');
                appState.playMovie(movie, true);
            });
        }
        addMovieBtn('btn:watched', watchedRec ? '✓  VISTA' : '○  MARCAR VISTA', false, function () {
            appState.toggleWatched('movie', movie.streamId, movie.name);
        });
        addMovieBtn('btn:fav', isFav ? '★  EN MI LISTA' : '☆  MI LISTA', false, function () {
            appState.toggleFavorite({
                key: 'movie:' + movie.streamId,
                type: 'movie',
                id: movie.streamId,
                name: movie.name,
                poster: (meta && meta.posterUrl) ? meta.posterUrl : movie.streamIcon,
                categoryId: movie.categoryId,
                containerExtension: movie.containerExtension
            });
        });
        scrim.appendChild(btnRow);
        box.appendChild(scrim);
        container.appendChild(box);
    }

    function renderSeriesDetailScreen(container, appState, navController) {
        var el = G.Components.el;
        container.innerHTML = '';
        var pair = appState.state.currentSeriesDetail;
        if (!pair || !pair.detail) return;
        var detail = pair.detail;
        var meta = pair.meta;
        var series = detail.series;
        var isFav = (appState.state.favorites || []).some(function (f) { return f.key === ('series:' + series.seriesId); });
        var watchedMap = appState.state.watchedMap || {};

        var wrap = el('div');
        // Header Banner (225px)
        var header = el('div', 'home-hero');
        var backdrop = (meta && meta.backdropUrl) ? meta.backdropUrl : series.cover;
        if (backdrop) {
            var bg = el('img', 'home-hero-bg');
            bg.src = backdrop;
            header.appendChild(bg);
        }
        var scrim = el('div', 'home-hero-scrim');
        var year = (meta && meta.year) ? meta.year : (series.releaseDate || '').slice(0, 4);
        var rating = (meta && meta.voteAverage > 0) ? ('★ ' + meta.voteAverage.toFixed(1)) : '';
        scrim.appendChild(el('div', 'home-hero-eyebrow', ['SERIE', year, rating].filter(Boolean).join('  •  ')));
        scrim.appendChild(el('div', 'home-hero-title', series.name));
        scrim.appendChild(el('div', 'home-hero-overview', (meta && meta.overview) ? meta.overview : (series.plot || 'Selecciona un episodio para reproducir.')));

        var btnRow = el('div', 'player-buttons-row');
        btnRow.style.justifyContent = 'flex-start';
        var headerBtns = [];
        function addHeaderBtn(key, label, primary, onClick) {
            var b = detailActionButton(label, primary, onClick);
            b.setAttribute('data-focus-key', key);
            var hIdx = headerBtns.length;
            b._dpad = {
                UP: function () { return true; },
                LEFT: function () {
                    if (hIdx > 0) G.FocusManager.setFocus(headerBtns[hIdx - 1]);
                    else navController.moveFocusToSidebar();
                    return true;
                },
                RIGHT: function () {
                    if (hIdx + 1 < headerBtns.length) G.FocusManager.setFocus(headerBtns[hIdx + 1]);
                    return true;
                },
                DOWN: function () {
                    var s0 = detail.seasons[0];
                    if (s0 && s0.episodes && s0.episodes[0]) {
                        G.FocusManager.focusByKey('ep:' + s0.seasonNumber + ':' + s0.episodes[0].id, container);
                    }
                    return true;
                }
            };
            headerBtns.push(b);
            btnRow.appendChild(b);
        }
        var firstSeason = detail.seasons[0];
        var firstEp = firstSeason && firstSeason.episodes[0];
        if (firstSeason && firstEp) {
            addHeaderBtn('btn:play', '▶  REPRODUCIR T' + firstSeason.seasonNumber + ' E' + firstEp.episodeNum, true, function () {
                appState.playEpisode(series, firstSeason.seasonNumber, firstEp, false);
            });
        }
        addHeaderBtn('btn:back', 'VOLVER', false, function () { navController.handleBack(); });
        addHeaderBtn('btn:fav', isFav ? '★  EN MI LISTA' : '☆  MI LISTA', false, function () {
            appState.toggleFavorite({
                key: 'series:' + series.seriesId,
                type: 'series',
                id: series.seriesId,
                name: series.name,
                poster: (meta && meta.posterUrl) ? meta.posterUrl : series.cover,
                categoryId: series.categoryId
            });
        });
        scrim.appendChild(btnRow);
        header.appendChild(scrim);
        wrap.appendChild(header);

        function focusClosestEpisodeInSeason(targetSeasonNum, fromEl) {
            var candidates = container.querySelectorAll('[data-focus-key^="ep:' + targetSeasonNum + ':"]');
            if (!candidates || candidates.length === 0) return false;
            var fr = fromEl.getBoundingClientRect();
            var fcx = fr.left + fr.width / 2;
            var best = candidates[0];
            var bestDist = Infinity;
            for (var ci = 0; ci < candidates.length; ci++) {
                var cr = candidates[ci].getBoundingClientRect();
                var d = Math.abs((cr.left + cr.width / 2) - fcx);
                if (d < bestDist) {
                    bestDist = d;
                    best = candidates[ci];
                }
            }
            G.FocusManager.setFocus(best);
            return true;
        }

        // Seasons & 320x98px EpisodeCards
        detail.seasons.forEach(function (season, sIdx) {
            var sSec = el('div', 'row-section');
            var sTitle = el('div', '', 'TEMPORADA ' + season.seasonNumber + '  ·  ' + season.episodes.length + ' EPISODIOS');
            sTitle.style.color = '#E8BD62';
            sTitle.style.fontSize = '12px';
            sTitle.style.fontWeight = '700';
            sTitle.style.letterSpacing = '1.4px';
            sTitle.style.marginBottom = '8px';
            sSec.appendChild(sTitle);

            var row = el('div', 'cards-row');
            row.setAttribute('data-scroll-id', 'season-' + season.seasonNumber);
            season.episodes.forEach(function (ep, epIdx) {
                var watchedRec = watchedMap['episode:' + ep.id];
                var epBox = el('div');
                epBox.style.position = 'relative';
                epBox.style.width = '320px';
                epBox.style.height = '98px';
                epBox.style.flexShrink = '0';

                var card = el('div', 'focusable');
                card.setAttribute('data-focus-key', 'ep:' + season.seasonNumber + ':' + ep.id);
                card._dpad = {
                    LEFT: function () {
                        if (epIdx > 0) {
                            G.FocusManager.focusByKey('ep:' + season.seasonNumber + ':' + season.episodes[epIdx - 1].id, container);
                        } else {
                            navController.moveFocusToSidebar();
                        }
                        return true;
                    },
                    RIGHT: function () {
                        if (epIdx + 1 < season.episodes.length) {
                            G.FocusManager.focusByKey('ep:' + season.seasonNumber + ':' + season.episodes[epIdx + 1].id, container);
                        }
                        return true;
                    },
                    UP: function () {
                        G.FocusManager.focusByKey('epchk:' + season.seasonNumber + ':' + ep.id, container);
                        return true;
                    },
                    DOWN: function () {
                        if (sIdx + 1 < detail.seasons.length) {
                            focusClosestEpisodeInSeason(detail.seasons[sIdx + 1].seasonNumber, card);
                        }
                        return true;
                    }
                };
                card.style.width = '100%';
                card.style.height = '100%';
                card.style.borderRadius = '10px';
                card.style.backgroundColor = '#111E34';
                card.style.border = '1px solid rgba(157, 180, 224, 0.161)';
                card.style.padding = '8px 42px 8px 8px';
                card.style.display = 'flex';
                card.style.flexDirection = 'row';
                card.style.alignItems = 'center';
                card.style.cursor = 'pointer';

                var thumb = el('div');
                thumb.style.width = '104px';
                thumb.style.height = '100%';
                thumb.style.borderRadius = '6px';
                thumb.style.backgroundColor = '#182640';
                thumb.style.overflow = 'hidden';
                thumb.style.display = 'flex';
                thumb.style.alignItems = 'center';
                thumb.style.justifyContent = 'center';
                thumb.style.flexShrink = '0';
                thumb.style.marginRight = '10px';
                if (ep.thumbUrl) {
                    var tImg = el('img');
                    tImg.src = ep.thumbUrl;
                    tImg.style.width = '100%';
                    tImg.style.height = '100%';
                    tImg.style.objectFit = 'cover';
                    thumb.appendChild(tImg);
                } else {
                    var epLbl = el('span', '', 'E' + ep.episodeNum);
                    epLbl.style.color = '#E8BD62';
                    epLbl.style.fontWeight = '700';
                    thumb.appendChild(epLbl);
                }
                card.appendChild(thumb);

                var info = el('div');
                info.style.flex = '1';
                info.style.minWidth = '0';
                var tEl = el('div', '', ep.title);
                tEl.style.color = '#FFFFFF';
                tEl.style.fontSize = '13px';
                tEl.style.fontWeight = '700';
                tEl.style.whiteSpace = 'nowrap';
                tEl.style.overflow = 'hidden';
                tEl.style.textOverflow = 'ellipsis';
                info.appendChild(tEl);

                var subEl = el('div', '', 'EPISODIO ' + ep.episodeNum + (ep.duration ? (' · ' + ep.duration) : ''));
                subEl.style.color = '#C1CDE0';
                subEl.style.fontSize = '11px';
                info.appendChild(subEl);

                if (watchedRec) {
                    var wEl = el('div', '', G.TimeAndEpgUtils.formatWatchedDate(watchedRec.watchedAtMs));
                    wEl.style.color = '#7DD6A5';
                    wEl.style.fontSize = '10px';
                    info.appendChild(wEl);
                }
                card.appendChild(info);
                card.onclick = function () { appState.playEpisode(series, season.seasonNumber, ep, false); };
                epBox.appendChild(card);

                var chk = el('div', 'focusable', '✓');
                chk.setAttribute('data-focus-key', 'epchk:' + season.seasonNumber + ':' + ep.id);
                chk._dpad = {
                    DOWN: function () {
                        G.FocusManager.focusByKey('ep:' + season.seasonNumber + ':' + ep.id, container);
                        return true;
                    },
                    UP: function () {
                        if (sIdx > 0) {
                            focusClosestEpisodeInSeason(detail.seasons[sIdx - 1].seasonNumber, card);
                        } else {
                            container.scrollTop = 0;
                            G.FocusManager.focusByKey('btn:play', container, true) || G.FocusManager.focusByKey('btn:back', container, true);
                        }
                        return true;
                    },
                    LEFT: function () {
                        if (epIdx > 0) {
                            G.FocusManager.focusByKey('ep:' + season.seasonNumber + ':' + season.episodes[epIdx - 1].id, container);
                        } else {
                            navController.moveFocusToSidebar();
                        }
                        return true;
                    },
                    RIGHT: function () {
                        if (epIdx + 1 < season.episodes.length) {
                            G.FocusManager.focusByKey('ep:' + season.seasonNumber + ':' + season.episodes[epIdx + 1].id, container);
                        }
                        return true;
                    }
                };
                chk.style.position = 'absolute';
                chk.style.top = '7px';
                chk.style.right = '7px';
                chk.style.width = '26px';
                chk.style.height = '26px';
                chk.style.borderRadius = '13px';
                chk.style.backgroundColor = watchedRec ? '#159B69' : 'rgba(6, 12, 23, 0.88)';
                chk.style.border = '1px solid ' + (watchedRec ? '#43E0A5' : 'rgba(255,255,255,0.3)');
                chk.style.color = '#FFFFFF';
                chk.style.fontSize = '13px';
                chk.style.fontWeight = '800';
                chk.style.display = 'flex';
                chk.style.alignItems = 'center';
                chk.style.justifyContent = 'center';
                chk.style.cursor = 'pointer';
                chk.onclick = function (e) {
                    if (e && e.stopPropagation) e.stopPropagation();
                    appState.toggleWatched('episode', ep.id, ep.title);
                };
                epBox.appendChild(chk);

                row.appendChild(epBox);
            });
            sSec.appendChild(row);
            wrap.appendChild(sSec);
        });

        container.appendChild(wrap);
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.renderCatalogScreen = renderCatalogScreen;
    global.Gallazos.renderMovieDetailScreen = renderMovieDetailScreen;
    global.Gallazos.renderSeriesDetailScreen = renderSeriesDetailScreen;
})(typeof window !== 'undefined' ? window : globalThis);
