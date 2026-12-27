(function (global) {
    'use strict';

    var G = global.Gallazos;

    function renderSearchScreen(container, appState, navController) {
        var el = G.Components.el;
        container.innerHTML = '';

        var input = G.Components.createTvSafeTextField(
            '',
            navController.searchContext.query,
            '¿Qué quieres ver? Escribe para buscar en tiempo real…',
            false,
            false,
            function (val) { appState.performSearch(val); }
        );
        var inputRow = input.querySelector('.tv-safe-field-row');
        if (inputRow) {
            inputRow.setAttribute('data-focus-key', 'search:input');
            inputRow._dpad = {
                LEFT: function () { navController.moveFocusToSidebar(); return true; },
                UP: function () { return true; }
            };
        }
        input.style.marginBottom = '10px';
        container.appendChild(input);

        var res = appState.state.searchResults;
        var total = res.movies.length + res.series.length + res.channels.length + (res.programs ? res.programs.length : 0);
        var q = (navController.searchContext.query || '').trim();
        var statusLabel = !q ? 'Escribe en la barra para buscar películas, series, canales y programas.'
            : (appState.state.isSearching ? ('Buscando "' + q + '" en títulos alternos…') : (total + ' resultados · Películas, series, TV y programación'));
        var statusEl = el('div', '', statusLabel);
        statusEl.style.color = appState.state.isSearching ? '#E8BD62' : '#9CAAC3';
        statusEl.style.fontSize = '12px';
        statusEl.style.marginBottom = '10px';
        container.appendChild(statusEl);

        function makeRow(kind, title, detail, onClick) {
            var row = el('div', 'focusable');
            row.style.width = '100%';
            row.style.height = '64px';
            row.style.borderRadius = '10px';
            row.style.backgroundColor = '#111D32';
            row.style.border = '1px solid rgba(157, 180, 224, 0.161)';
            row.style.padding = '0 14px';
            row.style.display = 'flex';
            row.style.flexDirection = 'row';
            row.style.alignItems = 'center';
            row.style.justifyContent = 'space-between';
            row.style.marginBottom = '8px';
            row.style.cursor = 'pointer';

            var left = el('div');
            left.style.flex = '1';
            left.style.minWidth = '0';
            var kEl = el('div', '', kind);
            kEl.style.color = '#F3C96C';
            kEl.style.fontSize = '10px';
            kEl.style.fontWeight = '700';
            kEl.style.letterSpacing = '1.2px';
            left.appendChild(kEl);

            var tEl = el('div', '', title);
            tEl.style.color = '#FFFFFF';
            tEl.style.fontSize = '15px';
            tEl.style.fontWeight = '700';
            tEl.style.whiteSpace = 'nowrap';
            tEl.style.overflow = 'hidden';
            tEl.style.textOverflow = 'ellipsis';
            left.appendChild(tEl);

            if (detail) {
                var dEl = el('div', '', detail);
                dEl.style.color = '#9CAAC3';
                dEl.style.fontSize = '11px';
                left.appendChild(dEl);
            }
            row.appendChild(left);

            var btn = el('div', '', 'ABRIR');
            btn.style.borderRadius = '8px';
            btn.style.backgroundColor = '#244F9D';
            btn.style.padding = '8px 14px';
            btn.style.color = '#FFFFFF';
            btn.style.fontSize = '11px';
            btn.style.fontWeight = '700';
            row.appendChild(btn);

            row._dpad = {
                LEFT: function () { navController.moveFocusToSidebar(); return true; }
            };
            row.onclick = onClick;
            return row;
        }

        if (res.movies.length > 0) {
            var mh = el('div', '', 'PELÍCULAS · ' + res.movies.length);
            mh.style.color = '#F3C96C'; mh.style.fontSize = '12px'; mh.style.fontWeight = '700'; mh.style.marginBottom = '6px';
            container.appendChild(mh);
            res.movies.forEach(function (m) {
                var r = makeRow('PELÍCULA', m.name, m.year, function () { appState.openMovie(m, G.MainSection.SEARCH); });
                r.setAttribute('data-focus-key', 'search:m:' + m.streamId);
                container.appendChild(r);
            });
        }
        if (res.series.length > 0) {
            var sh = el('div', '', 'SERIES · ' + res.series.length);
            sh.style.color = '#F3C96C'; sh.style.fontSize = '12px'; sh.style.fontWeight = '700'; sh.style.margin = '10px 0 6px 0';
            container.appendChild(sh);
            res.series.forEach(function (s) {
                var r = makeRow('SERIE', s.name, s.releaseDate, function () { appState.openSeries(s, G.MainSection.SEARCH); });
                r.setAttribute('data-focus-key', 'search:s:' + s.seriesId);
                container.appendChild(r);
            });
        }
        if (res.channels.length > 0) {
            var ch = el('div', '', 'TV · ' + res.channels.length);
            ch.style.color = '#F3C96C'; ch.style.fontSize = '12px'; ch.style.fontWeight = '700'; ch.style.margin = '10px 0 6px 0';
            container.appendChild(ch);
            res.channels.forEach(function (c) {
                var r = makeRow('TELEVISIÓN EN VIVO', c.name, '', function () {
                    navController.selectSection(G.MainSection.LIVE, true);
                    appState.playLiveChannel(c, false);
                });
                r.setAttribute('data-focus-key', 'search:ch:' + c.streamId);
                container.appendChild(r);
            });
        }
        if (res.programs && res.programs.length > 0) {
            var ph = el('div', '', 'PROGRAMACIÓN · ' + res.programs.length);
            ph.style.color = '#F3C96C'; ph.style.fontSize = '12px'; ph.style.fontWeight = '700'; ph.style.margin = '10px 0 6px 0';
            container.appendChild(ph);
            res.programs.forEach(function (hit, pIdx) {
                var prefix = hit.isCurrent ? 'AHORA' : G.TimeAndEpgUtils.formatClock(hit.program.startMs);
                var sub = prefix + ' · ' + G.TimeAndEpgUtils.formatClock(hit.program.startMs) + '–' + G.TimeAndEpgUtils.formatClock(hit.program.endMs) + ' · ' + hit.channel.name;
                var r = makeRow('PROGRAMACIÓN', hit.program.title, sub, function () {
                    navController.selectSection(G.MainSection.LIVE, true);
                    appState.playLiveChannel(hit.channel, false);
                });
                r.setAttribute('data-focus-key', 'search:epg:' + hit.channel.streamId + ':' + pIdx);
                container.appendChild(r);
            });
        }
    }

    function renderFavoritesScreen(container, appState, navController) {
        var el = G.Components.el;
        container.innerHTML = '';
        var favs = appState.state.favorites || [];
        if (favs.length === 0) {
            var empty = el('div', '', 'Todavía no tienes favoritos. Puedes agregarlos desde la ficha de cada película/serie o durante la reproducción.');
            empty.style.color = '#9CAAC3';
            empty.style.fontSize = '15px';
            empty.style.marginTop = '24px';
            container.appendChild(empty);
            return;
        }
        var row = el('div', 'cards-row');
        var favCards = [];
        favs.forEach(function (f, fIdx) {
            var sub = f.type === 'movie' ? 'PELÍCULA' : (f.type === 'series' ? 'SERIE' : 'EN VIVO');
            var card = G.Components.createPosterCard({ title: f.name, posterUrl: f.poster, subtitle: sub, isFavorite: true }, function () {
                if (f.type === 'movie') {
                    var m = appState.state.movies.filter(function (x) { return x.streamId === f.id; })[0];
                    if (m) appState.openMovie(m, G.MainSection.FAVORITES);
                } else if (f.type === 'series') {
                    var s = appState.state.series.filter(function (x) { return x.seriesId === f.id; })[0];
                    if (s) appState.openSeries(s, G.MainSection.FAVORITES);
                } else {
                    var c = appState.state.liveChannels.filter(function (x) { return x.streamId === f.id; })[0];
                    if (c) {
                        navController.selectSection(G.MainSection.LIVE, true);
                        appState.playLiveChannel(c, false);
                    }
                }
            });
            card.setAttribute('data-focus-key', 'fav:' + f.key);
            card._dpad = {
                UP: function () { return true; },
                DOWN: function () { return true; },
                LEFT: function () {
                    if (fIdx === 0) navController.moveFocusToSidebar();
                    else G.FocusManager.setFocus(favCards[fIdx - 1]);
                    return true;
                },
                RIGHT: function () {
                    if (fIdx + 1 < favCards.length) G.FocusManager.setFocus(favCards[fIdx + 1]);
                    return true;
                }
            };
            favCards.push(card);
            row.appendChild(card);
        });
        container.appendChild(row);
    }

    function settingsActionButton(label, onClick) {
        var el = G.Components.el;
        var btn = el('div', 'focusable', label);
        btn.style.height = '44px';
        btn.style.display = 'inline-flex';
        btn.style.alignItems = 'center';
        btn.style.justifyContent = 'center';
        btn.style.padding = '0 16px';
        btn.style.borderRadius = '8px';
        btn.style.backgroundColor = '#1C3970';
        btn.style.border = '1px solid #4767A4';
        btn.style.color = '#FFFFFF';
        btn.style.fontSize = '12px';
        btn.style.fontWeight = '700';
        btn.style.cursor = 'pointer';
        btn.style.marginRight = '10px';
        btn.style.marginBottom = '8px';
        btn.onclick = onClick;
        return btn;
    }

    function renderSettingsScreen(container, appState, navController) {
        var el = G.Components.el;
        container.innerHTML = '';

        var panel = el('div');
        panel.style.background = 'linear-gradient(135deg, #121D33, #0B1222)';
        panel.style.border = '1px solid rgba(157, 180, 224, 0.161)';
        panel.style.borderRadius = '16px';
        panel.style.padding = '28px';

        var k = el('div', '', 'CONFIGURACIÓN IPTV');
        k.style.color = '#E8BD62'; k.style.fontSize = '11px'; k.style.fontWeight = '700'; k.style.letterSpacing = '2px'; k.style.marginBottom = '8px';
        panel.appendChild(k);

        var h = el('div', '', 'Conecta tu proveedor');
        h.style.color = '#FFFFFF'; h.style.fontSize = '24px'; h.style.fontWeight = '700'; h.style.marginBottom = '6px';
        panel.appendChild(h);

        var desc = el('div', '', 'Introduce los datos de acceso de tu servicio Xtream Codes. Pulsa OK sobre un campo para editarlo.');
        desc.style.color = '#9CAAC3'; desc.style.fontSize = '13px'; desc.style.marginBottom = '14px';
        panel.appendChild(desc);

        var cfg = appState.state.providerConfig;
        var urlVal = cfg.serverUrl || '';
        var userVal = cfg.username || '';
        var passVal = cfg.password || '';

        function toSidebar() { if (navController) navController.moveFocusToSidebar(); return true; }

        var f1 = G.Components.createTvSafeTextField('URL DEL SERVIDOR', urlVal, 'http://servidor:puerto', false, false, function (v) {
            urlVal = v.trim();
            appState.saveProvider({ serverUrl: urlVal, username: userVal, password: passVal });
        });
        f1.style.width = '68%'; f1.style.marginBottom = '12px';
        var r1 = f1.querySelector('.tv-safe-field-row');
        if (r1) {
            r1.setAttribute('data-focus-key', 'set:url');
            r1._dpad = { LEFT: toSidebar, RIGHT: function () { return true; }, UP: function () { return true; }, DOWN: function () { G.FocusManager.focusByKey('set:user', container); return true; } };
        }
        panel.appendChild(f1);

        var f2 = G.Components.createTvSafeTextField('USUARIO', userVal, 'Usuario de tu proveedor', false, false, function (v) {
            userVal = v.trim();
            appState.saveProvider({ serverUrl: urlVal, username: userVal, password: passVal });
        });
        f2.style.width = '68%'; f2.style.marginBottom = '12px';
        var r2 = f2.querySelector('.tv-safe-field-row');
        if (r2) {
            r2.setAttribute('data-focus-key', 'set:user');
            r2._dpad = { LEFT: toSidebar, RIGHT: function () { return true; }, UP: function () { G.FocusManager.focusByKey('set:url', container); return true; }, DOWN: function () { G.FocusManager.focusByKey('set:pass', container); return true; } };
        }
        panel.appendChild(f2);

        var f3 = G.Components.createTvSafeTextField('CONTRASEÑA', passVal, 'Contraseña de tu proveedor', true, false, function (v) {
            passVal = v;
            appState.saveProvider({ serverUrl: urlVal, username: userVal, password: passVal });
        });
        f3.style.width = '68%'; f3.style.marginBottom = '14px';
        var r3 = f3.querySelector('.tv-safe-field-row');
        if (r3) {
            r3.setAttribute('data-focus-key', 'set:pass');
            r3._dpad = { LEFT: toSidebar, RIGHT: function () { return true; }, UP: function () { G.FocusManager.focusByKey('set:user', container); return true; }, DOWN: function () { G.FocusManager.focusByKey('set:save', container); return true; } };
        }
        panel.appendChild(f3);

        var btnRow = el('div');
        var actBtns = [
            { key: 'set:save', label: 'GUARDAR', fn: function () { appState.saveProvider({ serverUrl: urlVal, username: userVal, password: passVal }); } },
            { key: 'set:test', label: 'PROBAR CONEXIÓN', fn: function () { appState.testAndConnect({ serverUrl: urlVal, username: userVal, password: passVal }); } },
            { key: 'set:refresh', label: 'ACTUALIZAR CATÁLOGOS', fn: function () { appState.refreshCatalogsManually(); } }
        ];
        actBtns.forEach(function (spec, bIdx) {
            var b = settingsActionButton(spec.label, spec.fn);
            b.setAttribute('data-focus-key', spec.key);
            b._dpad = {
                UP: function () { G.FocusManager.focusByKey('set:pass', container); return true; },
                DOWN: function () { G.FocusManager.focusByKey('set:autoplay', container); return true; },
                LEFT: function () {
                    if (bIdx === 0) return toSidebar();
                    G.FocusManager.focusByKey(actBtns[bIdx - 1].key, container);
                    return true;
                },
                RIGHT: function () {
                    if (bIdx + 1 < actBtns.length) G.FocusManager.focusByKey(actBtns[bIdx + 1].key, container);
                    return true;
                }
            };
            btnRow.appendChild(b);
        });
        panel.appendChild(btnRow);

        var statusEl = el('div', '', appState.state.providerStatus || 'Listo');
        statusEl.style.color = '#AAB8D0'; statusEl.style.fontSize = '13px'; statusEl.style.margin = '8px 0 12px 0';
        panel.appendChild(statusEl);

        var expBox = el('div');
        expBox.style.width = '68%';
        expBox.style.borderRadius = '9px';
        expBox.style.backgroundColor = 'rgba(17, 31, 58, 0.72)';
        expBox.style.border = '1px solid rgba(129, 160, 220, 0.25)';
        expBox.style.padding = '12px';
        expBox.style.marginBottom = '14px';
        var expLbl = el('div', '', 'VENCIMIENTO DEL SERVICIO');
        expLbl.style.color = '#9EACC5'; expLbl.style.fontSize = '10px'; expLbl.style.fontWeight = '700'; expLbl.style.letterSpacing = '1.2px';
        expBox.appendChild(expLbl);
        var expVal = el('div', '', appState.state.providerExpiry || 'No consultado');
        expVal.style.color = '#FFFFFF'; expVal.style.fontSize = '16px'; expVal.style.fontWeight = '600';
        expBox.appendChild(expVal);
        panel.appendChild(expBox);

        var autoRow = el('div', 'focusable');
        autoRow.setAttribute('data-focus-key', 'set:autoplay');
        autoRow.style.display = 'inline-flex';
        autoRow.style.alignItems = 'center';
        autoRow.style.padding = '8px 12px';
        autoRow.style.borderRadius = '8px';
        autoRow.style.cursor = 'pointer';
        autoRow.style.marginBottom = '14px';
        autoRow.textContent = 'Reproducción automática del siguiente episodio: ' + (appState.state.autoplayNextEpisode ? 'ACTIVADA' : 'DESACTIVADA');
        autoRow.style.color = '#FFFFFF'; autoRow.style.fontSize = '14px';
        autoRow._dpad = {
            LEFT: toSidebar,
            RIGHT: function () { return true; },
            UP: function () { G.FocusManager.focusByKey('set:save', container); return true; },
            DOWN: function () { G.FocusManager.focusByKey('set:scale:0', container); return true; }
        };
        autoRow.onclick = function () { appState.setAutoplayNextEpisode(!appState.state.autoplayNextEpisode); };
        panel.appendChild(autoRow);

        var scaleTitle = el('div', '', 'TAMAÑO DE INTERFAZ (EN TIEMPO REAL)');
        scaleTitle.style.color = '#E8BD62'; scaleTitle.style.fontSize = '11px'; scaleTitle.style.fontWeight = '700'; scaleTitle.style.letterSpacing = '1.6px'; scaleTitle.style.marginBottom = '8px';
        panel.appendChild(scaleTitle);

        var scaleRow = el('div');
        var scaleOpts = [
            { val: 0.65, label: '65% · Muy compacto' },
            { val: 0.72, label: '72% · Compacto' },
            { val: 0.78, label: '78% · Estándar' },
            { val: 0.85, label: '85% · Grande' },
            { val: 1.00, label: '100% · Original' }
        ];
        scaleOpts.forEach(function (opt, sIdx) {
            var active = Math.abs((appState.state.uiScale || 0.78) - opt.val) < 0.02;
            var btn = settingsActionButton((active ? '✓ ' : '') + opt.label, function () { appState.setUiScale(opt.val); });
            btn.setAttribute('data-focus-key', 'set:scale:' + sIdx);
            if (active) {
                btn.style.backgroundColor = '#315FAE';
                btn.style.borderColor = '#F3C96C';
            }
            btn._dpad = {
                UP: function () { G.FocusManager.focusByKey('set:autoplay', container); return true; },
                DOWN: function () { return true; },
                LEFT: function () {
                    if (sIdx === 0) return toSidebar();
                    G.FocusManager.focusByKey('set:scale:' + (sIdx - 1), container);
                    return true;
                },
                RIGHT: function () {
                    if (sIdx + 1 < scaleOpts.length) G.FocusManager.focusByKey('set:scale:' + (sIdx + 1), container);
                    return true;
                }
            };
            scaleRow.appendChild(btn);
        });
        panel.appendChild(scaleRow);
        container.appendChild(panel);
    }

    function renderAboutScreen(container, navController) {
        var el = G.Components.el;
        container.innerHTML = '';
        var outer = el('div');
        outer.style.display = 'flex';
        outer.style.alignItems = 'center';
        outer.style.justifyContent = 'center';
        outer.style.height = '100%';

        var card = el('div', 'focusable');
        card.setAttribute('data-focus-key', 'about:card');
        card._dpad = {
            LEFT: function () { if (navController) navController.moveFocusToSidebar(); return true; },
            RIGHT: function () { return true; },
            UP: function () { return true; },
            DOWN: function () { return true; }
        };
        card.style.width = '540px';
        card.style.borderRadius = '18px';
        card.style.background = 'linear-gradient(135deg, #14213A, #0D1525)';
        card.style.border = '1px solid rgba(157, 180, 224, 0.161)';
        card.style.padding = '32px';

        var k = el('div', '', 'INFORMACIÓN DE LA APLICACIÓN');
        k.style.color = '#E8BD62'; k.style.fontSize = '11px'; k.style.fontWeight = '700'; k.style.letterSpacing = '2px'; k.style.marginBottom = '10px';
        card.appendChild(k);

        var title = el('div', '', 'GallazosTV');
        title.style.color = '#FFFFFF'; title.style.fontSize = '28px'; title.style.fontWeight = '700'; title.style.marginBottom = '12px';
        card.appendChild(title);

        var appVer = G.APP_VERSION || '1.0.0';
        var uaStr = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
        var isLowRam = /VIDAA|Hisense|SmartTV|Odin|Opera TV/i.test(uaStr) ||
            (typeof navigator !== 'undefined' && typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 2);

        [
            ['Versión', appVer],
            ['Modo memoria', isLowRam ? 'Ultra-ligero (Hisense TV)' : 'Estándar'],
            ['Plataforma', 'Hisense VIDAA OS (U4–U8+)'],
            ['Motor de reproducción', 'HTML5 Video + HLS.js + MPEGTS.js'],
            ['Alojamiento', 'Cloudflare Edge (HTTPS + Proxy API)'],
            ['Referencia', 'GallazosTV Android TV v1.7.16 (1:1)']
        ].forEach(function (r) {
            var row = el('div');
            row.style.display = 'flex';
            row.style.justifyContent = 'space-between';
            row.style.border = '1px solid rgba(157, 180, 224, 0.161)';
            row.style.padding = '10px';
            row.style.marginBottom = '8px';
            var l = el('span', '', r[0]); l.style.color = '#9CAAC3'; l.style.fontSize = '13px';
            var v = el('span', '', r[1]); v.style.color = '#FFFFFF'; v.style.fontSize = '13px'; v.style.fontWeight = '600';
            row.appendChild(l);
            row.appendChild(v);
            card.appendChild(row);
        });

        var diagText = '';
        try { diagText = localStorage.getItem('gallazos_last_error_v1') || ''; } catch (e) {}
        if (diagText) {
            var dLbl = el('div', '', 'ÚLTIMO DIAGNÓSTICO DE ERROR');
            dLbl.style.color = '#FF8A8A';
            dLbl.style.fontSize = '10px';
            dLbl.style.fontWeight = '700';
            dLbl.style.letterSpacing = '1.4px';
            dLbl.style.marginTop = '10px';
            dLbl.style.marginBottom = '6px';
            card.appendChild(dLbl);

            var dBox = el('div', '', diagText);
            dBox.style.color = '#D6DFEF';
            dBox.style.fontSize = '10px';
            dBox.style.lineHeight = '1.35';
            dBox.style.backgroundColor = 'rgba(7, 11, 20, 0.65)';
            dBox.style.borderRadius = '8px';
            dBox.style.padding = '10px';
            dBox.style.marginBottom = '10px';
            dBox.style.wordBreak = 'break-word';
            card.appendChild(dBox);

            var clearBtn = el('div', 'btn-secondary focusable', 'LIMPIAR DIAGNÓSTICO');
            clearBtn.setAttribute('data-focus-key', 'about:clear-diag');
            clearBtn.style.height = '36px';
            clearBtn.style.fontSize = '11px';
            clearBtn._dpad = {
                LEFT: function () { if (navController) navController.moveFocusToSidebar(); return true; },
                UP: function () { G.FocusManager.focusByKey('about:card', container); return true; },
                RIGHT: function () { return true; },
                DOWN: function () { return true; }
            };
            card._dpad.DOWN = function () { G.FocusManager.focusByKey('about:clear-diag', container); return true; };
            clearBtn.onclick = function () {
                try { localStorage.removeItem('gallazos_last_error_v1'); } catch (e2) {}
                G.FocusManager.requestFocusKey('about:card');
                renderAboutScreen(container, navController);
                G.FocusManager.restoreFocus(container);
            };
            card.appendChild(clearBtn);
        }

        outer.appendChild(card);
        container.appendChild(outer);
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.renderSearchScreen = renderSearchScreen;
    global.Gallazos.renderFavoritesScreen = renderFavoritesScreen;
    global.Gallazos.renderSettingsScreen = renderSettingsScreen;
    global.Gallazos.renderAboutScreen = renderAboutScreen;
})(typeof window !== 'undefined' ? window : globalThis);
