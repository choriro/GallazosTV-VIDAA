(function (global) {
    'use strict';

    var G = global.Gallazos;

    var SECTION_META = {
        HOME: { title: 'Descubre', eyebrow: 'TU ENTRETENIMIENTO' },
        LIVE: { title: 'Televisión en vivo', eyebrow: 'TU ENTRETENIMIENTO' },
        SPORTS: { title: 'Deportes en vivo', eyebrow: 'LIVE SPORTS NOW' },
        MOVIES: { title: 'Películas', eyebrow: 'TU ENTRETENIMIENTO' },
        SERIES: { title: 'Series', eyebrow: 'TU ENTRETENIMIENTO' },
        SEARCH: { title: 'Buscador universal', eyebrow: 'TU ENTRETENIMIENTO' },
        FAVORITES: { title: 'Mi lista', eyebrow: 'TU ENTRETENIMIENTO' },
        SETTINGS: { title: 'Ajustes', eyebrow: 'TU ENTRETENIMIENTO' },
        ABOUT: { title: 'Acerca de GallazosTV', eyebrow: 'TU ENTRETENIMIENTO' }
    };

    var TOP_SIDEBAR_ITEMS = [
        { section: G.MainSection.HOME, label: 'Descubre', icon: '<svg viewBox="0 0 24 24"><path d="M12 5.69l5 4.5V18h-2v-6H9v6H7v-7.81l5-4.5M12 3L2 12h3v8h6v-6h2v6h6v-8h3L12 3z"/></svg>' },
        { section: G.MainSection.LIVE, label: 'Televisión en vivo', icon: '<svg viewBox="0 0 24 24"><path d="M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z"/></svg>' },
        { section: G.MainSection.SPORTS, label: 'Deportes en vivo', icon: '<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 3.3l1.35-.95c1.82.56 3.37 1.76 4.38 3.34l-.39 1.34-1.35.46L13 6.7V5.3zm-3.35-.95L11 5.3v1.4L7.01 9.49l-1.35-.46-.39-1.34c1.01-1.58 2.56-2.78 4.38-3.34zM7.08 17.11l-1.14.1C4.73 15.81 4 13.99 4 12c0-.12.01-.23.02-.35l1-.73 1.38.48 1.46 4.34-.78 1.37zm7.42 2.48c-.79.26-1.63.41-2.5.41s-1.71-.15-2.5-.41l-.69-1.49.64-1.1h5.11l.64 1.11-.7 1.48zM14.27 15H9.73l-1.35-4.02L12 8.44l3.63 2.54L14.27 15zm3.79 2.21l-1.14-.1-.79-1.37 1.46-4.34 1.39-.47 1 .73c.01.11.02.22.02.34 0 1.99-.73 3.81-1.94 5.21z"/></svg>' },
        { section: G.MainSection.MOVIES, label: 'Películas', icon: '<svg viewBox="0 0 24 24"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4zm-6.75 11.25L10 18l-1.25-2.75L6 14l2.75-1.25L10 10l1.25 2.75L14 14l-2.75 1.25zm5.69-3.31L16 14l-.94-2.06L13 11l2.06-.94L16 8l.94 2.06L19 11l-2.06.94z"/></svg>' },
        { section: G.MainSection.SERIES, label: 'Series', icon: '<svg viewBox="0 0 24 24"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H8V4h12v12zM12 5.5v9l6-4.5z"/></svg>' },
        { section: G.MainSection.SEARCH, label: 'Buscador universal', icon: '<svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>' },
        { section: G.MainSection.FAVORITES, label: 'Mi lista', icon: '<svg viewBox="0 0 24 24"><path d="M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z"/></svg>' }
    ];

    var BOTTOM_SIDEBAR_ITEMS = [
        { section: G.MainSection.SETTINGS, label: 'Ajustes', icon: '<svg viewBox="0 0 24 24"><path d="M19.43 12.98c.04-.32.07-.64.07-.98 0-.34-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46c-.09-.16-.26-.25-.44-.25-.06 0-.12.01-.17.03l-2.49 1c-.52-.4-1.08-.73-1.69-.98l-.38-2.65C14.46 2.18 14.25 2 14 2h-4c-.25 0-.46.18-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1c-.06-.02-.12-.03-.18-.03-.17 0-.34.09-.43.25l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98 0 .33.03.66.07.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46c.09.16.26.25.44.25.06 0 .12-.01.17-.03l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.06.02.12.03.18.03.17 0 .34-.09.43-.25l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65zm-1.98-1.71c.04.31.05.52.05.73 0 .21-.02.43-.05.73l-.14 1.13.89.7 1.08.84-.7 1.21-1.27-.51-1.04-.42-.9.68c-.43.32-.84.56-1.25.73l-1.06.43-.16 1.13-.2 1.35h-1.4l-.19-1.35-.16-1.13-1.06-.43c-.43-.18-.83-.41-1.23-.71l-.91-.7-1.06.43-1.27.51-.7-1.21 1.08-.84.89-.7-.14-1.13c-.03-.31-.05-.54-.05-.74s.02-.43.05-.73l.14-1.13-.89-.7-1.08-.84.7-1.21 1.27.51 1.04.42.9-.68c.43-.32.84-.56 1.25-.73l1.06-.43.16-1.13.2-1.35h1.39l.19 1.35.16 1.13 1.06.43c.43.18.83.41 1.23.71l.91.7 1.06-.43 1.27-.51.7 1.21-1.07.85-.89.7.14 1.13zM12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm0 6c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z"/></svg>' },
        { section: G.MainSection.ABOUT, label: 'Acerca de GallazosTV', icon: '<svg viewBox="0 0 24 24"><path d="M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/></svg>' }
    ];

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    }

    var Components = {
        el: el,

        renderSidebar: function (container, navController, playerController) {
            // Fast path: sidebar structure is static; only update .active class without destroying logo/SVGs!
            if (container._sidebarBuilt && container._sidebarBtns) {
                container._navControllerRef = navController;
                var btns = container._sidebarBtns;
                for (var bi = 0; bi < btns.length; bi++) {
                    var bSec = btns[bi].getAttribute('data-section');
                    if (bSec === navController.currentSection) btns[bi].classList.add('active');
                    else btns[bi].classList.remove('active');
                }
                return;
            }
            container.innerHTML = '';
            container._navControllerRef = navController;
            var logo = el('img', 'sidebar-logo');
            logo.src = 'assets/logo-iptv.png';
            logo.alt = 'GallazosTV';
            logo.decoding = 'async';
            container.appendChild(logo);

            var allSidebarItems = TOP_SIDEBAR_ITEMS.concat(BOTTOM_SIDEBAR_ITEMS);
            var builtBtns = [];
            function makeBtn(item) {
                var idx = allSidebarItems.indexOf(item);
                var btn = el('div', 'sidebar-item focusable' + (navController.currentSection === item.section ? ' active' : ''));
                btn.setAttribute('data-section', item.section);
                btn.setAttribute('data-focus-key', 'sidebar:' + item.section);
                btn.setAttribute('title', item.label);
                btn.innerHTML = item.icon;
                function enterFromSidebar() {
                    var nc = container._navControllerRef || navController;
                    if (nc.currentSection !== item.section) {
                        nc.selectSection(item.section, true);
                    } else {
                        var lastKey = G.FocusManager.getLastContentKey && G.FocusManager.getLastContentKey(item.section);
                        if (lastKey) G.FocusManager.requestFocusKey(lastKey);
                        nc.moveFocusToContent();
                    }
                }
                btn._dpad = {
                    LEFT: function () { return true; },
                    UP: function () {
                        var nc = container._navControllerRef || navController;
                        if (idx > 0) {
                            var prevSec = allSidebarItems[idx - 1].section;
                            nc.lastSidebarSection = prevSec;
                            G.FocusManager.focusByKey('sidebar:' + prevSec, container);
                        }
                        return true;
                    },
                    DOWN: function () {
                        var nc = container._navControllerRef || navController;
                        if (idx + 1 < allSidebarItems.length) {
                            var nextSec = allSidebarItems[idx + 1].section;
                            nc.lastSidebarSection = nextSec;
                            G.FocusManager.focusByKey('sidebar:' + nextSec, container);
                        }
                        return true;
                    },
                    RIGHT: function () {
                        enterFromSidebar();
                        return true;
                    }
                };
                btn.onclick = enterFromSidebar;
                builtBtns.push(btn);
                return btn;
            }

            var topNav = el('div', 'sidebar-nav-top');
            TOP_SIDEBAR_ITEMS.forEach(function (item) { topNav.appendChild(makeBtn(item)); });
            container.appendChild(topNav);

            container.appendChild(el('div', 'sidebar-spacer'));

            var bottomNav = el('div', 'sidebar-nav-bottom');
            BOTTOM_SIDEBAR_ITEMS.forEach(function (item) { bottomNav.appendChild(makeBtn(item)); });
            container.appendChild(bottomNav);
            container._sidebarBuilt = true;
            container._sidebarBtns = builtBtns;
        },

        renderTopBar: function (container, section, isConnected) {
            var meta = SECTION_META[section] || SECTION_META.HOME;
            var clockStr = G.TimeAndEpgUtils.formatClock(Date.now());
            var statusStr = isConnected ? '● CONECTADO' : '● SIN CONECTAR';
            var statusColor = isConnected ? '#7DD6A5' : '#9CAAC3';

            if (container._topBarRefs) {
                var refs = container._topBarRefs;
                if (refs.eyebrow.textContent !== meta.eyebrow) refs.eyebrow.textContent = meta.eyebrow;
                if (refs.title.textContent !== meta.title) refs.title.textContent = meta.title;
                if (refs.clock.textContent !== clockStr) refs.clock.textContent = clockStr;
                if (refs.status.textContent !== statusStr) {
                    refs.status.textContent = statusStr;
                    refs.status.style.color = statusColor;
                }
                return;
            }

            container.innerHTML = '';
            var left = el('div');
            var eyebrowEl = el('div', 'topbar-eyebrow', meta.eyebrow);
            var titleEl = el('div', 'topbar-title', meta.title);
            left.appendChild(eyebrowEl);
            left.appendChild(titleEl);
            container.appendChild(left);

            var right = el('div', 'topbar-right');
            var clockEl = el('div', 'topbar-clock', clockStr);
            right.appendChild(clockEl);
            var statusEl = el('div', 'topbar-status', statusStr);
            statusEl.style.color = statusColor;
            right.appendChild(statusEl);
            container.appendChild(right);

            container._topBarRefs = { eyebrow: eyebrowEl, title: titleEl, clock: clockEl, status: statusEl };
        },

        renderFooter: function (container) {
            if (container._footerBuilt) return;
            container.innerHTML = '';
            var hints = G.isWebDesktop
                ? ['Clic / ▲▼◀▶ Navegar', 'Espacio Pausar', 'F Pantalla completa', 'P PiP', 'ESC Regresar']
                : ['▲▼ Navegar', '◀▶ Explorar', 'OK Seleccionar', 'BACK Regresar'];
            hints.forEach(function (hint) {
                container.appendChild(el('div', 'footer-hint', hint));
            });
            container._footerBuilt = true;
        },

        createCategoryItem: function (opts) {
            var cls = 'g-cat-item focusable';
            if (opts.selected) cls += ' selected';
            if (opts.isAccentLive) cls += ' accent-live';
            if (opts.isGoldLabel) cls += ' gold-label';
            var item = el('div', cls);
            if (opts.focusKey) item.setAttribute('data-focus-key', opts.focusKey);
            var text = opts.isAccentLive ? ('● ' + opts.label) : opts.label;
            item.appendChild(el('div', 'g-cat-label', text));
            if (typeof opts.count === 'number' && opts.count > 0) {
                item.appendChild(el('div', 'g-cat-count', String(opts.count)));
            }
            if (opts.onClick) item.onclick = opts.onClick;
            return item;
        },

        createPosterCard: function (opts, onClick) {
            var card = el('div', 'poster-card focusable');
            var imgBox = el('div', 'poster-img-box');

            function preserveRtBadge() {
                return imgBox.querySelector('.media-rt-badge');
            }

            function showMonogram() {
                var rtNode = preserveRtBadge();
                imgBox.innerHTML = '';
                imgBox.appendChild(el('div', 'poster-monogram', (opts.title || '').trim().slice(0, 2).toUpperCase()));
                if (opts.isFavorite) {
                    imgBox.appendChild(el('div', 'poster-fav-badge', '★'));
                }
                if (rtNode) imgBox.appendChild(rtNode);
            }

            function scheduleFallbackPoster(applyUrlFn) {
                if (!opts.fallbackPosterLoader) return;
                setTimeout(function () {
                    if (!card.parentNode) return;
                    opts.fallbackPosterLoader().then(function (url) {
                        if (!card.parentNode) return;
                        applyUrlFn(url);
                    });
                }, 450);
            }

            if (opts.posterUrl) {
                var img = el('img', 'poster-img');
                img.decoding = 'async';
                img.setAttribute('data-lazy-src', opts.posterUrl);
                var fallbackTried = false;
                img.onerror = function () {
                    if (!fallbackTried && opts.fallbackPosterLoader) {
                        fallbackTried = true;
                        scheduleFallbackPoster(function (url) {
                            if (url && url !== img.src) img.src = url;
                            else showMonogram();
                        });
                    } else {
                        showMonogram();
                    }
                };
                imgBox.appendChild(img);
            } else {
                showMonogram();
                if (opts.fallbackPosterLoader) {
                    scheduleFallbackPoster(function (url) {
                        if (url) {
                            var rtNode2 = preserveRtBadge();
                            imgBox.innerHTML = '';
                            var fImg = el('img', 'poster-img');
                            fImg.decoding = 'async';
                            fImg.loading = 'lazy';
                            fImg.src = url;
                            fImg.onerror = showMonogram;
                            imgBox.appendChild(fImg);
                            if (opts.isFavorite) imgBox.appendChild(el('div', 'poster-fav-badge', '★'));
                            if (rtNode2) imgBox.appendChild(rtNode2);
                        }
                    });
                }
            }

            if (opts.isFavorite) {
                imgBox.appendChild(el('div', 'poster-fav-badge', '★'));
            }
            card.appendChild(imgBox);
            card.appendChild(el('div', 'poster-title', opts.title || ''));
            if (opts.subtitle) {
                card.appendChild(el('div', 'poster-sub', opts.subtitle));
            }
            card.onclick = onClick;
            return card;
        },

        createTvSafeTextField: function (label, value, placeholder, isPassword, compact, onCommit) {
            var wrap = el('div');
            if (label) {
                var lbl = el('div', '', label);
                lbl.style.color = '#A7B5CE';
                lbl.style.fontSize = '10px';
                lbl.style.fontWeight = '700';
                lbl.style.letterSpacing = '1.4px';
                lbl.style.marginBottom = compact ? '2px' : '4px';
                wrap.appendChild(lbl);
            }
            var row = el('div', 'tv-safe-field-row focusable' + (compact ? ' compact' : ''));

            var isDesktop = !!G.isWebDesktop;
            var inp = el('input');
            inp.type = isPassword ? 'password' : 'text';
            inp.value = value || '';
            inp.placeholder = placeholder || '';
            inp.readOnly = !isDesktop;
            inp.style.flex = '1';
            inp.style.background = 'transparent';
            inp.style.border = 'none';
            inp.style.outline = 'none';
            inp.style.color = '#FFFFFF';
            inp.style.fontSize = compact ? '13px' : '15px';
            inp.style.width = '100%';
            inp.style.pointerEvents = isDesktop ? 'auto' : 'none';
            row.appendChild(inp);

            var hint = el('div', '', isDesktop ? '' : 'OK · EDITAR');
            hint.style.color = '#6E7F9D';
            hint.style.fontSize = '10px';
            hint.style.fontWeight = '700';
            hint.style.marginLeft = '10px';
            hint.style.flexShrink = '0';
            if (!isDesktop) row.appendChild(hint);

            function finishEdit(commit) {
                if (!isDesktop) {
                    inp.readOnly = true;
                    inp.style.pointerEvents = 'none';
                    inp.blur();
                    hint.textContent = 'OK · EDITAR';
                } else {
                    inp.blur();
                }
                row.style.borderColor = '';
                if (commit && onCommit) onCommit(inp.value);
            }

            if (isDesktop) {
                inp.onfocus = function () {
                    row.style.borderColor = '#7DD6A5';
                };
                inp.onchange = function () {
                    if (onCommit) onCommit(inp.value);
                };
            }

            inp.onkeydown = function (ev) {
                var kc = ev.keyCode || ev.which;
                if (kc === 13 || kc === 65376) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    finishEdit(true);
                } else if (kc === 27 || kc === 10009 || kc === 65385) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    finishEdit(false);
                } else {
                    ev.stopPropagation();
                }
            };

            inp.onblur = function () {
                if (!inp.readOnly) {
                    finishEdit(true);
                }
            };

            row.onclick = function () {
                if (isDesktop) {
                    row.style.borderColor = '#7DD6A5';
                    inp.focus();
                    return;
                }
                if (inp.readOnly) {
                    inp.readOnly = false;
                    inp.style.pointerEvents = 'auto';
                    row.style.borderColor = '#7DD6A5';
                    hint.textContent = 'ESCRIBIENDO…';
                    inp.focus();
                }
            };

            wrap.appendChild(row);
            return wrap;
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.Components = Components;
})(typeof window !== 'undefined' ? window : globalThis);
