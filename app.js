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
function updateApiStatus() {
  const badge = document.getElementById('apiStatusBadge');
  if (!badge) return;
  let text, bg, fg;
  if (aiMode === 'online') {
    text = modelReady ? '已连接 · 检索+模型可用' : '已连接 · 仅检索（未配模型）';
    bg = 'var(--green-soft)'; fg = 'var(--green)';
  }
  else if (aiMode === 'checking') { text = '检测中…'; bg = 'var(--surface-soft)'; fg = 'var(--ink-3)'; }
  else if (CFG.apiBase) { text = '代理未连接'; bg = 'var(--red-soft)'; fg = 'var(--red)'; }
  else { text = '未配置代理'; bg = 'var(--amber-soft)'; fg = 'var(--amber)'; }
  badge.textContent = text;
  badge.style.background = bg;
  badge.style.color = fg;
  const hint = document.getElementById('proxyHint');
  if (hint) {
    hint.innerHTML = aiMode === 'online'
      ? '<b style="color:var(--green)">● 已连接本地代理</b>' +
        (modelReady
          ? '，四大工具会先联网检索真实专利，再调用真实模型生成。'
          : '，可联网检索真实专利；模型接口尚未配置，将只返回检索到的原始专利数据。')
      : '<b style="color:var(--red)">● 未连接本地代理</b>，无法检索真实专利也无法调用模型。要启用：在本机 <code>网站平台/server</code> 目录双击 <code>start.bat</code>，然后点「重新检测」；或直接访问 <code>http://127.0.0.1:8787/</code>。';
  }
  // 顶部醒目横幅：代理未连且已配置地址时显示
  const banner = document.getElementById('offlineBanner');
  if (banner) {
    if (aiMode === 'demo' && CFG.apiBase && !aiOnline) {
      banner.style.display = '';
      banner.innerHTML = '<div class="ob-inner"><span class="ob-dot"></span><b>未检测到本机代理</b>，无法检索真实专利、也无法调用模型。请先运行 <code>server/start.bat</code> ' +
        '<button class="ob-btn" onclick="detectAI()">重新检测</button>' +
        '<button class="ob-btn ob-btn-ghost" onclick="location.href=\'http://127.0.0.1:8787/\'">打开同源页面</button>' +
        '<button class="ob-btn ob-btn-ghost" onclick="switchView(\'settings\')">查看设置</button></div>';
    } else {
      banner.style.display = 'none';
    }
  }
}

