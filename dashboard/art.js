// Each character is one pixel. The same sprites appear in menus, recipes and the village.
const palette = { k:'#32243a', b:'#784036', c:'#af5834', o:'#e88839', y:'#ffc453', l:'#fff19a',
    w:'#fffae6', i:'#c7dded', r:'#cd3041', p:'#ff7461', d:'#85243e', g:'#126053', m:'#25976c',
    a:'#73d988', v:'#536994', n:'#243558', t:'#63c7d7' };
const art = {
    fir: [
        '        l        ',
        '      llyll      ',
        '       oyo       ',
        '       gag       ',
        '      gaamg      ',
        '     gamymmg     ',
        '    gwimmprmg    ',
        '   gwgggmmggig   ',
        '     gmamwmk     ',
        '    gaapwimyg    ',
        '   gamwimgmmmg   ',
        '  gwwwmgmmygmig  ',
        '    gmmmmaagg    ',
        '   gamymyampmg   ',
        '  gwigmammgmdmg  ',
        ' ggggggggggggggg ',
        '       bob       ',
        '      kbbbk      '],
    cane: [
        '       kkkkk   ',
        '     kkwrrpwkk ',
        '    krriwrrwik ',
        '   kprrkkkwwirk',
        '   kwik   kprdk',
        '   kwik   krrdk',
        '    kk    kwwik',
        '         kwwik ',
        '        kprdk  ',
        '        krrdk  ',
        '       kwwik   ',
        '      kwwik    ',
        '      kprdk    ',
        '     krrdk     ',
        '    kwwik      ',
        '    kwik       ',
        '     kk        '],
    stocking: [
        '     kkkkkkkkkkk ',
        '     kwwwwwwwwwk ',
        '     kwwwwiwwwwk ',
        '     kiiiiiiiiik ',
        '      kprrrrrdk  ',
        '      krrywrrdk  ',
        '      krwwwyrdk  ',
        '      krrywrrdk  ',
        '     kprrrrriik  ',
        '  kkkprrrrriwwk  ',
        ' kiwprrrrrriwik  ',
        'kwwwrrrrrrrdik   ',
        'kiwrrrrrrrddk    ',
        ' kiirrrdddkk     ',
        '  kdddddkk       ',
        '   kkkkk         '],
    ginger: [
        '      kkkkk      ',
        '     kyyoook     ',
        '    kyooooock    ',
        '    kokoookck    ',
        '    kokoookck    ',
        '    kowooowck    ',
        '     kowwwck     ',
        ' kkkkkorrrockkkk ',
        'kyowooyrprooowock',
        'koowoooyyyooowock',
        ' kcckkooorockcck ',
        '  kk koooooockk  ',
        '    kyooorock    ',
        '    koookooock   ',
        '   kyoockkoock   ',
        '   kwwwk  kwwwk  ',
        '   kocck  kccck  ',
        '    kkk    kkk   '],
    bauble: [
        '      kkk      ',
        '     kykok     ',
        '     klllk     ',
        '    kyyyyyk    ',
        '   kkrrrrrkk   ',
        '  kprrrprrrdk  ',
        ' kpwpryyyrdddk ',
        'kpwprrryrrrrrdk',
        'kprryrryrryrrdk',
        'krlyyyyyyyyylrk',
        'kdrryrryrryrrdk',
        'kdrrrrryrrrrddk',
        ' kdrrryyyrrddk ',
        '  kddrrrrdddk  ',
        '   kkdddddkk   ',
        '     kkkkk     '],
    snowman: [
        '     kkkkkk      ',
        '     knnnnk      ',
        '     krrrrk      ',
        '   kkkkkkkkkk    ',
        '    iwwwwwwi     ',
        '    iwkwkwii     ',
        '    iwoooowi     ',
        ' b  iwwwwwii  b  ',
        '  b rdrrrrdr b   ',
        ' bbkrrrrdrdkbb   ',
        '   imwwwkrrwi    ',
        '  iwwwwwwdrwwi   ',
        '  iwwwwwkvwwwi   ',
        '  iiwwwwwwwwii   ',
        '   iiiiiiiiii    '],
    oven: [
        '  kkkkkkkkkkkk  ',
        ' kppppppppppprk ',
        ' kpwrrwwwwrwyrk ',
        ' krrrdrrrrdrrdk ',
        ' kkkkkkkkkkkkkk ',
        ' kpriiiiiiiirdk ',
        ' kprkkkkkkkkrdk ',
        ' kprkbbbbbbkrdk ',
        ' kprkbyybbokrdk ',
        ' kprkyllyyokrdk ',
        ' kprkcccccckrdk ',
        ' kprkkkkkkkkrdk ',
        ' krrrrrrrrrrrdk ',
        ' kddddddddddddk ',
        '  kk        kk  '],
    cookie: [
        '     kkkkkk     ',
        '   kkyllllykk   ',
        '  kyllyyyyoyok  ',
        ' kyllbboyyyoyok ',
        ' klyybboyoyyyok ',
        'klyyyooyyybboyck',
        'klyyyyyoyybboyck',
        'kyyoboyyyyoooyck',
        'kyyoyyyooyyyyock',
        'kyyyyoybboyoyock',
        'koyyoyybboyyoock',
        ' koybboyooyyock ',
        ' kcooyyyoyyocck ',
        '  kccoooooccbk  ',
        '   kkcccccckk   ',
        '     kkkkkk     '],
    cake: [
        '         gg     ',
        '     gg gmg     ',
        '     gmgag      ',
        '    kkrprrkk    ',
        '  kwwwrdwwwik   ',
        ' kwlwwwwwwwwwk  ',
        ' kwwwwiwwwwiwik ',
        ' kiwiibiiwibibk ',
        ' kbibcbbbibccbk ',
        ' kbcybbrbcybrbk ',
        ' kbbrbcbcybcbbk ',
        ' kbcbybrbbbrcbk ',
        ' kbbbbbbbbbbbbk ',
        'knwwwwwwwwwwwwnk',
        ' kniiiiiiiiiink ',
        '   nnnnnnnnnn   '],
    holly: [
        ' gg           gg ',
        ' gamg       gmag ',
        'gmaamgg   ggmaamg',
        ' gmgaamg gmaagmg ',
        '  gmggamgmagggg  ',
        ' ggmmgkkpkkgmmgg ',
        '   ggkprdrpkgg   ',
        '     krdkdrk     ',
        '      kpwpk      ',
        '      krrdk      ',
        '       kkk       '],
    board: [
        '     kkkk     ',
        ' kkkkywykkkkk ',
        'koykllllllkyok',
        'kywkkkkkkkkiok',
        'kywwwwwwwwwiok',
        'kywmwwvvvvwiok',
        'kywwwwwwwwwiok',
        'kywmwwvvvvwiok',
        'kywwwwwwwwwiok',
        'kywmwwvvvwwiok',
        'kywwwwwwwwwiok',
        'kyiiiiiiiiiiok',
        'kooooooooooock',
        ' kkkkkkkkkkkk '],
    gift: [
        '   kkk    kkk   ',
        '  kprrk  kprrk  ',
        '  krkdrkkrrkrk  ',
        '   krkprrdkrk   ',
        ' kkkkkkkkkkkkkk ',
        'kyaaaaprrraaammk',
        'kmmmmmprrrmmmmgk',
        'kgggggddddgggggk',
        ' kkkkkkkkkkkkkk ',
        ' kammmprrrmmmgk ',
        ' kammmprrrmmmgk ',
        ' kammmprrrmmmgk ',
        ' kammmprrrmmmgk ',
        ' kggggrdddggggk ',
        ' kkkkkkkkkkkkkk '],
    star: [
        '       kk       ',
        '      klyk      ',
        '      klyk      ',
        '     klwyyk     ',
        '     klyyyk     ',
        ' kkkkllyyykkkkk ',
        'klwlllyyyyyyyyok',
        ' klyykyyykyyyok ',
        '  kyykyyykyyok  ',
        '   kyypyyppyok  ',
        '   kyyyyyyyook  ',
        '   kyyyyoyyyok  ',
        '  kyyookkoyyook ',
        '  kookk  kkoook ',
        '  kkk      kkk  '],
    bell: [
        '      kkkk      ',
        '      kyyk      ',
        '    kkkkkkkk    ',
        '   klllyyyyok   ',
        '  klwyyyyyyook  ',
        '  klyyyyyyyook  ',
        '  klyyyyyyyook  ',
        '  klyyyyyyyook  ',
        '  klyyyyyyyook  ',
        ' klyyyyyyyyyook ',
        ' krrrrrrrrrrrdk ',
        'klllyyyyyyyyyook',
        ' kkkkkkkkkkkkkk ',
        '      kook      ',
        '       kk       '],
    letter: [
        ' kkkkkkkkkkkk ',
        'kwwwwwwwwwwwik',
        'kbwwwwwwwwwbik',
        'kwbwwwwwwwbwik',
        'kwwbwwwwwbwwik',
        'kwwwbrrrbwwwik',
        'kwwwbrdrbwwwik',
        'kwwbwwdwwbwwik',
        'kwbwwwwwwwbwik',
        'kbiiiiiiiiibik',
        ' kkkkkkkkkkkk '],
    eye: ['   nnnnn   ',' nn     nn ','n   nnn   n','n   nnn   n',' nn     nn ','   nnnnn   '],
    snow: ['     w     ','  i  w  i  ','   i w i   ',' i iiiii i ','  i www i  ','iwwwwwwwwwi','  i www i  ',' i iiiii i ','   i w i   ','  i  w  i  ','     w     '],
    refresh: ['   wwwww   ','  wwww ww w',' ww     www','ww     wwww','ww         ','ww       ww','         ww','wwww     ww','www     ww ','w ww wwww  ','   wwwww   '],
};

