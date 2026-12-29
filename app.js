/* ============================================================
   专利撰写与答复辅助平台 - 前端交互逻辑
   ============================================================ */

const CFG = window.APP_CONFIG;
let currentDomain = CFG.defaultDomain;
let scopeMode = 'full';
const cache = {};
const API_KEY = 'patent_platform_api_base';
let aiOnline = false;          // 代理/接口是否在线
let modelReady = false;        // 代理在线且模型接口可用（否则仅能做真实检索）
let aiMode = 'checking';       // 'online' | 'demo' | 'checking'

// 载入已保存的 API 地址（URL 参数 ?api= 优先，便于临时分享）
function loadApiBase() {
  const urlApi = new URLSearchParams(location.search).get('api');
  // 若页面本身由代理托管（同源 http://127.0.0.1:8787/），直接用相对路径，避免跨域
  const isProxyOrigin = location.port === '8787';
  const saved = urlApi || (isProxyOrigin ? '/api/patent-ai' : localStorage.getItem(API_KEY)) || CFG.apiBase || '';
  CFG.apiBase = saved;
  return saved;
}
function saveApiBase() {
  const v = document.getElementById('apiBaseInput').value.trim().replace(/\/+$/, '');
  if (v && !/^https?:\/\//i.test(v)) { toast('接口地址需以 http:// 或 https:// 开头'); return; }
  if (v) localStorage.setItem(API_KEY, v); else localStorage.removeItem(API_KEY);
  CFG.apiBase = v;
  toast(v ? 'AI 接口地址已保存（仅存于本浏览器）' : '已清除接口地址');
  detectAI();
}
function clearApiBase() {
  localStorage.removeItem(API_KEY);
  CFG.apiBase = '';
  document.getElementById('apiBaseInput').value = '';
  aiMode = 'demo'; aiOnline = false;
  updateApiStatus();
  toast('已清除接口地址');
}
function isLocalHost() {
  return location.port === '8787' || /^127\.0\.0\.1$|^localhost$/i.test(location.hostname);
}
function updateApiStatus() {
  const badge = document.getElementById('apiStatusBadge');
  if (!badge) return;
  const local = isLocalHost();
  let text, bg, fg;
  if (aiMode === 'online') {
    text = modelReady ? '已连接 · 检索+模型可用' : '已连接 · 仅检索（未配模型）';
    bg = 'var(--green-soft)'; fg = 'var(--green)';
  }
  else if (aiMode === 'checking') { text = '检测中…'; bg = 'var(--surface-soft)'; fg = 'var(--ink-3)'; }
  else if (local) { text = '本机代理未启动'; bg = 'var(--red-soft)'; fg = 'var(--red)'; }
  else if (getOpsCreds()) { text = '分享版 · EPO OPS 实时检索'; bg = 'var(--green-soft)'; fg = 'var(--green)'; }
  else { text = '分享版 · 内置情报库检索（未配 OPS 凭证）'; bg = 'var(--amber-soft)'; fg = 'var(--amber)'; }
  badge.textContent = text;
  badge.style.background = bg;
  badge.style.color = fg;
  const hint = document.getElementById('proxyHint');
  if (hint) {
    hint.innerHTML = aiMode === 'online'
      ? '<b style="color:var(--green)">● 已连接</b>' +
        (modelReady
          ? '，检索与模型生成均可用。'
          : '，可检索真实专利；模型接口尚未配置，将只返回检索到的原始专利数据。')
      : (local
        ? '<b style="color:var(--red)">● 本机代理未启动</b>。请在本机 <code>网站平台/server</code> 双击 <code>start.bat</code>，然后点「重新检测」；或直接访问 <code>http://127.0.0.1:8787/</code>。'
        : '<b style="color:var(--amber)">● 分享版（纯静态网页）</b>：' +
          (getOpsCreds()
            ? '已配置 EPO OPS，可<b>实时联网检索</b>全球专利；'
            : '当前用内置 100 件已核验专利库匹配；到「⚙ 设置 → EPO OPS 实时检索」填凭证即可<b>实时联网检索</b>；') +
          '专利号可点击核验；<b>生成不可用</b>，因为本页没有模型。要启用生成，请在「⚙ 设置」填入你自己的 OpenAI 兼容接口地址。');
  }
  // 顶部横幅：本机未启动代理时才用红色告警；分享版用中性提示
  const banner = document.getElementById('offlineBanner');
  if (banner) {
    if (aiMode === 'demo' && !aiOnline && local) {
      banner.style.display = '';
      banner.innerHTML = '<div class="ob-inner"><span class="ob-dot"></span><b>本机代理未启动</b>，检索与生成都不可用。请先运行 <code>server/start.bat</code> ' +
        '<button class="ob-btn" onclick="detectAI()">重新检测</button>' +
        '<button class="ob-btn ob-btn-ghost" onclick="location.href=\'http://127.0.0.1:8787/\'">打开同源页面</button>' +
        '<button class="ob-btn ob-btn-ghost" onclick="switchView(\'settings\')">查看设置</button></div>';
    } else {
      banner.style.display = 'none';
    }
  }
}

// 探测本地代理是否在线
async function detectAI(silent) {
  if (!silent) { aiMode = 'checking'; updateApiStatus(); }
  if (!CFG.apiBase) { aiMode = 'demo'; aiOnline = false; updateApiStatus(); return; }
  const base = CFG.apiBase.replace(/\/api\/patent-ai\/?$/, '').replace(/\/api\/?$/, '');
  const health = base + '/health';
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const res = await fetch(health, { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (!res.ok) throw new Error('health HTTP ' + res.status);
    const d = await res.json();
    // 只要代理在线就算连通：模型未配置时仍可联网检索真实专利
    const wasOffline = !aiOnline;
    aiOnline = true; aiMode = 'online';
    modelReady = !!d.configured;
    if (!silent || wasOffline) {
      toast(modelReady
        ? '已连接本地代理 · ' + (d.model || '模型可用') + ' · 检索源：' + (d.searchSource || '实时检索')
        : '已连接本地代理（未配置模型）· 可检索真实专利，生成功能不可用');
    }
  } catch (e) {
    aiOnline = false; aiMode = 'demo'; modelReady = false;
  }
  updateApiStatus();
}
// 页面重新可见时自动重连（用户启动代理后切回页面即可自动生效）
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !aiOnline) detectAI();
});
window.addEventListener('focus', () => { if (!aiOnline) detectAI(); });
// 本机页面：代理重启/刚启动时页面可能停在“离线”状态 → 每 10 秒静默重试一次
setInterval(() => { if (isLocalHost() && !aiOnline && CFG.apiBase) detectAI(true); }, 10000);
async function testApi() {
  if (!CFG.apiBase) { toast('请先填写并保存接口地址'); return; }
  toast('正在测试连接…');
  try {
    const res = await fetch(CFG.apiBase, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'search', system: '你是一个测试助手，只回复 OK。', prompt: '测试连接', domain: currentDomain })
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    if (!data.text) throw new Error('接口未返回文本内容');
    aiOnline = true; aiMode = 'online'; updateApiStatus();
    toast('连接成功：' + (data.model || '接口可响应'));
  } catch (e) {
    aiOnline = false; aiMode = 'demo'; updateApiStatus();
    toast('连接失败：' + e.message);
  }
}

