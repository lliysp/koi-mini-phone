/* 尺素（srBook Reader）· 纯本地离线阅读（IndexedDB + localStorage）
 * ⚠ 生成物：由 tools/build-reader.mjs 从 app/src/reader/*.js 拼接，别直接改这个文件。
 */
/* 尺素（srBook Reader）· 纯本地离线阅读（IndexedDB：书架/书/素材/kv；旧 localStorage 自动迁移） */
(() => {
    'use strict';

    const APP_VERSION = "1.13.5";
    const $ = id => document.getElementById(id);
    const DB_NAME = 'srbook-reader';
    const DB_VER = 3;
    const LS_SETTINGS = 'srbook:reader:settings';
    const LS_PROGRESS = 'srbook:reader:progress:';
    const LS_BOOKMARKS = 'srbook:reader:bookmarks:';
    const LS_SEEDED = 'srbook:reader:seeded';
    const LS_STATUS_FILTERS = 'srbook:reader:statusFilters';
    const LS_PROFILE = 'srbook:reader:profile';
    const LS_SHELF_SORT = 'srbook:reader:shelfSort';
    const LS_GROUPS = 'srbook:reader:groups';
    const LS_CUSTOM_RENDER_RULES = 'srbook:reader:customRenderRules';
    const LS_RENDER_RULE_GROUPS = 'srbook:reader:renderRuleGroups';
    const LS_RENDER_RULE_COLLAPSED = 'srbook:reader:renderRuleCollapsed';
    const LS_CHAPTER_TITLE_REGEX = 'srbook:reader:chapterTitleRegex';
    const DEFAULT_CHAPTER_TITLE_REGEX = '^#{1,6}\\s+(.+)$';
    const CUSTOM_FONT_FAMILY = 'ChiSuCustom';
    const READING_MODES = ['scroll', 'slide', 'flip'];
    const DEFAULT_SETTINGS = { fontSize: 18, lineHeight: 1.9, font: 'serif', theme: 'paper', mode: 'scroll', bgStrength: 45, textColor: '', swipeDown: 'toggleBookmark', dialogueColor: true, dialogueTextColor: '', meAccentColor: '', meBgColor: '', meTextColor: '', meLineColor: '', meLineWidth: 2.5, meLineStyle: 'solid', meBgOpacity: 7, showUserMessages: true, showUserName: true, showDividers: false, hiddenUserMark: '', hiddenUserLine: 'solid', hiddenUserColor: '', versionMark: '⁂', versionTopText: '版本', versionColor: '', volumeKeys: false, keepScreenOn: false };
    const DEFAULT_TAP_ZONES = { left: 'prevPage', right: 'nextPage', top: 'prevChapter', bottom: 'nextChapter' };
    const TAP_ZONE_NAMES = { left: '左侧', right: '右侧', top: '上方', bottom: '下方' };
    const TAP_ACTION_LABELS = {
        none: '无动作', prevPage: '上一页', nextPage: '下一页', prevChapter: '上一章', nextChapter: '下一章',
        toggleChrome: '显示/隐藏上下栏', toggleBookmark: '添加/取消书签', openToc: '打开目录', openSettings: '打开设置',
    };
    const MODE_HINTS = {
        scroll: '上下滑动：连续滚动阅读',
        slide: '左右翻页：左右滑动翻页',
        flip: '仿真翻页：拖起纸页，像翻书一样',
    };
    const THEME_COLORS = { paper: '#f4eee3', white: '#faf9f6', dark: '#141312' };
    const THEME_TEXT_COLORS = { paper: '#2e2924', white: '#242220', dark: '#d8d0c2' };
    const THEME_DIALOGUE_COLORS = { paper: '#a8462f', white: '#2f6655', dark: '#e08a68' };
    const PAGE_GAP = 48;
    const PAGE_TURN_EPS = 6;

    const state = {
        db: null,
        shelf: [],
        book: null,
        chapter: 0,
        page: 0,
        pageCount: 1,
        pageWidth: 0,
        pageScrollWidth: 0,
        settings: { ...DEFAULT_SETTINGS, tapZones: { ...DEFAULT_TAP_ZONES } },
        progressTimer: 0,
        manageMode: false,
        manageSelected: new Set(),
        profile: { name: '', avatarUrl: '' },
        shelfSort: 'recent',
        shelfQuery: '',
        groups: [],
        shelfGroupFilter: 'all',
        customRenderRules: [],
        tavernRenderRules: [],
        renderRuleGroups: [],
        collapsedRenderRuleGroups: [],
        chapterTitleRegex: DEFAULT_CHAPTER_TITLE_REGEX,
        mergeMode: false,
        mergeSelected: new Set(),
        tocTab: 'chapters',
        bookmarks: [],
        customFontName: '',
        customBackgroundName: '',
        customBackgroundUrl: '',
        bookCovers: {},
        merging: false,
        animating: false,
        session: 0,
        chromeVisible: false,
        searchNav: null,
        storageFailureAt: 0,
        kv: new Map(),
        kvReady: false,
        kvFailPattern: '',
    };
    let gesture = null;
    let scrollSwipe = null;
    let suppressScrollClickUntil = 0;
    let resizeTimer = 0;
    let clockTimer = 0;
    let batteryPercent = null;
    let batteryListening = false;
    let customFontFace = null;
    // slide 模式预留左侧页码带：相邻章节的预排版页放在当前流左右，翻页时只需滚动，不再重排。
    const SLIDE_NEIGHBOR_PAD_PAGES = 8000;
    let slideOrigin = 0;
    let slideWindow = null;
    let slideNeighborTimer = 0;
    let slideNeighborIdle = 0;
    let pendingSelection = null;
    let selectionLock = null;
    let selectionTimer = 0;
    let nativeSelectionMenuSuppressed = null;
    let annotationEditingId = '';
    let annotationDraft = null;
    let annotationPreviewId = '';
    let editTargetBid = '';
    let editTargetPart = 0;
    let editDeleteArmed = false;
    let editDeleteTimer = 0;
    let searchTimer = 0;
    let searchMatches = [];
    let searchLastTotal = 0;
    const TOC_LONG_PRESS_MS = 480;
    const TOC_LONG_PRESS_MOVE = 10;
    let tocLongPress = null;
    let tocSuppressClickUntil = 0;
    let tocMenuAnchor = null;
    let tocMenuItemIndex = -1;
    let renameTargetId = '';
    let filterEditingIndex = -1;
    let chapterRenameIndex = -1;
    let chapterDeleteIndex = -1;
    let chapterBatchDeleteIndices = [];
    let groupEditingId = '';
    let groupBookTargets = [];
    let renderRuleEditIndex = -1;
    let coverUploadBookId = '';
    let storageWarnAt = 0;
    let pendingBackupRestore = null;
    let backupRestoreBusy = false;
    /* ───────────────────────── IndexedDB ───────────────────────── */
    function openDB() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VER);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('shelf')) db.createObjectStore('shelf', { keyPath: 'id' });
                if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
                if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
                // v3：原先散在 localStorage 的应用数据（设置/资料/分组/排序/规则/进度/书签/seeded）全部搬进 kv 仓库
                if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('无法打开本地书架'));
        });
    }
    function reqP(req) {
        return new Promise((resolve, reject) => {
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }
    function txDone(tx) {
        return new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
        });
    }
    async function shelfAll() {
        return reqP(state.db.transaction('shelf', 'readonly').objectStore('shelf').getAll());
    }
    async function bookGet(id) {
        return reqP(state.db.transaction('books', 'readonly').objectStore('books').get(id));
    }
    async function metaGet(id) {
        return reqP(state.db.transaction('shelf', 'readonly').objectStore('shelf').get(id));
    }
    async function assetGet(id) {
        return reqP(state.db.transaction('assets', 'readonly').objectStore('assets').get(id));
    }
    async function assetPut(record) {
        const tx = state.db.transaction('assets', 'readwrite');
        tx.objectStore('assets').put(record);
        await txDone(tx);
    }
    async function assetDelete(id) {
        const tx = state.db.transaction('assets', 'readwrite');
        tx.objectStore('assets').delete(id);
        await txDone(tx);
    }

    /* ───────────────────────── kv：应用键值数据（IndexedDB v3，取代 localStorage） ───────────────────────── */
    const KV_STORE = 'kv';
    const LEGACY_LS_PREFIX = 'srbook:reader:';
    let kvChain = Promise.resolve(true);
    /** 同步读内存里的最新值（写操作先更新内存、再排队写 IndexedDB）。 */
    function kvGet(key, fallback = null) {
        const v = state.kv instanceof Map ? state.kv.get(key) : undefined;
        return v === undefined ? fallback : v;
    }
    function kvEntriesSnapshot() {
        const out = {};
        if (state.kv instanceof Map) for (const [k, v] of state.kv) out[k] = v;
        return out;
    }
    function kvSizeChars() {
        let n = 0;
        if (state.kv instanceof Map) for (const [k, v] of state.kv) n += (String(k).length + String(v).length) * 2;
        return n;
    }
    function kvPutNow(key, value, label) {
        return new Promise(resolve => {
            let finished = false;
            const finish = ok => {
                if (finished) return;
                finished = true;
                if (!ok) notifyStorageFailure(label);
                resolve(ok);
            };
            if (!state.db) { finish(false); return; }
            // 仅回归测试注入用：state.kvFailPattern 命中某个键时模拟 IndexedDB 写入失败
            if (state.kvFailPattern && String(key).includes(state.kvFailPattern)) { finish(false); return; }
            try {
                const tx = state.db.transaction(KV_STORE, 'readwrite');
                tx.objectStore(KV_STORE).put({ key, value });
                tx.oncomplete = () => finish(true);
                tx.onerror = () => finish(false);
                tx.onabort = () => finish(false);
            } catch (err) { finish(false); }
        });
    }
    /** 立即更新内存并排队写入 IndexedDB；返回 Promise<boolean>（true=已落盘）。调用方可 await，也可忽略（页面事件回调多忽略）。 */
    function kvSet(key, value, label = '本地数据') {
        const text = String(value);
        if (!(state.kv instanceof Map)) state.kv = new Map();
        state.kv.set(key, text);
        kvChain = kvChain.then(() => kvPutNow(key, text, label), () => kvPutNow(key, text, label));
        return kvChain;
    }
    function kvRemove(key, label = '本地数据') {
        if (state.kv instanceof Map) state.kv.delete(key);
        const run = () => new Promise(resolve => {
            let finished = false;
            const finish = ok => { if (finished) return; finished = true; if (!ok) notifyStorageFailure(label); resolve(ok); };
            if (!state.db) { finish(false); return; }
            if (state.kvFailPattern && String(key).includes(state.kvFailPattern)) { finish(false); return; }
            try {
                const tx = state.db.transaction(KV_STORE, 'readwrite');
                tx.objectStore(KV_STORE).delete(key);
                tx.oncomplete = () => finish(true);
                tx.onerror = () => finish(false);
                tx.onabort = () => finish(false);
            } catch (err) { finish(false); }
        });
        kvChain = kvChain.then(run, run);
        return kvChain;
    }
    /** 等所有排队的 kv 写入/删除落盘。 */
    function kvFlush() { return kvChain; }
    /** 绕过内存缓存直接读 IndexedDB kv（测试/诊断用）。 */
    async function kvGetPersisted(key) {
        await kvFlush();
        if (!state.db) return null;
        const rec = await reqP(state.db.transaction(KV_STORE, 'readonly').objectStore(KV_STORE).get(key));
        return rec && typeof rec.value === 'string' ? rec.value : null;
    }
    /**
     * 把旧版留在 localStorage 里的 srbook:reader:* 键一次性搬进 IndexedDB kv：
     * kv 里已有的键以 kv 为准（只清掉旧 localStorage 副本）；没有的才复制；
     * 整个 IndexedDB 事务成功后才删除对应 localStorage 键，失败则旧键原样保留以供下次重试。
     */
    async function migrateLegacyLocalStorage() {
        const keys = [];
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.indexOf(LEGACY_LS_PREFIX) === 0) keys.push(k);
            }
        } catch (e) { return { migrated: 0, removed: 0, skipped: 0, error: String(e && e.message || e) }; }
        if (!keys.length) return { migrated: 0, removed: 0, skipped: 0, error: '' };
        let migrated = 0, skipped = 0;
        const pending = [];
        let tx = null;
        try {
            tx = state.db.transaction(KV_STORE, 'readwrite');
            const store = tx.objectStore(KV_STORE);
            for (const k of keys) {
                if (state.kv.has(k)) { skipped++; continue; }
                let v = null;
                try { v = localStorage.getItem(k); } catch (e) { v = null; }
                if (typeof v !== 'string') continue;
                store.put({ key: k, value: v });
                pending.push([k, v]);
                migrated++;
            }
            await txDone(tx);
        } catch (e) {
            console.warn('迁移旧 localStorage 到 IndexedDB 失败，旧数据保留待重试', e);
            notifyStorageFailure('迁移旧本地数据');
            return { migrated: 0, removed: 0, skipped, error: String(e && e.message || e) };
        }
        for (const [k, v] of pending) state.kv.set(k, v);
        let removed = 0;
        for (const k of keys) {
            try { localStorage.removeItem(k); removed++; } catch (e) { /* 旧键删不掉也不影响 kv 已落盘 */ }
        }
        return { migrated, removed, skipped, error: '' };
    }
    /** 启动时把 IndexedDB kv 读进内存，并执行旧 localStorage 迁移。 */
    async function kvLoadAndMigrate() {
        const records = await reqP(state.db.transaction(KV_STORE, 'readonly').objectStore(KV_STORE).getAll());
        state.kv = new Map();
        for (const rec of records || []) {
            if (rec && typeof rec.key === 'string' && typeof rec.value === 'string') state.kv.set(rec.key, rec.value);
        }
        const migrated = await migrateLegacyLocalStorage();
        state.kvReady = true;
        if (migrated.migrated || migrated.skipped) console.info('旧 localStorage → IndexedDB kv：', migrated);
        return migrated;
    }

    async function saveBook(book, { keepAddedAt = true, addedAt = 0 } = {}) {
        const existing = keepAddedAt ? await metaGet(book.id) : null;
        const chars = bookChaptersChars(book.chapters, book);
        const meta = {
            id: book.id,
            title: book.title,
            author: book.author || '',
            chapterCount: book.chapters.length,
            chars,
            createdAt: book.createdAt || null,
            addedAt: Number(addedAt) > 0 ? Number(addedAt) : (existing?.addedAt || Date.now()),
            sourceChatId: (book.source && book.source.chatId) || '',
            groupId: book.groupId || '',
        };
        const tx = state.db.transaction(['shelf', 'books'], 'readwrite');
        tx.objectStore('shelf').put(meta);
        tx.objectStore('books').put(book);
        await txDone(tx);
    }
    async function removeBook(id) {
        const tx = state.db.transaction(['shelf', 'books'], 'readwrite');
        tx.objectStore('shelf').delete(id);
        tx.objectStore('books').delete(id);
        await txDone(tx);
        await kvRemove(LS_PROGRESS + id, '阅读进度');
        await kvRemove(LS_BOOKMARKS + id, '书签');
        try { await assetDelete('cover:' + id); } catch (e) { console.warn('封面删除失败', e); }
        if (state.bookCovers[id]) URL.revokeObjectURL(state.bookCovers[id]);
        delete state.bookCovers[id];
    }
    /* ───────────────────────── 小工具 ───────────────────────── */
    function hashStr(str) {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0);
    }
    // v1.2.4：按 book 对象缓存 deletedBlockBids 的 Set，避免每个块都 includes 线性查找；
    // 缓存同时校验数组引用与长度，书对象/数组被替换（normalize、重导、删除）后自动重建。
    const deletedBidSetCache = new WeakMap();
    function getDeletedBidSet(book) {
        const list = book.deletedBlockBids;
        let cached = deletedBidSetCache.get(book);
        if (!cached || cached.list !== list || cached.len !== list.length) {
            cached = { list, len: list.length, set: new Set(list) };
            deletedBidSetCache.set(book, cached);
        }
        return cached.set;
    }
    /** v1.2.3：被删除（软删除，保留原位以便备份/恢复与重导保留）的正文块在统计、渲染、搜索里都视为不存在。 */
    function isBlockDeleted(block, book = state.book) {
        const bid = typeof block === 'string' ? block : (block && block.bid);
        if (!bid || !book || !Array.isArray(book.deletedBlockBids)) return false;
        return getDeletedBidSet(book).has(bid);
    }
    function bookChaptersChars(chapters, book = state.book) {
        let n = 0;
        for (const ch of chapters) for (const b of ch.blocks) if (b && b.t !== 'hr' && !isBlockDeleted(b, book)) n += (b.x || '').length;
        return n;
    }
    function formatCount(n) {
        if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + ' 亿';
        if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万';
        return String(n);
    }
    function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    /**
     * 本地存储写入失败（IndexedDB 事务失败/配额满等）统一提示；kvSet/kvRemove 内部调用。
     * 6 秒内只弹一次 toast；内存里的最新状态仍可用于导出备份。
     */
    function notifyStorageFailure(label) {
        const now = Date.now();
        console.warn('本地存储写入失败：' + label);
        state.storageFailureAt = now;
        if (now - storageWarnAt < 6000) return;
        storageWarnAt = now;
        toast(`写入失败：「${label}」没有保存。可能是本地存储空间不足，请到「设置中心 → 备份与恢复」查看占用`, 4600);
    }
    let toastTimer = 0;
    function toast(message, ms = 2300) {
        // 刚发生写入失败时，不让同一操作随后的「已保存」类提示覆盖掉失败提示
        if (Date.now() - (state.storageFailureAt || 0) < 4000 && !String(message).includes('写入失败')) return;
        const el = $('toast');
        el.textContent = message;
        el.hidden = false;
        el.style.animation = 'none';
        void el.offsetWidth;
        el.style.animation = '';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { el.hidden = true; }, ms);
    }
    function readFileText(file) {
        if (typeof file.text === 'function') return file.text();
        return new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result || ''));
            fr.onerror = () => reject(fr.error || new Error('读取失败'));
            fr.readAsText(file, 'utf-8');
        });
    }
    /* ───────────────────────── 设置 ───────────────────────── */
    function normalizeTapZones(raw) {
        const out = { ...DEFAULT_TAP_ZONES };
        if (raw && typeof raw === 'object') {
            for (const zone of Object.keys(DEFAULT_TAP_ZONES)) {
                if (typeof raw[zone] === 'string' && Object.prototype.hasOwnProperty.call(TAP_ACTION_LABELS, raw[zone])) out[zone] = raw[zone];
            }
        }
        return out;
    }
    function loadSettings() {
        try {
            const raw = JSON.parse(kvGet(LS_SETTINGS) || 'null');
            if (raw && typeof raw === 'object') {
                state.settings = {
                    fontSize: clamp(Number(raw.fontSize) || DEFAULT_SETTINGS.fontSize, 14, 28),
                    lineHeight: clamp(Number(raw.lineHeight) || DEFAULT_SETTINGS.lineHeight, 1.5, 2.4),
                    font: ['serif', 'sans', 'kai', 'custom'].includes(raw.font) ? raw.font : 'serif',
                    theme: ['paper', 'white', 'dark'].includes(raw.theme) ? raw.theme : 'paper',
                    mode: READING_MODES.includes(raw.mode) ? raw.mode : 'scroll',
                    bgStrength: clamp(Number(raw.bgStrength) || DEFAULT_SETTINGS.bgStrength, 10, 100),
                    textColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.textColor || '')) ? String(raw.textColor).toLowerCase() : '',
                    swipeDown: Object.prototype.hasOwnProperty.call(TAP_ACTION_LABELS, raw.swipeDown) ? raw.swipeDown : DEFAULT_SETTINGS.swipeDown,
                    dialogueColor: raw.dialogueColor !== false,
                    dialogueTextColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.dialogueTextColor || '')) ? String(raw.dialogueTextColor).toLowerCase() : '',
                    // v1.2.5：用户消息独立配色/左线/底色透明度（空或默认 = 沿用原来的联动：强调色跟引号/字体色，底色取强调色 7% 淡染，文字跟字体色）
                    meAccentColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.meAccentColor || '')) ? String(raw.meAccentColor).toLowerCase() : '',
                    meBgColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.meBgColor || '')) ? String(raw.meBgColor).toLowerCase() : '',
                    meTextColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.meTextColor || '')) ? String(raw.meTextColor).toLowerCase() : '',
                    meLineColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.meLineColor || '')) ? String(raw.meLineColor).toLowerCase() : '',
                    meLineWidth: (raw.meLineWidth === undefined || raw.meLineWidth === null || raw.meLineWidth === '' || !Number.isFinite(Number(raw.meLineWidth))) ? DEFAULT_SETTINGS.meLineWidth : clamp(Number(raw.meLineWidth), 0, 8),
                    meLineStyle: ['solid', 'dashed', 'dotted', 'none'].includes(raw.meLineStyle) ? raw.meLineStyle : DEFAULT_SETTINGS.meLineStyle,
                    meBgOpacity: (raw.meBgOpacity === undefined || raw.meBgOpacity === null || raw.meBgOpacity === '' || !Number.isFinite(Number(raw.meBgOpacity))) ? DEFAULT_SETTINGS.meBgOpacity : clamp(Math.round(Number(raw.meBgOpacity)), 0, 100),
                    showUserMessages: raw.showUserMessages !== false,
                    showUserName: raw.showUserName !== false,
                    // v1.2.1：正文 Markdown 分割线（--- / *** / ___，渲染为 hr）默认不显示；旧设置没有此字段也按关闭处理
                    showDividers: raw.showDividers === true,
                    hiddenUserMark: typeof raw.hiddenUserMark === 'string' ? raw.hiddenUserMark.slice(0, 12) : '',
                    hiddenUserLine: ['solid', 'dashed', 'none'].includes(raw.hiddenUserLine) ? raw.hiddenUserLine : 'solid',
                    hiddenUserColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.hiddenUserColor || '')) ? String(raw.hiddenUserColor).toLowerCase() : '',
                    versionMark: typeof raw.versionMark === 'string' && raw.versionMark.trim() ? raw.versionMark.slice(0, 24) : '⁂',
                    versionTopText: typeof raw.versionTopText === 'string' && raw.versionTopText.trim() ? raw.versionTopText.slice(0, 12) : '版本',
                    versionColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.versionColor || '')) ? String(raw.versionColor).toLowerCase() : '',
                    tapZones: normalizeTapZones(raw.tapZones),
                    volumeKeys: raw.volumeKeys === true,
                    keepScreenOn: raw.keepScreenOn === true,
                };
            }
        } catch (e) { state.settings = { ...DEFAULT_SETTINGS, tapZones: normalizeTapZones(null) }; }
    }
    function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
    function saveSettings() {
        return kvSet(LS_SETTINGS, JSON.stringify(state.settings), '阅读设置');
    }
    /** 把「音量键翻页 / 保持亮屏」同步给 Android 原生壳；浏览器或无桥环境静默忽略。 */
    function syncNativeReadingFlags() {
        const inReader = Boolean(state.book && $('readerView') && !$('readerView').hidden);
        try {
            window.SrBookNative?.setVolumeKeysEnabled?.(Boolean(inReader && state.settings.volumeKeys));
            window.SrBookNative?.setKeepScreenOn?.(Boolean(inReader && state.settings.keepScreenOn));
        } catch (e) { /* 非 Android 环境 */ }
    }
    function applySettings() {
        const s = state.settings;
        const root = document.documentElement;
        root.dataset.theme = s.theme;
        const effectiveFont = s.font === 'custom' && !customFontFace ? 'serif' : s.font;
        root.dataset.font = effectiveFont;
        root.dataset.mode = s.mode;
        root.style.setProperty('--reader-size', s.fontSize + 'px');
        root.style.setProperty('--reader-line', String(s.lineHeight));
        root.style.setProperty('--reader-line-px', (s.fontSize * s.lineHeight).toFixed(2) + 'px');
        if (s.textColor) root.style.setProperty('--reader-ink', s.textColor);
        else root.style.removeProperty('--reader-ink');
        if (s.dialogueTextColor) root.style.setProperty('--dialogue-ink', s.dialogueTextColor);
        else root.style.removeProperty('--dialogue-ink');
        if (s.hiddenUserColor) root.style.setProperty('--hidden-user-color', s.hiddenUserColor);
        else root.style.removeProperty('--hidden-user-color');
        if (s.versionColor) root.style.setProperty('--version-color', s.versionColor);
        else root.style.removeProperty('--version-color');
        // v1.2 用户消息旁注的强调色：优先自选的引号对白颜色（且引号变色开启），其次自选字体颜色，否则跟随主题 accent；
        // v1.2.5 起可在「用户消息样式」里单独指定强调色 / 底色 / 底色不透明度 / 文字颜色 / 左边线，未指定时仍按原联动。
        const customDialogue = s.dialogueColor !== false && /^#[0-9a-fA-F]{6}$/.test(String(s.dialogueTextColor || ''));
        const customInk = /^#[0-9a-fA-F]{6}$/.test(String(s.textColor || ''));
        const customMeAccent = /^#[0-9a-fA-F]{6}$/.test(String(s.meAccentColor || ''));
        const customMeBg = /^#[0-9a-fA-F]{6}$/.test(String(s.meBgColor || ''));
        const customMeText = /^#[0-9a-fA-F]{6}$/.test(String(s.meTextColor || ''));
        const customMeLine = /^#[0-9a-fA-F]{6}$/.test(String(s.meLineColor || ''));
        const meAccent = customMeAccent ? s.meAccentColor : (customDialogue ? s.dialogueTextColor : (customInk ? s.textColor : ''));
        const meOpacityPct = Number.isFinite(Number(s.meBgOpacity)) ? clamp(Math.round(Number(s.meBgOpacity)), 0, 100) : DEFAULT_SETTINGS.meBgOpacity;
        const meAlphaText = String(meOpacityPct / 100).replace(/^0\./, '.');
        const setMeBg = color => {
            const rgb = hexToRgb(color);
            root.style.setProperty('--me-bg', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${meAlphaText})`);
        };
        if (meAccent) root.style.setProperty('--me-accent', String(meAccent).toLowerCase());
        else root.style.removeProperty('--me-accent');
        if (customMeBg) setMeBg(s.meBgColor);
        else if (meAccent) setMeBg(meAccent);
        else if (meOpacityPct !== DEFAULT_SETTINGS.meBgOpacity) {
            // 没有自定义强调色/底色但改了透明度：用当前主题 accent 做淡染
            const themeAccent = markStyleAccentColor();
            if (/^#[0-9a-fA-F]{6}$/.test(themeAccent)) setMeBg(themeAccent); else root.style.removeProperty('--me-bg');
        } else root.style.removeProperty('--me-bg');
        const meLineWidthNum = Number.isFinite(Number(s.meLineWidth)) ? clamp(Number(s.meLineWidth), 0, 8) : DEFAULT_SETTINGS.meLineWidth;
        const meLineStyle = ['solid', 'dashed', 'dotted', 'none'].includes(s.meLineStyle) ? s.meLineStyle : DEFAULT_SETTINGS.meLineStyle;
        root.style.setProperty('--me-line-width', meLineWidthNum + 'px');
        root.style.setProperty('--me-line-style', meLineStyle);
        // v1.2.5：没有左线（none 或粗细 0）且底色不透明度 0 时，用户消息退化为普通正文排版（无缩进/无额外留白/无圆角）
        root.dataset.meFlat = (meLineStyle === 'none' || meLineWidthNum <= 0) && meOpacityPct <= 0 ? 'on' : 'off';
        if (customMeLine) root.style.setProperty('--me-line-color', String(s.meLineColor).toLowerCase());
        else root.style.removeProperty('--me-line-color');
        if (customMeText) root.style.setProperty('--me-text', String(s.meTextColor).toLowerCase());
        else root.style.removeProperty('--me-text');
        const meCustomized = customMeAccent || customMeBg || customMeText || customMeLine || meLineWidthNum !== DEFAULT_SETTINGS.meLineWidth || meLineStyle !== DEFAULT_SETTINGS.meLineStyle || meOpacityPct !== DEFAULT_SETTINGS.meBgOpacity;
        if ($('meStyleSummary')) $('meStyleSummary').textContent = meCustomized ? '已自定义' : '跟随字体 / 引号颜色';
        if ($('versionTopBtn')) $('versionTopBtn').textContent = s.versionTopText || '版本';
        root.dataset.dialogue = s.dialogueColor === false ? 'off' : 'on';
        const tc = document.querySelector('meta[name="theme-color"]');
        if (tc) tc.setAttribute('content', THEME_COLORS[s.theme] || THEME_COLORS.paper);
        // Android 壳：同时更换状态栏/导航栏颜色（浏览器里没有这个对象，忽略即可）
        try { window.SrBookNative?.setTheme?.(s.theme); } catch (e) { /* 非 Android 环境 */ }
        // 面板控件同步
        $('fontSizeRange').value = String(s.fontSize);
        $('fontSizeVal').textContent = String(s.fontSize);
        $('lineHeightRange').value = String(s.lineHeight);
        $('lineHeightVal').textContent = Number(s.lineHeight).toFixed(1);
        $('textColorInput').value = s.textColor || THEME_TEXT_COLORS[s.theme] || THEME_TEXT_COLORS.paper;
        $('textColorVal').textContent = s.textColor ? s.textColor.toUpperCase() : '跟随主题';
        $('dialogueColorToggle').checked = s.dialogueColor !== false;
        $('dialogueColorInput').value = s.dialogueTextColor || THEME_DIALOGUE_COLORS[s.theme] || THEME_DIALOGUE_COLORS.paper;
        $('dialogueColorVal').textContent = s.dialogueTextColor ? s.dialogueTextColor.toUpperCase() : '跟随主题';
        $('showUserToggle').checked = s.showUserMessages !== false;
        $('showUserNameToggle').checked = s.showUserName !== false;
        document.querySelectorAll('#fontSeg button').forEach(btn => btn.classList.toggle('is-on', btn.dataset.font === effectiveFont));
        document.querySelectorAll('#modeSeg button').forEach(btn => btn.classList.toggle('is-on', btn.dataset.mode === s.mode));
        document.querySelectorAll('#themeRow .theme-chip').forEach(btn => btn.classList.toggle('is-on', btn.dataset.theme === s.theme));
        syncGestureControls();
        updateAssetControls();
        applyReaderBackground();
        if ($('volumeKeysToggle')) $('volumeKeysToggle').checked = s.volumeKeys === true;
        if ($('keepScreenOnToggle')) $('keepScreenOnToggle').checked = s.keepScreenOn === true;
        if ($('showDividersToggle')) $('showDividersToggle').checked = s.showDividers === true;
        root.dataset.dividers = s.showDividers === true ? 'on' : 'off';
        syncNativeReadingFlags();
    }
    function markStyleAccentColor() {
        try { return (getComputedStyle(document.documentElement).getPropertyValue('--accent') || '').trim() || '#a8462f'; }
        catch (e) { return '#a8462f'; }
    }
    function openMarkStyleSheet() {
        const s = state.settings;
        $('hiddenUserMarkInput').value = s.hiddenUserMark || '';
        $('hiddenUserLineSelect').value = s.hiddenUserLine || 'solid';
        $('hiddenUserColorUse').checked = Boolean(s.hiddenUserColor);
        $('hiddenUserColorInput').value = s.hiddenUserColor || markStyleAccentColor();
        $('versionMarkInput').value = s.versionMark || '⁂';
        $('versionTopTextInput').value = s.versionTopText || '版本';
        $('versionColorUse').checked = Boolean(s.versionColor);
        $('versionColorInput').value = s.versionColor || markStyleAccentColor();
        $('markStyleMask').hidden = false;
        $('markStyleSheet').hidden = false;
    }
    function closeMarkStyleSheet() {
        $('markStyleMask').hidden = true;
        $('markStyleSheet').hidden = true;
    }
    function resetMarkStyleSheet() {
        const d = DEFAULT_SETTINGS;
        $('hiddenUserMarkInput').value = d.hiddenUserMark;
        $('hiddenUserLineSelect').value = d.hiddenUserLine;
        $('hiddenUserColorUse').checked = false;
        $('hiddenUserColorInput').value = markStyleAccentColor();
        $('versionMarkInput').value = d.versionMark;
        $('versionTopTextInput').value = d.versionTopText;
        $('versionColorUse').checked = false;
        $('versionColorInput').value = markStyleAccentColor();
    }
    function saveMarkStyleSheet() {
        if (state.animating) return false;
        const before = settingsPositionBeforeChange();
        const s = state.settings;
        s.hiddenUserMark = String($('hiddenUserMarkInput').value || '').trim().slice(0, 12);
        s.hiddenUserLine = ['solid', 'dashed', 'none'].includes($('hiddenUserLineSelect').value) ? $('hiddenUserLineSelect').value : 'solid';
        const hc = String($('hiddenUserColorInput').value || '');
        s.hiddenUserColor = $('hiddenUserColorUse').checked && /^#[0-9a-fA-F]{6}$/.test(hc) ? hc.toLowerCase() : '';
        s.versionMark = String($('versionMarkInput').value || '').trim().slice(0, 24) || '⁂';
        s.versionTopText = String($('versionTopTextInput').value || '').trim().slice(0, 12) || '版本';
        const vc = String($('versionColorInput').value || '');
        s.versionColor = $('versionColorUse').checked && /^#[0-9a-fA-F]{6}$/.test(vc) ? vc.toLowerCase() : '';
        applySettings();
        saveSettings();
        closeMarkStyleSheet();
        if (before) renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
        toast('已保存折叠与版本样式', 1900);
        return true;
    }
    /* ── v1.2.5 用户消息样式：强调色 / 底色 / 底色不透明度 / 文字颜色 / 左边线可单独指定，留空或默认则沿用原联动 ── */
    function meStyleDefaultColors() {
        const s = state.settings;
        const accent = markStyleAccentColor();
        const ink = s.textColor || THEME_TEXT_COLORS[s.theme] || THEME_TEXT_COLORS.paper;
        return { accent, ink };
    }
    function syncMeStyleLabels() {
        if ($('meLineWidthVal')) $('meLineWidthVal').textContent = String($('meLineWidthRange').value) + 'px';
        if ($('meBgOpacityVal')) $('meBgOpacityVal').textContent = String($('meBgOpacityRange').value) + '%';
    }
    function openMeStyleSheet() {
        const s = state.settings;
        const d = meStyleDefaultColors();
        $('meAccentUse').checked = Boolean(s.meAccentColor);
        $('meAccentInput').value = s.meAccentColor || d.accent;
        $('meBgUse').checked = Boolean(s.meBgColor);
        $('meBgInput').value = s.meBgColor || s.meAccentColor || d.accent;
        $('meTextUse').checked = Boolean(s.meTextColor);
        $('meTextInput').value = s.meTextColor || d.ink;
        $('meLineUse').checked = Boolean(s.meLineColor);
        $('meLineColorInput').value = s.meLineColor || d.accent;
        $('meLineWidthRange').value = String(Number.isFinite(Number(s.meLineWidth)) ? clamp(Number(s.meLineWidth), 0, 8) : DEFAULT_SETTINGS.meLineWidth);
        $('meLineStyleSelect').value = ['solid', 'dashed', 'dotted', 'none'].includes(s.meLineStyle) ? s.meLineStyle : DEFAULT_SETTINGS.meLineStyle;
        $('meBgOpacityRange').value = String(Number.isFinite(Number(s.meBgOpacity)) ? clamp(Math.round(Number(s.meBgOpacity)), 0, 100) : DEFAULT_SETTINGS.meBgOpacity);
        syncMeStyleLabels();
        $('meStyleMask').hidden = false;
        $('meStyleSheet').hidden = false;
    }
    function closeMeStyleSheet() {
        $('meStyleMask').hidden = true;
        $('meStyleSheet').hidden = true;
    }
    function resetMeStyleSheet() {
        const d = meStyleDefaultColors();
        $('meAccentUse').checked = false;
        $('meAccentInput').value = d.accent;
        $('meBgUse').checked = false;
        $('meBgInput').value = d.accent;
        $('meTextUse').checked = false;
        $('meTextInput').value = d.ink;
        $('meLineUse').checked = false;
        $('meLineColorInput').value = d.accent;
        $('meLineWidthRange').value = String(DEFAULT_SETTINGS.meLineWidth);
        $('meLineStyleSelect').value = DEFAULT_SETTINGS.meLineStyle;
        $('meBgOpacityRange').value = String(DEFAULT_SETTINGS.meBgOpacity);
        syncMeStyleLabels();
    }
    function saveMeStyleSheet() {
        if (state.animating) return false;
        const s = state.settings;
        const pick = (useId, inputId) => {
            const v = String($(inputId).value || '');
            return $(useId).checked && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : '';
        };
        s.meAccentColor = pick('meAccentUse', 'meAccentInput');
        s.meBgColor = pick('meBgUse', 'meBgInput');
        s.meTextColor = pick('meTextUse', 'meTextInput');
        s.meLineColor = pick('meLineUse', 'meLineColorInput');
        const lineWidth = Number($('meLineWidthRange').value);
        s.meLineWidth = Number.isFinite(lineWidth) ? clamp(Math.round(lineWidth * 2) / 2, 0, 8) : DEFAULT_SETTINGS.meLineWidth;
        s.meLineStyle = ['solid', 'dashed', 'dotted', 'none'].includes($('meLineStyleSelect').value) ? $('meLineStyleSelect').value : DEFAULT_SETTINGS.meLineStyle;
        const bgOpacity = Number($('meBgOpacityRange').value);
        s.meBgOpacity = Number.isFinite(bgOpacity) ? clamp(Math.round(bgOpacity), 0, 100) : DEFAULT_SETTINGS.meBgOpacity;
        applySettings();
        saveSettings();
        closeMeStyleSheet();
        toast('已保存用户消息样式', 1900);
        return true;
    }
    function syncGestureControls() {
        const grid = $('tapZoneGrid');
        if (!grid) return;
        grid.querySelectorAll('select[data-zone], select[data-swipe]').forEach(sel => {
            if (!sel.options.length) {
                for (const action of Object.keys(TAP_ACTION_LABELS)) {
                    const opt = document.createElement('option');
                    opt.value = action;
                    opt.textContent = TAP_ACTION_LABELS[action];
                    sel.appendChild(opt);
                }
            }
            if (sel.dataset.zone) {
                const zone = sel.dataset.zone;
                sel.value = state.settings.tapZones?.[zone] || DEFAULT_TAP_ZONES[zone];
            } else {
                sel.value = state.settings.swipeDown || DEFAULT_SETTINGS.swipeDown;
            }
        });
    }
    function updateAssetControls() {
        const hasFont = Boolean(customFontFace);
        const hasBg = Boolean(state.customBackgroundUrl);
        $('fontFileStatus').textContent = hasFont ? (state.customFontName || '自定义字体') : '系统字体';
        $('fontRemoveBtn').hidden = !hasFont;
        $('fontUploadBtn').textContent = hasFont ? '更换字体文件…' : '选择字体文件…';
        $('bgFileStatus').textContent = hasBg ? (state.customBackgroundName || '自定义图片') : '主题底色';
        $('bgRemoveBtn').hidden = !hasBg;
        $('bgUploadBtn').textContent = hasBg ? '更换背景图片…' : '选择背景图片…';
        $('bgStrengthGroup').hidden = !hasBg;
        $('bgStrengthRange').value = String(state.settings.bgStrength);
        $('bgStrengthVal').textContent = state.settings.bgStrength + '%';
    }
    function hexToRgb(hex) {
        const h = String(hex || '#000000').replace('#', '');
        const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
        return { r: parseInt(full.slice(0, 2), 16) || 0, g: parseInt(full.slice(2, 4), 16) || 0, b: parseInt(full.slice(4, 6), 16) || 0 };
    }
    function applyReaderBackground() {
        const root = document.documentElement;
        const url = state.customBackgroundUrl;
        if (!url) {
            delete root.dataset.bgImage;
            root.style.removeProperty('--custom-bg-url');
            root.style.setProperty('--page-fill', 'var(--bg)');
            root.style.setProperty('--reader-bg-image', 'none');
            return;
        }
        root.dataset.bgImage = 'custom';
        root.style.setProperty('--custom-bg-url', `url("${url}")`);
        root.style.setProperty('--page-fill', 'transparent');
        const rgb = hexToRgb(THEME_COLORS[state.settings.theme] || THEME_COLORS.paper);
        const alpha = 1 - clamp(Number(state.settings.bgStrength) || DEFAULT_SETTINGS.bgStrength, 10, 100) / 100;
        const veil = `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha.toFixed(3)})`;
        root.style.setProperty('--reader-bg-image', `linear-gradient(${veil},${veil}),var(--custom-bg-url)`);
    }
    async function loadCustomAssets() {
        try {
            const fontAsset = await assetGet('customFont');
            if (fontAsset && fontAsset.bytes) {
                try {
                    const face = new FontFace(CUSTOM_FONT_FAMILY, fontAsset.bytes.slice(0));
                    await face.load();
                    if (customFontFace) document.fonts.delete(customFontFace);
                    document.fonts.add(face);
                    customFontFace = face;
                    state.customFontName = fontAsset.name || '自定义字体';
                } catch (err) { console.warn('自定义字体加载失败', err); customFontFace = null; state.customFontName = ''; }
            }
            const bgAsset = await assetGet('customBackground');
            if (bgAsset && bgAsset.blob instanceof Blob) {
                if (state.customBackgroundUrl) URL.revokeObjectURL(state.customBackgroundUrl);
                state.customBackgroundUrl = URL.createObjectURL(bgAsset.blob);
                state.customBackgroundName = bgAsset.name || '自定义图片';
            }
        } catch (err) { console.warn('读取自定义素材失败', err); }
        if (state.settings.font === 'custom' && !customFontFace) { state.settings.font = 'serif'; saveSettings(); }
        applySettings();
    }
    async function installCustomFont(file) {
        const name = file.name || '自定义字体';
        if (!/\.(ttf|otf|woff2?)$/i.test(name)) throw new Error('请选择 TTF、OTF、WOFF 或 WOFF2 字体文件');
        if (file.size > 30 * 1024 * 1024) throw new Error('字体文件太大了（上限 30 MB）');
        const bytes = await file.arrayBuffer();
        let face;
        try {
            face = new FontFace(CUSTOM_FONT_FAMILY, bytes.slice(0));
            await face.load();
        } catch (err) { throw new Error('这个字体文件无法使用，请换一个字体'); }
        try { await assetPut({ id: 'customFont', name, size: file.size, bytes, updatedAt: Date.now() }); }
        catch (err) { throw new Error('字体保存失败，可能是本地存储空间不够'); }
        const previous = customFontFace;
        if (previous) document.fonts.delete(previous);
        document.fonts.add(face);
        customFontFace = face;
        state.customFontName = name;
        const before = settingsPositionBeforeChange();
        state.settings.font = 'custom';
        afterSettingChange(before, { reflow: true });
        toast('已换上自定义字体', 2400);
    }
    async function removeCustomFont() {
        if (!customFontFace && !state.customFontName) return;
        const wasCustom = state.settings.font === 'custom';
        const before = settingsPositionBeforeChange();
        try { await assetDelete('customFont'); } catch (err) { console.warn(err); }
        if (customFontFace) { try { document.fonts.delete(customFontFace); } catch (e) { /* ignore */ } }
        customFontFace = null;
        state.customFontName = '';
        if (wasCustom) {
            state.settings.font = 'serif';
            afterSettingChange(before, { reflow: true });
        } else { applySettings(); saveSettings(); }
        toast('已移除自定义字体', 2200);
    }
    async function installCustomBackground(file) {
        const name = file.name || '自定义图片';
        if (!String(file.type || '').startsWith('image/')) throw new Error('请选择一张图片（JPG / PNG / WebP 等）');
        if (file.size > 30 * 1024 * 1024) throw new Error('这张图片太大了（上限 30 MB）');
        const blob = file.slice(0, file.size, file.type);
        const url = URL.createObjectURL(blob);
        try {
            await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = resolve;
                img.onerror = () => reject(new Error('这张图片无法读取，请换一张 JPG / PNG / WebP 图片'));
                img.src = url;
            });
        } catch (err) { URL.revokeObjectURL(url); throw err; }
        try { await assetPut({ id: 'customBackground', name, type: file.type, size: file.size, blob, updatedAt: Date.now() }); }
        catch (err) { URL.revokeObjectURL(url); throw new Error('背景保存失败，可能是本地存储空间不够'); }
        if (state.customBackgroundUrl) URL.revokeObjectURL(state.customBackgroundUrl);
        state.customBackgroundUrl = url;
        state.customBackgroundName = name;
        applySettings();
        toast('已换好阅读背景', 2400);
    }
    async function removeCustomBackground() {
        if (state.customBackgroundUrl) URL.revokeObjectURL(state.customBackgroundUrl);
        state.customBackgroundUrl = '';
        state.customBackgroundName = '';
        try { await assetDelete('customBackground'); } catch (err) { console.warn(err); }
        applySettings();
        toast('已恢复主题底色', 2200);
    }
    function settingsPositionBeforeChange() {
        return state.book ? { mode: state.settings.mode, ratio: currentReadingRatio() } : null;
    }
    function afterSettingChange(before, { reflow = false } = {}) {
        applySettings();
        saveSettings();
        if (!before) return;
        if (before.mode !== state.settings.mode) {
            // 换阅读方式时重建当前章；旧方式里的章内比例会换算成新方式的页码。
            renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
        } else if (reflow && state.settings.mode !== 'scroll') {
            // 字号/行距/字体会改变分页，回到原来那段文字附近。
            layoutPaged({ ratio: before.ratio });
        }
    }
    function bindSettings() {
        $('fontSizeRange').addEventListener('input', e => {
            if (state.animating) return;
            const before = settingsPositionBeforeChange();
            state.settings.fontSize = clamp(Math.round(Number(e.target.value) || DEFAULT_SETTINGS.fontSize), 14, 28);
            afterSettingChange(before, { reflow: true });
        });
        $('lineHeightRange').addEventListener('input', e => {
            if (state.animating) return;
            const before = settingsPositionBeforeChange();
            state.settings.lineHeight = Math.round((Number(e.target.value) || DEFAULT_SETTINGS.lineHeight) * 10) / 10;
            afterSettingChange(before, { reflow: true });
        });
        $('fontSeg').addEventListener('click', e => {
            const btn = e.target.closest('button[data-font]');
            if (!btn || state.animating) return;
            if (btn.dataset.font === 'custom' && !customFontFace) { $('fontFileInput').click(); return; }
            const before = settingsPositionBeforeChange();
            state.settings.font = btn.dataset.font;
            afterSettingChange(before, { reflow: true });
        });
        $('modeSeg').addEventListener('click', e => {
            const btn = e.target.closest('button[data-mode]');
            if (!btn || state.animating || !READING_MODES.includes(btn.dataset.mode)) return;
            if (btn.dataset.mode === state.settings.mode) return;
            const before = settingsPositionBeforeChange();
            state.settings.mode = btn.dataset.mode;
            afterSettingChange(before);
            toast(MODE_HINTS[state.settings.mode], 2400);
        });
        $('themeRow').addEventListener('click', e => {
            const btn = e.target.closest('.theme-chip[data-theme]');
            if (!btn) return;
            state.settings.theme = btn.dataset.theme;
            applySettings();
            saveSettings();
        });
        $('textColorInput').addEventListener('input', e => {
            const value = String(e.target.value || '');
            if (!/^#[0-9a-fA-F]{6}$/.test(value)) return;
            state.settings.textColor = value.toLowerCase();
            applySettings();
            saveSettings();
        });
        $('textColorReset').addEventListener('click', () => {
            state.settings.textColor = '';
            applySettings();
            saveSettings();
            toast('字体颜色已跟随主题', 1800);
        });
        $('dialogueColorToggle').addEventListener('change', e => {
            state.settings.dialogueColor = Boolean(e.target.checked);
            applySettings();
            saveSettings();
        });
        $('dialogueColorInput').addEventListener('input', e => {
            const value = String(e.target.value || '');
            if (!/^#[0-9a-fA-F]{6}$/.test(value)) return;
            state.settings.dialogueTextColor = value.toLowerCase();
            state.settings.dialogueColor = true;
            applySettings();
            saveSettings();
        });
        $('dialogueColorReset').addEventListener('click', () => {
            state.settings.dialogueTextColor = '';
            applySettings();
            saveSettings();
            toast('引号对白颜色已跟随主题', 1800);
        });
        $('showUserToggle').addEventListener('change', e => {
            if (state.animating) { e.target.checked = !e.target.checked; return; }
            const before = settingsPositionBeforeChange();
            state.settings.showUserMessages = Boolean(e.target.checked);
            applySettings();
            saveSettings();
            if (before) renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
        });
        $('showUserNameToggle').addEventListener('change', e => {
            if (state.animating) { e.target.checked = !e.target.checked; return; }
            const before = settingsPositionBeforeChange();
            state.settings.showUserName = Boolean(e.target.checked);
            applySettings();
            saveSettings();
            if (before) renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
        });
        $('showDividersToggle').addEventListener('change', e => {
            if (state.animating) { e.target.checked = !e.target.checked; return; }
            const before = settingsPositionBeforeChange();
            state.settings.showDividers = Boolean(e.target.checked);
            applySettings();
            saveSettings();
            if (before) renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
            toast(state.settings.showDividers ? '已显示正文分割线' : '已隐藏正文分割线', 1700);
        });
        $('resetSettings').addEventListener('click', () => {
            if (state.animating) return;
            const before = settingsPositionBeforeChange();
            state.settings = { ...DEFAULT_SETTINGS, tapZones: normalizeTapZones(null) };
            applySettings();
            saveSettings();
            if (before) renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
            toast('已恢复默认设置');
        });
        $('markStyleOpenBtn').addEventListener('click', openMarkStyleSheet);
        $('markStyleClose').addEventListener('click', closeMarkStyleSheet);
        $('markStyleCancelBtn').addEventListener('click', closeMarkStyleSheet);
        $('markStyleMask').addEventListener('click', closeMarkStyleSheet);
        $('markStyleResetBtn').addEventListener('click', resetMarkStyleSheet);
        $('markStyleSaveBtn').addEventListener('click', saveMarkStyleSheet);
        $('meStyleOpenBtn').addEventListener('click', openMeStyleSheet);
        $('meStyleClose').addEventListener('click', closeMeStyleSheet);
        $('meStyleCancelBtn').addEventListener('click', closeMeStyleSheet);
        $('meStyleMask').addEventListener('click', closeMeStyleSheet);
        $('meStyleResetBtn').addEventListener('click', resetMeStyleSheet);
        $('meStyleSaveBtn').addEventListener('click', saveMeStyleSheet);
        $('meLineWidthRange').addEventListener('input', syncMeStyleLabels);
        $('meBgOpacityRange').addEventListener('input', syncMeStyleLabels);
        $('fontUploadBtn').addEventListener('click', () => $('fontFileInput').click());
        $('fontFileInput').addEventListener('change', async e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try { await installCustomFont(file); }
            catch (err) { console.warn('自定义字体失败', err); toast(err.message || '字体读取失败，请换一个文件', 3200); }
        });
        $('fontRemoveBtn').addEventListener('click', () => { void removeCustomFont(); });
        $('bgUploadBtn').addEventListener('click', () => $('bgFileInput').click());
        $('bgFileInput').addEventListener('change', async e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try { await installCustomBackground(file); }
            catch (err) { console.warn('自定义背景失败', err); toast(err.message || '背景读取失败，请换一张图片', 3200); }
        });
        $('bgRemoveBtn').addEventListener('click', () => { void removeCustomBackground(); });
        $('bgStrengthRange').addEventListener('input', e => {
            if (state.animating) return;
            state.settings.bgStrength = clamp(Math.round(Number(e.target.value) || DEFAULT_SETTINGS.bgStrength), 10, 100);
            applySettings();
            saveSettings();
        });
        $('tapZoneGrid').addEventListener('change', e => {
            const sel = e.target.closest('#tapZoneGrid select');
            if (!sel) return;
            if (!Object.prototype.hasOwnProperty.call(TAP_ACTION_LABELS, sel.value)) return;
            if (sel.dataset.zone) {
                const zone = sel.dataset.zone;
                if (!Object.prototype.hasOwnProperty.call(DEFAULT_TAP_ZONES, zone)) return;
                state.settings.tapZones[zone] = sel.value;
                saveSettings();
                toast(`${TAP_ZONE_NAMES[zone]}：${TAP_ACTION_LABELS[sel.value]}`, 1600);
            } else if (sel.dataset.swipe === 'down') {
                state.settings.swipeDown = sel.value;
                saveSettings();
                toast(`下滑：${TAP_ACTION_LABELS[sel.value]}`, 1600);
            }
        });
        $('tapSwapBtn').addEventListener('click', () => {
            const z = state.settings.tapZones || (state.settings.tapZones = normalizeTapZones(null));
            const left = z.left; z.left = z.right; z.right = left;
            saveSettings();
            syncGestureControls();
            toast('左右点击动作已互换', 1700);
        });
        $('tapDisableBtn').addEventListener('click', () => {
            state.settings.tapZones = { left: 'none', right: 'none', top: 'none', bottom: 'none' };
            saveSettings();
            syncGestureControls();
            toast('已关闭四边点击动作，轻触中央仍可开关上下栏', 2300);
        });
        $('volumeKeysToggle').addEventListener('change', e => {
            state.settings.volumeKeys = Boolean(e.target.checked);
            saveSettings();
            syncNativeReadingFlags();
            if (state.settings.volumeKeys && !window.SrBookNative?.setVolumeKeysEnabled) {
                toast('音量键翻页只在安装的 APK 里生效', 2200);
            } else if (state.settings.volumeKeys) {
                toast('阅读时可用音量键翻页：音量− 下一页，音量＋ 上一页', 2300);
            }
        });
        $('keepScreenOnToggle').addEventListener('change', e => {
            state.settings.keepScreenOn = Boolean(e.target.checked);
            saveSettings();
            syncNativeReadingFlags();
        });
        $('settingsFab').addEventListener('click', openSettings);
        $('settingsClose').addEventListener('click', closeSettings);
        $('settingsMask').addEventListener('click', closeSettings);
        const settingsTabs = [...$('settingsTabs').querySelectorAll('.settings-tab')];
        settingsTabs.forEach(tab => tab.addEventListener('click', () => setSettingsTab(tab.dataset.settingTab)));
        $('settingsTabs').addEventListener('keydown', e => {
            const tab = e.target.closest?.('.settings-tab');
            if (!tab) return;
            const index = settingsTabs.indexOf(tab);
            let next = null;
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = settingsTabs[(index + 1) % settingsTabs.length];
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = settingsTabs[(index - 1 + settingsTabs.length) % settingsTabs.length];
            else if (e.key === 'Home') next = settingsTabs[0];
            else if (e.key === 'End') next = settingsTabs[settingsTabs.length - 1];
            if (!next) return;
            e.preventDefault();
            setSettingsTab(next.dataset.settingTab, { focus: true });
        });
        setSettingsTab('type');
    }
    function setSettingsTab(tabName, { focus = false } = {}) {
        const tabs = [...$('settingsTabs').querySelectorAll('.settings-tab')];
        const active = tabs.find(tab => tab.dataset.settingTab === tabName) || tabs[0];
        if (!active) return;
        for (const tab of tabs) {
            const on = tab === active;
            tab.classList.toggle('is-on', on);
            tab.setAttribute('aria-selected', on ? 'true' : 'false');
            tab.tabIndex = on ? 0 : -1;
            const pane = document.getElementById(tab.getAttribute('aria-controls') || '');
            if (pane) pane.hidden = !on;
        }
        if (focus) active.focus();
        const panes = $('settingsPanes');
        if (panes) panes.scrollTop = 0;
    }
    function openSettings() {
        if (!state.book) return;
        closeReaderMenu();
        setChromeVisible(true);
        $('settingsMask').hidden = false;
        $('settingsSheet').hidden = false;
        const active = $('settingsTabs').querySelector('.settings-tab.is-on');
        setSettingsTab(active?.dataset.settingTab || 'type');
    }
    function closeSettings() {
        $('settingsMask').hidden = true;
        $('settingsSheet').hidden = true;
        if (state.book && !$('readerView').hidden && state.chromeVisible) setChromeVisible(false);
    }
    /* ───────────────────────── 进度 ───────────────────────── */
    function loadProgress(id) {
        try {
            const p = JSON.parse(kvGet(LS_PROGRESS + id) || 'null');
            if (!p || typeof p !== 'object') return null;
            return { chapter: Math.max(0, Math.floor(Number(p.chapter) || 0)), ratio: clamp(Number(p.ratio) || 0, 0, 1), updated: Number(p.updated) || 0 };
        } catch (e) { return null; }
    }
    /** 当前章内已读比例：滚动模式取滚动距离，翻页模式取页码（每张纸对应相同的 0..1 区间）。 */
    function currentReadingRatio() {
        if (!state.book) return 0;
        if (state.settings.mode === 'scroll') {
            const sc = $('readerScroll');
            return sc.scrollHeight > sc.clientHeight ? clamp(sc.scrollTop / (sc.scrollHeight - sc.clientHeight), 0, 1) : 0;
        }
        return state.pageCount > 1 ? clamp(state.page / (state.pageCount - 1), 0, 1) : 0;
    }
    function saveProgressNow() {
        if (!state.book) return;
        const ratio = currentReadingRatio();
        kvSet(LS_PROGRESS + state.book.id, JSON.stringify({ chapter: state.chapter, ratio, updated: Date.now() }), '阅读进度');
    }
    function scheduleSaveProgress() {
        clearTimeout(state.progressTimer);
        state.progressTimer = setTimeout(saveProgressNow, 220);
    }

    /* ───────────────────────── 书签 ───────────────────────── */
    function loadBookmarks(id) {
        try {
            const raw = JSON.parse(kvGet(LS_BOOKMARKS + id) || '[]');
            if (!Array.isArray(raw)) return [];
            return raw.filter(b => b && Number.isInteger(b.chapter) && b.chapter >= 0 && Number.isFinite(Number(b.ratio)))
                .map(b => ({
                    id: String(b.id || ('b' + Math.random().toString(36).slice(2))),
                    chapter: b.chapter,
                    ratio: clamp(Number(b.ratio) || 0, 0, 1),
                    createdAt: Number(b.createdAt) || 0,
                    preview: typeof b.preview === 'string' ? b.preview.slice(0, 240) : '',
                }));
        } catch (e) { return []; }
    }
    function saveBookmarks() {
        if (!state.book) return;
        kvSet(LS_BOOKMARKS + state.book.id, JSON.stringify(state.bookmarks), '书签');
    }
    function bookmarkMatchesCurrent(bm, ratioOverride) {
        if (!bm || bm.chapter !== state.chapter) return false;
        const ratio = typeof ratioOverride === 'number' && Number.isFinite(ratioOverride) ? ratioOverride : currentReadingRatio();
        if (state.settings.mode === 'scroll') {
            const sc = $('readerScroll');
            const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
            if (max <= 0) return true;
            const tolerancePx = Math.max(24, state.settings.fontSize * state.settings.lineHeight * 0.6);
            return Math.abs((Number(bm.ratio) || 0) - ratio) * max <= tolerancePx;
        }
        const tolerance = 0.5 / Math.max(1, state.pageCount - 1) + 0.000001;
        return Math.abs((Number(bm.ratio) || 0) - ratio) <= tolerance;
    }
    function findBookmarkAtCurrent(ratioOverride) {
        if (!state.bookmarks || !state.bookmarks.length) return null;
        const ratio = typeof ratioOverride === 'number' && Number.isFinite(ratioOverride) ? ratioOverride : currentReadingRatio();
        return state.bookmarks.find(bm => bookmarkMatchesCurrent(bm, ratio)) || null;
    }
    function bookmarkPreviewText(chapterIdx, ratio) {
        const ch = state.book && state.book.chapters && state.book.chapters[chapterIdx];
        if (!ch) return '';
        const parts = [];
        for (const b of ch.blocks || []) {
            if (!b || b.t === 'hr' || isBlockDeleted(b)) continue;
            if (b.t === 'u' && state.settings.showUserMessages === false) continue;
            if (typeof b.x === 'string' && b.x.trim()) parts.push(b.x.trim());
        }
        const full = parts.join(' ').replace(/\s+/g, ' ').trim();
        if (!full) return '';
        const max = 92;
        const pos = Math.floor(clamp(Number(ratio) || 0, 0, 1) * Math.max(0, full.length - 1));
        const start = clamp(pos - 10, 0, Math.max(0, full.length - max));
        let text = full.slice(start, start + max).trim();
        if (start > 0) text = '…' + text;
        if (start + max < full.length) text += '…';
        return text;
    }
    function updateBookmarkUI(ratioOverride) {
        const btn = $('bookmarkTopBtn');
        if (!btn) return;
        const on = Boolean(state.book && state.bookmarks && state.bookmarks.length && findBookmarkAtCurrent(ratioOverride));
        const label = on ? '移除当前书签' : '添加书签';
        // v1.2.8：滚动时这些更新每帧都会调用，值为空/未变就不重复写 DOM。
        if (btn.classList.contains('is-on') !== on) btn.classList.toggle('is-on', on);
        if (btn.getAttribute('aria-pressed') !== (on ? 'true' : 'false')) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (btn.getAttribute('aria-label') !== label) btn.setAttribute('aria-label', label);
        if (btn.title !== label) btn.title = label;
        const menuBtn = $('menuBookmarkBtn');
        if (menuBtn) {
            const menuLabel = on ? '取消书签' : '添加书签';
            if (menuBtn.textContent !== menuLabel) menuBtn.textContent = menuLabel;
            if (menuBtn.classList.contains('is-on') !== on) menuBtn.classList.toggle('is-on', on);
        }
    }
    function renderTocBookmarks() {
        const section = $('tocBookmarks');
        const list = $('tocBookmarkList');
        if (!section || !list) return;
        const marks = (state.bookmarks || []).slice().sort((a, b) => a.chapter - b.chapter || a.ratio - b.ratio || a.createdAt - b.createdAt);
        const annotations = getResolvedAnnotations();
        section.hidden = state.tocTab !== 'bookmarks';
        const total = marks.length + annotations.length;
        $('tocBookmarksCount').textContent = marks.length ? `${marks.length} 个` : '';
        $('tocBookmarksEmpty').hidden = total > 0;
        $('tocTabBookmarkCount').textContent = total ? String(total) : '';
        if (state.tocTab === 'bookmarks' && annotations.length) {
            $('tocCount').textContent = [marks.length ? `${marks.length} 个书签` : '', `${annotations.length} 条划线`].filter(Boolean).join(' · ');
        }
        const frag = document.createDocumentFragment();
        for (const bm of marks) {
            if (!state.book || bm.chapter < 0 || bm.chapter >= state.book.chapters.length) continue;
            const li = document.createElement('li');
            li.className = 'toc-bookmark-row';
            const jump = document.createElement('button');
            jump.type = 'button';
            jump.className = 'toc-bookmark-jump';
            jump.dataset.bmId = bm.id;
            const title = document.createElement('span');
            title.className = 'toc-bookmark-title';
        title.textContent = getChapterTitle(state.book.chapters[bm.chapter], bm.chapter);
            const meta = document.createElement('span');
            meta.className = 'toc-bookmark-meta';
            const when = new Date(bm.createdAt || 0);
            const date = bm.createdAt ? `${String(when.getMonth() + 1).padStart(2, '0')}/${String(when.getDate()).padStart(2, '0')} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}` : '';
            meta.textContent = [`章内 ${Math.round(clamp(bm.ratio, 0, 1) * 100)}%`, date].filter(Boolean).join(' · ');
            const preview = document.createElement('span');
            preview.className = 'toc-bookmark-preview';
            preview.textContent = bm.preview || bookmarkPreviewText(bm.chapter, bm.ratio);
            jump.append(title);
            if (preview.textContent) jump.appendChild(preview);
            jump.appendChild(meta);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'toc-bookmark-del';
            del.dataset.bmDel = bm.id;
            del.setAttribute('aria-label', '移除这个书签');
            del.textContent = '×';
            li.append(jump, del);
            frag.appendChild(li);
        }
        list.replaceChildren(frag);
        const wrap = $('tocAnnotationsWrap');
        const annList = $('tocAnnotationList');
        if (wrap && annList) {
            wrap.hidden = annotations.length === 0;
            $('tocAnnotationsCount').textContent = annotations.length ? `${annotations.length} 条` : '';
            const afrag = document.createDocumentFragment();
            for (const hit of annotations) {
                const li = document.createElement('li');
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'toc-annotation-jump';
                btn.dataset.annId = hit.ann.id;
                const ex = document.createElement('span');
                ex.className = 'toc-annotation-excerpt';
                ex.textContent = hit.ann.excerpt;
                btn.appendChild(ex);
                if (hit.ann.kind === 'note' && String(hit.ann.note || '').trim()) {
                    const note = document.createElement('span');
                    note.className = 'toc-annotation-note';
                    note.textContent = '备注：' + String(hit.ann.note).trim();
                    btn.appendChild(note);
                }
                const meta = document.createElement('span');
                meta.className = 'toc-annotation-meta';
                const when = new Date(hit.ann.createdAt || 0);
                const date = hit.ann.createdAt ? `${String(when.getMonth() + 1).padStart(2, '0')}/${String(when.getDate()).padStart(2, '0')} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}` : '';
                meta.textContent = [hit.chapterTitle, hit.ann.kind === 'note' ? '备注' : '划线', date].filter(Boolean).join(' · ');
                btn.appendChild(meta);
                li.appendChild(btn);
                afrag.appendChild(li);
            }
            annList.replaceChildren(afrag);
        }
    }
    function toggleBookmarkAtCurrent() {
        if (!state.book || state.animating) return false;
        const existing = findBookmarkAtCurrent();
        if (existing) {
            state.bookmarks = state.bookmarks.filter(b => b.id !== existing.id);
            saveBookmarks();
            updateBookmarkUI();
            if (!$('tocDrawer').hidden) renderToc();
            toast('已移除这个书签');
            return false;
        }
        const ratio = Number(clamp(currentReadingRatio(), 0, 1).toFixed(6));
        state.bookmarks.push({
            id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            chapter: state.chapter,
            ratio,
            createdAt: Date.now(),
            preview: bookmarkPreviewText(state.chapter, ratio),
        });
        state.bookmarks.sort((a, b) => a.chapter - b.chapter || a.ratio - b.ratio || a.createdAt - b.createdAt);
        saveBookmarks();
        updateBookmarkUI();
        if (!$('tocDrawer').hidden) renderToc();
        toast('已添加书签 · ' + getChapterTitle(state.book.chapters[state.chapter], state.chapter), 2400);
        return true;
    }
    /* ───────────────────────── 书架 ───────────────────────── */
    function coverColors(id) {
        const h = hashStr(String(id)) % 360;
        return { h1: h, h2: (h + 26) % 360 };
    }
    function loadProfileSettings() {
        try {
            const raw = JSON.parse(kvGet(LS_PROFILE) || '{}');
            state.profile.name = String(raw && raw.name || '').trim().slice(0, 24);
        } catch (e) { state.profile.name = ''; }
    }
    function saveProfileSettings() {
        kvSet(LS_PROFILE, JSON.stringify({ name: state.profile.name || '' }), '设置中心');
    }
    function updateProfileUI() {
        const name = String(state.profile.name || '').trim();
        const fallback = name ? Array.from(name)[0] : '我';
        const avatarUrl = state.profile.avatarUrl || '';
        // 首页标题：有昵称显示「昵称 书架」，没有昵称就保持默认的「尺素 书架」
        const brandName = $('shelfBrandName');
        if (brandName) brandName.textContent = name || '尺素';
        for (const [imgId, fallbackId] of [['profileAvatarImg', 'profileAvatarFallback'], ['profileAvatarPreviewImg', 'profileAvatarPreviewFallback']]) {
            const img = $(imgId), fb = $(fallbackId);
            if (!img || !fb) continue;
            if (avatarUrl) { img.src = avatarUrl; img.hidden = false; fb.hidden = true; }
            else { img.hidden = true; img.removeAttribute('src'); fb.hidden = false; }
            fb.textContent = fallback;
        }
        if ($('profileAvatarRemoveBtn')) $('profileAvatarRemoveBtn').hidden = !avatarUrl;
        if ($('profileBtn')) $('profileBtn').setAttribute('aria-label', name ? `设置中心：${name}` : '设置中心');
    }
    async function loadProfileAvatar() {
        try {
            const rec = await assetGet('profileAvatar');
            if (rec && rec.blob) {
                if (state.profile.avatarUrl) URL.revokeObjectURL(state.profile.avatarUrl);
                state.profile.avatarUrl = URL.createObjectURL(rec.blob);
            }
        } catch (e) { console.warn('读取头像失败', e); }
        updateProfileUI();
    }
    function openProfileSheet() {
        closeShelfMenu();
        closeShelfMenus();
        $('profileNameInput').value = state.profile.name || '';
        updateProfileUI();
        $('profileMask').hidden = false;
        $('profileSheet').hidden = false;
    }
    function closeProfileSheet() {
        $('profileMask').hidden = true;
        $('profileSheet').hidden = true;
    }
    function saveProfileSheet() {
        state.profile.name = String($('profileNameInput').value || '').trim().slice(0, 24);
        saveProfileSettings();
        updateProfileUI();
        closeProfileSheet();
        toast(state.profile.name ? `你好，${state.profile.name}` : '已保存设置', 1800);
    }
    async function installProfileAvatar(file) {
        if (!file || !state.db) return;
        if (!String(file.type || '').startsWith('image/')) { toast('请选择一张图片作为头像（JPG / PNG / WebP 等）', 2600); return; }
        if (file.size > 20 * 1024 * 1024) { toast('头像图片太大了（上限 20 MB）', 2600); return; }
        const blob = file.slice(0, file.size, file.type);
        const url = URL.createObjectURL(blob);
        try {
            await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = resolve;
                img.onerror = () => reject(new Error('图片无法读取'));
                img.src = url;
            });
        } catch (e) { URL.revokeObjectURL(url); toast('这张图片无法读取，请换一张 JPG / PNG / WebP 图片'); return; }
        try {
            await assetPut({ id: 'profileAvatar', name: file.name || '头像', type: file.type, size: file.size, blob, updatedAt: Date.now() });
        } catch (e) {
            URL.revokeObjectURL(url);
            console.warn('头像保存失败', e);
            toast('头像保存失败，可能是本地存储空间不够');
            return;
        }
        if (state.profile.avatarUrl) URL.revokeObjectURL(state.profile.avatarUrl);
        state.profile.avatarUrl = url;
        updateProfileUI();
        toast('头像已换好', 1800);
    }
    async function removeProfileAvatar() {
        if (!state.db) return;
        try { await assetDelete('profileAvatar'); } catch (e) { console.warn('头像删除失败', e); toast('移除头像失败'); return; }
        if (state.profile.avatarUrl) URL.revokeObjectURL(state.profile.avatarUrl);
        state.profile.avatarUrl = '';
        updateProfileUI();
        toast('已移除头像', 1600);
    }
    const SHELF_SORT_LABELS = { recent: '最近阅读', added: '最近导入', title: '书名', author: '作者' };
    function loadShelfSort() {
        try {
            const raw = kvGet(LS_SHELF_SORT) || 'recent';
            state.shelfSort = Object.prototype.hasOwnProperty.call(SHELF_SORT_LABELS, raw) ? raw : 'recent';
        } catch (e) { state.shelfSort = 'recent'; }
    }
    function sortShelfMetas() {
        const mode = state.shelfSort || 'recent';
        const added = (a, b) => (b.addedAt || 0) - (a.addedAt || 0);
        state.shelf.sort((a, b) => {
            if (mode === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN') || added(a, b);
            if (mode === 'author') return String(a.author || '').localeCompare(String(b.author || ''), 'zh-CN') || String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN') || added(a, b);
            if (mode === 'added') return added(a, b);
            const pa = loadProgress(a.id), pb = loadProgress(b.id);
            return ((pb && pb.updated) || b.addedAt || 0) - ((pa && pa.updated) || a.addedAt || 0) || added(a, b);
        });
    }
    function openShelfMenu() {
        closeShelfMenus();
        $('shelfMenu').hidden = false;
        $('shelfMenuBtn').setAttribute('aria-expanded', 'true');
        if ($('shelfMenuManageBtn')) $('shelfMenuManageBtn').textContent = state.manageMode ? '退出批量管理' : '批量管理';
    }
    function closeShelfMenu() {
        if (!$('shelfMenu')) return;
        $('shelfMenu').hidden = true;
        $('shelfMenuBtn').setAttribute('aria-expanded', 'false');
    }
    function syncSortOptions() {
        document.querySelectorAll('#sortOptions .sort-option').forEach(btn => {
            const on = btn.dataset.sort === (state.shelfSort || 'recent');
            btn.classList.toggle('is-on', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }
    function openSortSheet() {
        closeShelfMenu();
        syncSortOptions();
        $('sortMask').hidden = false;
        $('sortSheet').hidden = false;
    }
    function closeSortSheet() {
        $('sortMask').hidden = true;
        $('sortSheet').hidden = true;
    }
    function applyShelfSort(mode) {
        if (!Object.prototype.hasOwnProperty.call(SHELF_SORT_LABELS, mode)) return;
        state.shelfSort = mode;
        kvSet(LS_SHELF_SORT, mode, '书架排序');
        sortShelfMetas();
        closeSortSheet();
        renderShelf();
        toast(`书架已按${SHELF_SORT_LABELS[mode]}排序`, 1700);
    }
    function openShelfSearch() {
        closeShelfMenu();
        closeShelfMenus();
        $('shelfSearchPanel').hidden = false;
        $('shelfSearchInput').value = state.shelfQuery || '';
        setTimeout(() => { try { $('shelfSearchInput').focus(); } catch (e) { /* ignore */ } }, 80);
    }
    function closeShelfSearch() {
        state.shelfQuery = '';
        if ($('shelfSearchInput')) $('shelfSearchInput').value = '';
        if ($('shelfSearchPanel')) $('shelfSearchPanel').hidden = true;
        renderShelf();
    }
    function loadGroups() {
        try {
            const raw = JSON.parse(kvGet(LS_GROUPS) || '[]');
            state.groups = Array.isArray(raw) ? raw.filter(g => g && typeof g.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(g.id) && typeof g.name === 'string' && g.name.trim()).map(g => ({ id: g.id, name: g.name.trim().slice(0, 30) })).slice(0, 100) : [];
        } catch (e) { state.groups = []; }
    }
    function saveGroups() {
        kvSet(LS_GROUPS, JSON.stringify(state.groups || []), '书架分组');
    }
    function newGroupId() {
        return 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }
    function groupNameTaken(name, exceptId = '') {
        const low = String(name || '').trim().toLowerCase();
        return state.groups.some(g => g.id !== exceptId && g.name.trim().toLowerCase() === low);
    }
    async function setBooksGroup(ids, groupId) {
        for (const id of ids) {
            const book = await bookGet(id);
            if (!book) continue;
            if (groupId) book.groupId = groupId; else delete book.groupId;
            await saveBook(book, { keepAddedAt: true });
            const meta = state.shelf.find(m => m.id === id);
            if (meta) { if (groupId) meta.groupId = groupId; else delete meta.groupId; }
        }
    }
    function renderGroupTabs() {
        const nav = $('groupTabs');
        if (!nav) return;
        nav.replaceChildren();
        if (!state.groups.length) { nav.hidden = true; return; }
        nav.hidden = false;
        const active = state.shelfGroupFilter || 'all';
        const add = (id, name, count) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'group-tab' + (active === id ? ' is-on' : '');
            btn.dataset.groupFilter = id;
            btn.textContent = name;
            const c = document.createElement('span');
            c.className = 'group-tab-count';
            c.textContent = String(count);
            btn.appendChild(c);
            nav.appendChild(btn);
        };
        add('all', '全部', state.shelf.length);
        for (const g of state.groups) add(g.id, g.name, state.shelf.filter(m => m.groupId === g.id).length);
        add('ungrouped', '未分组', state.shelf.filter(m => !m.groupId || !state.groups.some(g => g.id === m.groupId)).length);
    }
    function renderGroupSheet() {
        const list = $('groupList');
        if (!list) return;
        const selected = groupTargetCount();
        $('groupSelectedInfo').textContent = selected ? `已选 ${selected} 本 · 点下方分组即可移入` : '还没有勾选书。可以先新建、改名或删除分组；在书架勾选书后再回来移入。';
        $('groupNameSaveBtn').textContent = groupEditingId ? '保存名称' : (selected ? '新建并移入' : '新建分组');
        $('groupNameInput').placeholder = groupEditingId ? '输入新的分组名称' : '新分组名称';
        $('groupUngroupBtn').disabled = selected === 0;
        list.replaceChildren();
        if (!state.groups.length) {
            const empty = document.createElement('div');
            empty.className = 'group-empty';
            empty.textContent = '还没有分组。给书架起个名字，比如「慢慢读」。';
            list.appendChild(empty);
            return;
        }
        for (const g of state.groups) {
            const row = document.createElement('div');
            row.className = 'group-row' + (g.id === groupEditingId ? ' is-editing' : '');
            const choose = document.createElement('button');
            choose.type = 'button';
            choose.className = 'group-choose-btn';
            choose.dataset.groupId = g.id;
            choose.setAttribute('aria-label', `移入分组 ${g.name}`);
            const mark = document.createElement('span');
            mark.className = 'group-mark';
            mark.setAttribute('aria-hidden', 'true');
            mark.textContent = Array.from(g.name || '组')[0] || '组';
            const info = document.createElement('span');
            info.className = 'group-row-info';
            const nm = document.createElement('span');
            nm.className = 'group-row-name';
            nm.textContent = g.name;
            const ct = document.createElement('span');
            ct.className = 'group-count';
            ct.textContent = `${state.shelf.filter(m => m.groupId === g.id).length} 本`;
            info.append(nm, ct);
            choose.append(mark, info);
            const actions = document.createElement('span');
            actions.className = 'group-row-actions';
            const rename = document.createElement('button');
            rename.type = 'button';
            rename.className = 'group-rename-btn';
            rename.dataset.groupRename = g.id;
            rename.textContent = '改名';
            rename.setAttribute('aria-label', `重命名分组 ${g.name}`);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'group-delete-btn';
            del.dataset.groupDelete = g.id;
            del.textContent = '删除';
            del.setAttribute('aria-label', `删除分组 ${g.name}`);
            actions.append(rename, del);
            row.append(choose, actions);
            list.appendChild(row);
        }
    }
    function openGroupSheet() {
        groupBookTargets = [];
        openGroupSheetFor([]);
    }
    function openGroupSheetFor(bookIds) {
        closeShelfMenu();
        closeShelfMenus();
        groupBookTargets = Array.isArray(bookIds) ? bookIds.filter(id => typeof id === 'string' && id) : [];
        groupEditingId = '';
        $('groupNameInput').value = '';
        renderGroupSheet();
        $('groupMask').hidden = false;
        $('groupSheet').hidden = false;
    }
    function closeGroupSheet() {
        $('groupMask').hidden = true;
        $('groupSheet').hidden = true;
        groupEditingId = '';
        groupBookTargets = [];
        $('groupNameInput').value = '';
    }
    function groupTargetCount() {
        return groupBookTargets.length || (state.manageSelected ? state.manageSelected.size : 0);
    }
    function groupTargetIds() {
        return groupBookTargets.length ? groupBookTargets.slice() : Array.from(state.manageSelected || []);
    }
    async function assignSelectedToGroup(groupId) {
        const ids = groupTargetIds();
        if (!ids.length) { toast('先在管理里勾选要移动的书', 2000); return false; }
        await setBooksGroup(ids, groupId || '');
        groupBookTargets = [];
        state.manageSelected.clear();
        state.manageMode = false;
        state.shelfQuery = '';
        if ($('shelfSearchPanel')) $('shelfSearchPanel').hidden = true;
        if ($('shelfSearchInput')) $('shelfSearchInput').value = '';
        state.shelfGroupFilter = groupId || 'ungrouped';
        closeGroupSheet();
        renderShelf();
        const g = state.groups.find(x => x.id === groupId);
        toast(groupId ? `已移动 ${ids.length} 本到「${g ? g.name : '分组'}」` : `已移出 ${ids.length} 本到未分组`, 2000);
        return true;
    }
    async function saveGroupNameAction() {
        const name = String($('groupNameInput').value || '').replace(/\s+/g, ' ').trim().slice(0, 30);
        if (!name) { toast('分组名不能为空', 1800); return; }
        if (groupEditingId) {
            const g = state.groups.find(x => x.id === groupEditingId);
            if (!g) { groupEditingId = ''; renderGroupSheet(); return; }
            if (groupNameTaken(name, g.id)) { toast('已经有同名分组', 1800); return; }
            g.name = name;
            saveGroups();
            groupEditingId = '';
            $('groupNameInput').value = '';
            renderGroupSheet();
            renderShelf();
            toast('分组已改名', 1600);
            return;
        }
        if (groupNameTaken(name)) { toast('已经有同名分组', 1800); return; }
        const g = { id: newGroupId(), name };
        state.groups.push(g);
        saveGroups();
        if (groupTargetCount()) { await assignSelectedToGroup(g.id); return; }
        $('groupNameInput').value = '';
        renderGroupSheet();
        renderShelf();
        toast(`已新建分组「${name}」`, 1800);
    }
    async function deleteGroup(id) {
        const g = state.groups.find(x => x.id === id);
        if (!g) return;
        const ids = state.shelf.filter(m => m.groupId === id).map(m => m.id);
        if (ids.length) await setBooksGroup(ids, '');
        state.groups = state.groups.filter(x => x.id !== id);
        saveGroups();
        if (state.shelfGroupFilter === id) state.shelfGroupFilter = 'all';
        if (groupEditingId === id) { groupEditingId = ''; $('groupNameInput').value = ''; }
        renderGroupSheet();
        renderShelf();
        toast(`已删除分组「${g.name}」，书回到未分组`, 2200);
    }
    function shelfProgressPercent(meta, progress) {
        if (!progress) return 0;
        return Math.min(100, Math.floor(((progress.chapter + (progress.ratio || 0)) / Math.max(1, meta.chapterCount)) * 100));
    }

    function renderShelf() {
        const grid = $('bookGrid');
        const empty = $('shelfEmpty');
        const allMetas = state.shelf;
        if (state.shelfGroupFilter !== 'all' && state.shelfGroupFilter !== 'ungrouped' && !state.groups.some(g => g.id === state.shelfGroupFilter)) state.shelfGroupFilter = 'all';
        const groupFilter = state.shelfGroupFilter || 'all';
        const grouped = groupFilter === 'ungrouped' ? allMetas.filter(m => !m.groupId || !state.groups.some(g => g.id === m.groupId)) : (groupFilter === 'all' ? allMetas : allMetas.filter(m => m.groupId === groupFilter));
        const rawQuery = String(state.shelfQuery || '').trim();
        const query = rawQuery.toLowerCase();
        const metas = query ? grouped.filter(m => `${m.title || ''}\n${m.author || ''}`.toLowerCase().includes(query)) : grouped;
        $('shelfSub').textContent = query ? (metas.length ? `找到 ${metas.length} 本 · ${rawQuery}` : '搜索书架') : (allMetas.length ? `${metas.length} 本藏书 · 酒馆当前聊天` : '酒馆当前聊天 · 把聊天读成长信');
        document.body.classList.toggle('managing', state.manageMode);
        const manageSelected = state.manageSelected || (state.manageSelected = new Set());
        const batchBtn = $('batchDeleteBtn');
        if (batchBtn) {
            batchBtn.hidden = !state.manageMode;
            batchBtn.disabled = manageSelected.size === 0;
            if (!state.manageMode) { batchBtn.textContent = '删除所选'; delete batchBtn.dataset.confirm; }
            else if (batchBtn.dataset.confirm !== '1') batchBtn.textContent = manageSelected.size ? `删除所选 (${manageSelected.size})` : '删除所选';
        }
        if ($('shelfSearchBtn')) $('shelfSearchBtn').hidden = state.manageMode;
        if ($('batchGroupBtn')) $('batchGroupBtn').hidden = !state.manageMode;
        if ($('shelfMenuManageBtn')) $('shelfMenuManageBtn').textContent = state.manageMode ? '退出批量管理' : '批量管理';
        empty.hidden = allMetas.length > 0 || Boolean(query);
        const groupEmpty = !query && groupFilter !== 'all' && allMetas.length > 0 && grouped.length === 0;
        const noResults = (query && allMetas.length > 0 && metas.length === 0) || groupEmpty;
        $('shelfSearchEmpty').hidden = !noResults;
        $('shelfSearchEmpty').textContent = groupEmpty ? '这个分组还没有书' : '没有找到匹配的书';
        renderGroupTabs();
        $('shelfTip').hidden = metas.length === 0;
        const progressById = new Map();
        const progressOf = meta => {
            if (!progressById.has(meta.id)) progressById.set(meta.id, loadProgress(meta.id));
            return progressById.get(meta.id);
        };
        let continueBook = null;
        if (!state.manageMode && !query) {
            for (const meta of metas) {
                const progress = progressOf(meta);
                if (!progress || !progress.updated) continue;
                if (!continueBook || progress.updated > continueBook.progress.updated) continueBook = { meta, progress };
            }
        }
        const continueEl = $('continueReading');
        if (continueEl) {
            if (!continueBook) {
                continueEl.hidden = true;
            } else {
                const total = Math.max(1, Number(continueBook.meta.chapterCount) || 1);
                const percent = shelfProgressPercent(continueBook.meta, continueBook.progress);
                const chapterNo = Math.min(total, Math.max(1, continueBook.progress.chapter + 1));
                continueEl.dataset.bookId = continueBook.meta.id;
                continueEl.hidden = false;
                $('continueTitle').textContent = continueBook.meta.title || '未命名';
                $('continueMeta').textContent = percent >= 100
                    ? `已读完 · 共 ${total} 章`
                    : `第 ${chapterNo} / ${total} 章 · 已读 ${percent}%`;
                $('continueFill').style.width = percent + '%';
            }
        }
        grid.replaceChildren();
        const frag = document.createDocumentFragment();
        metas.forEach((meta, index) => {
            const card = document.createElement('article');
            card.className = 'book-card';
            card.tabIndex = 0;
            card.setAttribute('role', 'button');
            card.dataset.id = meta.id;
            if (state.manageMode && manageSelected.has(meta.id)) card.classList.add('is-selected');
            card.style.animationDelay = Math.min(index, 12) * 32 + 'ms';
            const colors = coverColors(meta.id);
            card.style.setProperty('--h1', String(colors.h1));
            card.style.setProperty('--h2', String(colors.h2));

            const cover = document.createElement('div');
            cover.className = 'book-cover';
            const coverUrl = state.bookCovers && state.bookCovers[meta.id];
            if (coverUrl) {
                cover.classList.add('has-custom-cover');
                const img = document.createElement('img');
                img.className = 'book-cover-img';
                img.src = coverUrl;
                img.alt = '';
                cover.appendChild(img);
            } else {
                const kicker = document.createElement('div');
                kicker.className = 'cover-kicker';
                kicker.textContent = 'CHISU · NOVEL';
                const title = document.createElement('div');
                title.className = 'cover-title';
                title.textContent = meta.title || '未命名';
                cover.append(kicker, title);
                const author = document.createElement('div');
                author.className = 'cover-author';
                author.textContent = (meta.author || '佚名') + ' 著';
                cover.appendChild(author);
            }

            const info = document.createElement('div');
            info.className = 'book-meta';
            const titleRow = document.createElement('div');
            titleRow.className = 'book-title-row';
            const t2 = document.createElement('div');
            t2.className = 'book-title';
            t2.textContent = meta.title || '未命名';
            const menuBtn = document.createElement('button');
            menuBtn.type = 'button';
            menuBtn.className = 'book-menu-btn';
            menuBtn.dataset.bookMenu = meta.id;
            menuBtn.setAttribute('aria-label', `《${meta.title || '未命名'}》的更多操作`);
            menuBtn.setAttribute('aria-haspopup', 'menu');
            menuBtn.setAttribute('aria-expanded', 'false');
            menuBtn.textContent = '⋮';
            titleRow.append(t2, menuBtn);
            const prog = document.createElement('div');
            prog.className = 'book-progress';
            const p = progressOf(meta);
            const pct = shelfProgressPercent(meta, p);
            const st = document.createElement('span');
            st.className = 'state' + (p ? '' : ' idle');
            st.textContent = p ? (pct >= 100 ? '已读完' : `已读 ${pct}%`) : '未开始';
            const dot = document.createElement('span');
            dot.className = 'dot';
            const au = document.createElement('span');
            au.className = 'person';
            au.textContent = meta.author || '佚名';
            prog.append(st, dot, au);
            const menu = document.createElement('div');
            menu.className = 'book-item-menu';
            menu.dataset.menuFor = meta.id;
            menu.setAttribute('role', 'menu');
            menu.hidden = true;
            const menuItem = (action, label) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'book-menu-item';
                b.dataset.bookAction = action;
                b.dataset.id = meta.id;
                b.setAttribute('role', 'menuitem');
                b.textContent = label;
                menu.appendChild(b);
            };
            menuItem('rename', '重命名');
            menuItem('group', '移入分组');
            menuItem('cover', coverUrl ? '更换封面' : '上传封面');
            if (coverUrl) menuItem('cover-clear', '恢复默认封面');
            menuItem('export', '导出这本书');
            menuItem('delete', '删除');
            info.append(titleRow, prog, menu);
            const check = document.createElement('span');
            check.className = 'book-check';
            check.setAttribute('aria-hidden', 'true');
            check.textContent = '✓';
            card.append(cover, info, check);
            frag.appendChild(card);
        });
        grid.appendChild(frag);
    }
    async function syncShelfCovers() {
        if (!state.db) return;
        const ids = new Set(state.shelf.map(m => m.id));
        for (const id of Object.keys(state.bookCovers || {})) {
            if (ids.has(id)) continue;
            if (state.bookCovers[id]) URL.revokeObjectURL(state.bookCovers[id]);
            delete state.bookCovers[id];
        }
        for (const meta of state.shelf) {
            if (Object.prototype.hasOwnProperty.call(state.bookCovers, meta.id)) continue;
            try {
                const rec = await assetGet('cover:' + meta.id);
                state.bookCovers[meta.id] = rec && rec.blob ? URL.createObjectURL(rec.blob) : '';
            } catch (e) { state.bookCovers[meta.id] = ''; }
        }
    }
    /** 重命名章节：不传/非数字参数时仍沿用当前章（菜单入口），目录长按会传入对应章索引。 */
    function openChapterRenameSheet(index = state.chapter) {
        if (typeof index !== 'number' || !Number.isFinite(index)) index = state.chapter;
        index = Math.floor(index);
        if (!state.book || !state.book.chapters || !state.book.chapters[index]) return false;
        closeReaderMenu();
        chapterRenameIndex = index;
        $('chapterRenameInput').value = getChapterTitle(state.book.chapters[chapterRenameIndex], chapterRenameIndex);
        $('chapterRenameMask').hidden = false;
        $('chapterRenameSheet').hidden = false;
        setTimeout(() => { try { $('chapterRenameInput').focus(); $('chapterRenameInput').select(); } catch (e) { /* ignore */ } }, 100);
        return true;
    }
    function closeChapterRenameSheet() {
        $('chapterRenameMask').hidden = true;
        $('chapterRenameSheet').hidden = true;
        chapterRenameIndex = -1;
    }
    async function saveChapterRenameSheet() {
        const idx = chapterRenameIndex;
        if (!state.book || idx < 0 || !state.book.chapters[idx]) { closeChapterRenameSheet(); return; }
        const title = String($('chapterRenameInput').value || '').replace(/\s+/g, ' ').trim().slice(0, 160);
        if (!title) { toast('章节名不能为空', 1800); return; }
        if (title === getChapterTitle(state.book.chapters[idx], idx)) { closeChapterRenameSheet(); return; }
        const newBook = {
            ...state.book,
            chapters: state.book.chapters.map((ch, i) => i === idx ? { ...ch, title } : ch),
        };
        const ok = await commitBookChange(newBook, { successMessage: '已重命名本章' });
        if (ok) closeChapterRenameSheet();
    }
    /** 章节在重新同步时的稳定指纹：优先用该章来自哪些消息的 mid，避免按章索引误删。 */
    function chapterSignature(ch) {
        const mids = Array.from(new Set((ch && Array.isArray(ch.blocks) ? ch.blocks : []).map(b => b && b.mid).filter(Boolean))).sort();
        if (mids.length) return mids.join('|');
        return 'h' + hashStr(JSON.stringify((ch && ch.blocks) || [])).toString(36);
    }
    /** 删除章节：至少保留一章；清理被删章的划线、备注、书签和原文缓存，后面的章节索引整体前移。 */
    function openChapterDeleteSheet(index = state.chapter) {
        if (typeof index !== 'number' || !Number.isFinite(index)) index = state.chapter;
        index = Math.floor(index);
        const book = state.book;
        if (!book || !Array.isArray(book.chapters) || !book.chapters[index]) return false;
        if (book.chapters.length <= 1) {
            toast('至少保留一章，不能删除最后一章', 2400);
            return false;
        }
        closeReaderMenu();
        chapterDeleteIndex = index;
        chapterBatchDeleteIndices = [];
        const title = getChapterTitle(book.chapters[index], index);
        $('chapterDeleteTitle').textContent = '删除本章？';
        $('chapterDeleteConfirm').textContent = '删除本章';
        $('chapterDeleteSheet').setAttribute('aria-label', '删除本章');
        $('chapterDeleteHint').textContent = `将删除「${title}」，连同这一章的划线、备注和书签。删除后无法撤销。`;
        $('chapterDeleteMask').hidden = false;
        $('chapterDeleteSheet').hidden = false;
        return true;
    }
    function openChapterBatchDeleteSheet(indices) {
        const book = state.book;
        if (!book || !Array.isArray(book.chapters)) return false;
        const list = Array.from(new Set((indices || [])
            .filter(i => Number.isInteger(i) && i >= 0 && i < book.chapters.length)))
            .sort((a, b) => a - b);
        if (!list.length) return false;
        if (book.chapters.length - list.length < 1) {
            toast('至少保留一章，不能全部删除', 2600);
            return false;
        }
        if (list.length === 1) return openChapterDeleteSheet(list[0]);
        closeReaderMenu();
        chapterDeleteIndex = -1;
        chapterBatchDeleteIndices = list;
        $('chapterDeleteTitle').textContent = `删除 ${list.length} 章？`;
        $('chapterDeleteHint').textContent = `将删除选中的 ${list.length} 章，连同这些章节里的划线、备注和书签。删除后无法撤销。`;
        $('chapterDeleteConfirm').textContent = `删除 ${list.length} 章`;
        $('chapterDeleteSheet').setAttribute('aria-label', '删除选中的章节');
        $('chapterDeleteMask').hidden = false;
        $('chapterDeleteSheet').hidden = false;
        return true;
    }
    function closeChapterDeleteSheet() {
        $('chapterDeleteMask').hidden = true;
        $('chapterDeleteSheet').hidden = true;
        chapterDeleteIndex = -1;
        chapterBatchDeleteIndices = [];
        $('chapterDeleteTitle').textContent = '删除本章？';
        $('chapterDeleteConfirm').textContent = '删除本章';
        $('chapterDeleteSheet').setAttribute('aria-label', '删除本章');
    }
    async function confirmDeleteChapter() {
        const oldBook = state.book;
        if (!oldBook || !Array.isArray(oldBook.chapters)) { closeChapterDeleteSheet(); return false; }
        const requested = chapterBatchDeleteIndices.length ? chapterBatchDeleteIndices : [chapterDeleteIndex];
        const indices = Array.from(new Set(requested
            .filter(i => Number.isInteger(i) && i >= 0 && i < oldBook.chapters.length)))
            .sort((a, b) => a - b);
        if (!indices.length) { closeChapterDeleteSheet(); return false; }
        if (oldBook.chapters.length <= indices.length) {
            toast(oldBook.chapters.length <= 1 ? '至少保留一章，不能删除最后一章' : '至少保留一章，不能全部删除', 2600);
            closeChapterDeleteSheet();
            return false;
        }
        if (state.animating) { toast('正在翻页，请稍后再试', 1600); return false; }
        const oldChapter = state.chapter;
        const removedSet = new Set(indices);
        const removedTitles = [];
        const removedMids = new Set();
        const removedBids = new Set();
        for (const idx of indices) {
            const removedChapter = oldBook.chapters[idx];
            removedTitles.push(getChapterTitle(removedChapter, idx));
            for (const b of (removedChapter.blocks || [])) {
                if (!b) continue;
                if (b.mid) removedMids.add(b.mid);
                if (b.bid) removedBids.add(b.bid);
            }
        }
        for (const mid of removedMids) {
            const entry = oldBook.versions && oldBook.versions[mid];
            if (!entry || !Array.isArray(entry.versions)) continue;
            for (const version of entry.versions) for (const b of (version && version.blocks) || []) if (b && b.bid) removedBids.add(b.bid);
        }
        const chapters = oldBook.chapters.filter((_, i) => !removedSet.has(i));
        const remainingMids = new Set();
        for (const ch of chapters) for (const b of (ch.blocks || [])) if (b && b.mid) remainingMids.add(b.mid);
        const newBook = { ...oldBook, chapters };
        renumberAutoTitles(newBook.chapters);
        newBook.koiDeletedChapterKeys = Array.from(new Set([
            ...(Array.isArray(oldBook.koiDeletedChapterKeys) ? oldBook.koiDeletedChapterKeys : []),
            ...indices.map(i => chapterSignature(oldBook.chapters[i])),
        ]));
        if (oldBook.messageSources && typeof oldBook.messageSources === 'object') {
            const sources = {};
            for (const [mid, source] of Object.entries(oldBook.messageSources)) if (remainingMids.has(mid)) sources[mid] = source;
            if (Object.keys(sources).length) newBook.messageSources = sources; else delete newBook.messageSources;
        }
        if (oldBook.versions && typeof oldBook.versions === 'object') {
            const versions = {};
            for (const [mid, entry] of Object.entries(oldBook.versions)) if (remainingMids.has(mid)) versions[mid] = entry;
            if (Object.keys(versions).length) newBook.versions = versions; else delete newBook.versions;
        }
        if (Array.isArray(oldBook.annotations)) {
            const annotations = oldBook.annotations.filter(a => a && !annotationSpans(a).some(s => removedBids.has(s.bid)));
            if (annotations.length) newBook.annotations = annotations; else delete newBook.annotations;
        }
        if (oldBook.blockEdits && typeof oldBook.blockEdits === 'object') {
            const edits = {};
            for (const [bid, edit] of Object.entries(oldBook.blockEdits)) if (!removedBids.has(bid)) edits[bid] = edit;
            if (Object.keys(edits).length) newBook.blockEdits = edits; else delete newBook.blockEdits;
        }
        if (Array.isArray(oldBook.deletedBlockBids)) {
            const deleted = oldBook.deletedBlockBids.filter(bid => !removedBids.has(bid));
            if (deleted.length) newBook.deletedBlockBids = deleted; else delete newBook.deletedBlockBids;
        }
        if (Array.isArray(oldBook.hiddenUserMids)) {
            const hidden = oldBook.hiddenUserMids.filter(mid => remainingMids.has(mid));
            if (hidden.length) newBook.hiddenUserMids = hidden; else delete newBook.hiddenUserMids;
        }
        const nextBookmarks = state.bookmarks
            .filter(b => !removedSet.has(b.chapter))
            .map(b => {
                const shift = indices.filter(i => i < b.chapter).length;
                return shift ? { ...b, chapter: b.chapter - shift } : b;
            });
        const removedBefore = indices.filter(i => i < oldChapter).length;
        // 当前章被删时把同一新下标当作后继章；若已超出末尾，clamp 回最后一章。
        const target = clamp(oldChapter - removedBefore, 0, chapters.length - 1);
        const ok = await commitBookChange(newBook, { render: false });
        if (!ok) return false;
        state.chapter = target;
        state.page = 0;
        state.bookmarks = nextBookmarks;
        state.mergeMode = false;
        state.mergeSelected.clear();
        if (state.searchNav) hideSearchNav();
        saveBookmarks();
        renderChapter(target, { restoreRatio: 0, animateDir: '' });
        saveProgressNow();
        if (!$('tocDrawer').hidden) renderToc();
        updateBookmarkUI();
        closeChapterDeleteSheet();
        toast(indices.length === 1 ? `已删除「${removedTitles[0]}」` : `已删除 ${indices.length} 章`, 2400);
        return true;
    }
    function openRenameSheet(id) {
        const meta = state.shelf.find(m => m.id === id);
        if (!meta) return;
        renameTargetId = id;
        $('renameInput').value = meta.title || '';
        $('renameMask').hidden = false;
        $('renameSheet').hidden = false;
        setTimeout(() => { try { const input = $('renameInput'); input.focus(); input.select(); } catch (e) { /* ignore */ } }, 100);
    }
    function closeRenameSheet() {
        $('renameMask').hidden = true;
        $('renameSheet').hidden = true;
        renameTargetId = '';
    }
    async function saveRenameSheet() {
        const id = renameTargetId;
        if (!id) return;
        const newTitle = $('renameInput').value.replace(/\s+/g, ' ').trim().slice(0, 120);
        if (!newTitle) { toast('书名不能为空'); return; }
        try {
            const book = await bookGet(id);
            if (!book) throw new Error('missing book');
            if (book.title !== newTitle) {
                book.title = newTitle;
                book.titleCustom = true;
                await saveBook(book, { keepAddedAt: true });
                if (state.book && state.book.id === id) {
                    state.book.title = newTitle;
                    $('readerBookTitle').textContent = newTitle;
                }
            }
            closeRenameSheet();
            await refreshShelf();
            toast(`已重命名为《${newTitle}》`);
        } catch (e) {
            console.warn('重命名失败', e);
            toast('重命名失败，书名没有改动');
        }
    }
    function openCoverPicker(id) {
        if (!state.shelf.some(m => m.id === id)) return;
        coverUploadBookId = id;
        $('coverFileInput').value = '';
        $('coverFileInput').click();
    }
    async function installBookCover(id, file) {
        if (!file || !state.db) return;
        const meta = state.shelf.find(m => m.id === id);
        if (!meta) return;
        const name = file.name || '封面图片';
        if (!String(file.type || '').startsWith('image/')) { toast('请选择一张图片作为封面（JPG / PNG / WebP 等）', 2600); return; }
        if (file.size > 20 * 1024 * 1024) { toast('封面图片太大了（上限 20 MB）', 2800); return; }
        const blob = file.slice(0, file.size, file.type);
        const url = URL.createObjectURL(blob);
        try {
            await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = resolve;
                img.onerror = () => reject(new Error('图片无法读取'));
                img.src = url;
            });
        } catch (e) { URL.revokeObjectURL(url); toast('这张图片无法读取，请换一张 JPG / PNG / WebP 图片'); return; }
        try {
            await assetPut({ id: 'cover:' + id, name, type: file.type, size: file.size, blob, updatedAt: Date.now() });
        } catch (e) {
            URL.revokeObjectURL(url);
            console.warn('封面上传失败', e);
            toast('封面保存失败，可能是本地存储空间不够');
            return;
        }
        if (!state.shelf.some(m => m.id === id)) { URL.revokeObjectURL(url); return; }
        if (state.bookCovers[id]) URL.revokeObjectURL(state.bookCovers[id]);
        state.bookCovers[id] = url;
        renderShelf();
        toast(`已换好《${meta.title || '这本书'}》的封面`, 2400);
    }
    async function clearBookCover(id) {
        if (!state.db) return;
        try { await assetDelete('cover:' + id); } catch (e) { console.warn('封面删除失败', e); toast('恢复默认封面失败'); return; }
        if (state.bookCovers[id]) URL.revokeObjectURL(state.bookCovers[id]);
        delete state.bookCovers[id];
        renderShelf();
        toast('已恢复默认封面');
    }
    function closeShelfMenus(exceptId = '') {
        document.querySelectorAll('.book-item-menu').forEach(menu => {
            if (exceptId && menu.dataset.menuFor === exceptId) return;
            menu.hidden = true;
        });
        document.querySelectorAll('.book-menu-btn').forEach(btn => {
            if (exceptId && btn.dataset.bookMenu === exceptId) return;
            btn.setAttribute('aria-expanded', 'false');
        });
    }
    function normalizeStatusFilterRules(raw) {
        const out = [], seen = new Set();
        if (!Array.isArray(raw)) return out;
        for (const item of raw) {
            let pattern = '', disabled = false;
            if (typeof item === 'string') pattern = item;
            else if (item && typeof item === 'object' && typeof item.pattern === 'string') { pattern = item.pattern; disabled = item.disabled === true; }
            else continue;
            pattern = pattern.trim();
            if (!pattern || pattern.startsWith('#') || seen.has(pattern)) continue;
            try { new RegExp(pattern, 'g'); } catch (e) { continue; }
            seen.add(pattern); out.push({ pattern, disabled });
            if (out.length >= 200) break;
        }
        return out;
    }
    function loadStatusFilterRules() {
        try { return normalizeStatusFilterRules(JSON.parse(kvGet(LS_STATUS_FILTERS) || '[]')); }
        catch (e) { return []; }
    }
    function saveStatusFilterRules(rules) {
        kvSet(LS_STATUS_FILTERS, JSON.stringify(normalizeStatusFilterRules(rules)), '正文过滤规则');
    }
    function getStatusFilterPatterns() {
        return loadStatusFilterRules().filter(r => !r.disabled).map(r => r.pattern);
    }
    function setFilterRuleError(message) {
        const el = $('filterError');
        if (!el) return;
        el.textContent = message || '';
        el.hidden = !message;
    }
    function syncFilterEditorUI() {
        const editing = filterEditingIndex >= 0;
        const label = $('filterComposeLabel');
        if (label) label.textContent = editing ? `编辑第 ${filterEditingIndex + 1} 条过滤规则` : '添加一条过滤规则';
        const save = $('filterSaveBtn');
        if (save) save.textContent = editing ? '保存修改' : '添加规则';
        const cancel = $('filterCancelBtn');
        if (cancel) cancel.textContent = editing ? '取消修改' : '取消';
        const hint = $('filterEditHint');
        if (hint) {
            hint.hidden = !editing;
            hint.textContent = editing ? `正在修改第 ${filterEditingIndex + 1} 条，保存后替换原规则，顺序不变。` : '';
        }
    }
    function resetFilterEditor() {
        filterEditingIndex = -1;
        const input = $('filterRegexInput');
        if (input) input.value = '';
        setFilterRuleError('');
        syncFilterEditorUI();
    }
    function startFilterRuleEdit(index) {
        const rules = loadStatusFilterRules();
        const rule = rules[index];
        if (!rule) return;
        filterEditingIndex = index;
        const input = $('filterRegexInput');
        if (input) {
            input.value = rule.pattern;
            setTimeout(() => { try { input.focus(); input.select(); } catch (e) { /* ignore */ } }, 60);
        }
        setFilterRuleError('');
        syncFilterEditorUI();
        renderFilterRulesList();
    }
    function renderFilterRulesList() {
        const list = $('filterRulesList');
        if (!list) return;
        const rules = loadStatusFilterRules();
        if (filterEditingIndex >= rules.length) filterEditingIndex = -1;
        const summary = $('filterRulesSummary');
        if (summary) summary.textContent = rules.length ? `已保存 ${rules.length} 条 · 启用 ${rules.filter(r => !r.disabled).length} 条` : '还没有正文过滤规则';
        const clear = $('filterClearBtn');
        if (clear) clear.disabled = !rules.length;
        syncFilterEditorUI();
        list.replaceChildren();
        if (!rules.length) {
            const empty = document.createElement('div');
            empty.className = 'rule-empty';
            empty.textContent = '还没有正文过滤规则。添加第一条以后，每条都能单独开关、编辑或删除。';
            list.appendChild(empty);
            return;
        }
        rules.forEach((rule, i) => {
            const row = document.createElement('div');
            row.className = 'filter-rule-row';
            if (rule.disabled) row.classList.add('is-off');
            if (filterEditingIndex === i) row.classList.add('is-editing');
            const meta = document.createElement('div');
            meta.className = 'filter-rule-meta';
            const no = document.createElement('span');
            no.className = 'filter-rule-no';
            no.textContent = `规则 ${String(i + 1).padStart(2, '0')}`;
            const toggle = document.createElement('label');
            toggle.className = 'filter-rule-toggle rule-switch';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !rule.disabled;
            cb.dataset.filterRuleEnabled = String(i);
            cb.setAttribute('aria-label', `启用过滤规则 ${i + 1}`);
            const ts = document.createElement('span');
            ts.textContent = '启用';
            toggle.append(cb, ts);
            meta.append(no, toggle);
            const pattern = document.createElement('div');
            pattern.className = 'filter-rule-pattern';
            pattern.textContent = rule.pattern;
            const actions = document.createElement('div');
            actions.className = 'filter-rule-actions';
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.className = 'rule-mini-btn filter-rule-edit-btn';
            edit.dataset.filterRuleEdit = String(i);
            edit.textContent = '编辑';
            edit.setAttribute('aria-label', `编辑过滤规则 ${i + 1}`);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'rule-mini-btn filter-rule-del-btn';
            del.dataset.filterRuleDelete = String(i);
            del.textContent = '删除';
            del.setAttribute('aria-label', `删除过滤规则 ${i + 1}`);
            actions.append(edit, del);
            row.append(meta, pattern, actions);
            list.appendChild(row);
        });
    }
    function openFilterSheet() {
        closeShelfMenus();
        resetFilterEditor();
        renderFilterRulesList();
        $('filterMask').hidden = false;
        $('filterSheet').hidden = false;
        setTimeout(() => { try { $('filterRegexInput').focus(); } catch (e) { /* ignore */ } }, 120);
    }
    function closeFilterSheet() {
        resetFilterEditor();
        $('filterMask').hidden = true;
        $('filterSheet').hidden = true;
    }
    function saveFilterSheet() {
        const pattern = String($('filterRegexInput').value || '').trim();
        if (!pattern) { setFilterRuleError('请输入一条过滤规则'); return false; }
        if (pattern.startsWith('#')) { setFilterRuleError('以 # 开头的内容会被当作注释，请输入一条正则过滤规则'); return false; }
        try { new RegExp(pattern, 'g'); }
        catch (e) { setFilterRuleError(`正则无效：${e.message}`); return false; }
        const rules = loadStatusFilterRules();
        const editing = filterEditingIndex >= 0 && filterEditingIndex < rules.length;
        if (rules.some((r, i) => (!editing || i !== filterEditingIndex) && r.pattern === pattern)) {
            setFilterRuleError('这条过滤规则已经存在');
            return false;
        }
        if (editing) rules[filterEditingIndex] = { ...rules[filterEditingIndex], pattern };
        else rules.push({ pattern, disabled: false });
        try { saveStatusFilterRules(rules); }
        catch (e) { toast('过滤规则保存失败'); return false; }
        resetFilterEditor();
        renderFilterRulesList();
        toast(editing ? '已修改过滤规则' : '已添加过滤规则', 1800);
        return true;
    }
    function loadChapterTitleRegex() {
        try {
            const raw = kvGet(LS_CHAPTER_TITLE_REGEX);
            state.chapterTitleRegex = raw === null ? DEFAULT_CHAPTER_TITLE_REGEX : (String(raw).trim() || DEFAULT_CHAPTER_TITLE_REGEX);
        } catch (e) { state.chapterTitleRegex = DEFAULT_CHAPTER_TITLE_REGEX; }
    }
    function saveChapterTitleRegex(value) {
        state.chapterTitleRegex = String(value || '').trim() || DEFAULT_CHAPTER_TITLE_REGEX;
        kvSet(LS_CHAPTER_TITLE_REGEX, state.chapterTitleRegex, '章节名提取正则');
    }
    function openChapterTitleRuleSheet() {
        closeProfileSheet();
        $('chapterTitleRegexInput').value = state.chapterTitleRegex || DEFAULT_CHAPTER_TITLE_REGEX;
        $('chapterTitleRuleError').hidden = true;
        $('chapterTitleRuleError').textContent = '';
        $('chapterTitleRuleMask').hidden = false;
        $('chapterTitleRuleSheet').hidden = false;
    }
    function closeChapterTitleRuleSheet() {
        $('chapterTitleRuleMask').hidden = true;
        $('chapterTitleRuleSheet').hidden = true;
        $('chapterTitleRuleError').hidden = true;
    }
    function saveChapterTitleRuleSheet() {
        const raw = String($('chapterTitleRegexInput').value || '').trim() || DEFAULT_CHAPTER_TITLE_REGEX;
        if (!parseChapterTitleRegex(raw)) {
            $('chapterTitleRuleError').textContent = '正则表达式无效，请检查括号、斜杠和 flags';
            $('chapterTitleRuleError').hidden = false;
            return false;
        }
        saveChapterTitleRegex(raw);
        closeChapterTitleRuleSheet();
        renderShelf();
        toast('已保存章节名提取正则', 2000);
        return true;
    }
    function normalizeCustomRenderRules(raw) {
        if (!Array.isArray(raw)) return [];
        const out = [];
        let total = 0;
        for (const r of raw) {
            if (!r || typeof r !== 'object' || typeof r.findRegex !== 'string' || !r.findRegex.trim() || typeof r.replaceString !== 'string') continue;
            const s = r.findRegex, m = /^\/([\s\S]*)\/([dgimsuvy]*)$/.exec(s);
            try { new RegExp(m ? m[1] : s, m ? m[2] : 'g'); } catch (e) { continue; }
            const placement = Array.isArray(r.placement) ? Array.from(new Set(r.placement.filter(v => v === 1 || v === 2))) : [];
            const rule = { scriptName: String(r.scriptName || '').slice(0, 80), findRegex: s.slice(0, 20000), replaceString: r.replaceString.slice(0, 200000), disabled: r.disabled === true, groupId: typeof r.groupId === 'string' ? r.groupId.slice(0, 64) : '' };
            if (placement.length) rule.placement = placement;
            total += rule.replaceString.length;
            if (total > 1000000) break;
            out.push(rule);
            if (out.length >= 100) break;
        }
        return out;
    }
    function loadRenderRuleGroups() {
        try {
            const raw = JSON.parse(kvGet(LS_RENDER_RULE_GROUPS) || '[]');
            return Array.isArray(raw) ? raw.filter(g => g && typeof g.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(g.id) && typeof g.name === 'string' && g.name.trim()).map(g => ({ id: g.id, name: g.name.trim().slice(0, 40) })).slice(0, 50) : [];
        } catch (e) { return []; }
    }
    function saveRenderRuleGroups() {
        kvSet(LS_RENDER_RULE_GROUPS, JSON.stringify(state.renderRuleGroups || []), '渲染规则分组');
    }
    function loadRenderRuleCollapsed() {
        try {
            const raw = JSON.parse(kvGet(LS_RENDER_RULE_COLLAPSED) || '[]');
            state.collapsedRenderRuleGroups = Array.isArray(raw) ? raw.filter(x => typeof x === 'string').slice(0, 100) : [];
        } catch (e) { state.collapsedRenderRuleGroups = []; }
    }
    function saveRenderRuleCollapsed() {
        kvSet(LS_RENDER_RULE_COLLAPSED, JSON.stringify(state.collapsedRenderRuleGroups || []), '渲染规则折叠状态');
    }
    function newRenderRuleGroupId() {
        return 'rg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }
    function uniqueRenderRuleGroupName(base) {
        let name = String(base || '导入规则').trim().slice(0, 36) || '导入规则';
        if (!state.renderRuleGroups.some(g => g.name === name)) return name;
        for (let n = 2; n < 100; n++) { const candidate = `${name} ${n}`; if (!state.renderRuleGroups.some(g => g.name === candidate)) return candidate; }
        return `${name} ${Date.now().toString(36)}`;
    }
    function getOrCreateRenderRuleGroup(name) {
        let g = state.renderRuleGroups.find(x => x.name === name);
        if (!g) { g = { id: newRenderRuleGroupId(), name }; state.renderRuleGroups.push(g); }
        return g;
    }
    function ensureRenderRuleGroups() {
        if (!Array.isArray(state.renderRuleGroups)) state.renderRuleGroups = [];
        const rules = Array.isArray(state.customRenderRules) ? state.customRenderRules : [];
        if (rules.length && !state.renderRuleGroups.length) state.renderRuleGroups.push({ id: newRenderRuleGroupId(), name: '原有规则' });
        let changed = false;
        for (const r of rules) {
            if (r.groupId && state.renderRuleGroups.some(g => g.id === r.groupId)) continue;
            if (!state.renderRuleGroups.length) state.renderRuleGroups.push({ id: newRenderRuleGroupId(), name: '原有规则' });
            r.groupId = state.renderRuleGroups[0].id; changed = true;
        }
        if (changed) saveCustomRenderRules();
    }
    function loadCustomRenderRules() {
        try { state.customRenderRules = normalizeCustomRenderRules(JSON.parse(kvGet(LS_CUSTOM_RENDER_RULES) || '[]')); }
        catch (e) { state.customRenderRules = []; }
        state.renderRuleGroups = loadRenderRuleGroups();
        ensureRenderRuleGroups();
    }
    function saveCustomRenderRules() {
        kvSet(LS_CUSTOM_RENDER_RULES, JSON.stringify(state.customRenderRules || []), '自定义渲染规则');
    }
    function getCustomRenderRules() {
        return Array.isArray(state.customRenderRules) ? state.customRenderRules : [];
    }
    function updateRenderRulesSummary() {
        const rules = getCustomRenderRules();
        const summary = $('renderRulesSummary');
        const tavernRules = Array.isArray(state.tavernRenderRules) ? state.tavernRenderRules.filter(r => r && r.disabled !== true) : [];
        if (summary) {
            const localText = rules.length ? `已保存 ${rules.length} 条本地规则（启用 ${rules.filter(r => !r.disabled).length} 条，按顺序执行）` : '还没有本地自定义规则';
            summary.textContent = localText + (tavernRules.length ? ` · 已自动采用酒馆正则 ${tavernRules.length} 条` : '');
        }
        if ($('renderRulesClearBtn')) $('renderRulesClearBtn').hidden = !rules.length;
        const list = $('renderRulesList');
        if (!list) return;
        list.replaceChildren();
        const appendRuleRow = (r, i) => {
            const row = document.createElement('div');
            row.className = 'render-rule-row' + (r.disabled ? ' is-off' : '');
            const no = document.createElement('span');
            no.className = 'render-rule-index';
            no.setAttribute('aria-hidden', 'true');
            no.textContent = String(i + 1).padStart(2, '0');
            const info = document.createElement('div');
            info.className = 'render-rule-info';
            const nm = document.createElement('div');
            nm.className = 'render-rule-name';
            nm.textContent = r.scriptName || '未命名';
            const f = document.createElement('div');
            f.className = 'render-rule-find';
            f.textContent = r.findRegex;
            info.append(nm, f);
            const actions = document.createElement('div');
            actions.className = 'render-rule-actions';
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.className = 'rule-mini-btn render-rule-edit-btn';
            edit.dataset.renderRuleEdit = String(i);
            edit.textContent = '编辑';
            edit.setAttribute('aria-label', `编辑渲染规则 ${r.scriptName || '未命名'}`);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'rule-mini-btn render-rule-del-btn';
            del.dataset.renderRuleDelete = String(i);
            del.textContent = '删除';
            del.setAttribute('aria-label', `删除渲染规则 ${r.scriptName || '未命名'}`);
            const toggle = document.createElement('label');
            toggle.className = 'render-rule-toggle rule-switch';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.dataset.renderRuleEnabled = String(i);
            cb.checked = !r.disabled;
            cb.setAttribute('aria-label', `启用规则 ${r.scriptName || '未命名'}`);
            const tspan = document.createElement('span');
            tspan.textContent = r.disabled ? '已停用' : '启用';
            toggle.append(cb, tspan);
            actions.append(toggle, edit, del);
            info.appendChild(actions);
            row.append(no, info);
            list.appendChild(row);
        };
        const groups = Array.isArray(state.renderRuleGroups) ? state.renderRuleGroups : [];
        const used = new Set();
        const collapsedSet = new Set(state.collapsedRenderRuleGroups || []);
        const appendGroup = (id, name, indices) => {
            const collapsed = collapsedSet.has(id);
            const title = document.createElement('button');
            title.type = 'button';
            title.className = 'render-rule-group-title render-rule-group-head';
            title.dataset.renderRuleGroupToggle = id;
            title.setAttribute('aria-expanded', String(!collapsed));
            title.textContent = `${collapsed ? '▸' : '▾'} ${name}（${indices.length} 条）`;
            list.appendChild(title);
            for (const i of indices) used.add(i);
            if (!collapsed) for (const i of indices) appendRuleRow(rules[i], i);
        };
        for (const g of groups) {
            const indices = rules.map((r, i) => i).filter(i => rules[i].groupId === g.id);
            if (!indices.length) continue;
            appendGroup(g.id, g.name, indices);
        }
        const rest = rules.map((r, i) => i).filter(i => !used.has(i));
        if (rest.length) {
            appendGroup('__ungrouped', '未分组', rest);
        }
    }
    function validRenderRuleRegex(source) {
        const s = String(source || '');
        if (!s.trim()) return false;
        const m = /^\/([\s\S]*)\/([dgimsuvy]*)$/.exec(s);
        try { new RegExp(m ? m[1] : s, m ? m[2] : 'g'); return true; } catch (e) { return false; }
    }
    function populateRenderRuleGroupSelect(selectedId = '') {
        const select = $('renderRuleGroupSelect');
        if (!select) return;
        select.replaceChildren();
        const groups = Array.isArray(state.renderRuleGroups) ? state.renderRuleGroups : [];
        for (const g of groups) {
            const opt = document.createElement('option');
            opt.value = g.id; opt.textContent = g.name;
            select.appendChild(opt);
        }
        const newOpt = document.createElement('option');
        newOpt.value = '__new__'; newOpt.textContent = '＋新建分组…';
        select.appendChild(newOpt);
        const target = selectedId && groups.some(g => g.id === selectedId) ? selectedId : (groups.find(g => g.name === '手动规则')?.id || '__new__');
        select.value = target;
        const newInput = $('renderRuleNewGroupInput');
        newInput.value = target === '__new__' ? '手动规则' : '';
        newInput.hidden = target !== '__new__';
    }
    function resetRenderRuleTest() {
        const input = $('renderRuleTestInput'), status = $('renderRuleTestStatus'), result = $('renderRuleTestResult');
        if (input) input.value = '';
        if (status) { status.hidden = true; status.textContent = ''; }
        if (result) { result.hidden = true; result.replaceChildren(); }
    }
    function runRenderRuleTest() {
        const sample = String($('renderRuleTestInput').value || '');
        const status = $('renderRuleTestStatus'), result = $('renderRuleTestResult');
        status.hidden = false; result.hidden = true; result.replaceChildren();
        if (!sample.trim()) { status.textContent = '先粘贴一段测试文本'; return false; }
        const find = String($('renderRuleFindInput').value || '').trim();
        if (!validRenderRuleRegex(find)) { status.textContent = 'findRegex 为空或不合法'; return false; }
        const out = window.SrBookChatImport.applyCustomRenderRules(sample, [{ findRegex: find, replaceString: String($('renderRuleReplaceInput').value || ''), disabled: false }]);
        if (!out.changed) { status.textContent = '没有匹配到内容（规则没有改动文本）'; return false; }
        status.textContent = '测试通过：下面是按阅读时同一套规则生成的预览';
        const wrap = document.createElement('div');
        wrap.className = 'custom-html-block';
        wrap.innerHTML = sanitizeCustomHtml(out.text);
        result.replaceChildren(wrap);
        result.hidden = false;
        return true;
    }
    function openRenderRuleEditor(index = -1) {
        const rules = getCustomRenderRules();
        renderRuleEditIndex = index >= 0 && index < rules.length ? index : -1;
        const r = renderRuleEditIndex >= 0 ? rules[renderRuleEditIndex] : null;
        $('renderRuleEditTitle').textContent = r ? '编辑正则' : '新增正则';
        $('renderRuleNameInput').value = r ? (r.scriptName || '') : '';
        $('renderRuleFindInput').value = r ? r.findRegex : '';
        $('renderRuleReplaceInput').value = r ? r.replaceString : '';
        $('renderRuleEnabledInput').checked = r ? !r.disabled : true;
        populateRenderRuleGroupSelect(r ? r.groupId : '');
        resetRenderRuleTest();
        $('renderRuleDeleteBtn').hidden = !r;
        $('renderRuleEditError').hidden = true;
        $('renderRuleEditError').textContent = '';
        $('renderRuleEditMask').hidden = false;
        $('renderRuleEditSheet').hidden = false;
        setTimeout(() => { try { $('renderRuleNameInput').focus(); } catch (e) { /* ignore */ } }, 100);
    }
    function closeRenderRuleEditor() {
        $('renderRuleEditMask').hidden = true;
        $('renderRuleEditSheet').hidden = true;
        $('renderRuleEditError').hidden = true;
        renderRuleEditIndex = -1;
    }
    function saveRenderRuleEditor() {
        const name = String($('renderRuleNameInput').value || '').trim().slice(0, 80) || '自定义规则';
        const find = String($('renderRuleFindInput').value || '').trim();
        const replace = String($('renderRuleReplaceInput').value || '');
        if (!validRenderRuleRegex(find)) {
            $('renderRuleEditError').textContent = 'findRegex 为空或不是合法的正则表达式';
            $('renderRuleEditError').hidden = false;
            return false;
        }
        const rules = getCustomRenderRules().slice();
        const oldRule = renderRuleEditIndex >= 0 && renderRuleEditIndex < rules.length ? rules[renderRuleEditIndex] : null;
        const selectedGroup = $('renderRuleGroupSelect').value;
        let groupId = selectedGroup;
        if (!selectedGroup || selectedGroup === '__new__') {
            const newName = String($('renderRuleNewGroupInput').value || '').trim().slice(0, 40) || '手动规则';
            groupId = getOrCreateRenderRuleGroup(newName).id;
        } else if (!state.renderRuleGroups.some(g => g.id === groupId)) {
            groupId = getOrCreateRenderRuleGroup('手动规则').id;
        }
        const rule = { scriptName: name, findRegex: find.slice(0, 20000), replaceString: replace.slice(0, 200000), disabled: !$('renderRuleEnabledInput').checked, groupId };
        if (renderRuleEditIndex >= 0 && renderRuleEditIndex < rules.length) rules[renderRuleEditIndex] = rule; else rules.push(rule);
        state.customRenderRules = normalizeCustomRenderRules(rules);
        saveCustomRenderRules();
        saveRenderRuleGroups();
        updateRenderRulesSummary();
        closeRenderRuleEditor();
        toast(`已保存正则「${name}」；开关规则即时生效`, 2400);
        return true;
    }
    function deleteRenderRule(index) {
        const rules = getCustomRenderRules().slice();
        if (index < 0 || index >= rules.length) return;
        const name = rules[index].scriptName || '未命名';
        rules.splice(index, 1);
        state.customRenderRules = normalizeCustomRenderRules(rules);
        saveCustomRenderRules();
        updateRenderRulesSummary();
        if (!$('renderRuleEditSheet').hidden) closeRenderRuleEditor();
        toast(`已删除正则「${name}」`, 1800);
    }
    function openRenderRulesSheet() {
        closeProfileSheet();
        updateRenderRulesSummary();
        $('renderRulesMask').hidden = false;
        $('renderRulesSheet').hidden = false;
    }
    function closeRenderRulesSheet() {
        $('renderRulesMask').hidden = true;
        $('renderRulesSheet').hidden = true;
    }
    async function importRenderRulesFile(file) {
        if (!file) return;
        try {
            const raw = JSON.parse(await readFileText(file));
            const rules = normalizeCustomRenderRules(Array.isArray(raw) ? raw : (raw && Array.isArray(raw.rules) ? raw.rules : []));
            if (!rules.length) throw new Error('没有可用的 findRegex/replaceString 规则');
            const groupName = String(file.name || '导入规则').replace(/\.[^.]+$/, '').trim().slice(0, 36) || '导入规则';
            const gid = newRenderRuleGroupId();
            state.renderRuleGroups = [{ id: gid, name: groupName }];
            rules.forEach(r => { r.groupId = gid; });
            state.customRenderRules = rules;
            saveCustomRenderRules();
            saveRenderRuleGroups();
            updateRenderRulesSummary();
            toast(`已导入 ${rules.length} 条自定义渲染规则到分组「${groupName}」；开关规则即时生效`, 2600);
        } catch (e) {
            console.warn('自定义渲染规则导入失败', e);
            toast(`规则 JSON 无法导入：${e.message || '格式不对'}`, 3000);
        }
    }
    function clearCustomRenderRules() {
        state.customRenderRules = [];
        state.renderRuleGroups = [];
        state.collapsedRenderRuleGroups = [];
        saveCustomRenderRules();
        saveRenderRuleGroups();
        saveRenderRuleCollapsed();
        updateRenderRulesSummary();
        toast('已清空自定义渲染规则', 1800);
    }
    async function refreshShelf() {
        try {
            state.shelf = await shelfAll();
            sortShelfMetas();
            await syncShelfCovers();
            renderShelf();
        } catch (e) {
            console.error(e);
            toast('读取书架失败');
        }
    }
    function bindShelf() {
        const toggleManage = () => {
            state.manageMode = !state.manageMode;
            state.manageSelected.clear();
            if (state.manageMode) {
                state.shelfQuery = '';
                if ($('shelfSearchPanel')) $('shelfSearchPanel').hidden = true;
                if ($('shelfSearchInput')) $('shelfSearchInput').value = '';
            }
            const batchBtn = $('batchDeleteBtn');
            if (batchBtn) { delete batchBtn.dataset.confirm; batchBtn.textContent = '删除所选'; }
            closeShelfMenu();
            closeShelfMenus();
            renderShelf();
        };
        $('shelfMenuManageBtn').addEventListener('click', toggleManage);
        $('shelfMenuBtn').addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            if ($('shelfMenu').hidden) openShelfMenu(); else closeShelfMenu();
        });
        $('shelfSearchBtn').addEventListener('click', openShelfSearch);
        $('shelfSearchClose').addEventListener('click', closeShelfSearch);
        $('continueReading')?.addEventListener('click', () => {
            const id = $('continueReading')?.dataset.bookId;
            if (id) openBook(id);
        });
        $('shelfSearchInput').addEventListener('input', e => {
            state.shelfQuery = e.target.value || '';
            renderShelf();
        });
        $('shelfMenuSortBtn').addEventListener('click', openSortSheet);
        $('shelfMenuNewGroupBtn').addEventListener('click', () => { closeShelfMenu(); openGroupSheet(); });
        $('sortClose').addEventListener('click', closeSortSheet);
        $('sortMask').addEventListener('click', closeSortSheet);
        $('sortOptions').addEventListener('click', e => {
            const btn = e.target.closest?.('.sort-option');
            if (btn && btn.dataset.sort) applyShelfSort(btn.dataset.sort);
        });
        $('groupTabs').addEventListener('click', e => {
            const btn = e.target.closest?.('.group-tab');
            if (!btn || !btn.dataset.groupFilter) return;
            state.shelfGroupFilter = btn.dataset.groupFilter;
            renderShelf();
        });
        $('batchGroupBtn').addEventListener('click', openGroupSheet);
        $('groupClose').addEventListener('click', closeGroupSheet);
        $('groupMask').addEventListener('click', closeGroupSheet);
        $('groupCancelBtn').addEventListener('click', closeGroupSheet);
        $('groupNameSaveBtn').addEventListener('click', () => { void saveGroupNameAction(); });
        $('groupNameInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); void saveGroupNameAction(); }
        });
        $('groupUngroupBtn').addEventListener('click', () => { void assignSelectedToGroup(''); });
        $('groupList').addEventListener('click', e => {
            const rename = e.target.closest?.('[data-group-rename]');
            if (rename) {
                const g = state.groups.find(x => x.id === rename.dataset.groupRename);
                if (!g) return;
                groupEditingId = g.id;
                $('groupNameInput').value = g.name;
                renderGroupSheet();
                $('groupNameInput').focus();
                $('groupNameInput').select();
                return;
            }
            const del = e.target.closest?.('[data-group-delete]');
            if (del) { void deleteGroup(del.dataset.groupDelete); return; }
            const choose = e.target.closest?.('.group-choose-btn');
            if (choose && choose.dataset.groupId) { void assignSelectedToGroup(choose.dataset.groupId); }
        });
        $('profileBtn').addEventListener('click', openProfileSheet);
        $('profileClose').addEventListener('click', closeProfileSheet);
        $('profileMask').addEventListener('click', closeProfileSheet);
        $('profileCancelBtn').addEventListener('click', closeProfileSheet);
        $('profileSaveBtn').addEventListener('click', saveProfileSheet);
        $('profileNameInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); saveProfileSheet(); }
        });
        $('profileAvatarChooseBtn').addEventListener('click', () => $('profileAvatarFile').click());
        $('profileAvatarFile').addEventListener('change', async e => {
            const file = (e.target.files || [])[0] || null;
            e.target.value = '';
            if (file) await installProfileAvatar(file);
        });
        $('profileAvatarRemoveBtn').addEventListener('click', () => { void removeProfileAvatar(); });
        $('batchDeleteBtn').addEventListener('click', async () => {
            const btn = $('batchDeleteBtn');
            if (!state.manageMode || !state.manageSelected.size) return;
            if (btn.dataset.confirm !== '1') {
                btn.dataset.confirm = '1';
                btn.textContent = `确认删除 ${state.manageSelected.size} 本？`;
                return;
            }
            const ids = Array.from(state.manageSelected);
            btn.disabled = true;
            for (const id of ids) await removeBook(id);
            state.shelf = state.shelf.filter(m => !ids.includes(m.id));
            state.manageSelected.clear();
            state.manageMode = false;
            delete btn.dataset.confirm;
            renderShelf();
            toast(`已移除 ${ids.length} 本书`);
        });
        $('bookGrid').addEventListener('click', async e => {
            const menuBtn = e.target.closest('.book-menu-btn');
            if (menuBtn) {
                e.stopPropagation();
                const id = menuBtn.dataset.bookMenu;
                const card = menuBtn.closest('.book-card');
                const menu = card && card.querySelector('.book-item-menu');
                if (!menu) return;
                const willOpen = menu.hidden;
                closeShelfMenus(id);
                menu.hidden = !willOpen;
                menuBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
                return;
            }
            const actionBtn = e.target.closest('[data-book-action]');
            if (actionBtn) {
                e.stopPropagation();
                const id = actionBtn.dataset.id;
                const action = actionBtn.dataset.bookAction;
                if (action === 'cover') { closeShelfMenus(); openCoverPicker(id); return; }
                if (action === 'cover-clear') { closeShelfMenus(); await clearBookCover(id); return; }
                if (action === 'rename') { closeShelfMenus(); openRenameSheet(id); return; }
                if (action === 'group') { closeShelfMenus(); openGroupSheetFor([id]); return; }
                if (action === 'export') { closeShelfMenus(); await exportSingleBook(id); return; }
                if (action !== 'delete') return;
                if (actionBtn.dataset.confirm === '1') {
                    const meta = state.shelf.find(m => m.id === id);
                    closeShelfMenus();
                    await removeBook(id);
                    state.shelf = state.shelf.filter(m => m.id !== id);
                    delete state.bookCovers[id];
                    if (!state.shelf.length) state.manageMode = false;
                    renderShelf();
                    toast(`已移除《${meta?.title || '这本书'}》`);
                } else {
                    document.querySelectorAll('.book-menu-item.confirming').forEach(b => { b.classList.remove('confirming'); b.textContent = '删除'; delete b.dataset.confirm; });
                    actionBtn.dataset.confirm = '1';
                    actionBtn.classList.add('confirming');
                    actionBtn.textContent = '确认删除？';
                    setTimeout(() => {
                        if (actionBtn.isConnected && actionBtn.dataset.confirm === '1') {
                            actionBtn.classList.remove('confirming');
                            actionBtn.textContent = '删除';
                            delete actionBtn.dataset.confirm;
                        }
                    }, 2600);
                }
                return;
            }
            if (e.target.closest('.book-item-menu')) return;
            closeShelfMenus();
            const card = e.target.closest('.book-card');
            if (!card) return;
            if (state.manageMode) {
                const id = card.dataset.id;
                if (state.manageSelected.has(id)) state.manageSelected.delete(id); else state.manageSelected.add(id);
                const batchBtn = $('batchDeleteBtn');
                if (batchBtn) { delete batchBtn.dataset.confirm; batchBtn.textContent = '删除所选'; }
                renderShelf();
                return;
            }
            openBook(card.dataset.id);
        });
        $('bookGrid').addEventListener('keydown', e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const card = e.target.closest?.('.book-card');
            if (!card) return;
            e.preventDefault();
            if (state.manageMode) {
                const id = card.dataset.id;
                if (state.manageSelected.has(id)) state.manageSelected.delete(id); else state.manageSelected.add(id);
                renderShelf();
                return;
            }
            openBook(card.dataset.id);
        });
        document.addEventListener('click', e => {
            if (!e.target.closest?.('.book-item-menu, .book-menu-btn')) closeShelfMenus();
            if (!e.target.closest?.('#shelfMenu, #shelfMenuBtn')) closeShelfMenu();
        });
        $('coverFileInput').addEventListener('change', async e => {
            const file = (e.target.files || [])[0] || null;
            const id = coverUploadBookId;
            e.target.value = '';
            coverUploadBookId = '';
            if (file && id) await installBookCover(id, file);
        });
        $('renameClose').addEventListener('click', closeRenameSheet);
        $('renameCancel').addEventListener('click', closeRenameSheet);
        $('renameMask').addEventListener('click', closeRenameSheet);
        $('renameSave').addEventListener('click', () => { void saveRenameSheet(); });
        $('renameInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); void saveRenameSheet(); }
        });
        $('profileFilterBtn').addEventListener('click', () => { closeProfileSheet(); openFilterSheet(); });
        $('profileChapterTitleRuleBtn').addEventListener('click', openChapterTitleRuleSheet);
        $('chapterTitleRuleClose').addEventListener('click', closeChapterTitleRuleSheet);
        $('chapterTitleRuleCancelBtn').addEventListener('click', closeChapterTitleRuleSheet);
        $('chapterTitleRuleMask').addEventListener('click', closeChapterTitleRuleSheet);
        $('chapterTitleRuleSaveBtn').addEventListener('click', saveChapterTitleRuleSheet);
        $('chapterTitleRuleResetBtn').addEventListener('click', () => {
            $('chapterTitleRegexInput').value = DEFAULT_CHAPTER_TITLE_REGEX;
            $('chapterTitleRuleError').hidden = true;
        });
        $('chapterTitleRegexInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); saveChapterTitleRuleSheet(); }
        });
        $('renderRulesClose').addEventListener('click', closeRenderRulesSheet);
        $('renderRulesDoneBtn').addEventListener('click', closeRenderRulesSheet);
        $('renderRulesMask').addEventListener('click', closeRenderRulesSheet);
        $('renderRulesImportBtn').addEventListener('click', () => $('renderRulesFileInput').click());
        $('renderRulesFileInput').addEventListener('change', async e => {
            const file = (e.target.files || [])[0] || null;
            e.target.value = '';
            if (file) await importRenderRulesFile(file);
        });
        $('renderRulesClearBtn').addEventListener('click', clearCustomRenderRules);
        $('renderRulesAddBtn').addEventListener('click', () => openRenderRuleEditor(-1));
        $('renderRulesList').addEventListener('click', e => {
            const groupToggle = e.target.closest?.('[data-render-rule-group-toggle]');
            if (groupToggle) {
                const id = groupToggle.dataset.renderRuleGroupToggle;
                const set = new Set(state.collapsedRenderRuleGroups || []);
                if (set.has(id)) set.delete(id); else set.add(id);
                state.collapsedRenderRuleGroups = Array.from(set);
                saveRenderRuleCollapsed();
                updateRenderRulesSummary();
                return;
            }
            const edit = e.target.closest?.('[data-render-rule-edit]');
            if (edit) { openRenderRuleEditor(Number(edit.dataset.renderRuleEdit)); return; }
            const del = e.target.closest?.('[data-render-rule-delete]');
            if (del) deleteRenderRule(Number(del.dataset.renderRuleDelete));
        });
        $('renderRulesList').addEventListener('change', e => {
            const cb = e.target.closest?.('[data-render-rule-enabled]');
            if (!cb) return;
            const idx = Number(cb.dataset.renderRuleEnabled);
            const rules = getCustomRenderRules().slice();
            if (!rules[idx]) return;
            rules[idx] = { ...rules[idx], disabled: !cb.checked };
            state.customRenderRules = normalizeCustomRenderRules(rules);
            saveCustomRenderRules();
            updateRenderRulesSummary();
            toast(`已${cb.checked ? '启用' : '停用'}正则「${rules[idx].scriptName || '未命名'}」`, 1700);
        });
        $('renderRuleEditClose').addEventListener('click', closeRenderRuleEditor);
        $('renderRuleCancelBtn').addEventListener('click', closeRenderRuleEditor);
        $('renderRuleEditMask').addEventListener('click', closeRenderRuleEditor);
        $('renderRuleSaveBtn').addEventListener('click', saveRenderRuleEditor);
        $('renderRuleTestBtn').addEventListener('click', runRenderRuleTest);
        $('renderRuleGroupSelect').addEventListener('change', () => {
            const isNew = $('renderRuleGroupSelect').value === '__new__';
            $('renderRuleNewGroupInput').hidden = !isNew;
            if (isNew && !$('renderRuleNewGroupInput').value.trim()) $('renderRuleNewGroupInput').value = '手动规则';
        });
        $('renderRuleDeleteBtn').addEventListener('click', () => deleteRenderRule(renderRuleEditIndex));
        $('filterClose').addEventListener('click', closeFilterSheet);
        $('filterMask').addEventListener('click', closeFilterSheet);
        $('filterCancelBtn').addEventListener('click', () => {
            if (filterEditingIndex >= 0) { resetFilterEditor(); renderFilterRulesList(); }
            else closeFilterSheet();
        });
        $('filterSaveBtn').addEventListener('click', saveFilterSheet);
        $('filterRegexInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); saveFilterSheet(); }
        });
        $('filterClearBtn').addEventListener('click', () => {
            if (!loadStatusFilterRules().length) return;
            try { saveStatusFilterRules([]); } catch (e) { toast('过滤规则保存失败'); return; }
            resetFilterEditor();
            renderFilterRulesList();
            toast('已清空全部过滤规则', 1800);
        });
        $('filterRulesList').addEventListener('change', e => {
            const cb = e.target.closest?.('[data-filter-rule-enabled]');
            if (!cb) return;
            const rules = loadStatusFilterRules();
            const idx = Number(cb.dataset.filterRuleEnabled);
            if (!rules[idx]) return;
            rules[idx].disabled = !cb.checked;
            try { saveStatusFilterRules(rules); } catch (e) { toast('过滤规则保存失败'); return; }
            renderFilterRulesList();
            toast(`已${cb.checked ? '启用' : '停用'}过滤规则`, 1600);
        });
        $('filterRulesList').addEventListener('click', e => {
            const edit = e.target.closest?.('[data-filter-rule-edit]');
            if (edit) { startFilterRuleEdit(Number(edit.dataset.filterRuleEdit)); return; }
            const del = e.target.closest?.('[data-filter-rule-delete]');
            if (!del) return;
            const rules = loadStatusFilterRules();
            const idx = Number(del.dataset.filterRuleDelete);
            if (!rules[idx]) return;
            rules.splice(idx, 1);
            try { saveStatusFilterRules(rules); } catch (e) { toast('过滤规则保存失败'); return; }
            if (filterEditingIndex === idx) resetFilterEditor();
            else if (filterEditingIndex > idx) filterEditingIndex--;
            renderFilterRulesList();
            toast('已删除过滤规则', 1600);
        });
    }

    /* ───────────────────────── 书格式 ───────────────────────── */
    const BLOCK_TYPES = ['p', 'h', 'q', 'u', 'code', 'hr', 'card', 'html'];
    // ── 检查更新 ────────────────────────────────────────────────
    const UPDATE_API_LATEST = 'https://api.github.com/repos/lliysp/chisu/releases/latest';
    const UPDATE_PAGE_LATEST = 'https://github.com/lliysp/chisu/releases/latest';
    let updateCheckBusy = false;

    function updateVersionParts(value) {
        const match = /^v?(\d+(?:\.\d+){0,3})/i.exec(String(value || '').trim());
        return match ? match[1].split('.').map(Number) : null;
    }

    function compareUpdateVersions(a, b) {
        const left = updateVersionParts(a);
        const right = updateVersionParts(b);
        if (!left || !right) return 0;
        for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
            const diff = (left[i] || 0) - (right[i] || 0);
            if (diff) return diff;
        }
        return 0;
    }

    function openUpdateRelease(url) {
        const target = /^https:\/\/github\.com\/lliysp\/chisu\/releases(?:\/|$)/.test(String(url || ''))
            ? String(url)
            : UPDATE_PAGE_LATEST;
        if (window.SrBookNative && typeof window.SrBookNative.openUrl === 'function') {
            window.SrBookNative.openUrl(target);
        } else {
            window.open(target, '_blank', 'noopener');
        }
    }

    function setUpdating(busy) {
        updateCheckBusy = busy;
        for (const id of ['profileUpdateBtn', 'shelfMenuUpdateBtn']) {
            const btn = $(id);
            if (!btn) continue;
            btn.disabled = busy;
            btn.setAttribute('aria-busy', busy ? 'true' : 'false');
        }
    }

    async function checkForUpdates() {
        if (updateCheckBusy) return;
        const current = String(APP_VERSION || '').trim().replace(/^v/i, '');
        if (!updateVersionParts(current)) {
            toast('当前版本未知，暂时不能检查更新', 2600);
            return;
        }
        setUpdating(true);
        toast('正在检查更新…', 1500);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
            const response = await fetch(UPDATE_API_LATEST, {
                headers: { Accept: 'application/vnd.github+json' },
                cache: 'no-store',
                signal: controller.signal,
            });
            if (!response.ok) throw new Error('GitHub API ' + response.status);
            const release = await response.json();
            const tag = String(release.tag_name || release.name || '').trim();
            if (!updateVersionParts(tag)) throw new Error('无法识别最新版本号');
            if (compareUpdateVersions(tag, current) > 0) {
                toast(`发现新版本 ${tag}，正在打开发布页…`, 2800);
                openUpdateRelease(release.html_url || UPDATE_PAGE_LATEST);
            } else {
                toast(`已是最新版本 v${current}`, 2200);
            }
        } catch (err) {
            console.warn('检查更新失败', err);
            toast(err && err.name === 'AbortError' ? '检查更新超时，请稍后再试' : '检查更新失败，请检查网络后再试', 3200);
        } finally {
            clearTimeout(timer);
            setUpdating(false);
        }
    }

    function initUpdateCheck() {
        const version = String(APP_VERSION || '').trim().replace(/^v/i, '');
        const meta = $('profileUpdateVersion');
        if (meta && version) meta.textContent = 'v' + version;
        $('profileUpdateBtn')?.addEventListener('click', () => { void checkForUpdates(); });
        $('shelfMenuUpdateBtn')?.addEventListener('click', () => {
            closeShelfMenu();
            void checkForUpdates();
        });
    }

    initUpdateCheck();
    /* ───────────────────────── 备份 / 恢复 / 导出（v1.1） ───────────────────────── */
    function bytesToBase64(bytes) {
        const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        let binary = '';
        const step = 0x8000;
        for (let i = 0; i < u8.length; i += step) {
            binary += String.fromCharCode.apply(null, u8.subarray(i, i + step));
        }
        return btoa(binary);
    }
    function arrayBufferToBase64(buffer) {
        return bytesToBase64(new Uint8Array(buffer));
    }
    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => { const s = String(fr.result || ''); const i = s.indexOf(','); resolve(i >= 0 ? s.slice(i + 1) : ''); };
            fr.onerror = () => reject(fr.error || new Error('读取素材失败'));
            fr.readAsDataURL(blob);
        });
    }
    function base64ToBlob(base64, type = '') {
        const binary = atob(String(base64 || ''));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return new Blob([bytes], { type: type || 'application/octet-stream' });
    }
    function formatBytes(n) {
        const v = Number(n) || 0;
        if (v < 1024) return Math.round(v) + ' B';
        if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
        if (v < 1024 * 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + ' MB';
        return (v / 1024 / 1024 / 1024).toFixed(2) + ' GB';
    }
    function formatLocalDateTime(ms) {
        const d = new Date(Number(ms) || Date.now());
        const p = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }
    function safeFileName(name) {
        return String(name || '尺素').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60) || '尺素';
    }
    function nextFrame() {
        return new Promise(resolve => {
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
            else setTimeout(resolve, 0);
        });
    }

    async function buildBackupObject(includeAssets = true) {
        const books = await reqP(state.db.transaction('books', 'readonly').objectStore('books').getAll());
        const shelf = await shelfAll();
        const progress = {};
        const bookmarks = {};
        for (const meta of shelf) {
            try {
                const p = kvGet(LS_PROGRESS + meta.id);
                if (p) progress[meta.id] = JSON.parse(p);
            } catch (e) { /* 单条进度损坏就不带它 */ }
            try {
                const b = kvGet(LS_BOOKMARKS + meta.id);
                if (b) { const arr = JSON.parse(b); if (Array.isArray(arr)) bookmarks[meta.id] = arr; }
            } catch (e) { /* ignore */ }
        }
        const data = {
            books,
            shelf,
            progress,
            bookmarks,
            settings: state.settings,
            profileName: state.profile.name || '',
            groups: state.groups || [],
            shelfSort: state.shelfSort || 'recent',
            statusFilters: normalizeStatusFilterRules(loadStatusFilterRules()),
            // koi 只用酒馆 Regex 的显示规则；导出时把它们写进尺素通用的渲染规则字段，
            // 这样把 koi 备份拿到 APK 里恢复后，社交卡片等显示规则也能继续用。
            customRenderRules: getEnabledCustomRenderRules(),
            renderRuleGroups: [],
            renderRuleCollapsed: [],
            chapterTitleRegex: state.chapterTitleRegex || DEFAULT_CHAPTER_TITLE_REGEX,
            seeded: kvGet(LS_SEEDED) || '',
            assets: [],
        };
        if (includeAssets) {
            const ids = ['customFont', 'customBackground', 'profileAvatar', ...shelf.map(m => 'cover:' + m.id)];
            for (const id of ids) {
                let rec = null;
                try { rec = await assetGet(id); } catch (e) { rec = null; }
                if (!rec) continue;
                try {
                    if (id === 'customFont' && rec.bytes) {
                        data.assets.push({ id, name: rec.name || '自定义字体', type: 'font', size: rec.size || 0, updatedAt: rec.updatedAt || 0, encoding: 'base64', data: arrayBufferToBase64(rec.bytes) });
                    } else if (rec.blob instanceof Blob) {
                        data.assets.push({ id, name: rec.name || '自定义素材', type: rec.type || rec.blob.type || 'application/octet-stream', size: rec.size || rec.blob.size || 0, updatedAt: rec.updatedAt || 0, encoding: 'base64', data: await blobToBase64(rec.blob) });
                    }
                } catch (e) { console.warn('备份素材失败', id, e); }
            }
        }
        return { format: 'srbook-backup', version: 1, app: '尺素', createdAt: new Date().toISOString(), includesAssets: Boolean(includeAssets), data };
    }
    function summarizeBackupObject(obj) {
        if (!obj || typeof obj !== 'object' || obj.format !== 'srbook-backup') throw new Error('这不是尺素的备份文件');
        if (Number(obj.version) > 1) throw new Error('备份来自更新版本的尺素，请先升级应用再恢复');
        const data = obj.data;
        if (!data || !Array.isArray(data.books)) throw new Error('备份文件缺少书籍数据');
        const annotations = data.books.reduce((n, b) => n + (b && Array.isArray(b.annotations) ? b.annotations.length : 0), 0);
        const bookmarks = Object.values(data.bookmarks || {}).reduce((n, arr) => n + (Array.isArray(arr) ? arr.length : 0), 0);
        return {
            books: data.books.length,
            annotations,
            bookmarks,
            rules: Array.isArray(data.customRenderRules) ? data.customRenderRules.length : 0,
            filters: Array.isArray(data.statusFilters) ? data.statusFilters.length : 0,
            groups: Array.isArray(data.groups) ? data.groups.length : 0,
            assets: Array.isArray(data.assets) ? data.assets.length : 0,
            includesAssets: obj.includesAssets === true,
            createdAt: obj.createdAt || '',
            hasSettings: Boolean(data.settings && typeof data.settings === 'object'),
        };
    }
    function backupSummaryText(sum) {
        const when = sum.createdAt ? formatLocalDateTime(Date.parse(sum.createdAt) || Date.now()) : '未知时间';
        return [
            `备份时间：${when} · 包含素材：${sum.includesAssets ? '是' : '否'}`,
            `书籍 ${sum.books} 本 · 划线/备注 ${sum.annotations} 条 · 书签 ${sum.bookmarks} 个`,
            `渲染规则 ${sum.rules} 条 · 过滤规则 ${sum.filters} 条 · 分组 ${sum.groups} 个 · 设置：${sum.hasSettings ? '有' : '无'} · 素材 ${sum.assets} 个`,
        ].join('\n');
    }
    function safeStoredJsonParse(raw) {
        try { return JSON.parse(raw || 'null'); } catch (e) { return null; }
    }
    async function restoreBackupPayload(obj, { reload = true } = {}) {
        const summary = summarizeBackupObject(obj);
        const data = obj.data;
        const shelfMeta = new Map((Array.isArray(data.shelf) ? data.shelf : []).filter(m => m && typeof m.id === 'string').map(m => [m.id, m]));
        let restoredBooks = 0;
        let skippedBooks = 0;
        for (const rawBook of data.books) {
            if (!rawBook || typeof rawBook.id !== 'string' || !/^[A-Za-z0-9_-]{1,96}$/.test(rawBook.id)) { skippedBooks++; continue; }
            try {
                const norm = normalizeBook(rawBook, rawBook.title || '未命名');
                norm.id = rawBook.id;
                if (rawBook.titleCustom === true) norm.titleCustom = true;
                const meta = shelfMeta.get(rawBook.id) || {};
                await saveBook(norm, { keepAddedAt: false, addedAt: Number(meta.addedAt) || 0 });
                restoredBooks++;
            } catch (err) {
                console.warn('恢复书籍失败', rawBook.id, err);
                skippedBooks++;
            }
        }
        const knownIds = new Set(data.books.map(b => b && b.id));
        for (const [id, p] of Object.entries(data.progress || {})) {
            if (!knownIds.has(id) || !p || typeof p !== 'object') continue;
            await kvSet(LS_PROGRESS + id, JSON.stringify(p), '恢复阅读进度');
        }
        for (const [id, arr] of Object.entries(data.bookmarks || {})) {
            if (!knownIds.has(id) || !Array.isArray(arr)) continue;
            await kvSet(LS_BOOKMARKS + id, JSON.stringify(arr), '恢复书签');
        }
        if (data.settings && typeof data.settings === 'object') await kvSet(LS_SETTINGS, JSON.stringify(data.settings), '恢复设置');
        if (typeof data.profileName === 'string') await kvSet(LS_PROFILE, JSON.stringify({ name: data.profileName.slice(0, 24) }), '恢复设置中心');
        if (Array.isArray(data.groups)) await kvSet(LS_GROUPS, JSON.stringify(data.groups), '恢复分组');
        if (typeof data.shelfSort === 'string') await kvSet(LS_SHELF_SORT, data.shelfSort, '恢复书架排序');
        if (Array.isArray(data.statusFilters)) await kvSet(LS_STATUS_FILTERS, JSON.stringify(normalizeStatusFilterRules(data.statusFilters)), '恢复过滤规则');
        if (Array.isArray(data.customRenderRules)) await kvSet(LS_CUSTOM_RENDER_RULES, JSON.stringify(data.customRenderRules), '恢复渲染规则');
        if (Array.isArray(data.renderRuleGroups)) await kvSet(LS_RENDER_RULE_GROUPS, JSON.stringify(data.renderRuleGroups), '恢复规则分组');
        if (Array.isArray(data.renderRuleCollapsed)) await kvSet(LS_RENDER_RULE_COLLAPSED, JSON.stringify(data.renderRuleCollapsed), '恢复规则折叠状态');
        if (typeof data.chapterTitleRegex === 'string' && data.chapterTitleRegex.trim()) await kvSet(LS_CHAPTER_TITLE_REGEX, data.chapterTitleRegex, '恢复章节名正则');
        if (typeof data.seeded === 'string' && data.seeded) await kvSet(LS_SEEDED, data.seeded, '恢复初始化标记');
        await kvFlush();
        let restoredAssets = 0;
        for (const a of (Array.isArray(data.assets) ? data.assets : [])) {
            if (!a || typeof a.id !== 'string' || typeof a.data !== 'string') continue;
            if (!/^(customFont|customBackground|profileAvatar|cover:[A-Za-z0-9_-]{1,96})$/.test(a.id)) continue;
            try {
                const blob = base64ToBlob(a.data, a.type || 'application/octet-stream');
                if (a.id === 'customFont') {
                    const bytes = await blob.arrayBuffer();
                    await assetPut({ id: 'customFont', name: String(a.name || '自定义字体').slice(0, 120), size: bytes.byteLength, bytes, updatedAt: Number(a.updatedAt) || Date.now() });
                } else {
                    await assetPut({ id: a.id, name: String(a.name || '自定义素材').slice(0, 120), type: a.type || blob.type || 'application/octet-stream', size: blob.size, blob, updatedAt: Number(a.updatedAt) || Date.now() });
                }
                restoredAssets++;
            } catch (err) { console.warn('恢复素材失败', a.id, err); }
        }
        if (reload) {
            try { sessionStorage.setItem('srbook:restoreToast', `已从备份恢复 ${restoredBooks} 本书${restoredAssets ? `、${restoredAssets} 个素材` : ''}`); } catch (e) { /* ignore */ }
            location.reload();
        } else {
            loadSettings();
            loadProfileSettings();
            loadShelfSort();
            loadGroups();
            loadCustomRenderRules();
            loadRenderRuleCollapsed();
            loadChapterTitleRegex();
            updateProfileUI();
            await loadCustomAssets();
            await loadProfileAvatar();
            await refreshShelf();
            applySettings();
        }
        return { ...summary, restoredBooks, restoredAssets, skippedBooks };
    }

    async function getStorageUsage() {
        let usage = 0, quota = 0;
        try {
            if (navigator.storage && typeof navigator.storage.estimate === 'function') {
                const est = await navigator.storage.estimate();
                usage = Number(est.usage) || 0;
                quota = Number(est.quota) || 0;
            }
        } catch (e) { /* 部分内核不提供容量估算 */ }
        let bookCount = 0, chars = 0, assetsCount = 0, assetBytes = 0;
        try {
            const books = await reqP(state.db.transaction('books', 'readonly').objectStore('books').getAll());
            bookCount = books.length;
            for (const b of books) chars += bookChaptersChars(b.chapters || [], b);
            const assets = await reqP(state.db.transaction('assets', 'readonly').objectStore('assets').getAll());
            assetsCount = assets.length;
            for (const a of assets) assetBytes += Number(a && (a.size || (a.bytes && a.bytes.byteLength) || (a.blob && a.blob.size))) || 0;
        } catch (e) { /* ignore */ }
        const kvBytes = kvSizeChars(), kvKeys = state.kv instanceof Map ? state.kv.size : 0;
        let localBytes = 0, localKeys = 0;
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                const v = localStorage.getItem(k) || '';
                localBytes += (String(k).length + v.length) * 2;
                localKeys++;
            }
        } catch (e) { /* ignore */ }
        if (!usage) usage = kvBytes + localBytes + assetBytes + chars * 2;
        return { usage, quota, bookCount, chars, assetsCount, assetBytes, kvBytes, kvKeys, localBytes, localKeys };
    }
    function storageUsageText(u) {
        const cap = u.quota ? ` / 可用约 ${formatBytes(u.quota)}` : '';
        return [
            `已用约 ${formatBytes(u.usage)}${cap}`,
            `书籍 ${u.bookCount} 本（约 ${formatCount(u.chars)} 字） · 自定义素材 ${u.assetsCount} 个（${formatBytes(u.assetBytes)}）`,
            `本地设置/进度/规则等（IndexedDB）${formatBytes(u.kvBytes)}（${u.kvKeys} 项）` + (u.localKeys ? ` · 旧 localStorage 残留 ${formatBytes(u.localBytes)}（${u.localKeys} 项）` : ''),
        ].join('\n');
    }
    async function refreshBackupSheet() {
        if (!$('storageUsageText')) return;
        $('backupUsageMain').textContent = '正在统计本地占用…';
        $('backupUsageDetail').textContent = '';
        $('storageUsageText').textContent = '正在统计本地占用…';
        try {
            const u = await getStorageUsage();
            if (!$('storageUsageText')) return;
            $('storageUsageText').textContent = storageUsageText(u);
            $('backupUsageMain').textContent = `已用约 ${formatBytes(u.usage)}`;
            $('backupUsageDetail').textContent = `${u.bookCount} 本书 · 约 ${formatCount(u.chars)}字 · ${u.assetsCount} 个素材（${formatBytes(u.assetBytes)}）`;
            $('backupSummary').textContent = `准备导出：${u.bookCount} 本书 · 约 ${formatCount(u.chars)}字 · ${u.assetsCount} 个素材（${formatBytes(u.assetBytes)}）`;
        } catch (e) {
            $('storageUsageText').textContent = '无法统计本地占用';
            $('backupUsageMain').textContent = '无法统计本地占用';
            $('backupUsageDetail').textContent = '';
        }
    }
    function openBackupSheet() {
        closeProfileSheet();
        pendingBackupRestore = null;
        $('backupRestorePreview').hidden = true;
        $('backupRestoreSummary').textContent = '';
        $('backupRestoreFile').value = '';
        $('backupRestoreConfirm').disabled = false;
        $('backupRestoreConfirm').textContent = '确认恢复';
        $('backupMask').hidden = false;
        $('backupSheet').hidden = false;
        void refreshBackupSheet();
    }
    function closeBackupSheet() {
        $('backupMask').hidden = true;
        $('backupSheet').hidden = true;
        pendingBackupRestore = null;
        $('backupRestorePreview').hidden = true;
    }

    /* ── 写文件：APK 里走原生 ACTION_CREATE_DOCUMENT 分块写入；浏览器里退回 <a download> ── */
    function isNativeSaveAvailable() {
        return Boolean(window.SrBookNative && typeof window.SrBookNative.saveFileStart === 'function');
    }
    function saveTextViaDownload(fileName, mime, text) {
        return new Promise((resolve, reject) => {
            try {
                const blob = new Blob([text], { type: mime || 'application/octet-stream' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = fileName;
                a.style.display = 'none';
                document.body.appendChild(a);
                a.click();
                setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch (e) { /* ignore */ } }, 1500);
                resolve();
            } catch (err) { reject(err); }
        });
    }
    function saveTextViaNative(fileName, mime, text) {
        return new Promise((resolve, reject) => {
            let settled = false;
            const cleanup = () => { try { delete window.__srbookNativeSave; delete window.__srbookNativeSaveEnd; } catch (e) { /* ignore */ } };
            const fail = message => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error(message || '已取消保存'));
            };
            window.__srbookNativeSave = {
                onPicked(ok, message) {
                    if (!ok) { fail(message || '已取消保存'); return; }
                    void writeChunks();
                },
            };
            window.__srbookNativeSaveEnd = (ok, message) => {
                if (settled) return;
                settled = true;
                cleanup();
                if (ok) resolve(); else reject(new Error(message || '写入失败'));
            };
            async function writeChunks() {
                try {
                    const encoder = new TextEncoder();
                    const chunkChars = 160 * 1024;
                    let pos = 0;
                    let sent = 0;
                    while (pos < text.length) {
                        let end = Math.min(text.length, pos + chunkChars);
                        // 不把 UTF-16 代理对拆到两块里
                        if (end < text.length) {
                            const code = text.charCodeAt(end - 1);
                            if (code >= 0xD800 && code <= 0xDBFF) end--;
                        }
                        const bytes = encoder.encode(text.slice(pos, end));
                        window.SrBookNative.saveFileChunk(bytesToBase64(bytes));
                        pos = end;
                        sent++;
                        if (sent % 4 === 0) await new Promise(r => setTimeout(r, 0));
                    }
                    window.SrBookNative.saveFileEnd();
                } catch (err) {
                    try { window.SrBookNative.saveFileAbort?.(); } catch (e) { /* ignore */ }
                    fail((err && err.message) || '写入失败');
                }
            }
            try { window.SrBookNative.saveFileStart(fileName, mime || 'application/octet-stream'); }
            catch (err) { fail((err && err.message) || '无法打开保存界面'); }
        });
    }
    function saveTextFile(fileName, mime, text) {
        return isNativeSaveAvailable() ? saveTextViaNative(fileName, mime, text) : saveTextViaDownload(fileName, mime, text);
    }

    async function exportAllBackup() {
        if (!state.db) { toast('本地存储不可用，无法导出备份', 2800); return; }
        const btn = $('backupExportBtn');
        if (btn.disabled) return;
        const oldText = btn.textContent;
        btn.disabled = true;
        try {
            btn.textContent = '正在打包…';
            $('backupSummary').textContent = '正在收集书籍、设置与素材…';
            await nextFrame();
            const includeAssets = Boolean($('backupIncludeAssets') && $('backupIncludeAssets').checked);
            const obj = await buildBackupObject(includeAssets);
            const text = JSON.stringify(obj);
            const d = new Date();
            const p = n => String(n).padStart(2, '0');
            const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
            btn.textContent = '正在写入文件…';
            $('backupSummary').textContent = `备份大小约 ${formatBytes(text.length * 2)}，正在交给系统保存…`;
            await nextFrame();
            await saveTextFile(`尺素备份-${stamp}.json`, 'application/json', text);
            $('backupSummary').textContent = `已导出 ${obj.data.books.length} 本书${includeAssets ? `、${obj.data.assets.length} 个素材` : ''}（约 ${formatBytes(text.length * 2)}）。把文件放到安全的地方即可。`;
            toast('备份已导出', 2600);
        } catch (err) {
            console.warn('备份导出失败', err);
            const msg = String((err && err.message) || '请重试');
            if (msg.includes('取消')) { $('backupSummary').textContent = '已取消导出'; toast('已取消导出', 1800); }
            else { $('backupSummary').textContent = '导出失败：' + msg; toast('备份导出失败：' + msg, 3400); }
        } finally {
            btn.disabled = false;
            btn.textContent = oldText;
        }
    }
    async function handleBackupFileChosen(e) {
        const file = (e.target.files || [])[0] || null;
        e.target.value = '';
        if (!file) return;
        try {
            if (file.size > 400 * 1024 * 1024) throw new Error('备份文件太大了（上限 400 MB）');
            const text = await readFileText(file);
            let obj;
            try { obj = JSON.parse(text); } catch (err) { throw new Error('备份文件不是有效的 JSON'); }
            const sum = summarizeBackupObject(obj);
            pendingBackupRestore = obj;
            $('backupRestoreSummary').textContent = backupSummaryText(sum);
            $('backupRestorePreview').hidden = false;
            $('backupRestoreConfirm').disabled = false;
            $('backupRestoreConfirm').textContent = '确认恢复';
            toast('已读取备份，请确认恢复', 2200);
        } catch (err) {
            pendingBackupRestore = null;
            $('backupRestorePreview').hidden = true;
            toast((err && err.message) || '无法读取这个备份文件', 3200);
        }
    }
    async function confirmBackupRestore() {
        if (!pendingBackupRestore || backupRestoreBusy) return;
        backupRestoreBusy = true;
        const btn = $('backupRestoreConfirm');
        btn.disabled = true;
        btn.textContent = '正在恢复…';
        try {
            await restoreBackupPayload(pendingBackupRestore, { reload: true });
        } catch (err) {
            console.warn('恢复备份失败', err);
            toast('恢复备份失败：' + ((err && err.message) || '请检查文件'), 3600);
            btn.disabled = false;
            btn.textContent = '确认恢复';
            backupRestoreBusy = false;
        }
    }

    /* ── 单书 .srbook（含进度、书签、封面）与划线笔记 Markdown ── */
    async function exportSingleBook(bookId) {
        const book = await bookGet(bookId);
        if (!book) { toast('没有找到这本书', 2000); return false; }
        try {
            let progress = null;
            try { progress = JSON.parse(kvGet(LS_PROGRESS + bookId) || 'null'); } catch (e) { progress = null; }
            let bookmarks = [];
            try { const bm = JSON.parse(kvGet(LS_BOOKMARKS + bookId) || '[]'); if (Array.isArray(bm)) bookmarks = bm; } catch (e) { bookmarks = []; }
            let cover = null;
            try {
                const rec = await assetGet('cover:' + bookId);
                if (rec && rec.blob instanceof Blob) cover = { name: rec.name || '封面', type: rec.type || rec.blob.type || 'image/*', updatedAt: rec.updatedAt || 0, data: await blobToBase64(rec.blob) };
            } catch (e) { cover = null; }
            const payload = { format: 'srbook-export', version: 1, exportedAt: new Date().toISOString(), book, progress, bookmarks, cover };
            await saveTextFile(`${safeFileName(book.title || '尺素')}.srbook`, 'application/json', JSON.stringify(payload));
            toast('已导出这本书（.srbook）', 2600);
            return true;
        } catch (err) {
            const msg = String((err && err.message) || '请重试');
            if (!msg.includes('取消')) toast('导出这本书失败：' + msg, 3200);
            return false;
        }
    }
    async function importSingleBookExport(obj) {
        const raw = obj && obj.book;
        if (!raw || typeof raw !== 'object') throw new Error('单书文件缺少书籍内容');
        const existed = Boolean(await metaGet(raw.id));
        const book = normalizeBook(raw, raw.title || '未命名');
        if (typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(raw.id)) book.id = raw.id;
        if (raw.titleCustom === true) book.titleCustom = true;
        await saveBook(book, { keepAddedAt: true });
        if (obj.progress && typeof obj.progress === 'object') await kvSet(LS_PROGRESS + book.id, JSON.stringify(obj.progress), '阅读进度');
        if (Array.isArray(obj.bookmarks)) await kvSet(LS_BOOKMARKS + book.id, JSON.stringify(obj.bookmarks), '书签');
        if (obj.cover && typeof obj.cover.data === 'string') {
            try {
                const blob = base64ToBlob(obj.cover.data, obj.cover.type || 'image/*');
                await assetPut({ id: 'cover:' + book.id, name: String(obj.cover.name || '封面').slice(0, 120), type: obj.cover.type || blob.type, size: blob.size, blob, updatedAt: Number(obj.cover.updatedAt) || Date.now() });
            } catch (e) { console.warn('单书封面恢复失败', e); }
        }
        return { isUpdate: existed, id: book.id };
    }
    function buildNotesMarkdown(book, bookmarks) {
        if (!book || !Array.isArray(book.chapters)) return '';
        const anns = Array.isArray(book.annotations) ? book.annotations.slice() : [];
        const marks = Array.isArray(bookmarks) ? bookmarks.slice() : [];
        if (!anns.length && !marks.length) return '';
        const lines = [];
        lines.push(`# 《${book.title || '未命名'}》划线笔记`);
        lines.push('');
        lines.push(`- 作者：${book.author || '佚名'}`);
        lines.push(`- 导出时间：${formatLocalDateTime(Date.now())}`);
        lines.push(`- 划线/备注 ${anns.length} 条 · 书签 ${marks.length} 个`);
        lines.push('');
        const byChapter = new Map();
        book.chapters.forEach((ch, ci) => {
            const bids = new Set();
            for (const b of ch.blocks || []) if (b && b.bid && !isBlockDeleted(b, book)) bids.add(b.bid);
            const hits = anns.filter(a => a && annotationSpans(a).some(s => bids.has(s.bid)));
            if (hits.length) byChapter.set(ci, hits);
        });
        for (const [ci, hits] of byChapter) {
            hits.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0) || (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
            lines.push(`## ${getChapterTitle(book.chapters[ci], ci)}`);
            lines.push('');
            for (const a of hits) {
                const excerpt = String(a.excerpt || '').trim();
                if (!excerpt) continue;
                for (const q of excerpt.split(/\n+/)) lines.push(`> ${q}`);
                lines.push('');
                const note = String(a.note || '').trim();
                if (note) { for (const q of note.split(/\n+/)) lines.push(`备注：${q}`); lines.push(''); }
                const when = a.createdAt ? formatLocalDateTime(a.createdAt) : '';
                lines.push(`— ${a.kind === 'note' ? '备注' : '划线'}${when ? ' · ' + when : ''}`);
                lines.push('');
            }
        }
        if (marks.length) {
            lines.push('## 书签');
            lines.push('');
            const sorted = marks.slice().sort((a, b) => (Number(a.chapter) || 0) - (Number(b.chapter) || 0) || (Number(a.ratio) || 0) - (Number(b.ratio) || 0));
            for (const bm of sorted) {
                const ch = book.chapters[bm.chapter];
                if (!ch) continue;
                const preview = String(bm.preview || '').replace(/\s+/g, ' ').trim();
                lines.push(`- **${getChapterTitle(ch, bm.chapter)}** · 章内 ${Math.round(clamp(Number(bm.ratio) || 0, 0, 1) * 100)}%${preview ? '：' + preview : ''}`);
            }
            lines.push('');
        }
        return lines.join('\n').trimEnd() + '\n';
    }
    async function exportCurrentBookNotes() {
        if (!state.book) return false;
        const md = buildNotesMarkdown(state.book, state.bookmarks);
        if (!md) { toast('还没有可导出的划线或书签', 2200); return false; }
        try {
            await saveTextFile(`${safeFileName(state.book.title || '尺素')}-划线笔记.md`, 'text/markdown', md);
            toast('划线笔记已导出', 2300);
            return true;
        } catch (err) {
            const msg = String((err && err.message) || '请重试');
            if (!msg.includes('取消')) toast('导出笔记失败：' + msg, 3200);
            return false;
        }
    }

    function bindBackup() {
        $('profileBackupBtn').addEventListener('click', openBackupSheet);
        $('backupClose').addEventListener('click', closeBackupSheet);
        $('backupDoneBtn').addEventListener('click', closeBackupSheet);
        $('backupMask').addEventListener('click', closeBackupSheet);
        $('backupExportBtn').addEventListener('click', () => { void exportAllBackup(); });
        $('backupRestoreBtn').addEventListener('click', () => { $('backupRestoreFile').value = ''; $('backupRestoreFile').click(); });
        $('backupRestoreFile').addEventListener('change', e => { void handleBackupFileChosen(e); });
        $('backupRestoreConfirm').addEventListener('click', () => { void confirmBackupRestore(); });
        $('backupRestoreCancel').addEventListener('click', () => {
            pendingBackupRestore = null;
            $('backupRestorePreview').hidden = true;
        });
    }
    /* ───────────────────────── 导入进度 / 失败汇总（v1.1） ───────────────────────── */
    function setImportOverlay(text, fraction) {
        const ov = $('importOverlay');
        if (!ov) return;
        ov.hidden = false;
        $('importProgressText').textContent = text;
        $('importProgressFill').style.width = Math.round(clamp(Number(fraction) || 0, 0, 1) * 100) + '%';
    }
    function hideImportOverlay() {
        const ov = $('importOverlay');
        if (ov) ov.hidden = true;
    }
    function showImportReport(summaryText, failures) {
        $('importReportSummary').textContent = summaryText;
        const list = $('importReportList');
        list.replaceChildren();
        for (const line of failures) {
            const li = document.createElement('li');
            li.textContent = line;
            list.appendChild(li);
        }
        $('importReportMask').hidden = false;
        $('importReportSheet').hidden = false;
    }
    function hideImportReport() {
        $('importReportMask').hidden = true;
        $('importReportSheet').hidden = true;
    }
    function bindImportFlow() {
        $('importReportClose').addEventListener('click', hideImportReport);
        $('importReportDoneBtn').addEventListener('click', hideImportReport);
        $('importReportMask').addEventListener('click', hideImportReport);
        $('importClose').addEventListener('click', closeImportSheet);
        $('importCancelBtn').addEventListener('click', closeImportSheet);
        $('importMask').addEventListener('click', closeImportSheet);
        $('importPickBtn').addEventListener('click', () => {
            $('fileInput').value = '';
            $('fileInput').click();
        });
        $('fileInput').addEventListener('change', e => { void handleImportFilePick(e); });
        $('importConfirmBtn').addEventListener('click', () => { void confirmImportPreview(); });
    }
    async function importFilesWithProgress(files) {
        const total = files.length;
        let added = 0, updated = 0;
        const failed = [];
        const kept = { annotations: 0, blockEdits: 0, hiddenUserMids: 0, versions: 0, group: 0, title: 0, blockDeletes: 0 };
        const addKept = k => { if (!k) return; for (const key of Object.keys(kept)) kept[key] += Number(k[key]) || 0; };
        for (let i = 0; i < total; i++) {
            const file = files[i];
            const name = file.name || `文件 ${i + 1}`;
            const baseFrac = i / total;
            try {
                setImportOverlay(`正在读取 ${i + 1}/${total}：${name}`, baseFrac + 0.03 / total);
                await nextFrame();
                const text = await readFileText(file);
                setImportOverlay(`正在解析 ${i + 1}/${total}：${name}`, baseFrac + 0.35 / total);
                await nextFrame();
                // 单书导出包（.srbook）：保留原 id/进度/书签/封面
                let singleExport = null;
                try {
                    const whole = JSON.parse(text);
                    if (whole && typeof whole === 'object' && whole.format === 'srbook-export') singleExport = whole;
                } catch (e) { /* 不是单个 JSON，继续按酒馆聊天记录解析 */ }
                if (singleExport) {
                    const resOne = await importSingleBookExport(singleExport);
                    if (resOne.isUpdate) updated++; else added++;
                    continue;
                }
                if (!window.SrBookChatImport?.parseImportText) throw new Error('导入模块没有加载');
                const raw = window.SrBookChatImport.parseImportText(text, name, { statusPatterns: getStatusFilterPatterns() });
                const book = normalizeBook(raw, name.replace(/\.(jsonl|srbook|json)$/i, ''));
                setImportOverlay(`正在保存 ${i + 1}/${total}：${name}`, baseFrac + 0.75 / total);
                await nextFrame();
                const res = await importBook(book);
                if (res.isUpdate) { updated++; addKept(res.kept); } else added++;
            } catch (err) {
                console.warn('导入失败', name, err);
                failed.push(`${name}：${(err && err.message) || '不是有效的聊天文件'}`);
            }
        }
        return { added, updated, kept, failed, total };
    }
    function importResultSummaryText(result) {
        const bits = [];
        if (result.added) bits.push(`新增 ${result.added} 本`);
        if (result.updated) bits.push(`更新 ${result.updated} 本`);
        const keptText = keptReadingSummary(result.kept);
        if (keptText) bits.push(`已保留 ${keptText}`);
        if (!result.failed.length) return '导入成功：' + bits.join('，');
        return bits.length ? `成功：${bits.join('，')}；失败 ${result.failed.length} 个文件` : `有 ${result.failed.length} 个文件未能导入`;
    }

    /* ── 导入页：先选文件、看预览，再确认导入 ── */
    let importPreviewToken = 0;
    let pendingImportEntries = [];

    function openImportSheet() {
        closeShelfMenu();
        importPreviewToken += 1;
        pendingImportEntries = [];
        $('importPreview').hidden = true;
        $('importPreviewList').replaceChildren();
        $('importPreviewCount').textContent = '';
        $('importPickTitle').textContent = '选择聊天文件';
        $('importConfirmBtn').hidden = true;
        $('importConfirmBtn').disabled = true;
        $('importConfirmBtn').textContent = '导入';
        $('fileInput').value = '';
        $('importMask').hidden = false;
        $('importSheet').hidden = false;
    }
    function closeImportSheet() {
        $('importMask').hidden = true;
        $('importSheet').hidden = true;
        importPreviewToken += 1;
        pendingImportEntries = [];
    }
    function importFilePreview(text, name) {
        let whole = null;
        try { whole = JSON.parse(text); } catch (e) { /* JSONL */ }
        if (whole && typeof whole === 'object' && whole.format === 'srbook-export') {
            const book = whole.book;
            if (!book || typeof book !== 'object') throw new Error('单书备份里缺少书籍内容');
            const chapters = Array.isArray(book.chapters) ? book.chapters : [];
            return {
                kind: 'srbook',
                label: '单书备份',
                title: String(book.title || '未命名').trim() || '未命名',
                chapters: chapters.length,
                chars: bookChaptersChars(chapters, book),
                hasProgress: Boolean(whole.progress),
            };
        }
        const directBook = Boolean(whole && typeof whole === 'object' && !Array.isArray(whole) && whole.format === 'srbook-novel');
        if (!window.SrBookChatImport?.parseImportText) throw new Error('导入模块没有加载');
        const raw = window.SrBookChatImport.parseImportText(text, name, { statusPatterns: getStatusFilterPatterns() });
        const book = normalizeBook(raw, name.replace(/\.(jsonl|srbook|json)$/i, ''));
        return {
            kind: directBook ? 'book' : 'chat',
            label: directBook ? '书文件' : '聊天记录',
            title: String(book.title || '未命名').trim() || '未命名',
            chapters: book.chapters.length,
            chars: bookChaptersChars(book.chapters, book),
        };
    }
    function renderImportPreview(token) {
        if (token !== importPreviewToken) return;
        const list = $('importPreviewList');
        list.replaceChildren();
        const entries = pendingImportEntries;
        const ok = entries.filter(entry => entry.status === 'ok');
        const busy = entries.some(entry => entry.status === 'pending');
        $('importPreview').hidden = entries.length === 0;
        $('importPreviewCount').textContent = entries.length
            ? `${ok.length} 个可导入${entries.length - ok.length ? ` · ${entries.length - ok.length} 个无法读取` : ''}`
            : '';
        $('importPickTitle').textContent = entries.length ? '重新选择文件' : '选择聊天文件';
        const confirm = $('importConfirmBtn');
        confirm.hidden = entries.length === 0;
        confirm.disabled = busy || ok.length === 0;
        confirm.textContent = ok.length ? `导入 ${ok.length} 个文件` : '导入';
        for (const entry of entries) {
            const li = document.createElement('li');
            li.className = `import-preview-item is-${entry.status}`;
            const icon = document.createElement('span');
            icon.className = 'import-preview-icon';
            icon.setAttribute('aria-hidden', 'true');
            icon.textContent = entry.status === 'error' ? '!' : entry.status === 'pending' ? '…' : (entry.info.kind === 'srbook' || entry.info.kind === 'book') ? '书' : '聊';
            const copy = document.createElement('span');
            copy.className = 'import-preview-copy';
            const title = document.createElement('span');
            title.className = 'import-preview-title';
            const meta = document.createElement('span');
            meta.className = 'import-preview-meta';
            const fileName = document.createElement('span');
            fileName.className = 'import-preview-name';
            fileName.textContent = `${entry.file.name || '未命名文件'} · ${formatBytes(entry.file.size || 0)}`;
            if (entry.status === 'ok') {
                title.textContent = entry.info.title;
                const info = entry.info;
                meta.textContent = `${info.label} · ${info.chapters} 章 · 约 ${formatCount(info.chars)}字${info.hasProgress ? ' · 含阅读进度' : ''}`;
            } else if (entry.status === 'error') {
                title.textContent = entry.file.name || '未命名文件';
                meta.textContent = `无法导入：${entry.error}`;
            } else {
                title.textContent = '正在读取…';
                meta.textContent = '稍等，正在识别文件';
            }
            copy.append(title, meta, fileName);
            const badge = document.createElement('span');
            badge.className = 'import-preview-badge';
            badge.textContent = entry.status === 'ok' ? '可导入' : entry.status === 'error' ? '无法导入' : '';
            li.append(icon, copy, badge);
            list.appendChild(li);
        }
    }
    async function previewImportFiles(files) {
        const token = ++importPreviewToken;
        pendingImportEntries = files.map(file => ({ file, status: 'pending' }));
        $('importPreview').hidden = false;
        renderImportPreview(token);
        for (let i = 0; i < files.length; i += 1) {
            if (token !== importPreviewToken) return;
            try {
                const text = await readFileText(files[i]);
                if (token !== importPreviewToken) return;
                pendingImportEntries[i] = { file: files[i], status: 'ok', info: importFilePreview(text, files[i].name || `文件 ${i + 1}`) };
            } catch (err) {
                if (token !== importPreviewToken) return;
                pendingImportEntries[i] = { file: files[i], status: 'error', error: (err && err.message) || '不是有效的聊天文件' };
            }
            renderImportPreview(token);
            await nextFrame();
        }
    }
    async function handleImportFilePick(e) {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (!files.length) return;
        $('importMask').hidden = false;
        $('importSheet').hidden = false;
        await previewImportFiles(files);
    }
    async function confirmImportPreview() {
        if ($('importConfirmBtn').disabled) return;
        const files = pendingImportEntries.filter(entry => entry.status === 'ok').map(entry => entry.file);
        if (!files.length) return;
        const btn = $('importConfirmBtn');
        btn.disabled = true;
        let result = null;
        try {
            setImportOverlay('准备导入…', 0);
            await nextFrame();
            result = await importFilesWithProgress(files);
        } catch (err) {
            console.warn('导入流程失败', err);
            toast('导入过程出错：' + ((err && err.message) || '请重试'), 3200);
        } finally {
            hideImportOverlay();
        }
        if (!result) {
            if (!$('importSheet').hidden) btn.disabled = false;
            return;
        }
        await refreshShelf();
        closeImportSheet();
        const summaryText = importResultSummaryText(result);
        if (result.failed.length) {
            showImportReport(summaryText, result.failed);
            toast(`有 ${result.failed.length} 个文件没导入，详情已列出`, 3600);
        } else if (result.added || result.updated) {
            toast(summaryText, 3200);
        }
    }
    function normalizeCardData(raw) {
        if (!raw || typeof raw !== 'object' || !['weibo', 'moments', 'chat', 'groupchat', 'forum'].includes(raw.type)) return null;
        try {
            const text = JSON.stringify(raw);
            if (text.length > 300000) return null;
            const card = JSON.parse(text);
            card.type = raw.type;
            return card;
        } catch (e) { return null; }
    }
    /** v1.2.6：动态渲染规则所用的已清洗原文快照（只保存从原始 JSONL 新导入/重导的书；旧书没有此字段）。 */
    function normalizeMessageSources(raw) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const out = {};
        let count = 0, total = 0;
        for (const [mid, entry] of Object.entries(raw)) {
            if (count >= 20000) break;
            if (!/^[A-Za-z0-9_-]{1,64}$/.test(mid)) continue;
            if (!entry || typeof entry !== 'object' || !Array.isArray(entry.texts)) continue;
            const texts = [];
            for (const t of entry.texts.slice(0, 100)) {
                if (typeof t !== 'string') continue;
                const text = t.slice(0, 2000000);
                if (total + text.length > 30000000) break;
                total += text.length;
                texts.push(text);
            }
            if (!texts.length) continue;
            out[mid] = { user: entry.user === true, name: entry.user === true ? String(entry.name || '我').slice(0, 80) : '', texts };
            count++;
        }
        return count ? out : null;
    }
    /** 一条批注覆盖的正文片段；旧版单段批注没有 spans，回退到顶层字段。 */
    function annotationSpans(ann) {
        if (!ann || typeof ann !== 'object') return [];
        if (Array.isArray(ann.spans) && ann.spans.length) return ann.spans;
        if (typeof ann.bid !== 'string' || !ann.bid) return [];
        const start = Number.isInteger(ann.start) ? Math.max(0, ann.start) : 0;
        const excerpt = typeof ann.excerpt === 'string' ? ann.excerpt : '';
        return [{ bid: ann.bid, part: Number.isInteger(ann.part) ? Math.max(0, ann.part) : 0, start, end: Number.isInteger(ann.end) ? ann.end : start + excerpt.length, excerpt }];
    }
    function annotationCoversBid(ann, bid) {
        return annotationSpans(ann).some(s => s && s.bid === bid);
    }
    function annotationSignature(ann) {
        return annotationSpans(ann).map(s => `${s.bid}#${s.part | 0}:${Number(s.start) | 0}:${Number(s.end) | 0}:${String(s.excerpt || '')}`).join('\n');
    }
    function normalizeBook(raw, fallbackName) {
        if (!raw || typeof raw !== 'object') throw new Error('不是有效的书文件');
        if (raw.format !== 'srbook-novel') throw new Error('无法识别的文件格式');
        const chapters = [];
        const rawChapters = Array.isArray(raw.chapters) ? raw.chapters : [];
        const normalizeBlocks = rawBlocks => {
            const blocks = [];
            for (const b of (Array.isArray(rawBlocks) ? rawBlocks : [])) {
                if (typeof b === 'string') {
                    if (b.trim()) blocks.push({ t: 'p', x: b });
                    continue;
                }
                if (!b || typeof b !== 'object') continue;
                const t = BLOCK_TYPES.includes(b.t) ? b.t : 'p';
                if (t === 'hr') {
                    const block = { t: 'hr' };
                    if (typeof b.mid === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(b.mid)) block.mid = b.mid;
                    if (typeof b.bid === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(b.bid)) block.bid = b.bid;
                    if (b.user === true) block.user = true;
                    blocks.push(block);
                    continue;
                }
                const x = String(b.x ?? '') || (t === 'html' && typeof b.html === 'string' && b.html.trim() ? '（自定义样式）' : '');
                if (!x.trim()) continue;
                const block = { t, x };
                if (t === 'card') { const card = normalizeCardData(b.card); if (!card) continue; block.card = card; }
                if (t === 'html') { if (typeof b.html !== 'string' || !b.html.trim()) continue; block.html = b.html.slice(0, 300000); }
                if (t === 'u' && b.name) block.name = String(b.name).slice(0, 80);
                if (b.user === true) block.user = true;
                if (typeof b.mid === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(b.mid)) block.mid = b.mid;
                if (typeof b.bid === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(b.bid)) block.bid = b.bid;
                if (Array.isArray(b.inline)) {
                    const inline = [];
                    for (const tok of b.inline.slice(0, 5000)) {
                        if (!tok || typeof tok !== 'object' || typeof tok.x !== 'string' || !tok.x) continue;
                        const item = { x: tok.x };
                        if (tok.b === true) item.b = true;
                        if (tok.i === true) item.i = true;
                        if (tok.s === true) item.s = true;
                        if (tok.code === true) item.code = true;
                        if (typeof tok.href === 'string' && /^(https?:\/\/|mailto:)/i.test(tok.href)) item.href = tok.href.slice(0, 2000);
                        inline.push(item);
                    }
                    if (inline.length) block.inline = inline;
                }
                blocks.push(block);
            }
            return blocks;
        };
        rawChapters.forEach((ch, ci) => {
            if (!ch || typeof ch !== 'object') return;
            const blocks = normalizeBlocks(ch.blocks);
            if (blocks.length) chapters.push({ title: String(ch.title || `第 ${ci + 1} 章`).slice(0, 160), blocks });
        });
        if (!chapters.length) throw new Error('这本书没有可读正文');
        const versions = {};
        if (raw.versions && typeof raw.versions === 'object' && !Array.isArray(raw.versions)) {
            let count = 0;
            for (const [mid, entry] of Object.entries(raw.versions)) {
                if (count >= 5000) break;
                if (!/^m\d+$/.test(mid) || !entry || !Array.isArray(entry.versions)) continue;
                const lists = [];
                for (const v of entry.versions.slice(0, 100)) {
                    const blocks = normalizeBlocks(v && v.blocks);
                    lists.push({ blocks: blocks.length ? blocks : [{ t: 'p', x: '（这一版没有正文）', mid }] });
                }
                if (lists.length > 1) {
                    const sel = Number.isInteger(entry.selected) ? Math.max(0, Math.min(lists.length - 1, entry.selected)) : 0;
                    versions[mid] = { selected: sel, user: entry.user === true, versions: lists };
                    count++;
                }
            }
        }
        const title = (String(raw.title || fallbackName || '未命名').trim() || '未命名').slice(0, 120);
        const author = (String(raw.author || '').trim() || '佚名').slice(0, 80);
        const titleCustom = raw.titleCustom === true;
        const groupId = typeof raw.groupId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.groupId) ? raw.groupId : '';
        const hiddenUserMids = Array.isArray(raw.hiddenUserMids)
            ? raw.hiddenUserMids.filter(x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x)).slice(0, 5000)
            : [];
        const deletedBlockBids = Array.isArray(raw.deletedBlockBids)
            ? Array.from(new Set(raw.deletedBlockBids.filter(x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(x)))).slice(0, 20000)
            : [];
        const blockEdits = {};
        if (raw.blockEdits && typeof raw.blockEdits === 'object' && !Array.isArray(raw.blockEdits)) {
            let count = 0;
            for (const [bid, edit] of Object.entries(raw.blockEdits)) {
                if (count >= 10000) break;
                if (!/^[A-Za-z0-9_-]{1,96}$/.test(bid) || !edit || typeof edit.x !== 'string') continue;
                blockEdits[bid] = { x: edit.x };
                count++;
            }
        }
        const annotations = [];
        if (Array.isArray(raw.annotations)) {
            for (const a of raw.annotations.slice(0, 10000)) {
                if (!a || typeof a !== 'object' || typeof a.id !== 'string') continue;
                // 跨段选词：spans 保存每个段落里的一段；旧单段批注没有 spans，用顶层字段当唯一一段。
                const rawSpans = Array.isArray(a.spans) && a.spans.length ? a.spans : [a];
                const spans = [];
                for (const s of rawSpans.slice(0, 500)) {
                    if (!s || typeof s !== 'object' || typeof s.bid !== 'string') continue;
                    if (!/^[A-Za-z0-9_-]{1,96}$/.test(s.bid)) continue;
                    const spanExcerpt = typeof s.excerpt === 'string' ? s.excerpt : '';
                    if (!spanExcerpt) continue;
                    const spanStart = Number.isInteger(s.start) ? Math.max(0, s.start) : 0;
                    spans.push({
                        bid: s.bid,
                        part: Number.isInteger(s.part) ? Math.max(0, s.part) : 0,
                        start: spanStart,
                        end: spanStart + spanExcerpt.length,
                        excerpt: spanExcerpt.slice(0, 4000),
                    });
                }
                if (!spans.length) continue;
                const first = spans[0];
                let excerpt = typeof a.excerpt === 'string' ? a.excerpt : '';
                if (!excerpt) excerpt = spans.map(s => s.excerpt).join('\n');
                annotations.push({
                    id: a.id.slice(0, 80),
                    bid: first.bid,
                    part: first.part,
                    start: first.start,
                    end: first.end,
                    excerpt: excerpt.slice(0, 4000),
                    kind: a.kind === 'note' ? 'note' : 'underline',
                    note: typeof a.note === 'string' ? a.note.slice(0, 4000) : '',
                    createdAt: Number(a.createdAt) || 0,
                    ...(spans.length > 1 ? { spans } : {}),
                });
            }
        }
        const messageSources = normalizeMessageSources(raw.messageSources);
        const renderRuleStamp = typeof raw.renderRuleStamp === 'string' && /^[A-Za-z0-9_-]{0,64}$/.test(raw.renderRuleStamp) ? raw.renderRuleStamp : '';
        const koiDeletedChapterKeys = Array.isArray(raw.koiDeletedChapterKeys) ? raw.koiDeletedChapterKeys.filter(k => typeof k === 'string' && k.length <= 5000).slice(0, 2000) : [];
        const srcId = title + '\u0001' + author;
        return {
            format: 'srbook-novel',
            version: 1,
            id: 'b' + hashStr(srcId).toString(36),
            title,
            author,
            createdAt: raw.createdAt || null,
            source: raw.source || null,
            chapters,
            ...(Object.keys(versions).length ? { versions } : {}),
            ...(hiddenUserMids.length ? { hiddenUserMids } : {}),
            ...(deletedBlockBids.length ? { deletedBlockBids } : {}),
            ...(Object.keys(blockEdits).length ? { blockEdits } : {}),
            ...(annotations.length ? { annotations } : {}),
            ...(groupId ? { groupId } : {}),
            ...(titleCustom ? { titleCustom: true } : {}),
            ...(messageSources ? { messageSources } : {}),
            ...(renderRuleStamp ? { renderRuleStamp } : {}),
            ...(koiDeletedChapterKeys.length ? { koiDeletedChapterKeys } : {}),
        };
    }
    function migrateLegacyMessageIds(book) {
        if (!book || !Array.isArray(book.chapters)) return false;
        let changed = false;
        const versions = book.versions && typeof book.versions === 'object' ? book.versions : {};
        for (const [mid, entry] of Object.entries(versions)) {
            if (!entry || !Array.isArray(entry.versions)) continue;
            entry.versions.forEach((v, vi) => {
                for (const [bi, b] of ((v && v.blocks) || []).entries()) {
                    if (!b || typeof b !== 'object' || b.t === 'hr') continue;
                    if (typeof b.bid === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(b.bid)) continue;
                    b.bid = `${mid}v${vi}b${bi}`;
                    changed = true;
                }
            });
        }
        book.chapters.forEach((ch, ci) => {
            let groupNo = 0;
            let currentMid = null;
            let lastWasUser = false;
            const midCounts = {};
            const midOccurrences = {};
            // 旧版把 hr 的 mid 丢掉了：夹在同一条消息两段之间的 hr 归回这条消息，隐藏整条时才不会漏出分割线。
            for (let i = 1; i < (ch.blocks || []).length - 1; i++) {
                const b = ch.blocks[i], prev = ch.blocks[i - 1], next = ch.blocks[i + 1];
                if (!b || b.t !== 'hr' || b.mid) continue;
                if (prev && next && prev.mid && prev.mid === next.mid) {
                    b.mid = prev.mid;
                    if (prev.user === true) b.user = true;
                    changed = true;
                }
            }
            for (const b of ch.blocks || []) {
                if (!b || b.t !== 'u') { lastWasUser = false; currentMid = null; continue; }
                if (b.mid) { currentMid = b.mid; lastWasUser = true; continue; }
                if (!lastWasUser || !currentMid) {
                    groupNo++;
                    currentMid = `u${ci}_${groupNo}`;
                }
                b.mid = currentMid;
                lastWasUser = true;
                changed = true;
            }
            for (const b of ch.blocks || []) {
                if (!b || b.t === 'hr') continue;
                if (typeof b.bid === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(b.bid)) {
                    if (b.mid) { const occ = midOccurrences[b.mid] || 0; midOccurrences[b.mid] = occ + 1; }
                    continue;
                }
                const mid = typeof b.mid === 'string' ? b.mid : '';
                let occ = 0;
                if (mid) { occ = midOccurrences[mid] || 0; midOccurrences[mid] = occ + 1; }
                let bid = '';
                if (mid && versions[mid] && Array.isArray(versions[mid].versions)) {
                    const sel = Number.isInteger(versions[mid].selected) ? versions[mid].selected : 0;
                    const list = ((versions[mid].versions[sel] && versions[mid].versions[sel].blocks) || []).filter(x => x && x.t !== 'hr');
                    const src = list[occ];
                    if (src && typeof src.bid === 'string') bid = src.bid;
                    else bid = `${mid}v${sel}b${occ}`;
                } else if (mid) {
                    bid = `${mid}v0b${occ}`;
                } else {
                    bid = `l${ci}b${Math.max(0, (midCounts.__legacy || 0))}`;
                    midCounts.__legacy = (midCounts.__legacy || 0) + 1;
                }
                if (bid) { b.bid = bid; changed = true; }
            }
        });
        return changed;
    }
    /** 把同一消息切到指定版本（与 switchMessageVersion 的章节重建逻辑一致，但只改传入的书对象）。 */
    function applyVersionSelectionToChapters(book, mid, selected) {
        const entry = book.versions && book.versions[mid];
        if (!entry || !Array.isArray(entry.versions) || !entry.versions[selected]) return false;
        entry.selected = selected;
        const blocksForVersion = (entry.versions[selected] && entry.versions[selected].blocks) || [];
        let found = false;
        for (const ch of book.chapters) {
            if (!ch.blocks.some(b => b && b.mid === mid)) continue;
            found = true;
            const blocks = [];
            let inserted = false;
            for (const b of ch.blocks) {
                if (b && b.mid === mid) {
                    if (!inserted) { for (const nb of blocksForVersion) blocks.push({ ...nb }); inserted = true; }
                } else blocks.push(b);
            }
            ch.blocks = blocks;
        }
        return found;
    }
    /**
     * 同一本书重新导入时，新正文覆盖旧正文，但把只存在手机上的阅读期数据搬到新书上：
     * 划线/备注/正文编辑（仅当原 bid 仍存在）、逐条隐藏的用户消息、在阅读器里切换过的版本、
     * 书架分组、手动改过的书名。返回保留数量供导入完成提示。
     */
    function preserveReadingDataOnReimport(oldBook, newBook, oldMeta) {
        const kept = { annotations: 0, blockEdits: 0, hiddenUserMids: 0, versions: 0, group: false, title: false, blockDeletes: 0 };
        if (!oldBook || typeof oldBook !== 'object' || !newBook) return kept;
        // koi：用户手动删掉的章，在当前聊天再次自动装订时也不能复活（按该章来源消息的 mid 指纹匹配）。
        const deletedChapterKeys = new Set((Array.isArray(oldBook.koiDeletedChapterKeys) ? oldBook.koiDeletedChapterKeys : []).filter(k => typeof k === 'string'));
        if (deletedChapterKeys.size && Array.isArray(newBook.chapters)) {
            const removedChapters = newBook.chapters.filter(ch => deletedChapterKeys.has(chapterSignature(ch)));
            if (removedChapters.length && removedChapters.length < newBook.chapters.length) {
                const removedMids = new Set();
                const removedBids = new Set();
                for (const ch of removedChapters) {
                    for (const b of (ch.blocks || [])) {
                        if (!b) continue;
                        if (b.mid) removedMids.add(b.mid);
                        if (b.bid) removedBids.add(b.bid);
                    }
                }
                for (const mid of removedMids) {
                    const entry = newBook.versions && newBook.versions[mid];
                    for (const version of (entry && entry.versions) || []) for (const b of (version && version.blocks) || []) if (b && b.bid) removedBids.add(b.bid);
                }
                newBook.chapters = newBook.chapters.filter(ch => !removedChapters.includes(ch));
                renumberAutoTitles(newBook.chapters);
                if (newBook.messageSources && typeof newBook.messageSources === 'object') {
                    for (const mid of removedMids) delete newBook.messageSources[mid];
                    if (!Object.keys(newBook.messageSources).length) delete newBook.messageSources;
                }
                if (newBook.versions && typeof newBook.versions === 'object') {
                    for (const mid of removedMids) delete newBook.versions[mid];
                    if (!Object.keys(newBook.versions).length) delete newBook.versions;
                }
                if (Array.isArray(newBook.annotations)) {
                    newBook.annotations = newBook.annotations.filter(a => a && !annotationSpans(a).some(s => removedBids.has(s.bid)));
                    if (!newBook.annotations.length) delete newBook.annotations;
                }
                if (newBook.blockEdits && typeof newBook.blockEdits === 'object') {
                    for (const bid of removedBids) delete newBook.blockEdits[bid];
                    if (!Object.keys(newBook.blockEdits).length) delete newBook.blockEdits;
                }
                if (Array.isArray(newBook.deletedBlockBids)) {
                    newBook.deletedBlockBids = newBook.deletedBlockBids.filter(bid => !removedBids.has(bid));
                    if (!newBook.deletedBlockBids.length) delete newBook.deletedBlockBids;
                }
                if (Array.isArray(newBook.hiddenUserMids)) {
                    newBook.hiddenUserMids = newBook.hiddenUserMids.filter(mid => !removedMids.has(mid));
                    if (!newBook.hiddenUserMids.length) delete newBook.hiddenUserMids;
                }
            }
            newBook.koiDeletedChapterKeys = Array.from(deletedChapterKeys);
        }
        const newMids = new Set();
        for (const ch of newBook.chapters || []) for (const b of ch.blocks || []) if (b && b.mid) newMids.add(b.mid);
        for (const mid of Object.keys(newBook.versions || {})) newMids.add(mid);

        if (oldBook.versions && newBook.versions) {
            for (const [mid, oldEntry] of Object.entries(oldBook.versions)) {
                const newEntry = newBook.versions[mid];
                if (!newEntry || !oldEntry || !Number.isInteger(oldEntry.selected)) continue;
                const sel = oldEntry.selected;
                if (sel < 0 || sel >= newEntry.versions.length) continue;
                if (newEntry.selected !== sel && applyVersionSelectionToChapters(newBook, mid, sel)) kept.versions++;
            }
        }

        const newBids = new Set();
        for (const ch of newBook.chapters || []) for (const b of ch.blocks || []) if (b && b.bid) newBids.add(b.bid);
        for (const entry of Object.values(newBook.versions || {})) {
            for (const v of (entry && entry.versions) || []) for (const b of (v && v.blocks) || []) if (b && b.bid) newBids.add(b.bid);
        }

        const anns = Array.isArray(newBook.annotations) ? newBook.annotations.slice() : [];
        const annIds = new Set(anns.map(a => a && a.id));
        for (const a of (Array.isArray(oldBook.annotations) ? oldBook.annotations : [])) {
            if (!a || annIds.has(a.id)) continue;
            const spans = annotationSpans(a);
            if (!spans.length || !spans.every(s => s && s.bid && newBids.has(s.bid))) continue;
            anns.push(a);
            annIds.add(a.id);
            kept.annotations++;
        }
        if (anns.length) newBook.annotations = anns;

        const edits = { ...(newBook.blockEdits && typeof newBook.blockEdits === 'object' ? newBook.blockEdits : {}) };
        for (const [bid, edit] of Object.entries(oldBook.blockEdits || {})) {
            if (!edit || typeof edit.x !== 'string' || edits[bid] || !newBids.has(bid)) continue;
            edits[bid] = { x: edit.x };
            kept.blockEdits++;
        }
        if (Object.keys(edits).length) newBook.blockEdits = edits;

        const hidden = new Set(Array.isArray(newBook.hiddenUserMids) ? newBook.hiddenUserMids : []);
        for (const mid of (Array.isArray(oldBook.hiddenUserMids) ? oldBook.hiddenUserMids : [])) {
            if (!mid || hidden.has(mid) || !newMids.has(mid)) continue;
            hidden.add(mid);
            kept.hiddenUserMids++;
        }
        if (hidden.size) newBook.hiddenUserMids = Array.from(hidden);

        // v1.2.3：删除过的正文块只在新书仍存在同一 bid 时继续隐藏（失效的自然消失）
        const deleted = new Set(Array.isArray(newBook.deletedBlockBids) ? newBook.deletedBlockBids : []);
        for (const bid of (Array.isArray(oldBook.deletedBlockBids) ? oldBook.deletedBlockBids : [])) {
            if (!bid || deleted.has(bid) || !newBids.has(bid)) continue;
            deleted.add(bid);
            kept.blockDeletes++;
        }
        if (deleted.size) newBook.deletedBlockBids = Array.from(deleted);

        const oldGroup = (typeof oldBook.groupId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(oldBook.groupId))
            ? oldBook.groupId
            : (oldMeta && typeof oldMeta.groupId === 'string' ? oldMeta.groupId : '');
        if (oldGroup) { newBook.groupId = oldGroup; kept.group = true; }

        if (oldBook.titleCustom === true && oldBook.title) {
            newBook.title = oldBook.title;
            newBook.titleCustom = true;
            kept.title = true;
        }
        return kept;
    }
    function keptReadingSummary(kept) {
        if (!kept) return '';
        const bits = [];
        if (kept.annotations) bits.push(`${kept.annotations} 条划线/备注`);
        if (kept.blockEdits) bits.push(`${kept.blockEdits} 处正文修改`);
        if (kept.hiddenUserMids) bits.push(`${kept.hiddenUserMids} 条隐藏消息`);
        if (kept.versions) bits.push(`${kept.versions} 处版本选择`);
        if (kept.blockDeletes) bits.push(`${kept.blockDeletes} 段正文已删除`);
        if (kept.group) bits.push('分组');
        if (kept.title) bits.push('自定义书名');
        return bits.join('、');
    }
    async function importBook(book) {
        const existing = await metaGet(book.id);
        let kept = null;
        if (existing) {
            const oldBook = await bookGet(book.id);
            const oldSource = oldBook && oldBook.source && oldBook.source.chatId || '';
            const newSource = book.source && book.source.chatId || '';
            // 同名同作者的不同分支（例如同一开场白导出的两条聊天）不能互相覆盖。
            if (oldSource && newSource && oldSource !== newSource) {
                const baseKey = `${book.title || ''}\u0001${book.author || ''}\u0001${newSource}`;
                let id = 'b' + hashStr(baseKey).toString(36);
                let n = 1;
                while (await metaGet(id)) { id = 'b' + hashStr(baseKey + '\u0001' + n).toString(36); n++; }
                const unique = { ...book, id };
                try { applyRenderRulesToBook(unique); } catch (e) { console.warn('自定义渲染规则应用失败', e); }
                await saveBook(unique, { keepAddedAt: false });
                return { isUpdate: false };
            }
            kept = preserveReadingDataOnReimport(oldBook, book, existing);
        }
        // v1.2.6：importBook 收到的若是带原文快照的新书，按当前启用规则即时渲染；关规则后重开会从 messageSources 重建回原文
        try { applyRenderRulesToBook(book); } catch (e) { console.warn('自定义渲染规则应用失败', e); }
        // 用同一个 id 覆盖同一本书时保留 addedAt（见 saveBook）
        await saveBook(book, { keepAddedAt: true });
        return { isUpdate: Boolean(existing), kept };
    }
    /* ── v1.2.6 自定义渲染规则的动态渲染（不再在导入时写死替换结果） ── */
    function getEnabledCustomRenderRules() {
        const ok = r => r && r.disabled !== true && typeof r.findRegex === 'string' && r.findRegex.trim();
        // koi 里尺素不再维护自己的渲染规则：只使用从 SillyTavern Regex 同步来的展示规则。
        return (Array.isArray(state.tavernRenderRules) ? state.tavernRenderRules : []).filter(ok);
    }
    /** 由 koi 传入从酒馆 Regex 扩展同步来的展示规则（只存在内存，不写进本地自定义规则）。 */
    function setTavernRenderRules(raw) {
        state.tavernRenderRules = normalizeCustomRenderRules(Array.isArray(raw) ? raw : []);
        updateRenderRulesSummary();
        return state.tavernRenderRules.length;
    }
    /** 当前启用规则集合的稳定签名：无启用规则为 ''；停用/恢复同一组规则会得到同一签名（渲染块 bid 随之稳定）。 */
    function renderRuleStamp(rules) {
        const enabled = (Array.isArray(rules) ? rules : []).filter(r => r && r.disabled !== true && typeof r.findRegex === 'string' && r.findRegex.trim());
        if (!enabled.length) return '';
        return hashStr(JSON.stringify(enabled.map(r => [r.findRegex, String(r.replaceString ?? ''), Array.isArray(r.placement) ? r.placement.join(',') : '*']))).toString(36);
    }
    /**
     * 把书的 messageSources（清洗后的原文快照）按当前启用的自定义渲染规则重建成块：
     * - 启用规则改写过内容的块用 `mid vN r<规则签名> b<序号>` 的 bid，原书 base 块的 bid 不受影响；
     * - 关掉规则时重建回原 base 块（bid 仍为 `mid vN b<序号>`），原先的划线/修改/删除若挂在 base bid 上会重新生效；
     * - 规则没改写的消息仍用 base bid；源文本和规则都没变（签名相同）时直接跳过。
     * 只处理带 messageSources 的书（v1.2.6 起新导入/重导的）；旧书没有原文快照，保持原样。
     * 返回 true 表示有内容被重建、调用方应保存书。
     */
    function applyRenderRulesToBook(book) {
        if (!book || !book.messageSources || typeof book.messageSources !== 'object') return false;
        const api = window.SrBookChatImport;
        if (!api || typeof api.renderMessageBlocks !== 'function') return false;
        const rules = getEnabledCustomRenderRules();
        const stamp = renderRuleStamp(rules);
        if (String(book.renderRuleStamp || '') === stamp) return false;
        const rebuilt = new Map();
        for (const [mid, src] of Object.entries(book.messageSources)) {
            if (!src || typeof src !== 'object' || !Array.isArray(src.texts) || !src.texts.length) continue;
            const perVersion = src.texts.map((text, vi) => {
                const scopedRules = rules.filter(r => !Array.isArray(r.placement) || !r.placement.length || r.placement.includes(src.user === true ? 1 : 2));
                const res = api.renderMessageBlocks(String(text ?? ''), { user: src.user === true, name: src.name || '我', rules: scopedRules });
                let blocks = Array.isArray(res.blocks) ? res.blocks : [];
                const placeholder = !blocks.length;
                if (placeholder) blocks = [{ t: 'p', x: '（这一版没有正文）' }];
                const scope = res.changed && stamp ? `r${stamp}` : '';
                blocks.forEach((b, bi) => {
                    b.mid = mid;
                    if (src.user === true && !placeholder) b.user = true;
                    b.bid = `${mid}v${vi}${scope}b${bi}`;
                });
                return blocks;
            });
            rebuilt.set(mid, perVersion);
        }
        if (!rebuilt.size) return false;
        let touched = false;
        if (book.versions && typeof book.versions === 'object') {
            for (const [mid, entry] of Object.entries(book.versions)) {
                const perVersion = rebuilt.get(mid);
                if (!perVersion || !entry || !Array.isArray(entry.versions)) continue;
                for (let vi = 0; vi < entry.versions.length && vi < perVersion.length; vi++) {
                    if (!entry.versions[vi] || typeof entry.versions[vi] !== 'object') entry.versions[vi] = {};
                    entry.versions[vi].blocks = perVersion[vi].map(b => ({ ...b }));
                }
                touched = true;
            }
        }
        for (const ch of book.chapters || []) {
            if (!ch || !Array.isArray(ch.blocks)) continue;
            const out = [];
            const seen = new Set();
            for (const b of ch.blocks) {
                const mid = b && typeof b.mid === 'string' ? b.mid : '';
                if (mid && rebuilt.has(mid)) {
                    if (seen.has(mid)) continue;
                    seen.add(mid);
                    const entry = book.versions && book.versions[mid];
                    const vi = entry && Number.isInteger(entry.selected) ? entry.selected : 0;
                    const per = rebuilt.get(mid);
                    const blocks = per[vi] || per[0] || [];
                    for (const nb of blocks) out.push({ ...nb });
                    touched = true;
                } else out.push(b);
            }
            ch.blocks = out;
        }
        book.renderRuleStamp = stamp;
        return touched;
    }
    /* ───────────────────────── 阅读 ───────────────────────── */
    function splitParagraphs(text) {
        return String(text || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    }
    const DIALOGUE_RE = /“[^”]+”|‘[^’]+’|「[^」]+」|『[^』]+』|"[^"]+"/g;
    function appendDialogueText(parent, text) {
        const value = String(text ?? '');
        if (!value) return;
        let last = 0;
        DIALOGUE_RE.lastIndex = 0;
        let match;
        while ((match = DIALOGUE_RE.exec(value))) {
            if (match.index > last) parent.appendChild(document.createTextNode(value.slice(last, match.index)));
            const span = document.createElement('span');
            span.className = 'dialogue';
            span.textContent = match[0];
            parent.appendChild(span);
            last = DIALOGUE_RE.lastIndex;
        }
        if (last < value.length) parent.appendChild(document.createTextNode(value.slice(last)));
    }
    function appendRichToken(parent, token) {
        if (!token || typeof token.x !== 'string' || !token.x) return;
        const classes = [];
        if (token.b) classes.push('md-strong');
        if (token.i) classes.push('md-em');
        if (token.s) classes.push('md-del');
        if (token.code) classes.push('md-code');
        if (token.href) classes.push('md-link');
        if (!classes.length) { appendDialogueText(parent, token.x); return; }
        const node = document.createElement(token.code ? 'code' : 'span');
        node.className = classes.join(' ');
        if (token.href) { node.title = token.href; node.dataset.href = token.href; }
        appendDialogueText(node, token.x);
        parent.appendChild(node);
    }
    function getEffectiveBlock(block) {
        const edits = state.book && state.book.blockEdits;
        const edit = block && block.bid && edits && edits[block.bid];
        if (!edit || typeof edit.x !== 'string') return block;
        let inline;
        if (block.t !== 'code') {
            try {
                const parser = window.SrBookChatImport && window.SrBookChatImport.parseInlineMarkdown;
                if (typeof parser === 'function') inline = parser(edit.x);
            } catch (e) { /* 纯文本回退 */ }
        }
        return { ...block, x: edit.x, inline };
    }
    /** v1.2.8：一章渲染前建一次索引，避免每个段落都遍历整本批注数组；跨段批注按每个片段登记。 */
    function buildAnnotationIndex() {
        const index = new Map();
        const list = state.book && Array.isArray(state.book.annotations) ? state.book.annotations : null;
        if (!list || !list.length) return index;
        for (const ann of list) {
            const spans = annotationSpans(ann);
            for (let spanIndex = 0; spanIndex < spans.length; spanIndex++) {
                const span = spans[spanIndex];
                if (!span || typeof span.bid !== 'string' || !span.bid) continue;
                const key = `${span.bid}#${span.part | 0}`;
                let bucket = index.get(key);
                if (!bucket) { bucket = []; index.set(key, bucket); }
                bucket.push({ ann, span, spanIndex, spanCount: spans.length });
            }
        }
        return index;
    }
    function annotationsForPart(bid, partIndex, text, annotationIndex) {
        if (!bid || !state.book) return [];
        let entries = annotationIndex ? annotationIndex.get(`${bid}#${partIndex | 0}`) : null;
        if (!annotationIndex) {
            entries = [];
            for (const ann of (Array.isArray(state.book.annotations) ? state.book.annotations : [])) {
                const spans = annotationSpans(ann);
                for (let spanIndex = 0; spanIndex < spans.length; spanIndex++) {
                    const span = spans[spanIndex];
                    if (span && span.bid === bid && (span.part | 0) === (partIndex | 0)) entries.push({ ann, span, spanIndex, spanCount: spans.length });
                }
            }
        }
        if (!entries || !entries.length) return [];
        const out = [];
        for (const entry of entries) {
            const { ann, span, spanIndex, spanCount } = entry;
            if (!ann || !span) continue;
            const excerpt = String(span.excerpt || '');
            if (!excerpt) continue;
            let start = -1;
            if (Number.isInteger(span.start) && text.slice(span.start, span.start + excerpt.length) === excerpt) start = span.start;
            else start = text.indexOf(excerpt);
            if (start < 0) continue;
            const hasNote = ann.kind === 'note' && Boolean(String(ann.note || '').trim());
            out.push({ id: ann.id, start, end: start + excerpt.length, note: hasNote, noteEnd: hasNote && spanIndex === spanCount - 1 });
        }
        return out;
    }
    function appendBlockText(parent, text, inline, annotations) {
        const tokens = Array.isArray(inline) && inline.length ? inline.slice() : [{ x: String(text ?? '') }];
        const plain = tokens.map(t => (t && typeof t.x === 'string' ? t.x : '')).join('');
        const dialogue = [];
        DIALOGUE_RE.lastIndex = 0;
        let match;
        while ((match = DIALOGUE_RE.exec(plain))) dialogue.push({ start: match.index, end: match.index + match[0].length });
        const marks = (Array.isArray(annotations) ? annotations : []).filter(a => a.start >= 0 && a.end > a.start && a.start < plain.length)
            .map(a => ({ ...a, end: Math.min(a.end, plain.length) })).sort((a, b) => a.start - b.start || a.end - b.end);
        let offset = 0;
        for (const token of tokens) {
            if (!token || typeof token.x !== 'string' || !token.x) continue;
            const start = offset;
            const end = offset + token.x.length;
            offset = end;
            const classes = [];
            if (token.b) classes.push('md-strong');
            if (token.i) classes.push('md-em');
            if (token.s) classes.push('md-del');
            if (token.code) classes.push('md-code');
            if (token.href) classes.push('md-link');
            let target = parent;
            if (classes.length) {
                target = document.createElement(token.code ? 'code' : 'span');
                target.className = classes.join(' ');
                if (token.href) { target.title = token.href; target.dataset.href = token.href; }
                parent.appendChild(target);
            }
            const cuts = new Set([start, end]);
            for (const r of dialogue) if (r.end > start && r.start < end) { cuts.add(Math.max(start, r.start)); cuts.add(Math.min(end, r.end)); }
            for (const a of marks) if (a.end > start && a.start < end) { cuts.add(Math.max(start, a.start)); cuts.add(Math.min(end, a.end)); }
            const bounds = Array.from(cuts).sort((a, b) => a - b);
            for (let i = 0; i < bounds.length - 1; i++) {
                const a = bounds[i], b = bounds[i + 1];
                if (b <= a) continue;
                const piece = token.x.slice(a - start, b - start);
                let node = document.createTextNode(piece);
                if (dialogue.some(r => r.start <= a && r.end >= b)) {
                    const span = document.createElement('span');
                    span.className = 'dialogue';
                    span.appendChild(node);
                    node = span;
                }
                const active = marks.filter(mark => mark.start <= a && mark.end >= b);
                for (const mark of active) {
                    const span = document.createElement('span');
                    span.className = 'underline-mark' + (mark.note ? ' is-note' : '');
                    span.dataset.annId = mark.id;
                    if (mark.note && mark.noteEnd && mark.end === b) span.classList.add('has-note-end');
                    span.appendChild(node);
                    node = span;
                }
                target.appendChild(node);
            }
        }
    }
    function sliceReaderInline(tokens, start, length) {
        const out = [];
        if (!Array.isArray(tokens) || length <= 0) return out;
        const end = start + length;
        let at = 0;
        for (const token of tokens) {
            if (!token || typeof token.x !== 'string') continue;
            const tokenStart = at;
            const tokenEnd = at + token.x.length;
            at = tokenEnd;
            const a = Math.max(start, tokenStart);
            const b = Math.min(end, tokenEnd);
            if (b > a) out.push({ ...token, x: token.x.slice(a - tokenStart, b - tokenStart) });
        }
        return out;
    }
    function blockParagraphs(block) {
        const parts = splitParagraphs(block.x);
        if (!parts.length) parts.push(block.x);
        if (!Array.isArray(block.inline) || !block.inline.length) return parts.map((text, index) => ({ text, inline: null, index }));
        const out = [];
        let cursor = 0;
        for (const text of parts) {
            const idx = block.x.indexOf(text, cursor);
            const index = out.length;
            if (idx < 0) { out.push({ text, inline: null, index }); continue; }
            out.push({ text, inline: sliceReaderInline(block.inline, idx, text.length), index });
            cursor = idx + text.length;
        }
        return out;
    }
    function isUserMidHidden(mid) {
        return Boolean(mid && state.book && Array.isArray(state.book.hiddenUserMids) && state.book.hiddenUserMids.includes(mid));
    }
    function buildHiddenUserPlaceholder(mid) {
        const box = document.createElement('div');
        box.className = 'user-hidden-placeholder';
        box.dataset.mid = mid;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'user-show-btn user-hidden-bar';
        btn.dataset.mid = mid;
        btn.dataset.line = state.settings.hiddenUserLine || 'solid';
        btn.setAttribute('aria-label', '展开隐藏的用户消息');
        const leftLine = document.createElement('span');
        leftLine.className = 'hidden-bar-line';
        leftLine.setAttribute('aria-hidden', 'true');
        const mark = document.createElement('span');
        mark.className = 'hidden-bar-mark';
        mark.setAttribute('aria-hidden', 'true');
        const customMark = String(state.settings.hiddenUserMark || '').trim();
        if (customMark) { mark.classList.add('has-text'); mark.textContent = customMark.slice(0, 12); }
        const rightLine = document.createElement('span');
        rightLine.className = 'hidden-bar-line';
        rightLine.setAttribute('aria-hidden', 'true');
        btn.append(leftLine, mark, rightLine);
        box.appendChild(btn);
        return box;
    }
    function sanitizeCustomHtml(html) {
        const doc = new DOMParser().parseFromString('<div id="custom-html-root">' + String(html ?? '') + '</div>', 'text/html');
        const root = doc.getElementById('custom-html-root');
        if (!root) return '';
        const allowed = new Set(['DIV', 'SPAN', 'P', 'BR', 'HR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'SMALL', 'SUB', 'SUP', 'DETAILS', 'SUMMARY', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'PRE', 'CODE', 'CENTER']);
        const drop = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'BASE', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION', 'AUDIO', 'VIDEO', 'SOURCE', 'CANVAS', 'SVG']);
        const cleanAttrs = el => {
            for (const attr of [...el.attributes]) {
                const name = attr.name.toLowerCase();
                if (name.startsWith('on')) { el.removeAttribute(attr.name); continue; }
                if (name === 'style') {
                    const v = attr.value;
                    if (/url\s*\(|expression\s*\(|javascript:|@import|position\s*:\s*fixed|-moz-binding|behavior\s*:/i.test(v)) el.removeAttribute('style');
                    continue;
                }
                if (!['title', 'colspan', 'rowspan', 'open', 'align', 'valign', 'width', 'height'].includes(name)) el.removeAttribute(attr.name);
            }
        };
        const walk = el => {
            for (const node of [...el.children]) {
                if (drop.has(node.tagName)) { node.remove(); continue; }
                if (!allowed.has(node.tagName)) {
                    const parent = node.parentNode;
                    const kids = [...node.childNodes];
                    for (const k of kids) parent.insertBefore(k, node);
                    node.remove();
                    for (const k of kids) if (k.nodeType === 1) walk(k);
                    continue;
                }
                cleanAttrs(node);
                walk(node);
            }
        };
        walk(root);
        return root.innerHTML;
    }
    function buildCustomHtmlBlock(html) {
        const wrap = document.createElement('div');
        wrap.className = 'custom-html-block';
        wrap.innerHTML = sanitizeCustomHtml(html);
        return wrap;
    }
    function buildCardBlock(card) {
        if (!card) return document.createDocumentFragment();
        const wrap = document.createElement('section');
        wrap.className = 'rp-card rp-card-' + card.type;
        const add = (parent, tag, cls, text) => {
            const el = document.createElement(tag);
            if (cls) el.className = cls;
            if (text !== undefined && text !== null) el.textContent = String(text);
            parent.appendChild(el);
            return el;
        };
        const avatar = (parent, char, color, small) => {
            const el = add(parent, 'span', 'rp-avatar' + (small ? ' rp-avatar-small' : ''), char || '·');
            if (/^#[0-9a-f]{3,8}$/i.test(String(color || ''))) el.style.backgroundColor = color;
            return el;
        };
        const head = add(wrap, 'div', 'rp-card-head');
        if (card.type === 'moments') {
            add(head, 'span', 'rp-card-title', '朋友圈');
            add(head, 'span', 'rp-more', '···');
            const post = add(wrap, 'div', 'rp-post');
            const row = add(post, 'div', 'rp-person');
            avatar(row, card.avatarChar, card.avatarColor);
            const who = add(row, 'div', 'rp-who');
            add(who, 'div', 'rp-name', card.author);
            add(who, 'div', 'rp-time', card.time);
            add(post, 'div', 'rp-content', card.content);
            if (card.likes) add(post, 'div', 'rp-likes', '♡ ' + card.likes);
            if (Array.isArray(card.comments) && card.comments.length) {
                const list = add(wrap, 'div', 'rp-comments');
                for (const c of card.comments) {
                    const line = add(list, 'div', 'rp-comment');
                    add(line, 'span', 'rp-comment-name', (c.name || '') + '：');
                    add(line, 'span', 'rp-comment-body', c.content || '');
                }
            }
            return wrap;
        }
        if (card.type === 'weibo') {
            add(head, 'span', 'rp-card-title', '🔥 微博热搜榜');
            add(head, 'span', 'rp-meta', '刚刚更新');
            const hotList = add(wrap, 'ol', 'rp-hot-list');
            (card.hot || []).forEach((text, i) => {
                const li = add(hotList, 'li', 'rp-hot-item');
                add(li, 'span', 'rp-hot-rank', String(i + 1));
                add(li, 'span', 'rp-hot-text', text);
                if (i < 2) add(li, 'span', 'rp-hot-tag', i === 0 ? '爆' : '热');
            });
            const main = card.main || {};
            const post = add(wrap, 'div', 'rp-post rp-weibo-post');
            const row = add(post, 'div', 'rp-person');
            avatar(row, main.avatarChar, main.avatarColor);
            const who = add(row, 'div', 'rp-who');
            add(who, 'div', 'rp-name', main.name);
            add(who, 'div', 'rp-time', main.time);
            add(post, 'div', 'rp-content', main.content);
            const stats = add(post, 'div', 'rp-stats');
            add(stats, 'span', '', '转发 ' + (main.reposts || '0'));
            add(stats, 'span', '', '评论 ' + (main.comments || '0'));
            add(stats, 'span', '', '点赞 ' + (main.likes || '0'));
            if (Array.isArray(card.comments) && card.comments.length) {
                add(wrap, 'div', 'rp-section-label', '热门评论');
                const list = add(wrap, 'div', 'rp-comments');
                for (const c of card.comments) {
                    const item = add(list, 'div', 'rp-comment-row');
                    avatar(item, c.avatarChar, c.avatarColor, true);
                    const body = add(item, 'div', 'rp-comment-main');
                    const line = add(body, 'div', 'rp-comment');
                    add(line, 'span', 'rp-comment-name', '@' + (c.name || ''));
                    add(line, 'span', 'rp-comment-body', '：' + (c.content || ''));
                    add(body, 'div', 'rp-comment-meta', `${c.time || ''} · 赞 ${c.likes || '0'}`);
                }
            }
            return wrap;
        }
        if (card.type === 'chat') {
            add(head, 'span', 'rp-card-title', card.contact || '微信');
            const log = add(wrap, 'div', 'rp-chat-log');
            for (const m of (card.messages || [])) {
                const row = add(log, 'div', 'rp-msg ' + (m.from === 'me' ? 'rp-msg-me' : 'rp-msg-them'));
                if (m.from !== 'me') add(row, 'span', 'rp-avatar rp-avatar-small rp-fixed-avatar', '◉');
                add(row, 'div', 'rp-bubble', m.text);
                if (m.from === 'me') add(row, 'span', 'rp-avatar rp-avatar-small rp-fixed-avatar rp-avatar-me', '◎');
            }
            return wrap;
        }
        if (card.type === 'groupchat') {
            add(head, 'span', 'rp-card-title', card.groupName || '微信群聊');
            add(head, 'span', 'rp-meta', `(${card.memberCount || ''})`);
            const log = add(wrap, 'div', 'rp-chat-log rp-group-log');
            for (const m of (card.messages || [])) {
                const row = add(log, 'div', 'rp-msg ' + (m.from === 'me' ? 'rp-msg-me' : 'rp-msg-them'));
                if (m.from !== 'me') {
                    avatar(row, m.avatarChar, m.avatarColor, true);
                    const body = add(row, 'div', 'rp-group-body');
                    add(body, 'div', 'rp-group-name', m.name || '');
                    add(body, 'div', 'rp-bubble', m.content);
                } else {
                    add(row, 'div', 'rp-bubble', m.content);
                    avatar(row, m.avatarChar, m.avatarColor, true);
                }
            }
            return wrap;
        }
        if (card.type === 'forum') {
            add(head, 'span', 'rp-card-title', '论坛');
            add(head, 'span', 'rp-meta', '今日热帖');
            const post = add(wrap, 'div', 'rp-post');
            const row = add(post, 'div', 'rp-person');
            avatar(row, card.avatarChar, card.avatarColor);
            const who = add(row, 'div', 'rp-who');
            add(who, 'div', 'rp-name', card.author);
            add(who, 'div', 'rp-time', card.time);
            add(post, 'div', 'rp-forum-title', card.title);
            add(post, 'div', 'rp-content', card.body);
            const stats = add(post, 'div', 'rp-stats');
            add(stats, 'span', '', '👍 ' + (card.likes || '0'));
            add(stats, 'span', '', '👎 ' + (card.dislikes || '0'));
            add(stats, 'span', '', '💬 ' + (card.repliesCount || '0'));
            if (Array.isArray(card.replies) && card.replies.length) {
                add(wrap, 'div', 'rp-section-label', '最新回复');
                const list = add(wrap, 'div', 'rp-comments');
                for (const r of card.replies) {
                    const item = add(list, 'div', 'rp-comment-row');
                    avatar(item, r.avatarChar, r.avatarColor, true);
                    const body = add(item, 'div', 'rp-comment-main');
                    const line = add(body, 'div', 'rp-reply-head');
                    add(line, 'span', 'rp-comment-name', r.name || '');
                    add(line, 'span', 'rp-floor', '#' + (r.floor || ''));
                    add(body, 'div', 'rp-comment-body', r.content || '');
                }
            }
            return wrap;
        }
        return document.createDocumentFragment();
    }
    function buildInlineVersionMark(mid, entry) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'inline-version-mark';
        btn.dataset.mid = mid;
        const len = entry && entry.versions ? entry.versions.length : 0;
        const current = entry && Number.isInteger(entry.selected) ? entry.selected : 0;
        btn.setAttribute('aria-label', `切换版本，当前第 ${current + 1} / ${len} 版`);
        btn.title = `当前第 ${current + 1} / ${len} 版，点一下切换`;
        const tpl = String(state.settings.versionMark || '⁂');
        btn.textContent = tpl.replace(/\{current\}/g, String(current + 1)).replace(/\{total\}/g, String(len)) || '⁂';
        return btn;
    }
    function buildChapterFragment(ch, idx) {
        const frag = document.createDocumentFragment();
        const annotationIndex = buildAnnotationIndex();
        const chapterTitle = getChapterTitle(ch, idx);
        const rawChapterTitle = String(ch && ch.title || '').trim();
        const firstHeading = chapterHeadingTitle(ch);
        const autoChapterTitle = !rawChapterTitle || rawChapterTitle === '未命名' || rawChapterTitle === '序章' || /^第\s*\d+\s*章$/.test(rawChapterTitle) || (firstHeading && rawChapterTitle === firstHeading);
        let suppressedAutoHeading = false;
        const h2 = document.createElement('h2');
        h2.className = 'chapter-title';
        h2.textContent = chapterTitle;
        h2.dataset.chapterNo = String(getChapterDisplayNo(ch, idx));
        frag.appendChild(h2);

        const seenUserMids = new Set();
        const hiddenPlaceholders = new Set();
        const userMids = new Set();
        for (const b of ch.blocks) {
            if (!b || !b.mid || isBlockDeleted(b)) continue;
            if (b.user === true || b.t === 'u' || (state.book?.versions?.[b.mid]?.user === true)) userMids.add(b.mid);
        }
        const versionMarksShown = new Set();
        for (const b of ch.blocks) {
            // v1.2.3：已删除的正文块（软删除，原数据保留）不参与渲染、隐藏条/版本标记与用户消息提示
            if (!b || isBlockDeleted(b)) continue;
            const isUserBlock = Boolean(b.mid && userMids.has(b.mid));
            if (isUserBlock && state.settings.showUserMessages === false) continue;
            if (b.mid && isUserMidHidden(b.mid)) {
                if (!hiddenPlaceholders.has(b.mid)) {
                    hiddenPlaceholders.add(b.mid);
                    frag.appendChild(buildHiddenUserPlaceholder(b.mid));
                }
                continue;
            }
            if (b.mid && !versionMarksShown.has(b.mid)) {
                const entry = state.book && state.book.versions && state.book.versions[b.mid];
                if (entry && Array.isArray(entry.versions) && entry.versions.length > 1) {
                    versionMarksShown.add(b.mid);
                    frag.appendChild(buildInlineVersionMark(b.mid, entry));
                }
            }
            if (b.t === 'hr') {
                // v1.2.1：正文分割线默认不渲染（书里的 hr 数据保留，设置「显示正文分割线」打开后恢复显示）
                if (state.settings.showDividers !== true) continue;
                frag.appendChild(document.createElement('hr'));
                continue;
            }
            if (b.t === 'card') {
                const cardEl = buildCardBlock(b.card);
                if (typeof b.bid === 'string') cardEl.dataset.bid = b.bid;
                frag.appendChild(cardEl);
                continue;
            }
            if (b.t === 'html') {
                const htmlEl = buildCustomHtmlBlock(b.html);
                if (typeof b.bid === 'string') htmlEl.dataset.bid = b.bid;
                frag.appendChild(htmlEl);
                continue;
            }
            const eb = getEffectiveBlock(b);
            const bid = typeof b.bid === 'string' ? b.bid : '';
            const tagBlock = el => { if (bid) { el.dataset.editKey = `${bid}#0`; el.dataset.bid = bid; } return el; };
            if (b.t === 'u') {
                const box = document.createElement('div');
                box.className = 'me-block' + (state.settings.showUserName === false ? ' no-name' : '');
                // v1.2.5：名字与「隐藏」同处右上角的一行（名字在左、「隐藏」在右），不再绝对定位盖在正文上
                const head = document.createElement('div');
                head.className = 'me-head';
                const name = document.createElement('div');
                name.className = 'me-name';
                name.textContent = eb.name || '我';
                if (state.settings.showUserName === false) name.hidden = true;
                head.appendChild(name);
                if (b.mid && !seenUserMids.has(b.mid)) {
                    seenUserMids.add(b.mid);
                    const hideBtn = document.createElement('button');
                    hideBtn.type = 'button';
                    hideBtn.className = 'user-hide-btn';
                    hideBtn.dataset.mid = b.mid;
                    hideBtn.setAttribute('aria-label', '隐藏这条用户消息');
                    hideBtn.textContent = '隐藏';
                    head.appendChild(hideBtn);
                }
                box.appendChild(head);
                for (const part of blockParagraphs(eb)) {
                    const p = document.createElement('p');
                    if (bid) {
                        const key = `${bid}#${part.index}`;
                        p.dataset.annKey = key;
                        p.dataset.editKey = key;
                        p.dataset.bid = bid;
                    }
                    appendBlockText(p, part.text, part.inline, annotationsForPart(bid, part.index, part.text, annotationIndex));
                    box.appendChild(p);
                }
                frag.appendChild(box);
            } else if (b.t === 'h') {
                if (!suppressedAutoHeading && autoChapterTitle && String(eb.x || '').replace(/\s+/g, ' ').trim().slice(0, 80) === chapterTitle) { suppressedAutoHeading = true; continue; }
                const h = document.createElement('h3');
                tagBlock(h);
                if (bid) h.dataset.annKey = `${bid}#0`;
                appendBlockText(h, eb.x, eb.inline, annotationsForPart(bid, 0, eb.x, annotationIndex));
                frag.appendChild(h);
            } else if (b.t === 'q') {
                const quote = document.createElement('blockquote');
                for (const part of blockParagraphs(eb)) {
                    const p = document.createElement('p');
                    if (bid) {
                        const key = `${bid}#${part.index}`;
                        p.dataset.annKey = key;
                        p.dataset.editKey = key;
                        p.dataset.bid = bid;
                    }
                    appendBlockText(p, part.text, part.inline, annotationsForPart(bid, part.index, part.text, annotationIndex));
                    quote.appendChild(p);
                }
                frag.appendChild(quote);
            } else if (b.t === 'code') {
                const pre = document.createElement('pre');
                pre.textContent = eb.x;
                tagBlock(pre);
                frag.appendChild(pre);
            } else {
                const p = document.createElement('p');
                tagBlock(p);
                if (bid) p.dataset.annKey = `${bid}#0`;
                appendBlockText(p, eb.x, eb.inline, annotationsForPart(bid, 0, eb.x, annotationIndex));
                frag.appendChild(p);
            }
        }
        return frag;
    }

    /* ── 分页 / 翻页共用的工具 ── */
    function prefersReducedMotion() {
        try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
    }
    function animMs(ms) { return prefersReducedMotion() ? 1 : ms; }
    function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

    function clearPageTransients() {
        const vp = $('pageViewport');
        if (!vp) return;
        vp.querySelectorAll('.page-underlay').forEach(n => n.remove());
        const stage = $('curlStage');
        if (!stage) return;
        stage.hidden = true;
        stage.style.visibility = '';
        const sheet = $('curlSheet');
        const content = $('curlSheetContent');
        const back = $('curlBack');
        if (sheet) {
            sheet.style.transition = 'none';
            sheet.style.clipPath = '';
        }
        if (content) content.replaceChildren();
        if (back) {
            back.style.transition = 'none';
            back.style.clipPath = '';
        }
    }

    /** p=0：当前页完整盖在上面；p→1：斜折线向左走，纸背从左下角卷起，露出底下的下一页。 */
    function setCurlProgress(tr, p) {
        const width = tr.width || state.pageWidth || 360;
        const height = tr.height || (tr.height = $('pageViewport').clientHeight || 1);
        const q = clamp(Number(p) || 0, 0, 1);
        tr.progress = q;
        // 折线随进度轻微倾斜（中段最斜），起止两端回到直线，避免初始/落定时露出缺口。
        const baseFold = width * (1 - q);
        const tilt = width * 0.18 * Math.sin(Math.PI * q);
        const topFold = clamp(baseFold + tilt, 0, width);
        const bottomFold = clamp(baseFold - tilt, 0, width);
        tr.sheet.style.clipPath = `polygon(0px 0px, ${topFold.toFixed(2)}px 0px, ${bottomFold.toFixed(2)}px ${height}px, 0px ${height}px)`;
        const topLeft = 2 * topFold - width;
        const bottomLeft = 2 * bottomFold - width;
        tr.back.style.clipPath = `polygon(${topLeft.toFixed(2)}px 0px, ${topFold.toFixed(2)}px 0px, ${bottomFold.toFixed(2)}px ${height}px, ${bottomLeft.toFixed(2)}px ${height}px)`;
    }

    /** 拖拽松手/程序化翻页：两层 clip-path 同步走 CSS 过渡，纸背的投影由父层的 drop-shadow 自动跟随。 */
    function animateCurlProgress(tr, toProgress, duration) {
        const total = animMs(duration);
        const to = clamp(toProgress, 0, 1);
        void tr.sheet.offsetWidth;
        const easing = 'cubic-bezier(.22,.61,.36,1)';
        tr.sheet.style.transition = `clip-path ${total}ms ${easing}`;
        tr.back.style.transition = `clip-path ${total}ms ${easing}`;
        setCurlProgress(tr, to);
        return sleep(total + 36).then(() => {
            setCurlProgress(tr, to);
        });
    }

    function prepareColumnStyle(flow, width) {
        flow.style.columnWidth = Math.max(120, width - PAGE_GAP) + 'px';
        flow.style.columnGap = PAGE_GAP + 'px';
        flow.style.transition = 'none';
    }
    function countFlowPages(flow, width) {
        return Math.max(1, Math.round(flow.scrollWidth / Math.max(1, width)));
    }
    function buildChapterFlow(chapterIdx) {
        const flow = document.createElement('div');
        flow.className = 'page-flow chapter-article';
        flow.replaceChildren(buildChapterFragment(state.book.chapters[chapterIdx], chapterIdx));
        return flow;
    }
    function cloneBaseFlow() {
        const clone = $('pageFlow').cloneNode(true);
        clone.removeAttribute('id');
        clone.style.transition = 'none';
        return clone;
    }
    function setFlowX(flow, x, { animate = false, duration = 300 } = {}) {
        const ms = animMs(duration);
        flow.style.transition = animate ? `transform ${ms}ms cubic-bezier(.2,.72,.25,1)` : 'none';
        flow.style.transform = `translate3d(${x}px,0,0)`;
    }
    /** 滚动宽度比整数页略短（列末尾差一点 padding），补上尾部让最后一页也能对齐。 */
    function syncPageScrollTail(flow, width) {
        const tail = $('pageScrollTail');
        if (!tail) return;
        if (state.settings.mode !== 'slide') { tail.hidden = true; return; }
        const missing = Math.max(0, state.pageCount * width - flow.scrollWidth);
        tail.hidden = missing <= 0;
        tail.style.left = (slideOrigin + flow.scrollWidth) + 'px';
        tail.style.width = missing + 'px';
    }
    function slidePageLeft(page) {
        return slideOrigin + (Number(page) || 0) * state.pageWidth;
    }
    function clearSlideNeighbors() {
        if (slideNeighborTimer) { clearTimeout(slideNeighborTimer); slideNeighborTimer = 0; }
        if (slideNeighborIdle) {
            try { if (typeof cancelIdleCallback === 'function') cancelIdleCallback(slideNeighborIdle); } catch (e) { /* ignore */ }
            slideNeighborIdle = 0;
        }
        if (slideWindow) {
            if (slideWindow.prev) slideWindow.prev.flow.remove();
            if (slideWindow.next) slideWindow.next.flow.remove();
        }
        slideWindow = null;
        slideOrigin = 0;
        const flow = $('pageFlow');
        if (flow) {
            flow.style.left = '';
            flow.style.right = '';
            flow.style.width = '';
            flow.removeAttribute('aria-hidden');
        }
    }
    function slideWindowMatches() {
        return Boolean(slideWindow && state.book && slideWindow.session === state.session && slideWindow.book === state.book &&
            slideWindow.chapter === state.chapter && slideWindow.width === state.pageWidth && slideWindow.book === state.book);
    }
    function slideNeighborReady(dir) {
        return slideWindowMatches() && Boolean(dir === 'next' ? slideWindow.next : slideWindow.prev);
    }
    function fillSlideNeighbors() {
        if (state.settings.mode !== 'slide' || !state.book || $('readerView').hidden || $('readerPaged').hidden) return false;
        if (!slideWindowMatches()) return false;
        const vp = $('pageViewport');
        const tail = $('pageScrollTail');
        const width = state.pageWidth;
        const total = state.book.chapters.length;
        let built = false;
        const add = (dir) => {
            const idx = state.chapter + (dir === 'next' ? 1 : -1);
            if (idx < 0 || idx >= total) return;
            if (dir === 'next' ? slideWindow.next : slideWindow.prev) return;
            const flow = buildChapterFlow(idx);
            flow.removeAttribute('id');
            flow.setAttribute('aria-hidden', 'true');
            prepareColumnStyle(flow, width);
            flow.style.right = 'auto';
            flow.style.width = width + 'px';
            flow.style.left = (dir === 'next' ? slideOrigin + state.pageCount * width : 0) + 'px';
            vp.insertBefore(flow, tail || null);
            const pages = countFlowPages(flow, width);
            if (dir === 'prev') {
                const left = slideOrigin - pages * width;
                if (left < 0) { flow.remove(); return; }
                flow.style.left = left + 'px';
            } else if (slideOrigin + state.pageCount * width + pages * width > 30000000) {
                flow.remove();
                return;
            }
            slideWindow[dir] = { flow, pages, chapter: idx };
            built = true;
        };
        add('next');
        add('prev');
        return built;
    }
    function cancelSlideNeighborSchedule() {
        if (slideNeighborTimer) { clearTimeout(slideNeighborTimer); slideNeighborTimer = 0; }
        if (slideNeighborIdle) {
            try { if (typeof cancelIdleCallback === 'function') cancelIdleCallback(slideNeighborIdle); } catch (e) { /* ignore */ }
            slideNeighborIdle = 0;
        }
    }
    function scheduleSlideNeighbors(force = false) {
        if (state.settings.mode !== 'slide' || !state.book || $('readerView').hidden || $('readerPaged').hidden) return;
        const wantsNext = state.chapter < state.book.chapters.length - 1;
        const wantsPrev = state.chapter > 0;
        if (slideWindowMatches() && Boolean(slideWindow.next) === wantsNext && Boolean(slideWindow.prev) === wantsPrev) return;
        if (!force && (slideNeighborTimer || slideNeighborIdle)) return;
        if (force) cancelSlideNeighborSchedule();
        const session = state.session, book = state.book, chapter = state.chapter;
        slideNeighborTimer = setTimeout(() => {
            slideNeighborTimer = 0;
            if (state.settings.mode !== 'slide' || !state.book || state.session !== session || state.book !== book || state.chapter !== chapter || $('readerView').hidden || $('readerPaged').hidden) return;
            if (state.animating || gesture) { scheduleSlideNeighbors(); return; }
            const run = () => {
                slideNeighborIdle = 0;
                if (state.settings.mode !== 'slide' || !state.book || state.session !== session || state.book !== book || state.chapter !== chapter || $('readerView').hidden || $('readerPaged').hidden) return;
                if (state.animating || gesture) { scheduleSlideNeighbors(); return; }
                fillSlideNeighbors();
            };
            if (typeof requestIdleCallback === 'function') slideNeighborIdle = requestIdleCallback(run, { timeout: 900 });
            else slideNeighborTimer = setTimeout(run, 80);
        }, 260);
    }
    function animateSlideScrollTo(left) {
        const vp = $('pageViewport');
        const max = Math.max(0, vp.scrollWidth - vp.clientWidth);
        const target = clamp(Number(left) || 0, 0, max);
        const start = vp.scrollLeft;
        if (prefersReducedMotion() || Math.abs(start - target) < 0.5) {
            vp.scrollLeft = target;
            return Promise.resolve();
        }
        const duration = 300;
        return new Promise(resolve => {
            const startedAt = performance.now();
            const tick = now => {
                const p = clamp((now - startedAt) / duration, 0, 1);
                const eased = 1 - Math.pow(1 - p, 3);
                vp.scrollLeft = start + (target - start) * eased;
                if (p < 1) requestAnimationFrame(tick);
                else { vp.scrollLeft = target; resolve(); }
            };
            requestAnimationFrame(tick);
        });
    }
    function commitSlidePage(page) {
        const width = state.pageWidth;
        state.page = clamp(Math.floor(Number(page) || 0), 0, state.pageCount - 1);
        const vp = $('pageViewport');
        const left = slidePageLeft(state.page);
        if (Math.abs(vp.scrollLeft - left) > 0.5) vp.scrollLeft = left;
        updatePagedChrome();
        updateProgressUI();
        saveProgressNow();
        scheduleSlideNeighbors();
    }
    async function animateSlideCrossChapter(dir, session) {
        if (!slideNeighborReady(dir) || !state.book) return null;
        const target = dir === 'next' ? slideWindow.next : slideWindow.prev;
        if (!target || target.chapter !== state.chapter + (dir === 'next' ? 1 : -1)) return null;
        const left = dir === 'next' ? slideOrigin + state.pageCount * state.pageWidth : slideOrigin - state.pageWidth;
        await animateSlideScrollTo(left);
        if (session !== state.session || !state.book || !slideNeighborReady(dir)) return null;
        return promoteSlideNeighbor(dir);
    }
    function promoteSlideNeighbor(dir) {
        if (!slideNeighborReady(dir)) return false;
        const win = slideWindow;
        const target = dir === 'next' ? win.next : win.prev;
        const oldFlow = $('pageFlow');
        if (!oldFlow || !target) return false;
        const oldPages = state.pageCount;
        const oldChapter = state.chapter;
        const oldOrigin = slideOrigin;
        const width = state.pageWidth;
        if (dir === 'next') {
            if (win.prev) win.prev.flow.remove();
            oldFlow.removeAttribute('id');
            oldFlow.setAttribute('aria-hidden', 'true');
            target.flow.id = 'pageFlow';
            target.flow.removeAttribute('aria-hidden');
            slideOrigin = oldOrigin + oldPages * width;
            state.chapter = target.chapter;
            state.page = 0;
            state.pageCount = target.pages;
            slideWindow = { ...win, chapter: target.chapter, prev: { flow: oldFlow, pages: oldPages, chapter: oldChapter }, next: null };
        } else {
            if (win.next) win.next.flow.remove();
            oldFlow.removeAttribute('id');
            oldFlow.setAttribute('aria-hidden', 'true');
            target.flow.id = 'pageFlow';
            target.flow.removeAttribute('aria-hidden');
            slideOrigin = oldOrigin - target.pages * width;
            state.chapter = target.chapter;
            state.page = target.pages - 1;
            state.pageCount = target.pages;
            slideWindow = { ...win, chapter: target.chapter, prev: null, next: { flow: oldFlow, pages: oldPages, chapter: oldChapter } };
        }
        state.pageWidth = width;
        state.pageScrollWidth = target.flow.scrollWidth;
        syncPageScrollTail(target.flow, width);
        $('pageViewport').scrollLeft = slidePageLeft(state.page);
        dismissSelection();
        const total = state.book.chapters.length;
        const idx = state.chapter;
        $('readerChapterMini').textContent = `第 ${idx + 1} / ${total} 章`;
        $('chapterPos').textContent = `${idx + 1} / ${total}`;
        $('prevChapter').disabled = idx <= 0;
        $('nextChapter').disabled = idx >= total - 1;
        $('prevChapterBar').disabled = idx <= 0;
        $('nextChapterBar').disabled = idx >= total - 1;
        updateTocActive();
        updateCornerInfo();
        updateVersionButton();
        updateProgressUI();
        saveProgressNow();
        scheduleSlideNeighbors(true);
        return true;
    }

    /** 按当前纸面宽度重新分列（更改字号/行距/旋转后也会走这里），并回到 ratio 对应的页。 */
    function layoutPaged({ ratio = 0, page = null } = {}) {
        if (!state.book) return;
        clearSlideNeighbors();
        const vp = $('pageViewport');
        const flow = $('pageFlow');
        let width = Math.floor(vp.clientWidth || 0);
        if (width < 40) width = Math.floor(window.innerWidth || 360);
        state.pageWidth = width;
        prepareColumnStyle(flow, width);
        state.pageScrollWidth = flow.scrollWidth;
        state.pageCount = countFlowPages(flow, width);
        let p = page;
        if (p == null || !Number.isFinite(Number(p))) {
            p = Math.round(clamp(ratio, 0, 1) * (state.pageCount - 1));
        }
        state.page = clamp(Math.floor(Number(p) || 0), 0, state.pageCount - 1);
        flow.style.clipPath = '';
        slideWindow = { session: state.session, book: state.book, width, chapter: state.chapter, prev: null, next: null };
        if (state.settings.mode === 'slide') {
            slideOrigin = SLIDE_NEIGHBOR_PAD_PAGES * width;
            flow.style.transition = 'none';
            flow.style.transform = 'none';
            flow.style.left = slideOrigin + 'px';
            flow.style.right = 'auto';
            flow.style.width = width + 'px';
            syncPageScrollTail(flow, width);
            vp.scrollLeft = slidePageLeft(state.page);
        } else {
            vp.scrollLeft = 0;
            setFlowX(flow, -state.page * width);
            syncPageScrollTail(flow, width);
        }
        updatePagedChrome();
        updateProgressUI();
        scheduleSlideNeighbors();
    }
    function updatePagedChrome() {
        if (!state.book) return;
        const total = state.book.chapters.length;
        const p = Math.min(state.page + 1, state.pageCount);
        $('readerChapterMini').textContent = `第 ${state.chapter + 1} / ${total} 章 · ${p} / ${state.pageCount} 页`;
    }
    function updateProgressUI() {
        if (!state.book) return;
        const ratio = currentReadingRatio();
        const overall = (state.chapter + ratio) / Math.max(1, state.book.chapters.length);
        const width = (clamp(overall, 0, 1) * 100).toFixed(2) + '%';
        const fill = $('progressFill');
        if (fill && fill.style.width !== width) fill.style.width = width;
        updateCornerInfo(ratio);
        updateBookmarkUI(ratio);
    }

    /* ── 沉浸阅读的四角信息：书名 / 时间+电量 / 章节名 / 阅读进度 ── */
    function updateCornerClock() {
        const d = new Date();
        const el = $('cornerClock');
        if (el) el.textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    function paintCornerBattery() {
        const fill = $('cornerBatteryFill');
        const text = $('cornerBatteryText');
        if (!fill || !text) return;
        if (batteryPercent == null) {
            fill.style.width = '0%';
            text.textContent = '--%';
            return;
        }
        const pct = clamp(Math.round(Number(batteryPercent) || 0), 0, 100);
        fill.style.width = pct + '%';
        text.textContent = pct + '%';
    }
    function refreshBattery() {
        try {
            const native = window.SrBookNative;
            if (native && typeof native.getBatteryPercent === 'function') {
                const level = Number(native.getBatteryPercent());
                if (Number.isFinite(level) && level >= 0) {
                    batteryPercent = level;
                    paintCornerBattery();
                    return;
                }
            }
        } catch (e) { /* 浏览器或旧壳没有电量桥 */ }
        try {
            if (navigator.getBattery) {
                navigator.getBattery().then(b => {
                    batteryPercent = Math.round(b.level * 100);
                    paintCornerBattery();
                    if (!batteryListening) {
                        batteryListening = true;
                        b.addEventListener('levelchange', () => {
                            batteryPercent = Math.round(b.level * 100);
                            paintCornerBattery();
                        });
                    }
                }).catch(() => {});
            }
        } catch (e) { /* ignore */ }
    }
    let cornerTitleCache = null;
    function updateCornerInfo(ratioOverride) {
        if (!state.book) return;
        const total = state.book.chapters.length;
        const ch = state.book.chapters[state.chapter];
        const regex = state.chapterTitleRegex || '';
        // v1.2.8：滚动每帧都调用；书的对象/章节/章名正则没变时复用标题解析结果，
        // 不再每帧把整章文本 join 起来跑章节名正则。编辑/重命名/批注保存都会换新的 book 对象，缓存自然失效。
        if (!cornerTitleCache || cornerTitleCache.book !== state.book || cornerTitleCache.chapter !== state.chapter || cornerTitleCache.ch !== ch || cornerTitleCache.regex !== regex) {
            cornerTitleCache = { book: state.book, chapter: state.chapter, ch, regex, chapterTitle: getChapterTitle(ch, state.chapter) };
        }
        const bookTitle = state.book.title || '未命名';
        const bookEl = $('cornerBookTitle');
        if (bookEl && bookEl.textContent !== bookTitle) bookEl.textContent = bookTitle;
        const chapterEl = $('cornerChapterTitle');
        if (chapterEl && chapterEl.textContent !== cornerTitleCache.chapterTitle) chapterEl.textContent = cornerTitleCache.chapterTitle;
        const ratio = typeof ratioOverride === 'number' && Number.isFinite(ratioOverride) ? ratioOverride : currentReadingRatio();
        const overall = (state.chapter + ratio) / Math.max(1, total);
        const pct = Math.round(clamp(overall, 0, 1) * 1000) / 10;
        const pctText = pct.toFixed(1).replace(/\.0$/, '') + '%';
        const progressEl = $('cornerProgress');
        if (progressEl && progressEl.textContent !== pctText) progressEl.textContent = pctText;
    }
    function startCornerStatus() {
        updateCornerClock();
        refreshBattery();
        if (clockTimer) clearInterval(clockTimer);
        clockTimer = setInterval(() => {
            updateCornerClock();
            refreshBattery();
        }, 30000);
    }

    /** 菜单隐藏时只显示正文+四角信息；菜单显示时上下栏滑入。系统栏由 Android 壳在进入/离开阅读时一起切换。 */
    function setChromeVisible(visible) {
        state.chromeVisible = Boolean(visible);
        const rv = $('readerView');
        if (!rv) return;
        rv.classList.toggle('chrome-on', state.chromeVisible);
        const top = $('readerTopChrome');
        const bottom = $('readerBottomChrome');
        if (top) top.inert = !state.chromeVisible;
        if (bottom) bottom.inert = !state.chromeVisible;
        if (state.chromeVisible) {
            updateCornerClock();
            refreshBattery();
        }
        if (!state.chromeVisible) closeReaderMenu();
    }
    function toggleChrome() {
        if (!state.book || state.animating || gesture) return;
        if (!$('settingsSheet').hidden || !$('tocDrawer').hidden || !$('versionsSheet').hidden || !$('annotationSheet').hidden || !$('editSheet').hidden || !$('editPageSheet').hidden || !$('searchSheet').hidden) return;
        setChromeVisible(!state.chromeVisible);
    }
    const TAP_ZONE_LIMITS = { top: 0.20, bottom: 0.24, left: 0.26, right: 0.26 };
    function getTapZone(x, y) {
        const surface = state.settings.mode === 'scroll' ? $('readerScroll') : $('pageViewport');
        const r = surface.getBoundingClientRect();
        if (!r.width || !r.height) return 'center';
        if (y < r.top + r.height * TAP_ZONE_LIMITS.top) return 'top';
        if (y > r.bottom - r.height * TAP_ZONE_LIMITS.bottom) return 'bottom';
        if (x < r.left + r.width * TAP_ZONE_LIMITS.left) return 'left';
        if (x > r.right - r.width * TAP_ZONE_LIMITS.right) return 'right';
        return 'center';
    }
    function scrollReaderByPage(dir) {
        const sc = $('readerScroll');
        const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
        if (max <= 0) { toast(dir > 0 ? '已经在底部了' : '已经在顶部了'); return; }
        const amount = Math.max(80, sc.clientHeight - state.settings.fontSize * state.settings.lineHeight * 1.5);
        const target = clamp(sc.scrollTop + dir * amount, 0, max);
        if (Math.abs(target - sc.scrollTop) < 1) { toast(dir > 0 ? '已经在底部了' : '已经在顶部了'); return; }
        try { sc.scrollTo({ top: target, behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); }
        catch (e) { sc.scrollTop = target; }
    }
    function performTapAction(action) {
        if (!state.book || state.animating || gesture) return false;
        if (action === 'prevPage') {
            if (state.settings.mode === 'scroll') scrollReaderByPage(-1);
            else void turnPage('prev');
            return true;
        }
        if (action === 'nextPage') {
            if (state.settings.mode === 'scroll') scrollReaderByPage(1);
            else void turnPage('next');
            return true;
        }
        if (action === 'prevChapter') {
            if (state.chapter <= 0) { toast('已经是第一章'); return false; }
            goChapter(state.chapter - 1, 'prev');
            return true;
        }
        if (action === 'nextChapter') {
            if (state.chapter >= state.book.chapters.length - 1) { toast('已经是最后一章'); return false; }
            goChapter(state.chapter + 1, 'next');
            return true;
        }
        if (action === 'toggleChrome') { toggleChrome(); return true; }
        if (action === 'toggleBookmark') return toggleBookmarkAtCurrent();
        if (action === 'openToc') { openToc(); return true; }
        if (action === 'openSettings') { openSettings(); return true; }
        return false;
    }
    function handleReaderTap(x, y) {
        if (!state.book || state.animating || gesture) return false;
        if (!$('settingsSheet').hidden || !$('tocDrawer').hidden || !$('versionsSheet').hidden || !$('annotationSheet').hidden || !$('editSheet').hidden || !$('editPageSheet').hidden || !$('searchSheet').hidden) return false;
        if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) {
            if (state.chromeVisible) setChromeVisible(false); else toggleChrome();
            return true;
        }
        const zone = getTapZone(x, y);
        const action = (state.settings.tapZones || DEFAULT_TAP_ZONES)[zone] || 'none';
        if (state.chromeVisible) {
            setChromeVisible(false);
            if (zone === 'center' || action === 'none' || action === 'toggleChrome') return true;
            return performTapAction(action);
        }
        if (zone === 'center') { toggleChrome(); return true; }
        return performTapAction(action);
    }
    function performSwipeAction(direction) {
        if (direction !== 'down' || !state.book || state.animating || gesture) return false;
        if (!$('settingsSheet').hidden || !$('tocDrawer').hidden || !$('versionsSheet').hidden || !$('annotationSheet').hidden || !$('editSheet').hidden || !$('editPageSheet').hidden || !$('searchSheet').hidden || state.chromeVisible) return false;
        const action = state.settings.swipeDown || DEFAULT_SETTINGS.swipeDown;
        return performTapAction(action);
    }
    function setNativeImmersive(hidden) {
        try { window.SrBookNative?.setImmersive?.(Boolean(hidden)); } catch (e) { /* 浏览器里没有 Android 壳 */ }
    }

    function getAdjacentTarget(dir) {
        if (!state.book) return null;
        if (dir === 'next') {
            if (state.page < state.pageCount - 1) return { chapter: state.chapter, page: state.page + 1, cross: false };
            if (state.chapter < state.book.chapters.length - 1) return { chapter: state.chapter + 1, page: 0, cross: true };
            return null;
        }
        if (state.page > 0) return { chapter: state.chapter, page: state.page - 1, cross: false };
        if (state.chapter > 0) return { chapter: state.chapter - 1, page: -1, cross: true };
        return null;
    }

    /* ── 仿真翻页：把纸背沿卷曲折线翻过去，跟着手指走 ── */
    function setupFlip(dir, target) {
        const width = state.pageWidth;
        const stage = $('curlStage');
        const sheet = $('curlSheet');
        const content = $('curlSheetContent');
        const back = $('curlBack');
        clearPageTransients();
        if (dir === 'next') {
            const oldFlow = cloneBaseFlow();
            oldFlow.style.transform = `translate3d(${-state.page * width}px,0,0)`;
            content.replaceChildren(oldFlow);
            if (target.cross) {
                const underFlow = buildChapterFlow(target.chapter);
                const under = document.createElement('div');
                under.className = 'page-underlay';
                under.setAttribute('aria-hidden', 'true');
                under.appendChild(underFlow);
                $('pageViewport').appendChild(under);
                prepareColumnStyle(underFlow, width);
                const pages = countFlowPages(underFlow, width);
                target.page = 0;
                target.pages = pages;
                setFlowX(underFlow, 0);
            } else {
                // 同章：底下的 pageFlow 直接显示目标页，上面只盖一张当前页的克隆。
                target.pages = state.pageCount;
                setFlowX($('pageFlow'), -target.page * width);
            }
            const tr = {
                dir, width, target, sheet, back,
                startProgress: 0, endProgress: 1, progress: 0,
                session: state.session, bounceBackBase: !target.cross,
            };
            setCurlProgress(tr, 0);
            stage.style.visibility = '';
            stage.hidden = false;
            return tr;
        }

        // 往回翻：底下仍是当前页；上一层放“上一页”的完整克隆。
        // 初始让上一页处于已卷走的状态（p=1，看不见），往回翻到 p=0 盖住当前页。
        let prevFlow;
        const tr = {
            dir, width, target, sheet, back,
            startProgress: 1, endProgress: 0, progress: 1,
            session: state.session, bounceBackBase: false,
        };
        if (target.cross) {
            prevFlow = buildChapterFlow(target.chapter);
            content.replaceChildren(prevFlow);
            stage.style.visibility = 'hidden';
            stage.hidden = false;
            prepareColumnStyle(prevFlow, width);
            const pages = countFlowPages(prevFlow, width);
            target.page = pages - 1;
            target.pages = pages;
            setFlowX(prevFlow, -target.page * width);
        } else {
            prevFlow = cloneBaseFlow();
            target.pages = state.pageCount;
            prevFlow.style.transform = `translate3d(${-target.page * width}px,0,0)`;
            content.replaceChildren(prevFlow);
            stage.style.visibility = 'hidden';
            stage.hidden = false;
        }
        setCurlProgress(tr, 1);
        stage.style.visibility = '';
        return tr;
    }
    function commitFlip(tr) {
        if (!state.book || tr.session !== state.session) return false;
        const target = tr.target;
        if (!target.cross) {
            state.page = clamp(target.page, 0, state.pageCount - 1);
            setFlowX($('pageFlow'), -state.page * tr.width);
            clearPageTransients();
            updatePagedChrome();
            updateProgressUI();
            saveProgressNow();
            return true;
        }
        saveProgressNow();
        renderChapter(target.chapter, { targetPage: target.page, animateDir: '' });
        return true;
    }
    async function finishFlipDrag(g, complete) {
        const tr = g.flip;
        if (!tr || g.session !== state.session) return false;
        if (complete) {
            await animateCurlProgress(tr, tr.endProgress, 480);
            if (g.session !== state.session || !state.book) return false;
            return commitFlip(tr);
        }
        await animateCurlProgress(tr, tr.startProgress, 260);
        if (g.session !== state.session) return false;
        if (tr.bounceBackBase) setFlowX($('pageFlow'), -state.page * tr.width);
        clearPageTransients();
        return false;
    }

    function animatePagedEnter(dir) {
        if (prefersReducedMotion()) return;
        try {
            $('pageViewport').animate(
                [{ opacity: .35, transform: `translateX(${dir === 'next' ? 12 : -12}px)` }, { opacity: 1, transform: 'translateX(0)' }],
                { duration: 180, easing: 'ease-out' }
            );
        } catch (e) { /* 旧 WebView 没有 WAAPI 也不影响阅读 */ }
    }
    function renderChapter(idx, { restoreRatio = 0, animateDir = '', targetPage = null } = {}) {
        const book = state.book;
        if (!book) return;
        const total = book.chapters.length;
        idx = clamp(Math.floor(idx), 0, total - 1);
        clearSlideNeighbors();
        state.chapter = idx;
        dismissSelection();
        const mode = state.settings.mode;
        $('readerView').dataset.mode = mode;
        $('readerChapterMini').textContent = `第 ${idx + 1} / ${total} 章`;
        $('chapterPos').textContent = `${idx + 1} / ${total}`;
        $('prevChapter').disabled = idx <= 0;
        $('nextChapter').disabled = idx >= total - 1;
        $('prevChapterBar').disabled = idx <= 0;
        $('nextChapterBar').disabled = idx >= total - 1;
        updateTocActive();
        updateCornerInfo();
        updateVersionButton();

        if (mode === 'scroll') {
            clearPageTransients();
            $('pageFlow').style.clipPath = '';
            $('pageScrollTail').hidden = true;
            $('pageViewport').scrollLeft = 0;
            $('readerScroll').hidden = false;
            $('readerPaged').hidden = true;
            const article = $('chapterArticle');
            article.classList.remove('turn-next', 'turn-prev');
            article.replaceChildren(buildChapterFragment(book.chapters[idx], idx));
            if (animateDir) {
                void article.offsetWidth;
                article.classList.add(animateDir === 'next' ? 'turn-next' : 'turn-prev');
            }
            const sc = $('readerScroll');
            requestAnimationFrame(() => {
                if (!state.book || state.chapter !== idx || state.settings.mode !== 'scroll') return;
                const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
                sc.scrollTop = restoreRatio > 0 ? Math.round(clamp(restoreRatio, 0, 1) * max) : 0;
                updateProgressUI();
                saveProgressNow();
            });
            return;
        }

        clearPageTransients();
        $('readerScroll').hidden = true;
        $('readerPaged').hidden = false;
        const flow = $('pageFlow');
        flow.replaceChildren(buildChapterFragment(book.chapters[idx], idx));
        layoutPaged({ ratio: restoreRatio, page: targetPage });
        if (animateDir) animatePagedEnter(animateDir);
        saveProgressNow();
    }
    async function switchMessageVersion(mid, delta) {
        const oldBook = state.book;
        if (!oldBook || state.animating || gesture) return false;
        const entry = oldBook.versions && oldBook.versions[mid];
        if (!entry || !Array.isArray(entry.versions) || entry.versions.length < 2) return false;
        const len = entry.versions.length;
        const next = ((entry.selected + (Number(delta) || 1)) % len + len) % len;
        if (next === entry.selected) return false;
        const oldRatio = currentReadingRatio();
        const oldChapter = state.chapter;
        let found = false;
        const newChapters = oldBook.chapters.map(ch => {
            if (!ch.blocks.some(b => b.mid === mid)) return ch;
            found = true;
            const blocks = [];
            let inserted = false;
            for (const b of ch.blocks) {
                if (b.mid === mid) {
                    if (!inserted) { for (const nb of entry.versions[next].blocks) blocks.push({ ...nb }); inserted = true; }
                } else blocks.push(b);
            }
            return { ...ch, blocks };
        });
        if (!found) return false;
        const newBook = {
            ...oldBook,
            chapters: newChapters,
            versions: { ...oldBook.versions, [mid]: { ...entry, selected: next } },
        };
        state.animating = true;
        try {
            await saveBook(newBook, { keepAddedAt: true });
        } catch (err) {
            console.warn('切换版本保存失败', err);
            state.animating = false;
            toast('版本切换失败，内容没有改动');
            return false;
        }
        if (state.book !== oldBook) return false;
        state.book = newBook;
        state.animating = false;
        renderChapter(oldChapter, { restoreRatio: oldRatio, animateDir: '' });
        void refreshShelf();
        if (!$('versionsSheet').hidden) renderVersionsSheet();
        else toast(`版本 ${next + 1} / ${len}`, 1600);
        return true;
    }
    function chapterVersionEntries(chapterIdx) {
        const book = state.book;
        const ch = book && book.chapters && book.chapters[chapterIdx];
        if (!ch) return [];
        const seen = new Set();
        const out = [];
        for (const b of ch.blocks || []) {
            if (!b || !b.mid || isBlockDeleted(b) || seen.has(b.mid)) continue;
            const entry = book.versions && book.versions[b.mid];
            if (!entry || !Array.isArray(entry.versions) || entry.versions.length < 2) continue;
            if ((b.t === 'u' || entry.user === true) && (state.settings.showUserMessages === false || isUserMidHidden(b.mid))) continue;
            seen.add(b.mid);
            out.push({ mid: b.mid, entry });
        }
        return out;
    }
    function chapterHeadingTitle(ch) {
        const h = (ch && ch.blocks || []).find(b => b && !isBlockDeleted(b) && b.t === 'h' && String(b.x || '').trim());
        return h ? String(h.x).replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    }
    function parseChapterTitleRegex(pattern) {
        const s = String(pattern || '').trim();
        if (!s) return null;
        const m = /^\/([\s\S]*)\/([dgimsuvy]*)$/.exec(s);
        try {
            if (m) {
                const flags = m[2].includes('m') ? m[2] : m[2] + 'm';
                return new RegExp(m[1], flags);
            }
            return new RegExp(s, 'm');
        } catch (e) { return null; }
    }
    function chapterTitleSourceText(ch) {
        return (ch && ch.blocks || []).map(b => {
            if (!b || isBlockDeleted(b)) return '';
            if (b.t === 'h') return '## ' + String(b.x || '');
            return String(b.x || '');
        }).join('\n');
    }
    function chapterTitleByRegex(ch) {
        const re = parseChapterTitleRegex(state.chapterTitleRegex || DEFAULT_CHAPTER_TITLE_REGEX);
        if (!re) return '';
        let m = null;
        try { m = re.exec(chapterTitleSourceText(ch)); } catch (e) { return ''; }
        if (!m) return '';
        return String(m[1] !== undefined ? m[1] : m[0]).replace(/^#{1,6}\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    }
    function getChapterTitle(ch, idx) {
        const title = String(ch && ch.title || '').trim();
        const heading = chapterHeadingTitle(ch);
        const isDefault = !title || title === '未命名' || title === '序章' || /^第\s*\d+\s*章$/.test(title);
        const isAuto = isDefault || (heading && title === heading);
        if (isAuto) {
            const custom = chapterTitleByRegex(ch);
            if (custom) return custom;
            if (heading) return heading;
        }
        return title || `第 ${idx + 1} 章`;
    }
    /** 章节显示编号：序章是 Chapter.0，之后按非序章的先后从 1 开始编号。 */
    function getChapterDisplayNo(ch, idx) {
        if (getChapterTitle(ch, idx).trim() === '序章') return 0;
        let n = 0;
        const chapters = state.book && Array.isArray(state.book.chapters) ? state.book.chapters : [];
        for (let i = 0; i <= idx && i < chapters.length; i++) {
            if (getChapterTitle(chapters[i], i).trim() !== '序章') n++;
        }
        return n;
    }
    function chapterHasMultipleVersions(ch) {
        const versions = state.book && state.book.versions;
        if (!ch || !versions) return false;
        return (ch.blocks || []).some(b => b && !isBlockDeleted(b) && b.mid && versions[b.mid] && Array.isArray(versions[b.mid].versions) && versions[b.mid].versions.length > 1);
    }
    function versionEntryPreview(entry) {
        const blocks = entry && entry.versions && entry.versions[entry.selected] && entry.versions[entry.selected].blocks;
        const text = (Array.isArray(blocks) ? blocks : []).filter(b => b && b.t !== 'hr' && typeof b.x === 'string' && !isBlockDeleted(b))
            .map(b => b.x).join(' ').replace(/\s+/g, ' ').trim();
        return text.length > 76 ? text.slice(0, 76) + '…' : text;
    }
    function renderVersionsSheet() {
        const list = $('versionsList');
        if (!list) return;
        const entries = chapterVersionEntries(state.chapter);
        list.replaceChildren();
        if (!entries.length) {
            const empty = document.createElement('p');
            empty.className = 'version-empty';
            empty.textContent = '这一章没有可切换的版本';
            list.appendChild(empty);
            return;
        }
        for (const { mid, entry } of entries) {
            const blocks = entry.versions[entry.selected] && entry.versions[entry.selected].blocks || [];
            const isUser = entry.user === true || blocks.some(b => b.t === 'u');
            const row = document.createElement('div');
            row.className = 'version-row';
            row.dataset.mid = mid;
            const info = document.createElement('div');
            info.className = 'version-info';
            const title = document.createElement('div');
            title.className = 'version-row-title';
            title.textContent = isUser ? '用户消息' : '角色消息';
            const preview = document.createElement('div');
            preview.className = 'version-row-preview';
            preview.textContent = versionEntryPreview(entry);
            info.append(title, preview);
            const steps = document.createElement('div');
            steps.className = 'version-steps';
            const prev = document.createElement('button');
            prev.type = 'button';
            prev.className = 'version-step';
            prev.dataset.mid = mid;
            prev.dataset.verDir = '-1';
            prev.setAttribute('aria-label', '上一版本');
            prev.textContent = '‹';
            const count = document.createElement('span');
            count.className = 'version-count';
            count.textContent = `${entry.selected + 1} / ${entry.versions.length}`;
            const next = document.createElement('button');
            next.type = 'button';
            next.className = 'version-step';
            next.dataset.mid = mid;
            next.dataset.verDir = '1';
            next.setAttribute('aria-label', '下一版本');
            next.textContent = '›';
            steps.append(prev, count, next);
            row.append(info, steps);
            list.appendChild(row);
        }
    }
    function updateVersionButton() {
        const btn = $('versionTopBtn');
        if (!btn) return;
        btn.hidden = chapterVersionEntries(state.chapter).length === 0;
    }
    function openVersions() {
        if (!state.book || state.animating) return;
        if (!chapterVersionEntries(state.chapter).length) return;
        closeReaderMenu();
        setChromeVisible(true);
        renderVersionsSheet();
        $('versionsMask').hidden = false;
        $('versionsSheet').hidden = false;
    }
    function closeVersions() {
        $('versionsMask').hidden = true;
        $('versionsSheet').hidden = true;
        if (state.book && !$('readerView').hidden && state.chromeVisible && $('settingsSheet').hidden && $('tocDrawer').hidden) setChromeVisible(false);
    }
    async function setUserMessageHidden(mid, hidden) {
        const oldBook = state.book;
        if (!oldBook || state.animating || gesture || !mid) return false;
        const set = new Set(Array.isArray(oldBook.hiddenUserMids) ? oldBook.hiddenUserMids : []);
        if (hidden) set.add(mid); else set.delete(mid);
        const newBook = { ...oldBook, hiddenUserMids: Array.from(set) };
        const ratio = currentReadingRatio();
        const chapter = state.chapter;
        state.animating = true;
        try {
            await saveBook(newBook, { keepAddedAt: true });
        } catch (err) {
            console.warn('用户消息显隐保存失败', err);
            state.animating = false;
            toast('操作失败，内容没有改动');
            return false;
        }
        if (state.book !== oldBook) return false;
        state.book = newBook;
        state.animating = false;
        renderChapter(chapter, { restoreRatio: ratio, animateDir: '' });
        void refreshShelf();
        return true;
    }
    /* ── 划线 / 备注 / 编辑 / 全文搜索 ── */
    function findBlockByBid(bid) {
        if (!bid || !state.book) return null;
        for (let ci = 0; ci < state.book.chapters.length; ci++) {
            const ch = state.book.chapters[ci];
            const block = (ch.blocks || []).find(b => b && b.bid === bid && !isBlockDeleted(b));
        if (block) return { chapter: ci, chapterTitle: getChapterTitle(ch, ci), block };
        }
        return null;
    }
    function resolveAnnotationOnText(span, text) {
        const excerpt = String(span && span.excerpt || '');
        if (!excerpt || typeof text !== 'string' || !text) return null;
        let start = -1;
        if (Number.isInteger(span.start) && text.slice(span.start, span.start + excerpt.length) === excerpt) start = span.start;
        else start = text.indexOf(excerpt);
        return start < 0 ? null : { start, end: start + excerpt.length };
    }
    function getResolvedAnnotations() {
        const out = [];
        if (!state.book || !Array.isArray(state.book.annotations)) return out;
        for (const ann of state.book.annotations) {
            for (const span of annotationSpans(ann)) {
                const loc = findBlockByBid(span.bid);
                if (!loc) continue;
                const eb = getEffectiveBlock(loc.block);
                const parts = blockParagraphs(eb);
                const part = parts.find(p => p.index === (span.part | 0)) || parts[0];
                if (!part) continue;
                const range = resolveAnnotationOnText(span, part.text);
                if (!range) continue;
                out.push({ ann, chapter: loc.chapter, chapterTitle: loc.chapterTitle, block: loc.block, part: part.index, start: range.start, end: range.end });
                break;
            }
        }
        out.sort((a, b) => a.chapter - b.chapter || (a.ann.createdAt || 0) - (b.ann.createdAt || 0));
        return out;
    }
    async function commitBookChange(newBook, { successMessage = '', render = true } = {}) {
        const oldBook = state.book;
        if (!oldBook || state.animating) return false;
        const ratio = currentReadingRatio();
        const chapter = state.chapter;
        state.animating = true;
        try {
            await saveBook(newBook, { keepAddedAt: true });
        } catch (err) {
            console.warn('保存修改失败', err);
            state.animating = false;
            toast('保存失败，内容没有改动');
            return false;
        }
        if (state.book !== oldBook) return false;
        state.book = newBook;
        state.animating = false;
        if (render) renderChapter(chapter, { restoreRatio: ratio, animateDir: '' });
        if (!$('tocDrawer').hidden) renderToc();
        void refreshShelf();
        if (successMessage) toast(successMessage, 2000);
        return true;
    }
    function hasLiveSelection() {
        try { const sel = window.getSelection && window.getSelection(); return Boolean(sel && String(sel).trim()); } catch (e) { return false; }
    }
    /**
     * 正文选中时让原生壳把 WebView 自带的浮动 ActionMode 换成不绘制的占位模式，
     * 避免系统菜单盖住应用自己的工具条；选区、拖动手柄和浏览器自带的复制仍然可用。
     * 输入框聚焦/离开选区时必须解除，否则会连名字、备注等输入框的剪切复制菜单一起禁掉。
     */
    function setNativeSelectionMenuSuppressed(suppressed) {
        const next = Boolean(suppressed);
        const bridge = window.SrBookNative;
        if (!bridge || typeof bridge.setSelectionMenuSuppressed !== 'function') return;
        if (nativeSelectionMenuSuppressed === next) return;
        try {
            bridge.setSelectionMenuSuppressed(next);
            nativeSelectionMenuSuppressed = next;
        } catch (err) {
            console.warn('正文选区菜单开关设置失败', err);
        }
    }
    function isEditableElement(target) {
        return Boolean(target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]'));
    }
    function hideAnnotationToolbar() {
        const bar = $('annotToolbar');
        if (bar) bar.hidden = true;
        pendingSelection = null;
        setNativeSelectionMenuSuppressed(false);
    }
    function clearNativeSelection() {
        try { window.getSelection && window.getSelection().removeAllRanges(); } catch (e) { /* ignore */ }
    }
    function dismissSelection() {
        clearNativeSelection();
        hideAnnotationToolbar();
        selectionLock = null;
    }
    function selectionKeyElement(node) {
        const el = node && node.nodeType === 1 ? node : node && node.parentElement;
        return el && el.closest ? el.closest('[data-ann-key]') : null;
    }
    function markOffsetInElement(el, node, offset) {
        const range = document.createRange();
        range.selectNodeContents(el);
        range.setEnd(node, offset);
        return range.toString().length;
    }
    function rangeForOffsets(root, start, end) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let node, acc = 0, gotStart = false, gotEnd = false;
        while ((node = walker.nextNode())) {
            const len = node.nodeValue.length;
            if (!gotStart && start < acc + len) {
                range.setStart(node, Math.max(0, start - acc));
                gotStart = true;
            }
            if (start <= acc + len && end <= acc + len) {
                range.setEnd(node, Math.max(0, end - acc));
                gotEnd = true;
                break;
            }
            acc += len;
        }
        return gotStart && gotEnd ? range : null;
    }
    function selectionRootFor(el) {
        return el && el.closest ? el.closest('#chapterArticle, #pageFlow') : null;
    }
    /** 取得这次选词允许落到的正文段：左右翻页只在本页可见的段落里选，上下滑动可在整章内选。 */
    function selectionAllowedElements(root, requiredEl) {
        const all = Array.from(root.querySelectorAll('[data-ann-key]'));
        if (state.settings.mode !== 'slide') return all;
        const vp = $('pageViewport').getBoundingClientRect();
        const visible = all.filter(el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.right > vp.left + 1 && r.left < vp.right - 1 && r.bottom > vp.top + 1 && r.top < vp.bottom - 1;
        });
        if (requiredEl && !visible.includes(requiredEl)) return all;
        if (!visible.length) return all;
        return visible;
    }
    /** 把当前 DOM Range 拆成允许段落里的片段；跨段选区会得到多段。 */
    function selectionSpansInElements(elements, range) {
        const out = [];
        if (!Array.isArray(elements) || !range) return out;
        for (const el of elements) {
            if (!el || !el.isConnected) continue;
            if (!range.intersectsNode(el)) continue;
            const full = el.textContent || '';
            if (!full) continue;
            let start = el.contains(range.startContainer) ? markOffsetInElement(el, range.startContainer, range.startOffset) : 0;
            let end = el.contains(range.endContainer) ? markOffsetInElement(el, range.endContainer, range.endOffset) : full.length;
            start = clamp(start, 0, full.length);
            end = clamp(end, 0, full.length);
            if (end <= start) continue;
            const raw = full.slice(start, end);
            start += raw.length - raw.trimStart().length;
            end -= raw.length - raw.trimEnd().length;
            if (end <= start) continue;
            const key = el.dataset.annKey || '';
            const hash = key.lastIndexOf('#');
            const bid = hash > 0 ? key.slice(0, hash) : key;
            const part = hash > 0 ? (Number(key.slice(hash + 1)) || 0) : 0;
            if (!bid) continue;
            out.push({ bid, part, start, end, excerpt: full.slice(start, end), key, el });
        }
        return out;
    }
    /** 原生选区越出本章节时，把它重建为 root 里第一段到最后一正文段的有效范围。 */
    function selectSpanRange(sel, spans) {
        const first = spans[0];
        const last = spans[spans.length - 1];
        const firstRange = rangeForOffsets(first.el, first.start, first.end);
        const lastRange = rangeForOffsets(last.el, last.start, last.end);
        if (!firstRange || !lastRange) return false;
        const next = document.createRange();
        next.setStart(firstRange.startContainer, firstRange.startOffset);
        next.setEnd(lastRange.endContainer, lastRange.endOffset);
        sel.removeAllRanges();
        sel.addRange(next);
        return true;
    }
    function pointIsBefore(aNode, aOffset, bNode, bOffset) {
        try {
            const probe = document.createRange();
            probe.setStart(aNode, aOffset);
            probe.setEnd(bNode, bOffset);
            return !probe.collapsed;
        } catch (e) { return false; }
    }
    function pointIsWithin(node, offset, startNode, startOffset, endNode, endOffset) {
        return !pointIsBefore(node, offset, startNode, startOffset) && !pointIsBefore(endNode, endOffset, node, offset);
    }
    /** 把选区重建为指定边界并把新的 anchor/focus 记到 selectionLock。 */
    function applySelectionBoundaries(sel, startNode, startOffset, endNode, endOffset) {
        try {
            const next = document.createRange();
            next.setStart(startNode, startOffset);
            next.setEnd(endNode, endOffset);
            if (next.collapsed) return false;
            sel.removeAllRanges();
            sel.addRange(next);
            if (selectionLock) {
                selectionLock.anchorNode = sel.anchorNode;
                selectionLock.anchorOffset = sel.anchorOffset;
                selectionLock.focusNode = sel.focusNode;
                selectionLock.focusOffset = sel.focusOffset;
            }
            return true;
        } catch (e) { return false; }
    }
    /**
     * koi：把选词长条放在当前选区下方（Chrome 的选区浮条默认在选区上方，避开它）；
     * 下方放不下时贴到可视区底部，不翻回上方。左右仍居中并限制在可视区域内。
     */
    function positionAnnotationToolbar() {
        const bar = $('annotToolbar');
        if (!bar || bar.hidden) return;
        const sel = window.getSelection && window.getSelection();
        if (!sel || !sel.rangeCount || sel.isCollapsed) return;
        const range = sel.getRangeAt(0);
        const rects = Array.from(range.getClientRects())
            .filter(r => r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < window.innerHeight)
            .sort((a, b) => a.top - b.top);
        if (!rects.length) return;
        const last = rects[rects.length - 1];
        const bounds = { left: Math.min(...rects.map(r => r.left)), right: Math.max(...rects.map(r => r.right)) };
        const bw = bar.offsetWidth;
        const bh = bar.offsetHeight;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const margin = 8;
        const gap = 8;
        const left = clamp(Math.round((bounds.left + bounds.right) / 2 - bw / 2), margin, Math.max(margin, vw - bw - margin));
        let top = Math.round(last.bottom + gap);
        if (top + bh > vh - margin) top = Math.max(margin, vh - bh - margin);
        bar.style.left = left + 'px';
        bar.style.top = top + 'px';
    }
    function refreshSelectionToolbar() {
        selectionTimer = 0;
        const bar = $('annotToolbar');
        if (!bar || !state.book || $('readerView').hidden) { setNativeSelectionMenuSuppressed(false); return; }
        const active = document.activeElement;
        if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) { hideAnnotationToolbar(); selectionLock = null; return; }
        const sel = window.getSelection && window.getSelection();
        if (!sel || !sel.rangeCount || sel.isCollapsed) { hideAnnotationToolbar(); selectionLock = null; return; }
        const range = sel.getRangeAt(0);
        let root = selectionLock && selectionLock.root;
        if (root && (!root.isConnected || !range.intersectsNode(root))) { root = null; selectionLock = null; }
        if (!root) {
            const startEl = selectionKeyElement(range.startContainer);
            root = selectionRootFor(startEl);
            if (!root) { hideAnnotationToolbar(); return; }
            selectionLock = { root, elements: selectionAllowedElements(root, startEl) };
        }
        // 允许跨段 — 每段落成一个 span；原生选区拖出当前页的允许范围时夹回首尾正文段。
        const allowed = selectionLock.elements || selectionAllowedElements(root, selectionKeyElement(range.startContainer));
        selectionLock.elements = allowed;
        const spans = selectionSpansInElements(allowed, range);
        if (!spans.length) { hideAnnotationToolbar(); return; }
        const anchorNode = sel.anchorNode;
        const anchorOffset = sel.anchorOffset;
        const focusNode = sel.focusNode;
        const focusOffset = sel.focusOffset;
        const anchorOk = Boolean(anchorNode && allowed.includes(selectionKeyElement(anchorNode)));
        const focusOk = Boolean(focusNode && allowed.includes(selectionKeyElement(focusNode)));
        const limit = selectionLock.limit;
        let valid = false;
        if (limit) {
            valid = pointIsWithin(anchorNode, anchorOffset, limit.startNode, limit.startOffset, limit.endNode, limit.endOffset)
                && pointIsWithin(focusNode, focusOffset, limit.startNode, limit.startOffset, limit.endNode, limit.endOffset);
            if (!valid) {
                if (applySelectionBoundaries(sel, limit.startNode, limit.startOffset, limit.endNode, limit.endOffset)) return;
                selectionLock.limit = null;
                hideAnnotationToolbar();
                return;
            }
        } else if (anchorOk && focusOk) {
            valid = true;
        }
        if (!valid) {
            const prev = selectionLock;
            const anchorUnchanged = prev.anchorNode === anchorNode && prev.anchorOffset === anchorOffset;
            const focusUnchanged = prev.focusNode === focusNode && prev.focusOffset === focusOffset;
            const firstEl = allowed[0];
            const lastEl = allowed[allowed.length - 1];
            const setLimit = (startNode, startOffset, endNode, endOffset) => {
                selectionLock.limit = { startNode, startOffset, endNode, endOffset };
                return applySelectionBoundaries(sel, startNode, startOffset, endNode, endOffset);
            };
            if (anchorOk && anchorUnchanged && prev.focusNode) {
                // 拖的是另一端：按上一次有效方向决定夹到允许范围的尾还是头；原生偶发把 focus 甩到 H2/章末。
                if (pointIsBefore(anchorNode, anchorOffset, prev.focusNode, prev.focusOffset)) {
                    if (setLimit(anchorNode, anchorOffset, lastEl, lastEl.childNodes.length)) return;
                } else if (setLimit(firstEl, 0, anchorNode, anchorOffset)) return;
            } else if (focusOk && focusUnchanged && prev.anchorNode) {
                if (pointIsBefore(prev.anchorNode, prev.anchorOffset, focusNode, focusOffset)) {
                    if (setLimit(firstEl, 0, focusNode, focusOffset)) return;
                } else if (setLimit(focusNode, focusOffset, lastEl, lastEl.childNodes.length)) return;
            }
            const first = spans[0];
            const last = spans[spans.length - 1];
            if (first && last && setLimit(first.el, first.start, last.el, last.end)) return;
            hideAnnotationToolbar();
            return;
        }
        selectionLock.anchorNode = anchorNode;
        selectionLock.anchorOffset = anchorOffset;
        selectionLock.focusNode = focusNode;
        selectionLock.focusOffset = focusOffset;
        const first = spans[0];
        const excerpt = spans.map(s => s.excerpt).join('\n');
        if (!excerpt) { hideAnnotationToolbar(); return; }
        pendingSelection = {
            bid: first.bid, part: first.part, start: first.start, end: first.end, excerpt, key: first.key,
            spans: spans.map(({ bid, part, start, end, excerpt }) => ({ bid, part, start, end, excerpt })),
        };
        setNativeSelectionMenuSuppressed(true);
        const primary = $('annotBookmarkBtn');
        if (primary) {
            const existing = matchingAnnotationForSelection(pendingSelection);
            primary.textContent = existing ? (annotationHasNote(existing) ? '查看备注' : '查看划线') : '划线';
            primary.setAttribute('aria-label', existing ? '查看这条划线' : '划线标记选中的文字');
        }
        bar.hidden = false;
        positionAnnotationToolbar();
    }
    function scheduleSelectionRefresh() {
        // 拖选择手柄时 selectionchange 很密；用 rAF 合并，不能无限防抖：
        // 否则 selectionLock 的限制要等松手才跑，拖动中选区能跨段/跨页把页面带跑。
        if (selectionTimer) return;
        selectionTimer = requestAnimationFrame(() => {
            selectionTimer = 0;
            refreshSelectionToolbar();
        });
    }
    function newAnnotationId() {
        return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }
    function findAnnotation(id) {
        return ((state.book && state.book.annotations) || []).find(a => a && a.id === id) || null;
    }
    function matchingAnnotationForSelection(anchor) {
        if (!anchor) return null;
        const signature = annotationSignature(anchor);
        return ((state.book && state.book.annotations) || []).find(a => a && annotationSignature(a) === signature) || null;
    }
    function annotationHasNote(ann) {
        return Boolean(String((ann && ann.note) || '').trim());
    }
    function annotationDateText(timestamp) {
        const when = new Date(Number(timestamp) || 0);
        if (!timestamp || Number.isNaN(when.getTime())) return '';
        const pad = n => String(n).padStart(2, '0');
        return `${when.getFullYear()}/${pad(when.getMonth() + 1)}/${pad(when.getDate())} ${pad(when.getHours())}:${pad(when.getMinutes())}`;
    }
    function openAnnotationCompose(anchor) {
        if (!anchor || !state.book) return;
        annotationEditingId = '';
        annotationDraft = { ...anchor };
        annotationPreviewId = '';
        $('annotationSheetTitle').textContent = '添加备注';
        $('annotationSheet').setAttribute('aria-label', '添加备注');
        $('annotationExcerpt').textContent = anchor.excerpt;
        $('annotationNoteInput').value = '';
        $('annotationEditor').hidden = false;
        $('annotationPreview').hidden = true;
        $('annotationDeleteBtn').hidden = true;
        $('annotationCancelBtn').hidden = false;
        $('annotationSaveBtn').hidden = false;
        $('annotationEditBtn').hidden = true;
        $('annotationMask').hidden = false;
        $('annotationSheet').hidden = false;
        setTimeout(() => { try { $('annotationNoteInput').focus(); } catch (e) { /* ignore */ } }, 120);
    }
    function openAnnotationPreview(annId) {
        const ann = findAnnotation(annId);
        if (!ann) { toast('这条划线已不在了'); return; }
        const hasNote = annotationHasNote(ann);
        const firstSpan = annotationSpans(ann)[0];
        const loc = firstSpan ? findBlockByBid(firstSpan.bid) : null;
        annotationEditingId = '';
        annotationDraft = null;
        annotationPreviewId = ann.id;
        const title = hasNote ? '备注预览' : '划线预览';
        $('annotationSheetTitle').textContent = title;
        $('annotationSheet').setAttribute('aria-label', title);
        $('annotationExcerpt').textContent = ann.excerpt || '';
        $('annotationKindBadge').textContent = hasNote ? '备注' : '划线';
        $('annotationKindBadge').classList.toggle('is-note', hasNote);
        $('annotationMeta').textContent = [loc && loc.chapterTitle, annotationDateText(ann.createdAt)].filter(Boolean).join(' · ');
        $('annotationNoteView').textContent = hasNote ? String(ann.note).trim() : '还没有备注，可以点「添加备注」写一条。';
        $('annotationNoteView').classList.toggle('is-empty', !hasNote);
        $('annotationEditor').hidden = true;
        $('annotationPreview').hidden = false;
        $('annotationDeleteBtn').hidden = false;
        $('annotationDeleteBtn').textContent = '删除划线';
        $('annotationCancelBtn').hidden = true;
        $('annotationSaveBtn').hidden = true;
        $('annotationEditBtn').hidden = false;
        $('annotationEditBtn').textContent = hasNote ? '编辑备注' : '添加备注';
        try { $('annotationNoteInput').blur(); } catch (e) { /* ignore */ }
        $('annotationMask').hidden = false;
        $('annotationSheet').hidden = false;
    }
    function openAnnotationEditor(annId) {
        const ann = findAnnotation(annId);
        if (!ann) { toast('这条划线已不在了'); return; }
        const hasNote = annotationHasNote(ann);
        annotationEditingId = ann.id;
        annotationDraft = null;
        annotationPreviewId = ann.id;
        const title = hasNote ? '编辑备注' : '添加备注';
        $('annotationSheetTitle').textContent = title;
        $('annotationSheet').setAttribute('aria-label', title);
        $('annotationExcerpt').textContent = ann.excerpt;
        $('annotationNoteInput').value = ann.note || '';
        $('annotationEditor').hidden = false;
        $('annotationPreview').hidden = true;
        $('annotationDeleteBtn').hidden = false;
        $('annotationDeleteBtn').textContent = '删除划线';
        $('annotationCancelBtn').hidden = false;
        $('annotationSaveBtn').hidden = false;
        $('annotationEditBtn').hidden = true;
        $('annotationMask').hidden = false;
        $('annotationSheet').hidden = false;
        setTimeout(() => { try { $('annotationNoteInput').focus(); } catch (e) { /* ignore */ } }, 120);
    }
    function closeAnnotationSheet() {
        $('annotationMask').hidden = true;
        $('annotationSheet').hidden = true;
        annotationEditingId = '';
        annotationDraft = null;
        annotationPreviewId = '';
    }
    function cancelAnnotationEdit() {
        if (annotationEditingId && annotationPreviewId) {
            openAnnotationPreview(annotationPreviewId);
            return;
        }
        closeAnnotationSheet();
    }
    async function saveAnnotationSheet() {
        if (!state.book || state.animating) return;
        const note = $('annotationNoteInput').value.replace(/\r\n?/g, '\n').trim();
        const annotations = [...(state.book.annotations || [])];
        let message = '';
        let savedId = '';
        if (annotationEditingId) {
            const idx = annotations.findIndex(a => a && a.id === annotationEditingId);
            if (idx < 0) { closeAnnotationSheet(); return; }
            savedId = annotations[idx].id;
            annotations[idx] = { ...annotations[idx], note, kind: note ? 'note' : 'underline' };
            message = note ? '备注已保存' : '已清空备注，保留划线';
        } else if (annotationDraft) {
            savedId = newAnnotationId();
            const draftSpans = annotationSpans(annotationDraft).map(({ bid, part, start, end, excerpt }) => ({ bid, part, start, end, excerpt }));
            const first = draftSpans[0];
            if (!first) return;
            annotations.push({
                id: savedId, bid: first.bid, part: first.part,
                start: first.start, end: first.end, excerpt: annotationDraft.excerpt,
                kind: note ? 'note' : 'underline', note, createdAt: Date.now(),
                ...(draftSpans.length > 1 ? { spans: draftSpans } : {}),
            });
            message = note ? '备注已添加' : '已划线';
        } else return;
        const newBook = { ...state.book, annotations };
        const ok = await commitBookChange(newBook, { successMessage: message });
        if (ok) openAnnotationPreview(savedId);
    }
    async function deleteCurrentAnnotation() {
        const annId = annotationEditingId || annotationPreviewId;
        if (!state.book || !annId || state.animating) return;
        const newBook = { ...state.book, annotations: (state.book.annotations || []).filter(a => !a || a.id !== annId) };
        const ok = await commitBookChange(newBook, { successMessage: annotationHasNote(findAnnotation(annId)) ? '已删除划线和备注' : '已删除划线' });
        if (ok) closeAnnotationSheet();
    }
    async function underlineSelection() {
        if (!state.book || !pendingSelection || state.animating) return;
        const anchor = { ...pendingSelection };
        const existing = matchingAnnotationForSelection(anchor);
        dismissSelection();
        if (existing) { openAnnotationPreview(existing.id); return; }
        const spans = annotationSpans(anchor).map(({ bid, part, start, end, excerpt }) => ({ bid, part, start, end, excerpt }));
        const first = spans[0];
        if (!first) return;
        const ann = { id: newAnnotationId(), bid: first.bid, part: first.part, start: first.start, end: first.end, excerpt: anchor.excerpt, kind: 'underline', note: '', createdAt: Date.now(), ...(spans.length > 1 ? { spans } : {}) };
        await commitBookChange({ ...state.book, annotations: [...(state.book.annotations || []), ann] }, { successMessage: '已划线' });
    }
    async function copySelectionText() {
        if (!pendingSelection) return;
        const text = pendingSelection.excerpt;
        let copied = false;
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(text);
                copied = true;
            }
        } catch (err) { /* 退回到复制选区这条路 */ }
        if (!copied) {
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.setAttribute('readonly', '');
                ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                ta.setSelectionRange(0, ta.value.length);
                copied = document.execCommand('copy');
                ta.remove();
            } catch (err) { copied = false; }
        }
        if (copied) {
            toast('已复制');
            dismissSelection();
        } else {
            toast('复制失败，请重试', 2200);
        }
    }
    function noteSelection() {
        if (!pendingSelection) return;
        const anchor = { ...pendingSelection };
        const existing = matchingAnnotationForSelection(anchor);
        dismissSelection();
        if (existing) openAnnotationEditor(existing.id);
        else openAnnotationCompose(anchor);
    }
    function editSelectionBlock() {
        if (!pendingSelection) return;
        const bid = pendingSelection.bid;
        const loc = findBlockByBid(bid);
        dismissSelection();
        if (!loc) { toast('这段正文已不在当前版本中'); return; }
        openEditSheet(bid);
    }
    function blockTypeLabel(type) {
        return type === 'u' ? '用户消息' : type === 'q' ? '引用' : type === 'h' ? '小标题' : type === 'code' ? '代码块' : '正文';
    }
    function openEditSheet(bid) {
        const loc = findBlockByBid(bid);
        if (!loc || !state.book) { toast('没有找到这段正文'); return; }
        resetEditDeleteConfirm();
        editTargetBid = bid;
        editTargetPart = 0;
        const edited = Boolean(state.book.blockEdits && state.book.blockEdits[bid]);
        const eb = getEffectiveBlock(loc.block);
        $('editTargetLabel').textContent = `第 ${loc.chapter + 1} 章 · ${blockTypeLabel(loc.block.t)}${edited ? ' · 已修改（可恢复原文）' : ''}`;
        $('editTextInput').value = eb.x;
        $('editRestoreBtn').disabled = !edited;
        $('editMask').hidden = false;
        $('editSheet').hidden = false;
        setTimeout(() => { try { const input = $('editTextInput'); input.focus(); input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* ignore */ } }, 120);
    }
    function closeEditSheet() {
        resetEditDeleteConfirm();
        $('editMask').hidden = true;
        $('editSheet').hidden = true;
        editTargetBid = '';
        editTargetPart = 0;
    }
    function resetEditDeleteConfirm() {
        editDeleteArmed = false;
        if (editDeleteTimer) { clearTimeout(editDeleteTimer); editDeleteTimer = 0; }
        const btn = $('editDeleteBtn');
        if (btn) {
            btn.textContent = '删除本段';
            btn.classList.remove('is-armed');
            btn.setAttribute('aria-label', '删除本段');
        }
    }
    /** 第一次点「删除本段」先变成确认态，3.5 秒内再点一次才真正删除，避免误触。 */
    function requestDeleteEditBlock() {
        if (!state.book || !editTargetBid || state.animating) return;
        if (!editDeleteArmed) {
            editDeleteArmed = true;
            const btn = $('editDeleteBtn');
            if (btn) {
                btn.textContent = '再点一次确认删除';
                btn.classList.add('is-armed');
                btn.setAttribute('aria-label', '再点一次确认删除本段');
            }
            if (editDeleteTimer) clearTimeout(editDeleteTimer);
            editDeleteTimer = setTimeout(() => { if (editDeleteArmed) resetEditDeleteConfirm(); }, 3500);
            return;
        }
        resetEditDeleteConfirm();
        void deleteEditBlock();
    }
    /**
     * v1.2.3 删除整段正文：把 bid 记入 book.deletedBlockBids（软删除，原块仍在 chapters.blocks 以便备份/恢复与重导保留）；
     * 同时清掉该段的正文修改和划线/备注，避免书签/划线笔记再出现已删文字。其它段落、当前章位置不变。
     */
    async function deleteEditBlock() {
        if (!state.book || !editTargetBid || state.animating) return false;
        const bid = editTargetBid;
        const loc = findBlockByBid(bid);
        if (!loc) { closeEditSheet(); toast('这段正文已不在当前版本中'); return false; }
        const oldBook = state.book;
        const newBook = { ...oldBook, deletedBlockBids: Array.from(new Set([...(Array.isArray(oldBook.deletedBlockBids) ? oldBook.deletedBlockBids : []), bid])) };
        if (Array.isArray(oldBook.annotations) && oldBook.annotations.some(a => a && annotationCoversBid(a, bid))) {
            const left = oldBook.annotations.filter(a => !a || !annotationCoversBid(a, bid));
            if (left.length) newBook.annotations = left; else delete newBook.annotations;
        }
        if (oldBook.blockEdits && Object.prototype.hasOwnProperty.call(oldBook.blockEdits, bid)) {
            const edits = { ...oldBook.blockEdits };
            delete edits[bid];
            if (Object.keys(edits).length) newBook.blockEdits = edits; else delete newBook.blockEdits;
        }
        const ok = await commitBookChange(newBook, { successMessage: '已删除本段正文' });
        if (ok) {
            // v1.2.4：搜索浮条的命中快照可能还指向刚删的 bid，删完立即剔除失效项（全删光会收起浮条）
            pruneSearchNavAfterDelete();
            closeEditSheet();
        }
        return Boolean(ok);
    }
    async function saveEditSheet() {
        if (!state.book || !editTargetBid || state.animating) return;
        const loc = findBlockByBid(editTargetBid);
        if (!loc) { closeEditSheet(); toast('这段正文已不在当前版本中'); return; }
        const text = $('editTextInput').value.replace(/\r\n?/g, '\n').trim();
        if (!text) { toast('正文不能为空'); return; }
        const oldBook = state.book;
        if (text === getEffectiveBlock(loc.block).x) { closeEditSheet(); return; }
        const edits = { ...(oldBook.blockEdits || {}) };
        if (text === loc.block.x) delete edits[editTargetBid];
        else edits[editTargetBid] = { x: text };
        const newBook = { ...oldBook };
        if (Object.keys(edits).length) newBook.blockEdits = edits; else delete newBook.blockEdits;
        const message = text === loc.block.x ? '已恢复原文' : '已保存修改';
        const ok = await commitBookChange(newBook, { successMessage: message });
        if (ok) closeEditSheet();
    }
    async function restoreEditOriginal() {
        if (!state.book || !editTargetBid || state.animating) return;
        const oldBook = state.book;
        if (!oldBook.blockEdits || !oldBook.blockEdits[editTargetBid]) { closeEditSheet(); return; }
        const edits = { ...oldBook.blockEdits };
        delete edits[editTargetBid];
        const newBook = { ...oldBook };
        if (Object.keys(edits).length) newBook.blockEdits = edits; else delete newBook.blockEdits;
        const ok = await commitBookChange(newBook, { successMessage: '已恢复原文' });
        if (ok) closeEditSheet();
    }
    function visibleEditableBlocks() {
        if (!state.book) return [];
        const paged = state.settings.mode !== 'scroll';
        const vp = paged ? $('pageViewport') : $('readerScroll');
        const root = paged ? $('pageFlow') : $('chapterArticle');
        if (!vp || !root) return [];
        const vr = vp.getBoundingClientRect();
        const seen = new Set();
        const out = [];
        for (const el of root.querySelectorAll('[data-edit-key]')) {
            const key = el.dataset.editKey || '';
            const bid = el.dataset.bid || key.slice(0, Math.max(0, key.lastIndexOf('#')));
            if (!bid || seen.has(bid)) continue;
            const r = el.getBoundingClientRect();
            if (!(r.width > 0 && r.height > 0)) continue;
            const visible = paged
                ? (r.right > vr.left + 2 && r.left < vr.right - 2 && r.bottom > vr.top + 2 && r.top < vr.bottom - 2)
                : (r.bottom > vr.top + 2 && r.top < vr.bottom - 2);
            if (!visible) continue;
            seen.add(bid);
            const loc = findBlockByBid(bid);
            if (!loc) continue;
            out.push(loc);
        }
        return out;
    }
    function openEditPageSheet() {
        if (!state.book || state.animating) return;
        closeReaderMenu();
        const list = $('editPageList');
        const items = visibleEditableBlocks();
        list.replaceChildren();
        if (!items.length) {
            const empty = document.createElement('p');
            empty.className = 'edit-page-empty';
            empty.textContent = '这一页没有可编辑的正文。';
            list.appendChild(empty);
        }
        for (const loc of items) {
            const eb = getEffectiveBlock(loc.block);
            const edited = Boolean(state.book.blockEdits && state.book.blockEdits[loc.block.bid]);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'edit-page-item' + (edited ? ' is-edited' : '');
            btn.dataset.bid = loc.block.bid;
            const meta = document.createElement('span');
            meta.className = 'edit-page-item-meta';
            meta.textContent = `${blockTypeLabel(loc.block.t)}${edited ? ' · 已修改' : ''}`;
            const text = document.createElement('span');
            text.className = 'edit-page-item-text';
            const plain = eb.x.replace(/\s+/g, ' ').trim();
            text.textContent = plain.length > 78 ? plain.slice(0, 78) + '…' : plain;
            btn.append(meta, text);
            list.appendChild(btn);
        }
        $('editPageMask').hidden = false;
        $('editPageSheet').hidden = false;
    }
    function closeEditPageSheet() {
        $('editPageMask').hidden = true;
        $('editPageSheet').hidden = true;
    }
    function searchBook(rawQuery, options = {}) {
        const query = String(rawQuery || '').trim();
        const lower = query.toLowerCase();
        const matches = [];
        let total = 0;
        const hitChapters = new Set();
        if (!query || !state.book) return { matches, total, truncated: false, chapterCount: 0 };
        const MAX = 200;
        const chapterOnly = Boolean(options && options.chapterOnly);
        state.book.chapters.forEach((ch, ci) => {
            if (chapterOnly && ci !== state.chapter) return;
            for (const b of ch.blocks || []) {
                if (!b || b.t === 'hr' || isBlockDeleted(b)) continue;
                if (b.t === 'u' && (state.settings.showUserMessages === false || (b.mid && isUserMidHidden(b.mid)))) continue;
                const eb = getEffectiveBlock(b);
                for (const part of blockParagraphs(eb)) {
                    const text = part.text || '';
                    let from = 0;
                    let idx;
                    while ((idx = text.toLowerCase().indexOf(lower, from)) >= 0) {
                        total++;
                        hitChapters.add(ci);
                        if (matches.length < MAX) {
                            const s = Math.max(0, idx - 28);
                            const e = Math.min(text.length, idx + query.length + 48);
                            let snippet = text.slice(s, e).replace(/\s+/g, ' ').trim();
                            if (s > 0) snippet = '…' + snippet;
                            if (e < text.length) snippet += '…';
                            const matchIndex = snippet.toLowerCase().indexOf(lower);
        matches.push({ chapter: ci, chapterTitle: getChapterTitle(ch, ci), bid: b.bid || '', part: part.index, offset: idx, queryLength: query.length, snippet, matchIndex });
                        }
                        from = idx + Math.max(1, query.length);
                    }
                }
            }
        });
        return { matches, total, truncated: total > matches.length, chapterCount: hitChapters.size };
    }
    function syncSearchInputState() {
        const input = $('searchInput');
        const clear = $('searchClearBtn');
        if (clear && input) clear.hidden = !String(input.value || '').length;
        const chapterOnly = Boolean($('searchChapterOnly') && $('searchChapterOnly').checked);
        const all = $('searchScopeAll');
        const current = $('searchScopeCurrent');
        if (all) {
            all.classList.toggle('is-on', !chapterOnly);
            all.setAttribute('aria-pressed', String(!chapterOnly));
        }
        if (current) {
            current.classList.toggle('is-on', chapterOnly);
            current.setAttribute('aria-pressed', String(chapterOnly));
        }
    }
    function setSearchScope(chapterOnly) {
        const checkbox = $('searchChapterOnly');
        if (!checkbox) return;
        checkbox.checked = Boolean(chapterOnly);
        syncSearchInputState();
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(renderSearchResults, 60);
    }
    function appendSearchBlank(list, mark, titleText, bodyText) {
        const blank = document.createElement('div');
        blank.className = 'search-blank';
        const badge = document.createElement('span');
        badge.className = 'search-blank-mark';
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = mark;
        const title = document.createElement('p');
        title.className = 'search-blank-title';
        title.textContent = titleText;
        const body = document.createElement('p');
        body.className = 'search-blank-body';
        body.textContent = bodyText;
        blank.append(badge, title, body);
        list.appendChild(blank);
    }
    function renderSearchResults() {
        const input = $('searchInput');
        const list = $('searchResults');
        const meta = $('searchMeta');
        if (!input || !list || !meta) return;
        const query = input.value;
        list.replaceChildren();
        searchMatches = [];
        const chapterOnly = Boolean($('searchChapterOnly') && $('searchChapterOnly').checked);
        syncSearchInputState();
        if (!String(query || '').trim()) {
            meta.textContent = chapterOnly ? '输入关键词搜索当前章' : '输入关键词搜索全书';
            appendSearchBlank(list, '找', '在书里找一句话', '输入关键词，回看它在这本书里出现过的每一处。');
            return;
        }
        const res = searchBook(query, { chapterOnly });
        searchMatches = res.matches;
        searchLastTotal = res.total;
        list.scrollTop = 0;
        const scopeLabel = chapterOnly ? '当前章' : '';
        if (!res.matches.length) {
            meta.textContent = `${scopeLabel}没有找到「${String(query).trim()}」`;
            appendSearchBlank(list, '空', '没有找到', chapterOnly ? '换一个关键词试试，或者切到「全书」再搜。' : '换一个短一点的关键词试试。');
            return;
        }
        const summary = [`${scopeLabel}找到 ${res.total} 处`];
        if (!chapterOnly && res.chapterCount) summary.push(`涉及 ${res.chapterCount} 章`);
        if (res.truncated) summary.push(`显示前 ${res.matches.length} 处`);
        meta.textContent = summary.join(' · ');
        const groups = new Map();
        res.matches.forEach((m, i) => {
            let group = groups.get(m.chapter);
            if (!group) {
                group = { title: m.chapterTitle, items: [] };
                groups.set(m.chapter, group);
            }
            group.items.push({ m, i, n: group.items.length + 1 });
        });
        const frag = document.createDocumentFragment();
        for (const group of groups.values()) {
            const section = document.createElement('section');
            section.className = 'search-group';
            const head = document.createElement('div');
            head.className = 'search-group-head';
            const title = document.createElement('span');
            title.className = 'search-group-title';
            title.textContent = group.title;
            const count = document.createElement('span');
            count.className = 'search-group-count';
            count.textContent = `${group.items.length} 处`;
            head.append(title, count);
            const items = document.createElement('div');
            items.className = 'search-group-list';
            for (const { m, i, n } of group.items) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'search-result';
                btn.dataset.resultIndex = String(i);
                btn.setAttribute('aria-label', `第 ${n} 处：${m.snippet}`);
                const metaRow = document.createElement('span');
                metaRow.className = 'search-result-meta';
                const order = document.createElement('span');
                order.className = 'search-result-order';
                order.textContent = `第 ${n} 处`;
                const go = document.createElement('span');
                go.className = 'search-result-go';
                go.setAttribute('aria-hidden', 'true');
                go.textContent = '›';
                metaRow.append(order, go);
                const snippet = document.createElement('span');
                snippet.className = 'search-result-snippet';
                if (m.matchIndex >= 0) {
                    const a = m.matchIndex, b = Math.min(m.snippet.length, a + m.queryLength);
                    if (a > 0) snippet.appendChild(document.createTextNode(m.snippet.slice(0, a)));
                    const mark = document.createElement('mark');
                    mark.textContent = m.snippet.slice(a, b);
                    snippet.appendChild(mark);
                    if (b < m.snippet.length) snippet.appendChild(document.createTextNode(m.snippet.slice(b)));
                } else snippet.textContent = m.snippet;
                btn.append(metaRow, snippet);
                items.appendChild(btn);
            }
            section.append(head, items);
            frag.appendChild(section);
        }
        list.appendChild(frag);
    }
    function openSearch() {
        if (!state.book || state.animating) return;
        closeReaderMenu();
        hideSearchNav();
        setChromeVisible(true);
        $('searchMask').hidden = false;
        $('searchSheet').hidden = false;
        renderSearchResults();
        setTimeout(() => { try { $('searchInput').focus(); } catch (e) { /* ignore */ } }, 140);
    }
    function hideSearchSheet() {
        $('searchMask').hidden = true;
        $('searchSheet').hidden = true;
        if (searchTimer) { clearTimeout(searchTimer); searchTimer = 0; }
        hideSearchNav();
    }
    function closeSearch() {
        hideSearchSheet();
        if (state.book && !$('readerView').hidden && state.chromeVisible && $('settingsSheet').hidden && $('tocDrawer').hidden && $('versionsSheet').hidden) setChromeVisible(false);
    }
    function targetRatioForLocation(chapterIdx, bid, part, offset) {
        const ch = state.book && state.book.chapters && state.book.chapters[chapterIdx];
        if (!ch) return 0;
        let before = 0, total = 0, target = null;
        for (const b of ch.blocks || []) {
            if (!b || b.t === 'hr' || isBlockDeleted(b)) continue;
            if (b.t === 'u' && (state.settings.showUserMessages === false || (b.mid && isUserMidHidden(b.mid)))) continue;
            const parts = blockParagraphs(getEffectiveBlock(b));
            const len = parts.reduce((n, p) => n + p.text.length, 0);
            if (b.bid === bid) {
                let inBlock = 0;
                for (const p of parts) {
                    if (p.index === (part | 0)) { inBlock += Math.min(Math.max(0, offset | 0), p.text.length); break; }
                    inBlock += p.text.length;
                }
                target = before + inBlock;
            }
            before += len;
            total += len;
        }
        if (target == null || total <= 0) return 0;
        return clamp(target / total, 0, 1);
    }
    function jumpToLocation(chapterIdx, bid, part, offset, annId) {
        if (!state.book || !state.book.chapters[chapterIdx]) return;
        const ratio = targetRatioForLocation(chapterIdx, bid, part, offset);
        saveProgressNow();
        state.animating = false;
        gesture = null;
        setChromeVisible(false);
        renderChapter(chapterIdx, { restoreRatio: ratio, animateDir: '' });
        if (state.settings.mode !== 'scroll' && annId) {
            requestAnimationFrame(() => {
                if (!state.book || state.chapter !== chapterIdx) return;
                const mark = Array.from($('pageFlow').querySelectorAll('.underline-mark[data-ann-id]')).find(el => el.dataset.annId === annId);
                if (!mark) return;
                const rect = mark.getBoundingClientRect();
                const vr = $('pageViewport').getBoundingClientRect();
                if (!(rect.width > 0 && rect.height > 0)) return;
                if (rect.left < vr.left - 1 || rect.right > vr.right + 1) {
                    const offsetX = rect.left - vr.left + state.page * state.pageWidth + rect.width / 2;
                    const page = clamp(Math.floor(offsetX / Math.max(1, state.pageWidth)), 0, state.pageCount - 1);
                    if (page !== state.page) { layoutPaged({ page }); saveProgressNow(); }
                }
            });
        }
    }
    function jumpToAnnotation(annId) {
        const hit = getResolvedAnnotations().find(x => x.ann.id === annId);
        if (!hit) { toast('这条划线所在的版本当前没有显示'); return; }
        closeToc();
        jumpToLocation(hit.chapter, hit.block.bid, hit.part, hit.start, annId);
        openAnnotationPreview(annId);
    }
    function jumpToSearchResult(index) {
        const m = searchMatches[index];
        if (!m) return;
        const navMatches = searchMatches.slice();
        hideSearchSheet();
        jumpToLocation(m.chapter, m.bid, m.part, m.offset, '');
        state.searchNav = { matches: navMatches, index, total: searchLastTotal || navMatches.length };
        updateSearchNavBar();
    }
    /**
     * v1.2.4：删除正文后清理底部搜索浮条里的失效命中（软删除的 bid 不再可跳）。
     * 当前命中还在就保持原命中；当前命中被删就落到原位置后的第一条，没有则前一条；全删光则收起浮条。
     */
    function pruneSearchNavAfterDelete() {
        const nav = state.searchNav;
        if (!nav || !Array.isArray(nav.matches) || !nav.matches.length) return;
        const alive = new Set();
        if (state.book) {
            for (const ch of state.book.chapters || []) {
                for (const b of (ch && ch.blocks) || []) if (b && b.bid && !isBlockDeleted(b)) alive.add(b.bid);
            }
        }
        const current = nav.matches[nav.index] || null;
        const kept = [];
        let nextIndex = 0;
        let beforeCount = 0;
        for (let i = 0; i < nav.matches.length; i++) {
            const m = nav.matches[i];
            if (!m || !alive.has(m.bid)) continue;
            if (m === current) nextIndex = kept.length;
            if (i < nav.index) beforeCount++;
            kept.push(m);
        }
        if (!kept.length) { hideSearchNav(); return; }
        if (!current || !alive.has(current.bid)) nextIndex = Math.min(beforeCount, kept.length - 1);
        nav.matches = kept;
        nav.index = clamp(nextIndex, 0, kept.length - 1);
        updateSearchNavBar();
    }
    /** 搜索结果浮条：上一条 / 下一条（只在跳进正文后用，不遮挡搜索面板） */
    function hideSearchNav() {
        state.searchNav = null;
        const bar = $('searchJumpBar');
        if (bar) bar.hidden = true;
    }
    function updateSearchNavBar() {
        const nav = state.searchNav;
        const bar = $('searchJumpBar');
        if (!bar) return;
        if (!nav || !Array.isArray(nav.matches) || !nav.matches.length) { bar.hidden = true; return; }
        bar.hidden = false;
        $('searchJumpPos').textContent = `${nav.index + 1} / ${nav.matches.length}`;
        $('searchJumpPrev').disabled = nav.index <= 0;
        $('searchJumpNext').disabled = nav.index >= nav.matches.length - 1;
    }
    function stepSearchNav(delta) {
        const nav = state.searchNav;
        if (!nav || !Array.isArray(nav.matches)) return false;
        const next = clamp((Number(nav.index) || 0) + (Number(delta) || 0), 0, nav.matches.length - 1);
        if (next === nav.index) return false;
        const m = nav.matches[next];
        if (!m) return false;
        nav.index = next;
        hideSearchSheet();
        jumpToLocation(m.chapter, m.bid, m.part, m.offset, '');
        state.searchNav = nav;
        updateSearchNavBar();
        return true;
    }
    function jumpToSearchNavMatch(index) {
        const nav = state.searchNav;
        if (!nav || !nav.matches[index]) return false;
        return stepSearchNav(index - (Number(nav.index) || 0));
    }
    function closeReaderMenu() {
        const menu = $('readerMenu');
        const btn = $('menuTopBtn');
        if (menu) menu.hidden = true;
        if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    function openReaderMenu() {
        if (!state.book || state.animating || !state.chromeVisible) return;
        const menu = $('readerMenu');
        const btn = $('menuTopBtn');
        if (!menu || !btn) return;
        updateBookmarkUI();
        menu.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
    }
    async function turnPage(dir, { silent = false } = {}) {
        if (!state.book || state.animating || gesture) return false;
        const mode = state.settings.mode;
        if (mode === 'scroll') return false;
        const target = getAdjacentTarget(dir);
        if (!target) {
            if (!silent) toast(dir === 'next' ? '已经是最后一页' : '已经是第一页');
            return false;
        }
        const session = state.session;
        state.animating = true;
        let trialFlip = null;
        try {
            if (mode === 'slide') {
                if (target.cross) {
                    if (slideNeighborReady(dir)) {
                        const promoted = await animateSlideCrossChapter(dir, session);
                        if (promoted) return true;
                        if (session !== state.session || !state.book) return false;
                    }
                    saveProgressNow();
                    renderChapter(target.chapter, { restoreRatio: target.page === 0 ? 0 : 1, animateDir: dir });
                    return true;
                }
                await animateSlideScrollTo(slidePageLeft(target.page));
                if (session !== state.session || !state.book) return false;
                commitSlidePage(target.page);
                return true;
            }
            trialFlip = setupFlip(dir, target);
            await animateCurlProgress(trialFlip, trialFlip.endProgress, 480);
            if (session !== state.session || !state.book) return false;
            return commitFlip(trialFlip);
        } catch (err) {
            console.warn('翻页失败', err);
            if (session === state.session) {
                if (trialFlip?.bounceBackBase) setFlowX($('pageFlow'), -state.page * trialFlip.width);
                clearPageTransients();
                toast('翻页失败，请再试一次');
            }
            return false;
        } finally {
            if (session === state.session) state.animating = false;
        }
    }

    /* ── 手势：横向拖动跟手，松手过阈值才翻；不拖动的轻触用来呼出/收起上下栏 ── */
    function pointerDown(e) {
        if (!state.book || state.settings.mode === 'scroll' || state.animating || gesture) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest?.('button, a, .underline-mark, input, textarea, select')) return;
        if (hasLiveSelection()) return;
        gesture = {
            id: e.pointerId, startX: e.clientX, startY: e.clientY, startTime: performance.now(),
            dir: null, locked: false, vertical: false, verticalDir: '', target: null, extra: null, flip: null,
            width: state.pageWidth, session: state.session, targetMode: state.settings.mode,
            startScroll: state.settings.mode === 'slide' ? $('pageViewport').scrollLeft : 0,
        };
        try { $('pageViewport').setPointerCapture(e.pointerId); } catch (err) { /* 旧内核忽略 */ }
    }
    function pointerMove(e) {
        const g = gesture;
        if (!g || e.pointerId !== g.id) return;
        if (g.session !== state.session) { gesture = null; return; }
        if (hasLiveSelection()) { gesture = null; return; }
        const rx = e.clientX - g.startX;
        const ry = e.clientY - g.startY;
        if (g.vertical) return;
        if (!g.locked) {
            if (Math.abs(rx) < 14 && Math.abs(ry) < 14) return;
            if (Math.abs(ry) > Math.abs(rx)) {
                g.vertical = true;
                g.verticalDir = ry > 0 ? 'down' : 'up';
                return;
            }
            g.locked = true;
            g.dir = rx < 0 ? 'next' : 'prev';
            g.target = getAdjacentTarget(g.dir);
            if (!g.target) return;
            if (g.targetMode === 'flip') {
                const tr = setupFlip(g.dir, g.target);
                g.flip = tr;
                g.target = tr.target;
            }
        }
        const signed = g.dir === 'next' ? Math.min(0, rx) : Math.max(0, rx);
        if (g.targetMode === 'slide') {
            const vp = $('pageViewport');
            const base = Number.isFinite(g.startScroll) ? g.startScroll : slideOrigin + state.page * (g.width || state.pageWidth);
            const pageWidth = g.width || state.pageWidth;
            let low = 0;
            let high = Math.max(0, vp.scrollWidth - vp.clientWidth);
            if (g.dir === 'next' && g.target) high = Math.min(high, slideOrigin + (g.target.cross ? state.pageCount : g.target.page) * pageWidth);
            else if (g.dir === 'prev' && g.target) low = Math.max(low, slideOrigin + (g.target.cross ? -1 : g.target.page) * pageWidth);
            vp.scrollLeft = clamp(base - signed, low, high);
        } else if (g.targetMode === 'flip' && g.flip) {
            const tr = g.flip;
            const progress = g.dir === 'next'
                ? clamp(-signed / tr.width, 0, 1)
                : 1 - clamp(signed / tr.width, 0, 1);
            setCurlProgress(tr, progress);
        }
    }
    async function endPointer(e, cancelled) {
        const g = gesture;
        if (!g || e.pointerId !== g.id) return;
        gesture = null;
        try { $('pageViewport').releasePointerCapture(g.id); } catch (err) { /* ignore */ }
        if (g.session !== state.session) return;
        if (hasLiveSelection()) return;
        if (!g.locked) {
            if (g.vertical) {
                const dy = e.clientY - g.startY;
                const dx = e.clientX - g.startX;
                if (!cancelled && g.verticalDir === 'down' && dy >= 36 && Math.abs(dx) <= dy) performSwipeAction('down');
                else if (!cancelled && Math.abs(dy) < 24 && Math.abs(dx) < 24) handleReaderTap(e.clientX, e.clientY);
                return;
            }
            if (!cancelled) handleReaderTap(e.clientX, e.clientY);
            return;
        }
        const rawX = e.clientX - g.startX;
        const signed = g.dir === 'next' ? Math.min(0, rawX) : Math.max(0, rawX);
        const dist = Math.abs(signed);
        const elapsed = Math.max(1, performance.now() - g.startTime);
        const threshold = Math.min(92, Math.max(36, (g.width || state.pageWidth) * 0.17));
        const complete = !cancelled && Boolean(g.target) && (dist >= threshold || (dist >= 28 && dist / elapsed > 0.35));
        if (g.targetMode === 'slide') {
            const width = g.width || state.pageWidth;
            if (dist < 24) {
                $('pageViewport').scrollLeft = slideOrigin + state.page * width;
                if (!cancelled) handleReaderTap(e.clientX, e.clientY);
                return;
            }
            state.animating = true;
            try {
                if (complete && g.target) {
                    if (g.target.cross) {
                        const promoted = slideNeighborReady(g.dir) ? await animateSlideCrossChapter(g.dir, g.session) : null;
                        if (g.session !== state.session || !state.book) return;
                        if (!promoted) {
                            saveProgressNow();
                            renderChapter(g.target.chapter, { restoreRatio: g.target.page === 0 ? 0 : 1, animateDir: g.dir });
                        }
                    } else {
                        await animateSlideScrollTo(slideOrigin + g.target.page * width);
                        if (g.session !== state.session || !state.book) return;
                        commitSlidePage(g.target.page);
                    }
                } else {
                    await animateSlideScrollTo(slideOrigin + state.page * width);
                }
            } catch (err) {
                console.warn('手势翻页失败', err);
                if (g.session === state.session) $('pageViewport').scrollLeft = slideOrigin + state.page * width;
            } finally {
                if (g.session === state.session) state.animating = false;
            }
            return;
        }
        if (!complete && dist < 24) {
            try {
                if (g.targetMode === 'flip') {
                    clearPageTransients();
                }
            } catch (err) { /* 忽略预览复位失败 */ }
            if (!cancelled) handleReaderTap(e.clientX, e.clientY);
            return;
        }
        if (g.targetMode === 'flip' && !g.target) return;
        state.animating = true;
        try {
            if (g.targetMode === 'flip') await finishFlipDrag(g, complete);
        } catch (err) {
            console.warn('手势翻页失败', err);
            if (g.session === state.session) {
                if (g.flip?.bounceBackBase) setFlowX($('pageFlow'), -state.page * g.flip.width);
                clearPageTransients();
            }
        } finally {
            if (g.session === state.session) state.animating = false;
        }
    }
    function handleKey(e) {
        if (!state.book || state.settings.mode === 'scroll') return;
        if (!$('settingsSheet').hidden || !$('tocDrawer').hidden || !$('versionsSheet').hidden || !$('annotationSheet').hidden || !$('editSheet').hidden || !$('editPageSheet').hidden || !$('searchSheet').hidden) return;
        if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); void turnPage('next'); }
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); void turnPage('prev'); }
    }
    /** Android 原生壳拦截音量键后调用（通过 window.__readerVolumeKey）；返回 true 表示已处理。 */
    function handleVolumeKey(dir) {
        if (!state.book || state.settings.volumeKeys !== true || $('readerView').hidden) return false;
        if (!$('settingsSheet').hidden || !$('tocDrawer').hidden || !$('versionsSheet').hidden || !$('annotationSheet').hidden || !$('editSheet').hidden || !$('editPageSheet').hidden || !$('searchSheet').hidden || !$('readerMenu').hidden || !$('chapterRenameSheet').hidden || !$('chapterDeleteSheet').hidden || !$('markStyleSheet').hidden) return false;
        if (hasLiveSelection()) return false;
        if (dir === 'down') return performTapAction('nextPage');
        if (dir === 'up') return performTapAction('prevPage');
        return false;
    }
    window.__readerVolumeKey = function (dir) {
        try { return handleVolumeKey(dir) ? '1' : '0'; } catch (e) { return '0'; }
    };
    function handleResize() {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            if (!state.book || state.settings.mode === 'scroll' || $('readerPaged').hidden || state.animating || gesture) return;
            const ratio = currentReadingRatio();
            clearPageTransients();
            layoutPaged({ ratio });
            saveProgressNow();
        }, 90);
    }
    let scrollProgressFrame = 0;
    function bindReader() {
        $('backBtn').addEventListener('click', closeReader);
        // 系统浮动 ActionMode 在长按的早期就可能已经启动，不能等 selectionchange 才关；
        // 在正文上按下时先把原生壳的抑制开关拨到 true，输入框仍保留系统剪贴板菜单。
        document.addEventListener('pointerdown', e => {
            if (!$('readerView').hidden) setNativeSelectionMenuSuppressed(!isEditableElement(e.target));
        }, true);
        document.addEventListener('focusin', e => {
            if (!$('readerView').hidden && isEditableElement(e.target)) setNativeSelectionMenuSuppressed(false);
        });
        $('readerView').addEventListener('click', e => {
            const annMark = e.target.closest?.('.underline-mark[data-ann-id]');
            if (annMark) {
                e.preventDefault();
                e.stopPropagation();
                closeReaderMenu();
                dismissSelection();
                openAnnotationPreview(annMark.dataset.annId);
                return;
            }
            if (!$('readerMenu').hidden && !e.target.closest?.('#readerMenu, #menuTopBtn')) closeReaderMenu();
            const hideBtn = e.target.closest?.('.user-hide-btn');
            if (hideBtn && hideBtn.dataset.mid) {
                e.preventDefault();
                e.stopPropagation();
                void setUserMessageHidden(hideBtn.dataset.mid, true);
                return;
            }
            const showBtn = e.target.closest?.('.user-show-btn');
            if (!showBtn || !showBtn.dataset.mid) return;
            e.preventDefault();
            e.stopPropagation();
            void setUserMessageHidden(showBtn.dataset.mid, false);
        });
        $('bookmarkTopBtn').addEventListener('click', () => toggleBookmarkAtCurrent());
        $('prevChapter').addEventListener('click', () => goChapter(state.chapter - 1, 'prev'));
        $('nextChapter').addEventListener('click', () => goChapter(state.chapter + 1, 'next'));
        $('prevChapterBar').addEventListener('click', () => goChapter(state.chapter - 1, 'prev'));
        $('nextChapterBar').addEventListener('click', () => goChapter(state.chapter + 1, 'next'));
        $('readerScroll').addEventListener('scroll', () => {
            if (state.settings.mode !== 'scroll') return;
            scheduleSaveProgress();
            // v1.2.8：一帧最多刷一次进度/书签/四角信息，滚动密集触发时不再每个事件都跑一遍热路径。
            if (scrollProgressFrame) return;
            scrollProgressFrame = requestAnimationFrame(() => {
                scrollProgressFrame = 0;
                if (!state.book || state.settings.mode !== 'scroll' || $('readerView').hidden) return;
                updateProgressUI();
            });
        }, { passive: true });
        const scEl = $('readerScroll');
        scEl.addEventListener('touchstart', e => {
            scrollSwipe = null;
            if (e.target.closest?.('button, a, .underline-mark')) return;
            if (hasLiveSelection()) return;
            if (state.settings.mode !== 'scroll' || !state.book || state.animating || state.chromeVisible) return;
            if (e.touches.length !== 1 || scEl.scrollTop > 0.5) return;
            const t = e.touches[0];
            scrollSwipe = { id: t.identifier, startX: t.clientX, startY: t.clientY };
        }, { passive: true });
        scEl.addEventListener('touchmove', e => {
            const s = scrollSwipe;
            if (!s) return;
            const t = [...e.touches].find(x => x.identifier === s.id);
            if (!t) { scrollSwipe = null; return; }
            if (hasLiveSelection()) { scrollSwipe = null; return; }
            const dx = t.clientX - s.startX;
            const dy = t.clientY - s.startY;
            if ((Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) || dy < -10) scrollSwipe = null;
        }, { passive: true });
        scEl.addEventListener('touchend', e => {
            const s = scrollSwipe;
            scrollSwipe = null;
            if (!s) return;
            const t = [...(e.changedTouches || [])].find(x => x.identifier === s.id);
            if (!t) return;
            if (hasLiveSelection()) return;
            const dx = t.clientX - s.startX;
            const dy = t.clientY - s.startY;
            if (dy >= 36 && Math.abs(dx) <= dy) {
                suppressScrollClickUntil = performance.now() + 450;
                performSwipeAction('down');
            }
        }, { passive: true });
        scEl.addEventListener('touchcancel', () => { scrollSwipe = null; }, { passive: true });
        $('readerScroll').addEventListener('click', e => {
            if (state.settings.mode !== 'scroll' || !state.book || state.animating) return;
            if (performance.now() < suppressScrollClickUntil) { suppressScrollClickUntil = 0; return; }
            if (e.target.closest?.('button, a, .underline-mark')) return;
            const sel = window.getSelection?.();
            if (sel && String(sel).trim()) return;
            handleReaderTap(e.clientX, e.clientY);
        });
        const vp = $('pageViewport');
        vp.addEventListener('pointerdown', pointerDown);
        vp.addEventListener('pointermove', pointerMove);
        vp.addEventListener('pointerup', e => { void endPointer(e, false); });
        vp.addEventListener('pointercancel', e => { void endPointer(e, true); });
        document.addEventListener('keydown', handleKey);
        window.addEventListener('resize', handleResize);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') saveProgressNow();
            else if (state.book) {
                setNativeImmersive(true);
                updateCornerClock();
                refreshBattery();
            }
        });
        window.addEventListener('pagehide', saveProgressNow);
        window.addEventListener('blur', saveProgressNow);
    }
    function bindVersions() {
        $('versionTopBtn').addEventListener('click', openVersions);
        $('versionsClose').addEventListener('click', closeVersions);
        $('versionsMask').addEventListener('click', closeVersions);
        $('versionsList').addEventListener('click', e => {
            const btn = e.target.closest?.('.version-step');
            if (!btn || !btn.dataset.mid) return;
            e.preventDefault();
            e.stopPropagation();
            void switchMessageVersion(btn.dataset.mid, Number(btn.dataset.verDir) || 1);
        });
        document.addEventListener('click', e => {
            const mark = e.target.closest?.('.inline-version-mark');
            if (!mark || !mark.dataset.mid) return;
            e.preventDefault();
            e.stopPropagation();
            void switchMessageVersion(mark.dataset.mid, 1);
        });
    }
    function goChapter(idx, dir) {
        if (!state.book || state.animating) return;
        if (idx < 0 || idx >= state.book.chapters.length) return;
        saveProgressNow();
        renderChapter(idx, { restoreRatio: 0, animateDir: dir });
        setChromeVisible(false);
    }
    async function openBook(id) {
        let book = null;
        try { book = await bookGet(id); } catch (e) { console.warn(e); }
        if (!book) { toast('没有找到这本书，可能已被移除'); await refreshShelf(); return; }
        if (migrateLegacyMessageIds(book)) {
            try { await saveBook(book, { keepAddedAt: true }); } catch (e) { console.warn('旧书用户消息编号保存失败', e); }
        }
        // v1.2.6：每次打开书都按当前启用的自定义渲染规则重建（规则没变时签名相同直接跳过）。
        // 关掉规则 → 重建回原文 base 块；旧版没有原文快照的书无从恢复，提示重新导入一次。
        try {
            if (applyRenderRulesToBook(book)) await saveBook(book, { keepAddedAt: true });
            else if (!book.messageSources && getEnabledCustomRenderRules().length) {
                toast('这本是旧版导入的书，需重新导入一次原始 JSONL 后才能随规则开关即时渲染', 3600);
            }
        } catch (e) { console.warn('自定义渲染规则动态应用失败', e); }
        state.session += 1;
        state.animating = false;
        state.merging = false;
        gesture = null;
        clearPageTransients();
        clearSlideNeighbors();
        state.book = book;
        const p = loadProgress(id);
        const startChapter = p ? clamp(p.chapter, 0, book.chapters.length - 1) : 0;
        const restoreRatio = p ? clamp(p.ratio, 0, 1) : 0;
        state.mergeMode = false;
        state.mergeSelected.clear();
        closeSettings();
        closeToc();
        $('versionsMask').hidden = true;
        $('versionsSheet').hidden = true;
        closeAnnotationSheet();
        closeEditSheet();
        closeEditPageSheet();
        hideSearchSheet();
        closeReaderMenu();
        dismissSelection();
        $('shelfView').hidden = true;
        $('readerView').hidden = false;
        setChromeVisible(false);
        setNativeImmersive(true);
        document.body.classList.add('is-reading');
        syncNativeReadingFlags();
        $('readerBookTitle').textContent = book.title || '未命名';
        state.bookmarks = loadBookmarks(id).filter(b => b.chapter >= 0 && b.chapter < book.chapters.length);
        updateCornerClock();
        refreshBattery();
        renderChapter(startChapter, { restoreRatio, animateDir: '' });
    }
    function closeReader() {
        if (!state.book) { return; }
        saveProgressNow();
        clearTimeout(state.progressTimer);
        state.session += 1;
        state.animating = false;
        state.merging = false;
        gesture = null;
        clearPageTransients();
        clearSlideNeighbors();
        setNativeImmersive(false);
        $('tocMask').hidden = true;
        $('tocDrawer').hidden = true;
        $('settingsMask').hidden = true;
        $('settingsSheet').hidden = true;
        $('versionsMask').hidden = true;
        $('versionsSheet').hidden = true;
        closeAnnotationSheet();
        closeEditSheet();
        closeEditPageSheet();
        hideSearchSheet();
        closeReaderMenu();
        dismissSelection();
        $('readerView').hidden = true;
        $('shelfView').hidden = false;
        document.body.classList.remove('is-reading');
        state.bookmarks = [];
        updateBookmarkUI();
        state.book = null;
        syncNativeReadingFlags();
        state.chapter = 0;
        state.page = 0;
        state.pageCount = 1;
        state.pageWidth = 0;
        state.mergeMode = false;
        state.mergeSelected.clear();
        setChromeVisible(false);
        refreshShelf();
        $('shelfView').scrollTop = 0;
    }

    /* ───────────────────────── 目录 ───────────────────────── */
    function closeTocItemMenu() {
        const menu = $('tocItemMenu');
        if (menu) menu.hidden = true;
        const anchor = tocMenuAnchor;
        if (anchor && anchor.isConnected) anchor.setAttribute('aria-expanded', 'false');
        tocMenuAnchor = null;
        tocMenuItemIndex = -1;
    }
    function openTocItemMenu(idx, anchor) {
        if (!state.book || state.mergeMode || !anchor || !Number.isInteger(idx) || !state.book.chapters[idx]) return;
        if (tocMenuAnchor === anchor && !$('tocItemMenu').hidden) { closeTocItemMenu(); return; }
        closeTocItemMenu();
        tocMenuAnchor = anchor;
        tocMenuItemIndex = idx;
        const menu = $('tocItemMenu');
        const deleteAction = $('tocItemMenuDelete');
        deleteAction.disabled = state.book.chapters.length <= 1;
        deleteAction.title = deleteAction.disabled ? '至少保留一章' : '';
        menu.hidden = false;
        anchor.setAttribute('aria-expanded', 'true');
        const rect = anchor.getBoundingClientRect();
        const mw = menu.offsetWidth;
        const mh = menu.offsetHeight;
        const left = Math.max(8, Math.min(rect.right - mw, window.innerWidth - mw - 8));
        let top = rect.bottom + 4;
        if (top + mh > window.innerHeight - 8) top = Math.max(8, rect.top - mh - 4);
        menu.style.left = left + 'px';
        menu.style.top = top + 'px';
    }
    function renderToc() {
        if (!state.book) return;
        cancelTocLongPress();
        closeTocItemMenu();
        const book = state.book;
        const bookmarksTab = state.tocTab === 'bookmarks';
        if (bookmarksTab && state.mergeMode) {
            state.mergeMode = false;
            state.mergeSelected.clear();
        }
        $('tocBookTitle').textContent = book.title || '未命名';
        const chars = bookChaptersChars(book.chapters);
        $('tocCount').textContent = bookmarksTab
            ? (state.bookmarks.length ? `${state.bookmarks.length} 个书签` : '还没有书签')
            : (state.mergeMode ? `共 ${book.chapters.length} 章 · 点选章节后可合并或批量删除` : `${book.chapters.length} 章 · 约 ${formatCount(chars)} 字`);
        $('tocTabChapters').classList.toggle('is-on', !bookmarksTab);
        $('tocTabBookmarks').classList.toggle('is-on', bookmarksTab);
        $('tocTabChapters').setAttribute('aria-selected', bookmarksTab ? 'false' : 'true');
        $('tocTabBookmarks').setAttribute('aria-selected', bookmarksTab ? 'true' : 'false');
        $('tocTabBookmarkCount').textContent = state.bookmarks.length ? String(state.bookmarks.length) : '';
        $('tocTools').hidden = bookmarksTab;
        if ($('tocLongPressHint')) $('tocLongPressHint').hidden = bookmarksTab || state.mergeMode;
        $('tocList').hidden = bookmarksTab;
        $('tocMergeBtn').textContent = state.mergeMode ? '退出多选' : '多选';
        $('tocMergeBtn').classList.toggle('is-on', state.mergeMode);
        $('tocMergeHint').hidden = bookmarksTab || !state.mergeMode;
        $('tocMergeBar').hidden = bookmarksTab || !state.mergeMode;

        const list = $('tocList');
        list.replaceChildren();
        const frag = document.createDocumentFragment();
        book.chapters.forEach((ch, i) => {
            const row = document.createElement('li');
            row.className = 'toc-row';
            const btn = document.createElement('button');
            btn.type = 'button';
            const isSelected = state.mergeMode && state.mergeSelected.has(i);
            btn.className = 'toc-item' + (i === state.chapter ? ' is-active' : '') + (isSelected ? ' is-selected' : '');
            btn.dataset.chapter = String(i);
            btn.title = '长按可多选';
            if (state.mergeMode) {
                btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
                const check = document.createElement('span');
                check.className = 'toc-check';
                check.setAttribute('aria-hidden', 'true');
                check.textContent = '✓';
                btn.appendChild(check);
            }
            const idx = document.createElement('span');
            idx.className = 'idx';
            idx.textContent = String(getChapterDisplayNo(ch, i)).padStart(2, '0');
            const tt = document.createElement('span');
            tt.className = 'tt';
            tt.textContent = getChapterTitle(ch, i);
            const copy = document.createElement('span');
            copy.className = 'toc-item-copy';
            const meta = document.createElement('span');
            meta.className = 'toc-meta';
            const chars = bookChaptersChars([ch]);
            meta.textContent = `${formatCount(chars)}字` + (chapterHasMultipleVersions(ch) ? ' · 多版本' : '');
            copy.append(tt, meta);
            btn.append(idx, copy);
            row.appendChild(btn);
            const menuBtn = document.createElement('button');
            menuBtn.type = 'button';
            menuBtn.className = 'toc-menu-btn';
            menuBtn.dataset.tocMenu = String(i);
            menuBtn.setAttribute('aria-label', `章节操作：${getChapterTitle(ch, i)}`);
            menuBtn.setAttribute('aria-haspopup', 'menu');
            menuBtn.setAttribute('aria-expanded', 'false');
            const dots = document.createElement('span');
            dots.className = 'toc-menu-dots';
            dots.setAttribute('aria-hidden', 'true');
            dots.append(document.createElement('i'), document.createElement('i'));
            menuBtn.appendChild(dots);
            menuBtn.hidden = state.mergeMode;
            row.appendChild(menuBtn);
            frag.appendChild(row);
        });
        list.appendChild(frag);
        renderTocBookmarks();
        updateTocMergeUI();
    }
    function setTocTab(tab) {
        if (!state.book) return;
        if (tab !== 'chapters' && tab !== 'bookmarks') return;
        state.tocTab = tab;
        if (tab === 'bookmarks' && state.mergeMode) {
            state.mergeMode = false;
            state.mergeSelected.clear();
        }
        renderToc();
        if (tab === 'chapters') {
            requestAnimationFrame(() => {
                const active = $('tocList').querySelector('.toc-item.is-active');
                if (active) active.scrollIntoView({ block: 'center' });
            });
        }
    }
    function openToc() {
        if (!state.book) return;
        closeReaderMenu();
        setChromeVisible(true);
        state.tocTab = 'chapters';
        state.mergeMode = false;
        state.mergeSelected.clear();
        renderToc();
        $('tocMask').hidden = false;
        $('tocDrawer').hidden = false;
        requestAnimationFrame(() => {
            const active = $('tocList').querySelector('.toc-item.is-active');
            if (active) active.scrollIntoView({ block: 'center' });
        });
    }
    function closeToc() {
        cancelTocLongPress();
        closeTocItemMenu();
        $('tocMask').hidden = true;
        $('tocDrawer').hidden = true;
        state.mergeMode = false;
        state.mergeSelected.clear();
        if (state.book && !$('readerView').hidden && state.chromeVisible && $('settingsSheet').hidden) setChromeVisible(false);
    }
    /* ── v1.8.0 目录长按：按住约 0.5 秒进入多选，不干扰正常轻点与滚动 ── */
    function cancelTocLongPress() {
        if (!tocLongPress) return;
        if (tocLongPress.timer) clearTimeout(tocLongPress.timer);
        if (tocLongPress.el) tocLongPress.el.classList.remove('is-pressing');
        tocLongPress = null;
    }
    function beginTocLongPress(e) {
        if (!state.book || state.mergeMode || !Array.isArray(state.book.chapters)) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.isPrimary === false) return;
        const btn = e.target.closest?.('.toc-item');
        if (!btn) return;
        const idx = Number(btn.dataset.chapter);
        if (!Number.isInteger(idx) || !state.book.chapters[idx]) return;
        cancelTocLongPress();
        const press = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, idx, el: btn, timer: 0, triggered: false };
        btn.classList.add('is-pressing');
        press.timer = setTimeout(() => {
            if (tocLongPress !== press) return;
            press.timer = 0;
            press.el.classList.remove('is-pressing');
            // 计时到点时再确认：目录仍开着、还是同一本书、没切进多选或重命名状态
            if (!state.book || state.mergeMode || $('tocDrawer').hidden || !state.book.chapters[idx]) { tocLongPress = null; return; }
            if (!$('chapterRenameSheet').hidden) { tocLongPress = null; return; }
            press.triggered = true;
            enterTocSelection(idx);
            // renderToc 会重建列表并清掉正在按住的项；保留 press 到 pointerup，才能在抬手时吞掉补发的 click
            tocLongPress = press;
        }, TOC_LONG_PRESS_MS);
        tocLongPress = press;
    }
    function moveTocLongPress(e) {
        const press = tocLongPress;
        if (!press || e.pointerId !== press.pointerId || press.triggered) return;
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TOC_LONG_PRESS_MOVE) cancelTocLongPress();
    }
    function endTocLongPress(e) {
        const press = tocLongPress;
        if (!press || (e && e.pointerId !== undefined && e.pointerId !== press.pointerId)) return;
        if (press.triggered) {
            // 长按进入多选后，抬起手指可能再补发一次 click；捕获阶段吞掉它，避免立刻取消选中
            tocSuppressClickUntil = Date.now() + 380;
        }
        cancelTocLongPress();
    }
    function updateTocActive() {
        const items = $('tocList').querySelectorAll('.toc-item');
        items.forEach(btn => btn.classList.toggle('is-active', Number(btn.dataset.chapter) === state.chapter));
    }
    function updateTocMergeUI() {
        const count = state.mergeSelected.size;
        $('tocMergeCount').textContent = `已选 ${count} 章`;
        $('tocMergeConfirm').disabled = count < 2;
        $('tocBatchDeleteBtn').disabled = count < 1;
        $('tocList').querySelectorAll('.toc-item').forEach(btn => {
            const i = Number(btn.dataset.chapter);
            const on = state.mergeMode && state.mergeSelected.has(i);
            btn.classList.toggle('is-selected', on);
            if (state.mergeMode) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }
    function setMergeMode(on) {
        if (!state.book) return;
        if (on) state.tocTab = 'chapters';
        state.mergeMode = Boolean(on);
        state.mergeSelected.clear();
        renderToc();
        requestAnimationFrame(() => {
            const active = $('tocList').querySelector('.toc-item.is-active');
            if (active) active.scrollIntoView({ block: 'center' });
        });
    }
    function enterTocSelection(idx) {
        if (!state.book || !Number.isInteger(idx) || !state.book.chapters[idx]) return;
        state.tocTab = 'chapters';
        state.mergeMode = true;
        state.mergeSelected.clear();
        state.mergeSelected.add(idx);
        renderToc();
        requestAnimationFrame(() => {
            const row = $('tocList').querySelector(`.toc-item[data-chapter="${idx}"]`);
            if (row) row.scrollIntoView({ block: 'nearest' });
        });
    }
    function toggleTocSelection(idx) {
        if (!state.book || !state.mergeMode || !Number.isInteger(idx) || idx < 0 || idx >= state.book.chapters.length) return;
        if (state.mergeSelected.has(idx)) state.mergeSelected.delete(idx);
        else state.mergeSelected.add(idx);
        updateTocMergeUI();
    }
    function renumberAutoTitles(chapters) {
        let n = 0;
        for (const ch of chapters) {
            if (ch.title === '序章') continue;
            if (/^第\s*\d+\s*章$/.test(ch.title)) {
                n += 1;
                ch.title = `第 ${n} 章`;
            }
        }
    }
    async function mergeSelectedChapters() {
        if (!state.book || !state.mergeMode || state.merging || state.animating) return false;
        const oldBook = state.book;
        const selected = Array.from(state.mergeSelected)
            .filter(i => Number.isInteger(i) && i >= 0 && i < oldBook.chapters.length)
            .sort((a, b) => a - b);
        if (selected.length < 2) { toast('至少选择 2 章才能合并'); return false; }
        state.merging = true;
        try {
            const selSet = new Set(selected);
            const first = selected[0];
            const charsOf = blocks => bookChaptersChars([{ blocks }]);
            const mergedBlocks = [];
            for (const i of selected) {
                for (const b of oldBook.chapters[i].blocks) mergedBlocks.push({ ...b });
            }
            const oldChapter = state.chapter;
            const oldRatio = currentReadingRatio();

            const newChapters = [];
            const oldToNew = new Array(oldBook.chapters.length).fill(-1);
            let mergedIndex = -1;
            for (let i = 0; i < oldBook.chapters.length; i++) {
                if (selSet.has(i)) {
                    if (i === first) {
                        mergedIndex = newChapters.length;
                        newChapters.push({ title: oldBook.chapters[i].title, blocks: mergedBlocks });
                    }
                    oldToNew[i] = mergedIndex;
                } else {
                    oldToNew[i] = newChapters.length;
                    newChapters.push({ title: oldBook.chapters[i].title, blocks: oldBook.chapters[i].blocks });
                }
            }
            renumberAutoTitles(newChapters);
            const mergedTitle = newChapters[mergedIndex].title;

            const newChapter = oldToNew[oldChapter];
            let newRatio = oldRatio;
            if (selSet.has(oldChapter)) {
                let before = 0;
                for (const i of selected) if (i < oldChapter) before += charsOf(oldBook.chapters[i].blocks);
                const current = charsOf(oldBook.chapters[oldChapter].blocks);
                const total = Math.max(1, charsOf(mergedBlocks));
                newRatio = clamp((before + oldRatio * current) / total, 0, 1);
            }

            const newBookmarks = [];
            for (const bm of state.bookmarks) {
                if (!bm || bm.chapter < 0 || bm.chapter >= oldBook.chapters.length) continue;
                const chIdx = oldToNew[bm.chapter];
                if (chIdx < 0) continue;
                let bmRatio = bm.ratio;
                if (selSet.has(bm.chapter)) {
                    let before = 0;
                    for (const i of selected) if (i < bm.chapter) before += charsOf(oldBook.chapters[i].blocks);
                    const current = charsOf(oldBook.chapters[bm.chapter].blocks);
                    bmRatio = clamp((before + bm.ratio * current) / Math.max(1, charsOf(mergedBlocks)), 0, 1);
                }
                newBookmarks.push({ ...bm, chapter: chIdx, ratio: Number(bmRatio.toFixed(6)) });
            }

            const newBook = Object.assign({}, oldBook, { chapters: newChapters });
            try {
                await saveBook(newBook, { keepAddedAt: true });
            } catch (err) {
                console.warn('合并章节保存失败', err);
                toast('合并失败，章节没有改动');
                return false;
            }
            if (state.book !== oldBook) return false;
            state.book = newBook;
            state.chapter = clamp(newChapter, 0, newChapters.length - 1);
            state.bookmarks = newBookmarks;
            saveBookmarks();
            state.mergeMode = false;
            state.mergeSelected.clear();
            if (!$('tocDrawer').hidden) renderToc();
            renderChapter(state.chapter, { restoreRatio: newRatio, animateDir: '' });
            toast(`已将 ${selected.length} 章合并为《${mergedTitle}》`, 2800);
            void refreshShelf();
            return true;
        } finally {
            state.merging = false;
        }
    }
    function bindToc() {
        $('tocBtn').addEventListener('click', openToc);
        $('tocTabChapters').addEventListener('click', () => setTocTab('chapters'));
        $('tocTabBookmarks').addEventListener('click', () => setTocTab('bookmarks'));
        $('tocClose').addEventListener('click', closeToc);
        $('tocMask').addEventListener('click', closeToc);
        $('tocMergeBtn').addEventListener('click', () => setMergeMode(!state.mergeMode));
        $('tocMergeCancel').addEventListener('click', () => { if (state.mergeMode) setMergeMode(false); });
        $('tocMergeConfirm').addEventListener('click', () => { void mergeSelectedChapters(); });
        $('tocBatchDeleteBtn').addEventListener('click', () => {
            if (!state.book || !state.mergeMode) return;
            const indices = [...state.mergeSelected]
                .filter(i => Number.isInteger(i) && state.book.chapters[i])
                .sort((a, b) => a - b);
            if (!indices.length) return;
            if (state.book.chapters.length - indices.length < 1) {
                toast('至少保留一章，不能全部删除', 2600);
                return;
            }
            openChapterBatchDeleteSheet(indices);
        });
        $('tocItemMenuRename').addEventListener('click', () => {
            const idx = tocMenuItemIndex;
            closeTocItemMenu();
            if (!state.book || !Number.isInteger(idx) || !state.book.chapters[idx]) return;
            openChapterRenameSheet(idx);
        });
        $('tocItemMenuDelete').addEventListener('click', () => {
            const idx = tocMenuItemIndex;
            closeTocItemMenu();
            if (!state.book || !Number.isInteger(idx) || !state.book.chapters[idx]) return;
            if (state.book.chapters.length <= 1) {
                toast('至少保留一章，不能删除最后一章', 2400);
                return;
            }
            closeToc();
            openChapterDeleteSheet(idx);
        });
        document.addEventListener('pointerdown', e => {
            if ($('tocItemMenu').hidden) return;
            if (e.target.closest?.('#tocItemMenu, .toc-menu-btn')) return;
            closeTocItemMenu();
        }, true);
        $('tocList').addEventListener('scroll', closeTocItemMenu, { passive: true });
        $('tocList').addEventListener('pointerdown', beginTocLongPress);
        document.addEventListener('pointermove', moveTocLongPress);
        document.addEventListener('pointerup', endTocLongPress);
        document.addEventListener('pointercancel', endTocLongPress);
        document.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') cancelTocLongPress(); }, true);
        $('tocList').addEventListener('contextmenu', e => { if (e.target.closest?.('.toc-item')) e.preventDefault(); });
        document.addEventListener('click', e => {
            if (Date.now() >= tocSuppressClickUntil) return;
            tocSuppressClickUntil = 0;
            e.preventDefault();
            e.stopPropagation();
        }, true);
        $('tocList').addEventListener('click', e => {
            const menuBtn = e.target.closest?.('.toc-menu-btn');
            if (menuBtn) {
                e.preventDefault();
                e.stopPropagation();
                if (state.mergeMode || !state.book) return;
                const idx = Number(menuBtn.dataset.tocMenu);
                if (!Number.isInteger(idx) || !state.book.chapters[idx]) return;
                openTocItemMenu(idx, menuBtn);
                return;
            }
            const btn = e.target.closest('.toc-item');
            if (!btn || !state.book) return;
            const idx = Number(btn.dataset.chapter);
            if (state.mergeMode) { toggleTocSelection(idx); return; }
            closeToc();
            if (Number.isFinite(idx) && idx !== state.chapter) {
                goChapter(idx, idx > state.chapter ? 'next' : 'prev');
            }
        });
        $('tocBookmarkList').addEventListener('click', e => {
            const del = e.target.closest('.toc-bookmark-del');
            if (del) {
                state.bookmarks = state.bookmarks.filter(b => b.id !== del.dataset.bmDel);
                saveBookmarks();
                updateBookmarkUI();
                renderToc();
                toast('已移除这个书签');
                return;
            }
            const jump = e.target.closest('.toc-bookmark-jump');
            if (!jump || !state.book) return;
            const bm = state.bookmarks.find(b => b.id === jump.dataset.bmId);
            if (!bm || bm.chapter < 0 || bm.chapter >= state.book.chapters.length) return;
            closeToc();
            saveProgressNow();
            renderChapter(bm.chapter, { restoreRatio: bm.ratio, animateDir: '' });
            setChromeVisible(false);
        });
        $('tocAnnotationList').addEventListener('click', e => {
            const btn = e.target.closest('.toc-annotation-jump');
            if (!btn || !btn.dataset.annId) return;
            jumpToAnnotation(btn.dataset.annId);
        });
        $('tocExportNotesBtn').addEventListener('click', () => { void exportCurrentBookNotes(); });
    }
    function bindReaderTools() {
        $('menuTopBtn').addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            if ($('readerMenu').hidden) openReaderMenu(); else closeReaderMenu();
        });
        $('menuBookmarkBtn').addEventListener('click', () => { closeReaderMenu(); toggleBookmarkAtCurrent(); });
        $('menuRenameChapterBtn').addEventListener('click', openChapterRenameSheet);
        $('menuDeleteChapterBtn').addEventListener('click', () => openChapterDeleteSheet());
        $('menuEditPageBtn').addEventListener('click', () => { closeReaderMenu(); openEditPageSheet(); });
        $('menuSearchBtn').addEventListener('click', () => { closeReaderMenu(); openSearch(); });
        $('menuExportBookBtn').addEventListener('click', async () => {
            closeReaderMenu();
            saveProgressNow();
            await exportSingleBook(state.book.id);
        });

        $('annotCopyBtn').addEventListener('click', () => { void copySelectionText(); });
        $('annotBookmarkBtn').addEventListener('click', () => { void underlineSelection(); });
        $('annotNoteBtn').addEventListener('click', noteSelection);
        $('annotEditBtn').addEventListener('click', editSelectionBlock);
        $('annotCancelBtn').addEventListener('click', dismissSelection);
        document.addEventListener('selectionchange', scheduleSelectionRefresh);
        document.addEventListener('scroll', () => { if (!$('annotToolbar').hidden) positionAnnotationToolbar(); }, true);
        // Android 拖选区手柄越出段落时，原生选区会自动横滚 pageViewport，把后面的页顶走；
        // 选区活动时把滚动钉回当前页，选区本身仍由 refreshSelectionToolbar 夹回起始段落。
        $('pageViewport').addEventListener('scroll', () => {
            if (state.settings.mode !== 'slide' || state.animating || !hasLiveSelection()) return;
            const vp = $('pageViewport');
            const left = slidePageLeft(state.page);
            if (Math.abs(vp.scrollLeft - left) > 0.5) vp.scrollLeft = left;
        }, { passive: true });
        window.addEventListener('resize', () => { if (!$('annotToolbar').hidden) positionAnnotationToolbar(); });

        $('chapterRenameClose').addEventListener('click', closeChapterRenameSheet);
        $('chapterRenameMask').addEventListener('click', closeChapterRenameSheet);
        $('chapterRenameCancel').addEventListener('click', closeChapterRenameSheet);
        $('chapterRenameSave').addEventListener('click', () => { void saveChapterRenameSheet(); });
        $('chapterRenameInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); void saveChapterRenameSheet(); }
        });
        $('chapterDeleteClose').addEventListener('click', closeChapterDeleteSheet);
        $('chapterDeleteMask').addEventListener('click', closeChapterDeleteSheet);
        $('chapterDeleteCancel').addEventListener('click', closeChapterDeleteSheet);
        $('chapterDeleteConfirm').addEventListener('click', () => { void confirmDeleteChapter(); });

        $('annotationClose').addEventListener('click', closeAnnotationSheet);
        $('annotationMask').addEventListener('click', closeAnnotationSheet);
        $('annotationCancelBtn').addEventListener('click', cancelAnnotationEdit);
        $('annotationEditBtn').addEventListener('click', () => { if (annotationPreviewId) openAnnotationEditor(annotationPreviewId); });
        $('annotationSaveBtn').addEventListener('click', () => { void saveAnnotationSheet(); });
        $('annotationDeleteBtn').addEventListener('click', () => { void deleteCurrentAnnotation(); });

        $('editPageClose').addEventListener('click', closeEditPageSheet);
        $('editPageMask').addEventListener('click', closeEditPageSheet);
        $('editPageList').addEventListener('click', e => {
            const btn = e.target.closest('.edit-page-item');
            if (!btn || !btn.dataset.bid) return;
            const bid = btn.dataset.bid;
            closeEditPageSheet();
            openEditSheet(bid);
        });
        $('editClose').addEventListener('click', closeEditSheet);
        $('editMask').addEventListener('click', closeEditSheet);
        $('editCancelBtn').addEventListener('click', closeEditSheet);
        $('editSaveBtn').addEventListener('click', () => { void saveEditSheet(); });
        $('editRestoreBtn').addEventListener('click', () => { void restoreEditOriginal(); });
        $('editDeleteBtn').addEventListener('click', requestDeleteEditBlock);

        $('searchClose').addEventListener('click', closeSearch);
        $('searchMask').addEventListener('click', closeSearch);
        $('searchInput').addEventListener('input', () => {
            syncSearchInputState();
            if (searchTimer) clearTimeout(searchTimer);
            searchTimer = setTimeout(renderSearchResults, 110);
        });
        $('searchClearBtn').addEventListener('click', () => {
            $('searchInput').value = '';
            syncSearchInputState();
            if (searchTimer) clearTimeout(searchTimer);
            $('searchInput').focus();
            renderSearchResults();
        });
        $('searchScopeAll').addEventListener('click', () => setSearchScope(false));
        $('searchScopeCurrent').addEventListener('click', () => setSearchScope(true));
        $('searchResults').addEventListener('click', e => {
            const btn = e.target.closest('.search-result');
            if (!btn || btn.dataset.resultIndex == null) return;
            jumpToSearchResult(Number(btn.dataset.resultIndex));
        });
        $('searchChapterOnly').addEventListener('change', () => {
            if (searchTimer) clearTimeout(searchTimer);
            searchTimer = setTimeout(renderSearchResults, 60);
        });
        $('searchJumpPrev').addEventListener('click', () => { stepSearchNav(-1); });
        $('searchJumpNext').addEventListener('click', () => { stepSearchNav(1); });
        $('searchJumpClose').addEventListener('click', hideSearchNav);
    }

    /* ───────────────────────── 启动 ───────────────────────── */
    let splashDismissed = false;
    function hideSplash() {
        if (splashDismissed) return;
        splashDismissed = true;
        const splash = $('splashScreen');
        if (!splash) return;
        splash.classList.add('is-hiding');
        setTimeout(() => splash.remove(), 500);
    }
    async function seedIfNeeded() {
        try {
            if (kvGet(LS_SEEDED) === '1') return;
            const count = state.shelf.length;
            if (count === 0 && window.__SRBOOK_SEED_BOOK__) {
                try {
                    const book = normalizeBook(window.__SRBOOK_SEED_BOOK__, '把聊天读成书');
                    await importBook(book);
                } catch (e) { console.warn('seed failed', e); }
            }
            await kvSet(LS_SEEDED, '1', '初始化标记');
        } catch (e) { /* ignore */ }
    }
    /**
     * v1.2.10：示例书《把聊天读成书》本身也是说明手册，指南更新后需要替换旧内容。
     * 仅更新由应用 seed 出来、未被用户改过的旧版示例书（标题、划线/备注、正文修改、删除/隐藏等任一改动都保留旧书不动）；
     * 读过的进度、书签按同一 book id 继续保留；分到书架分组的话也保留分组。
     */
    async function refreshSeedGuideIfNeeded() {
        try {
            const guide = window.__SRBOOK_SEED_BOOK__;
            const targetVersion = Number(guide && guide.source && guide.source.guideVersion) || 0;
            if (targetVersion < 2) return false;
            const fresh = normalizeBook(guide, '把聊天读成书');
            const old = await bookGet(fresh.id);
            if (!old || !old.source || old.source.kind !== 'sample') return false;
            const oldVersion = Number(old.source.guideVersion) || 1;
            if (oldVersion >= targetVersion) return false;
            if ((Array.isArray(old.annotations) && old.annotations.length)
                || (old.blockEdits && Object.keys(old.blockEdits).length)
                || (Array.isArray(old.deletedBlockBids) && old.deletedBlockBids.length)
                || (Array.isArray(old.hiddenUserMids) && old.hiddenUserMids.length)
                || old.titleCustom === true) return false;
            if (old.groupId) fresh.groupId = old.groupId;
            await saveBook(fresh, { keepAddedAt: true });
            return true;
        } catch (e) { console.warn('更新示例书失败', e); return false; }
    }
    /** koi 不用独立阅读器的示例指南书，首次升级时把旧示例从 koi 的书架里清掉。 */
    async function removeKoiSampleGuides() {
        try {
            const ids = [];
            for (const meta of state.shelf) {
                const book = await bookGet(meta.id);
                if (book && book.source && book.source.kind === 'sample') ids.push(meta.id);
            }
            for (const id of ids) await removeBook(id);
            return ids.length;
        } catch (e) {
            console.warn('移除 koi 示例书失败', e);
            return 0;
        }
    }

    async function init() {
        bindSettings();
        bindBackup();
        bindImportFlow();
        bindShelf();
        bindReader();
        bindToc();
        bindVersions();
        bindReaderTools();
        startCornerStatus();
        setNativeSelectionMenuSuppressed(false);
        try {
            state.db = await openDB();
        } catch (e) {
            console.error(e);
            toast('本地存储不可用，无法保存书架', 4000);
            hideSplash();
            return;
        }
        // v1.2：先读 IndexedDB kv（并自动搬运旧 localStorage 的 srbook:reader:* 键），再加载设置/规则/分组
        try {
            await kvLoadAndMigrate();
        } catch (e) {
            console.error('读取本地键值数据失败', e);
            toast('读取本地数据失败，将使用默认设置', 3600);
            if (!(state.kv instanceof Map)) state.kv = new Map();
        }
        loadSettings();
        loadProfileSettings();
        loadShelfSort();
        loadGroups();
        loadCustomRenderRules();
        loadRenderRuleCollapsed();
        loadChapterTitleRegex();
        updateProfileUI();
        applySettings();
        await loadCustomAssets();
        await loadProfileAvatar();
        await refreshShelf();
        await removeKoiSampleGuides();
        await refreshShelf();
        try {
            const restoredMsg = sessionStorage.getItem('srbook:restoreToast');
            if (restoredMsg) { sessionStorage.removeItem('srbook:restoreToast'); toast(restoredMsg, 3400); }
        } catch (e) { /* ignore */ }
        setTimeout(hideSplash, 450);
    }

    // Android 返回键：返回 '1' 表示页面自己处理了
    window.__readerBack = function () {
        if (!$('tocItemMenu').hidden) { closeTocItemMenu(); return '1'; }
        if (!$('importSheet').hidden) { closeImportSheet(); return '1'; }
        if (!$('importReportSheet').hidden) { hideImportReport(); return '1'; }
        if (!$('backupSheet').hidden) { closeBackupSheet(); return '1'; }
        if (!$('filterSheet').hidden) { closeFilterSheet(); return '1'; }
        if (!$('profileSheet').hidden) { closeProfileSheet(); return '1'; }
        if (!$('renderRuleEditSheet').hidden) { closeRenderRuleEditor(); return '1'; }
        if (!$('renderRulesSheet').hidden) { closeRenderRulesSheet(); return '1'; }
        if (!$('chapterTitleRuleSheet').hidden) { closeChapterTitleRuleSheet(); return '1'; }
        if (!$('sortSheet').hidden) { closeSortSheet(); return '1'; }
        if (!$('groupSheet').hidden) { closeGroupSheet(); return '1'; }
        if (!$('shelfMenu').hidden) { closeShelfMenu(); return '1'; }
        if (!$('shelfSearchPanel').hidden) { closeShelfSearch(); return '1'; }
        if (!$('renameSheet').hidden) { closeRenameSheet(); return '1'; }
        if (!$('annotationSheet').hidden) { closeAnnotationSheet(); return '1'; }
        if (!$('editSheet').hidden) { closeEditSheet(); return '1'; }
        if (!$('editPageSheet').hidden) { closeEditPageSheet(); return '1'; }
        if (!$('searchSheet').hidden) { closeSearch(); return '1'; }
        if (state.searchNav) { hideSearchNav(); return '1'; }
        if (!$('chapterRenameSheet').hidden) { closeChapterRenameSheet(); return '1'; }
        if (!$('chapterDeleteSheet').hidden) { closeChapterDeleteSheet(); return '1'; }
        if (!$('meStyleSheet').hidden) { closeMeStyleSheet(); return '1'; }
        if (!$('readerMenu').hidden) { closeReaderMenu(); return '1'; }
        if (!$('versionsSheet').hidden) { closeVersions(); return '1'; }
        if (!$('markStyleSheet').hidden) { closeMarkStyleSheet(); return '1'; }
        if (!$('settingsSheet').hidden) { closeSettings(); return '1'; }
        if (!$('tocDrawer').hidden) {
            if (state.mergeMode) { setMergeMode(false); return '1'; }
            closeToc();
            return '1';
        }
        if (!$('readerView').hidden) {
            if (state.chromeVisible) { setChromeVisible(false); return '1'; }
            closeReader();
            return '1';
        }
        if (state.manageMode) { state.manageMode = false; state.manageSelected.clear(); closeShelfMenus(); renderShelf(); return '1'; }
        return '0';
    };

    // 测试钩子（不影响正常使用）
    window.__srbookReader = {
        state, normalizeBook, importBook, refreshShelf, openBook, closeReader,
        goChapter, turnPage, layoutPaged, renderChapter, buildChapterFragment, buildChapterFlow, getAdjacentTarget, switchMessageVersion, openVersions, closeVersions, renderVersionsSheet, getChapterTitle,
        fillSlideNeighbors, clearSlideNeighbors, scheduleSlideNeighbors, slideNeighborReady,
        getSlideState: () => ({ origin: slideOrigin, window: slideWindow ? { chapter: slideWindow.chapter, width: slideWindow.width, next: slideWindow.next ? { pages: slideWindow.next.pages, chapter: slideWindow.next.chapter } : null, prev: slideWindow.prev ? { pages: slideWindow.prev.pages, chapter: slideWindow.prev.chapter } : null } : null }),
        setUserMessageHidden, openToc, closeToc,
        setMergeMode, mergeSelectedChapters, currentReadingRatio,
        setChromeVisible, toggleChrome, updateCornerInfo, refreshBattery, updateProgressUI,
        getTapZone, handleReaderTap, performTapAction, performSwipeAction,
        setTocTab,
        toggleBookmarkAtCurrent, updateBookmarkUI,
        openReaderMenu, closeReaderMenu, underlineSelection, noteSelection, editSelectionBlock,
        openAnnotationPreview, openAnnotationEditor, saveAnnotationSheet, deleteCurrentAnnotation, closeAnnotationSheet, cancelAnnotationEdit,
        openEditSheet, saveEditSheet, restoreEditOriginal, requestDeleteEditBlock, deleteEditBlock, openEditPageSheet, closeEditPageSheet,
        openSearch, closeSearch, searchBook, jumpToSearchResult, jumpToAnnotation, stepSearchNav, hideSearchNav, renderSearchResults,
        getResolvedAnnotations, visibleEditableBlocks, refreshSelectionToolbar,
        openRenameSheet, saveRenameSheet, closeRenameSheet, installBookCover, clearBookCover, syncShelfCovers,
        openChapterRenameSheet, saveChapterRenameSheet, closeChapterRenameSheet, openChapterDeleteSheet, confirmDeleteChapter, closeChapterDeleteSheet,
        openGroupSheet, openGroupSheetFor, closeGroupSheet, assignSelectedToGroup, saveGroupNameAction, deleteGroup,
        openRenderRulesSheet, closeRenderRulesSheet, importRenderRulesFile, clearCustomRenderRules, getCustomRenderRules,
        openRenderRuleEditor, closeRenderRuleEditor, saveRenderRuleEditor, deleteRenderRule,
        openFilterSheet, closeFilterSheet, saveFilterSheet, getStatusFilterPatterns,
        loadStatusFilterRules, renderFilterRulesList, openChapterTitleRuleSheet, closeChapterTitleRuleSheet, saveChapterTitleRuleSheet, getChapterTitle, parseChapterTitleRegex,
        loadCustomRenderRules, loadChapterTitleRegex,
        runRenderRuleTest,
        openMarkStyleSheet, closeMarkStyleSheet, saveMarkStyleSheet, resetMarkStyleSheet,
        openMeStyleSheet, closeMeStyleSheet, saveMeStyleSheet, resetMeStyleSheet,
        installCustomFont, installCustomBackground, removeCustomFont, removeCustomBackground, syncGestureControls,
        buildBackupObject, summarizeBackupObject, backupSummaryText, restoreBackupPayload, exportAllBackup, openBackupSheet, closeBackupSheet,
        getStorageUsage, importFilesWithProgress, importResultSummaryText, importSingleBookExport, exportSingleBook,
        buildNotesMarkdown, exportCurrentBookNotes, saveTextFile, isNativeSaveAvailable,
        preserveReadingDataOnReimport, keptReadingSummary, applyVersionSelectionToChapters, handleVolumeKey, syncNativeReadingFlags,
        saveBook, bookGet, metaGet, assetPut, assetGet, assetDelete,
        kvGet, kvSet, kvRemove, kvFlush, kvGetPersisted, kvEntriesSnapshot, kvSizeChars, migrateLegacyLocalStorage, kvLoadAndMigrate,
        saveSettings, loadSettings, saveProfileSettings, loadProfileSettings, loadGroups, loadShelfSort, loadProgress, loadBookmarks, loadRenderRuleCollapsed,
        saveGroups, saveBookmarks, saveProgressNow,
        hideImportOverlay, hideImportReport, setImportOverlay, hideSearchSheet, getSearchMatches: () => searchMatches.slice(),
        isBlockDeleted, pruneSearchNavAfterDelete,
        getEnabledCustomRenderRules, setTavernRenderRules, renderRuleStamp, applyRenderRulesToBook,
        refreshSeedGuideIfNeeded,
    };

    setTimeout(hideSplash, 2200);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
})();
