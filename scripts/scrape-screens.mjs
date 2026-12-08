// سحب كل الشاشات المتاحة على أمازون مصر (تلفزيونات + شاشات كمبيوتر + محمولة)
// يكتب النتيجة في data/screens.json — تشغيل: node scripts/scrape-screens.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { CATEGORY_BY_ID, isAccessoryTitle } from './config.mjs';
import { extractModel } from './naming.mjs';

const cat = CATEGORY_BY_ID.get('screens');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const BLOCK = 's-search-result';
const NON_DEVICE = /tv\s*(?:box|stick|dongle)|android\s*tv\s*box|fire\s*tv\s*stick|chromecast|streaming\s*(?:stick|device)|r+mote|remot|antenna|projector\b|projection|mount|bracket|\bstands?\b|\barm\b|extender|docking\s*station|\bdock\b|\bcover\b|\bframe\b|cable|hdmi|splitter|converter|adapter|\bhub\b|webcam|camera\b|riser|trolley|shelf|holder|for\s+(?:lg|samsung|sony|toshiba|tcl|hisense|philips|xiaomi)\b|\bAKB\d{3,}|\bBN59-|حامل|ستاند|كابل|ريموت|أنتينا|بروجيكتور|غطاء|حماية/i;

// مش أجهزة شاشات: كتب، أثاث، إضاءة، أجهزة ألعاب
const NON_SCREEN = /paperback|hardcover|\bedition\b|\bisbn\b|\bbook\b|kindle|audible|magazine|novel|\bguide\b|دليل|cabinet|sideboard|lowboard|furniture|tv\s*(?:unit|cabinet|table|bench)|wall\s*unit|\bunit\b|\blamp\b|light\s*bar|backlight|led\s*strip|\bbulb\b|gaming\s*(?:console|system)|retro\s*(?:console|game)|console\s*only|smart\s*speaker|sound\s*bar|soundbar|\bbags?\b|storage\s*bag|carrying\s*(?:bag|case)|sleeve|pouch|\bcase\b|kit\b|wallpaper|sticker|cleaner|cleaning/i;

const SIZE_RE = /(\d{1,3}(?:\.\d+)?)\s*(?:inch|inches|in\b|"|''|بوصة|انش|إنش)/i;

const BRAND_RE = /\b(?:samsung|lg|toshiba|tcl|hisense|fresh|unionaire|union\s*aire|telefunken|jac|skyworth|philips|sony|panasonic|xiaomi|realme|honor|huawei|sharp|haier|tornado|white\s*point|elaraby|msi|asus|acer|dell|hp|lenovo|benq|viewsonic|gigabyte|aoc|redragon|twisted\s*minds|infinix|nokia|gplus|gtv|syinix|vitron|star\s*vision|nile|zanussi|beko|daewoo|changhong|coocaa|micromax|polystar|kiriazi|universal|sico|nikai|sanford|impex)\b/i;

const QUERIES = [
  'smart tv', 'television', 'led tv', 'oled tv', 'qled tv', '4k tv',
  'computer monitor', 'gaming monitor', 'portable monitor', 'monitor 24 inch',
  'تلفزيون', 'شاشة تلفزيون', 'شاشة كمبيوتر',
  // براندات
  'samsung tv', 'lg tv', 'toshiba tv', 'tcl tv', 'hisense tv', 'fresh tv', 'sony tv',
  'philips tv', 'unionaire tv', 'jac tv', 'skyworth tv', 'haier tv', 'tornado tv',
  'samsung monitor', 'lg monitor', 'dell monitor', 'hp monitor', 'lenovo monitor',
  'msi monitor', 'asus monitor', 'acer monitor', 'viewsonic monitor', 'benq monitor',
  // مقاسات ونوعيات
  'tv 32 inch', 'tv 43 inch', 'tv 55 inch', 'tv 65 inch', 'tv 75 inch',
  'monitor 22 inch', 'monitor 27 inch', 'monitor 32 inch', 'monitor 144hz',
  'monitor 165hz', 'monitor 4k', 'ultrawide monitor', 'curved monitor', 'ips monitor',
  'شاشة 32 بوصة', 'شاشة 43 بوصة', 'شاشة 55 بوصة', 'شاشة 65 بوصة',
];
const MAX_PAGES = 4;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// أمازون بيرد بجلسة تحقق (bm-verify) — بنحل الكوكيز وبنتبع رابط التحقق
const HEADERS = {
  'User-Agent': UA,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-EG,en;q=0.9,ar;q=0.8',
  'Upgrade-Insecure-Requests': '1',
  'sec-ch-ua': '"Chromium";v="122", "Not(A:Brand";v="24"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"',
  'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'none', 'Sec-Fetch-User': '?1',
};
const jar = new Map();
function takeCookies(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const c of list) {
    const [kv] = c.split(';');
    const i = kv.indexOf('=');
    if (i > 0) jar.set(kv.slice(0, i), kv.slice(i + 1));
  }
}
async function go(url) {
  const r = await fetch(url, {
    headers: { ...HEADERS, ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}) },
    redirect: 'follow',
  });
  takeCookies(r);
  return { status: r.status, html: await r.text() };
}
async function getPage(url) {
  let res = await go(url);
  for (let i = 0; i < 4 && !res.html.includes(BLOCK); i++) {
    const v = res.html.match(/URL='([^']*bm-verify[^']*)'/);
    if (!v) break;
    await sleep(600);
    res = await go('https://www.amazon.eg' + v[1].replace(/&amp;/g, '&'));
  }
  return res;
}

