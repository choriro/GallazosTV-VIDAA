(function (global) {
    'use strict';

    var G = global.Gallazos;
    var lastStructuralSig = '';
    var lastFocusedBtnKey = 'player:play';

    function updatePlayerOverlayProgress(appState, navController, playerController) {
        var isFullscreen = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;
        var subEl = document.getElementById('subtitle-overlay');
        if (subEl) {
            var txt = playerController.state.subtitleText;
            var controlsOpen = navController.playerOverlay !== G.PlayerOverlayState.None;
            subEl.textContent = txt || '';
            subEl.className = 'subtitle-overlay' + (isFullscreen && txt ? ' visible' : '') + (controlsOpen ? ' controls-open' : '');
        }
        if (!isFullscreen) return;

        var stEl = document.getElementById('player-status-text');
        if (stEl) stEl.textContent = playerController.state.statusText || '';

        var pos = playerController.state.currentPositionMs || 0;
        var dur = playerController.state.durationMs || 0;
        var isScrubbing = !!playerController.state.isScrubbing;
        var pct = dur > 0 ? Math.max(0, Math.min(100, (pos / dur) * 100)) : 0;

        var posEl = document.getElementById('player-pos-text');
        if (posEl) posEl.textContent = G.TimeAndEpgUtils.formatPlaybackTime(pos);
        var durEl = document.getElementById('player-dur-text');
        if (durEl) durEl.textContent = G.TimeAndEpgUtils.formatPlaybackTime(dur);
        var fillEl = document.getElementById('player-progress-fill');
        if (fillEl && dur > 0) {
            fillEl.style.width = pct + '%';
        }
        var thumbEl = document.getElementById('player-seek-thumb');
        if (thumbEl && dur > 0) {
            thumbEl.style.left = pct + '%';
        }
        var seekRowEl = document.getElementById('player-seek-row');
        if (seekRowEl) {
            if (isScrubbing) seekRowEl.classList.add('scrubbing');
            else seekRowEl.classList.remove('scrubbing');
        }
        var originEl = document.getElementById('player-seek-origin');
        var bubbleEl = document.getElementById('player-seek-bubble');
        if (bubbleEl) {
            if (isScrubbing && dur > 0) {
                var originMs = playerController.state.scrubOriginMs || 0;
                var originPct = Math.max(0, Math.min(100, (originMs / dur) * 100));
                if (originEl) {
                    originEl.style.left = originPct + '%';
                    originEl.style.display = 'block';
                }
                var clampedPct = Math.max(8, Math.min(92, pct));
                bubbleEl.style.left = clampedPct + '%';
                bubbleEl.style.display = 'block';

                var deltaMs = pos - originMs;
                var deltaSign = deltaMs >= 0 ? '+' : '-';
                var deltaText = deltaSign + G.TimeAndEpgUtils.formatPlaybackTime(Math.abs(deltaMs));
                var remMs = Math.max(0, dur - pos);

                var bTime = document.getElementById('player-seek-bubble-time');
                var bDelta = document.getElementById('player-seek-bubble-delta');
                var bRem = document.getElementById('player-seek-bubble-rem');
                if (bTime) bTime.textContent = G.TimeAndEpgUtils.formatPlaybackTime(pos);
                if (bDelta) {
                    bDelta.textContent = deltaText;
                    bDelta.style.color = deltaMs >= 0 ? '#F3C96C' : '#8FC1FF';
                }
                if (bRem) bRem.textContent = 'Faltan ' + G.TimeAndEpgUtils.formatPlaybackTime(remMs);
            } else {
                bubbleEl.style.display = 'none';
                if (originEl) originEl.style.display = 'none';
            }
        }
        var nextCdEl = document.getElementById('player-next-countdown');
        if (nextCdEl) {
            nextCdEl.textContent = 'El siguiente episodio comenzará en ' + appState.state.nextEpisodeCountdown + ' s';
        }
    }

    function renderPlayerOverlay(container, appState, navController, playerController, force) {
        var el = G.Components.el;
        var isFullscreen = navController.playerActive && navController.playbackMode !== G.PlaybackMode.LIVE_PREVIEW;

        updatePlayerOverlayProgress(appState, navController, playerController);

        var m = appState.state.currentMedia;
        var mediaId = m ? (m.item.id || m.item.streamId || '') : '';
        var isFav = appState.isCurrentPlaybackFavorite();
        var audioSig = (playerController.state.audioTracks || []).map(function (t) { return (t.isSelected ? '*' : '') + t.trackIndex + ':' + t.label; }).join(',');
        var subSig = (playerController.state.subtitleTracks || []).map(function (t) { return (t.isSelected ? '*' : '') + t.trackIndex + ':' + t.label; }).join(',');
        var sig = [
            isFullscreen ? '1' : '0',
            navController.playbackMode,
            navController.playerOverlay,
            mediaId,
            playerController.state.isPlaying ? '1' : '0',
            isFav ? '1' : '0',
            audioSig,
            subSig,
            playerController.state.subtitlesDisabled ? '1' : '0',
            playerController.state.aspectMode,
            appState.state.onlineSubStatus || '',
            (appState.state.onlineSubResults || []).length,
            appState.state.nextEpisodeTitle || '',
            playerController.state.errorText || ''
        ].join('|');

        if (!force && sig === lastStructuralSig) {
            return;
        }
        lastStructuralSig = sig;

        container.innerHTML = '';
        container.className = isFullscreen ? 'active' : '';
        if (!isFullscreen) return;

        var overlayState = navController.playerOverlay;
        if (overlayState === G.PlayerOverlayState.None && !playerController.state.errorText) return;

        if (playerController.state.errorText) {
            var errBanner = el('div');
            errBanner.style.position = 'absolute';
            errBanner.style.top = '50%';
            errBanner.style.left = '50%';
            errBanner.style.transform = 'translate(-50%, -50%)';
            errBanner.style.maxWidth = '72%';
            errBanner.style.borderRadius = '14px';
            errBanner.style.backgroundColor = 'rgba(13, 21, 38, 0.94)';
            errBanner.style.border = '1.5px solid #E05252';
            errBanner.style.padding = '20px 28px';
            errBanner.style.textAlign = 'center';
            errBanner.style.zIndex = '10';
            var errTitle = el('div', '', 'SIN SEÑAL');
            errTitle.style.color = '#FF8A8A';
            errTitle.style.fontSize = '14px';
            errTitle.style.fontWeight = '800';
            errTitle.style.letterSpacing = '1.8px';
            errTitle.style.marginBottom = '8px';
            errBanner.appendChild(errTitle);
            var errMsg = el('div', '', playerController.state.errorText);
            errMsg.style.color = '#FFFFFF';
            errMsg.style.fontSize = '20px';
            errMsg.style.fontWeight = '600';
            errBanner.appendChild(errMsg);
            container.appendChild(errBanner);
            if (overlayState === G.PlayerOverlayState.None) return;
        }

        var isLive = navController.playbackMode === G.PlaybackMode.LIVE_FULLSCREEN;
        var title = m ? (m.series ? (m.series.name + ' · T' + m.seasonNumber + ' E' + m.item.episodeNum + ' · ' + m.item.title) : (m.item.name || m.item.title || 'Reproduciendo')) : 'Reproduciendo';

        // Top Bar
        var topBar = el('div', 'player-top-bar');
        var backCircle = el('div', 'focusable', '←');
        backCircle.setAttribute('data-focus-key', 'player:back-top');
        backCircle.style.width = '64px';
        backCircle.style.height = '64px';
        backCircle.style.borderRadius = '32px';
        backCircle.style.backgroundColor = 'rgba(0,0,0,0.5)';
        backCircle.style.border = '2px solid rgba(255,255,255,0.28)';
        backCircle.style.display = 'flex';
        backCircle.style.alignItems = 'center';
        backCircle.style.justifyContent = 'center';
        backCircle.style.color = '#FFFFFF';
        backCircle.style.fontSize = '32px';
        backCircle.style.fontWeight = '700';
        backCircle.style.cursor = 'pointer';
        backCircle._dpad = {
            DOWN: function () {
                if (!isLive && G.FocusManager.focusByKey('player:seek', container)) return true;
                G.FocusManager.focusByKey(lastFocusedBtnKey, container);
                return true;
            }
        };
        backCircle.onclick = function () {
            navController.exitFullscreenPlayer(function () {
                if (appState.state.activeLiveChannel) {
                    G.FocusManager.requestFocusKey('live:ch:' + appState.state.activeLiveChannel.streamId);
                }
            }, function () {
                appState.saveCurrentVodProgress();
                playerController.stop();
            });
        };
        topBar.appendChild(backCircle);

        var titleCol = el('div');
        titleCol.style.flex = '1';
        titleCol.style.marginLeft = '18px';
        var brand = el('div', '', 'GALLAZOSTV');
        brand.style.color = '#E8BD62'; brand.style.fontSize = '18px'; brand.style.fontWeight = '700'; brand.style.letterSpacing = '2.4px';
        titleCol.appendChild(brand);
        var tEl = el('div', '', title);
        tEl.style.color = '#FFFFFF'; tEl.style.fontSize = '36px'; tEl.style.fontWeight = '700';
        titleCol.appendChild(tEl);
        topBar.appendChild(titleCol);

        var stEl = el('div', '', playerController.state.statusText || '');
        stEl.id = 'player-status-text';
        stEl.style.color = '#C3CEE2'; stEl.style.fontSize = '24px'; stEl.style.fontWeight = '600';
        topBar.appendChild(stEl);
        container.appendChild(topBar);

        if (overlayState === G.PlayerOverlayState.ControlsVisible) {
            var bar = el('div', 'player-controls-bar');
            var dur = playerController.state.durationMs;
            var pos = playerController.state.currentPositionMs;
            if (!isLive && dur > 0) {
                var initPct = Math.max(0, Math.min(100, (pos / dur) * 100));
                var seekRow = el('div', 'player-seek-row focusable');
                seekRow.id = 'player-seek-row';
                seekRow.setAttribute('data-focus-key', 'player:seek');
                seekRow.style.padding = '4px 6px';
                seekRow.style.borderRadius = '8px';
                var posSpan = el('span', '', G.TimeAndEpgUtils.formatPlaybackTime(pos));
                posSpan.id = 'player-pos-text';
                seekRow.appendChild(posSpan);

                var trackWrap = el('div', 'player-progress-track-wrap');
                var bubble = el('div', 'player-seek-bubble');
                bubble.id = 'player-seek-bubble';
                bubble.style.display = 'none';
                var bTop = el('div', 'player-seek-bubble-top');
                var bTime = el('span', 'player-seek-bubble-time', G.TimeAndEpgUtils.formatPlaybackTime(pos));
                bTime.id = 'player-seek-bubble-time';
                var bDelta = el('span', 'player-seek-bubble-delta', '+00:00');
                bDelta.id = 'player-seek-bubble-delta';
                bTop.appendChild(bTime);
                bTop.appendChild(bDelta);
                bubble.appendChild(bTop);
                var bRem = el('div', 'player-seek-bubble-rem', '');
                bRem.id = 'player-seek-bubble-rem';
                bubble.appendChild(bRem);
                trackWrap.appendChild(bubble);

                var track = el('div', 'player-progress-track');
                var fill = el('div', 'player-progress-fill');
                fill.id = 'player-progress-fill';
                fill.style.width = initPct + '%';
                track.appendChild(fill);
                trackWrap.appendChild(track);

                var originTick = el('div', 'player-seek-origin');
                originTick.id = 'player-seek-origin';
                originTick.style.display = 'none';
                trackWrap.appendChild(originTick);

                var thumb = el('div', 'player-seek-thumb');
                thumb.id = 'player-seek-thumb';
                thumb.style.left = initPct + '%';
                trackWrap.appendChild(thumb);

                seekRow.appendChild(trackWrap);

                var durSpan = el('span', '', G.TimeAndEpgUtils.formatPlaybackTime(dur));
                durSpan.id = 'player-dur-text';
                seekRow.appendChild(durSpan);
                seekRow._dpad = {
                    LEFT: function () { playerController.seekBy(-10000); return true; },
                    RIGHT: function () { playerController.seekBy(10000); return true; },
                    UP: function () { G.FocusManager.focusByKey('player:back-top', container); return true; },
                    DOWN: function () { G.FocusManager.focusByKey(lastFocusedBtnKey, container); return true; }
                };
                seekRow.onclick = function () {
                    if (playerController.commitScrubNow) playerController.commitScrubNow();
                };
                bar.appendChild(seekRow);
            }

            var btnRow = el('div', 'player-buttons-row');
            var pillKeys = [];
            function addPill(key, label, onClick) {
                var b = el('div', 'player-btn focusable', label);
                b.setAttribute('data-focus-key', key);
                pillKeys.push(key);
                b._dpad = {
                    UP: function () {
                        lastFocusedBtnKey = key;
                        if (!isLive && G.FocusManager.focusByKey('player:seek', container)) return true;
                        G.FocusManager.focusByKey('player:back-top', container);
                        return true;
                    },
                    LEFT: function () {
                        var i = pillKeys.indexOf(key);
                        if (i > 0) {
                            lastFocusedBtnKey = pillKeys[i - 1];
                            G.FocusManager.focusByKey(pillKeys[i - 1], container);
                        }
                        return true;
                    },
                    RIGHT: function () {
                        var i = pillKeys.indexOf(key);
                        if (i >= 0 && i + 1 < pillKeys.length) {
                            lastFocusedBtnKey = pillKeys[i + 1];
                            G.FocusManager.focusByKey(pillKeys[i + 1], container);
                        }
                        return true;
                    }
                };
                b.onclick = function () {
                    lastFocusedBtnKey = key;
                    onClick();
                };
                btnRow.appendChild(b);
            }

            if (!isLive) {
                addPill('player:rw', '⏪ -10s', function () { playerController.seekBy(-10000); });
            }
            addPill('player:play', playerController.state.isPlaying ? 'Ⅱ PAUSAR' : '▶ REPRODUCIR', function () {
                playerController.togglePlayPause();
            });
            if (!isLive) {
                addPill('player:ff', '+10s ⏩', function () { playerController.seekBy(10000); });
            }
            addPill('player:audio', '♫ AUDIO', function () {
                if (playerController.refreshTracks) playerController.refreshTracks();
                navController.setPlayerOverlay(G.PlayerOverlayState.AudioTrackMenu);
                G.FocusManager.requestFocusKey('player:menu:0');
            });
            addPill('player:sub', 'CC SUBTÍTULOS', function () {
                if (playerController.refreshTracks) playerController.refreshTracks();
                navController.setPlayerOverlay(G.PlayerOverlayState.SubtitleTrackMenu);
                G.FocusManager.requestFocusKey('player:menu:0');
            });
            addPill('player:aspect', '▣ FORMATO', function () {
                navController.setPlayerOverlay(G.PlayerOverlayState.AspectMenu);
                G.FocusManager.requestFocusKey('player:menu:0');
            });
            addPill('player:fav', isFav ? '★ MI LISTA' : '☆ MI LISTA', function () {
                appState.toggleCurrentPlaybackFavorite();
            });
            if (isLive) {
                addPill('player:recent', '↺ RECIENTES', function () {
                    navController.setPlayerOverlay(G.PlayerOverlayState.RecentChannelsMenu);
                    G.FocusManager.requestFocusKey('player:menu:0');
                });
            }
            if (appState.hasNextEpisode()) {
                addPill('player:next', '⏭ SIGUIENTE', function () { appState.playNextEpisodeNow(); });
            }
            addPill('player:back', 'VOLVER', function () {
                navController.exitFullscreenPlayer(null, function () {
                    appState.saveCurrentVodProgress();
                    playerController.stop();
                });
            });

            bar.appendChild(btnRow);
            container.appendChild(bar);
            if (!G.FocusManager.restoreFocus(container)) {
                G.FocusManager.requestFocusKey(lastFocusedBtnKey || 'player:play');
                G.FocusManager.restoreFocus(container);
            }
            return;
        }

        if (overlayState === G.PlayerOverlayState.NextEpisodePrompt && appState.state.nextEpisodeTitle) {
            var prompt = el('div');
            prompt.style.position = 'fixed';
            prompt.style.left = '50%';
            prompt.style.bottom = '120px';
            prompt.style.transform = 'translateX(-50%)';
            prompt.style.width = '560px';
            prompt.style.borderRadius = '14px';
            prompt.style.backgroundColor = 'rgba(8, 14, 27, 0.97)';
            prompt.style.border = '1px solid #7195D6';
            prompt.style.padding = '22px';
            prompt.style.textAlign = 'center';
            prompt.style.zIndex = '120';

            var pk = el('div', '', 'A CONTINUACIÓN');
            pk.style.color = '#E8BD62'; pk.style.fontSize = '11px'; pk.style.fontWeight = '700'; pk.style.letterSpacing = '1.8px';
            prompt.appendChild(pk);
            var pt = el('div', '', appState.state.nextEpisodeTitle);
            pt.style.color = '#FFFFFF'; pt.style.fontSize = '17px'; pt.style.fontWeight = '700'; pt.style.margin = '8px 0';
            prompt.appendChild(pt);
            var pc = el('div', '', 'El siguiente episodio comenzará en ' + appState.state.nextEpisodeCountdown + ' s');
            pc.id = 'player-next-countdown';
            pc.style.color = '#C3CEE2'; pc.style.fontSize = '12px'; pc.style.marginBottom = '12px';
            prompt.appendChild(pc);

            var pRow = el('div', 'player-buttons-row');
            var pNow = el('div', 'player-btn focusable', 'REPRODUCIR AHORA');
            pNow.setAttribute('data-focus-key', 'player:menu:0');
            pNow.onclick = function () { appState.playNextEpisodeNow(); };
            pRow.appendChild(pNow);
            var pCan = el('div', 'player-btn focusable', 'CANCELAR');
            pCan.setAttribute('data-focus-key', 'player:menu:1');
            pCan.onclick = function () { appState.cancelNextEpisodePrompt(); };
            pRow.appendChild(pCan);
            prompt.appendChild(pRow);
            container.appendChild(prompt);
            G.FocusManager.requestFocusKey('player:menu:0');
            G.FocusManager.restoreFocus(container);
            return;
        }

        // Submenus
        var menu = el('div', 'player-submenu');
        var menuIdx = 0;
        var menuEls = [];
        function addMenuItem(label, onClick) {
            var idx = menuIdx++;
            var item = el('div', 'player-menu-item focusable', label);
            item.setAttribute('data-focus-key', 'player:menu:' + idx);
            item._dpad = {
                UP: function () {
                    if (idx > 0) G.FocusManager.setFocus(menuEls[idx - 1]);
                    return true;
                },
                DOWN: function () {
                    if (idx + 1 < menuEls.length) G.FocusManager.setFocus(menuEls[idx + 1]);
                    return true;
                },
                LEFT: function () { return true; },
                RIGHT: function () { return true; }
            };
            item.onclick = onClick;
            menuEls.push(item);
            menu.appendChild(item);
        }

        if (overlayState === G.PlayerOverlayState.AudioTrackMenu) {
            menu.appendChild(el('div', 'player-submenu-title', 'PISTAS DE AUDIO'));
            var aTracks = playerController.state.audioTracks;
            if (aTracks.length === 0) {
                menu.appendChild(el('div', 'poster-sub', 'El flujo no informa pistas de audio adicionales.'));
            } else {
                aTracks.forEach(function (t) {
                    addMenuItem((t.isSelected ? '✓  ' : '') + t.label, function () {
                        playerController.selectAudioTrack(t.trackIndex);
                        G.FocusManager.requestFocusKey('player:audio');
                        navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                    });
                });
            }
        } else if (overlayState === G.PlayerOverlayState.SubtitleTrackMenu) {
            menu.appendChild(el('div', 'player-submenu-title', 'SUBTÍTULOS'));
            addMenuItem((playerController.state.subtitlesDisabled ? '✓  ' : '') + 'Desactivados', function () {
                playerController.disableSubtitles();
                G.FocusManager.requestFocusKey('player:sub');
                navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
            });
            playerController.state.subtitleTracks.forEach(function (t) {
                addMenuItem((t.isSelected ? '✓  ' : '') + t.label, function () {
                    playerController.selectSubtitleTrack(t.trackIndex);
                    G.FocusManager.requestFocusKey('player:sub');
                    navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                });
            });
            addMenuItem('Buscar subtítulos en línea (OpenSubtitles)', function () {
                appState.state.onlineSubResults = [];
                appState.state.onlineSubStatus = 'Selecciona un idioma para buscar:';
                G.FocusManager.requestFocusKey('player:menu:0');
                navController.setPlayerOverlay(G.PlayerOverlayState.OnlineSubtitleSearch);
            });
        } else if (overlayState === G.PlayerOverlayState.OnlineSubtitleSearch) {
            menu.appendChild(el('div', 'player-submenu-title', 'BUSCAR SUBTÍTULOS EN LÍNEA'));
            addMenuItem('Español (ES)', function () {
                G.FocusManager.requestFocusKey('player:menu:3');
                appState.searchOnlineSubtitles('es');
            });
            addMenuItem('Inglés (EN)', function () {
                G.FocusManager.requestFocusKey('player:menu:3');
                appState.searchOnlineSubtitles('en');
            });
            addMenuItem('Todos los idiomas', function () {
                G.FocusManager.requestFocusKey('player:menu:3');
                appState.searchOnlineSubtitles('all');
            });
            if (appState.state.onlineSubStatus) {
                var osSt = el('div', 'poster-sub', appState.state.onlineSubStatus);
                osSt.style.padding = '4px 2px';
                menu.appendChild(osSt);
            }
            (appState.state.onlineSubResults || []).forEach(function (res) {
                addMenuItem(res.language.toUpperCase() + ' · ' + res.release, function () {
                    appState.downloadAndApplySubtitle(res);
                });
            });
        } else if (overlayState === G.PlayerOverlayState.AspectMenu) {
            menu.appendChild(el('div', 'player-submenu-title', 'RELACIÓN DE ASPECTO'));
            [
                { mode: 'FIT', label: 'Automático · Original' },
                { mode: 'FILL', label: 'Widescreen 16:9 (Estirar)' },
                { mode: 'ZOOM', label: 'Zoom · Recortar bandas' }
            ].forEach(function (mOpt) {
                addMenuItem((playerController.state.aspectMode === mOpt.mode ? '✓  ' : '') + mOpt.label, function () {
                    playerController.setAspectMode(mOpt.mode);
                    G.FocusManager.requestFocusKey('player:aspect');
                    navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
                });
            });
        } else if (overlayState === G.PlayerOverlayState.RecentChannelsMenu) {
            menu.appendChild(el('div', 'player-submenu-title', 'ÚLTIMOS CANALES VISTOS'));
            var curId = navController.liveContext.selectedChannelId;
            var recents = G.UserStateStore.getRecentLiveChannels(curId);
            if (recents.length === 0) {
                menu.appendChild(el('div', 'poster-sub', 'Aún no hay canales anteriores.'));
            } else {
                recents.forEach(function (r, idx) {
                    addMenuItem((idx + 1) + '.  ' + r.name, function () {
                        var ch = appState.state.liveChannels.filter(function (c) { return c.streamId === r.streamId; })[0];
                        if (ch) appState.playLiveChannel(ch, true);
                    });
                });
            }
        }
        addMenuItem('Cerrar', function () {
            navController.setPlayerOverlay(G.PlayerOverlayState.ControlsVisible);
        });
        container.appendChild(menu);
        G.FocusManager.requestFocusKey('player:menu:0');
        G.FocusManager.restoreFocus(container);
    }

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.renderPlayerOverlay = renderPlayerOverlay;
    global.Gallazos.updatePlayerOverlayProgress = updatePlayerOverlayProgress;
})(typeof window !== 'undefined' ? window : globalThis);
