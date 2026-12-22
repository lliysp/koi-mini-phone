// koi · SillyTavern 扩展入口。
// 真正的界面与游戏逻辑在 phone.js；它也可以被 preview.html 直接加载。
window.__CHISU_MINI_PHONE_BASE__ = new URL('.', import.meta.url).href;

import('./phone.js')
    .then(() => console.info('[koi] 0.3.5 已载入'))
    .catch(error => console.error('[koi] 载入失败', error));
