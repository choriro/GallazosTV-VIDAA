(function (global) {
    'use strict';

    function ensureVisible(el) {
        if (!el) return;
        var scrolled = false;
        var p = el.parentElement;
        while (p && p !== document.body) {
            // Fast path: only inspect known scroll containers (avoids getComputedStyle reflow on every ancestor)
            if (p.hasAttribute && p.hasAttribute('data-scroll-id')) {
                var canScrollY = p.clientHeight > 0 && p.scrollHeight > p.clientHeight + 2;
                var canScrollX = p.clientWidth > 0 && p.scrollWidth > p.clientWidth + 2;
                if (canScrollY || canScrollX) {
                    var er = el.getBoundingClientRect();
                    var pr = p.getBoundingClientRect();
                    if (canScrollY) {
                        var scaleY = pr.height > 0 ? (pr.height / p.clientHeight) : 1;
                        if (scaleY <= 0.1 || !isFinite(scaleY)) scaleY = 1;
                        var padY = 8 * scaleY;
                        if (er.top < pr.top + padY) {
                            p.scrollTop = Math.max(0, p.scrollTop - ((pr.top + padY - er.top) / scaleY));
                            scrolled = true;
                        } else if (er.bottom > pr.bottom - padY) {
                            p.scrollTop = p.scrollTop + ((er.bottom - (pr.bottom - padY)) / scaleY);
                            scrolled = true;
                        }
                    }
                    if (canScrollX) {
                        var scaleX = pr.width > 0 ? (pr.width / p.clientWidth) : 1;
                        if (scaleX <= 0.1 || !isFinite(scaleX)) scaleX = 1;
                        var padX = 8 * scaleX;
                        if (er.left < pr.left + padX) {
                            p.scrollLeft = Math.max(0, p.scrollLeft - ((pr.left + padX - er.left) / scaleX));
                            scrolled = true;
                        } else if (er.right > pr.right - padX) {
                            p.scrollLeft = p.scrollLeft + ((er.right - (pr.right - padX)) / scaleX);
                            scrolled = true;
                        }
                    }
                }
            }
            p = p.parentElement;
        }
        if (scrolled && global.Gallazos && typeof global.Gallazos.scheduleHydrateImages === 'function') {
            global.Gallazos.scheduleHydrateImages();
        }
    }

    var FocusManager = {
        _currentEl: null,
        _currentKey: null,
        _pendingFocusKey: null,
        _onFocusChange: null,

        registerVidaaKeys: function () {
            // Hisense VIDAA OS delivers standard DOM keycodes (8/27/461 Back, 37-40 D-pad, 13 OK, 412/413/415/417/19/179 Media, 427/428 Ch+/-)
            try {
                if (global.Hisense_EnableKeyEvent) {
                    global.Hisense_EnableKeyEvent();
                }
            } catch (e) {}
        },

        registerTizenKeys: function () {
            this.registerVidaaKeys();
        },

        setOnFocusChange: function (fn) {
            this._onFocusChange = fn;
        },

        requestFocusKey: function (key) {
            this._pendingFocusKey = key || null;
        },

        consumePendingFocusKey: function () {
            var k = this._pendingFocusKey;
            this._pendingFocusKey = null;
            return k;
        },

        getCurrentKey: function () {
            return this._currentKey;
        },

        getCurrent: function () {
            return this._currentEl;
        },

        setFocus: function (el, skipScroll) {
            if (!el) return;
            if (this._currentEl && this._currentEl !== el) {
                this._currentEl.classList.remove('focused');
            }
            this._currentEl = el;
            this._currentKey = el.getAttribute('data-focus-key') || null;
            el.classList.add('focused');
            if (!skipScroll) ensureVisible(el);
            if (this._onFocusChange) this._onFocusChange(el, this._currentKey);
        },

        focusByKey: function (key, scopeEl, skipScroll) {
            if (!key) return false;
            var root = scopeEl || document;
            // Fast native C++ attribute match (avoids scanning hundreds of nodes in JS on every D-pad press)
            if (key.indexOf('"') === -1 && key.indexOf('\\') === -1 && root.querySelector) {
                var direct = root.querySelector('[data-focus-key="' + key + '"]');
                if (direct && direct.offsetWidth > 0 && direct.offsetHeight > 0) {
                    this.setFocus(direct, skipScroll);
                    return true;
                }
            }
            var all = root.querySelectorAll('[data-focus-key]');
            for (var i = 0; i < all.length; i++) {
                if (all[i].getAttribute('data-focus-key') === key && all[i].offsetWidth > 0 && all[i].offsetHeight > 0) {
                    this.setFocus(all[i], skipScroll);
                    return true;
                }
            }
            return false;
        },

        restoreFocus: function (scopeEl) {
            var pending = this.consumePendingFocusKey();
            if (pending && this.focusByKey(pending, scopeEl, false)) {
                return true;
            }
            if (this._currentKey && this.focusByKey(this._currentKey, scopeEl, true)) {
                return true;
            }
            return false;
        },

        moveDirectional: function (direction, scopeEl) {
            var root = scopeEl || document;
            var current = this._currentEl;

            if (current && document.body.contains(current) && current._dpad && typeof current._dpad[direction] === 'function') {
                if (current._dpad[direction](current) === true) {
                    return this._currentEl;
                }
            }

            var candidates = Array.prototype.slice.call(root.querySelectorAll('.focusable:not([data-disabled="true"])'));
            candidates = candidates.filter(function (el) {
                return el.offsetWidth > 0 && el.offsetHeight > 0;
            });
            if (candidates.length === 0) return null;

            if (!current || candidates.indexOf(current) === -1) {
                this.setFocus(candidates[0]);
                return candidates[0];
            }

            var curRect = current.getBoundingClientRect();
            var curCx = curRect.left + curRect.width / 2;
            var curCy = curRect.top + curRect.height / 2;

            var best = null;
            var bestScore = Infinity;

            for (var i = 0; i < candidates.length; i++) {
                var el = candidates[i];
                if (el === current) continue;
                var r = el.getBoundingClientRect();
                var cx = r.left + r.width / 2;
                var cy = r.top + r.height / 2;
                var dx = cx - curCx;
                var dy = cy - curCy;

                var valid = false;
                var primary = 0;
                var secondary = 0;

                if (direction === 'LEFT' && dx < -5) {
                    valid = true; primary = -dx; secondary = Math.abs(dy);
                } else if (direction === 'RIGHT' && dx > 5) {
                    valid = true; primary = dx; secondary = Math.abs(dy);
                } else if (direction === 'UP' && dy < -5) {
                    valid = true; primary = -dy; secondary = Math.abs(dx);
                } else if (direction === 'DOWN' && dy > 5) {
                    valid = true; primary = dy; secondary = Math.abs(dx);
                }

                if (valid) {
                    var score = primary + secondary * 2.2;
                    if (score < bestScore) {
                        bestScore = score;
                        best = el;
                    }
                }
            }

            if (best) {
                this.setFocus(best);
                return best;
            }
            return null;
        }
    };

    global.Gallazos = global.Gallazos || {};
    global.Gallazos.FocusManager = FocusManager;
})(typeof window !== 'undefined' ? window : globalThis);
