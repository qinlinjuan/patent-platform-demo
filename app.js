/* ============================================================
   专利撰写与答复辅助平台 - 前端交互逻辑
   ============================================================ */

const CFG = window.APP_CONFIG;
let currentDomain = CFG.defaultDomain;
let scopeMode = 'full';
const cache = {};
const API_KEY = 'patent_platform_api_base';
let aiOnline = false;          // 代理/接口是否在线
let aiMode = 'checking';       // 'online' | 'demo' | 'checking'

// 载入已保存的 API 地址（URL 参数 ?api= 优先，便于临时分享）
function loadApiBase() {
  const urlApi = new URLSearchParams(location.search).get('api');
  const saved = urlApi || localStorage.getItem(API_KEY) || CFG.apiBase || '';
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
  if (aiMode === 'online') { text = '真实 AI 已连接'; bg = 'var(--green-soft)'; fg = 'var(--green)'; }
  else if (aiMode === 'checking') { text = '检测中…'; bg = 'var(--surface-soft)'; fg = 'var(--ink-3)'; }
  else if (CFG.apiBase) { text = '接口未连通 · 演示模式'; bg = 'var(--amber-soft)'; fg = 'var(--amber)'; }
  else { text = '未配置 · 演示模式'; bg = 'var(--amber-soft)'; fg = 'var(--amber)'; }
  badge.textContent = text;
  badge.style.background = bg;
  badge.style.color = fg;
  const hint = document.getElementById('proxyHint');
  if (hint) {
    hint.innerHTML = aiMode === 'online'
      ? '<b style="color:var(--green)">● 已连接本地代理</b>，四大工具将调用真实模型生成结果。'
      : '<b style="color:var(--amber)">● 当前为离线演示模式</b>。要真实使用：在 <code>专利平台网站/server</code> 目录运行 <code>start.bat</code>，填好公司模型接口后刷新本页。';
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
    const t = setTimeout(() => ctl.abort(), 2500);
    const res = await fetch(health, { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (!res.ok) throw new Error('health HTTP ' + res.status);
    const d = await res.json();
    if (!d.configured) throw new Error('代理已启动但未配置模型接口');
    aiOnline = true; aiMode = 'online';
  } catch (e) {
    aiOnline = false; aiMode = 'demo';
  }
  updateApiStatus();
}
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

/* ---------- 离线演示模式 ---------- */
// 未配置 AI 接口时，基于用户输入与领域配置生成结构化示例，保证按钮可见响应。
function demoGenerate(kind, userContent) {
  const { d, name, traits, innovation, market } = domainCtx();
  const stamp = new Date().toLocaleString('zh-CN', { hour12: false });
  const head = `> **离线演示模式** · 生成时间 ${stamp} · 领域 ${name}（${d.id}）\n> 当前未配置 AI 后端接口，以下为基于您输入与领域配置生成的**结构化示例框架**，非真实检索/分析结果。正式使用请在「⚙ 设置」填写公司 AI 接口地址。\n\n---\n\n`;

  if (kind === 'brief') {
    return head + `# ${d.label} 每周情报简报（示例）\n\n` +
      `## 一、本周概览\n本报告周期：近 7 天；关注方向来自您的输入。以下为简报结构示例，实际内容需由 AI 检索后填充。\n\n` +
      `## 二、重点专利动态\n| 专利号/申请号 | 申请人 | 技术主题 | 公开日 | 技术要点 | 关注理由 |\n|---|---|---|---|---|---|\n| 【待核实】 | 【待核实】 | 示例：核心方法/装置改进 | 【待核实】 | 示例技术要点 | 与关注方向相关 |\n\n` +
      `## 三、市场与竞品动态\n| 主体 | 事件类型 | 时间 | 要点 | 影响 |\n|---|---|---|---|---|\n| 【待核实】 | 产品/融资/合作/注册/政策 | 【待核实】 | ${market ? esc(market) : '示例要点'} | 示例影响判断 |\n\n` +
      `## 四、临床与监管动态\n${d.density === 'low' ? '（低密度领域必填）示例：临床里程碑、监管里程碑；如本周未检出则如实写明。' : '示例：如本周无重大监管动态则写明未检出。'}\n\n` +
      `## 五、趋势观察\n1. 专利布局趋势：示例判断\n2. 市场与技术交叉趋势：示例判断\n\n` +
      `## 六、创新点与布局建议\n1. 可布局方向：${esc(innovation)}\n2. 规避设计提示：示例\n\n` +
      `---\n\n**用户输入摘要**：\n${esc(userContent.slice(0, 400))}\n\n**领域特性**：${esc(traits)}\n`;
  }
  if (kind === 'search') {
    return head + `# ${d.label} 专利检索与分析（示例）\n\n` +
      `## 一、检索式建议\n- 中文关键词：${esc(d.keywordsZh.slice(0, 160))}…\n- 英文关键词：${esc(d.keywordsEn)}\n- IPC/CPC：${esc(d.ipc)}\n- 组合逻辑：(主题词 AND 技术手段) NOT 无关方向\n\n` +
      `## 二、检索策略与数据源\n${esc(d.datasources)}\n\n` +
      `## 三、现有技术分析框架\n| 技术路线 | 密集区 | 空白区 | 备注 |\n|---|---|---|---|\n| 示例路线 | 示例 | 示例 | 需真实检索填充 |\n\n` +
      `## 四、重点技术方向梳理\n| 方向 | 关键专利/技术 | 成熟度 | 说明 |\n|---|---|---|---|\n| 示例 | 【待核实】 | 示例 | 示例说明 |\n\n` +
      `## 五、创新点线索\n1. 技术问题 → 技术手段 → 技术效果（示例）\n2. 技术问题 → 技术手段 → 技术效果（示例）\n\n` +
      `## 六、风险与建议\n官方库不可达时结果可能不完整，需人工核实。\n\n` +
      `---\n\n**用户输入摘要**：\n${esc(userContent.slice(0, 400))}\n`;
  }
  if (kind === 'draft') {
    return head + `# 发明专利申请初稿（示例）\n\n` +
      `## 权利要求书\n1. 一种【发明名称待定】的方法/装置，其特征在于，包括：S1 …；S2 …。【待补充：必要技术特征】\n2. 根据权利要求1所述的方法，其特征在于，【待补充：从属限定特征】。\n\n` +
      `## 说明书\n### 技术领域\n本发明涉及${name}领域。\n\n### 背景技术\n【待补充】\n\n### 发明内容\n技术问题、技术方案、有益效果。【待补充】\n\n### 附图说明\n【待补充】\n\n### 具体实施方式\n【待补充】\n\n` +
      `## 撰写说明\n- 权利要求特征需在说明书中有对应记载；数据须原样使用用户提供值。\n\n` +
      `---\n\n**用户输入摘要**：\n${esc(userContent.slice(0, 500))}\n`;
  }
  if (kind === 'oa') {
    return head + `# 审查意见分析与答复（示例）\n\n` +
      `## 一、审查意见逐条分析表\n| 序号 | 意见类型 | 依据条款 | 所引对比文件 | 成立性判断 | 应对策略 |\n|---|---|---|---|---|---|\n| 1 | 创造性 | 专利法第22条第3款（需核对生效版本） | 【待核实】 | 示例判断 | 争辩/修改 |\n\n` +
      `## 二、逐条详细论证\n按三步法：最接近现有技术 → 区别技术特征 → 实际解决的技术问题 → 技术启示。示例论证。\n\n` +
      `## 三、整体答复策略\n争辩论点 + 修改建议组合。\n\n` +
      `## 四、意见陈述书\n尊敬的审查员：……（示例）\n\n` +
      `## 五、权利要求修改建议\n修改前/后对照 + 不超范围说明。\n\n` +
      `## 六、授权前景评估\n示例评估。\n\n` +
      `---\n\n**用户输入摘要**：\n${esc(userContent.slice(0, 500))}\n`;
  }
  return head + '（暂无该类型的演示模板）';
}

/* ---------- AI 调用（后端代理 / 离线演示回退） ---------- */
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
      const text = demoGenerate(kind, userContent);
      cache[resultId] = text;
      result.innerHTML = mdRender(text);
      meta.textContent = '离线演示模式 · 领域：' + CFG.domains[currentDomain].label + '（本地代理未连接）';
      toast('本地代理未连接，已生成离线演示结果');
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
    result.innerHTML = mdRender(text);
    meta.textContent = '真实生成 · 领域：' + CFG.domains[currentDomain].label + (data.model ? ' · 模型：' + data.model : '');
  } catch (e) {
    result.innerHTML = '<div class="notice"><span class="ni">!</span><div><b>真实调用失败</b><br>' + esc(e.message) + '<br><span style="color:var(--ink-3)">请检查 server/config.json 的接口地址与密钥；或到「⚙ 设置」确认接口地址。代理未启动时会使用离线演示模式。</span></div></div>';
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
