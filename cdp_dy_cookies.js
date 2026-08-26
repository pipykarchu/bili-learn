// 通过 CDP 连接无头 Edge，访问抖音视频页，提取 douyin 域 cookies，生成 Netscape cookies.txt
// 用法: node cdp_dy_cookies.js <videoUrl> <outCookiesTxt>
const CDP_HTTP = 'http://127.0.0.1:9222';
const targetUrl = process.argv[2];
const outFile = process.argv[3] || 'dy_cookies.txt';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // 等待 CDP 就绪
  let targets = null;
  for (let i = 0; i < 20; i++) {
    try {
      targets = await (await fetch(CDP_HTTP + '/json')).json();
      break;
    } catch { await sleep(500); }
  }
  if (!targets) { console.error('CDP 不可用'); process.exit(1); }

  // 创建新 tab
  const tab = await (await fetch(CDP_HTTP + '/json/new?url=about:blank', { method: 'PUT' })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve) => {
    const msgId = ++id;
    pending.set(msgId, resolve);
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });

  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };

  await send('Page.enable');
  await send('Network.enable');
  // 抖音 UA
  await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36' });
  // 访问视频页
  await send('Page.navigate', { url: targetUrl });
  await sleep(9000); // 等页面加载 + cookie 种下

  const msg = await send('Network.getAllCookies');
  const cookies = msg.result?.cookies || [];
  const dy = cookies.filter((c) => c.domain.includes('douyin.com') || c.domain.includes('iesdouyin.com'));
  console.log('douyin cookies:', dy.length);
  dy.forEach((c) => console.log('  ', c.name, '=', String(c.value).slice(0, 30) + (c.value.length > 30 ? '...' : '')));

  // 写 Netscape cookies.txt（yt-dlp 格式）
  const lines = ['# Netscape HTTP Cookie File'];
  for (const c of dy) {
    const domain = c.domain.startsWith('.') ? c.domain : '.' + c.domain;
    const secure = c.secure ? 'TRUE' : 'FALSE';
    const expiry = Math.floor((c.expires || 0));
    lines.push([domain, 'TRUE', c.path, secure, expiry, c.name, c.value].join('\t'));
  }
  require('fs').writeFileSync(outFile, lines.join('\n'), 'utf8');
  console.log('written:', outFile, lines.length - 1, 'cookies');

  // 关闭 tab
  await fetch(CDP_HTTP + '/json/close/' + tab.id).catch(() => {});
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