// 探测本地代理是否在线
async function detectAI() {
  aiMode = 'checking';
  updateApiStatus();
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
    aiOnline = true; aiMode = 'online';
    modelReady = !!d.configured;
    toast(modelReady
      ? '已连接本地代理 · ' + (d.model || '模型可用') + ' · 检索源：' + (d.searchSource || '实时检索')
      : '已连接本地代理（未配置模型）· 可检索真实专利，生成功能不可用');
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
        return x.length > 3 && !/^(简报类型|时间范围|领域密度|答复需求|专利类型|输出范围|申请号|领域|用户输入摘要|技术方案与想法|实验数据|审查意见通知书|本申请权利要求|请从专利)/.test(x);
      })[0] || '';
  }
  return String(t).slice(0, 120) || '（用户未提供明确主题）';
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
/* ---------- AI 调用（后端代理 / 离线规则引擎回退） ---------- */
async function callAI(kind, userContent, btnId, resultId, metaId, boxId) {
  const btn = document.getElementById(btnId);
  const result = document.getElementById(resultId);
  const meta = document.getElementById(metaId);
  const box = document.getElementById(boxId || (resultId + 'Box'));
  const original = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> 生成中，请稍候…';
  result.innerHTML = '<div class="loading"><span class="spin"></span> 正在整理内容，请稍候…</div>';
  meta.textContent = '';
  if (box && box.scrollIntoView) setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);

  const { sys, user } = buildPrompt(kind, userContent);
  try {
    if (!aiOnline || !CFG.apiBase) {
      const text = ruleEngine(kind, userContent);
      cache[resultId] = text;
      // 未连上代理时不冒充"生成结果"：先给出明确原因与恢复指引，模板仅作为折叠草稿
      result.innerHTML =
        '<div class="notice" style="border-color:var(--red)"><span class="ni">!</span><div>' +
        '<b>本机代理未连接，无法检索真实专利、也没有调用模型</b><br>' +
        '本平台的真实检索与生成能力由本机的代理服务提供（<code>http://127.0.0.1:8787</code>）。' +
        '请先双击运行 <code>server/start.bat</code> 启动代理，再点下方「重新检测」。<br>' +
        '<span style="color:var(--ink-3)">若你是从 GitHub Pages 打开本页：浏览器会拦截网页访问本机服务，请直接改为访问 ' +
        '<code>http://127.0.0.1:8787/</code>（同源页面）。</span>' +
        '<div style="margin-top:10px"><button class="btn sm" onclick="detectAI()">重新检测</button> ' +
        '<button class="btn sm ghost" onclick="location.href=\'http://127.0.0.1:8787/\'">打开同源页面</button></div>' +
        '</div></div>' +
        '<details style="margin-top:14px"><summary style="cursor:pointer;color:var(--ink-3);font-size:13px">' +
        '展开查看规则引擎草稿（结构参考，不含任何真实专利数据）</summary><div style="margin-top:12px">' +
        mdRender(text) + '</div></details>';
      meta.textContent = '未连接代理 · 规则引擎草稿（无真实专利、未调用模型）';
      toast('未连接本机代理：请运行 server/start.bat，或访问 http://127.0.0.1:8787/');
      return;
    }
    const res = await fetch(CFG.apiBase, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: kind, system: sys, prompt: user, domain: currentDomain })
    });
    if (!res.ok) throw new Error('服务返回 HTTP ' + res.status);
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    const text = data.text || '';
    if (!text) throw new Error('模型返回内容为空');
    cache[resultId] = text;
    const ret = data.retrieval;
    let html = '';
    if (ret && ret.ok && ret.patents && ret.patents.length) {
      // 来源如实标注：实时检索 / 缓存 / 本地情报库，三者都是真实专利，但新鲜度不同
      let tag, tone;
      if (ret.live) { tag = '实时联网检索 · ' + (ret.source || 'Google Patents'); tone = 'ok'; }
      else if (ret.fromSeed) { tag = '情报库真实专利 · 数据日期 ' + String(ret.fetchedAt || '').slice(0, 10); tone = 'seed'; }
      else { tag = '联网检索缓存 · ' + (ret.source || ''); tone = 'ok'; }
      const relTxt = (ret.matchedCount === 0)
        ? '未找到与主题直接匹配的专利，以下为同领域真实专利'
        : '其中 ' + ret.matchedCount + ' 件与检索主题直接相关';
      html += '<div class="retrieval-bar ' + tone + '">' +
        '<b>' + esc(tag) + '</b> · ' + ret.patents.length + ' 件 · ' + esc(relTxt) + '</div>';
      html += '<div class="patent-list"><div class="patent-list-h">检索到的真实专利（点击专利号在 Google Patents 核验）</div>' +
        ret.patents.map((p, i) => {
          const num = String(p.number || '');
          const href = p.url || (/^[A-Z]{2}\d/.test(num) ? 'https://patents.google.com/patent/' + encodeURIComponent(num) + '/zh' : '');
          const label = (i + 1) + '. ' + esc(num);
          const link = href ? '<a class="patent-no" href="' + esc(href) + '" target="_blank" rel="noopener">' + label + ' ↗</a>'
                            : '<span class="patent-no">' + label + '</span>';
          const dates = [p.filingDate ? '申请 ' + p.filingDate : '', p.publicationDate ? '公开 ' + p.publicationDate : '']
            .filter(Boolean).join(' · ');
          const metaLine = [p.assignee && p.assignee !== '（公开页未披露）' ? p.assignee : '', dates]
            .filter(Boolean).join(' · ');
          return '<div class="patent-item">' + link +
            '<div class="patent-title">' + esc(p.title) + '</div>' +
            (metaLine ? '<div class="patent-meta">' + esc(metaLine) + '</div>' : '') + '</div>';
        }).join('') +
        '</div>';
      if (ret.warning) {
        html += '<div class="notice" style="margin-bottom:14px"><span class="ni">i</span><div>' + esc(ret.warning) + '</div></div>';
      }
    } else if (ret && !ret.ok) {
      html += '<div class="notice" style="margin-bottom:14px"><span class="ni">!</span><div><b>本次未取到真实专利</b><br>' +
        esc(ret.error || '检索源暂时不可用') + '<br><span style="color:var(--ink-3)">可稍后重试；下方为模型基于领域知识生成的分析，请以官方库核实为准。</span></div></div>';
    }
    html += mdRender(text);
    result.innerHTML = html;
    const srcTxt = (ret && ret.ok)
      ? (ret.live ? '实时检索' : (ret.fromSeed ? '情报库检索' : '缓存检索'))
      : '无检索结果';
    meta.textContent = CFG.domains[currentDomain].label + ' · ' + srcTxt + (data.model ? ' · 模型 ' + data.model : '');
  } catch (e) {
    result.innerHTML = '<div class="notice"><span class="ni">!</span><div><b>真实调用失败</b><br>' + esc(e.message) + '<br><span style="color:var(--ink-3)">请检查 server/config.json 的接口地址与密钥；或到「⚙ 设置」确认接口地址。代理未启动时会使用离线规则引擎。</span></div></div>';
    meta.textContent = '';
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