function parsePrice(s) {
  if (!s) return null;
  const m = String(s).replace(/[,\u00a0\s]/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const v = Number(m[1]);
  return Number.isFinite(v) && v > 500 ? v : null;
}

function blocks(html) {
  const out = [];
  let idx = 0;
  while (true) {
    const i = html.indexOf(BLOCK, idx);
    if (i < 0) break;
    const tagStart = html.lastIndexOf('<div', i);
    const tag = html.slice(tagStart, i + BLOCK.length + 200);
    const asin = (tag.match(/data-asin="([A-Z0-9]{10})"/) || [])[1];
    const end = html.indexOf(BLOCK, i + BLOCK.length);
    const body = html.slice(i, end < 0 ? Math.min(html.length, i + 9000) : end);
    if (asin) out.push({ asin, body });
    idx = i + BLOCK.length;
  }
  return out;
}

function pick(block) {
  const title = (block.match(/<h2[^>]*aria-label="([^"]{15,})"/) || [])[1]
    || (block.match(/<span class="a-size-(?:medium|base-plus|large)[^"]*"[^>]*>([^<]{15,})</) || [])[1]
    || '';
  const img = (block.match(/<img[^>]+class="s-image"[^>]*src="(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+)"/) || [])[1]
    || (block.match(/src="(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+)"/) || [])[1] || '';
  const prices = [...block.matchAll(/class="a-offscreen">([^<]+)</g)].map((m) => m[1]);
  const price = parsePrice(prices[prices.length - 1] || '');
  return { title: dec(title), img, price };
}

function dec(s) {
  return String(s)
    .replace(/&quot;|&#34;|&#x22;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function brandOf(title) {
  const known = title.match(BRAND_RE);
  if (known) return known[0].replace(/\b\w/g, (c) => c.toUpperCase());
  const first = title.split(/[\s,]+/)[0] || '';
  if (!/^[A-Za-z][A-Za-z&.\-']{1,20}$/.test(first)) return '';
  if (/\d/.test(first)) return '';
  return first;
}

function keep(title) {
  if (!title || title.length < 12) return false;
  if (!cat.include.test(title)) return false;
  if (cat.exclude.test(title)) return false;
  if (isAccessoryTitle(cat, title)) return false;
  if (NON_DEVICE.test(title)) return false;
  if (NON_SCREEN.test(title)) return false;
  const size = title.match(SIZE_RE);
  const inches = size ? Number(size[1]) : NaN;
  if (Number.isFinite(inches) && inches >= 13 && inches <= 120) return true;
  // من غير مقاس: نقبله بس لو براند معروف + كلمة الجهاز (تلفزيون/شاشة)
  return BRAND_RE.test(title) && /\btv\b|television|monitor|تلفزيون|شاشة/i.test(title);
}

const URLS_ARG = process.argv.slice(2).filter((a) => a.startsWith('http'));

const found = new Map();
// نبدأ من الموجود عندنا ونضيف عليه (بحث أوسع بدون ما نضيّع المنتجات القديمة)
try {
  const prev = JSON.parse(await readFile(new URL('../data/screens.json', import.meta.url), 'utf8'));
  for (const o of prev) if (o && o.asin) found.set(o.asin, { asin: o.asin, title: o.title, img: o.img, price: Number(o.price) });
} catch {}
for (const q of (URLS_ARG.length ? URLS_ARG : QUERIES)) {
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = q.startsWith('http') ? `${q}&page=${page}` : `https://www.amazon.eg/s?k=${encodeURIComponent(q)}&page=${page}`;
    let html = '';
    try {
      const r = await getPage(url);
      if (r.status !== 200) { console.error(`! ${q} p${page} HTTP ${r.status}`); break; }
      html = r.html;
    } catch (e) {
      console.error(`! ${q} p${page} ${e.message}`);
      break;
    }
    let added = 0;
    for (const b of blocks(html)) {
      if (found.has(b.asin)) continue;
      const { title, img, price } = pick(b.body);
      if (!keep(title)) continue;
      if (!img || !price) continue;
      found.set(b.asin, { asin: b.asin, title, img, price });
      added++;
    }
    console.error(`· ${q} p${page}: +${added} (total ${found.size})`);
    if (added === 0 && page > 2) break;
    await sleep(400);
  }
}

const today = new Date().toISOString().slice(0, 10);
const rows = [...found.values()].map((o) => {
  const size = cat.specs && cat.specs[0] && cat.specs[0].re ? (o.title.match(cat.specs[0].re) || [])[1] : null;
  return {
    asin: o.asin,
    brand: brandOf(o.title),
    name: o.title.split(/[\s,|]+/).slice(0, 4).join(' '),
    specs: size ? { size: String(Number(size)) } : {},
    model: extractModel(o.title) || '',
    title: o.title,
    warranty: '15 يوم إرجاع مجاني من أمازون',
    ship: 'مجاني',
    price: o.price,
    img: o.img.replace(/\._[A-Z0-9_,]+_\.jpg$/i, '._SL500_.jpg'),
    url: `https://www.amazon.eg/dp/${o.asin}?tag=fineartslab-21`,
    active: true,
    firstSeen: today,
    lastGood: today,
    source: 'search',
    missCount: 0,
    oosCount: 0,
    reason: null,
  };
}).sort((a, b) => a.price - b.price);

await writeFile(new URL('../data/screens.json', import.meta.url), JSON.stringify(rows, null, 2) + '\n', 'utf8');
console.error(`✅ كتبت ${rows.length} شاشة في data/screens.json`);
