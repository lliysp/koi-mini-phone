/* koi · 可试玩原型（经典扫雷）
 * 同一份脚本既被 SillyTavern 扩展加载，也被 preview.html 直接加载。
 * 只使用浏览器原生能力，不联网。
 */
(function () {
    'use strict';

    if (window.__chisuMiniPhoneLoaded) return;
    window.__chisuMiniPhoneLoaded = true;

    const STORE_KEY = 'chisu-mini-phone:minesweeper:v1';
    const BALL_POS_KEY = 'chisu-mini-phone:ball-pos:v1';
    const DIFFICULTIES = {
        beginner: { label: '初级', rows: 9, cols: 9, mines: 10, cell: 18 },
        intermediate: { label: '中级', rows: 16, cols: 16, mines: 40, cell: 18 },
        expert: { label: '高级', rows: 16, cols: 30, mines: 99, cell: 18 },
    };

    const FLAG_SVG = '<svg class="cmp-flag" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4.4v16.2" fill="none" stroke="#1b1b1b" stroke-width="2.2" stroke-linecap="round"/><path d="M8.6 5.5 19 9.8l-10.4 4.4Z" fill="#d83b2d"/><path d="M5.2 21h11.5" fill="none" stroke="#1b1b1b" stroke-width="2.2" stroke-linecap="round"/></svg>';
    const MINE_SVG = '<svg class="cmp-mine" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8v4.1M12 17.1v4.1M2.8 12h4.1M17.1 12h4.1M5.5 5.5l2.9 2.9M15.6 15.6l2.9 2.9M18.5 5.5l-2.9 2.9M8.4 15.6l-2.9 2.9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="12" r="5.2" fill="currentColor"/><circle cx="10.3" cy="10.2" r="1.25" fill="#fff"/></svg>';

    const FACE_SMILING = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12" fill="#ffe14a" stroke="#111" stroke-width="1.8"/><circle cx="11.5" cy="13.2" r="1.55" fill="#111"/><circle cx="20.5" cy="13.2" r="1.55" fill="#111"/><path d="M10.2 19c1.8 3.4 9.8 3.4 11.6 0" fill="none" stroke="#111" stroke-width="1.8" stroke-linecap="round"/></svg>';
    const FACE_WON = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12" fill="#ffe14a" stroke="#111" stroke-width="1.8"/><path d="M6.5 11.5h19M8.2 11.5v3.1c0 1.5 1.1 2.4 2.8 2.4s2.8-.9 2.8-2.4v-3.1M18.2 11.5v3.1c0 1.5 1.1 2.4 2.8 2.4s2.8-.9 2.8-2.4v-3.1" fill="#111" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/><path d="M10.2 20.3c1.8 3.4 9.8 3.4 11.6 0" fill="none" stroke="#111" stroke-width="1.8" stroke-linecap="round"/></svg>';
    const FACE_DEAD = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12" fill="#ffe14a" stroke="#111" stroke-width="1.8"/><path d="M9.2 10.2l4.5 4.5M13.7 10.2l-4.5 4.5M18.3 10.2l4.5 4.5M22.8 10.2l-4.5 4.5" fill="none" stroke="#111" stroke-width="1.9" stroke-linecap="round"/><path d="M10.3 22.6c1.9-3.2 9.5-3.2 11.4 0" fill="none" stroke="#111" stroke-width="1.8" stroke-linecap="round"/></svg>';

    const CHISU_ICON = '<span class="cmp-appicon__tile cmp-appicon__tile--chisu"><span class="cmp-chisu-icon-glyph">尺</span><span class="cmp-chisu-icon-seal">素</span></span>';
    const SWEEP_ICON = '<span class="cmp-appicon__tile cmp-appicon__tile--sweep"><svg class="cmp-mini-sweep-svg" viewBox="0 0 64 64" aria-hidden="true"><rect x="1" y="1" width="62" height="62" rx="13" fill="#bdbdbd"/><rect x="6" y="6" width="25" height="25" fill="#c8c8c8" stroke="#fafafa" stroke-width="2"/><path d="M18 11v15M13 14.5h10" fill="none" stroke="#1b1b1b" stroke-width="2" stroke-linecap="round"/><path d="m18 12 8.5 3.3-8.5 3.4Z" fill="#d83b2d"/><rect x="33" y="6" width="25" height="25" fill="#c8c8c8" stroke="#fafafa" stroke-width="2"/><text x="45.5" y="25" text-anchor="middle" font-family="Tahoma,Arial,sans-serif" font-weight="700" font-size="20" fill="#0000ff">1</text><rect x="6" y="33" width="25" height="25" fill="#c8c8c8" stroke="#fafafa" stroke-width="2"/><text x="18.5" y="52" text-anchor="middle" font-family="Tahoma,Arial,sans-serif" font-weight="700" font-size="20" fill="#008000">2</text><rect x="33" y="33" width="25" height="25" fill="#b4b4b4" stroke="#8a8a8a" stroke-width="1"/></svg></span>';
    const SUDOKU_ICON = '<span class="cmp-appicon__tile cmp-appicon__tile--sudoku"><svg class="cmp-mini-sudoku-svg" viewBox="0 0 64 64" aria-hidden="true"><rect x="7" y="7" width="50" height="50" rx="7" fill="#f8f2e6" stroke="#8d806c" stroke-width="1.3"/><g stroke="#b6aa94" stroke-width="0.9"><path d="M23.7 7v50M40.3 7v50M7 23.7h50M7 40.3h50"/></g><g font-family="Georgia,serif" font-size="12" text-anchor="middle"><text x="15.3" y="21" fill="#4f4a3e">4</text><text x="32" y="21" fill="#4f4a3e">7</text><text x="48.3" y="37.4" fill="#a24a35">9</text><text x="15.3" y="53.3" fill="#4f4a3e">1</text></g></svg></span>';

    const BALL_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 12C6.6 8.3 10.9 7.4 14.3 9.9L19.5 7C18.8 8.7 18.8 15.3 19.5 17L14.3 14.1C10.9 16.6 6.6 15.7 4 12Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>
        <path d="M10.4 10.4C9.7 11.2 9.7 12.8 10.4 13.6" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" opacity=".62"/>
        <circle cx="7.8" cy="11.4" r=".85" fill="currentColor"/>
    </svg>`;
    const BACK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    // 只作用于 koi 里的尺素（不改 APK/公开阅读器）：隐藏滚动条，书架改成两列小封面。
    const KOI_CHISU_CSS = `
        * { scrollbar-width: none !important; -ms-overflow-style: none !important; }
        *::-webkit-scrollbar { width: 0 !important; height: 0 !important; display: none !important; }
        #shelfView .book-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 20px 12px;
        }
        #shelfView .book-card { gap: 6px; }
        #shelfView .book-cover { padding: 9px 9px 8px 13px; }
        #shelfView .cover-kicker { font-size: 8px; letter-spacing: .14em; }
        #shelfView .cover-title { font-size: 13px; line-height: 1.35; -webkit-line-clamp: 4; }
        #shelfView .cover-author { font-size: 8.5px; padding-right: 0; margin-top: 3px; }
        #shelfView .book-title { font-size: 12.5px; line-height: 1.4; -webkit-line-clamp: 3; }
        #shelfView .book-progress { font-size: 9.5px; gap: 4px; margin-top: 3px; }
        #shelfView .book-progress .dot { height: 8px; }
        #shelfView .book-menu-btn { width: 20px; height: 22px; margin: -2px -3px 0 0; font-size: 16px; }
        /* 书架顶栏的昵称不再省略号截断：放不下就完整换行，右侧「搜索 / ⋯」不遮挡它。 */
        #shelfView .brand { flex: 1 1 auto; min-width: 0; }
        #shelfView .brand h1 { display: block; white-space: normal; overflow-wrap: anywhere; }
        #shelfView .brand h1 .brand-name { display: inline; white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; }
        #shelfView .brand h1 em { white-space: nowrap; }
        /* 当前聊天只手动装订：书架右下角固定悬浮的「＋」按钮，滚动时也在；不再打开尺素就偷偷导入/更新。 */
        #shelfView { padding-bottom: calc(108px + env(safe-area-inset-bottom, 0px)); }
        #shelfView .koi-bind-fab {
            position: fixed;
            right: 18px;
            bottom: 48px;
            z-index: 55;
            display: flex;
        }
        #shelfView .koi-bind-fab[hidden] { display: none; }
        #shelfView .koi-bind-btn {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 46px;
            height: 46px;
            padding: 0 0 2px;
            border: 1px solid color-mix(in srgb, var(--accent) 74%, #1d1209);
            border-radius: 50%;
            background: var(--accent);
            color: var(--on-accent);
            box-shadow: 0 7px 18px color-mix(in srgb, var(--accent) 30%, transparent), 0 2px 4px rgba(35, 24, 15, .18);
            font-family: var(--ui);
            font-size: 30px;
            font-weight: 400;
            line-height: 1;
        }
        #shelfView .koi-bind-btn:active { background: color-mix(in srgb, var(--accent) 84%, #1d1209); transform: scale(.95); }
        #shelfView .koi-bind-btn:disabled { opacity: .58; }
    `;

    const rootId = 'cmp-root';
    let root = null;
    const el = {};

    const state = {
        open: false,
        app: 'home',
        game: null,
        timerId: 0,
        sudoku: null,
        sudokuSelected: -1,
        sudokuTimerId: 0,
        longPress: null,
        suppressNextClick: false,
        flagMode: false,
        suppressBallClickUntil: 0,
        ballDrag: null,
        clockId: 0,
    };

    /* ───────────────────────────── storage & game model ───────────────────────────── */

    function safeGetStoredGame() {
        try {
            const raw = window.localStorage.getItem(STORE_KEY);
            if (!raw) return null;
            const value = JSON.parse(raw);
            if (!isValidGame(value)) return null;
            return value;
        } catch (e) {
            return null;
        }
    }

    function saveGame() {
        if (!state.game) return;
        try {
            window.localStorage.setItem(STORE_KEY, JSON.stringify(state.game));
        } catch (e) { /* localStorage can be unavailable in private frames */ }
    }

    function isValidGame(g) {
        if (!g || !DIFFICULTIES[g.difficulty] || !Array.isArray(g.cells)) return false;
        const d = DIFFICULTIES[g.difficulty];
        if (g.rows !== d.rows || g.cols !== d.cols || g.mines !== d.mines || g.cells.length !== g.rows * g.cols) return false;
        if (!['ready', 'playing', 'won', 'lost'].includes(g.status)) return false;
        return g.cells.every(c => c && typeof c.m === 'boolean' && typeof c.r === 'boolean' && typeof c.f === 'boolean' && Number.isFinite(c.n));
    }

    function createGame(difficulty) {
        const d = DIFFICULTIES[difficulty] || DIFFICULTIES.beginner;
        return {
            v: 1,
            difficulty: DIFFICULTIES[difficulty] ? difficulty : 'beginner',
            rows: d.rows,
            cols: d.cols,
            mines: d.mines,
            cells: Array.from({ length: d.rows * d.cols }, () => ({ m: false, r: false, f: false, n: 0 })),
            status: 'ready',
            startedAt: 0,
            elapsed: 0,
            exploded: -1,
        };
    }

    function newGame(difficulty) {
        const key = DIFFICULTIES[difficulty] ? difficulty : (state.game && state.game.difficulty) || 'beginner';
        state.game = createGame(key);
        state.suppressNextClick = false;
        stopTimer();
        saveGame();
        renderSweep();
    }

    function neighborIndices(g, index) {
        const r = Math.floor(index / g.cols);
        const c = index % g.cols;
        const out = [];
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                if (!dr && !dc) continue;
                const nr = r + dr;
                const nc = c + dc;
                if (nr >= 0 && nr < g.rows && nc >= 0 && nc < g.cols) out.push(nr * g.cols + nc);
            }
        }
        return out;
    }

    function countAdjacentFlags(g, index) {
        return neighborIndices(g, index).reduce((n, i) => n + (g.cells[i].f ? 1 : 0), 0);
    }

    function placeMines(g, safeIndex) {
        const excluded = new Set([safeIndex, ...neighborIndices(g, safeIndex)]);
        const candidates = [];
        for (let i = 0; i < g.cells.length; i++) if (!excluded.has(i)) candidates.push(i);
        for (let i = candidates.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
        }
        const mineCount = Math.min(g.mines, candidates.length);
        for (let k = 0; k < mineCount; k++) g.cells[candidates[k]].m = true;
        for (let i = 0; i < g.cells.length; i++) {
            if (g.cells[i].m) continue;
            g.cells[i].n = neighborIndices(g, i).reduce((n, j) => n + (g.cells[j].m ? 1 : 0), 0);
        }
    }

    function floodOpen(g, start) {
        const stack = [start];
        const seen = new Set();
        while (stack.length) {
            const i = stack.pop();
            if (seen.has(i)) continue;
            seen.add(i);
            const c = g.cells[i];
            if (!c || c.m || c.f || c.r) continue;
            c.r = true;
            if (c.n === 0) {
                for (const j of neighborIndices(g, i)) {
                    if (!seen.has(j)) stack.push(j);
                }
            }
        }
    }

    function allSafeCellsRevealed(g) {
        return g.cells.every(c => c.m || c.r);
    }

    function currentElapsed(g) {
        if (!g) return 0;
        if (g.status === 'playing' && g.startedAt) return Math.min(999, Math.floor((Date.now() - g.startedAt) / 1000));
        return Math.min(999, Math.max(0, Math.floor(g.elapsed || 0)));
    }

    function loseGame(g, explodedIndex) {
        g.status = 'lost';
        g.exploded = explodedIndex;
        g.elapsed = currentElapsed(g);
        stopTimer();
        saveGame();
        renderSweep();
    }

    function finishWin(g) {
        g.status = 'won';
        g.elapsed = currentElapsed(g);
        g.cells.forEach(c => { if (c.m) c.f = true; });
        stopTimer();
        saveGame();
        renderSweep();
    }

    function chordCell(g, index) {
        if (g.status !== 'playing') return;
        if (countAdjacentFlags(g, index) !== g.cells[index].n) return;
        let hitMine = -1;
        for (const j of neighborIndices(g, index)) {
            const c = g.cells[j];
            if (c.f || c.r) continue;
            if (c.m) {
                if (hitMine < 0) hitMine = j;
            } else {
                floodOpen(g, j);
            }
        }
        if (hitMine >= 0) {
            loseGame(g, hitMine);
        } else if (allSafeCellsRevealed(g)) {
            finishWin(g);
        } else {
            saveGame();
            renderSweep();
        }
    }

    function revealCell(index) {
        const g = state.game;
        if (!g) return;
        if (g.status === 'won' || g.status === 'lost') return;
        const cell = g.cells[index];
        if (!cell || cell.f) return;
        if (cell.r) {
            chordCell(g, index);
            return;
        }
        if (g.status === 'ready') {
            placeMines(g, index);
            g.startedAt = Date.now();
            g.status = 'playing';
            ensureTimer();
        }
        if (g.cells[index].m) {
            loseGame(g, index);
            return;
        }
        floodOpen(g, index);
        if (allSafeCellsRevealed(g)) {
            finishWin(g);
        } else {
            saveGame();
            renderSweep();
        }
    }

    function toggleFlag(index) {
        const g = state.game;
        if (!g) return;
        if (g.status === 'won' || g.status === 'lost') return;
        const cell = g.cells[index];
        if (!cell || cell.r) return;
        cell.f = !cell.f;
        saveGame();
        renderSweep();
    }

    function setFlagMode(flagMode) {
        state.flagMode = Boolean(flagMode);
        state.suppressNextClick = false;
        renderSweep();
    }

    function formatTimer(seconds) {
        return String(Math.min(999, Math.max(0, seconds))).padStart(3, '0');
    }

    function formatMineCounter(n) {
        if (n < 0) return '-' + String(Math.min(99, Math.abs(n))).padStart(2, '0');
        return String(Math.min(999, n)).padStart(3, '0');
    }

    function faceSvg(status) {
        if (status === 'won') return FACE_WON;
        if (status === 'lost') return FACE_DEAD;
        return FACE_SMILING;
    }

    function ensureTimer() {
        if (state.timerId) return;
        state.timerId = window.setInterval(() => {
            if (!state.game || state.game.status !== 'playing') return;
            if (el.timer) el.timer.textContent = formatTimer(currentElapsed(state.game));
        }, 250);
    }

    function stopTimer() {
        if (!state.timerId) return;
        window.clearInterval(state.timerId);
        state.timerId = 0;
    }

    /* ───────────────────────────── DOM rendering ───────────────────────────── */

    // 初级 9×9 把格子放大到刚好铺满棋盘区域（包含 1px 分格），字号/图标随 --cell 一起放大。
    // 中级 16×16 与高级 30×16 保持原来的 18px 格；高级仍可横向滑动。
    function sweepCellSize(g, d) {
        if (g.difficulty !== 'beginner' || !el.boardWrap) return d.cell;
        const wrapStyle = window.getComputedStyle(el.boardWrap);
        const horizontalPadding = (parseFloat(wrapStyle.paddingLeft) || 0) + (parseFloat(wrapStyle.paddingRight) || 0);
        const available = el.boardWrap.clientWidth - horizontalPadding;
        if (!(available > 0)) return d.cell;
        const gap = 1;
        const fitted = Math.floor(((available - gap * (g.cols - 1)) / g.cols) * 1000) / 1000;
        return Math.max(d.cell, fitted);
    }

    function layoutSweepBoard(g = state.game) {
        if (!el.board || !g) return;
        const d = DIFFICULTIES[g.difficulty];
        if (!d) return;
        el.board.style.setProperty('--cell', `${sweepCellSize(g, d)}px`);
        el.board.style.gridTemplateColumns = `repeat(${g.cols}, var(--cell))`;
    }

    function renderSweep() {
        if (!root || !el.board || !state.game) return;
        const g = state.game;
        root.dataset.sweepDifficulty = g.difficulty;
        root.dataset.sweepMode = state.flagMode ? 'flag' : 'reveal';
        root.querySelectorAll('[data-difficulty]').forEach(button => {
            const active = button.dataset.difficulty === g.difficulty;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        root.querySelectorAll('button[data-sweep-mode]').forEach(button => {
            const active = (button.dataset.sweepMode === 'flag') === state.flagMode;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        if (el.face) el.face.innerHTML = faceSvg(g.status);
        if (el.mineCount) el.mineCount.textContent = formatMineCounter(g.mines - g.cells.reduce((n, c) => n + (c.f ? 1 : 0), 0));
        if (el.timer) el.timer.textContent = formatTimer(currentElapsed(g));
        if (el.sweepFoot) {
            el.sweepFoot.classList.toggle('is-win', g.status === 'won');
            el.sweepFoot.classList.toggle('is-loss', g.status === 'lost');
            if (g.status === 'won') el.sweepFoot.textContent = `清台啦 · 用时 ${g.elapsed} 秒`;
            else if (g.status === 'lost') el.sweepFoot.textContent = '踩雷了 · 点笑脸再来一局';
            else if (state.flagMode) el.sweepFoot.textContent = '插旗模式 · 轻点格子插旗 / 再点取消';
            else el.sweepFoot.textContent = g.cols > 16 ? '翻开模式 · 棋盘可左右滑动 · 桌面右键插旗' : '翻开模式 · 轻点格子翻开 · 桌面右键插旗';
        }
        layoutSweepBoard(g);
        const oldScroll = el.boardWrap ? el.boardWrap.scrollLeft : 0;
        const html = [];
        for (let i = 0; i < g.cells.length; i++) {
            const c = g.cells[i];
            const classes = ['cmp-cell'];
            let content = '';
            let aria = '未翻开';
            if (g.status === 'lost') {
                if (c.m && c.f) {
                    classes.push('is-flag');
                    content = FLAG_SVG;
                    aria = '已插旗';
                } else if (c.m) {
                    classes.push('is-revealed', 'is-mine');
                    if (i === g.exploded) classes.push('is-exploded');
                    content = MINE_SVG;
                    aria = i === g.exploded ? '踩中的地雷' : '地雷';
                } else if (c.f) {
                    classes.push('is-revealed', 'is-wrong');
                    content = MINE_SVG + '<span class="cmp-wrong-x" aria-hidden="true">×</span>';
                    aria = '插错的旗';
                } else if (c.r) {
                    classes.push('is-revealed');
                    if (c.n > 0) { content = String(c.n); aria = `数字 ${c.n}`; } else aria = '空白';
                }
            } else if (c.f) {
                classes.push('is-flag');
                content = FLAG_SVG;
                aria = '已插旗';
            } else if (c.r) {
                classes.push('is-revealed');
                if (c.n > 0) { content = String(c.n); aria = `数字 ${c.n}`; } else aria = '空白';
            }
            const attrs = `type="button" class="${classes.join(' ')}" data-index="${i}"${c.n > 0 && c.r && !c.m && g.status !== 'lost' ? ` data-n="${c.n}"` : ''}${g.status === 'lost' && c.r && c.n > 0 && !c.m ? ` data-n="${c.n}"` : ''} aria-label="${aria}"`;
            html.push(`<button ${attrs}>${content}</button>`);
        }
        el.board.innerHTML = html.join('');
        if (el.boardWrap) el.boardWrap.scrollLeft = oldScroll;
        if (g.status === 'playing') ensureTimer();
    }

    function updateClock() {
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        if (el.statusTime) el.statusTime.textContent = `${hh}:${mm}`;
        if (el.homeClock) el.homeClock.textContent = `${hh}:${mm}`;
        if (el.homeDate) el.homeDate.textContent = formatChineseDate(now);
    }

    /* ───────────────────────────── 数独 ───────────────────────────── */

    const SUDOKU_STORE_KEY = 'chisu-mini-phone:sudoku:v1';
    const SUDOKU_DIFFICULTIES = {
        beginner: { label: '初级', clues: 40 },
        intermediate: { label: '中级', clues: 32 },
        expert: { label: '高级', clues: 26 },
    };
    const SUDOKU_BIT_COUNT = Array.from({ length: 512 }, (_, mask) => {
        let n = 0;
        let m = mask;
        while (m) { m &= m - 1; n++; }
        return n;
    });

    function shuffleSudoku(items) {
        for (let i = items.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [items[i], items[j]] = [items[j], items[i]];
        }
        return items;
    }

    function generateSolvedSudoku() {
        const grid = new Array(81).fill(0);
        const rows = new Array(9).fill(0), cols = new Array(9).fill(0), boxes = new Array(9).fill(0);
        const fill = pos => {
            if (pos === 81) return true;
            const r = Math.floor(pos / 9), c = pos % 9, b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
            for (const d of shuffleSudoku([1, 2, 3, 4, 5, 6, 7, 8, 9])) {
                const bit = 1 << (d - 1);
                if ((rows[r] | cols[c] | boxes[b]) & bit) continue;
                grid[pos] = d;
                rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
                if (fill(pos + 1)) return true;
                rows[r] ^= bit; cols[c] ^= bit; boxes[b] ^= bit;
            }
            grid[pos] = 0;
            return false;
        };
        if (!fill(0)) throw new Error('[koi] 数独生成失败');
        return grid;
    }

    function countSudokuSolutions(grid, limit = 2) {
        const rows = new Array(9).fill(0), cols = new Array(9).fill(0), boxes = new Array(9).fill(0);
        const work = grid.slice();
        for (let i = 0; i < 81; i++) {
            const v = work[i];
            if (!v) continue;
            const r = Math.floor(i / 9), c = i % 9, b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
            const bit = 1 << (v - 1);
            if ((rows[r] | cols[c] | boxes[b]) & bit) return 0;
            rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
        }
        const search = () => {
            let best = -1, bestMask = 0, bestCount = 10;
            for (let i = 0; i < 81; i++) {
                if (work[i]) continue;
                const r = Math.floor(i / 9), c = i % 9, b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
                const mask = (~(rows[r] | cols[c] | boxes[b])) & 0x1ff;
                const count = SUDOKU_BIT_COUNT[mask];
                if (!count) return 0;
                if (count < bestCount) {
                    best = i; bestMask = mask; bestCount = count;
                    if (count === 1) break;
                }
            }
            if (best < 0) return 1;
            const r = Math.floor(best / 9), c = best % 9, b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
            let total = 0;
            let mask = bestMask;
            while (mask) {
                const bit = mask & -mask;
                mask &= mask - 1;
                const d = 32 - Math.clz32(bit);
                work[best] = d;
                rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
                total += search();
                rows[r] ^= bit; cols[c] ^= bit; boxes[b] ^= bit;
                work[best] = 0;
                if (total >= limit) return total;
            }
            return total;
        };
        return search();
    }

    function createSudokuPuzzle(difficulty) {
        const key = SUDOKU_DIFFICULTIES[difficulty] ? difficulty : 'beginner';
        const target = SUDOKU_DIFFICULTIES[key].clues;
        const solution = generateSolvedSudoku();
        let givens = null;
        for (let attempt = 0; attempt < 3 && !givens; attempt++) {
            const puzzle = solution.slice();
            let clues = 81;
            for (const i of shuffleSudoku(Array.from({ length: 81 }, (_, n) => n))) {
                if (clues <= target) break;
                const old = puzzle[i];
                puzzle[i] = 0;
                if (countSudokuSolutions(puzzle, 2) === 1) clues--;
                else puzzle[i] = old;
            }
            if (clues <= target || attempt === 2) givens = puzzle;
        }
        return {
            v: 1,
            difficulty: key,
            givens,
            solution,
            values: givens.slice(),
            status: 'playing',
            elapsed: 0,
            startedAt: 0,
        };
    }

    function isValidSudoku(g) {
        if (!g || !SUDOKU_DIFFICULTIES[g.difficulty] || !['playing', 'won'].includes(g.status)) return false;
        if (!Number.isFinite(g.elapsed) || !Number.isFinite(g.startedAt)) return false;
        const isDigits = (a, allowZero) => Array.isArray(a) && a.length === 81 && a.every(v => Number.isInteger(v) && v >= (allowZero ? 0 : 1) && v <= 9);
        if (!isDigits(g.givens, true) || !isDigits(g.solution, false) || !isDigits(g.values, true)) return false;
        if (!g.givens.some(Boolean)) return false;
        for (let i = 0; i < 81; i++) {
            if (g.givens[i] && (g.givens[i] !== g.solution[i] || g.values[i] !== g.givens[i])) return false;
        }
        if (g.status === 'won' && !g.values.every((v, i) => v === g.solution[i])) return false;
        return true;
    }

    function safeGetStoredSudoku() {
        try {
            const raw = window.localStorage.getItem(SUDOKU_STORE_KEY);
            if (!raw) return null;
            const value = JSON.parse(raw);
            return isValidSudoku(value) ? value : null;
        } catch (e) {
            return null;
        }
    }

    function saveSudoku() {
        if (!state.sudoku) return;
        try {
            window.localStorage.setItem(SUDOKU_STORE_KEY, JSON.stringify(state.sudoku));
        } catch (e) { /* localStorage can be unavailable in private frames */ }
    }

    function currentSudokuElapsed(g) {
        if (!g) return 0;
        if (g.status === 'playing' && g.startedAt) return Math.min(5999, Math.floor((Date.now() - g.startedAt) / 1000));
        return Math.max(0, Math.min(5999, Math.floor(g.elapsed || 0)));
    }

    function formatSudokuTime(seconds) {
        const s = Math.max(0, Math.min(5999, Math.floor(seconds || 0)));
        return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    }

    function sudokuConflictFlags(g) {
        const flags = new Array(81).fill(false);
        if (!g) return flags;
        for (let i = 0; i < 81; i++) {
            const v = g.values[i];
            if (!v) continue;
            const r = Math.floor(i / 9), c = i % 9;
            for (let j = i + 1; j < 81; j++) {
                if (g.values[j] !== v) continue;
                const r2 = Math.floor(j / 9), c2 = j % 9;
                if (r === r2 || c === c2 || (Math.floor(r / 3) === Math.floor(r2 / 3) && Math.floor(c / 3) === Math.floor(c2 / 3))) {
                    flags[i] = true;
                    flags[j] = true;
                }
            }
        }
        return flags;
    }

    function ensureSudokuTimer() {
        if (state.sudokuTimerId) return;
        state.sudokuTimerId = window.setInterval(() => {
            if (!state.sudoku || state.sudoku.status !== 'playing') return;
            if (el.sudokuTimer) el.sudokuTimer.textContent = formatSudokuTime(currentSudokuElapsed(state.sudoku));
        }, 250);
    }

    function stopSudokuTimer() {
        if (!state.sudokuTimerId) return;
        window.clearInterval(state.sudokuTimerId);
        state.sudokuTimerId = 0;
    }

    function newSudokuGame(difficulty) {
        const key = SUDOKU_DIFFICULTIES[difficulty] ? difficulty : ((state.sudoku && state.sudoku.difficulty) || 'beginner');
        stopSudokuTimer();
        state.sudoku = createSudokuPuzzle(key);
        state.sudokuSelected = -1;
        saveSudoku();
        if (root) renderSudoku();
        return state.sudoku;
    }

    function selectSudokuCell(index) {
        if (!state.sudoku || !Number.isInteger(index) || index < 0 || index >= 81) return;
        state.sudokuSelected = index;
        renderSudoku();
    }

    function inputSudokuNumber(num) {
        const g = state.sudoku;
        if (!g || g.status === 'won') return;
        const index = state.sudokuSelected;
        if (!Number.isInteger(index) || index < 0 || index >= 81) return;
        if (g.givens[index]) return;
        const next = Number.isInteger(num) && num >= 1 && num <= 9 ? num : 0;
        if (g.values[index] === next) return;
        if (!g.startedAt) g.startedAt = Date.now();
        g.values[index] = next;
        if (g.values.every((v, i) => v === g.solution[i])) {
            g.elapsed = currentSudokuElapsed(g);
            g.startedAt = 0;
            g.status = 'won';
            stopSudokuTimer();
        }
        saveSudoku();
        renderSudoku();
    }

    function renderSudoku() {
        if (!root || !el.sudokuBoard || !state.sudoku) return;
        const g = state.sudoku;
        root.dataset.sudokuDifficulty = g.difficulty;
        const selected = state.sudokuSelected;
        const selectedRow = selected >= 0 ? Math.floor(selected / 9) : -1;
        const selectedCol = selected >= 0 ? selected % 9 : -1;
        const selectedValue = selected >= 0 ? g.values[selected] : 0;
        const selectedGiven = selected >= 0 && Boolean(g.givens[selected]);
        const conflicts = sudokuConflictFlags(g);
        let filled = 0;
        root.querySelectorAll('[data-sudoku-difficulty]').forEach(button => {
            const active = button.dataset.sudokuDifficulty === g.difficulty;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        const cells = [];
        for (let i = 0; i < 81; i++) {
            const v = g.values[i];
            const given = Boolean(g.givens[i]);
            const r = Math.floor(i / 9), c = i % 9;
            const classes = ['cmp-sudoku-cell'];
            if (given) classes.push('is-given');
            if (v) filled++;
            if (selected >= 0 && i !== selected && (r === selectedRow || c === selectedCol || (Math.floor(r / 3) === Math.floor(selectedRow / 3) && Math.floor(c / 3) === Math.floor(selectedCol / 3)))) classes.push('is-peer');
            if (selectedValue && v === selectedValue && i !== selected) classes.push('is-same');
            if (i === selected) classes.push('is-selected');
            if (conflicts[i]) classes.push('is-conflict');
            if (c === 2 || c === 5) classes.push('is-box-right');
            if (r === 2 || r === 5) classes.push('is-box-bottom');
            if (c === 8) classes.push('is-last-col');
            if (r === 8) classes.push('is-last-row');
            const valueLabel = !v ? '空格' : (given ? `题目数字 ${v}` : `已填 ${v}`);
            const aria = `第 ${r + 1} 行第 ${c + 1} 列，${valueLabel}${conflicts[i] ? '，重复' : ''}`;
            cells.push(`<button type="button" class="${classes.join(' ')}" data-sudoku-index="${i}" aria-label="${aria}" aria-pressed="${i === selected ? 'true' : 'false'}">${v || ''}</button>`);
        }
        el.sudokuBoard.innerHTML = cells.join('');
        if (el.sudokuProgress) el.sudokuProgress.textContent = `${filled} / 81`;
        if (el.sudokuTimer) el.sudokuTimer.textContent = formatSudokuTime(currentSudokuElapsed(g));
        if (el.sudokuFoot) {
            el.sudokuFoot.classList.toggle('is-win', g.status === 'won');
            el.sudokuFoot.classList.toggle('is-warn', g.status !== 'won' && conflicts.some(Boolean));
            if (g.status === 'won') el.sudokuFoot.textContent = `完成了 · 用时 ${formatSudokuTime(g.elapsed)}`;
            else if (conflicts.some(Boolean)) el.sudokuFoot.textContent = '有重复数字，再改改。';
            else if (selectedGiven) el.sudokuFoot.textContent = '题目给出的数字，不能修改。';
            else if (selected >= 0) el.sudokuFoot.textContent = '选数字填入，重复会标红。';
            else el.sudokuFoot.textContent = '点一个空格，再选数字。';
        }
        root.querySelectorAll('[data-sudoku-num]').forEach(button => { button.disabled = g.status === 'won'; });
        if (g.status === 'playing' && g.startedAt) ensureSudokuTimer();
    }

    function formatChineseDate(date) {
        const months = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
        const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
        return `${months[date.getMonth()]}月${date.getDate()}日 · ${weekdays[date.getDay()]}`;
    }

    function ensureChisuFrame() {
        if (!el.chisuFrame) return;
        if (el.chisuFrame.dataset.loaded === 'true') return;
        const base = window.__CHISU_MINI_PHONE_BASE__ || new URL('./', window.location.href).href;
        el.chisuFrame.dataset.loaded = 'true';
        el.chisuFrame.src = new URL('chisu/reader.html', base).href;
    }

    function installChisuKoiStyle() {
        try {
            const doc = el.chisuFrame && el.chisuFrame.contentDocument;
            if (!doc || !doc.head || doc.getElementById('koiChisuOverrides')) return;
            const style = doc.createElement('style');
            style.id = 'koiChisuOverrides';
            style.textContent = KOI_CHISU_CSS;
            doc.head.appendChild(style);
        } catch (e) { /* iframe still navigating */ }
    }

    let liveChatSyncPromise = null;
    let koiChatBindBusy = false;
    let koiRenderRuleSyncPromise = null;

    function koiChisuDocument() {
        try { return el.chisuFrame ? el.chisuFrame.contentDocument : null; } catch (e) { return null; }
    }

    function currentTavernBindableMessages() {
        const context = readCurrentTavernContext();
        if (!context || !Array.isArray(context.chat)) return [];
        return context.chat.filter(m => m && (typeof m.mes === 'string' || Array.isArray(m.swipes)));
    }

    function bindKoiChatButton() {
        const doc = koiChisuDocument();
        const button = doc && doc.getElementById('koiBindChatBtn');
        if (!button || button.dataset.koiBound === '1') return;
        button.dataset.koiBound = '1';
        button.addEventListener('click', () => { void handleKoiChatBindClick(); });
    }

    function refreshKoiChatBindButton() {
        const doc = koiChisuDocument();
        const bar = doc && doc.getElementById('koiBindBar');
        const button = doc && doc.getElementById('koiBindChatBtn');
        if (!bar || !button) return;
        const available = currentTavernBindableMessages().length > 0;
        bar.hidden = !available;
        button.disabled = !available || koiChatBindBusy;
        button.textContent = koiChatBindBusy ? '…' : '+';
        const label = koiChatBindBusy ? '正在装订当前聊天' : '装订当前聊天';
        button.setAttribute('aria-label', label);
        button.title = label;
    }

    async function handleKoiChatBindClick() {
        if (koiChatBindBusy) return false;
        koiChatBindBusy = true;
        refreshKoiChatBindButton();
        try {
            return await syncCurrentChatToChisu();
        } finally {
            koiChatBindBusy = false;
            refreshKoiChatBindButton();
        }
    }

    // 酒馆 Regex 只是“怎么显示”，和是否装订当前聊天无关：打开尺素时仍然自动读取，
    // 让已有书继续按当前酒馆规则渲染；它不写书、不创建新书，也不更新聊天内容。
    function refreshTavernRenderRules(context) {
        if (koiRenderRuleSyncPromise) return koiRenderRuleSyncPromise;
        koiRenderRuleSyncPromise = (async () => {
            let reader;
            try { reader = el.chisuFrame && el.chisuFrame.contentWindow.__srbookReader; } catch (e) { return false; }
            if (!reader || typeof reader.setTavernRenderRules !== 'function') return false;
            const current = context || readCurrentTavernContext();
            if (!current) return false;
            try {
                const tavernRules = await readTavernRegexScripts(current);
                reader.setTavernRenderRules(tavernRegexToRenderRules(tavernRules, current));
                return true;
            } catch (e) {
                console.warn('[koi] 同步酒馆正则失败（不影响已有书阅读）', e);
                return false;
            }
        })().finally(() => { koiRenderRuleSyncPromise = null; });
        return koiRenderRuleSyncPromise;
    }

    function readCurrentTavernContext() {
        try {
            const tavern = window.SillyTavern;
            if (!tavern || typeof tavern.getContext !== 'function') return null;
            const context = tavern.getContext();
            return context && Array.isArray(context.chat) ? context : null;
        } catch (e) {
            return null;
        }
    }

    async function readTavernRegexScripts(context) {
        const settings = context && context.extensionSettings;
        if (!settings) return [];
        if (Array.isArray(settings.disabledExtensions) && settings.disabledExtensions.includes('regex')) return [];
        // 真实酒馆里读 Regex 扩展的同一份脚本列表（含已允许的角色/预设作用域）；预览页没有模块，退回全局列表。
        try {
            const extensionBase = String(window.__CHISU_MINI_PHONE_BASE__ || '');
            if (extensionBase.includes('/scripts/extensions/third-party/')) {
                const engine = await import(new URL('../../regex/engine.js', extensionBase).href);
                if (engine && typeof engine.getRegexScripts === 'function') return engine.getRegexScripts({ allowedOnly: true });
            }
        } catch (e) {
            console.warn('[koi] 读取酒馆正则扩展失败，改用全局正则列表', e);
        }
        return Array.isArray(settings.regex) ? settings.regex : [];
    }

    // 只接 SillyTavern Regex 中「仅格式显示」、作用于用户输入/AI 回复的规则。
    // 不执行 promptOnly 规则，也不复制/改写 ST 的设置；替换仍由尺素的白名单解析器渲染。
    function tavernRegexToRenderRules(scripts, context) {
        const out = [];
        for (const s of (Array.isArray(scripts) ? scripts : [])) {
            if (!s || s.disabled === true || s.promptOnly === true || s.markdownOnly !== true) continue;
            if (typeof s.findRegex !== 'string' || !s.findRegex.trim() || typeof s.replaceString !== 'string') continue;
            const placement = Array.isArray(s.placement) ? s.placement.filter(p => p === 1 || p === 2) : [];
            if (!placement.length) continue;
            if (Array.isArray(s.trimStrings) && s.trimStrings.length) continue;
            if (Number(s.substituteRegex || 0) !== 0) continue;
            const hasDepthLimit = v => v !== null && v !== undefined && !Number.isNaN(Number(v)) && Number(v) >= 0;
            if (hasDepthLimit(s.minDepth) || hasDepthLimit(s.maxDepth)) continue;
            let replaceString = s.replaceString;
            try {
                if (typeof context.substituteParams === 'function') replaceString = context.substituteParams(replaceString);
            } catch (e) { /* 宏展开失败时保留原替换文本 */ }
            replaceString = replaceString.replace(/\{\{match\}\}/gi, () => '$&');
            out.push({
                scriptName: `酒馆 · ${String(s.scriptName || '未命名').slice(0, 70)}`,
                findRegex: s.findRegex,
                replaceString,
                disabled: false,
                placement,
            });
        }
        return out;
    }

    // 在酒馆里不该还要用户先导出文件：点开尺素时，把当前 ST 聊天装订成一本，
    // 用和文件导入完全相同的解析/排版/渲染流程。预览页没有 SillyTavern 时跳过。
    function syncCurrentChatToChisu() {
        if (liveChatSyncPromise) return liveChatSyncPromise;
        liveChatSyncPromise = (async () => {
            if (!el.chisuFrame) return false;
            let readerWindow, reader, importer;
            try {
                readerWindow = el.chisuFrame.contentWindow;
                reader = readerWindow && readerWindow.__srbookReader;
                importer = readerWindow && readerWindow.SrBookChatImport;
            } catch (e) { return false; }
            const context = readCurrentTavernContext();
            if (!reader || !importer || !context) return false;
            const messages = currentTavernBindableMessages();
            if (!messages.length) return false;

            await refreshTavernRenderRules(context);

            const metadata = context.chatMetadata && typeof context.chatMetadata === 'object' ? context.chatMetadata : {};
            const rawTitle = metadata.chat_title || metadata.title || context.chatId || context.name2 || '当前聊天';
            const title = String(rawTitle).replace(/\.jsonl$/i, '').replace(/\s+/g, ' ').trim().slice(0, 120) || '当前聊天';
            const liveChatId = `live:${String(context.groupId || '')}:${String(context.chatId || title)}`;
            try {
                const rawBook = importer.parseImportText(JSON.stringify(messages), title, {
                    statusPatterns: typeof reader.getStatusFilterPatterns === 'function' ? reader.getStatusFilterPatterns() : [],
                });
                rawBook.source = { app: 'SillyTavern current chat', chatId: liveChatId, kind: 'live' };
                const book = reader.normalizeBook(rawBook, title);
                await reader.importBook(book);
                await reader.refreshShelf();
                await reader.openBook(book.id);
                return true;
            } catch (e) {
                console.warn('[koi] 把当前酒馆聊天装订成书失败', e);
                return false;
            }
        })().finally(() => { liveChatSyncPromise = null; });
        return liveChatSyncPromise;
    }

    function applyApp() {
        if (!root) return;
        root.dataset.app = state.app;
        if (el.chisuFrame) el.chisuFrame.setAttribute('aria-hidden', state.app === 'chisu' ? 'false' : 'true');
        if (state.app === 'minesweeper') renderSweep();
        if (state.app === 'sudoku') renderSudoku();
        if (state.app === 'chisu') ensureChisuFrame();
    }

    function openApp(name) {
        if (!['home', 'chisu', 'minesweeper', 'sudoku'].includes(name)) return;
        if (name === 'sudoku' && !state.sudoku) {
            state.sudoku = createSudokuPuzzle('beginner');
            state.sudokuSelected = -1;
            saveSudoku();
        }
        state.app = name;
        applyApp();
        if (name === 'chisu' && el.chisuFrame && el.chisuFrame.closest('.cmp-app')?.classList.contains('is-loaded')) {
            refreshKoiChatBindButton();
            void refreshTavernRenderRules();
        }
    }

    function clampNumber(value, min, max) {
        return Math.min(Math.max(value, min), Math.max(min, max));
    }

    function readStoredBallPosition() {
        try {
            const value = JSON.parse(window.localStorage.getItem(BALL_POS_KEY) || 'null');
            if (value && Number.isFinite(value.left) && Number.isFinite(value.top)) return value;
        } catch (e) { /* ignore */ }
        return null;
    }

    function setBallPosition(left, top) {
        if (!root || !el.ball) return null;
        const rr = root.getBoundingClientRect();
        const width = el.ball.offsetWidth;
        const height = el.ball.offsetHeight;
        const margin = rr.width <= 430 ? 6 : 10;
        const x = clampNumber(left, margin, rr.width - width - margin);
        const y = clampNumber(top, margin, rr.height - height - margin);
        el.ball.style.left = `${Math.round(x)}px`;
        el.ball.style.top = `${Math.round(y)}px`;
        el.ball.style.right = 'auto';
        el.ball.style.bottom = 'auto';
        return { left: Math.round(x), top: Math.round(y) };
    }

    function getBallPosition() {
        if (!root || !el.ball) return { left: 0, top: 0 };
        const rr = root.getBoundingClientRect();
        const br = el.ball.getBoundingClientRect();
        return { left: br.left - rr.left, top: br.top - rr.top };
    }

    function saveBallPosition(position = getBallPosition()) {
        try {
            window.localStorage.setItem(BALL_POS_KEY, JSON.stringify({ left: Math.round(position.left), top: Math.round(position.top) }));
        } catch (e) { /* ignore */ }
    }

    function restoreBallPosition() {
        const position = readStoredBallPosition();
        if (position) setBallPosition(position.left, position.top);
    }

    function placePhone() {
        if (!root || !el.phone || !el.ball) return;
        const rr = root.getBoundingClientRect();
        const br = el.ball.getBoundingClientRect();
        const pw = el.phone.offsetWidth;
        const ph = el.phone.offsetHeight;
        if (!pw || !ph) return;
        const wide = rr.width > 430;
        const marginX = wide ? 26 : 8;
        const marginY = wide ? 14 : 8;
        const gap = wide ? 14 : 10;
        let left = Math.round(br.left - rr.left + br.width / 2 - pw / 2);
        left = clampNumber(left, marginX, rr.width - pw - marginX);
        let top = Math.round(br.top - rr.top - ph - gap);
        if (top < marginY) {
            const below = Math.round(br.bottom - rr.top + gap);
            if (below + ph <= rr.height - marginY) top = below;
        }
        top = clampNumber(top, marginY, rr.height - ph - marginY);
        el.phone.style.left = `${left}px`;
        el.phone.style.top = `${top}px`;
    }

    function adjustToViewport() {
        if (!root || !el.ball) return;
        if (el.ball.style.left) {
            const position = getBallPosition();
            setBallPosition(position.left, position.top);
        }
        if (state.open) placePhone();
        if (state.open && state.app === 'minesweeper') layoutSweepBoard();
    }

    function openPhone() {
        if (!root) return;
        placePhone();
        state.open = true;
        root.dataset.open = 'true';
        if (el.phone) el.phone.setAttribute('aria-hidden', 'false');
        if (el.ball) {
            el.ball.setAttribute('aria-expanded', 'true');
            el.ball.setAttribute('aria-label', '收起 koi');
            el.ball.dataset.tip = '收起';
        }
        updateClock();
        applyApp();
        if (state.app === 'chisu' && el.chisuFrame && el.chisuFrame.closest('.cmp-app')?.classList.contains('is-loaded')) {
            refreshKoiChatBindButton();
            void refreshTavernRenderRules();
        }
    }

    function closePhone() {
        if (!root) return;
        state.open = false;
        root.dataset.open = 'false';
        if (el.phone) el.phone.setAttribute('aria-hidden', 'true');
        if (el.ball) {
            el.ball.setAttribute('aria-expanded', 'false');
            el.ball.setAttribute('aria-label', '打开 koi');
            el.ball.dataset.tip = 'koi';
        }
        cancelLongPress();
    }

    function togglePhone() {
        if (state.open) closePhone(); else openPhone();
    }

    function cancelLongPress() {
        if (!state.longPress) return;
        window.clearTimeout(state.longPress.timer);
        state.longPress = null;
    }

    function bindEvents() {
        root.addEventListener('click', event => {
            const button = event.target && event.target.closest ? event.target.closest('button') : null;
            if (!button || !root.contains(button)) return;
            if (button.dataset.index !== undefined) {
                if (state.suppressNextClick) {
                    state.suppressNextClick = false;
                    return;
                }
                const index = Number(button.dataset.index);
                if (state.flagMode) toggleFlag(index); else revealCell(index);
                return;
            }
            if (button.classList.contains('cmp-ball')) {
                if (Date.now() < state.suppressBallClickUntil) return;
                togglePhone();
                return;
            }
            if (button.dataset.openApp) {
                openApp(button.dataset.openApp);
                return;
            }
            if (button.dataset.sudokuIndex !== undefined) {
                selectSudokuCell(Number(button.dataset.sudokuIndex));
                return;
            }
            if (button.dataset.sudokuDifficulty) {
                if (!state.sudoku || button.dataset.sudokuDifficulty !== state.sudoku.difficulty) newSudokuGame(button.dataset.sudokuDifficulty);
                return;
            }
            if (button.dataset.sudokuNum !== undefined) {
                inputSudokuNumber(Number(button.dataset.sudokuNum));
                return;
            }
            if (button.dataset.difficulty) {
                if (button.dataset.difficulty !== state.game.difficulty) newGame(button.dataset.difficulty);
                return;
            }
            if (button.dataset.sweepMode) {
                setFlagMode(button.dataset.sweepMode === 'flag');
                return;
            }
            if (button.dataset.action === 'home') {
                cancelLongPress();
                openApp('home');
                return;
            }
            if (button.dataset.action === 'exit') {
                cancelLongPress();
                closePhone();
                return;
            }
            if (button.dataset.action === 'new-game') {
                newGame(state.game.difficulty);
                return;
            }
            if (button.dataset.action === 'new-sudoku') {
                newSudokuGame((state.sudoku && state.sudoku.difficulty) || 'beginner');
            }
        });

        root.addEventListener('contextmenu', event => {
            const cell = event.target && event.target.closest ? event.target.closest('.cmp-cell') : null;
            if (!cell) return;
            event.preventDefault();
            toggleFlag(Number(cell.dataset.index));
        });

        root.addEventListener('pointerdown', event => {
            if (!state.open || state.app !== 'minesweeper') return;
            const cell = event.target && event.target.closest ? event.target.closest('.cmp-cell') : null;
            if (!cell) return;
            state.suppressNextClick = false;
            if (event.pointerType === 'mouse' || event.button !== 0) return;
            const g = state.game;
            if (!g || g.status === 'won' || g.status === 'lost') return;
            cancelLongPress();
            const index = Number(cell.dataset.index);
            state.longPress = {
                index,
                x: event.clientX,
                y: event.clientY,
                timer: window.setTimeout(() => {
                    state.longPress = null;
                    state.suppressNextClick = true;
                    toggleFlag(index);
                }, 420),
            };
        }, { passive: true });

        window.addEventListener('pointermove', event => {
            if (!state.longPress) return;
            if (Math.abs(event.clientX - state.longPress.x) > 8 || Math.abs(event.clientY - state.longPress.y) > 8) cancelLongPress();
        }, { passive: true });
        window.addEventListener('pointerup', cancelLongPress, { passive: true });
        window.addEventListener('pointercancel', cancelLongPress, { passive: true });

        document.addEventListener('pointerdown', event => {
            if (!state.open || !root) return;
            if (event.target === root || (root.contains && root.contains(event.target))) return;
            closePhone();
        }, true);

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && state.open) closePhone();
        });

        if (el.chisuFrame) {
            el.chisuFrame.addEventListener('load', () => {
                installChisuKoiStyle();
                const app = el.chisuFrame.closest('.cmp-app');
                if (!app) return;
                const started = Date.now();
                const revealWhenChisuIsReady = () => {
                    let ready = false;
                    try {
                        const win = el.chisuFrame.contentWindow;
                        const doc = win.document;
                        const splash = doc.getElementById('splashScreen');
                        ready = Boolean(win.__srbookReader) && doc.readyState === 'complete' && (!splash || splash.classList.contains('is-hiding'));
                    } catch (e) { /* iframe still navigating */ }
                    if (ready) {
                        bindKoiChatButton();
                        refreshKoiChatBindButton();
                        void refreshTavernRenderRules().catch(() => false).finally(() => app.classList.add('is-loaded'));
                        return;
                    }
                    if (Date.now() - started > 15000) {
                        app.classList.add('is-loaded');
                        return;
                    }
                    window.setTimeout(revealWhenChisuIsReady, 80);
                };
                revealWhenChisuIsReady();
            });
        }

        // 拖动悬浮球：轻点仍然是打开/收起，移动超过一点点才算拖拽。
        root.addEventListener('pointerdown', event => {
            const ball = event.target && event.target.closest ? event.target.closest('.cmp-ball') : null;
            if (!ball || state.ballDrag) return;
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            const rr = root.getBoundingClientRect();
            const br = ball.getBoundingClientRect();
            state.ballDrag = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                left: br.left - rr.left,
                top: br.top - rr.top,
                moved: false,
                ball,
            };
        });

        window.addEventListener('pointermove', event => {
            const drag = state.ballDrag;
            if (!drag) return;
            if (event.pointerId !== drag.pointerId) return;
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            if (!drag.moved && Math.hypot(dx, dy) < 5) return;
            if (!drag.moved) {
                drag.moved = true;
                drag.ball.classList.add('is-dragging');
                try { drag.ball.setPointerCapture(drag.pointerId); } catch (e) { /* ignore */ }
                if (state.open) closePhone();
            }
            const next = setBallPosition(drag.left + dx, drag.top + dy);
            if (next) drag.current = next;
        }, { passive: true });

        const finishBallDrag = event => {
            const drag = state.ballDrag;
            if (!drag) return;
            if (event && event.pointerId !== undefined && drag.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
            state.ballDrag = null;
            drag.ball.classList.remove('is-dragging');
            try { drag.ball.releasePointerCapture(drag.pointerId); } catch (e) { /* ignore */ }
            if (drag.moved) {
                saveBallPosition(drag.current || undefined);
                state.suppressBallClickUntil = Date.now() + 250;
            }
        };
        window.addEventListener('pointerup', finishBallDrag, { passive: true });
        window.addEventListener('pointercancel', finishBallDrag, { passive: true });

        let viewportFrame = 0;
        const scheduleViewportAdjust = () => {
            if (viewportFrame) return;
            viewportFrame = window.requestAnimationFrame(() => {
                viewportFrame = 0;
                adjustToViewport();
            });
        };
        window.addEventListener('resize', scheduleViewportAdjust, { passive: true });
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', scheduleViewportAdjust, { passive: true });
            window.visualViewport.addEventListener('scroll', scheduleViewportAdjust, { passive: true });
        }
    }

    function mount() {
        if (root || !document.body) return;
        if (document.getElementById(rootId)) return;

        root = document.createElement('div');
        root.id = rootId;
        root.dataset.open = 'false';
        root.dataset.app = 'home';
        root.innerHTML = `
            <button class="cmp-ball" type="button" aria-label="打开 koi" aria-controls="cmpPhone" aria-expanded="false" data-tip="koi">${BALL_SVG}</button>
            <section id="cmpPhone" class="cmp-phone" role="dialog" aria-modal="false" aria-label="koi 小手机" aria-hidden="true">
                <div class="cmp-screen">
                    <button class="cmp-island" type="button" data-action="exit" aria-label="点按黑条收起 koi" title="收起 koi"></button>
                    <div class="cmp-statusbar">
                        <span class="cmp-statusbar__time" aria-hidden="true">12:00</span>
                        <span class="cmp-statusbar__right" aria-hidden="true">
                            <svg viewBox="0 0 18 14" aria-hidden="true"><path d="M1 5.5C5.5 1 12.5 1 17 5.5M4 8.5c2.9-2.8 7.1-2.8 10 0M7 11.2c1.2-1.1 2.8-1.1 4 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="9" cy="13" r=".7" fill="currentColor"/></svg>
                            <svg viewBox="0 0 25 14" aria-hidden="true"><rect x="1" y="2" width="20" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="3" y="4" width="14" height="6" rx="1" fill="currentColor"/><path d="M23 5.2v3.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
                        </span>
                    </div>
                    <div class="cmp-apps">
                        <section class="cmp-app cmp-app--home" data-view="home" aria-label="koi 桌面">
                            <svg class="cmp-home-art" viewBox="0 0 320 620" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
                                <defs>
                                    <radialGradient id="cmpSunGlow" cx="50%" cy="50%" r="50%">
                                        <stop offset="0" stop-color="#edbf72" stop-opacity=".68"/>
                                        <stop offset=".58" stop-color="#edbf72" stop-opacity=".21"/>
                                        <stop offset="1" stop-color="#edbf72" stop-opacity="0"/>
                                    </radialGradient>
                                </defs>
                                <circle cx="249" cy="96" r="108" fill="url(#cmpSunGlow)"/>
                                <circle cx="249" cy="96" r="33" fill="#e5b36c" opacity=".61"/>
                                <path d="M0 448 C44 418 78 441 112 407 C145 374 172 424 208 413 C243 401 278 427 320 405 V620 H0Z" fill="#d2d3bd" opacity=".53"/>
                                <path d="M0 482 C39 460 75 472 112 451 C148 430 176 466 211 461 C248 456 282 473 320 450 V620 H0Z" fill="#c3ceba" opacity=".54"/>
                                <path d="M0 523 C55 510 89 529 127 500 C164 472 200 512 236 503 C271 494 296 512 320 500 V620 H0Z" fill="#afc0ad" opacity=".51"/>
                                <path d="M0 574 C62 553 110 578 151 551 C193 524 234 564 275 548 C294 541 306 545 320 553 V620 H0Z" fill="#99ad9d" opacity=".43"/>
                                <path d="M216 178c6-4 11-4 17 0M235 165c4-3 8-3 12 0" fill="none" stroke="#6b6f5e" stroke-width="1.4" stroke-linecap="round" opacity=".42"/>
                            </svg>
                            <div class="cmp-home-copy">
                                <p class="cmp-home-date" id="cmpHomeDate"></p>
                                <p class="cmp-home-clock" id="cmpHomeClock">12:00</p>
                                <p class="cmp-home-motto">今天也读一页。</p>
                            </div>
                            <div class="cmp-home-apps" role="list" aria-label="应用">
                                <button class="cmp-appicon" type="button" data-open-app="chisu" role="listitem" aria-label="打开尺素">${CHISU_ICON}<span class="cmp-appicon__name">尺素</span></button>
                                <button class="cmp-appicon" type="button" data-open-app="minesweeper" role="listitem" aria-label="打开扫雷">${SWEEP_ICON}<span class="cmp-appicon__name">扫雷</span></button>
                                <button class="cmp-appicon" type="button" data-open-app="sudoku" role="listitem" aria-label="打开数独">${SUDOKU_ICON}<span class="cmp-appicon__name">数独</span></button>
                            </div>
                            <p class="cmp-home-foot">koi · 试玩版</p>
                        </section>

                        <section class="cmp-app cmp-app--sweep" data-view="minesweeper" aria-label="扫雷">
                            <div class="cmp-sweep-head">
                                <button class="cmp-back" type="button" data-action="home" aria-label="回到桌面">${BACK_SVG}</button>
                                <h2>扫雷</h2>
                                <span class="cmp-sweep-tag">经典</span>
                            </div>
                            <div class="cmp-sweep-modes" role="tablist" aria-label="难度">
                                <button class="cmp-mode" type="button" role="tab" data-difficulty="beginner">初级</button>
                                <button class="cmp-mode" type="button" role="tab" data-difficulty="intermediate">中级</button>
                                <button class="cmp-mode" type="button" role="tab" data-difficulty="expert">高级</button>
                            </div>
                            <div class="cmp-sweep-toolbar" role="group" aria-label="点格子的动作">
                                <span class="cmp-sweep-toolbar__label">点格子</span>
                                <button class="cmp-clickmode is-active" type="button" data-sweep-mode="reveal" aria-pressed="true">翻开</button>
                                <button class="cmp-clickmode" type="button" data-sweep-mode="flag" aria-pressed="false">插旗</button>
                            </div>
                            <div class="cmp-sweep-panel">
                                <div class="cmp-sweep-ledrow">
                                    <div class="cmp-led" id="cmpMineCount" aria-label="剩余雷数">010</div>
                                    <button class="cmp-face" id="cmpFace" type="button" data-action="new-game" aria-label="新开一局">${FACE_SMILING}</button>
                                    <div class="cmp-led" id="cmpTimer" aria-label="用时">000</div>
                                </div>
                                <div class="cmp-board-wrap" id="cmpBoardWrap"><div class="cmp-board" id="cmpBoard" role="grid" aria-label="雷区"></div></div>
                                <div class="cmp-sweep-foot" id="cmpSweepFoot">左键翻开 · 右键 / 长按插旗</div>
                            </div>
                        </section>

                        <section class="cmp-app cmp-app--chisu" data-view="chisu" aria-label="尺素">
                            <div class="cmp-chisu-loader"><span>正在翻到尺素…</span></div>
                            <iframe class="cmp-chisu-frame" title="尺素阅读器" data-loaded="false" aria-hidden="true"></iframe>
                        </section>

                        <section class="cmp-app cmp-app--sudoku" data-view="sudoku" aria-label="数独">
                            <div class="cmp-sudoku-head">
                                <button class="cmp-back" type="button" data-action="home" aria-label="回到桌面">${BACK_SVG}</button>
                                <h2>数独</h2>
                                <span class="cmp-sudoku-progress" id="cmpSudokuProgress" aria-label="已填格数">0 / 81</span>
                            </div>
                            <div class="cmp-sudoku-modes" role="tablist" aria-label="数独难度">
                                <button class="cmp-sudoku-mode" type="button" role="tab" data-sudoku-difficulty="beginner">初级</button>
                                <button class="cmp-sudoku-mode" type="button" role="tab" data-sudoku-difficulty="intermediate">中级</button>
                                <button class="cmp-sudoku-mode" type="button" role="tab" data-sudoku-difficulty="expert">高级</button>
                            </div>
                            <div class="cmp-sudoku-meta">
                                <button class="cmp-sudoku-new" id="cmpSudokuNew" type="button" data-action="new-sudoku">新开一局</button>
                                <span class="cmp-sudoku-meta__hint" aria-hidden="true">9 × 9</span>
                                <span class="cmp-sudoku-timer"><span>用时</span><b id="cmpSudokuTimer">00:00</b></span>
                            </div>
                            <div class="cmp-sudoku-board-wrap">
                                <div class="cmp-sudoku-board" id="cmpSudokuBoard" role="grid" aria-label="数独棋盘"></div>
                            </div>
                            <div class="cmp-sudoku-foot" id="cmpSudokuFoot" aria-live="polite">点一个空格，再选数字。</div>
                            <div class="cmp-sudoku-pad" id="cmpSudokuPad" role="group" aria-label="数字键盘">
                                <button class="cmp-sudoku-key" type="button" data-sudoku-num="1" aria-label="填 1">1</button>
                                <button class="cmp-sudoku-key" type="button" data-sudoku-num="2" aria-label="填 2">2</button>
                                <button class="cmp-sudoku-key" type="button" data-sudoku-num="3" aria-label="填 3">3</button>
                                <button class="cmp-sudoku-key" type="button" data-sudoku-num="4" aria-label="填 4">4</button>
                                <button class="cmp-sudoku-key" type="button" data-sudoku-num="5" aria-label="填 5">5</button>
                                <button class="cmp-sudoku-key" type="button" data-sudoku-num="6" aria-label="填 6">6</button>
                                <button class="cmp-sudoku-key" type="button" data-sudoku-num="7" aria-label="填 7">7</button>
                                <button class="cmp-sudoku-key" type="button" data-sudoku-num="8" aria-label="填 8">8</button>
                                <button class="cmp-sudoku-key" type="button" data-sudoku-num="9" aria-label="填 9">9</button>
                                <button class="cmp-sudoku-key cmp-sudoku-key--erase" type="button" data-sudoku-num="0" aria-label="擦除当前格">擦除</button>
                            </div>
                        </section>
                    </div>
                    <button class="cmp-homebar" type="button" data-action="home" aria-label="回到桌面"><span class="cmp-homebar__grip" aria-hidden="true"></span></button>
                </div>
            </section>`;
        document.body.appendChild(root);

        el.ball = root.querySelector('.cmp-ball');
        el.phone = root.querySelector('.cmp-phone');
        el.statusTime = root.querySelector('.cmp-statusbar__time');
        el.homeClock = root.querySelector('.cmp-home-clock');
        el.homeDate = root.querySelector('#cmpHomeDate');
        el.board = root.querySelector('#cmpBoard');
        el.boardWrap = root.querySelector('#cmpBoardWrap');
        el.face = root.querySelector('#cmpFace');
        el.mineCount = root.querySelector('#cmpMineCount');
        el.timer = root.querySelector('#cmpTimer');
        el.sweepFoot = root.querySelector('#cmpSweepFoot');
        el.chisuFrame = root.querySelector('.cmp-chisu-frame');
        el.sudokuBoard = root.querySelector('#cmpSudokuBoard');
        el.sudokuProgress = root.querySelector('#cmpSudokuProgress');
        el.sudokuTimer = root.querySelector('#cmpSudokuTimer');
        el.sudokuFoot = root.querySelector('#cmpSudokuFoot');

        bindEvents();
        restoreBallPosition();
        placePhone();
        updateClock();
        state.clockId = window.setInterval(updateClock, 15000);
        renderSweep();
        if (state.game && state.game.status === 'playing') ensureTimer();
        renderSudoku();
        if (state.sudoku && state.sudoku.status === 'playing' && state.sudoku.startedAt) ensureSudokuTimer();

        const demo = Boolean(window.__CHISU_MINI_PHONE_DEMO__);
        if (demo) {
            openPhone();
            const startApp = window.__CHISU_MINI_PHONE_START__;
            if (startApp && startApp !== 'home') openApp(startApp);
        }
    }

    state.game = safeGetStoredGame() || createGame('beginner');
    state.sudoku = safeGetStoredSudoku();

    window.__chisuMiniPhone = {
        open: openPhone,
        close: closePhone,
        toggle: togglePhone,
        openApp,
        goHome: () => openApp('home'),
        newGame,
        getGame: () => JSON.parse(JSON.stringify(state.game)),
        getUiState: () => ({ open: state.open, app: state.app }),
        getBallPosition: () => JSON.parse(JSON.stringify(getBallPosition())),
        reveal: revealCell,
        flag: toggleFlag,
        render: renderSweep,
        newSudoku: newSudokuGame,
        getSudoku: () => JSON.parse(JSON.stringify(state.sudoku || null)),
        selectSudokuCell,
        inputSudokuNumber,
        countSudokuSolutions: grid => countSudokuSolutions(grid, 2),
        getSudokuConflicts: () => {
            const g = state.sudoku;
            if (!g) return [];
            return sudokuConflictFlags(g).map((bad, i) => bad ? i : -1).filter(i => i >= 0);
        },
    };

    if (document.body) mount();
    else document.addEventListener('DOMContentLoaded', mount, { once: true });
})();