/* ---------- 工具函数 ---------- */
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2600);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// 极简 Markdown 渲染（标题/表格/列表/粗体/代码块/引用）
function mdRender(src) {
  if (!src) return '';
  const lines = src.split('\n');
  let out = '', i = 0, inTable = false, inCode = false, codeBuf = [];
  const inline = s => esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
  while (i < lines.length) {
    const line = lines[i];
    // code fence
    if (/^```/.test(line)) {
      if (!inCode) { inCode = true; codeBuf = []; }
      else { out += '<pre><code>' + esc(codeBuf.join('\n')) + '</code></pre>'; inCode = false; }
      i++; continue;
    }
    if (inCode) { codeBuf.push(line); i++; continue; }
    // table
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|/.test(lines[i+1])) {
      const head = line.split('|').map(x => x.trim()).filter(Boolean);
      i += 2;
      let rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        rows.push(lines[i].split('|').map(x => x.trim()).filter(Boolean));
        i++;
      }
      out += '<table><thead><tr>' + head.map(h => '<th>' + inline(h) + '</th>').join('') + '</tr></thead><tbody>'
        + rows.map(r => '<tr>' + r.map(c => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
      continue;
    }
    // headings
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { const lv = h[1].length; out += `<h${lv}>` + inline(h[2]) + `</h${lv}>`; i++; continue; }
    // hr
    if (/^---+$/.test(line.trim())) { out += '<hr>'; i++; continue; }
    // blockquote
    if (/^>\s?/.test(line)) { out += '<blockquote>' + inline(line.replace(/^>\s?/, '')) + '</blockquote>'; i++; continue; }
    // lists
    const ul = line.match(/^\s*[-*]\s+(.*)$/), ol = line.match(/^\s*\d+\.\s+(.*)$/);
    if (ul || ol) {
      const tag = ul ? 'ul' : 'ol';
      let items = [];
      const re = ul ? /^\s*[-*]\s+(.*)$/ : /^\s*\d+\.\s+(.*)$/;
      while (i < lines.length && re.test(lines[i])) { items.push(lines[i].match(re)[1]); i++; }
      out += `<${tag}>` + items.map(x => '<li>' + inline(x) + '</li>').join('') + `</${tag}>`;
      continue;
    }
    if (line.trim() === '') { i++; continue; }
    out += '<p>' + inline(line) + '</p>';
    i++;
  }
  if (inCode) out += '<pre><code>' + esc(codeBuf.join('\n')) + '</code></pre>';
  return out;
}

/* ---------- 视图切换 ---------- */
function switchView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const v = document.getElementById('view-' + name);
  if (v) v.classList.add('active');
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('active', a.dataset.nav === name));
  document.getElementById('hero').style.display = (name === 'home') ? '' : 'none';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- 领域切换 ---------- */
function buildDomainChips(containerId, badgeId) {
  const box = document.getElementById(containerId);
  box.innerHTML = '';
  Object.values(CFG.domains).forEach(d => {
    const el = document.createElement('span');
    el.className = 'chip' + (d.id === currentDomain ? ' sel' : '');
    el.textContent = d.label;
    el.title = d.fullName;
    el.onclick = () => {
      currentDomain = d.id;
      ['searchDomainChips','draftDomainChips','oaDomainChips','briefDomainChips'].forEach(id => buildDomainChips(id));
      ['searchDomainBadge','draftDomainBadge','oaDomainBadge','briefDomainBadge'].forEach(id => {
        const b = document.getElementById(id); if (b) b.textContent = d.label;
      });
      document.getElementById('domainLabel').textContent = d.label;
    };
    box.appendChild(el);
  });
}

/* ---------- 提示词组装 ---------- */
function domainCtx() {
  const d = CFG.domains[currentDomain];
  return { d, name: d.fullName, traits: d.traits, innovation: d.innovation, market: d.market || '' };
}
function buildPrompt(kind, userContent) {
  const { d, name, traits, innovation, market } = domainCtx();
  let sys = CFG.prompts[kind]
    .replace(/\{after_domain\}/g, name)
    .replace(/\{domain_traits\}/g, traits)
    .replace(/\{domain_innovation\}/g, innovation)
    .replace(/\{domain_market\}/g, market);
  let domainHead = `【领域配置】${name}（ID: ${d.id}）\n关键词参考：${d.keywordsZh}\n分类号参考：${d.ipc}\n数据源：${d.datasources}\n市场关注：${market}\n\n`;
  return { sys, user: domainHead + userContent };
}

/* ---------- 离线规则引擎（无需大模型，输出真实可用结构） ---------- */
// 原则：不编造专利号/申请人/金额/数值；从用户输入与领域配置中抽取真实信息；
// 需真实检索或用户补充的字段一律显式标注，而非填入示例占位数据。

function splitTerms(s, seps) {
  return String(s == null ? '' : s).split(new RegExp('[' + seps + ']'))
    .map(function (x) { return String(x).trim(); }).filter(Boolean);
}

function fieldValue(src, name) {
  const line = String(src || '').split('\n').map(function (x) { return x.trim(); })
    .filter(function (x) { return new RegExp('^' + name + '[：:]').test(x); })[0];
  return line ? line.replace(new RegExp('^' + name + '[：:]\\s*'), '').trim() : '';
}

function parseSections(src) {
  const out = {};
  const re = /【([^】]+)】\s*([\s\S]*?)(?=【[^】]+】|$)/g;
  let m;
  while ((m = re.exec(String(src || ''))) !== null) out[m[1].trim()] = m[2].trim();
  return out;
}

function extractTopic(src) {
  const sec = parseSections(src);
  let t = sec['检索主题'] || sec['发明名称'] || fieldValue(src, '检索主题') || fieldValue(src, '发明名称');
  if (!t) t = fieldValue(src, '关注方向');
  if (!t) {
    t = String(src || '').split('\n').map(function (x) { return x.trim(); })
      .filter(function (x) {
        return x.length > 3 && !/^(简报类型|时间范围|关注方向|领域密度|答复需求|专利类型|输出范围|申请号|领域|用户输入摘要|技术方案与想法|实验数据|审查意见通知书|本申请权利要求|请从专利|请输出|请按|分析目标)/.test(x);
      })[0] || '';
  }
  return String(t).slice(0, 120) || '（用户未提供明确主题）';
}
/** 取"真正可用"的检索主题：占位说明（未指定/未提供/未填写）一律视为没有主题 */
function realTopic(src) {
  const t = extractTopic(src);
  if (!t || /未提供|未指定|未填写|未给出/.test(t)) return '';
  return t;
}

function detectOAItems(text) {
  const rules = [
    { type: '创造性', law: '专利法第22条第3款', re: /创造性|22\s*条\s*3\s*款|显而易见|obvious/i },
    { type: '新颖性', law: '专利法第22条第2款', re: /新颖性|22\s*条\s*2\s*款/i },
    { type: '权利要求不清楚', law: '专利法第26条第4款', re: /不清楚|表述不清|含义不确定/i },
    { type: '公开不充分', law: '专利法第26条第3款', re: /公开不充分|26\s*条\s*3\s*款|无法实现/i },
    { type: '得不到说明书支持', law: '专利法第26条第4款', re: /得不到技术(方案)?支持|不支持|26\s*条\s*4\s*款/i },
    { type: '单一性', law: '专利法第31条', re: /单一性|31\s*条/i },
    { type: '修改超范围', law: '专利法第33条', re: /超出原(说明书|权利要求)|修改超范围|33\s*条/i }
  ];
  const hits = rules.filter(function (r) { return r.re.test(text); });
  if (!hits.length) hits.push({ type: '未识别（请人工核对通知书原文）', law: '待核对' });
  return hits;
}

function ruleEngine(kind, userContent) {
  const { d, name, traits, innovation, market } = domainCtx();
  const stamp = new Date().toLocaleString('zh-CN', { hour12: false });
  const F = '```';
  const head = `> **离线规则引擎输出** · ${stamp} · 领域：${name}（${d.id}）
> 本结果由确定性规则从您的输入与领域配置生成：**检索式、分类号、结构框架均可直接复制使用**；凡需真实检索或您补充的字段（专利号、申请人、数值、日期）均已明确标注，**未编造任何数据**。未调用大模型。

---

`;
  const src = String(userContent || '');
  const sec = parseSections(src);
  const topic = extractTopic(src);
  const zhTerms = splitTerms(d.keywordsZh, '、,，;；');
  const enTerms = splitTerms(d.keywordsEn, ',，;；');
  const ipcList = splitTerms(d.ipc, '、,，;；');
  const topZh = zhTerms.slice(0, 6);
  const topEn = enTerms.slice(0, 6);
  const topIpc = ipcList.slice(0, 6);
  const zhClause = topZh.map(function (t) { return '"' + t + '"'; }).join(' OR ');
  const enClause = topEn.map(function (t) { return '"' + t + '"'; }).join(' OR ');
  const zhA3 = topZh.slice(0, 3).map(function (t) { return '"' + t + '"'; }).join(' OR ');
  const enA3 = topEn.slice(0, 3).map(function (t) { return '"' + t + '"'; }).join(' OR ');
  const ipcClause = topIpc.join(' OR ');
  const densityNote = d.density === 'low'
    ? '本领域为**低密度领域**：专利命中可能很少，应以临床/监管里程碑为趋势主线；即便专利清单为空，也须写明"未检出核心专利，不排除漏检"。'
    : '本领域为**高密度领域**：建议限定时间范围与分类号，避免噪声。';
  const sourceLines = String(d.datasources || '').split(/[、,，;；]/)
    .map(function (x) { return x.trim(); }).filter(Boolean);
  const dataLines = String(sec['实验数据'] || '').split('\n')
    .map(function (x) { return x.trim(); })
    .filter(function (x) { return x && /[\d]/.test(x) && /[%μµ℃°±/]|mg|mL|ng|LC|MS|mmol|umol/i.test(x); })
    .slice(0, 20);

  if (kind === 'search') {
    return head + `# ${d.label} 专利检索式与分析框架

## 一、可直接使用的检索式

**中文检索式（CNIPA / 万方 / CNKI）**

${F}
S1 宽泛式：( ${zhClause} )
S2 限定式：( ${zhA3} ) AND "${topic}"
${F}

**英文检索式（Google Patents / Espacenet / WIPO）**

${F}
S1 宽泛式：(${enClause})
S2 限定式：(${enA3}) AND "${topic}"
${F}

**分类号检索式**

${F}
IPC/CPC：${ipcClause}
组合检索式：(${ipcClause}) AND ${topic}
${F}

> 以上检索式由领域配置直接生成，可复制粘贴到检索框。检索主题"${topic}"来自您的输入；若与领域词表不匹配，请手动补充同义词后重新检索。

## 二、检索策略与数据源

${sourceLines.map(function (x, i) { return (i + 1) + '. ' + x; }).join('\n') || '（领域配置未提供数据源）'}

执行顺序：先用分类号缩小范围 → 叠加主题词 → 按申请人/公开日筛选 → 逐件阅读权利要求。

## 三、现有技术分析框架

| 技术路线 | 检索式编号 | 命中数量 | 密集区 | 空白区 | 判断依据 |
|---|---|---|---|---|---|
| ${topic} | S1 | 【待检索】 | 【待检索】 | 【待检索】 | 【待分析】 |
| ${topZh[0] || '主题词1'} | S2 | 【待检索】 | 【待检索】 | 【待检索】 | 【待分析】 |

## 四、创新点挖掘工作模板

领域已知布局方向：${innovation}

按三段式逐条填写（每条对应一个可申请的技术方案）：

1. **技术问题**：当前技术的具体缺陷（需引用检索到的对比文件）
2. **技术手段**：与对比文件不同的技术特征
3. **技术效果**：可量化的数据支撑（用您自己的实验数据，不要编造）

## 五、风险提示

- ${densityNote}
- 检索式已生成但**未实际执行**；命中数量、专利号须您到官方库核实后填写。
- 本领域技术特点：${traits}

---

**您输入的内容摘要**：

${src.slice(0, 500)}
`;
  }

  if (kind === 'draft') {
    const idea = String(sec['技术方案与想法'] || '').trim();
    const data = String(sec['实验数据'] || '').trim();
    const rawTitle = fieldValue(src, '发明名称').replace(/（待 AI 拟定）/g, '').trim();
    const title = rawTitle && rawTitle !== '未提供' ? rawTitle : '一种用于' + topic + '的方法';
    const claimTitle = /^一种/.test(title) ? title : '一种' + title;
    const fullTitle = /方法|装置|系统|试剂盒|设备|组合物/.test(claimTitle) ? claimTitle : claimTitle + '的方法';
    const feats = idea.split(/\n|；|;|\d+[.、)]/)
      .map(function (x) { return x.replace(/^\s*[Ss]\d+\s*[.、)]?\s*/, '').trim(); })
      .filter(function (x) { return x.length >= 4; }).slice(0, 12);
    const featLines = feats.map(function (f, i) { return `   S${i + 1}. ${f}；`; }).join('\n')
      || '   【待补充：从您的技术方案中拆分必要技术特征】';
    const dataBlock = dataLines.length
      ? dataLines.map(function (x, i) { return `${i + 1}. ${x}`; }).join('\n')
      : '（您未提供含数值的实验数据，需补充）';
    return head + `# ${title} — 发明专利申请初稿（规则引擎生成）

## 权利要求书

1. ${fullTitle}，其特征在于，包括：

${featLines}

   【核对】S1–S${feats.length || 1} 均摘自您提供的技术方案；请删除属于用途或效果的描述，仅保留必要技术特征。缺少的步骤请补充说明后加入。

2. 根据权利要求1所述的方法，其特征在于，还包括：【待补充：未写入独权但从属的技术特征】。

3. 根据权利要求1所述的方法，其特征在于，所述参数满足：【待补充：用您的实验数据限定数值范围，例如${dataLines[0] ? dataLines[0].slice(0, 60) : '具体数值区间'}】。

> 权利要求特征必须在说明书中有对应记载；数值范围不得超出您提供的原始数据。

## 说明书

### 技术领域

本发明涉及${name}领域，具体涉及${topic}。

### 背景技术

【待补充】请提供 2–3 篇最接近的现有技术（专利号/论文），并说明其技术缺陷。本领域已知布局方向：${innovation}。

### 发明内容

**技术问题**：【待补充】基于您的方案拟解决的具体问题（一句话）。

**技术方案**：

${feats.map(function (f, i) { return `${i + 1}. ${f}`; }).join('\n') || '【待补充】'}

**有益效果**：请引用下列您提供的实验数据，不要编造：

${dataBlock}

### 附图说明

【待补充】建议至少包含：整体流程图、关键参数优化图、效果对比图。

### 具体实施方式

以下为您提供的原始内容，已原样保留：

**【技术方案与想法】**

${idea || '（未提供）'}

**【实验数据】**

${data || '（未提供）'}

## 数据完整性检查

| 检查项 | 状态 | 说明 |
|---|---|---|
| 发明名称 | ${rawTitle ? '已提供' : '待补充'} | ${title} |
| 技术方案 | ${feats.length ? '已提供' : '待补充'} | 抽取 ${feats.length} 条特征 |
| 实验数据 | ${dataLines.length ? '已提供' : '待补充'} | 抽取 ${dataLines.length} 条含数值行 |
| 附图 | 待补充 | 需绘制并编号 |
| 申请人/发明人 | 待补充 | 需确认权属 |
| 对比文件 | 待补充 | 由检索结果提供 |

---

**您输入的内容摘要**：

${src.slice(0, 600)}
`;
  }

  if (kind === 'oa') {
    const oaText = String(sec['审查意见通知书'] || src).trim();
    const claims = String(sec['本申请权利要求/技术方案'] || '').trim();
    const items = detectOAItems(oaText);
    const rows = items.map(function (it, i) {
      return `| ${i + 1} | ${it.type} | ${it.law} | ${it.re ? '文本匹配' : '人工核对'} | 【待判断】 | 争辩/修改（待定） |`;
    }).join('\n');
    const detail = items.map(function (it, i) {
      if (/创造性|新颖性/.test(it.type)) {
        return `### 意见${i + 1}：${it.type}（${it.law}）

三步法核查清单：

1. **最接近现有技术**：【待填写：对比文件编号及公开内容】
2. **区别技术特征**：【待填写：本申请权利要求 vs 对比文件的差异】
3. **实际解决的技术问题**：【待填写：基于区别特征能达到的技术效果】
4. **技术启示**：审查员观点【待摘录通知书原文】；我方反驳要点【待填写】

反驳论据核对（勾选适用项）：

- [ ] 对比文件未公开区别特征
- [ ] 区别特征解决的问题不同
- [ ] 不存在结合启示
- [ ] 结合后不能实现本申请技术效果
- [ ] 存在技术偏见或相反教导
`;
      }
      return `### 意见${i + 1}：${it.type}（${it.law}）

- 审查员观点：【待摘录通知书原文】
- 涉及权利要求：【待填写，如权利要求1–3】
- 成立性分析：【待填写，结合本申请权利要求与说明书原文】
- 应对方式：【待定：修改或争辩】
`;
    }).join('\n');
    return head + `# 审查意见分析与答复策略（规则引擎生成）

## 一、意见类型识别

| 序号 | 意见类型 | 依据条款 | 识别依据 | 成立性判断 | 应对策略 |
|---|---|---|---|---|---|
${rows}

> 识别基于关键词规则，法律依据请对照通知书原文与现行法条核对；本工具不替代代理人判断。

## 二、逐条分析框架

${detail}

## 三、意见陈述书框架

尊敬的审查员：

针对上述 ${items.length} 项审查意见，申请人陈述如下：

1. 关于【意见类型】：申请人认为【待填写核心论点】。理由如下：【待填写】。
2. 修改说明：【待填写修改内容及不超范围依据】。
3. 综上，修改后的权利要求具备【新颖性/创造性】，恳请审查员予以认可。

申请人：【待填写】　日期：【待填写】

## 四、权利要求修改建议

| 序号 | 修改前 | 修改后 | 依据（原始记载位置） | 是否超范围 |
|---|---|---|---|---|
| 1 | 【待填写】 | 【待填写】 | 【待填写：说明书第X段】 | 【待核对】 |

## 五、您提供的原始材料

**【审查意见通知书】**

${oaText.slice(0, 1200)}

**【本申请权利要求/技术方案】**

${claims.slice(0, 800) || '（未提供）'}
`;
  }

  if (kind === 'brief') {
    const focusRaw = fieldValue(src, '关注方向').replace(/（未指定[^）]*）/, '').trim();
    const focus = focusRaw || '（未指定，按领域默认策略）';
    const rangeRaw = fieldValue(src, '时间范围') || '近 7 天';
    const kindRaw = fieldValue(src, '简报类型') || '完整简报';
    return head + `# ${d.label} 每周情报简报 — 工作底稿

> 本底稿含**可执行检索清单**与填写要求，不含任何编造的专利号、公司名或金额。
> 平台"历史归档简报"中已有真实检索生成的简报（如 2026-12-02），可对照参考。

## 一、本周概览

- 报告周期：${rangeRaw}
- 简报类型：${kindRaw}
- 关注方向：${focus}
- 领域特点：${traits}
- ${densityNote}
- 市场关注：${market || '（领域配置未提供）'}

## 二、本周检索任务清单（按此执行）

| 序号 | 数据源/动作 | 检索式或检索词 | 命中 | 需核实字段 |
|---|---|---|---|---|
| 1 | CNIPA 中文检索 | ${zhClause} | 【待检索】 | 专利号、申请人、公开日 |
| 2 | Google Patents 英文检索 | ${enClause} | 【待检索】 | 专利号、申请人、公开日 |
| 3 | IPC/CPC 分类号 | ${ipcClause} | 【待检索】 | 分类号准确性 |
| 4 | 企业公告/官网 | ${focus} | 【待检索】 | 事件时间、信息来源 |
| 5 | 临床注册/监管动态 | ${d.density === 'low' ? '必查（低密度领域主线）' : '按需'} | 【待检索】 | 登记号、批准日期 |

建议数据源：${sourceLines.join('、') || '（领域配置未提供）'}

## 三、重点专利动态

| 专利号/申请号 | 申请人 | 技术主题 | 公开日 | 技术要点 | 关注理由 |
|---|---|---|---|---|---|
| 【待检索】 | 【待检索】 | ${focus} | 【待检索】 | 【待检索】 | 【待分析】 |

## 四、市场与竞品动态

| 主体 | 事件类型 | 时间 | 信息来源 | 要点 | 影响 |
|---|---|---|---|---|---|
| 【待检索】 | 产品/融资/合作/注册/政策 | 【待检索】 | 【待检索】 | 【待检索】 | 【待分析】 |

## 五、临床与监管动态

${d.density === 'low'
    ? '（低密度领域必填）需检索：临床里程碑（首例/长期随访）、监管批准、指南更新。如本周未检出，写明"未检出，不排除漏检"。'
    : '（按需）如本周无重大监管动态，写明"未检出"。'}

## 六、趋势观察

1. 专利布局趋势：【待检索后填写】
2. 市场与技术交叉趋势：【待检索后填写】

## 七、创新点与布局建议

1. 可布局方向：${innovation}
2. 规避设计提示：【待分析】

---

**规则说明**：所有【待检索】/【待分析】字段必须由真实检索或人工判断填入；请勿将其当作已核实信息。

**您输入的内容摘要**：

${src.slice(0, 500)}
`;
  }

  return head + '（暂无该类型的规则模板）';
}
/* ---------- 可编辑 SVG 附图生成 ---------- */
// 纯 rect/text/path 拼接，不用 foreignObject，保证 Inkscape / Illustrator / Visio 可直接打开编辑，
// 也能插入 Word / PPT 后取消组合逐个挪动。
const FIG_FONT = "-apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif";

