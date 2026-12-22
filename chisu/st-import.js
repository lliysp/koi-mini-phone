/* ============================================================
   st-import.js — 把 SillyTavern 原生导出的聊天记录（.jsonl）整理成可读的「书」
   纯函数、不碰 DOM / IndexedDB / 网络；浏览器与 Node 测试都能用。
   规则：
   - 只取每条消息当前选中的那一版（swipes[swipe_id]），不导出其它分支
   - 去掉思考过程（<think>、<details> 区块）与 HTML 注释/标签
   - 跳过酒馆原生系统消息（带 extra.type 的）和隐藏消息
   - 「我的消息」默认作为旁注（u 块）保留；assistant 正文按段落/标题/引用/代码整理
   - 开场白（清理后的第一条角色消息）单独作为「序章」
   - 之后的可见消息按「每 2 楼一章」连续分组；过长的段落仍按句号等切到 ≤1200 字
   注意：不要因为消息带 is_system=true 就跳过——导入/角色卡消息经常被标成 true 但其实是正文。
   ============================================================ */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.SrBookChatImport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // TARGET_CHARS 是旧版“按约 3500 字分章”留下的兼容导出，现已不用于分章；书籍仍可按需整章合并。
    const TARGET_CHARS = 3500;
    const FLOORS_PER_CHAPTER = 2;
    const MAX_BLOCK_CHARS = 1200;

    function inlineText(value) {
        let t = String(value ?? '');
        t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
        t = t.replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
            .replace(/&#0*39;|&apos;/gi, "'").replace(/&amp;/gi, '&');
        t = t.replace(/!\[([^\]]*)\]\([^)\s]*\)/g, (m, alt) => (alt.trim() ? `〔图片：${alt.trim()}〕` : '〔图片〕'));
        t = t.replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1');
        // 常见 Markdown 行内格式 → 纯文本（阅读器用字体排版）
        t = t.replace(/`([^`\n]+)`/g, '$1');
        t = t.replace(/\*\*\*([^*\n]+)\*\*\*/g, '$1').replace(/\*\*([^*\n]+)\*\*/g, '$1');
        t = t.replace(/__([^_\n]+)__/g, '$1').replace(/~~([^~\n]+)~~/g, '$1');
        t = t.replace(/(^|[（(「『【\s])\*([^*\n]+)\*(?=$|[，。；：！？、,.;:!?\s）)」』】])/g, '$1$2');
        t = t.replace(/\*{2,}/g, '');
        return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    }

    /* 基础 Markdown 行内格式 → 可安全渲染的纯数据 token（不拼 HTML）。
       x 是纯文本（保留旧版可搜索/字数统计/旧书兼容），inline 给阅读器做富文本渲染。 */
    function decodeInline(value) {
        return String(value ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
            .replace(/&#0*39;|&apos;/gi, "'").replace(/&amp;/gi, '&');
    }
    function richStyle(style) {
        const out = {};
        if (style.b) out.b = true;
        if (style.i) out.i = true;
        if (style.s) out.s = true;
        if (style.code) out.code = true;
        if (style.href) out.href = style.href;
        return out;
    }
    function sameRichStyle(a, b) {
        return Boolean(a.b) === Boolean(b.b) && Boolean(a.i) === Boolean(b.i) && Boolean(a.s) === Boolean(b.s)
            && Boolean(a.code) === Boolean(b.code) && String(a.href || '') === String(b.href || '');
    }
    function pushRichToken(out, x, style) {
        if (!x) return;
        const st = richStyle(style || {});
        const last = out[out.length - 1];
        if (last && sameRichStyle(last, st)) last.x += x;
        else out.push({ x, ...st });
    }
    function safeLinkHref(raw) {
        const href = String(raw || '').trim();
        return /^(https?:\/\/|mailto:)/i.test(href) ? href : '';
    }
    function findLinkDestinationEnd(src, openParen) {
        let depth = 0;
        for (let j = openParen; j < src.length; j++) {
            if (src[j] === '\\') { j++; continue; }
            if (src[j] === '(') depth++;
            else if (src[j] === ')') {
                depth--;
                if (depth === 0) return j;
            }
        }
        return -1;
    }
    function canOpenDelimiter(src, at, delim) {
        const next = src[at + delim.length];
        if (next === undefined || /\s/.test(next)) return false;
        if (delim[0] === '_' && at > 0 && /[A-Za-z0-9]/.test(src[at - 1])) return false;
        return true;
    }
    function findClosingDelimiter(src, delim, from) {
        let at = src.indexOf(delim, from);
        while (at >= 0) {
            const prev = src[at - 1];
            const next = src[at + delim.length];
            if (prev !== undefined && !/\s/.test(prev) && prev !== '\\'
                && !(delim[0] === '_' && next !== undefined && /[A-Za-z0-9]/.test(next))) return at;
            at = src.indexOf(delim, at + 1);
        }
        return -1;
    }
    function parseInlineMarkdown(value, inherited) {
        const src = decodeInline(value);
        const base = inherited || {};
        const out = [];
        let i = 0;
        let text = '';
        const flush = () => { if (text) { pushRichToken(out, text, base); text = ''; } };
        while (i < src.length) {
            if (src[i] === '!' && src[i + 1] === '[') {
                const close = src.indexOf(']', i + 2);
                const end = close >= 0 && src[close + 1] === '(' ? findLinkDestinationEnd(src, close + 1) : -1;
                if (close >= 0 && end >= 0) {
                    flush();
                    const alt = src.slice(i + 2, close).trim();
                    pushRichToken(out, alt ? `〔图片：${alt}〕` : '〔图片〕', base);
                    i = end + 1;
                    continue;
                }
            }
            if (src[i] === '[') {
                const close = src.indexOf(']', i + 1);
                const end = close >= 0 && src[close + 1] === '(' ? findLinkDestinationEnd(src, close + 1) : -1;
                if (close >= 0 && end >= 0) {
                    flush();
                    const inner = src.slice(i + 1, close);
                    const href = safeLinkHref(src.slice(close + 2, end).trim().split(/\s+/)[0]);
                    const style = { ...base };
                    if (href) style.href = href;
                    for (const t of parseInlineMarkdown(inner, style)) pushRichToken(out, t.x, t);
                    i = end + 1;
                    continue;
                }
            }
            if (src[i] === '`') {
                let run = 1;
                while (src[i + run] === '`') run++;
                const delim = '`'.repeat(run);
                const close = src.indexOf(delim, i + run);
                if (close >= 0) {
                    flush();
                    pushRichToken(out, src.slice(i + run, close), { ...base, code: true });
                    i = close + run;
                    continue;
                }
            }
            let matched = false;
            for (const delim of ['***', '___', '**', '__', '~~', '*', '_']) {
                if (!src.startsWith(delim, i) || !canOpenDelimiter(src, i, delim)) continue;
                const close = findClosingDelimiter(src, delim, i + delim.length);
                if (close < 0) continue;
                flush();
                const style = { ...base };
                if (delim === '***' || delim === '___') { style.b = true; style.i = true; }
                else if (delim === '**' || delim === '__') style.b = true;
                else if (delim === '~~') style.s = true;
                else style.i = true;
                for (const t of parseInlineMarkdown(src.slice(i + delim.length, close), style)) pushRichToken(out, t.x, t);
                i = close + delim.length;
                matched = true;
                break;
            }
            if (matched) continue;
            text += src[i];
            i++;
        }
        flush();
        return out;
    }
    function sliceInlineTokens(tokens, start, length) {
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
            if (b > a) pushRichToken(out, token.x.slice(a - tokenStart, b - tokenStart), token);
        }
        return out;
    }
    function splitTextBlock(block) {
        const parts = splitLongText(block.x);
        if (parts.length <= 1) return [{ ...block }];
        if (!Array.isArray(block.inline)) return parts.map(part => ({ ...block, x: part, inline: undefined }));
        const out = [];
        let cursor = 0;
        for (const part of parts) {
            const idx = block.x.indexOf(part, cursor);
            const copy = { ...block, x: part };
            if (idx >= 0) {
                const inline = sliceInlineTokens(block.inline, idx, part.length);
                if (inline.length) copy.inline = inline; else delete copy.inline;
                cursor = idx + part.length;
            } else delete copy.inline;
            out.push(copy);
        }
        return out;
    }

    function cardText(card) {
        if (card.type === 'weibo') {
            return ['微博热搜榜', ...(card.hot || []), `${card.main?.name || ''} ${card.main?.time || ''}`, card.main?.content || '', `转发 ${card.main?.reposts || ''} 评论 ${card.main?.comments || ''} 点赞 ${card.main?.likes || ''}`, '热门评论', ...(card.comments || []).flatMap(c => [`${c.name}：${c.content}`, `${c.time} 赞 ${c.likes}`])].join('\n');
        }
        if (card.type === 'moments') return ['朋友圈', `${card.author || ''} ${card.time || ''}`, card.content || '', `♡ ${card.likes || ''}`, ...(card.comments || []).map(c => `${c.name}：${c.content}`)].join('\n');
        if (card.type === 'chat') return [card.contact || '', ...(card.messages || []).map(m => m.text || '')].join('\n');
        if (card.type === 'groupchat') return [`${card.groupName || ''} ${card.memberCount || ''}`, ...(card.messages || []).map(m => [m.name, m.content].filter(Boolean).join('：'))].join('\n');
        if (card.type === 'forum') return ['论坛 今日热帖', `${card.author || ''} ${card.time || ''}`, card.title || '', card.body || '', `👍 ${card.likes || ''} 👎 ${card.dislikes || ''} 💬 ${card.repliesCount || ''}`, '最新回复', ...(card.replies || []).flatMap(r => [`${r.name} #${r.floor}`, r.content || ''])].join('\n');
        return '';
    }
    function parseCardBlock(text) {
        const src = String(text || '').replace(/\r\n?/g, '\n').trim();
        const field = s => String(s ?? '').trim();
        if (src.startsWith('[朋友圈]') && src.endsWith('[/朋友圈]')) {
            const m = src.match(/^\[朋友圈\]\s*\[发布\]([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)(?=\n|\[\/朋友圈\]|$)/);
            if (!m) return null;
            const comments = []; let c; const re = /\[圈评\]([\s\S]*?)\|([\s\S]*?)(?=\n|\[\/朋友圈\]|$)/g;
            while ((c = re.exec(src))) comments.push({ name: field(c[1]), content: field(c[2]) });
            const card = { type: 'moments', author: field(m[1]), time: field(m[2]), content: field(m[3]), likes: field(m[4]), avatarChar: field(m[5]), avatarColor: field(m[6]), comments };
            return { t: 'card', card, x: cardText(card) };
        }
        if (src.startsWith('[微博]') && src.endsWith('[/微博]')) {
            const h = src.match(/\[热搜\]([\s\S]*?)[|｜丨]([\s\S]*?)[|｜丨]([\s\S]*?)(?=\n|$)/);
            const m = src.match(/\[主博\]([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)(?=\n|\[博评\]|\[\/微博\]|$)/);
            if (!h || !m) return null;
            const comments = []; let c; const re = /\[博评\]([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)(?=\n|\[\/微博\]|$)/g;
            while ((c = re.exec(src))) comments.push({ name: field(c[1]), content: field(c[2]), time: field(c[3]), likes: field(c[4]), avatarChar: field(c[5]), avatarColor: field(c[6]) });
            const card = { type: 'weibo', hot: [field(h[1]), field(h[2]), field(h[3])], main: { name: field(m[1]), time: field(m[2]), content: field(m[3]), reposts: field(m[4]), comments: field(m[5]), likes: field(m[6]), avatarChar: field(m[7]), avatarColor: field(m[8]) }, comments };
            return { t: 'card', card, x: cardText(card) };
        }
        if (src.startsWith('[微信]') && src.endsWith('[/微信]')) {
            const contact = src.match(/\[联系人[：:]\s*([\s\S]*?)\]/);
            const messages = []; let m; const re = /\[(对方|我方)[：:]\s*([\s\S]*?)\]/g;
            while ((m = re.exec(src))) messages.push({ from: m[1] === '我方' ? 'me' : 'them', text: field(m[2]) });
            if (!contact && !messages.length) return null;
            const card = { type: 'chat', contact: contact ? field(contact[1]) : '', messages };
            return { t: 'card', card, x: cardText(card) };
        }
        if (src.startsWith('[微信群]') && src.endsWith('[/微信群]')) {
            const h = src.match(/\[群名[：:]\s*([\s\S]*?)\s*[|｜]\s*([\s\S]*?)\]/);
            if (!h) return null;
            const messages = []; let m;
            const re = /\[群成员[：:]\s*([\s\S]*?)\s*[|｜]\s*([\s\S]*?)\s*[|｜]\s*([\s\S]*?)\s*[|｜]\s*(#[A-Fa-f0-9]{3,6})\]|\[我[：:]\s*([\s\S]*?)\s*[|｜]\s*([\s\S]*?)\]/g;
            while ((m = re.exec(src))) {
                if (m[1] !== undefined) messages.push({ from: 'member', avatarChar: field(m[1]), name: field(m[2]), content: field(m[3]), avatarColor: field(m[4]) });
                else messages.push({ from: 'me', avatarChar: field(m[5]), content: field(m[6]) });
            }
            const card = { type: 'groupchat', groupName: field(h[1]), memberCount: field(h[2]), messages };
            return { t: 'card', card, x: cardText(card) };
        }
        if (src.startsWith('[论坛]') && src.endsWith('[/论坛]')) {
            const m = src.match(/\[主楼\]([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)(?=\n|\[回复\]|\[\/论坛\]|$)/);
            if (!m) return null;
            const replies = []; let r; const re = /\[回复\]([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)\|([\s\S]*?)(?=\n|\[\/论坛\]|$)/g;
            while ((r = re.exec(src))) replies.push({ name: field(r[1]), floor: field(r[2]), content: field(r[3]), avatarChar: field(r[4]), avatarColor: field(r[5]) });
            const card = { type: 'forum', author: field(m[1]), time: field(m[2]), title: field(m[3]), body: field(m[4]), likes: field(m[5]), dislikes: field(m[6]), repliesCount: field(m[7]), avatarChar: field(m[8]), avatarColor: field(m[9]), replies };
            return { t: 'card', card, x: cardText(card) };
        }
        return null;
    }
    function parseRuleRegex(source) {
        const s = String(source || '');
        const m = /^\/([\s\S]*)\/([dgimsuvy]*)$/.exec(s);
        try { return m ? new RegExp(m[1], m[2]) : new RegExp(s, 'g'); } catch (e) { return null; }
    }
    function applyCustomRenderRules(text, rules) {
        let out = String(text ?? ''), changed = false;
        for (const rule of (Array.isArray(rules) ? rules : [])) {
            if (!rule || rule.disabled === true || typeof rule.findRegex !== 'string' || !rule.findRegex.trim()) continue;
            const re = parseRuleRegex(rule.findRegex);
            if (!re) continue;
            try {
                const next = out.replace(re, String(rule.replaceString ?? ''));
                if (next !== out) { out = next; changed = true; }
            } catch (e) { /* 单条规则失败不阻断导入 */ }
        }
        return { text: out, changed };
    }
    /**
     * v1.2.6：把一条消息的已清洗原文渲染成块（由阅读器在打开书/规则变化时调用，不再在导入时写死替换结果）。
     * 没有启用规则时就是普通 Markdown/卡片解析；有启用规则时先在整条消息原文上按顺序执行，再解析。
     * 返回 { blocks, changed }（blocks 尚未写 mid/bid，由调用方决定 id 命名空间）。
     */
    function renderMessageBlocks(rawText, options = {}) {
        const text = String(rawText ?? '');
        if (!text.trim()) return { blocks: [], changed: false };
        const rules = Array.isArray(options.rules) ? options.rules : [];
        const custom = applyCustomRenderRules(text, rules);
        const parsed = custom.changed ? parseMixedBlocks(custom.text) : parseMarkdownBlocks(text);
        if (!parsed.length) return { blocks: [], changed: custom.changed };
        const isUser = options.user === true;
        const userName = String(options.name || '我').slice(0, 80);
        const out = [];
        for (const b of parsed) {
            if (b.t === 'hr') { out.push({ t: 'hr' }); continue; }
            if (b.t === 'card') { out.push(b); continue; }
            if (b.t === 'html') { out.push(b); continue; }
            if (isUser) {
                if (b.t === 'code') { out.push({ t: 'code', x: b.x }); continue; }
                for (const part of splitTextBlock(b)) out.push({ ...part, t: 'u', name: userName });
            } else if (b.t === 'p' || b.t === 'q') {
                for (const part of splitTextBlock(b)) out.push(part);
            } else {
                out.push(b);
            }
        }
        return { blocks: out, changed: custom.changed };
    }
    function htmlToPlainText(html) {
        return String(html ?? '')
            .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(div|p|li|h[1-6]|tr|details|summary|blockquote)>/gi, '\n')
            .replace(/<[^>]*>/g, ' ')
            .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/g, "'")
            .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    }
    function findHtmlBlockEnd(text, start, tag) {
        const re = new RegExp('</?\\s*' + tag + '\\b[^>]*>', 'gi');
        re.lastIndex = start;
        let depth = 0, m;
        while ((m = re.exec(text))) {
            const s = m[0];
            if (/^<\//.test(s)) depth--;
            else if (!/\/\s*>$/.test(s)) depth++;
            if (depth === 0) return re.lastIndex;
        }
        return -1;
    }
    function parseMixedBlocks(text) {
        const src = String(text ?? '').replace(/\r\n?/g, '\n');
        const blocks = []; let last = 0, i = 0;
        const blockTags = new Set(['div', 'details', 'table', 'section', 'article', 'blockquote', 'ul', 'ol', 'figure', 'p']);
        while (i < src.length) {
            const lt = src.indexOf('<', i);
            if (lt < 0) break;
            const m = /^<\s*([a-zA-Z][\w-]*)\b/.exec(src.slice(lt));
            if (!m || !blockTags.has(m[1].toLowerCase())) { i = lt + 1; continue; }
            const tag = m[1].toLowerCase();
            const end = findHtmlBlockEnd(src, lt, tag);
            if (end < 0) { i = lt + 1; continue; }
            if (lt > last) blocks.push(...parseMarkdownBlocks(src.slice(last, lt)));
            const html = src.slice(lt, end);
            // v1.2.7：社交卡片不再默认内置解析，改由用户导入的渲染规则用 `<div data-srbook-card>原始标记</div>`
            // 包一层来触发；没有规则时原始标记就按普通正文显示。
            if (/^<div\b[^>]*\bdata-srbook-card\b[^>]*>/i.test(html)) {
                const open = /^<div\b[^>]*>/i.exec(html);
                const close = html.toLowerCase().lastIndexOf('</div>');
                if (open && close >= open[0].length) {
                    const card = parseCardBlock(html.slice(open[0].length, close));
                    if (card) { blocks.push(card); last = end; i = end; continue; }
                }
            }
            blocks.push({ t: 'html', x: htmlToPlainText(html) || '（自定义样式）', html });
            last = end; i = end;
        }
        if (last < src.length) blocks.push(...parseMarkdownBlocks(src.slice(last)));
        return blocks;
    }

    function parseMarkdownBlocks(rawText) {
        const src = String(rawText ?? '').replace(/\r\n?/g, '\n');
        // v1.2.7：内置五类社交卡片的自动识别已移除。没有导入对应渲染规则时，原始 [朋友圈]/[微博]/… 标记
        // 就是普通 Markdown 文本；导入规则后 parseMixedBlocks 会识别 `<div data-srbook-card>` 再转成原生卡片。
        return parsePlainMarkdownBlocks(src);
    }

    function parsePlainMarkdownBlocks(rawText) {
        const blocks = [];
        const push = (b) => {
            if (!b) return;
            if (b.t === 'hr') { blocks.push({ t: 'hr' }); return; }
            const x = String(b.x ?? '').trim();
            if (x) blocks.push({ ...b, x });
        };
        let para = [], quote = [], inCode = false, codeLines = [], fenceChar = '`';
        const flushPara = () => { if (!para.length) return; const raw = para.join('\n'); push({ t: 'p', x: inlineText(raw), inline: parseInlineMarkdown(raw) }); para = []; };
        const flushQuote = () => { if (!quote.length) return; const raw = quote.join('\n'); push({ t: 'q', x: inlineText(raw), inline: parseInlineMarkdown(raw) }); quote = []; };
        for (const line of String(rawText ?? '').replace(/\r\n?/g, '\n').split('\n')) {
            const fence = line.match(/^\s*(`{3,}|~{3,})/);
            if (fence) {
                if (!inCode) { flushPara(); flushQuote(); inCode = true; fenceChar = fence[1][0]; codeLines = []; }
                else if (line.trim().startsWith(fenceChar.repeat(3))) { push({ t: 'code', x: codeLines.join('\n').replace(/\s+$/, '') }); inCode = false; codeLines = []; }
                else codeLines.push(line);
                continue;
            }
            if (inCode) { codeLines.push(line); continue; }
            if (!line.trim()) { flushPara(); flushQuote(); continue; }
            const heading = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
            if (heading) { flushPara(); flushQuote(); push({ t: 'h', x: inlineText(heading[1]), inline: parseInlineMarkdown(heading[1]) }); continue; }
            if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) { flushPara(); flushQuote(); push({ t: 'hr' }); continue; }
            const quoted = line.match(/^\s{0,3}>\s?(.*)$/);
            if (quoted) { flushPara(); quote.push(quoted[1]); continue; }
            const item = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
            if (item) { flushPara(); flushQuote(); const text = inlineText(item[1]); if (text) push({ t: 'p', x: '· ' + text, inline: [{ x: '· ' }, ...parseInlineMarkdown(item[1])] }); continue; }
            flushQuote();
            para.push(line);
        }
        if (inCode) push({ t: 'code', x: codeLines.join('\n') });
        flushPara(); flushQuote();
        return blocks;
    }

    function stripReasoningTags(raw) {
        return String(raw ?? '')
            .replace(/<(think|thinking|reasoning)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi, '')
            .replace(/<details(?:\s[^>]*)?>[\s\S]*?<\/details>/gi, '')
            .replace(/<!--[\s\S]*?-->/g, '');
    }

    function splitLongText(text, max = MAX_BLOCK_CHARS) {
        const src = String(text ?? '').trim();
        if (!src) return [];
        if (src.length <= max) return [src];
        const parts = [];
        let rest = src;
        const breakers = /[。！？!?；;…\n]/;
        while (rest.length > max) {
            const windowText = rest.slice(0, max);
            let cut = -1;
            for (let i = windowText.length - 1; i >= Math.floor(max * 0.55); i--) {
                if (breakers.test(windowText[i])) { cut = i + 1; break; }
            }
            if (cut < 0) { const sp = windowText.lastIndexOf(' '); if (sp >= Math.floor(max * 0.55)) cut = sp + 1; }
            if (cut < 0) cut = max;
            const piece = rest.slice(0, cut).trim();
            if (piece) parts.push(piece);
            rest = rest.slice(cut).trimStart();
        }
        if (rest.trim()) parts.push(rest.trim());
        return parts;
    }

    function isUserMessage(m) {
        return m?.is_user === true || m?.is_user === 'true';
    }

    function messageText(m) {
        let raw = m?.mes;
        if (Array.isArray(m?.swipes) && m.swipes.length > 0) {
            const id = Number.isInteger(m.swipe_id) ? m.swipe_id : 0;
            if (typeof m.swipes[id] === 'string' && m.swipes[id].trim()) raw = m.swipes[id];
        }
        return stripReasoningTags(raw);
    }

    /** 把 {{char}} / {{user}} 这类未在导入文件里展开的宏替换成名字，读起来才像小说 */
    function substituteNames(text, characterName, userName) {
        let t = String(text ?? '');
        if (characterName) t = t.replace(/\{\{\s*char\s*\}\}/gi, characterName);
        if (userName) t = t.replace(/\{\{\s*user\s*\}\}/gi, userName);
        return t;
    }

    /** 去掉角色扮演里夹带的状态栏，如 [状态: 地点|天气|…] 或 （状态：…）；正文不动 */
    function stripRoleplayMeta(text, customPatterns) {
        let t = String(text ?? '');
        t = t.replace(/[\[【]\s*(?:状态|状态栏|当前状态|Status|场景)\s*[:：][^\]】\n]*[\]】]/gi, '');
        t = t.replace(/^\s*[（(]\s*(?:状态|状态栏|当前状态|Status|场景)\s*[:：][^\n)）]*[)）]\s*/i, '');
        if (Array.isArray(customPatterns)) {
            for (const pattern of customPatterns) {
                if (!pattern) continue;
                try { t = t.replace(pattern instanceof RegExp ? pattern : new RegExp(String(pattern), 'g'), ''); }
                catch (e) { /* 无效规则由设置页拦截，这里不中断导入 */ }
            }
        }
        return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    }

    function deriveUser(messages, meta) {
        const counts = new Map();
        for (const m of messages) {
            if (!m || typeof m !== 'object' || !isUserMessage(m)) continue;
            const n = String(m.name || '').trim();
            if (n) counts.set(n, (counts.get(n) || 0) + 1);
        }
        let best = '', num = 0;
        for (const [name, count] of counts) if (count > num) { best = name; num = count; }
        if (best && best.toLowerCase() !== 'unused') return best;
        const un = String(meta?.user_name || '').trim();
        if (un && un.toLowerCase() !== 'unused') return un;
        return '我';
    }

    function looksLikeMetadata(obj) {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
        if (typeof obj.mes === 'string' || Array.isArray(obj.swipes)) return false;
        return ('chat_metadata' in obj) || ('user_name' in obj) || ('character_name' in obj);
    }

    function metaTitle(meta) {
        const md = (meta && meta.chat_metadata) || {};
        // main_chat 是酒馆分支的主聊天名（分支会继承原聊天名），不是书名，不能当标题。
        return String(md.chat_title || md.title || (meta && (meta.chat_title || meta.title)) || '').trim();
    }
    function deriveTitle(base, meta) {
        const fromMeta = metaTitle(meta);
        const b = String(base || '').trim();
        if (fromMeta) return fromMeta.slice(0, 120);
        if (!b) return '未命名';
        return b.slice(0, 120);
    }

    function deriveAuthor(messages, meta) {
        const counts = new Map();
        for (const m of messages) {
            if (!m || typeof m !== 'object' || isUserMessage(m)) continue;
            const n = String(m.name || '').trim();
            if (n) counts.set(n, (counts.get(n) || 0) + 1);
        }
        let best = '', num = 0;
        for (const [name, count] of counts) {
            if (count > num) { best = name; num = count; }
        }
        if (best && best.toLowerCase() !== 'unused') return best;
        const cn = String(meta?.character_name || '').trim();
        if (cn && cn.toLowerCase() !== 'unused') return cn;
        return '佚名';
    }

    /**
     * 把酒馆消息数组整理成书（format: srbook-novel）：
     * 第一栏若为角色开场白 → 单独「序章」；之后每 2 条可见消息（楼）合为一章。
     * @param {object[]} messages SillyTavern 的 message 对象数组
     * @param {{title?:string, author?:string, includeUser?:boolean, targetChars?:number}} [options]
     */
    function buildBookFromMessages(messages, options = {}) {
        const includeUser = options.includeUser !== false;
        const statusPatterns = Array.isArray(options.statusPatterns) ? options.statusPatterns : [];
        let title = String(options.title ?? '').trim() || '未命名';
        const author = String(options.author ?? '').trim() || '佚名';
        const userName = String(options.userName ?? '').trim() || deriveUser(messages, options.meta || {});
        const chapters = [];
        const versions = {};
        const messageSources = {};
        // 先按“可见消息”整理；一楼的 blocks 绝不会被拆到不同章里。
        let firstSeen = false;
        let prologue = null;
        const rest = [];

        const messageList = Array.isArray(messages) ? messages : [];
        for (let mi = 0; mi < messageList.length; mi++) {
            const m = messageList[mi];
            if (!m || typeof m !== 'object') continue;
            // 酒馆原生系统消息带 extra.type；隐藏消息（extra.hidden / is_hidden）跳过
            if (m.extra?.type) continue;
            if (m.extra?.hidden === true || m.is_hidden === true) continue;
            const isUser = isUserMessage(m);
            const mid = 'm' + mi;
            const hasSwipes = Array.isArray(m.swipes) && m.swipes.length > 0;
            const rawVersions = hasSwipes
                ? m.swipes.map(s => stripReasoningTags(typeof s === 'string' ? s : ''))
                : [messageText(m)];
            let selected = hasSwipes && Number.isInteger(m.swipe_id) && m.swipe_id >= 0 && m.swipe_id < rawVersions.length ? m.swipe_id : 0;
            if (hasSwipes && !String(rawVersions[selected] || '').trim() && typeof m.mes === 'string' && m.mes.trim()) {
                rawVersions[selected] = stripReasoningTags(m.mes);
            }
            // v1.2.6：导入只保存已清洗原文和「原文解析」的 base 块，不再把自定义渲染规则的替换结果写死。
            // 规则在打开书/规则变化时由阅读器按当前启用项动态渲染（见 50-model.js applyRenderRulesToBook）。
            const cleanedVersions = rawVersions.map(raw => stripRoleplayMeta(substituteNames(raw, author === '佚名' ? '' : author, userName), statusPatterns));
            const makeBlocks = cleaned => {
                if (!String(cleaned || '').trim()) return [];
                const rendered = renderMessageBlocks(cleaned, { user: isUser, name: isUser ? String(m.name || '我').slice(0, 80) : '', rules: [] });
                const out = rendered.blocks;
                for (const b of out) { b.mid = mid; if (isUser) b.user = true; }
                return out;
            };
            let versionEntry = null;
            if (rawVersions.length > 1 && !(isUser && !includeUser)) {
                const lists = cleanedVersions.map(cleaned => {
                    const list = makeBlocks(cleaned);
                    return list.length ? list : [{ t: 'p', x: '（这一版没有正文）', mid }];
                });
                lists.forEach((list, vi) => list.forEach((b, bi) => { b.bid = `${mid}v${vi}b${bi}`; }));
                versionEntry = { selected, user: isUser, versions: lists.map(blocks => ({ blocks })) };
            }
            const blocks = versionEntry ? versionEntry.versions[selected].blocks : makeBlocks(cleanedVersions[selected]);
            if (!blocks.length) continue;
            if (!versionEntry) blocks.forEach((b, bi) => { b.bid = `${mid}v0b${bi}`; });
            if (versionEntry) versions[mid] = versionEntry;
            // 原文快照（不含自定义渲染规则的结果）供动态渲染和「关掉恢复原样」使用
            messageSources[mid] = {
                user: isUser,
                name: isUser ? String(m.name || '我').slice(0, 80) : '',
                texts: cleanedVersions.map(t => String(t ?? '')),
            };
            // 清理后的第一楼若来自角色，就是开场白：独占「序章」，不参与后面的两楼分组。
            if (!firstSeen) {
                firstSeen = true;
                if (!isUser) { prologue = blocks; continue; }
            }
            if (isUser && !includeUser) continue;
            rest.push(blocks);
        }

        if (prologue) chapters.push({ title: '序章', blocks: prologue });

        // 其余可见消息严格按每 2 楼一组；奇数时最后一章收尾只有 1 楼。
        let regularNo = 0;
        for (let i = 0; i < rest.length; i += FLOORS_PER_CHAPTER) {
            const blocks = [];
            for (let k = 0; k < FLOORS_PER_CHAPTER && i + k < rest.length; k++) {
                for (const b of rest[i + k]) blocks.push(b);
            }
            if (!blocks.length) continue;
            regularNo += 1;
            chapters.push({ title: `第 ${regularNo} 章`, blocks });
        }
        if (!chapters.length) throw new Error('没有可读的正文（可能全是系统消息、空消息或隐藏消息）');
        const headingOf = ch => {
            const h = (ch.blocks || []).find(b => b && b.t === 'h' && String(b.x || '').trim());
            return h ? String(h.x).replace(/\s+/g, ' ').trim().slice(0, 80) : '';
        };
        for (const ch of chapters) {
            const heading = headingOf(ch);
            if (heading) ch.title = heading;
        }
        if (options.titleFromMeta === false) {
            const base = String(options.title ?? '').trim();
            const auto = !base || base === '未命名' || /\s-\s\d{4}-\d{2}-\d{2}|\d{4}-\d{2}-\d{2}@\d|@\d+h\d+m|imported$/i.test(base) || base.length > 42;
            const heading = chapters.map(headingOf).find(Boolean);
            if (auto && heading) title = heading;
        }
        return {
            format: 'srbook-novel',
            version: 1,
            title: title.slice(0, 120) || '未命名',
            author: author.slice(0, 80) || '佚名',
            createdAt: new Date().toISOString(),
            source: { app: 'SillyTavern export (JSONL)' },
            chapters,
            ...(Object.keys(versions).length ? { versions } : {}),
            ...(Object.keys(messageSources).length ? { messageSources } : {}),
        };
    }

    /**
     * 解析 SillyTavern 原生导出的 .jsonl（首行 metadata + 每行一条消息），也兼容消息数组 JSON。
     * @returns {{meta:object, messages:object[]}}
     */
    function parseChatFile(text) {
        let whole = null;
        try { whole = JSON.parse(text); } catch (e) { /* 多半是 JSONL，继续按行解析 */ }
        if (Array.isArray(whole)) {
            return { meta: {}, messages: whole.filter(x => x && typeof x === 'object' && (typeof x.mes === 'string' || Array.isArray(x.swipes))) };
        }
        const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
        if (!lines.length) throw new Error('文件是空的');
        let first;
        try { first = JSON.parse(lines[0]); } catch (e) { throw new Error('无法识别这个文件：不是酒馆导出的 JSONL 聊天记录'); }
        let meta = {}, start = 0;
        if (looksLikeMetadata(first)) { meta = first; start = 1; }
        const messages = [];
        for (let i = start; i < lines.length; i++) {
            let obj;
            try { obj = JSON.parse(lines[i]); } catch (e) { continue; }
            if (obj && typeof obj === 'object' && (typeof obj.mes === 'string' || Array.isArray(obj.swipes))) messages.push(obj);
        }
        return { meta, messages };
    }

    /**
     * 导入入口：输入文件文本 + 文件名，返回书对象（format: srbook-novel；id 由阅读器统一生成）
     */
    function parseImportText(text, filename = '', options = {}) {
        const cleaned = String(text ?? '').replace(/^\uFEFF/, '').trim();
        if (!cleaned) throw new Error('文件是空的');
        const base = String(filename || '').replace(/\.(jsonl|json|srbook|txt)$/i, '').trim();
        // 1) 我们自己格式的单文件 JSON（直接导出/种子）→ 原样交给阅读器 normalizeBook
        let whole = null;
        try { whole = JSON.parse(cleaned); } catch (e) { /* JSONL */ }
        if (whole && typeof whole === 'object' && !Array.isArray(whole) && whole.format === 'srbook-novel') return whole;
        // 2) 酒馆原生 .jsonl（或消息数组 JSON）
        const { meta, messages } = parseChatFile(cleaned);
        if (!messages.length) throw new Error('没有找到聊天消息：请确认这是酒馆的 .jsonl 原始导出文件');
        const title = deriveTitle(base, meta);
        const author = deriveAuthor(messages, meta);
        const statusPatterns = Array.isArray(options && options.statusPatterns) ? options.statusPatterns : [];
        // v1.2.6：自定义渲染规则不再在导入时执行（editor.test / 阅读器 applyRenderRulesToBook 动态渲染）；
        // 这里仍接受旧的 options.customRenderRules 参数但忽略，避免旧调用方报错。
        const book = buildBookFromMessages(messages, { title, author, includeUser: true, targetChars: TARGET_CHARS, meta, statusPatterns, titleFromMeta: Boolean(metaTitle(meta)) });
        book.source = { app: 'SillyTavern export (JSONL)', chatId: base };
        return book;
    }

    return {
        TARGET_CHARS, MAX_BLOCK_CHARS, FLOORS_PER_CHAPTER,
        inlineText, parseInlineMarkdown, sliceInlineTokens, parseMarkdownBlocks, stripReasoningTags, splitLongText,
        isUserMessage, messageText, parseChatFile, buildBookFromMessages,
        deriveTitle, metaTitle, deriveAuthor, deriveUser, substituteNames, stripRoleplayMeta, parseImportText, parseCardBlock, parseMarkdownBlocks, parseMixedBlocks, applyCustomRenderRules, renderMessageBlocks,
    };
});