function drawSprite(ctx, key, x, y) {
    const rows = art[key];
    rows.forEach((row, j) => [...row].forEach((color, i) => {
        if (color === ' ') return;
        ctx.fillStyle = palette[color];
        ctx.fillRect(x + i, y + j, 1, 1);
    }));
}
export function decorate(root) {
    for (const el of root.querySelectorAll('[data-sprite]:empty')) {
        const key = el.dataset.sprite;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 18;
        canvas.setAttribute('aria-hidden', 'true');
        const rows = art[key];
        drawSprite(canvas.getContext('2d'), key, (18 - rows[0].length) >> 1, (18 - rows.length) >> 1);
        el.append(canvas);
    }
}

// Cache the landscape. Only the flakes, lights, chimney and little baker move.
export function village(canvas, toggle) {
    const ctx = canvas.getContext('2d');
    const backdrop = document.createElement('canvas');
    const c = backdrop.getContext('2d');
    const ink = '#191936', snow = '#fff6ec', ice = '#a4c4f6', shadow = '#6786c6';
    const wall = '#a93842', wood = '#562139', gold = '#ffbf4e', light = '#fff5a0';
    let W, H, X, Y, mobile, seed, frame, last = 0, tick = 0;
    let stars, lamps, flakes, worldKey;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const int = max => Math.floor(random() * max);
    function rect(x, y, w, h, color) {
        c.fillStyle = color;
        c.fillRect(Math.round(x), Math.round(y), w, h);
    }
    function oval(x, y, w, h, color) {
        for (let i = -h; i <= h; i++) {
            const r = Math.round(w * Math.sqrt(1 - i * i / (h * h)));
            rect(x - r, y + i, 2 * r + 1, 1, color);
        }
    }
    function glow(x, y, radius, tint) {
        const g = c.createRadialGradient(x, y, 0, x, y, radius);
        g.addColorStop(0, tint);
        g.addColorStop(1, 'transparent');
        c.fillStyle = g;
        c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    function bulb(x, y, n) {
        const color = ['#ff626b', light, '#69fff1', '#ffa748'][n % 4];
        rect(x - 1, y - 1, 3, 3, ink);
        rect(x, y, 1, 2, color);
        glow(x, y, 5, color + '80');
        lamps.push({ x, y, n });
    }
    function tree(x, y, h, decorated = false) {
        const w = Math.round(h * .26);
        oval(x, y, w, 2, shadow);
        rect(x - 2, y - h + 6, 5, h - 6, ink);
        for (let j = 0; j < 5; j++) {
            const r = Math.round(w * (1 - .15 * j));
            const top = y - Math.round(h * (.48 + j * .13));
            for (let a = 0; a <= r; a++) {
                const b = top + Math.round(a * 1.48);
                const end = b + (j === 4 ? 3 : 5) + int(3);
                const s = a < 2 ? 0 : int(3);
                for (const side of [-1, 1]) {
                    const col = x + a * side;
                    rect(col, b, 1, end - b + 3, ink);
                    rect(col, b, 1, end - b + 1, side < 0 ? '#14405a' : '#112847');
                    rect(col, b - 1, 1, 4 + s, side < 0 ? '#218179' : '#185664');
                    rect(col, b - 2, 1, 3 + s, side < 0 ? ice : shadow);
                    rect(col, b - 2, 1, 1 + int(2), side < 0 ? snow : '#bfdbfd');
                }
            }
            for (let i = -r; i <= r; i++) {
                const b = top + Math.round(r * 1.44 - (r - Math.abs(i)) * .53);
                rect(x + i, b, 1, 3 + int(3), '#123153');
                rect(x + i, b, 1, 1 + int(3), i < 0 ? '#16615f' : '#114656');
            }
            if (decorated) {
                for (let i = -r + 2; i < r; i += 5) bulb(x + i, top + Math.round(r * 1.4 - (i + r) * .17), j + (i + r - 2) / 5);
            }
        }
        if (decorated) {
            glow(x, y - h - 4, 15, '#ffc74ca0');
            for (let i = -4; i <= 4; i++) {
                const a = [3, 2, 3, 5, 1][Math.abs(i)];
                rect(x - a, y - h + i - 5, 2 * a + 1, 1, gold);
            }
            rect(x - 1, y - h - 7, 3, 4, light);
        }
    }
    function windowPane(x, y, w, h) {
        rect(x - 2, y - 2, w + 4, h + 5, ink);
        rect(x - 1, y - 1, w + 2, h + 3, '#d47843');
        rect(x, y, w, h, '#f78937');
        rect(x + 1, y + 2, w - 2, h - 4, gold);
        rect(x + 1, y + 4, w - 2, h - 8, '#ffe780');
        for (let i = 1; i < w; i += 5) rect(x + i, y + 1, 2, h - 2, '#ffefac88');
        rect(x, y + 6, w, 1, wood);
        for (let i = 8; i < w - 1; i += 9) rect(x + i, y, 2, h, wood);
        rect(x - 3, y + h + 1, w + 6, 2, snow);
        glow(x + w / 2, y + h / 2, w, '#ff95275e');
    }
    // Snow-capped shop with a scalloped awning and a hand-lettered sign.
    function shop() {
        const R = (x, y, w, h, color) => rect(X + x, Y + y, w, h, color);
        oval(X, Y + 1, 75, 6, shadow);
        R(-62, -63, 125, 65, ink);
        R(-60, -60, 121, 60, wall);
        for (let i = 0; i < 100; i++) R(int(114) - 58, -int(49) - 1, int(4) + 2, 2, i % 2 ? '#d45343' : '#832539');
        R(31, -107, 14, 39, ink);
        R(33, -107, 10, 39, '#8e3041');
        R(33, -107, 4, 35, '#cb4f45');
        for (let j = 0; j < 4; j++) R(34 + j % 2 * 4, -102 + j * 4, 4, 2, wood);
        R(29, -111, 18, 8, ink);
        R(29, -111, 18, 5, ice);
        R(30, -113, 16, 4, snow);
        for (let j = 0; j < 45; j++) {
            const r = 44 + Math.floor(j / 2);
            R(-r - 2, -96 + j, 2 * r + 5, 2, ink);
            R(-r, -96 + j, 2 * r + 1, 1, ['#541f3e','#913346','#9f3546','#aa4449','#74283f'][j % 5]);
        }
        for (let j = -3; j <= 3; j++) {
            if (j === 0) continue;
            const x = j * 16;
            for (let y = 0; y < 24; y += 5) R(x + Math.sign(x) * Math.round(y / 3), y - 83, 1, 3, '#621e37');
        }
        for (const side of [-1, 1]) {
            for (let i = 10; i < 56; i++) {
                const y = Math.round(-76 + Math.sin((i - 10) * Math.PI / 45) * 10);
                R(side * i, y, 1, 2, wood);
                if (i % 5 === 1) bulb(X + side * i, Y + y + 2, (i - 1) / 5);
            }
        }
        for (let j = -44; j < 45; j++) {
            R(j, -96, 1, 9 + int(4), ice);
            R(j, -97, 1, 7 + int(4), snow);
        }
        for (let j = -66; j <= 66; j++) {
            R(j, -53, 1, 7 + int(3), ink);
            R(j, -55, 1, 7 + int(3), ice);
            R(j, -56, 1, 6 + int(2), snow);
        }
        for (const side of [-1, 1]) {
            const offset = side < 0 ? -50 : 23;
            windowPane(X + offset, Y - 31, 27, 21);
            for (let i = 0; i < 3; i++) {
                const left = offset + i * 9 + 4;
                oval(X + left, Y - 12, 3, 2, '#bd552b');
                R(left - 2, -14, 4, 1, '#ffac47');
                R(left - 2, -15, 4, 1, snow);
                R(left, -16, 1, 1, wall);
            }
            for (let i = 0; i < 34; i++) {
                const u = offset + i - 3;
                const tint = Math.floor(i / 5) % 2;
                R(u, -41, 1, 12, ink);
                R(u, -41, 1, 10 + (i % 5 === 2 ? 1 : 0), tint ? '#e6353d' : '#f8c18a');
                R(u, -40, 1, 5, tint ? '#ff6152' : snow);
            }
            R(side * 57 - 2, -44, 5, 43, wood);
            for (let j = 0; j < 7; j++) R(side * 57 - 1, -42 + 6 * j, 3, 3, '#ffa55d');
        }
        R(-14, -40, 29, 41, ink);
        R(-12, -39, 25, 39, '#187369');
        R(-10, -38, 21, 38, '#103951');
        windowPane(X - 8, Y - 35, 17, 18);
        R(-8, -10, 16, 7, '#156354');
        R(7, -14, 2, 2, gold);
        R(-15, -1, 31, 4, '#424273');
        R(-15, -1, 31, 2, ice);
        R(-17, 3, 35, 2, ice);
        for (let i = 0; i <= 24; i++) {
            const x = Math.round(10 * Math.cos(i * Math.PI / 12));
            const y = Math.round(10 * Math.sin(i * Math.PI / 12));
            R(x - 2, y - 68, 5, 5, '#10493f');
            R(x - 1, y - 69, 3, 3, i % 2 ? '#298557' : '#149362');
            if (i % 3 === 0) R(x + 1, y - 67, 2, 2, i % 2 ? gold : '#ff4437');
        }
        R(-5, -77, 11, 5, '#ff4145');
        R(-1, -76, 3, 3, gold);
        for (let j = 0; j < 27; j++) {
            const i = j * 5 - 65;
            if (Math.abs(i) <= 27) continue;
            const y = -45 + Math.round(Math.cos(i / 5) * 1.5);
            R(i - 2, y - 2, 5, 3, '#126054');
            bulb(X + i, Y + y, j);
        }
        R(-27, -57, 55, 17, ink);
        R(-26, -56, 53, 15, '#f3a54c');
        R(-25, -55, 51, 13, '#82293a');
        // Five-bit rows for each letter of BAKERY.
        [[30,17,17,30,17,17,30], [14,17,17,31,17,17,17], [17,18,20,24,20,18,17],
            [31,16,16,30,16,16,31], [30,17,17,30,20,18,17], [17,17,10,4,4,4,4]].forEach((letter, i) => {
            for (let j = 0; j < 7; j++) for (let k = 0; k < 5; k++)
                if (letter[j] & (16 >> k)) R(-22 + i * 8 + k, j - 52, 1, 1, light);
        });
        glow(X, Y - 49, 30, '#ffb43235');
        for (let i = -3; i <= 3; i++) {
            oval(X + 15 * i + (i < 0 ? -11 : 11), Y - 1, 7, 3, ice);
            oval(X + 15 * i + (i < 0 ? -11 : 11), Y - 2, 7, 2, snow);
        }
    }
    // Both screens look into the same world. Keep enough sky and snow on each
    // side of the shop for either crop, including narrow portrait displays.
    const landscape = canvas.parentElement;
    function view(width, height, header) {
        const unit = header ? height / 154 : mobile ? Math.min(width / 256, height / 156) :
            Math.min(width / 430, height / 222);
        const anchorX = header ? (mobile ? .799 : .745) : mobile ? .53 : .711;
        const anchorY = header ? .91 : mobile ? .87 : .77;
        return { unit, x: width * anchorX, y: height * anchorY, width, height };
    }
    function camera({ unit, x, y }, offset = 0) {
        return 'translate3d(' + (x - X * unit) + 'px,' + (offset + y - Y * unit) + 'px,0) scale(' + unit + ')';
    }
    function paint() {
        if (flight) return;
        const { width, height } = landscape.getBoundingClientRect();
        if (!width || !height) return;
        mobile = matchMedia('(max-width: 759px)').matches;
        const entry = document.body.classList.contains('entry');
        const start = view(width, entry ? height : mobile ? Math.min(300, Math.max(216, window.innerWidth * .62)) :
            Math.max(690, window.innerHeight), false);
        const end = view(width, entry ? (mobile ? 144 : 190) : height, true);
        const extent = axis => Math.ceil(Math.max(axis(start) / start.unit, axis(end) / end.unit)) + 2;
        // A change of crop alone requires no repaint or sprite reset.
        const key = [width, Math.round(start.height), end.height].join('/');
        if (worldKey === key) {
            canvas.style.transform = camera(entry ? start : end);
            return;
        }
        worldKey = key;
        X = extent(v => v.x);
        Y = extent(v => v.y);
        W = canvas.width = backdrop.width = X + extent(v => v.width - v.x);
        H = canvas.height = backdrop.height = Y + extent(v => v.height - v.y);
        canvas.style.transform = camera(entry ? start : end);
        stars = []; lamps = []; flakes = []; seed = 16;
        const sky = c.createLinearGradient(0, 0, 0, Y);
        sky.addColorStop(0, '#10193c');
        sky.addColorStop(.49, '#253974');
        sky.addColorStop(.8, '#735997');
        sky.addColorStop(1, '#ef999a');
        rect(0, 0, W, H, sky);
        for (let j = 0; j < W / 3; j++) {
            const x = int(W), y = int(Y - 12);
            rect(x, y, 1, 1, j % 2 ? ice : '#8797d3');
            if (j % 7 === 0) stars.push({ x, y, n: j });
        }
        const mx = X - (mobile ? 88 : 90), my = Y - 105;
        glow(mx, my, 50, '#f8d0a64a');
        oval(mx, my, 13, 13, '#ffdc93');
        oval(mx - 1, my - 1, 12, 12, '#fff7c4');
        for (let i = 0; i < 2; i++) {
            for (let x = 0; x < W; x += 2) {
                const height = Math.round(30 - 15 * i + Math.sin(x / 19) * 9 + Math.sin(x / 8) * 3 + 8 * Math.cos(x / 31));
                const h = int(15);
                rect(x, Y - height, 2, height + 12, i ? '#192c58' : '#41457f');
                for (let j = 0; j < h; j++)
                    rect(x - (j >> 2), Y - height - h + j, 1 + (j >> 2) * 2, 2, i ? '#192c58' : '#41457f');
            }
        }
        for (let j = 0; j < W; j += 8 + int(34)) {
            const h = 6 + int(14);
            rect(j, Y - h, 15, h, '#23264f');
            for (let i = 0; i < 9; i++) {
                rect(j + i - 1, Y - h - i, 17 - 2 * i, 2, '#816599');
                rect(j + i - 1, Y - h - i + 2, 17 - 2 * i, 1, ink);
            }
            rect(j + 3, Y - h + 3, 3, 4, gold);
            rect(j + 9, Y - h + 3, 3, 4, light);
        }
        for (let j = 0; j < W; j++) {
            const y = Y - 4 + Math.round(3 * Math.sin(j / 22));
            rect(j, y, 1, H - y, ice);
            rect(j, y, 1, 3, '#dee8ff');
        }
        for (let i = 0; i < W; i += 22 + int(20)) {
            if (Math.abs(X - i) > 90) tree(i, Y + int(4), 25 + int(50));
        }
        tree(X - 67, Y, 67);
        tree(X + 63, Y - 2, 82);
        for (let i = 0; i < W * (H - Y) / 13; i++) {
            const y = Y + int(H - Y);
            rect(int(W), y, 1 + int(4), 1, i % 3 ? '#91b1e4' : '#d2e1ff');
        }
        for (let j = 0; j < H - Y; j++) {
            const w = 8 + Math.round(j * .38);
            const left = X - w - Math.round(.42 * j + Math.sin(j / 8) * 4);
            rect(left, Y + j, w * 2, 1, '#e0ecff');
            rect(left + int(w * 2), Y + j, 3, 1, '#bed4f3');
        }
        stars = stars.filter(({x,y}) => Math.abs(x-X)>67 || y < Y-99);
        shop();
        tree(X + 83, Y + 7, 94, true);
        drawSprite(c, 'gift', X + 61, Y - 5);
        drawSprite(c, 'gift', X + 80, Y - 4);
        tree(X - 99, Y + 9, 64, true);
        const lx = X - 65;
        rect(lx, Y - 30, 3, 39, ink);
        rect(lx - 3, Y + 7, 9, 3, ink);
        rect(lx - 4, Y - 42, 11, 14, ink);
        rect(lx - 5, Y - 42, 13, 2, snow);
        rect(lx - 2, Y - 39, 7, 9, gold);
        rect(lx, Y - 38, 3, 7, snow);
        glow(lx + 1, Y - 34, 25, '#ffb536aa');
        for (let i = 0; i < W; i += 3) {
            if (Math.abs(i - X) < 65) continue;
            const y = H - Math.floor((H - Y) * (.31 + Math.sin(i / 22) * .2));
            rect(i, y, 3, H - y, shadow);
            rect(i, y, 3, 2, ice);
        }
        for (let i = 0; i < W * H / 600; i++) flakes.push({ x: int(W), y: int(H), speed: 1 + int(3) });
        draw();
    }
    function draw() {
        ctx.drawImage(backdrop, 0, 0);
        const pixel = (x, y, w, h, color) => {
            ctx.fillStyle = color;
            ctx.fillRect(Math.round(x), Math.round(y), w, h);
        };
        for (const { x, y, n } of [...stars, ...lamps]) {
            const phase = (tick + n * 7) % 45;
            if (phase > 9) continue;
            pixel(x, y, 1, 1, snow);
            if (phase < 4) {
                pixel(x - 1, y, 3, 1, light);
                pixel(x, y - 1, 1, 3, light);
            }
        }
        for (let j = 0; j < 9; j++) {
            const t = (tick + j * 6) % 54;
            const x = X + 36 + Math.sin(t / 7) * 2 + t / 4;
            const size = 3 + Math.floor(t / 9);
            ctx.globalAlpha = .52 * (1 - t / 54);
            pixel(x, Y - 116 - t * .6, size, size, snow);
        }
        ctx.globalAlpha = 1;
        const walk = (tick % 220);
        const x = X - 48 + Math.min(79, walk, 220 - walk);
        const y = Y + 10 - (walk < 79 || walk > 141 ? Math.floor(tick / 3) % 2 : 0);
        pixel(x, Y + 9, 17, 2, shadow);
        const baker = ['    kkkkkk','  kkwwwwwwkk',' kwwwwwwwwwk',' kiwwwwwwwik','  kkkkkkkkk','  kolllllok',' koyyyyyyyok',' koykyyykyok',' korryyyprok','  koykkkyok','   krrrrrk',' kkoowrwwokk',' kolowwwolok',' kkkowwwokk','    kk kk'];
        pixel(x + 6, y - 2, 3, 3, ink);
        pixel(x + 10, y - 2, 3, 3, ink);
        baker.forEach((line, j) => [...line].forEach((key, i) => {
            if (key !== ' ') pixel(x + 2 + i, y - 17 + j, 1, 1, palette[key]);
        }));
        for (const f of flakes) {
            const x = (f.x + 4 * Math.sin(tick / 20 + f.y) + W) % W;
            const y = (f.y + tick * f.speed / 5) % H;
            pixel(x, y, 1, 1, f.speed === 3 ? '#fffaffdc' : '#e8f5ff88');
        }
    }
    // Match a single camera move to the banner crop. Only compositor transforms
    // and the mask move at display speed. Sprite animation keeps its own clock.
    let flight;
    function finishFlight() {
        if (flight) for (const animation of flight) animation.finish();
    }
    async function enter(reveal) {
        if (paused() || document.hidden || !canvas.animate) {
            reveal();
            paint();
            return;
        }
        const signin = document.getElementById('signin');
        const workspace = document.getElementById('workspace');
        const oldToggle = toggle.getBoundingClientRect();
        const oldCard = signin.getBoundingClientRect();
        const oldScene = landscape.getBoundingClientRect();
        const start = view(oldScene.width, oldScene.height, false);
        const opening = camera(start);
        const animations = flight = [];
        const duration = 1120;
        const easing = 'cubic-bezier(.48,0,.16,1)';
        const play = (node, frames, ms = duration, delay = 0, curve = easing) => {
            if (node) animations.push(node.animate(frames, { duration: ms, delay, easing: curve, fill: 'both' }));
        };
        const rise = (node, delay, travel = 18) => play(node, [
            { opacity: 0, transform: 'translateY(' + travel + 'px)' },
            { opacity: 1, transform: 'translateY(0)' },
        ], 400, delay, 'cubic-bezier(.16,.75,.25,1)');
        try {
            workspace.inert = true;
            signin.inert = true;
            reveal();
            const destination = landscape.getBoundingClientRect();
            const end = view(destination.width, destination.height, true);
            const dy = destination.top - oldScene.top;
            // Keep a viewport-sized window over the world while the bottom edge
            // follows the bakery. Interpolate position and scale together.
            const height = Math.max(oldScene.height, dy + destination.height);
            landscape.style.top = oldScene.top + 'px';
            landscape.style.height = height + 'px';
            document.body.classList.add('arriving');
            play(canvas, [{ transform: opening }, { transform: camera(end, dy) }]);
            play(landscape, [
                { clipPath: 'inset(0px 0px ' + (height - oldScene.height) + 'px)' },
                { clipPath: 'inset(' + dy + 'px 0px ' + (height - dy - destination.height) + 'px)' },
            ]);
            if (oldCard.height) {
                signin.hidden = false;
                signin.style.top = oldCard.top + 'px';
                play(signin, [
                    { opacity: 1, transform: 'translateY(0) scale(1)' },
                    { opacity: 0, transform: 'translateY(24px) scale(.97)' },
                ], 320, 0, 'ease-in');
            }
            play(document.querySelector('.top'), [
                { backgroundColor: 'transparent', borderColor: 'transparent' },
                { backgroundColor: '#101937', borderColor: '#344777' },
            ], 520, 110);
            if (!mobile) play(document.querySelector('.brand'), [
                { transform: 'translateY(12px)' }, { transform: 'translateY(0)' },
            ], 720);
            const newToggle = toggle.getBoundingClientRect();
            play(toggle, [
                { transform: 'translate(' + (oldToggle.left - newToggle.left) + 'px,' + (oldToggle.top - newToggle.top) + 'px)' },
                { transform: 'translate(0,0)' },
            ], 640);
            rise(document.getElementById('connection'), 290, -8);
            rise(document.getElementById('logout'), 400, -8);
            rise(document.querySelector('.intro > div'), 400);
            // Follow the exact lower edge of the moving scene, including when
            // a phone keyboard has scrolled the original sign-in form.
            const travel = Math.max(0, oldScene.bottom - destination.bottom);
            play(workspace.querySelector('.intro + .wrap'), [
                { transform: 'translateY(' + travel + 'px)' }, { transform: 'translateY(0)' },
            ]);
            rise(workspace.querySelector('.toolbar'), 260);
            rise(document.getElementById('content'), 375);
            rise(document.getElementById('alert'), 335);
            window.addEventListener('resize', finishFlight);
            await Promise.all(animations.map(a => a.finished));
        } catch {
            // Unsupported or cancelled effects must never block dashboard access.
        } finally {
            window.removeEventListener('resize', finishFlight);
            for (const animation of animations) animation.cancel();
            flight = null;
            signin.hidden = true;
            signin.inert = workspace.inert = false;
            signin.style.removeProperty('top');
            landscape.style.removeProperty('height');
            landscape.style.removeProperty('top');
            document.body.classList.remove('arriving');
            paint();
        }
    }

    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    let setting;
    try { setting = localStorage.getItem('winter-motion'); } catch { /* Storage may be disabled. */ }
    const paused = () => setting === 'off' || (!setting && preference.matches);
    function animate(now) {
        if (now - last > 85) { last = now; tick++; draw(); }
        frame = requestAnimationFrame(animate);
    }
    function motion() {
        cancelAnimationFrame(frame);
        const stop = paused();
        if (stop || document.hidden) finishFlight();
        toggle.setAttribute('aria-label', toggle.title = (stop ? 'Play' : 'Pause') + ' animation');
        toggle.setAttribute('aria-pressed', String(!stop));
        document.body.classList.toggle('still', stop);
        if (!stop && !document.hidden) frame = requestAnimationFrame(animate);
    }
    toggle.onclick = () => {
        setting = paused() ? 'on' : 'off';
        try { localStorage.setItem('winter-motion', setting); } catch { /* Keep this session's choice. */ }
        motion();
    };
    document.addEventListener('visibilitychange', motion);
    preference.addEventListener('change', motion);
    new ResizeObserver(paint).observe(landscape);
    paint();
    motion();
    return { enter };
}