function figWrapText(s, perLine, maxLines) {
  const t = String(s || '').trim();
  const out = [];
  for (let i = 0; i < t.length && out.length < maxLines; i += perLine) {
    out.push(t.slice(i, i + perLine));
  }
  if (t.length > perLine * maxLines) out[maxLines - 1] = out[maxLines - 1].slice(0, perLine - 1) + '…';
  return out;
}

function figTextLines(lines, cx, cy, fs, fill, bold) {
  const lh = fs * 1.35;
  const start = cy - (lines.length - 1) * lh / 2;
  return lines.map((l, i) =>
    '<text x="' + cx + '" y="' + (start + i * lh) + '" font-family="' + FIG_FONT + '" font-size="' + fs +
    '" fill="' + fill + '" text-anchor="middle" dominant-baseline="middle"' +
    (bold ? ' font-weight="600"' : '') + '>' + esc(l) + '</text>').join('');
}

function buildFlowSVG(items, title) {
  const W = 640, boxW = 440, boxH = 56, gap = 30, padTop = 54, padBottom = 30;
  const H = padTop + items.length * boxH + (items.length - 1) * gap + padBottom;
  const cx = W / 2, x = (W - boxW) / 2;
  let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">';
  s += '<rect width="' + W + '" height="' + H + '" fill="#ffffff"/>';
  if (title) s += figTextLines([title], cx, 26, 15, '#1a1d21', true);
  items.forEach((it, i) => {
    const y = padTop + i * (boxH + gap);
    const first = i === 0, last = i === items.length - 1;
    const fill = first ? '#e9f2fb' : (last ? '#e8f5ec' : '#ffffff');
    const stroke = first ? '#185fa5' : (last ? '#157a3c' : '#9aa4b2');
    s += '<rect x="' + x + '" y="' + y + '" width="' + boxW + '" height="' + boxH + '" rx="10" ry="10" fill="' + fill +
      '" stroke="' + stroke + '" stroke-width="1.6"/>';
    s += figTextLines(figWrapText(it, 26, 2), cx, y + boxH / 2, 13.5, '#1a1d21', false);
    if (i < items.length - 1) {
      const y1 = y + boxH, y2 = y1 + gap;
      s += '<line x1="' + cx + '" y1="' + y1 + '" x2="' + cx + '" y2="' + (y2 - 8) + '" stroke="#6b7280" stroke-width="1.6"/>';
      s += '<path d="M' + cx + ' ' + y2 + ' L' + (cx - 5) + ' ' + (y2 - 9) + ' L' + (cx + 5) + ' ' + (y2 - 9) + ' Z" fill="#6b7280"/>';
    }
  });
  return s + '</svg>';
}

function buildBlockSVG(items, title) {
  const cols = Math.min(3, items.length);
  const boxW = 180, boxH = 76, gx = 26, gy = 30, padTop = 54, padSide = 28;
  const rows = Math.ceil(items.length / cols);
  const W = padSide * 2 + cols * boxW + (cols - 1) * gx;
  const H = padTop + rows * boxH + (rows - 1) * gy + 24;
  let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">';
  s += '<rect width="' + W + '" height="' + H + '" fill="#ffffff"/>';
  if (title) s += figTextLines([title], W / 2, 26, 15, '#1a1d21', true);
  const pos = [];
  items.forEach((it, i) => {
    const r = Math.floor(i / cols), c = i % cols;
    const x = padSide + c * (boxW + gx);
    const y = padTop + r * (boxH + gy);
    pos.push({ x, y });
    s += '<rect x="' + x + '" y="' + y + '" width="' + boxW + '" height="' + boxH + '" rx="10" ry="10" fill="#f7f9fc" stroke="#9aa4b2" stroke-width="1.6"/>';
    s += figTextLines(figWrapText(it, 11, 3), x + boxW / 2, y + boxH / 2, 12.5, '#1a1d21', false);
  });
  // 顺序连线：同行向右，换行则折回
  for (let i = 0; i < pos.length - 1; i++) {
    const a = pos[i], b = pos[i + 1];
    if (a.y === b.y) {
      const y = a.y + boxH / 2;
      s += '<line x1="' + (a.x + boxW) + '" y1="' + y + '" x2="' + (b.x - 8) + '" y2="' + y + '" stroke="#6b7280" stroke-width="1.4"/>';
      s += '<path d="M' + b.x + ' ' + y + ' L' + (b.x - 9) + ' ' + (y - 4.5) + ' L' + (b.x - 9) + ' ' + (y + 4.5) + ' Z" fill="#6b7280"/>';
    } else {
      const cxA = a.x + boxW / 2, cxB = b.x + boxW / 2;
      const yA = a.y + boxH, yB = b.y;
      const midY = (yA + yB) / 2;
      s += '<path d="M' + cxA + ' ' + yA + ' L' + cxA + ' ' + midY + ' L' + cxB + ' ' + midY + ' L' + cxB + ' ' + (yB - 8) +
        '" fill="none" stroke="#6b7280" stroke-width="1.4"/>';
      s += '<path d="M' + cxB + ' ' + yB + ' L' + (cxB - 4.5) + ' ' + (yB - 9) + ' L' + (cxB + 4.5) + ' ' + (yB - 9) + ' Z" fill="#6b7280"/>';
    }
  }
  return s + '</svg>';
}

/** 解析模型输出的【附图数据】块 */
function parseFigureData(text) {
  const m = /【附图数据】([\s\S]*?)(?=\n【|\n#|$)/.exec(text);
  if (!m) return [];
  const figs = [];
  m[1].split('\n').forEach(line => {
    const t = line.trim().replace(/^[-*]\s*/, '');
    const mm = /^(图\s*\d+)\s*[:：]\s*([^|]+)\|(.+)$/.exec(t);
    if (!mm) return;
    const kind = mm[2].trim();
    const items = mm[3].split('|').map(x => x.trim()).filter(Boolean);
    if (!items.length) return;
    figs.push({ name: mm[1].replace(/\s+/g, ''), kind, items });
  });
  return figs;
}

function renderFigures(figs) {
  if (!figs.length) return '';
  return '<div class="fig-section"><div class="fs-head">附图（可编辑 SVG）' +
    '<span class="fs-hint">下载后可用 Inkscape / Illustrator / Visio 打开修改，也可插入 Word、PPT</span></div>' +
    figs.map((f, i) => {
      const isFlow = /流程|步骤|方法/.test(f.kind);
      const svg = isFlow ? buildFlowSVG(f.items, f.name + '  ' + f.kind)
                         : buildBlockSVG(f.items, f.name + '  ' + f.kind);
      return '<div class="fig-wrap" data-name="' + esc(f.name) + '">' +
        '<div class="fig-toolbar"><span class="fig-label">' + esc(f.name) + ' · ' + esc(f.kind) + '</span>' +
        '<button class="btn sm ghost" onclick="downloadSVG(this)">下载 SVG</button>' +
        '<button class="btn sm ghost" onclick="copySVG(this)">复制代码</button></div>' +
        '<div class="fig-canvas">' + svg + '</div></div>';
    }).join('') + '</div>';
}

function downloadSVG(btn) {
  const wrap = btn.closest('.fig-wrap');
  const svg = wrap.querySelector('svg').outerHTML;
  const blob = new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + svg], { type: 'image/svg+xml;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (wrap.dataset.name || '附图') + '.svg';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('已下载 SVG，可直接编辑');
}

function copySVG(btn) {
  const wrap = btn.closest('.fig-wrap');
  const svg = wrap.querySelector('svg').outerHTML;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(svg).then(() => toast('SVG 代码已复制')).catch(() => toast('复制失败，请用下载'));
  } else {
    toast('请使用「下载 SVG」');
  }
}

/** 模型有时会把示例里的"步骤一/模块一"原样抄回来，这类附图没有信息量，直接丢弃 */
const FIG_PLACEHOLDER = /^(步骤|模块|环节|step|module)\s*[一二三四五六七八九十\d]*$/i;

function figsUseful(figs) {
  return figs.map(f => {
    const real = f.items.filter(it => !FIG_PLACEHOLDER.test(String(it).trim()));
    if (real.length < 2 || real.length < Math.ceil(f.items.length / 2)) return null;
    return Object.assign({}, f, { items: real });
  }).filter(Boolean);
}

/** 正文没带附图数据时的兜底：让模型只输出附图结构，速度很快 */
async function genFigure(btn) {
  const text = window._lastDraftText || '';
  if (!text) { toast('没有可用的专利内容'); return; }
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> 生成中…';
  try {
    const sys = '你是专利绘图数据生成器。只输出下面格式，不要解释文字、不要代码块：\n' +
      '【附图数据】\n' +
      '图1: 流程图 | 试剂制备 | 样本孵育 | 磁分离清洗 | 信号检测 | 结果计算\n' +
      '图2: 框图 | 试剂模块 | 反应模块 | 磁分离模块 | 检测模块\n' +
      '要求：必须从用户给的方法里提取真实步骤名和模块名，禁止写"步骤一""模块一"这类占位；' +
      '每条不超过 18 字；图1 取 5-8 条，图2 取 4-6 条；用竖线分隔。';
    const res = await fetch(CFG.apiBase, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'figure', domain: currentDomain, system: sys,
        prompt: '根据以下专利内容提炼方法流程图与装置结构框图：\n' + text.slice(0, 2500)
      })
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    const figs = figsUseful(parseFigureData(data.text || ''));
    if (!figs.length) throw new Error('模型只返回了占位步骤名，请再试一次');
    const box = document.getElementById('figFallback');
    if (box) box.outerHTML = renderFigures(figs);
    toast('附图已生成，可下载 SVG 编辑');
  } catch (e) {
    toast('生成失败：' + e.message);
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

/* ---------- 静态部署（分享版）：无后端时的本地检索 ---------- */
// GitHub Pages 上没有 Node 代理，但真实专利情报库可以随前端一起托管。
// 这样分享出去的链接打开就能检索真实专利、看卡片、跳转核验，而不是只显示"未连接"。
let LOCAL_SEED = null;

async function loadLocalSeed() {
  if (LOCAL_SEED) return LOCAL_SEED;
  try {
    const res = await fetch('intelligence-seed.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    LOCAL_SEED = await res.json();
    return LOCAL_SEED;
  } catch (e) { return null; }
}

/* ---------- 外部检索平台 ----------
   上海市知识产权信息服务平台（专利检索分析系统，上海市知识产权局）
   Vue hash 路由，检索结果存 localStorage，无法外部深链到结果页，但支持预填：
     #/form-search?ALL=<关键词>            表格检索（全部字段，单框）
     #/high-search?expr=<检索式>           高级检索（支持字段限定，可一次填号+名称）
   该站字段代码（取自其高级检索页 char_list）：
     AN 申请号 / PNM 公开号 / TI 专利名称 / AB 摘要 / PA 申请人 / IN 发明人
     PIC 主分类号 / SIC 分类号 / LS 法律状态 / TA 名称+摘要 / ALL 关键词
   打开后检索框已填好，点一次「检索」即出结果。                                 */
const SIPA_BASE = 'https://xxfw.sipa.sh.gov.cn/search/#/';

// 检索式里不能出现未配对的括号/引号，否则平台解析报错。
// 中文名称里的成对全角括号（如「浦岚（杭州）」）予以保留，不成对才清掉。
function sipaClean(s) {
  let t = String(s || '')
    .replace(/["“”'']/g, ' ')
    .replace(/[()]/g, ' ');
  const open = (t.match(/（/g) || []).length;
  const close = (t.match(/）/g) || []).length;
  if (open !== close) t = t.replace(/[（）]/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function sipaUrl(keyword) {
  const q = sipaClean(keyword);
  if (!q) return SIPA_BASE + 'home';
  return SIPA_BASE + 'form-search?ALL=' + encodeURIComponent(q);
}

/* 把「公开号 + 申请号 + 名称 + 申请人」拼成该平台的高级检索式，一次填好。
   各条件用 OR 连接：名称在平台侧可能有全半角/标点差异，AND 容易 0 结果，
   OR 则保证「按号必中」。申请号只对 CN 专利有意义，外国申请号不塞进去。 */
function sipaPatentExpr(number, title, assignee, appNo) {
  const num = String(number || '').trim();
  const an = String(appNo || '').trim().replace(/^CN/i, '');
  const isCN = /^CN\d/i.test(num) || /^\d{8,}\./.test(an);
  const clauses = [];
  if (/^[A-Z]{2}\d/.test(num)) clauses.push('PNM=(' + num + ')');       // 公开号/授权公告号
  else if (num) clauses.push('ALL=(' + num + ')');
  if (an && isCN) clauses.push('AN=(' + an + ')');                      // 申请号
  const t = sipaClean(title);
  if (t) clauses.push('TI=(' + t + ')');
  const pa = sipaClean(assignee && !/未披露/.test(assignee) ? assignee : '');
  if (pa) clauses.push('PA=(' + pa + ')');
  return clauses.join(' OR ');
}

function sipaPatentUrl(number, title, assignee, appNo) {
  const expr = sipaPatentExpr(number, title, assignee, appNo);
  if (!expr) return SIPA_BASE + 'home';
  return SIPA_BASE + 'high-search?expr=' + encodeURIComponent(expr);
}

/* 万方深链：
   其站内规范地址是「申请号」形式 d.wanfangdata.com.cn/patent/CN<申请号>，
   而 d.wanfangdata.com.cn/patent/<公开号> 打不开具体文献（SPA 落到首页）。
   所以有申请号时一律走申请号，没有才退回公开号。                          */
function wanfangUrl(number, appNoIn) {
  const n = String(number || '').trim();
  const zl = /^ZL(\d[\d.]*)$/i.exec(n);
  const appNo = String(appNoIn || (zl ? zl[1] : '')).replace(/^CN/i, '').trim();
  if (appNo && /^\d{8,}\./.test(appNo)) return 'https://d.wanfangdata.com.cn/patent/CN' + appNo;
  return 'https://d.wanfangdata.com.cn/patent/' + encodeURIComponent(n);
}

function localPatentLinks(number, title, assignee, appNoIn) {
  const n = String(number || '').trim();
  const zl = /^ZL(\d[\d.]*)$/i.exec(n);
  const appNo = String(appNoIn || (zl ? zl[1] : '')).replace(/^CN/i, '').trim();
  const isPub = /^[A-Z]{2}\d/.test(n) && !zl;   // 公开号/授权公告号（CN…A / CN…B / US… / NZ…）
  const isCN = /^CN\d/i.test(n);
  const key = isPub ? n : (appNo ? 'CN' + appNo : n);
  const links = [];

  // ① 上海平台：政府公益平台，免订阅、国内直连，作为主入口。
  //    高级检索把「公开号 / 申请号 / 名称 / 申请人」一次填好，点「检索」即出结果。
  links.push({
    label: '上海平台',
    url: sipaPatentUrl(isPub ? n : (appNo ? 'CN' + appNo : n), title, assignee, appNo),
    primary: true,
    tip: '打开后检索式已填好（号+申请号+名称），点「检索」即可'
  });
  // ② 简单检索兜底：只填一个号，不怕检索式被平台改写
  links.push({ label: '简单检索', url: sipaUrl(key), tip: '只按号码查，最稳妥' });
  // ③ Eureka（PatSnap）：题录页可直接打开，中英文题名+摘要+申请人齐全（NZ、JP 无收录）
  if (isPub && !/^JP/i.test(n)) {
    links.push({
      label: 'Eureka',
      url: 'https://eureka.patsnap.com/patent/' + encodeURIComponent(n),
      tip: '题录+摘要页，可直接打开核对'
    });
  }
  // ④ 万方：仅中国专利，且必须有申请号才直达文献页（无申请号会落到首页，索性不给）
  if (isCN && /^\d{8,}\./.test(appNo)) links.push({ label: '万方', url: wanfangUrl(n, appNo), tip: '按申请号直达文献页' });
  // ⑤ 企查查 / Bing 兜底
  links.push({ label: '企查查', url: 'https://www.qcc.com/web/search?key=' + encodeURIComponent(key) });
  links.push({ label: 'Bing', url: 'https://www.bing.com/search?q=' + encodeURIComponent(key) + '+%E4%B8%93%E5%88%A9' });
  // ⑥ Google Patents 只给非中国专利（国内网络访问 Google 常失败）
  if (isPub && !isCN) {
    links.push({ label: 'Google', url: 'https://patents.google.com/patent/' + encodeURIComponent(n) + '/en' });
  }
  return links;
}

function cnBigrams(s) {
  const t = String(s || '').toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]/g, '');
  const out = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
}

/** 查询同义词扩展（与 server/patent-search.js 的 expandQuery 保持一致） */
const QUERY_ALIASES = [
  [/\btdm\b|治疗药物监测|药物浓度监测|血药浓度监测/i, '血药浓度 治疗药物监测'],
  [/lc[-\s]?ms\/?ms?|液质联用|液相色谱质谱|串联质谱/i, '质谱 LC-MS'],
  [/\bpcr\b|qpcr|聚合酶链|等温扩增/i, '核酸扩增 PCR'],
  [/\belisa\b|酶联免疫/i, '免疫 抗原 抗体'],
  [/\bpoct\b|即时检测|床旁检测/i, 'POCT 免疫层析 快速检测'],
  [/异种器官|猪[-—]人|猪到人|异种肾|异种心脏/i, '异种移植']
];
function expandQuery(q) {
  let out = String(q || '');
  for (const [re, add] of QUERY_ALIASES) if (re.test(out)) out += ' ' + add;
  return out;
}

/** 与 server/patent-search.js 的 searchSeed 保持一致的打分规则 */
const MATCH_THRESHOLD = 8;

/**
 * 内置情报库检索（分享版/离线用）。
 * 只返回真正命中的专利（score >= MATCH_THRESHOLD）；命中为 0 就返回空数组，
 * 由 renderRetrieval 显示空状态，绝不用同领域专利凑满 6 条。
 */
/* ============================================================
   分享版（纯静态网页）实时检索：浏览器直连 EPO OPS（可选）
   - 凭证只存用户本机浏览器 localStorage；请求由浏览器直接发往 ops.epo.org，
     静态页面与公开仓库里没有任何密钥。
   - 未配置凭证 / 请求失败时，回退到内置 100 件已核验专利库。
   ============================================================ */
const OPS_KEY_LS = 'patent_platform_ops_key';
const OPS_SECRET_LS = 'patent_platform_ops_secret';
let opsTokCache = { sig: '', token: '', exp: 0 };

function getOpsCreds() {
  try {
    const key = (localStorage.getItem(OPS_KEY_LS) || '').trim();
    const secret = (localStorage.getItem(OPS_SECRET_LS) || '').trim();
    return (key && secret) ? { key: key, secret: secret } : null;
  } catch (e) { return null; }
}
function updateOpsBadge() {
  const badge = document.getElementById('opsStatusBadge');
  if (!badge) return;
  const c = getOpsCreds();
  badge.textContent = c ? '已配置 · 实时联网检索' : '未配置 · 用内置库';
  badge.style.background = c ? 'var(--green-soft)' : 'var(--amber-soft)';
  badge.style.color = c ? 'var(--green)' : 'var(--amber)';
}
async function saveOpsCreds() {
  const key = (document.getElementById('opsKeyInput').value || '').trim();
  const secret = (document.getElementById('opsSecretInput').value || '').trim();
  if (!key || !secret) { toast('请把 Consumer Key 和 Consumer Secret 都填上'); return; }
  localStorage.setItem(OPS_KEY_LS, key);
  localStorage.setItem(OPS_SECRET_LS, secret);
  opsTokCache = { sig: '', token: '', exp: 0 };
  updateOpsBadge();
  toast('已保存到本机浏览器，正在向 EPO OPS 申请令牌测试…');
  try {
    await opsToken({ key: key, secret: secret });
    updateApiStatus();
    toast('EPO OPS 连接成功：分享版现在可以实时联网检索了');
  } catch (e) {
    toast('已保存，但测试未通过：' + e.message);
  }
}
function clearOpsCreds() {
  try {
    localStorage.removeItem(OPS_KEY_LS);
    localStorage.removeItem(OPS_SECRET_LS);
  } catch (e) {}
  opsTokCache = { sig: '', token: '', exp: 0 };
  const k = document.getElementById('opsKeyInput'); if (k) k.value = '';
  const sc = document.getElementById('opsSecretInput'); if (sc) sc.value = '';
  updateOpsBadge();
  updateApiStatus();
  toast('已清除 EPO OPS 凭证（分享版回退到内置专利库检索）');
}

async function opsToken(creds) {
  const c = creds || getOpsCreds();
  if (!c) throw new Error('未配置 EPO OPS Key/Secret');
  if (opsTokCache.sig === c.key && opsTokCache.token && Date.now() < opsTokCache.exp - 60000) return opsTokCache.token;
  const res = await fetch('https://ops.epo.org/3.2/auth/accesstoken', {
    method: 'POST',
    headers: { 'Authorization': 'Basic ' + btoa(c.key + ':' + c.secret), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials'
  });
  if (!res.ok) throw new Error('取 OPS 令牌失败 HTTP ' + res.status + (res.status === 401 ? '（Key/Secret 不对？）' : ''));
  const j = await res.json().catch(() => ({}));
  if (!j.access_token) throw new Error('OPS 未返回 access_token');
  opsTokCache = { sig: c.key, token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 1200) * 1000 };
  return opsTokCache.token;
}

/* 中文 → 英文检索词表（与服务端 patent-search.js 的 OPS_EN_LEXICON 保持一致；OPS 全文索引以英文为主） */
const OPS_EN_LEXICON = [
  ['治疗药物监测', ['therapeutic drug monitoring']],
  ['血药浓度监测', ['therapeutic drug monitoring', 'blood concentration']],
  ['血药浓度', ['blood concentration', 'therapeutic drug monitoring']],
  ['药物浓度', ['drug concentration']],
  ['他克莫司', ['tacrolimus']],
  ['西罗莫司', ['sirolimus', 'rapamycin']],
  ['雷帕霉素', ['rapamycin']],
  ['环孢素', ['cyclosporine']],
  ['茶碱', ['theophylline']],
  ['地高辛', ['digoxin']],
  ['甲氨蝶呤', ['methotrexate']],
  ['万古霉素', ['vancomycin']],
  ['化学发光', ['chemiluminescence']],
  ['电化学发光', ['electrochemiluminescence']],
  ['质谱', ['mass spectrometry']],
  ['液相色谱质谱', ['liquid chromatography mass spectrometry']],
  ['液质联用', ['liquid chromatography mass spectrometry', 'liquid chromatography-tandem mass spectrometry']],
  ['串联质谱', ['liquid chromatography-tandem mass spectrometry']],
  ['液相色谱', ['liquid chromatography']],
  ['微流控', ['microfluidic']],
  ['免疫层析', ['immunochromatographic', 'lateral flow']],
  ['胶体金', ['colloidal gold']],
  ['免疫分析', ['immunoassay']],
  ['核酸扩增', ['nucleic acid amplification']],
  ['生物标志物', ['biomarker']],
  ['样本前处理', ['sample preparation']],
  ['异种移植', ['xenotransplantation']],
  ['基因编辑', ['gene editing']],
  ['芯片', ['chip']],
  ['传感器', ['sensor']],
  ['试剂盒', ['kit']],
  ['测序', ['sequencing']],
  ['荧光', ['fluorescence']],
  ['抗体', ['antibody']],
  ['抗原', ['antigen']]
];
const OPS_ASCII_ALIASES = {
  'tdm': 'therapeutic drug monitoring',
  'lc-ms': 'liquid chromatography mass spectrometry', 'lcms': 'liquid chromatography mass spectrometry',
  'lc-ms/ms': 'liquid chromatography-tandem mass spectrometry',
  'pcr': 'polymerase chain reaction',
  'elisa': 'enzyme-linked immunosorbent assay',
  'poct': 'point-of-care testing'
};

function opsExpandTerms(q) {
  const raw = String(q || '').trim();
  const items = [];
  const push = (idx, t) => {
    t = String(t || '').replace(/"/g, '').trim();
    if (t.length < 2) return;
    if (items.some(x => x.text.toLowerCase() === t.toLowerCase())) return;
    items.push({ idx: idx == null ? raw.length : idx, text: t });
  };
  const hasCJK = s => /[\u4e00-\u9fff]/.test(s);
  const lex = OPS_EN_LEXICON.slice().sort((a, b) => b[0].length - a[0].length);
  let rest = raw;
  const zhHit = new Set();
  for (const pair of lex) {
    const zh = pair[0], ens = pair[1];
    let from = 0, idx;
    while ((idx = rest.indexOf(zh, from)) >= 0) {
      zhHit.add(zh);
      ens.forEach(e => push(idx, e));
      rest = rest.slice(0, idx) + new Array(zh.length + 1).join(' ') + rest.slice(idx + zh.length);
      from = idx + zh.length;
    }
  }
  const toks = raw.replace(/["“”]/g, ' ').split(/[\s,，、;；/()（）]+/).map(x => x.trim()).filter(x => x.length >= 2);
  let cursor = 0;
  for (const t of toks) {
    let idx = raw.indexOf(t, cursor);
    if (idx >= 0) cursor = idx + t.length; else idx = raw.length;
    if (hasCJK(t)) {
      if (!Array.from(zhHit).some(k => t.indexOf(k) >= 0)) push(idx, t);
    } else {
      push(idx, OPS_ASCII_ALIASES[t.toLowerCase()] || t);
    }
  }
  items.sort((a, b) => a.idx - b.idx);
  const terms = [];
  for (const it of items) if (!terms.some(x => x.toLowerCase() === it.text.toLowerCase())) terms.push(it.text);
  if (!terms.length) terms.push(raw);
  return terms.slice(0, 6);
}
function opsCqlSteps(terms) {
  const q = (field, list, op) => {
    const parts = list.map(t => field + '="' + t + '"');
    return parts.length === 1 ? parts[0] : '(' + parts.join(' ' + op + ' ') + ')';
  };
  const steps = [];
  if (terms.length >= 2) {
    steps.push(q('ti', terms, 'and'));
    steps.push(q('ta', terms, 'and'));
    const pairs = [];
    for (let i = 0; i < terms.length && pairs.length < 3; i++) {
      for (let j = i + 1; j < terms.length && pairs.length < 3; j++) pairs.push([terms[i], terms[j]]);
    }
    for (const pr of pairs) steps.push(q('ti', pr, 'and'));
    for (const pr of pairs) steps.push(q('ta', pr, 'and'));
  }
  steps.push(q('ti', terms, 'or'));
  steps.push(q('ta', terms, 'or'));
  return steps;
}
function opsAttr(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return opsAttr(v[0]);
  if (typeof v === 'object') {
    if (typeof v.$ === 'string') return v.$.trim();
    if (v.value != null) return opsAttr(v.value);
  }
  return '';
}
function opsList(v) { return Array.isArray(v) ? v : (v == null ? [] : [v]); }
function opsPickLang(list, prefer) {
  const arr = opsList(list);
  for (const lang of (prefer || ['ol', 'zh', 'cn', 'en'])) {
    const hit = arr.find(x => String(x && (x['@lang'] || '')).toLowerCase() === lang);
    if (hit) return hit;
  }
  return arr[0];
}
function opsRefId(ref) {
  if (!ref) return '';
  for (const d of opsList(ref['document-id'] || ref['ops:document-id'])) {
    if (String(d['@document-id-type'] || '') === 'docdb') {
      const n = opsAttr(d['doc-number'] || d['ops:doc-number']);
      if (n) return opsAttr(d.country || d['ops:country']) + n + opsAttr(d.kind || d['ops:kind']);
    }
  }
  return '';
}
function opsDocId(ref, type, withKind) {
  if (!ref) return '';
  const want = type || 'docdb';
  for (const d of opsList(ref['document-id'] || ref['ops:document-id'])) {
    if (String(d['@document-id-type'] || '') === want) {
      const n = opsAttr(d['doc-number'] || d['ops:doc-number']);
      if (!n) continue;
      if (want !== 'docdb') return n;
      const c = opsAttr(d.country || d['ops:country']);
      const k = withKind === false ? '' : opsAttr(d.kind || d['ops:kind']);
      return c + n + k;
    }
  }
  return '';
}
function parseOpsBiblio(bj, num) {
  const doc = opsList((function find(o, key, depth) {
    if (o == null || depth > 8 || typeof o !== 'object') return undefined;
    if (Object.prototype.hasOwnProperty.call(o, key)) return o[key];
    for (const k of Object.keys(o)) {
      const hit = find(o[k], key, depth + 1);
      if (hit !== undefined) return hit;
    }
    return undefined;
  })(bj, 'exchange-document', 0))[0];
  if (!doc) return null;
  const bd = doc['bibliographic-data'] || doc;
  const tNode = opsPickLang(bd['invention-title'] || doc['invention-title'], ['ol', 'zh', 'cn', 'en']);
  const title = opsAttr(tNode) || '（EPO OPS 命中，题录请点开查看）';
  let snippet = '';
  const aNode = opsPickLang(doc['abstract'], ['ol', 'zh', 'cn', 'en']);
  if (aNode) {
    snippet = opsList(aNode.p != null ? aNode.p : aNode).map(opsAttr).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }
  snippet = snippet.slice(0, 220);
  let pubDate = '';
  const pubRef = bd['publication-reference'];
  for (const d of opsList(pubRef && (pubRef['document-id'] || pubRef['ops:document-id']))) {
    if (String(d['@document-id-type'] || '') === 'docdb') { pubDate = opsAttr(d.date); break; }
  }
  if (/^\d{8}$/.test(pubDate)) pubDate = pubDate.slice(0, 4) + '-' + pubDate.slice(4, 6) + '-' + pubDate.slice(6, 8);
  let appNo = opsDocId(bd['application-reference'], 'docdb', false) || opsDocId(bd['application-reference'], 'original');
  appNo = appNo.replace(/^[A-Za-z]{2}/, '');
  if (!/^\d{8,}\.?[\dX]?$/.test(appNo)) appNo = '';
  let assignee = '';
  const parties = bd.parties || {};
  const applicants = opsList((parties.applicants && parties.applicants.applicant) || bd.applicant);
  const nameOf = a => {
    const an = a && a['applicant-name'];
    if (an) return opsAttr(an.name != null ? an.name : an);
    return opsAttr(a);
  };
  const origApps = applicants.filter(a => String(a['@data-format'] || '') === 'original');
  for (const a of (origApps.length ? origApps : applicants)) {
    const nm = nameOf(a);
    if (nm) { assignee = nm; break; }
  }
  const invs = opsList((parties.inventors && parties.inventors.inventor) || bd.inventor);
  const invName = i => {
    const n = i && i['inventor-name'];
    return n ? opsAttr(n.name != null ? n.name : n) : '';
  };
  const origInvs = invs.filter(i => String(i['@data-format'] || '') === 'original');
  const inventor = (origInvs.length ? origInvs : invs).map(invName).filter(Boolean).slice(0, 3).join('；');
  return { number: num, title: title, snippet: snippet, assignee: assignee || '（题录未披露申请人）', inventor: inventor, filingDate: '', publicationDate: pubDate, appNo: appNo };
}

async function opsProbe(cql, token, limit) {
  const url = 'https://ops.epo.org/3.2/rest-services/published-data/search?q=' + encodeURIComponent(cql) + '&Range=1-' + limit;
  const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token, 'Accept': 'application/json' } });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error('OPS 检索 HTTP ' + res.status);
  const sj = await res.json().catch(() => null);
  if (!sj) return [];
  const refs = opsList(sj['ops:world-patent-data'] && sj['ops:world-patent-data']['ops:biblio-search'] &&
    sj['ops:world-patent-data']['ops:biblio-search']['ops:search-result'] &&
    sj['ops:world-patent-data']['ops:biblio-search']['ops:search-result']['ops:publication-reference']);
  const out = [];
  for (const r of refs) {
    const id = opsRefId(r) || (opsAttr(r['@country']) + opsAttr(r['@doc-number']) + opsAttr(r['@kind']));
    if (id && out.indexOf(id) < 0) out.push(id);
    if (out.length >= limit) break;
  }
  return out;
}

/** 分享版实时检索：走 EPO OPS（浏览器直连），返回与 /api/search 相同结构 */
async function opsSearch(topic, limit) {
  limit = limit || 6;
  const creds = getOpsCreds();
  if (!creds) throw new Error('未配置 EPO OPS 凭证');
  const token = await opsToken(creds);
  const terms = opsExpandTerms(topic);
  const steps = opsCqlSteps(terms);
  const wantAtLeast = Math.min(3, limit);
  let nums = [], cqlUsed = '', lastCql = '';
  for (const cql of steps) {
    lastCql = cql;
    const got = await opsProbe(cql, token, limit);
    if (!got.length) continue;
    if (!nums.length) { nums = got; cqlUsed = cql; }
    if (got.length >= wantAtLeast) { nums = got; cqlUsed = cql; break; }
  }
  if (!nums.length) throw new Error('EPO OPS 无匹配结果（' + lastCql.slice(0, 70) + '）');
  const patents = [];
  const queue = nums.slice();
  const worker = async () => {
    while (queue.length) {
      const num = queue.shift();
      const epodoc = num.replace(/^([A-Z]{2})(\d+)[A-Z]\d?$/, '$1$2');
      try {
        const res = await fetch('https://ops.epo.org/3.2/rest-services/published-data/publication/epodoc/' + encodeURIComponent(epodoc) + '/biblio',
          { headers: { 'Authorization': 'Bearer ' + token, 'Accept': 'application/json' } });
        if (!res.ok) continue;
        const bj = await res.json().catch(() => null);
        if (!bj) continue;
        const p = parseOpsBiblio(bj, num);
        if (!p) continue;
        p.links = localPatentLinks(num, p.title, p.assignee, p.appNo);
        p.source = 'EPO OPS';
        patents.push(p);
      } catch (e) { /* 单件失败忽略 */ }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (!patents.length) throw new Error('OPS 命中 ' + nums.length + ' 条但题录全部获取失败');
  const order = new Map(nums.map((n, i) => [n, i]));
  patents.sort((a, b) => (order.get(a.number) || 0) - (order.get(b.number) || 0));
  return {
    ok: true, query: topic, total: nums.length, patents: patents, matchedCount: patents.length,
    source: 'EPO Open Patent Services（实时 · 浏览器直连）', live: true,
    attempts: [{ name: 'EPO Open Patent Services（实时联网）', ok: true, count: patents.length }],
    opsQuery: cqlUsed, fetchedAt: new Date().toISOString()
  };
}

async function localSearch(query, domainId, limit) {
  const seed = await loadLocalSeed();
  if (!seed) return { ok: false, error: '内置情报库加载失败（可能是本地直接双击打开了 html 文件）' };
  const d = seed.domains[domainId] || seed.domains['ivd-tdm'];
  if (!d || !d.queries) return { ok: false, error: '情报库中没有该领域数据' };

  const ql = expandQuery(String(query || '').trim()).toLowerCase();
  const hitKeys = new Set(ql.length >= 2 ? Object.keys(d.queries).filter(k => {
    const kl = k.toLowerCase();
    return ql.includes(kl) || kl.includes(ql);
  }) : []);

  const seen = new Set();
  const all = [];
  for (const [key, list] of Object.entries(d.queries)) {
    for (const p of list) {
      if (!p || !p.number || seen.has(p.number)) continue;
      seen.add(p.number);
      const text = (p.title + ' ' + (p.snippet || '') + ' ' + (p.assignee || '')).toLowerCase();
      let score = 0;
      if (ql && text.includes(ql)) score += 15;
      let bgHit = 0;
      for (const bg of cnBigrams(ql)) if (bg.length === 2 && text.includes(bg)) bgHit++;
      score += bgHit * 4;
      if (hitKeys.has(key)) score += 8;
      all.push(Object.assign({}, p, { links: localPatentLinks(p.number, p.title, p.assignee, p.appNo), score }));
    }
  }
  if (!all.length) return { ok: false, error: '情报库为空' };

  all.sort((a, b) => b.score - a.score);
  const matched = all.filter(x => x.score >= MATCH_THRESHOLD);
  const picked = matched.slice(0, limit || 6);
  return {
    ok: true,
    query: query,
    total: matched.length,
    patents: picked,
    matchedCount: picked.length,
    libraryTotal: all.length,
    emptyReason: picked.length ? undefined : (ql ? 'library_no_match' : 'no_topic'),
    source: '内置情报库（分享版静态数据 · ' + String(seed.fetchedAt || '').slice(0, 10) + '）',
    fetchedAt: seed.fetchedAt,
    fromSeed: true,
    staticMode: true
  };
}

/* ---------- 检索结果渲染 ---------- */
function renderPatentCards(ret) {
  return '<div class="patent-grid">' + ret.patents.map((p, i) => {
    const num = String(p.number || '');
    const links = (p.links && p.links.length) ? p.links : (p.url ? [{ label: '查看', url: p.url }] : []);
    const main = links.find(l => l.primary) || links[0];
    const others = links.filter(l => l !== main);
    const dates = [p.filingDate ? '申请 ' + p.filingDate : '', p.publicationDate ? '公开 ' + p.publicationDate : '']
      .filter(Boolean).join(' · ');
    const assignee = p.assignee && p.assignee !== '（公开页未披露）' ? p.assignee : '';
    const metaLine = [assignee, p.appNo ? '申请号 ' + p.appNo : '', dates].filter(Boolean).join(' · ');
    const unverified = p.verified === false;

    return '<div class="patent-card">' +
      '<div class="pc-top">' +
        '<span class="pc-idx">' + (i + 1) + '</span>' +
        (main ? '<a class="pc-num" href="' + esc(main.url) + '" target="_blank" rel="noopener" title="在' + esc(main.label) + '查看">' + esc(num) + ' ↗</a>'
              : '<span class="pc-num">' + esc(num) + '</span>') +
        (typeof p.score === 'number' && p.score > 0
          ? '<span class="pc-tag" style="background:var(--surface-soft);color:var(--ink-3);margin-left:0" title="与本次检索词的匹配度分数">匹配度 ' + esc(String(p.score)) + '</span>' : '') +
        (unverified
          ? '<span class="pc-tag" style="background:var(--amber-soft);color:var(--amber)" title="' +
            esc(p.verifiedNote || '号码与题录来自公开网页，未做二次核验') + '">待核验</span>'
          : (p.verified
              ? '<span class="pc-tag" style="background:var(--green-soft);color:var(--green)" title="' +
                esc(p.verifiedNote || '号码、题录已核验') + '">已核验</span>'
              : '')) +
      '</div>' +
      '<div class="pc-title">' + esc(p.title) + '</div>' +
      (metaLine ? '<div class="pc-meta">' + esc(metaLine) + '</div>' : '') +
      (p.snippet ? '<div class="pc-snippet">' + esc(p.snippet) + '</div>' : '') +
      '<div class="pc-links">' +
        links.map(l => '<a href="' + esc(l.url) + '" target="_blank" rel="noopener" class="pc-link' +
          (l === main ? ' main' : '') + '"' +
          (l.tip ? ' title="' + esc(l.tip) + '"' : '') + '>' + esc(l.label) + '</a>').join('') +
      '</div>' +
    '</div>';
  }).join('') + '</div>';
}

/** 本次检索过程：每个源的成败与原因 */
function renderAttempts(attempts, open) {
  if (!Array.isArray(attempts) || !attempts.length) return '';
  const rows = attempts.map(x =>
    '<li class="' + (x.ok ? 'att-ok' : 'att-fail') + '">' + (x.ok ? '✓ ' : '✗ ') + esc(x.name) +
    (x.ok ? '：' + (x.count || 0) + ' 件' : '：' + esc(x.error || '不可用')) + '</li>').join('');
  return '<details class="warn-box"' + (open ? ' open' : '') + '><summary>本次检索了哪些数据源（' + attempts.length + ' 个）</summary><div>' +
    '<ul class="attempt-list">' + rows + '</ul>' +
    '<div style="margin-top:8px;color:var(--ink-3)">说明：Google Patents / Espacenet / PATENTSCOPE / 上海平台这些免费源，服务器直连会被反爬拦截（503 / 202 / 验证码）' +
    '或需要加密会话，因此无法由后台直接调用（上海平台的查询接口是加密的，且结果存在浏览器本地，只能跳转过去查）。' +
    '要让检索真正联网，可在 <code>server/config.json</code> 的 <code>searchProviders</code> 填入免费密钥（EPO OPS）或公司专利库接口，' +
    '配置后上方就会显示“自定义检索接口 / EPO OPS”的结果，详见 <code>数据源与接入说明.md</code>。</div></div></details>';
}

/** 空结果时给出可直接打开的外部检索入口 */
function externalSearchLinks(q) {
  const e = encodeURIComponent(q || '');
  const links = [];
  if (q) links.push(['上海市专利平台（检索式已填好）', sipaUrl(q), true]);
  links.push(['Espacenet（全球，免费）', 'https://worldwide.espacenet.com/patent/search?q=' + e]);
  links.push(['Google Patents（免费）', 'https://patents.google.com/?q=' + e]);
  links.push(['WIPO PATENTSCOPE（全球，免费）', 'https://patentscope.wipo.int/search/zh/search.jsf']);
  if (q) links.push(['万方专利（国内直连）', 'https://s.wanfangdata.com.cn/patent?q=' + e]);
  return '<div class="ext-links"><span>直接去这些平台检索：</span>' +
    links.map(l => '<a href="' + esc(l[1]) + '" target="_blank" rel="noopener"' + (l[2] ? ' class="main"' : '') + '>' + esc(l[0]) + ' ↗</a>').join('') +
    '</div>';
}

function renderRetrieval(ret) {
  if (!ret) return '';
  const q = String(ret.query || '').trim();
  const qShort = q.length > 14 ? q.slice(0, 14) + '…' : q;
  const sipaBtn = (label, mt) => q
    ? '<a class="btn sm ghost" style="margin-left:auto' + (mt ? ';' + mt : '') + '" target="_blank" rel="noopener" href="' +
      esc(sipaUrl(q)) + '">' + esc(label) + '</a>'
    : '';

  // ① 检索失败：明确是"没检索成功"，不是"没有专利"
  if (!ret.ok) {
    return '<div class="notice" style="margin-bottom:16px;border-color:var(--red)"><span class="ni" style="background:var(--red-soft);color:var(--red)">!</span><div>' +
      '<b>检索失败，本次没有取到任何专利数据</b><br>' + esc(ret.error || '检索源暂时不可用') +
      '<br><span style="color:var(--ink-3)">这不代表该主题没有专利，只代表这次检索没跑通。可稍后重试，或直接到上海市专利平台检索。' +
      '下面若出现分析正文，仅基于领域知识，不是本次检索的真实结果。</span>' +
      (q ? '<div style="margin-top:8px"><a class="btn sm ghost" target="_blank" rel="noopener" href="' + esc(sipaUrl(q)) +
        '">到上海市专利平台检索「' + esc(qShort) + '」→</a></div>' : '') +
      '</div></div>';
  }

  const list = Array.isArray(ret.patents) ? ret.patents : [];
  const srcName = ret.live ? (ret.source || '实时联网检索')
    : (ret.fromSeed ? '内置已核验专利库' : (ret.source || '检索源'));

  // ② 空状态：命中 0 件就只显示 0 件，不用同领域专利顶替
  if (!list.length) {
    const noTopic = ret.emptyReason === 'no_topic' || ret.emptyReason === 'empty_query';
    const libTxt = (ret.fromSeed && ret.libraryTotal) ? '（库内共 ' + ret.libraryTotal + ' 件已核验专利）' : '';
    return '<div class="retrieval-bar empty"><span class="rb-dot"></span><b>检索完成</b>' +
        '<span class="rb-sep">·</span>0 件<span class="rb-sep">·</span>无匹配结果</div>' +
      '<div class="patent-section"><div class="ps-head">检索到的真实专利' +
        sipaBtn('到上海市专利平台检索「' + (qShort || '本主题') + '」→') + '</div>' +
      '<div class="empty-state no-hit"><span class="em">⌕</span>' +
        '<b style="color:var(--ink);font-weight:650">' +
          (noTopic ? '本次输入里没有可用的检索主题' : '未找到与「' + esc(qShort) + '」匹配的专利') +
        '</b>' +
        '<div style="margin-top:10px;line-height:1.8">' +
          (noTopic
            ? '只填写了简报类型/时间范围等内容，没有填具体主题或关注方向，因此没有执行专利检索。<br>填写具体主题（例如「他克莫司血药浓度检测」）后再试。'
            : '检索源：' + esc(srcName) + esc(libTxt) + '。<br>系统不会拿其它专利凑条数：命中 0 件就显示 0 件。' +
              '<br>建议换一个关键词再试（如「他克莫司」「免疫抑制剂」「化学发光」「质谱」「微流控」「异种移植」「基因编辑猪」），' +
              '或点上方按钮到上海市专利平台用检索式检索。') + externalSearchLinks(q) +
        '</div>' +
      '</div></div>' +
      (ret.warning ? '<details class="warn-box"><summary>检索说明</summary><div>' + esc(ret.warning) + '</div></details>' : '') +
      renderAttempts(ret.attempts, true);
  }

  // ③ 有结果
  let tag, tone;
  if (ret.live) { tag = '实时联网检索 · ' + (ret.source || ''); tone = 'ok'; }
  else if (ret.fromSeed) { tag = '内置已核验专利库 · 数据日期 ' + String(ret.fetchedAt || '').slice(0, 10); tone = 'seed'; }
  else { tag = '联网检索缓存 · ' + (ret.source || ''); tone = 'ok'; }

  const matched = typeof ret.matchedCount === 'number' ? ret.matchedCount : list.length;
  const relTxt = matched >= list.length
    ? '全部与检索主题直接匹配'
    : matched + ' 件直接匹配 · ' + (list.length - matched) + ' 件同领域参考';

  let html = '<div class="retrieval-bar ' + tone + '">' +
    '<span class="rb-dot"></span><b>' + esc(tag) + '</b>' +
    '<span class="rb-sep">·</span>' + list.length + ' 件' +
    '<span class="rb-sep">·</span>' + esc(relTxt) + '</div>';

  html += '<div class="patent-section">' +
    '<div class="ps-head">检索到的真实专利' +
      '<span class="ps-hint">每件均按本次检索词动态匹配（匹配度可见卡片右上角）；「已核验」表示号码/申请号/官方题名/申请人/公开日已逐条联网核实，悬停可看核验依据。「上海平台」是政府公益检索入口，检索式已自动填好；「Eureka」「万方」为可直接打开的题录页</span>' +
      sipaBtn('在上海市专利平台检索「' + qShort + '」→') +
    '</div>' +
    renderPatentCards(ret) + '</div>';

  if (ret.warning) {
    html += '<details class="warn-box"><summary>检索说明</summary><div>' + esc(ret.warning) + '</div></details>';
  }
  html += renderAttempts(ret.attempts, false);
  return html;
}

/* ---------- AI 调用：优先流式，逐字显示 ---------- */
async function callAI(kind, userContent, btnId, resultId, metaId, boxId) {
  const btn = document.getElementById(btnId);
  const result = document.getElementById(resultId);
  const meta = document.getElementById(metaId);
  const box = document.getElementById(boxId || (resultId + 'Box'));
  const original = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> ' + ({ search: '检索中…', draft: '撰写中…', oa: '分析中…', brief: '生成中…' }[kind] || '生成中…');
  const loadHint = {
    search: '正在解析检索主题并检索真实专利（实时源不可用时改用内置已核验专利库，无匹配会如实显示 0 件）…',
    draft: '正在检索相关真实专利并撰写初稿（通常 20-60 秒）…',
    oa: '正在分析审查意见并起草答复…',
    brief: '正在检索领域动态并生成简报…'
  }[kind] || '正在处理…';
  result.innerHTML = '<div class="skeleton"><div class="loading" style="margin-bottom:14px"><span class="spin"></span>' + esc(loadHint) + '</div>' +
    '<div class="sk-line w60"></div><div class="sk-line w90"></div><div class="sk-line w75"></div></div>';
  meta.textContent = kind === 'search' ? '正在检索…' : '准备中…';
  if (box && box.scrollIntoView) setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);

  const { sys, user } = buildPrompt(kind, userContent);

  // 本机页面：代理可能刚重启，页面若停在离线状态，先静默复检一次再决定走在线还是离线分支
  if (isLocalHost() && (!aiOnline || !CFG.apiBase) && CFG.apiBase) {
    try { await detectAI(true); } catch (e) {}
  }

  if (!aiOnline || !CFG.apiBase) {
    // 分享版（静态网页）/代理未启动：结构类任务给规则引擎框架；检索类先走 EPO OPS 实时（若配了凭证），再退内置情报库
    if (kind === 'search' || kind === 'brief') {
      let ret = null;
      const topicTry = realTopic(userContent);
      const opsAttempts = [];
      let opsTried = false;
      let opsErr = '';
      if (kind === 'search' && getOpsCreds() && topicTry) {
        opsTried = true;
        try {
          ret = await opsSearch(topicTry, 6);
          opsAttempts.push({ name: 'EPO Open Patent Services（实时联网）', ok: true, count: (ret.patents || []).length });
        } catch (e) {
          opsErr = (e && e.message) || 'OPS 请求失败';
          opsAttempts.push({ name: 'EPO Open Patent Services（实时联网）', ok: false, error: opsErr });
          ret = null;
        }
      }
      if (!ret || !(ret.patents || []).length) {
        let loc = null;
        try { loc = await localSearch(topicTry, currentDomain, 6); } catch (e) { loc = null; }
        if (loc && loc.ok && (loc.patents || []).length) {
          if (opsTried) {
            opsAttempts.push({ name: '内置已核验专利库', ok: true, count: loc.patents.length });
            loc.attempts = opsAttempts;
            loc.warning = 'EPO OPS 本次未返回结果' + (opsErr ? '（' + opsErr + '）' : '') + '，已改用内置已核验专利库匹配。';
          }
          ret = loc;
        } else if (ret) {
          // OPS 有响应但 0 条 + 内置库也没命中：如实显示 0 件
          if (loc && loc.ok) opsAttempts.push({ name: '内置已核验专利库', ok: true, count: 0 });
          ret.attempts = opsAttempts;
          ret.emptyReason = 'library_no_match';
          ret.libraryTotal = loc ? loc.libraryTotal : ret.libraryTotal;
        } else if (opsTried) {
          if (loc && loc.ok) opsAttempts.push({ name: '内置已核验专利库', ok: true, count: 0 });
          ret = { ok: true, query: topicTry, patents: [], total: 0, matchedCount: 0, emptyReason: 'library_no_match',
            libraryTotal: loc ? loc.libraryTotal : undefined, source: 'EPO OPS + 内置已核验专利库',
            attempts: opsAttempts, warning: '实时接口与内置专利库均未找到匹配项。' };
        } else if (loc && loc.ok) {
          ret = loc;
        }
      }
      if (ret && ret.ok) {
        const n = (ret.patents || []).length;
        const tip =
          '<div class="notice" style="margin:16px 0"><span class="ni">i</span><div>' +
          (isLocalHost()
            ? '<b>本机代理未连通</b>：这次用的是浏览器里的内置专利库，不是实时检索。请确认 <code>server/start.bat</code> 正在运行，然后点下方重新检测（页面会自动每 10 秒重试）。'
            : '<b>当前是分享版（纯静态网页，没有模型）</b>：' + (getOpsCreds()
              ? '已配置 EPO OPS 凭证但本次没有取到实时结果，已回退内置库。'
              : '尚未配置 EPO OPS 凭证，所以用内置已核验专利库检索；到「⚙ 设置 → EPO OPS 实时检索」填入凭证即可实时联网检索。')) +
          (ret.live
            ? '已通过 EPO OPS <b>实时联网检索</b>到 ' + n + ' 件与本次检索主题相关的专利（浏览器直连，未经过本平台服务器），专利号可点击核验。'
            : (n
              ? '已用内置已核验专利库匹配到 ' + n + ' 件与本次检索主题相关的专利，专利号可点击核验，检索结果随关键词变化。'
              : '内置已核验专利库（共 ' + (ret.libraryTotal || 0) + ' 件）中<b>没有</b>与本次检索主题匹配的专利，所以这里如实显示 0 件，不用其它专利凑数。')) +
          '下方只给结构化分析框架，不含模型撰写的正文。<br>' +
          '想要完整分析与生成：点右上角「⚙ 设置」，填入你自己的 OpenAI 兼容接口地址即可；' +
          '或在本机运行 <code>server/start.bat</code> 后用本地模型/代理。<br>' +
          (ret.live ? '' : '想要分享版也实时联网检索：在「⚙ 设置」填入 EPO OPS 的 Consumer Key/Secret（免费，只存本机浏览器）。<br>') +
          '<span style="color:var(--ink-3)">情报库数据日期：' + String(ret.fetchedAt || '').slice(0, 10) +
          '，为公开网页检索所得真实专利，未做官方法律状态核验。</span>' +
          '</div></div>';
        const text = ruleEngine(kind, userContent);
        cache[resultId] = text;
        result.innerHTML = renderRetrieval(ret) + tip + mdRender(text);
        meta.textContent = ret.live
          ? ('分享版 · EPO OPS 实时检索 ' + n + ' 件（未调用模型）')
          : (n
            ? ('分享版 · 内置情报库匹配 ' + n + ' 件（未调用模型）')
            : '分享版 · 内置情报库无匹配 0 件（未调用模型）');
        toast(n ? (ret.live ? ('EPO OPS 实时检索到 ' + n + ' 件真实专利；填接口后可生成正文')
                            : ('已匹配到 ' + n + ' 件真实专利；填接口后可生成正文'))
                : '未检索到匹配专利，本次检索结果为 0 件');
        btn.disabled = false; btn.innerHTML = original;
        return;
      }
    }

    const text = ruleEngine(kind, userContent);
    cache[resultId] = text;
    const isLocal = location.port === '8787' || /^127\.0\.0\.1|^localhost/.test(location.hostname);
    result.innerHTML =
      '<div class="notice" style="border-color:var(--red)"><span class="ni">!</span><div>' +
      (isLocal
        ? '<b>本机代理没有启动</b><br>请双击运行 <code>server/start.bat</code>，然后点下方「重新检测」。'
        : '<b>当前是分享版，没有模型接口</b><br>' +
          '本页是纯静态网页，只能检索内置情报库、不能调用模型。要启用完整生成：' +
          '点右上角「⚙ 设置」填入你自己的 OpenAI 兼容接口地址（形如 <code>https://…/v1/chat/completions</code>）。') +
      '<div style="margin-top:10px"><button class="btn sm" onclick="detectAI()">重新检测</button> ' +
      '<button class="btn sm ghost" onclick="switchView(\'settings\')">去设置接口</button>' +
      (isLocal ? ' <button class="btn sm ghost" onclick="location.href=\'http://127.0.0.1:8787/\'">打开同源页面</button>' : '') +
      '</div></div></div>' +
      '<details style="margin-top:14px"><summary style="cursor:pointer;color:var(--ink-3);font-size:13px">' +
      '展开查看规则引擎草稿（结构参考，不含任何真实专利数据）</summary><div style="margin-top:12px">' +
      mdRender(text) + '</div></details>';
    meta.textContent = '未连接 · 规则引擎草稿（无真实专利、未调用模型）';
    toast(isLocal ? '本机代理未启动：请运行 server/start.bat' : '分享版无模型：可在设置页填入自己的接口地址');
    btn.disabled = false; btn.innerHTML = original;
    return;
  }

  const streamUrl = CFG.apiBase.replace(/\/api\/patent-ai\/?$/, '/api/stream');
  const t0 = Date.now();
  let head = '';          // 检索结果区（流式过程中先渲染，失败时也保留）
  let ret = null;         // 最近一次检索结果，供 catch / 收尾使用
  let retSeen = false;
  try {
    const res = await fetch(streamUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: kind, system: sys, prompt: user, domain: currentDomain })
    });

    const ctype = String(res.headers.get('content-type') || '');
    // 代理不支持流式（旧版或异常）→ 回退整段渲染
    if (!res.ok || !ctype.includes('text/event-stream')) {
      const data = await res.json().catch(() => ({ error: '服务返回 HTTP ' + res.status }));
      if (data.error) throw new Error(data.error);
      const text = data.text || '';
      if (!text) throw new Error('模型返回内容为空');
      cache[resultId] = text;
      result.innerHTML = renderRetrieval(data.retrieval) + mdRender(text);
      meta.textContent = CFG.domains[currentDomain].label + (data.model ? ' · ' + data.model : '');
      return;
    }

    const reader = res.body.getReader();
    const dec = new TextDecoder('utf-8');
    let buf = '', text = '', finalMeta = null;
    let renderPending = false;

    const paint = (streaming) => {
      renderPending = false;
      // 流式过程中 markdown 可能处于半截状态（表格/代码块未闭合），渲染失败就退回纯文本
      let body;
      try { body = mdRender(text); } catch (e) { body = '<pre class="raw">' + esc(text) + '</pre>'; }
      result.innerHTML = head + body + (streaming ? '<span class="stream-caret"></span>' : '');
    };
    const schedule = () => {
      if (renderPending) return;
      renderPending = true;
      setTimeout(() => paint(true), 80);
    };

    const handleBlock = (block) => {
      const evM = /^event:\s*(.+)$/m.exec(block);
      const dtM = /^data:\s*(.+)$/m.exec(block);
      if (!dtM) return;
      let obj;
      try { obj = JSON.parse(dtM[1]); } catch (e) { return; }
      const name = evM ? evM[1].trim() : 'message';
      if (name === 'stage') {
        meta.textContent = obj.msg || '';
      } else if (name === 'patents') {
        ret = obj; retSeen = true;
        head = renderRetrieval(obj);
        paint(true);
        const cnt = obj && obj.patents ? obj.patents.length : 0;
        meta.textContent = cnt
          ? ('已检索到 ' + cnt + ' 件真实专利，模型生成中…')
          : '未检索到匹配专利（0 件），模型生成中…';
      } else if (name === 'first') {
        meta.textContent = '已开始输出（首字 ' + (obj.ms / 1000).toFixed(1) + 's）';
      } else if (name === 'delta') {
        text += obj.t;
        schedule();
        const sec = ((Date.now() - t0) / 1000).toFixed(0);
        meta.textContent = '生成中 · ' + text.length + ' 字 · ' + sec + 's';
      } else if (name === 'done') {
        finalMeta = obj;
        if (obj && obj.ok === false && obj.error) throw new Error(obj.error);
      } else if (name === 'error') {
        throw new Error(obj.error);
      }
    };

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        handleBlock(block);
      }
    }
    if (buf.trim()) handleBlock(buf);

    if (!text) throw new Error('模型未返回内容');
    cache[resultId] = text;

    // 专利初稿：把【附图数据】转成可编辑 SVG 附图，并从正文里剥离原始数据块
    let figs = [];
    let displayText = text;
    if (kind === 'draft') {
      figs = figsUseful(parseFigureData(text));
      if (figs.length) {
        displayText = text.replace(/【附图数据】([\s\S]*?)(?=\n【[^】]+】\s*\n|\n##\s|$)/, '').trim();
      }
    }
    const savedText = displayText;
    window._lastDraftText = text;   // 供「生成附图」兜底使用
    const finalPaint = () => {
      let body;
      try { body = mdRender(savedText); } catch (e) { body = '<pre class="raw">' + esc(savedText) + '</pre>'; }
      result.innerHTML = head + body + renderFigures(figs);
    };
    finalPaint();
    if (finalMeta && finalMeta.truncated) {
      result.insertAdjacentHTML('beforeend',
        '<div class="notice" style="margin-top:14px"><span class="ni">!</span><div>' +
        '<b>输出达到长度上限，正文被截断</b>：本次模型输出 ' + (finalMeta.chars || 0) +
        ' 字后以长度上限结束。可点「重新生成」再跑一次，或把任务拆成「仅输出权利要求」等更小的范围。</div></div>');
    }
    if (kind === 'draft' && !figs.length) {
      result.insertAdjacentHTML('beforeend',
        '<div class="fig-section" id="figFallback"><div class="fs-head">附图</div>' +
        '<div class="notice" style="margin:0"><span class="ni">i</span><div>' +
        '本次没有解析到结构化附图数据（模型未按格式输出）。' +
        '<button class="btn sm" onclick="genFigure(this)">用当前内容生成附图</button>' +
        '<br><span style="color:var(--ink-3)">生成的附图是 SVG，可用 Inkscape / Illustrator / Visio 编辑。</span>' +
        '</div></div></div>');
    }

    // 检索来源说明：区分"实时 / 情报库 / 缓存 / 0 件"
    const srcTxt = (ret && ret.ok)
      ? (ret.patents && ret.patents.length
          ? (ret.live ? '实时检索' : (ret.fromSeed ? '情报库检索' : '缓存检索')) + ' ' + ret.patents.length + ' 件'
          : '检索 0 件（无匹配）')
      : '未取到检索结果';
    const secs = ((finalMeta && finalMeta.elapsedMs ? finalMeta.elapsedMs : (Date.now() - t0)) / 1000).toFixed(1);
    meta.textContent = CFG.domains[currentDomain].label + ' · ' + srcTxt +
      (finalMeta && finalMeta.model ? ' · ' + finalMeta.model : '') + ' · 用时 ' + secs + 's';
  } catch (e) {
    const failTitle = { search: '检索/分析失败', draft: '初稿生成失败', oa: '答复生成失败', brief: '简报生成失败' }[kind] || '调用失败';
    const failHtml = '<div class="notice" style="border-color:var(--red);margin-top:14px"><span class="ni" style="background:var(--red-soft);color:var(--red)">!</span><div>' +
      '<b>' + failTitle + '</b><br>' + esc(e.message) +
      '<br><span style="color:var(--ink-3)">' +
      (kind === 'search'
        ? (retSeen ? '专利检索这一步已完成（见上方结果），失败的是后续分析。' : '本次没有取到检索结果，也没有生成分析正文。')
        : '') +
      '请检查 server/config.json 的接口地址与模型；模型推理较慢时请耐心等待。</span></div></div>';
    // 检索结果已渲染时保留，不因后续生成失败而把真实专利一起抹掉
    result.innerHTML = head + failHtml;
    meta.textContent = '失败' + (ret && ret.patents ? ' · 已检索 ' + ret.patents.length + ' 件' : '');
  } finally {
    btn.disabled = false;
    btn.innerHTML = original;
  }
}

/* ---------- 三大工具 ---------- */
function runSearch() {
  const topic = document.getElementById('searchTopic').value.trim();
  if (!topic) { toast('请填写技术主题 / 检索需求'); return; }
  const goal = document.getElementById('searchGoal').value;
  const range = document.getElementById('searchRange').value;
  const { d } = domainCtx();
  const goalMap = {
    strategy: '请输出检索式与现有技术分析框架。',
    innovation: '请重点做创新点挖掘与技术空白分析。',
    competitor: '请重点做竞品专利布局分析。',
    weekly: '请按周报六段结构生成本领域动态摘要。'
  };
  const content = `检索主题：${topic}\n分析目标：${goalMap[goal]}\n时间范围：${{recent:'近1年','3y':'近3年',all:'不限'}[range]}\n领域密度：${d.density === 'low' ? '低（注意以临床/监管动态为趋势主线，专利清单可为空但须说明不可排除漏检）' : '高'}`;
  callAI('search', content, 'searchBtn', 'searchResult', 'searchMeta');
}

function runDraft() {
  const idea = document.getElementById('draftIdea').value.trim();
  const data = document.getElementById('draftData').value.trim();
  if (!idea && !data) { toast('请至少填写技术方案或实验数据'); return; }
  const title = document.getElementById('draftTitle').value.trim() || '（待 AI 拟定）';
  const type = document.getElementById('draftType').value;
  const scopeMap = {
    full: '请输出完整初稿：说明书全部章节 + 权利要求书 + 摘要。',
    claims: '请仅输出权利要求书（独立 + 从属）。',
    abstract: '请仅输出说明书摘要与附图说明。'
  };
  const content = `发明名称：${title}\n专利类型：${type === 'invention' ? '发明专利' : '实用新型'}\n输出范围：${scopeMap[scopeMode]}\n\n【技术方案与想法】\n${idea || '（未提供）'}\n\n【实验数据】\n${data || '（未提供，请标注待补充）'}`;
  callAI('draft', content, 'draftBtn', 'draftResult', 'draftMeta');
}

function runOA() {
  const oa = document.getElementById('oaText').value.trim();
  if (!oa) { toast('请粘贴审查意见通知书内容'); return; }
  const appNo = document.getElementById('oaAppNo').value.trim() || '（未提供）';
  const claims = document.getElementById('oaClaims').value.trim() || '（未提供）';
  const goal = document.getElementById('oaGoal').value;
  const goalMap = {
    full: '请输出完整分析：逐条分析表 + 论证 + 答复策略 + 意见陈述书 + 修改建议。',
    analysis: '请仅输出逐条成立性分析。',
    reply: '请仅起草意见陈述书。',
    amend: '请仅给出权利要求修改建议（修改前/后对照）。'
  };
  const content = `申请号：${appNo}\n答复需求：${goalMap[goal]}\n\n【审查意见通知书】\n${oa}\n\n【本申请权利要求/技术方案】\n${claims}`;
  callAI('oa', content, 'oaBtn', 'oaResult', 'oaMeta');
}

function runBrief() {
  const range = document.getElementById('briefRange').value;
  const kind = document.getElementById('briefKind').value;
  const focus = document.getElementById('briefFocus').value.trim();
  const rangeMap = {
    week: '近 7 天（每周更新）',
    month: '近 1 个月',
    quarter: '近 1 季度'
  };
  const kindMap = {
    full: '完整简报：专利动态 + 市场信息 + 趋势与创新点',
    patent: '仅专利动态',
    market: '仅市场与竞品信息',
    innovation: '仅创新点与布局建议'
  };
  const { d, market } = domainCtx();
  const content = `简报类型：${kindMap[kind]}\n时间范围：${rangeMap[range]}\n关注方向：${focus || '（未指定，按领域默认策略）'}\n领域密度：${d.density === 'low' ? '低（以临床/监管里程碑为主线，专利清单可为空但须说明不可排除漏检）' : '高'}\n\n请从专利公开网页、企业公告、临床注册与监管动态等来源检索整理，严禁编造专利号、公司名与金额。`;
  callAI('brief', content, 'briefBtn', 'briefResult', 'briefMeta', 'briefResultBox');
}

/* ---------- 历史归档简报 ---------- */
async function loadBriefArchive() {
  const box = document.getElementById('briefArchive');
  const badge = document.getElementById('briefCountBadge');
  if (!box) return;
  try {
    const res = await fetch('briefings/index.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const list = await res.json();
    const items = Array.isArray(list) ? list : [];
    badge.textContent = items.length + ' 份';
    if (!items.length) {
      box.innerHTML = '<div class="empty-state" style="padding:22px">暂无归档简报。定时任务每周一 09:00 生成后会出现在这里。</div>';
      return;
    }
    box.innerHTML = items.map((it, i) =>
      `<div class="brief-item"><div><div class="brief-title">${esc(it.title || it.file)}</div>` +
      `<div class="brief-meta">${esc(it.domainLabel || it.domain || '')} · ${esc(it.date || '')} · ${esc(it.summary || '')}</div></div>` +
      `<button class="btn btn-ghost btn-sm" onclick="openBriefing(${i})">查看</button></div>`
    ).join('');
    window._briefArchive = items;
  } catch (e) {
    badge.textContent = '未连接';
    box.innerHTML = '<div class="empty-state" style="padding:22px">归档索引不可用（本地预览或尚未生成）。定时任务生成简报后将自动出现。</div>';
  }
}
async function openBriefing(i) {
  const it = (window._briefArchive || [])[i];
  if (!it) return;
  const path = 'briefings/' + it.file;
  try {
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    cache['briefResult'] = text;
    document.getElementById('briefResult').innerHTML = mdRender(text);
    document.getElementById('briefMeta').textContent = '归档简报 · ' + (it.date || '') + ' · ' + (it.domainLabel || it.domain || '');
    document.getElementById('briefResultBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (e) {
    toast('打开简报失败：' + e.message);
  }
}

/* ---------- 结果操作 ---------- */
function copyResult(id) {
  const text = cache[id];
  if (!text) { toast('暂无可复制的结果'); return; }
  navigator.clipboard.writeText(text).then(() => toast('已复制到剪贴板')).catch(() => toast('复制失败，请手动选择文本'));
}
function downloadResult(id, name) {
  const text = cache[id];
  if (!text) { toast('暂无可导出的结果'); return; }
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name + '_' + CFG.domains[currentDomain].label + '_' + new Date().toISOString().slice(0,10) + '.md';
  a.click();
  URL.revokeObjectURL(url);
  toast('已导出 Markdown 文件');
}

/* ---------- 初始化 ---------- */
document.addEventListener('DOMContentLoaded', () => {
  ['searchDomainChips','draftDomainChips','oaDomainChips','briefDomainChips'].forEach(buildDomainChips);
  document.getElementById('domainLabel').textContent = CFG.domains[currentDomain].label;
  const savedApi = loadApiBase();
  document.getElementById('apiBaseInput').value = savedApi;
  const _oc = getOpsCreds();
  if (_oc) {
    const _k = document.getElementById('opsKeyInput'), _s = document.getElementById('opsSecretInput');
    if (_k) _k.value = _oc.key;
    if (_s) _s.value = _oc.secret;
  }
  updateOpsBadge();
  updateApiStatus();
  detectAI();
  loadBriefArchive();
  document.getElementById('draftScopeChips').querySelectorAll('.chip').forEach(c => {
    c.onclick = () => {
      document.getElementById('draftScopeChips').querySelectorAll('.chip').forEach(x => x.classList.remove('sel'));
      c.classList.add('sel');
      scopeMode = c.dataset.v;
    };
  });
});
