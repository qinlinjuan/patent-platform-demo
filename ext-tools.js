/* ============================================================
   专利撰写与答复辅助平台 - 扩展工具集（v3.21 · P0）
   交底与挖掘 / 查新助手 / 三性评估 / 形式自检 / 申请文件导出 / 保密模式
   说明：本文件只做纯前端确定性工具与界面增强；不引入任何第三方库。
   ============================================================ */

/* ---------- 通用小工具 ---------- */
function p0El(id) { return document.getElementById(id); }
function p0DownloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function p0DownloadText(content, filename, mime) {
  p0DownloadBlob(new Blob([content || ''], { type: (mime || 'text/plain') + ';charset=utf-8' }), filename);
}
function p0NowIso() { return new Date().toISOString(); }
function p0Day() { return new Date().toISOString().slice(0, 10); }

/* ============================================================
   一、敏感串检测与脱敏（生成前自动执行）
   ============================================================ */
const P0_SECRET_RULES = [
  { name: 'API Key（sk- 开头）', re: /sk-[A-Za-z0-9_-]{10,}/g, to: 'sk-***（已脱敏）' },
  { name: 'AWS Access Key', re: /\bAKIA[0-9A-Z]{16}\b/g, to: 'AKIA***（已脱敏）' },
  { name: 'GitHub Token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, to: 'gh***（已脱敏）' },
  { name: 'Bearer 令牌', re: /(Authorization\s*[:：]\s*Bearer\s+)[A-Za-z0-9._\-+/=]{8,}/gi, to: '$1***（已脱敏）' },
  { name: 'Basic 认证串', re: /(Authorization\s*[:：]\s*Basic\s+)[A-Za-z0-9+/=]{8,}/gi, to: '$1***（已脱敏）' },
  { name: '密码/密钥赋值', re: /((?:api[_-]?key|secret|token|password|passwd|pwd|access[_-]?key|密码|密钥|令牌)\s*[:=：]\s*)["']?[^\s"'，,；;]{4,}/gi, to: '$1***（已脱敏）' },
  { name: '内网 IP', re: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g, to: '[内网IP已脱敏]' }
];
function scrubSecrets(text) {
  let s = String(text == null ? '' : text);
  const hitNames = [];
  let count = 0;
  P0_SECRET_RULES.forEach(r => {
    r.re.lastIndex = 0;
    const m = s.match(r.re);
    if (m && m.length) {
      hitNames.push(r.name + ' ×' + m.length);
      count += m.length;
      r.re.lastIndex = 0;
      s = s.replace(r.re, r.to);
    }
  });
  return { text: s, count: count, hits: Array.from(new Set(hitNames)) };
}
function analyzeSecrets(text) {
  const r = scrubSecrets(text);
  return { count: r.count, hits: r.hits };
}
function p0ScrubFieldAndNote(fieldId, noteId, apply) {
  const v = valOf(fieldId);
  if (!v) { if (noteId) p0SetNote(noteId, '（未填写内容）'); return { text: v, count: 0 }; }
  const r = scrubSecrets(v);
  if (noteId) {
    p0SetNote(noteId, r.count
      ? ('检测到 ' + r.count + ' 处疑似敏感串（' + r.hits.join('；') + '），' + (apply ? '已自动脱敏为 ***' : '生成前会自动脱敏') + '。')
      : '未检测到 API key、密码赋值或内网 IP 等敏感串。');
  }
  if (apply && r.count) {
    const el = p0El(fieldId);
    if (el) el.value = r.text;
  }
  return r;
}
function p0SetNote(id, txt) { const el = p0El(id); if (el) el.textContent = txt; }
function updatePrepScrubNote() {
  const v = valOf('prepMaterial');
  const parts = [];
  if (v) {
    const r = scrubSecrets(v);
    parts.push(r.count ? ('已填手动材料：检测到 ' + r.count + ' 处疑似敏感串（' + r.hits.join('；') + '），生成前会自动脱敏') : '已填手动材料：未检测到敏感串');
  }
  const files = (p0PrepFiles || []);
  if (files.length) {
    const txtN = files.filter(f => f.text).length;
    const failN = files.filter(f => f.status === 'fail' || f.status === 'skip').length;
    const scN = files.reduce((n, f) => n + ((f.scrub && f.scrub.count) || 0), 0);
    parts.push('已导入 ' + files.length + ' 个文件（可解析 ' + txtN + ' 个' + (failN ? '，失败/跳过 ' + failN + ' 个' : '') + '）：' + (scN ? ('已自动脱敏 ' + scN + ' 处敏感串') : '未检测到敏感串'));
  }
  p0SetNote('prepScrubNote', parts.join('；') || '生成前会自动检测 API key、密码赋值、内网 IP 等敏感串并脱敏。');
}
function updateDraftScrubNote() { p0ScrubFieldAndNote('draftIdea', 'draftScrubNote', false); }

/* ============================================================
   二、保密模式与数据去向
   ============================================================ */
const P0_SECRECY_LS = 'patent_platform_secrecy_v1';
let p0Secrecy = false;
let p0Health = null;
function p0SecrecyOn() { return p0Secrecy === true; }
function setSecrecyMode(on) {
  p0Secrecy = !!on;
  try { localStorage.setItem(P0_SECRECY_LS, p0Secrecy ? '1' : '0'); } catch (e) {}
  updateSecrecyUI();
  toast(p0Secrecy ? '保密模式已开启：未公开材料只会发送到本机模型' : '保密模式已关闭');
}
function updateSecrecyUI() {
  const cb = p0El('secrecyToggle');
  if (cb) cb.checked = p0Secrecy;
  const badge = p0El('dataTargetBadge');
  const note = p0El('secrecyNote');
  const h = p0Health;
  let target = '未知（尚未检测）';
  if (h && h.modelTarget === 'local') target = '本机模型（' + (h.modelHost || '127.0.0.1') + '）';
  else if (h && h.modelTarget === 'cloud') target = '云端接口（' + (h.modelHost || '外部域名') + '）';
  else if (h && h.configured === false) target = '未配置模型';
  if (badge) badge.textContent = '当前数据去向：' + target;
  if (note) {
    note.textContent = p0Secrecy
      ? '已开启：每次生成都会把「保密模式」标记传给本机代理，由服务端强制校验模型地址；如果模型接口不是 127.0.0.1/localhost，服务端会直接拒绝发送并提示原因。'
      : '当前未开启。开启后服务端只会把内容发送给本机地址的模型；当前模型去向见右侧徽标。';
  }
}
function refreshDataTarget() {
  fetchP0Health().then(h => { p0Health = h; updateSecrecyUI(); }).catch(() => {});
}
function fetchP0Health() {
  if (!CFG.apiBase) return Promise.reject(new Error('no apiBase'));
  const base = CFG.apiBase.replace(/\/api\/patent-ai\/?$/, '').replace(/\/api\/?$/, '');
  return fetch(base + '/health', { cache: 'no-store' }).then(r => r.json());
}
function renderPromptLedger() {
  const box = p0El('promptLedger');
  if (!box) return;
  const purpose = {
    search: '专利检索与分析（检索式、技术路线、空白点）',
    draft: '专利初稿生成（含差异化避让、论文素材规则、参考建议）',
    oa: '审查意见分析与结构化答辩稿件',
    brief: '每周情报简报（专利 + 市场）',
    disclosure: '技术交底书十节 + 待补充清单',
    claimtree: '权利要求树（结构化 JSON）',
    assessment: '三性评估报告（22.2 / 22.3 / 22.4）'
  };
  const keys = Object.keys(CFG.prompts || {});
  box.innerHTML = '<table class="mini-table"><thead><tr><th>动作</th><th>用途</th><th>来源与许可</th><th>约束要点</th></tr></thead><tbody>' +
    keys.map(k => '<tr><td><code>' + esc(k) + '</code></td><td>' + esc(purpose[k] || '—') + '</td>' +
      '<td>平台自有提示词（MIT，无第三方 Skill 源码）</td><td>真实性铁律 / 不编造 / 占位标注</td></tr>').join('') +
    '</tbody></table><div class="file-note">说明：本平台未引入上游开源仓库的提示词或脚本；如后续引入，须在此登记来源、许可证与审查日期。</div>';
}

/* ============================================================
   三、查新助手：中英文检索词方案 + 检索档案
   ============================================================ */
const P0_ARCHIVE_LS = 'patent_platform_search_archive_v1';
let p0LastPlan = null;
function p0IsCjk(s) { return /[\u4e00-\u9fff]/.test(String(s || '')); }
function buildQueryPlan(topic, domainId) {
  const t = String(topic || '').trim();
  const d = CFG.domains[domainId || currentDomain] || CFG.domains[CFG.defaultDomain];
  let expanded = [];
  try { if (typeof opsExpandTerms === 'function') expanded = opsExpandTerms(t) || []; } catch (e) { expanded = []; }
  const tokens = t.split(/[\s,，、;；()（）]+/).map(x => x.trim()).filter(x => x.length >= 2);
  const zhTerms = [];
  tokens.forEach(x => { if (p0IsCjk(x) && zhTerms.indexOf(x) < 0) zhTerms.push(x); });
  expanded.forEach(x => { if (p0IsCjk(x) && zhTerms.indexOf(x) < 0) zhTerms.push(x); });
  const enTerms = [];
  expanded.forEach(x => { if (!p0IsCjk(x) && x.length >= 2 && enTerms.indexOf(x.toLowerCase()) < 0) enTerms.push(x); });
  let enFromDomain = false;
  if (!enTerms.length) {
    enFromDomain = true;
    String(d.keywordsEn || '').split(/[,，;；]/).map(x => x.trim()).filter(Boolean).slice(0, 4)
      .forEach(x => enTerms.push(x));
  }
  const ipcTerms = String(d.ipc || '').split(/[、,，;；]/).map(x => x.trim()).filter(Boolean).slice(0, 6);
  const zhClause = zhTerms.slice(0, 6).map(x => '"' + x + '"').join(' OR ');
  const enClause = enTerms.slice(0, 6).map(x => '"' + x + '"').join(' OR ');
  const plan = {
    topic: t, domain: d.id, zhTerms, enTerms, enFromDomain, ipcTerms,
    zhQuery: zhClause ? '(' + zhClause + ')' : '"' + t + '"',
    enQuery: enClause ? '(' + enClause + ')' : '',
    ipcQuery: ipcTerms.join(' OR ')
  };
  plan.text = [
    '检索主题：' + t,
    '中文检索词：' + zhTerms.slice(0, 8).join('、'),
    '中文检索式：' + plan.zhQuery,
    '英文检索词' + (enFromDomain ? '（领域参考词，主题词未被词表覆盖，请手工补充）' : '') + '：' + enTerms.slice(0, 8).join(', '),
    '英文检索式：' + plan.enQuery,
    '分类号（IPC/CPC）：' + plan.ipcQuery,
    '数据源建议：' + (d.datasources || 'EPO OPS / Google Patents / 内置情报库'),
    '说明：英文检索词由内置领域词表展开；未覆盖的术语请手工补充，再点「开始检索分析」。'
  ].join('\n');
  return plan;
}
function buildSearchPlan() {
  const topic = valOf('searchTopic');
  if (!topic) { toast('请先填写技术主题 / 检索需求'); return; }
  const plan = buildQueryPlan(topic, currentDomain);
  p0LastPlan = plan;
  const el = p0El('searchPlanText');
  if (el) el.value = plan.text;
  toast('已生成中英文检索词与检索式（可手工修改）');
}
function copySearchPlan() {
  const v = valOf('searchPlanText');
  if (!v) { toast('请先生成检索词方案'); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(v).then(() => toast('检索词方案已复制')).catch(() => toast('复制失败，请手动选择文本'));
  else toast('当前浏览器不支持自动复制，请手动选择文本');
}
function useZhPlanAsTopic() {
  const plan = p0LastPlan || (valOf('searchTopic') ? buildQueryPlan(valOf('searchTopic'), currentDomain) : null);
  if (!plan || !plan.zhTerms.length) { toast('请先填写检索主题并生成检索词'); return; }
  const el = p0El('searchTopic');
  if (el) el.value = plan.zhTerms.slice(0, 4).join(' ');
  toast('已用中文检索词重填检索主题');
}
function loadSearchArchive() {
  try { const a = JSON.parse(localStorage.getItem(P0_ARCHIVE_LS) || '[]'); return Array.isArray(a) ? a : []; }
  catch (e) { return []; }
}
function saveSearchArchive(list) {
  try { localStorage.setItem(P0_ARCHIVE_LS, JSON.stringify((list || []).slice(0, 30))); } catch (e) {}
}
function recordSearchArchive(topic, ret) {
  if (!ret || typeof ret !== 'object') return;
  const list = loadSearchArchive();
  const t = String(topic || ret.query || '').trim() || '（未命名检索）';
  const nums = (ret.patents || []).map(p => String(p.number || '')).filter(Boolean);
  const prev = list.find(x => x && x.topic === t && x.domain === currentDomain);
  const rec = {
    id: 'S-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1000),
    at: p0NowIso(), topic: t, domain: currentDomain, query: String(ret.query || t),
    source: String(ret.source || ''), live: !!ret.live, fromSeed: !!ret.fromSeed,
    ok: ret.ok !== false, count: nums.length, numbers: nums,
    plan: p0LastPlan ? { zhTerms: p0LastPlan.zhTerms, enTerms: p0LastPlan.enTerms, ipcTerms: p0LastPlan.ipcTerms } : null,
    compare: prev ? {
      prevId: prev.id, prevCount: prev.count, countDelta: nums.length - prev.count,
      added: nums.filter(n => (prev.numbers || []).indexOf(n) < 0),
      removed: (prev.numbers || []).filter(n => nums.indexOf(n) < 0)
    } : null
  };
  list.unshift(rec);
  saveSearchArchive(list);
  renderSearchArchive();
}
function renderSearchArchive() {
  const box = p0El('searchArchiveList');
  const badge = p0El('searchArchiveBadge');
  if (!box) return;
  const list = loadSearchArchive();
  if (badge) badge.textContent = list.length + ' 条';
  if (!list.length) {
    box.innerHTML = '<div class="empty-state" style="padding:18px">暂无检索档案。每次在「专利检索分析」执行检索会自动记录（主题、来源、命中数与专利清单），可重跑对比差异。</div>';
    return;
  }
  box.innerHTML = '<table class="mini-table"><thead><tr><th>时间</th><th>检索主题</th><th>来源 / 命中</th><th>与上次相比</th><th>操作</th></tr></thead><tbody>' +
    list.map(r => {
      let cmp = '首次记录';
      if (r.compare) {
        const c = r.compare;
        cmp = '数量 ' + (c.countDelta >= 0 ? '+' : '') + c.countDelta + '；新增 ' + (c.added || []).length + '、减少 ' + (c.removed || []).length;
      }
      return '<tr><td>' + esc(String(r.at || '').slice(0, 16).replace('T', ' ')) + '</td>' +
        '<td>' + esc(String(r.topic || '').slice(0, 36)) + '</td>' +
        '<td>' + esc((r.live ? '实时' : (r.fromSeed ? '内置库' : '检索')) + ' · ' + r.count + ' 件') + '</td>' +
        '<td>' + esc(cmp) + '</td>' +
        '<td><button class="btn sm ghost" onclick="rerunArchive(\'' + esc(r.id) + '\')">重跑</button> ' +
        '<button class="btn sm ghost" onclick="deleteArchive(\'' + esc(r.id) + '\')">删除</button></td></tr>';
    }).join('') + '</tbody></table>' +
    '<div class="file-note">检索档案只保存在当前浏览器；重跑同一主题后会自动与上一条同主题记录对比并在「与上次相比」显示差异（件数增减、新增/减少的专利号）。</div>';
}
function rerunArchive(id) {
  const list = loadSearchArchive();
  const rec = list.find(x => x.id === id);
  if (!rec) { toast('未找到该条档案'); return; }
  switchView('search');
  const el = p0El('searchTopic');
  if (el) el.value = rec.topic;
  if (rec.plan) {
    const plan = buildQueryPlan(rec.topic, rec.domain || currentDomain);
    plan.zhTerms = rec.plan.zhTerms || plan.zhTerms;
    plan.enTerms = rec.plan.enTerms || plan.enTerms;
    plan.ipcTerms = rec.plan.ipcTerms || plan.ipcTerms;
    p0LastPlan = plan;
    const pt = p0El('searchPlanText'); if (pt) pt.value = plan.text;
  }
  toast('已按档案中的主题与检索词重跑，完成后可在档案里看到与上次的差异');
  runSearch();
}
function deleteArchive(id) {
  const list = loadSearchArchive().filter(x => x.id !== id);
  saveSearchArchive(list); renderSearchArchive();
}
function clearSearchArchive() {
  if (!loadSearchArchive().length) { toast('检索档案为空'); return; }
  saveSearchArchive([]); renderSearchArchive(); toast('已清空检索档案');
}
function exportSearchArchive() {
  const list = loadSearchArchive();
  if (!list.length) { toast('检索档案为空'); return; }
  p0DownloadText(JSON.stringify({ exportedAt: p0NowIso(), archives: list }, null, 2),
    '专利检索档案_' + p0Day() + '.json', 'application/json');
  toast('已导出检索档案 JSON');
}

/* ============================================================
   四、三性评估（检索侧）
   ============================================================ */
function runAssessment() {
  const topic = valOf('searchTopic');
  if (!topic) { toast('请先填写技术主题 / 检索需求'); return; }
  const planTxt = valOf('searchPlanText') || (buildQueryPlan(topic, currentDomain).text);
  const feats = valOf('assessFeatures');
  const box = p0El('assessResultBox');
  if (box) box.style.display = '';
  const content = '检索主题：' + topic +
    '\n检索词方案：\n' + planTxt +
    '\n\n【待评估技术方案 / 权利要求要点】\n' + (feats || '（用户未单独提供权利要求要点，请按检索主题对应的技术方案评估，特征界定中标注「待确认」）') +
    '\n\n请基于检索到的真实专利输出《三性评估报告》（六节），所有结论标注依据来源；检索 0 件时不得编造对比文件。';
  callAI('assessment', content, 'assessBtn', 'assessResult', 'assessMeta', 'assessResultBox');
}

/* ============================================================
   五、确定性形式自检清单（不依赖模型）
   ============================================================ */
function p0SplitTopSections(text) {
  const lines = String(text || '').split('\n');
  const out = [];
  let cur = null, inCode = false;
  lines.forEach(line => {
    if (/^```/.test(line.trim())) { inCode = !inCode; if (cur) cur.lines.push(line); return; }
    const m = !inCode && line.match(/^#\s+(.+?)\s*$/);
    if (m) {
      if (cur) out.push(cur);
      cur = { title: m[1].trim(), lines: [] };
    } else if (cur) cur.lines.push(line);
  });
  if (cur) out.push(cur);
  return out.map(x => ({ title: x.title, body: x.lines.join('\n').trim() }));
}
function p0FindSection(sections, re) {
  const s = (sections || []).find(x => re.test(x.title));
  return s ? s.body : '';
}
function p0ParseClaims(claimsBody) {
  const items = [];
  let cur = null;
  String(claimsBody || '').split('\n').forEach(line => {
    const m = line.match(/^\s*(\d{1,2})\s*[.、．]\s*(.+)$/);
    if (m) {
      if (cur) items.push(cur);
      cur = { num: Number(m[1]), text: m[2].trim() };
    } else if (cur && line.trim()) {
      cur.text += '\n' + line.trim();
    }
  });
  if (cur) items.push(cur);
  return items;
}
function runFormalCheck(text) {
  const src = String(text || '');
  const items = [];
  const add = (rule, level, msg, excerpt) => items.push({ rule, level, msg, excerpt: shorten(excerpt || '', 80) });
  const secs = p0SplitTopSections(src);
  const claimsBody = p0FindSection(secs, /权利要求书/);
  const specBody = p0FindSection(secs, /^说明书/);
  const abstractBody = p0FindSection(secs, /摘要/);
  const avoidBody = p0FindSection(secs, /检索比对与避让说明/);
  const claims = p0ParseClaims(claimsBody);

  // QA01 占位符残留
  const ph = src.match(/……|<[^<>\n]{1,14}>|\bxxx\b|步骤一|模块一/g);
  if (ph) add('QA01', 'error', '出现占位符或模板词：' + Array.from(new Set(ph)).join('、'), ph[0]);
  // QA02 商业宣传用语
  const buzz = src.match(/世界领先|国际领先|国内领先|行业第一|最佳|最好|唯一|填补空白|革命性|颠覆性|百分之百|100%有效|疗效显著优于/g);
  if (buzz) add('QA02', 'error', '出现商业宣传/绝对化用语：' + Array.from(new Set(buzz)).join('、') + '（专利文件中易被要求删除）', buzz[0]);
  // QA03 摘要字数
  if (!abstractBody) add('QA03', 'error', '缺少「# 摘要」一节', '');
  else {
    const len = abstractBody.replace(/[#*`>\-\|\s]/g, '').length;
    if (len > 300) add('QA03', 'error', '摘要 ' + len + ' 字，超过 300 字上限（' + len + ' 字）', abstractBody.slice(0, 40));
  }
  // QA04 权利要求编号连续
  if (!claimsBody) add('QA04', 'error', '缺少「# 权利要求书」一节', '');
  else if (!claims.length) add('QA04', 'error', '未解析到编号形式的权利要求（示例：「1. 一种…」）', claimsBody.slice(0, 40));
  else {
    const nums = claims.map(c => c.num);
    for (let i = 0; i < nums.length; i++) {
      if (nums[i] !== i + 1) { add('QA04', 'error', '权利要求编号不连续：第 ' + (i + 1) + ' 项编号为 ' + nums[i], '第 ' + (i + 1) + ' 项'); break; }
    }
  }
  // QA05/06/07/08 逐项
  const multiRefs = {};
  claims.forEach(c => {
    const refs = [];
    const re = /权利要求\s*(\d+)(?:\s*(?:或|、|至|-|~|—)\s*(\d+))?/g;
    let m;
    while ((m = re.exec(c.text)) !== null) refs.push(Number(m[1]));
    const multi = /权利要求\s*\d+\s*(?:或|、|至|-|~|—)\s*\d+/.test(c.text);
    if (c.num > 1) {
      const bad = refs.filter(n => n >= c.num);
      if (!refs.length) add('QA05', 'warn', '从属权利要求 ' + c.num + ' 未见引用关系（应写明「根据权利要求X所述…」）', c.text.slice(0, 50));
      else if (bad.length) add('QA05', 'error', '权利要求 ' + c.num + ' 引用了在后或自身编号（' + bad.join('、') + '）', c.text.slice(0, 50));
      if (multiRefs[c.num]) { /* 后向检查由下方统一处理 */ }
      multiRefs[c.num] = multi;
    }
    if (multi && c.num > 1) {
      const refNums = [];
      for (let i = 1; i <= c.num; i++) { if (new RegExp('权利要求\\s*' + i + '(?:\\D|$)').test(c.text) && i < c.num) refNums.push(i); }
      refNums.forEach(n => { if (multiRefs[n]) add('QA06', 'error', '权利要求 ' + c.num + ' 为多项从属权利要求，却引用了同样多项引用的权利要求 ' + n, c.text.slice(0, 50)); });
    }
    if (/如说明书[^，。]{0,8}所述|参见说明书|见说明书|详见说明书/.test(c.text)) add('QA07', 'error', '权利要求 ' + c.num + ' 引用了说明书（权利要求应清楚限定，不得用「如说明书所述」代替）', c.text.slice(0, 50));
    const vague = c.text.match(/大约|约为|左右|等等|之类|基本上|必要时/g);
    if (vague) add('QA07', 'warn', '权利要求 ' + c.num + ' 含不清楚用语：' + Array.from(new Set(vague)).join('、'), c.text.slice(0, 50));
    const dots = (c.text.match(/。/g) || []).length;
    if (dots > 1) add('QA08', 'error', '权利要求 ' + c.num + ' 一项中出现 ' + dots + ' 个句号（一项权利要求只应在结尾用 1 个句号）', c.text.slice(0, 50));
    else if (dots === 0) add('QA08', 'warn', '权利要求 ' + c.num + ' 结尾缺少句号', c.text.slice(0, 50));
    if (/【待补充/.test(c.text)) add('QA13', 'warn', '权利要求 ' + c.num + ' 中含【待补充】，提交前需补全', c.text.slice(0, 50));
  });
  // QA09 附图一致性
  const figRefs = Array.from(new Set((src.match(/图\s*(\d+)/g) || []).map(x => Number(String(x).replace(/\D/g, ''))).filter(Boolean))).sort((a, b) => a - b);
  let figData = [];
  try { figData = (typeof parseFigureData === 'function') ? (parseFigureData(src) || []) : []; } catch (e) { figData = []; }
  if (!figData.length && figRefs.length) add('QA09', 'warn', '正文引用了图 ' + figRefs.join('、') + '，但未解析到结构化【附图数据】（可能未输出附图数据块）', figRefs.map(n => '图' + n).join('、'));
  if (figData.length && figRefs.length) {
    const maxRef = Math.max.apply(null, figRefs);
    const maxFig = figData.length;
    if (maxRef > maxFig) add('QA09', 'error', '正文引用了图' + maxRef + '，但附图数据只有 ' + maxFig + ' 幅', '图' + maxRef);
  }
  // QA10 说明书正文篇幅
  if (specBody) {
    const len = specBody.replace(/[#*`>\-\|\s]/g, '').length;
    if (len < 1800) add('QA10', 'warn', '说明书正文约 ' + len + ' 字，少于 1800 字（实施例可能不充分）', '');
    if (!/具体实施方式/.test(specBody)) add('QA11', 'error', '说明书缺少「具体实施方式」小节', '');
    if (!/技术领域/.test(specBody)) add('QA11', 'error', '说明书缺少「技术领域」小节', '');
    if (/【参考建议/.test(specBody)) add('QA12', 'error', '说明书正文中混入了【参考建议】内容（示例数据/参考附图不得写进说明书冒充真实数据）', (specBody.match(/.{0,20}【参考建议】.{0,20}/) || [''])[0]);
  } else if (claimsBody) add('QA11', 'error', '缺少「# 说明书」一节', '');
  // QA14 检索比对与避让说明
  const hasPatents = !!(window._lastDraftRetrieval && window._lastDraftRetrieval.patents && window._lastDraftRetrieval.patents.length);
  if (hasPatents && !avoidBody) add('QA14', 'warn', '本次已检索到专利，但正文缺少《检索比对与避让说明》一节', '');
  if (hasPatents && avoidBody && !/[A-Z]{2}\s*\d{4,}/.test(avoidBody)) add('QA14', 'warn', '《检索比对与避让说明》中未检出真实专利号，请核对是否逐件列出', '');
  // 统计
  const errs = items.filter(x => x.level === 'error').length;
  const warns = items.filter(x => x.level === 'warn').length;
  return { items, errors: errs, warnings: warns, total: items.length, checkedAt: p0NowIso() };
}
function p0QaHtml(rep) {
  if (!rep || !rep.items.length) {
    return '<div class="suggest-card"><div class="sc-head"><span class="sc-flag ok">全部通过</span><b>形式自检未发现规则命中项</b></div>' +
      '<div class="sc-note">规则覆盖：占位符、商业宣传语、摘要字数、权利要求编号/引用关系/引用基础/多项从属、单句号、附图引用一致、说明书篇幅与必要小节、参考建议混入、避让说明。形式检查通过不代表内容合法或可授权，须由代理师复核。</div></div>';
  }
  return '<div class="notice" style="margin:0 0 10px"><span class="ni">!</span><div><b>自检结果：' + rep.errors + ' 项错误 · ' + rep.warnings + ' 项提醒</b>。以下为确定性规则检查（不调用模型），逐条给出规则编号与原文位置。</div></div>' +
    '<table class="mini-table"><thead><tr><th>规则</th><th>级别</th><th>问题</th><th>原文位置</th></tr></thead><tbody>' +
    rep.items.map(it => '<tr><td>' + esc(it.rule) + '</td><td><span class="tier ' + (it.level === 'error' ? 'ref' : 'warn') + '">' + (it.level === 'error' ? '错误' : '提醒') + '</span></td>' +
      '<td>' + esc(it.msg) + '</td><td>' + esc(it.excerpt || '—') + '</td></tr>').join('') + '</tbody></table>';
}
function p0PaperRiskHtml() {
  const src = valOf('draftSource') || 'idea';
  const pub = valOf('draftPublished') || 'no';
  if (src !== 'paper') return '';
  const rows = [];
  if (pub === 'yes') rows.push('本条素材为论文/文献且用户勾选「已公开发表」：可能构成现有技术，影响新颖性（宽限期须按现行专利法及实施细则核对，由申请人/代理师确认）。');
  rows.push('客体风险自查：若涉及算法/软件，需说明是否解决技术问题、是否采用技术手段、是否产生技术效果（技术三要素）。');
  return '<div class="notice" style="margin:0 0 10px;border-color:var(--amber)"><span class="ni" style="background:var(--amber-soft);color:var(--amber)">!</span><div><b>论文/文献素材风险提示（须申请人确认）</b><ul style="margin:6px 0 0 18px">' +
    rows.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></div></div>';
}
function runDraftQa(silent) {
  const text = window._lastDraftText || cache['draftResult'] || '';
  if (!text) { if (!silent) toast('请先生成专利初稿'); return null; }
  const rep = runFormalCheck(text);
  window._lastQa = rep;
  const panel = p0El('draftQaPanel');
  const box = p0El('draftQaBox');
  const badge = p0El('draftQaBadge');
  if (panel) panel.style.display = '';
  if (box) box.innerHTML = p0PaperRiskHtml() + p0QaHtml(rep);
  if (badge) badge.textContent = rep.total ? (rep.errors + ' 错 · ' + rep.warnings + ' 提醒') : '通过';
  if (!silent) toast('形式自检完成：' + rep.errors + ' 项错误，' + rep.warnings + ' 项提醒');
  return rep;
}
function renderDraftQaAuto(text) {
  const panel = p0El('draftQaPanel');
  if (panel && text) runDraftQa(true);
}
function exportQaJson() {
  const rep = window._lastQa || runDraftQa(true);
  if (!rep) { toast('请先生成专利初稿并运行自检'); return; }
  p0DownloadText(JSON.stringify(rep, null, 2), '形式自检报告_' + p0Day() + '.json', 'application/json');
  toast('已导出自检报告 JSON');
}

/* ============================================================
   六、DOCX 生成与申请文件导出（零依赖）
   ============================================================ */
const P0_CRC_TABLE = (function () {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function p0Crc32(u8) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = P0_CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function p0Utf8(str) { return new TextEncoder().encode(String(str)); }
function p0ZipStore(entries) {
  // entries: [{ name, data: Uint8Array }]，仅存储不压缩（Word 可正常打开）
  const chunks = [];
  const central = [];
  let offset = 0;
  entries.forEach(en => {
    const name = p0Utf8(en.name);
    const data = en.data;
    const crc = p0Crc32(data);
    const lh = new Uint8Array(30 + name.length);
    const dv = new DataView(lh.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0x0800, true);
    dv.setUint16(8, 0, true);
    dv.setUint16(10, 0, true);
    dv.setUint16(12, 0, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, data.length, true);
    dv.setUint32(22, data.length, true);
    dv.setUint16(26, name.length, true);
    dv.setUint16(28, 0, true);
    lh.set(name, 30);
    chunks.push(lh, data);
    const ch = new Uint8Array(46 + name.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(name, 46);
    central.push(ch);
    offset += lh.length + data.length;
  });
  let centralSize = 0;
  central.forEach(c => { centralSize += c.length; });
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  let total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  chunks.forEach(c => { out.set(c, pos); pos += c.length; });
  central.forEach(c => { out.set(c, pos); pos += c.length; });
  out.set(eocd, pos);
  return out;
}
function p0XmlEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function p0DocxPara(text, style) {
  const st = style || 'p';
  const sz = st === 'title' ? 36 : st === 'h1' ? 32 : st === 'h2' ? 26 : 21;
  const bold = (st === 'title' || st === 'h1' || st === 'h2') ? '<w:b/>' : '';
  const jc = st === 'title' ? '<w:jc w:val="center"/>' : '';
  const spacing = st === 'h1' ? '<w:spacing w:before="240" w:after="120"/>' : st === 'h2' ? '<w:spacing w:before="160" w:after="80"/>' : '<w:spacing w:after="60"/>';
  const runs = String(text == null ? '' : text).split('\n').map(line =>
    '<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/>' +
    bold + '<w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/></w:rPr>' +
    '<w:t xml:space="preserve">' + p0XmlEsc(line) + '</w:t></w:r>').join('<w:r><w:br/></w:r>');
  return '<w:p><w:pPr>' + spacing + jc + '</w:pPr>' + runs + '</w:p>';
}
function p0DocxPageBreak() {
  return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
}
function p0BuildDocxBytes(blocks) {
  // blocks: [{ type: 'title'|'h1'|'h2'|'p'|'pagebreak', text }]
  let bodyXml = '';
  blocks.forEach(b => {
    if (b.type === 'pagebreak') bodyXml += p0DocxPageBreak();
    else bodyXml += p0DocxPara(b.text, b.type || 'p');
  });
  const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body>' + bodyXml +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>' +
    '</w:body></w:document>';
  const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';
  return p0ZipStore([
    { name: '[Content_Types].xml', data: p0Utf8(ct) },
    { name: '_rels/.rels', data: p0Utf8(rels) },
    { name: 'word/document.xml', data: p0Utf8(doc) }
  ]);
}
function p0MarkdownToBlocks(text, opts) {
  const o = opts || {};
  const blocks = [];
  let inCode = false;
  const lines = String(text || '').split('\n');
  lines.forEach(line => {
    const t = line.replace(/\s+$/, '');
    if (/^```/.test(t.trim())) { inCode = !inCode; return; }
    if (!inCode) {
      if (/^---+$/.test(t.trim())) return;
      if (/^\|[\s:|-]+\|$/.test(t.trim())) return;
      const h = t.match(/^(#{1,3})\s+(.*)$/);
      if (h) {
        const lv = h[1].length;
        const st = lv === 1 ? 'title' : (lv === 2 ? 'h1' : 'h2');
        if (lv === 1 && o.pageBreakOnH1 && blocks.length) blocks.push({ type: 'pagebreak' });
        blocks.push({ type: st, text: h[2].trim() });
        return;
      }
      if (/^>\s?/.test(t)) { if (t.replace(/^>\s?/, '').trim()) blocks.push({ type: 'p', text: t.replace(/^>\s?/, '') }); return; }
      if (!t.trim()) return;
      if (/^\s*\|/.test(t)) {
        blocks.push({ type: 'p', text: t.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(x => x.trim()).join(' ｜ ') });
        return;
      }
    }
    if (t.trim()) blocks.push({ type: 'p', text: t.trim() });
    else if (inCode) blocks.push({ type: 'p', text: '' });
  });
  return blocks;
}
function p0DraftParts(text) {
  const secs = p0SplitTopSections(text);
  const pick = re => { const s = secs.find(x => re.test(x.title)); return s ? s : null; };
  const claims = pick(/权利要求书/);
  const spec = pick(/^说明书/);
  const abstr = pick(/摘要/);
  const risk = pick(/公开状态与风险评估/);
  const avoid = pick(/检索比对与避让说明/);
  const refSug = pick(/参考建议/);
  const writeNote = pick(/撰写说明/);
  const figData = (function () { try { return (typeof parseFigureData === 'function') ? (parseFigureData(text) || []) : []; } catch (e) { return []; } })();
  return { secs, claims, spec, abstr, risk, avoid, refSug, writeNote, figData };
}
function p0FigureCaption(fig, idx) {
  const type = (fig && fig.type) === 'block' ? '框图' : '流程图';
  return '图' + (idx + 1) + '  ' + (fig && fig.title ? fig.title : '（' + type + '）') + '（' + type + '）';
}
function p0ApplicationBlocks(text) {
  const p = p0DraftParts(text);
  const blocks = [];
  const pushSec = (sec, fallbackTitle) => {
    if (sec && sec.body) {
      blocks.push({ type: 'title', text: sec.title });
      p0MarkdownToBlocks(sec.body, { pageBreakOnH1: false }).forEach(b => blocks.push(b));
    } else if (fallbackTitle) {
      blocks.push({ type: 'title', text: fallbackTitle });
      blocks.push({ type: 'p', text: '（本次初稿未包含该部分，请补充）' });
    }
  };
  pushSec(p.claims, '权利要求书');
  blocks.push({ type: 'pagebreak' });
  pushSec(p.spec, '说明书');
  blocks.push({ type: 'pagebreak' });
  pushSec(p.abstr, '摘要');
  blocks.push({ type: 'pagebreak' });
  blocks.push({ type: 'title', text: '说明书附图' });
  if (p.figData && p.figData.length) {
    p.figData.forEach((f, i) => blocks.push({ type: 'p', text: p0FigureCaption(f, i) + '：' + ((f.items || []).join(' → ') || '') }));
    blocks.push({ type: 'p', text: '（附图图形见同目录 SVG 文件；嵌入 Word 的图形需人工确认后插入。）' });
  } else {
    blocks.push({ type: 'p', text: '（本次未解析到结构化附图数据。如使用「参考建议附图」，须人工确认或替换后才可提交。）' });
  }
  return blocks;
}
function p0WriteNoteBlocks(text) {
  const p = p0DraftParts(text);
  const blocks = [];
  blocks.push({ type: 'title', text: '专利撰写说明（内部审阅用，不随申请文件提交）' });
  blocks.push({ type: 'p', text: '生成时间：' + new Date().toLocaleString('zh-CN', { hour12: false }) + '　领域：' + CFG.domains[currentDomain].label });
  const pushBody = (sec) => {
    if (!sec || !sec.body) return;
    blocks.push({ type: 'h1', text: sec.title });
    p0MarkdownToBlocks(sec.body, { pageBreakOnH1: false }).forEach(b => blocks.push(b));
  };
  // 风险与撰写说明
  if (p.risk) { pushBody(p.risk); blocks.push({ type: 'p', text: '' }); }
  const srcType = valOf('draftSource') || 'idea';
  if (srcType === 'paper') {
    blocks.push({ type: 'h1', text: '公开与客体风险提示（需申请人确认）' });
    blocks.push({ type: 'p', text: '素材类型：论文/文献；已公开发表：' + (valOf('draftPublished') === 'yes' ? '是（用户勾选）' : '否/未确认') + '。' });
    blocks.push({ type: 'p', text: '提示：已公开发表的论文可能构成现有技术，影响新颖性；宽限期须按现行专利法及实施细则核对，由申请人/代理师确认。涉及算法/软件的，请核对是否解决技术问题、是否采用技术手段、是否产生技术效果。' });
    blocks.push({ type: 'p', text: '' });
  }
  // 撰写说明原文 / 避让说明 / 参考建议
  if (p.writeNote) pushBody(p.writeNote);
  if (p.avoid) { blocks.push({ type: 'h1', text: '检索比对与避让说明' }); p0MarkdownToBlocks(p.avoid.body, { pageBreakOnH1: false }).forEach(b => blocks.push(b)); }
  // 待补充清单
  const pending = p0ExtractPending(text);
  blocks.push({ type: 'h1', text: '待补充清单' });
  if (pending.length) pending.forEach((x, i) => blocks.push({ type: 'p', text: (i + 1) + '. ' + x }));
  else blocks.push({ type: 'p', text: '（未检出【待补充】标记；请人工核对实验数据、附图与参数是否完整。）' });
  // 自检结果
  const rep = window._lastQa || runFormalCheck(text);
  blocks.push({ type: 'h1', text: '形式自检结果（确定性规则）' });
  if (rep.items.length) rep.items.forEach(it => blocks.push({ type: 'p', text: '[' + it.rule + '][' + (it.level === 'error' ? '错误' : '提醒') + '] ' + it.msg + (it.excerpt ? '　｜　' + it.excerpt : '') }));
  else blocks.push({ type: 'p', text: '全部通过（形式检查通过不代表内容合法或可授权）。' });
  // 参考建议确认状态
  if (typeof draftReview !== 'undefined' && draftReview) {
    blocks.push({ type: 'h1', text: '参考建议确认状态' });
    blocks.push({ type: 'p', text: '数据示例：' + draftStatusLabel(draftReview.dataStatus || 'pending') + '；参考附图：' + draftStatusLabel(draftReview.figStatus || 'pending') + '；避让比对人工核对：' + (draftReview.avoidConfirm ? '已核对' : '未核对') });
  }
  blocks.push({ type: 'h1', text: '声明' });
  blocks.push({ type: 'p', text: '本文件为 AI 辅助生成的内部审阅材料，不构成法律意见；参考建议（数据示例、参考附图）不是真实实验数据或已确认附图，正式提交前须由申请人/专利代理师确认、编辑或替换。' });
  return blocks;
}
function exportApplicationDocx() {
  const text = window._lastDraftText || cache['draftResult'] || '';
  if (!text) { toast('请先生成专利初稿'); return; }
  try {
    const bytes = p0BuildDocxBytes(p0ApplicationBlocks(text));
    p0DownloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
      '专利申请文件_四件套_' + CFG.domains[currentDomain].label + '_' + p0Day() + '.docx');
    toast('已导出申请文件 DOCX（权利要求书 / 说明书 / 摘要 / 说明书附图）');
  } catch (e) {
    toast('DOCX 导出失败：' + e.message);
  }
}
function exportWriteNoteDocx() {
  const text = window._lastDraftText || cache['draftResult'] || '';
  if (!text) { toast('请先生成专利初稿'); return; }
  try {
    const bytes = p0BuildDocxBytes(p0WriteNoteBlocks(text));
    p0DownloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
      '专利申请_撰写说明_' + CFG.domains[currentDomain].label + '_' + p0Day() + '.docx');
    toast('已导出撰写说明 DOCX（内部审阅用，不随申请文件提交）');
  } catch (e) {
    toast('撰写说明导出失败：' + e.message);
  }
}
function printApplicationPdf() {
  const text = window._lastDraftText || cache['draftResult'] || '';
  if (!text) { toast('请先生成专利初稿'); return; }
  const blocks = p0ApplicationBlocks(text);
  let bodyHtml = '';
  blocks.forEach(b => {
    if (b.type === 'pagebreak') bodyHtml += '<div class="pb"></div>';
    else if (b.type === 'title') bodyHtml += '<h1 class="ttl">' + esc(b.text) + '</h1>';
    else if (b.type === 'h1') bodyHtml += '<h2>' + esc(b.text) + '</h2>';
    else if (b.type === 'h2') bodyHtml += '<h3>' + esc(b.text) + '</h3>';
    else bodyHtml += '<p>' + esc(b.text) + '</p>';
  });
  const html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>专利申请文件（打印 / 另存为 PDF）</title>' +
    '<style>@page{size:A4;margin:22mm 20mm}body{font-family:"SimSun","Songti SC",serif;font-size:12pt;line-height:1.75;color:#000}' +
    'h1.ttl{text-align:center;font-size:16pt;margin:18pt 0 12pt}h2{font-size:14pt;margin:12pt 0 6pt}h3{font-size:12pt;margin:8pt 0 4pt}' +
    'p{margin:4pt 0;white-space:pre-wrap;text-indent:2em}.pb{page-break-after:always;height:0}.tip{font-family:sans-serif;font-size:10pt;color:#555;text-align:center;margin-bottom:10pt}@media print{.tip{display:none}}</style></head><body>' +
    '<div class="tip">在打印对话框选择「另存为 PDF」即可保存为 PDF 文件（此提示打印时不显示）。</div>' + bodyHtml + '</body></html>';
  const w = window.open('', '_blank');
  if (!w) { toast('浏览器阻止了新窗口，请允许弹出窗口后重试'); return; }
  w.document.write(html);
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 300);
}

/* ============================================================
   七、交底与挖掘模块（交底书 / 权利要求树）
   ============================================================ */
function p0ExtractPending(text) {
  const out = [];
  const push = s => { const t = String(s || '').replace(/^[\s\-*•]+/, '').replace(/^\d+[.、)]\s*/, '').trim(); if (t && out.indexOf(t) < 0) out.push(t); };
  const re = /【待补充[：:]?([^】]*)】/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    const detail = (m[1] || '').trim();
    if (detail) push('【待补充：' + detail + '】');
    else push('【待补充】');
  }
  const sec = /##\s*待补充清单\s*\n([\s\S]*?)(?=\n##\s|\n#\s|$)/.exec(String(text || ''));
  if (sec) {
    sec[1].split('\n').forEach(line => {
      const t = line.replace(/^[\s\-*•]+/, '').replace(/^\d+[.、)]\s*/, '').trim();
      if (t && !/^（.*）$/.test(t) && !/^无/.test(t)) {
        if (!out.some(x => x.indexOf(t) >= 0 || t.indexOf(x) >= 0)) push(t);
      }
    });
  }
  return out.slice(0, 40);
}
function renderPrepGaps(text) {
  const list = p0ExtractPending(text || '');
  const box = p0El('prepExtraBox');
  const g = p0El('prepGapBox');
  if (!box || !g) return;
  box.style.display = '';
  g.innerHTML = list.length
    ? '<div class="notice" style="margin:0 0 10px"><span class="ni">i</span><div>共检出 <b>' + list.length + '</b> 项缺口（来自交底书中的【待补充】与「待补充清单」）；这些内容须由发明人补充，平台不会自动编造。</div></div>' +
      '<table class="mini-table"><thead><tr><th>#</th><th>待补充事项</th></tr></thead><tbody>' +
      list.map((x, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(x) + '</td></tr>').join('') + '</tbody></table>'
    : '<div class="empty-state" style="padding:16px">未检出【待补充】标记。请人工核对参数、实测数据、附图是否完整（不出现标记不等于材料齐全）。</div>';
}
function p0ParseClaimTree(text) {
  const s = String(text || '');
  let cand = '';
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (m) cand = m[1];
  else {
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) cand = s.slice(a, b + 1);
  }
  if (!cand) return null;
  try {
    const obj = JSON.parse(cand);
    if (!obj || typeof obj !== 'object' || !obj.root) return null;
    const root = obj.root;
    if (typeof root !== 'object' || !Array.isArray(root.features)) return null;
    return obj;
  } catch (e) { return null; }
}
function p0TreeHtml(node, depth) {
  if (!node) return '';
  const pad = 'padding-left:' + (depth * 18) + 'px';
  const feats = Array.isArray(node.features) ? node.features : [];
  let h = '<div class="tree-node" style="' + pad + '"><b>' + esc(node.id || '?') + '. ' + esc(node.name || node.type || '权利要求') + '</b>' +
    (node.type ? ' <span class="tier ok">' + esc(node.type) + '</span>' : '') +
    (node.limitation ? '<div class="tree-lim">限定：' + esc(node.limitation) + '</div>' : '') +
    (feats.length ? '<ul class="tree-feats">' + feats.map(f => '<li>' + esc(f) + '</li>').join('') + '</ul>' : '') + '</div>';
  (Array.isArray(node.children) ? node.children : []).forEach(ch => { h += p0TreeHtml(ch, depth + 1); });
  return h;
}
function renderClaimTree(text) {
  const obj = p0ParseClaimTree(text);
  const box = p0El('prepTreeExtraBox');
  const extra = p0El('prepTreeExtra');
  const res = p0El('prepTreeResult');
  if (!obj) {
    if (box && extra) {
      box.style.display = '';
      extra.innerHTML = '<div class="notice" style="border-color:var(--amber)"><span class="ni">i</span><div>模型未按 JSON 格式输出，无法生成结构化树；上方为原文，请重试或参考离线规则引擎结果。</div></div>';
    }
    return;
  }
  if (res) {
    res.innerHTML = '<div class="suggest-card"><div class="sc-head"><span class="sc-flag ok">权利要求树</span><b>' + esc(obj.title || '（未命名）') + '</b>' +
      '<span class="tier ok">' + esc((obj.root && obj.root.type) || '独立权利要求') + '</span></div>' + p0TreeHtml(obj.root, 0) + '</div>';
  }
  if (box && extra) {
    box.style.display = '';
    const special = Array.isArray(obj.specialClaims) ? obj.specialClaims : [];
    const pend = Array.isArray(obj.pending) ? obj.pending : [];
    extra.innerHTML = '<div class="suggest-card"><div class="sc-head"><span class="sc-flag">可并列 / 分案主题</span><b>specialClaims</b></div>' +
      (special.length ? '<ul style="margin:0 0 8px 18px">' + special.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<div class="file-note">未列出（可能为单一主题）。</div>') +
      '<div class="sc-head" style="margin-top:10px"><span class="sc-flag ref">待补充</span><b>pending</b></div>' +
      (pend.length ? '<ul style="margin:0 0 0 18px">' + pend.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<div class="file-note">无。</div>') +
      '</div>';
  }
}
function p0PrepTitle() { return valOf('prepTitle') || valOf('draftTitle'); }
function p0PrepRule(kind, src) {
  const _si = String(src || '').indexOf('【技术材料】');
  const mat = (_si >= 0 ? String(src || '').slice(_si + 6) : String(src || '')).trim();
  const st = valOf('prepSourceType') || 'idea';
  const lines = mat.split(/\n|[；;。]/).map(x => x.replace(/^\s*(步骤|S)\s*\d+\s*[:：.、]?\s*/i, '').trim()).filter(x => x.length >= 4);
  const pending = [];
  if (!mat) pending.push('未提供技术材料：请补充技术方案、论文或项目文档文本');
  if (mat && !/\d/.test(mat)) pending.push('材料中未出现参数或数值：需补充关键参数范围与实测数据');
  if (!/图|流程|结构/.test(mat)) pending.push('缺少附图信息：需补充流程图/框图或正式附图');
  if (st === 'paper') pending.push('需申请人确认论文是否已公开发表（预印本/会议），并核对宽限期与客体问题');
  const stamp = new Date().toLocaleString('zh-CN', { hour12: false });
  if (kind === 'disclosure') {
    const head = '> **离线规则引擎输出 · 技术交底书框架** · ' + stamp + '\n> 仅由确定性规则从您的材料整理为十节框架，未调用大模型；材料未提及的内容以【待补充】标注，未编造。\n\n';
    return head + '# 技术交底书\n## 一、发明名称\n' + (p0PrepTitle() || '【待补充：发明名称】') +
      '\n## 二、技术领域\n' + CFG.domains[currentDomain].fullName + '领域\n' +
      '\n## 三、背景技术\n【待补充：现有技术的具体缺陷（只使用您的材料，不得编造专利号）】\n' +
      '\n## 四、发明目的\n【待补充：要解决的技术问题】\n' +
      '\n## 五、技术方案\n' + (lines.length ? lines.map((x, i) => (i + 1) + '. ' + x).join('\n') : '【待补充：技术方案步骤/组成】') + '\n' +
      '\n## 六、有益效果\n【待补充：效果数据及测定方法】\n' +
      '\n## 七、核心公式与算法\n' + (/公式|算法|模型|计算|回归/.test(mat) ? '【待补充：公式与变量定义（材料中提及算法但未给出公式细节）】' : '无（材料未涉及）') + '\n' +
      '\n## 八、具体实施方式\n' + (/\d/.test(mat) ? '见第五节所列材料内容；【待补充：实施例参数与对照设置】' : '【待补充：至少一个实施例及参数】') + '\n' +
      '\n## 九、附图说明\n【待补充：图1 流程图 / 框图（可先在「初稿生成」获取参考建议附图）】\n' +
      '\n## 十、与现有技术的区别\n【待补充：逐条列区别技术特征（需结合检索对比文件）】\n' +
      '\n## 待补充清单\n' + pending.map((x, i) => (i + 1) + '. 【待补充：' + x + '】').join('\n');
  }
  // claimtree
  const feats = lines.slice(0, 6);
  const children = lines.slice(6, 10).map((x, i) => ({ id: String(i + 2), type: '从属权利要求', limitation: x, features: [x], children: [] }));
  const obj = {
    title: p0PrepTitle() || '（待拟发明名称）',
    root: {
      id: '1', type: '独立权利要求（方法）', name: '一种' + CFG.domains[currentDomain].fullName + '相关方法或产品',
      features: feats.length ? feats : ['【待补充：必要技术特征（请先填写技术材料）】'], children
    },
    specialClaims: /装置|系统|试剂盒|设备|存储介质/.test(mat) ? ['根据材料可能包含装置/试剂盒/系统等并列主题，需人工确认'] : [],
    pending: pending.concat(feats.length ? ['请人工核对独立权利要求必要技术特征是否过多/过少'] : [])
  };
  return '```json\n' + JSON.stringify(obj, null, 2) + '\n```';
}
function p0OnDone(kind, text, ret, userContent) {
  try {
    if (kind === 'disclosure') { renderPrepGaps(text); }
    else if (kind === 'claimtree') { renderClaimTree(text); }
    else if (kind === 'assessment') { /* 由检索分支负责展示 */ }
  } catch (e) { console.warn('p0OnDone', e); }
}
/* ============================================================
   七-2、交底素材文件导入（批量 / 多类型）与自动分析
   ============================================================ */
const P0_PREP_TYPES = {
  txt: { role: 'text', label: 'TXT' }, md: { role: 'text', label: 'MD' }, markdown: { role: 'text', label: 'MD' },
  log: { role: 'text', label: 'LOG' }, r: { role: 'text', label: 'R' }, py: { role: 'text', label: 'PY' },
  csv: { role: 'table', label: 'CSV' }, tsv: { role: 'table', label: 'TSV' },
  json: { role: 'data', label: 'JSON' }, xml: { role: 'data', label: 'XML' }, yaml: { role: 'data', label: 'YAML' }, yml: { role: 'data', label: 'YAML' },
  html: { role: 'markup', label: 'HTML' }, htm: { role: 'markup', label: 'HTML' },
  docx: { role: 'doc', label: 'Word' }, pdf: { role: 'pdf', label: 'PDF' }, xlsx: { role: 'table', label: 'Excel' },
  png: { role: 'image', label: 'PNG' }, jpg: { role: 'image', label: 'JPG' }, jpeg: { role: 'image', label: 'JPEG' },
  webp: { role: 'image', label: 'WEBP' }, bmp: { role: 'image', label: 'BMP' }, svg: { role: 'image', label: 'SVG' }
};
const P0_PREP_EXT_HINT = {
  doc: '旧版 .doc 无法直接解析，请在 Word 中另存为 .docx 或 PDF 后再导入',
  xls: '旧版 .xls 无法直接解析，请另存为 .xlsx 或 .csv 后再导入',
  ppt: '演示文稿 .ppt 不支持，请另存为 PDF 或复制文字粘贴',
  pptx: '演示文稿 .pptx 暂不支持，请另存为 PDF 或复制文字粘贴',
  zip: '压缩包请解压后，导入其中的文件', rar: '压缩包请解压后，导入其中的文件', '7z': '压缩包请解压后，导入其中的文件',
  tif: 'TIFF 图片暂不支持，请转为 PNG / JPG', tiff: 'TIFF 图片暂不支持，请转为 PNG / JPG',
  wps: 'WPS 文档请另存为 .docx 或 PDF', et: 'WPS 表格请另存为 .xlsx 或 CSV', dps: 'WPS 演示请另存为 PDF'
};
const P0_PREP_MAX_FILES = 20;
const P0_PREP_MAX_FILE = 8 * 1024 * 1024;
const P0_PREP_MAX_TOTAL = 30 * 1024 * 1024;
const P0_PREP_ROLE_LABEL = { text: '文本', table: '表格', data: '数据', markup: '网页', doc: 'Word 文档', pdf: 'PDF 文档', image: '图片' };
let p0PrepFiles = [];
let p0PrepAnalysis = null;
let p0PrepIdSeq = 0;
let p0PrepManualTimer = null;

function p0FmtSize(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(2) + ' MB';
}
function p0PrepExt(name) {
  const m = /\.[^.\\/]+$/.exec(String(name || ''));
  return m ? m[0].toLowerCase().slice(1) : '';
}
function p0DecodeTextBuffer(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf || []);
  if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) return { text: new TextDecoder('utf-8').decode(u8.subarray(3)), encoding: 'UTF-8 BOM' };
  if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) return { text: new TextDecoder('utf-16le').decode(u8.subarray(2)), encoding: 'UTF-16LE' };
  if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) return { text: new TextDecoder('utf-16be').decode(u8.subarray(2)), encoding: 'UTF-16BE' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(u8), encoding: 'UTF-8' }; } catch (e) { /* 非 UTF-8 */ }
  const encs = ['gb18030', 'gbk'];
  for (let i = 0; i < encs.length; i++) {
    try {
      const t = new TextDecoder(encs[i]).decode(u8);
      const bad = (t.match(/\uFFFD/g) || []).length;
      if (t && (bad === 0 || bad / Math.max(1, t.length) < 0.03)) return { text: t, encoding: encs[i].toUpperCase() };
    } catch (e) { /* 浏览器不支持该编码 */ }
  }
  return { text: new TextDecoder('utf-8').decode(u8), encoding: 'UTF-8（含无法识别字符）' };
}
function p0HtmlToText(html) {
  const s = String(html || '');
  try {
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(s, 'text/html');
      const bad = doc.querySelectorAll('script,style,noscript,template,svg');
      for (let i = 0; i < bad.length; i++) bad[i].remove();
      const body = doc.body;
      const t = body ? (body.innerText || body.textContent || '') : '';
      if (t) return String(t).replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    }
  } catch (e) { /* 回退正则 */ }
  return s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h\d|section)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function p0FileArrayBuffer(file) {
  if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    try {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('读取文件失败（文件可能已被移动或无权访问）'));
      r.readAsArrayBuffer(file);
    } catch (e) { reject(new Error('当前浏览器无法读取该文件')); }
  });
}
function p0FileToBase64(file) {
  if (typeof fileToBase64 === 'function') return fileToBase64(file);
  return new Promise((resolve, reject) => {
    try {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(new Error('读取文件失败'));
      r.readAsDataURL(file);
    } catch (e) { reject(new Error('当前浏览器无法读取该文件')); }
  });
}
function p0ImageInfo(file, ext) {
  return new Promise(resolve => {
    const done = info => resolve(info || {});
    try {
      const fr = new FileReader();
      fr.onload = () => {
        const dataUrl = String(fr.result || '');
        if (ext === 'svg') {
          try {
            const txt = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
            const wm = /<svg[^>]*\swidth\s*=\s*["']?([\d.]+)/i.exec(txt);
            const hm = /<svg[^>]*\sheight\s*=\s*["']?([\d.]+)/i.exec(txt);
            const vb = /viewBox\s*=\s*["']([\d.\s-]+)["']/i.exec(txt);
            let w = wm ? Math.round(Number(wm[1])) : 0, h = hm ? Math.round(Number(hm[1])) : 0;
            if ((!w || !h) && vb) { const p = vb[1].trim().split(/[\s,]+/); w = w || Math.round(Number(p[2]) || 0); h = h || Math.round(Number(p[3]) || 0); }
            return done({ dataUrl, width: w || 0, height: h || 0 });
          } catch (e) { return done({ dataUrl, width: 0, height: 0 }); }
        }
        if (typeof Image !== 'undefined') {
          const img = new Image();
          img.onload = () => done({ dataUrl, width: img.naturalWidth || img.width || 0, height: img.naturalHeight || img.height || 0 });
          img.onerror = () => done({ dataUrl, width: 0, height: 0 });
          img.src = dataUrl;
        } else done({ dataUrl, width: 0, height: 0 });
      };
      fr.onerror = () => done({});
      fr.readAsDataURL(file);
    } catch (e) { done({}); }
  });
}
function p0PrepBlockedLocal() {
  try {
    const loc = (typeof location !== 'undefined') ? location : null;
    if (!loc) return false;
    const host = String(loc.hostname || '').toLowerCase();
    // v3.24：本机页面（127.0.0.1 / localhost / file:// 直接双击打开 / 局域网 / 代理同源）都能访问本机 127.0.0.1:8787（Edge 实测 file:// 也可用）
    if (loc.protocol === 'file:') return false;
    if (!host || host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1') return false;
    if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
    const raw = (typeof CFG !== 'undefined' && CFG.apiBase) ? String(CFG.apiBase) : '';
    if (!raw || raw.charAt(0) === '/') return false;
    const m = /^https?:\/\/([^\/:]+)/i.exec(raw);
    if (!m) return false;
    // 公网页面：只有后端指向本机回环地址时才会被浏览器拦截；指向隧道/远程地址（?api=https://xxx.trycloudflare.com/...）时可用
    return /^(127\.0\.0\.1|localhost|\[?::1\]?)$/i.test(m[1]);
  } catch (e) { return false; }
}
function p0UpdatePrepEnvNote() {
  const el = p0El('prepEnvNote');
  if (!el) return;
  const blocked = p0PrepBlockedLocal();
  if (blocked) {
    const origin = (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : '本地文件';
    const tg = p0El('prepEnvOrigin'); if (tg) tg.textContent = origin;
    el.style.display = '';
  } else {
    el.style.display = 'none';
  }
}
async function p0ServerExtract(file) {
  let base = (typeof caseApiBase === 'function') ? caseApiBase() : '';
  if (!base && typeof CFG !== 'undefined' && CFG.apiBase && String(CFG.apiBase).charAt(0) === '/' && typeof location !== 'undefined') base = location.origin;
  if (!base) throw new Error('未配置本机代理地址，无法解析 PDF / Word / Excel；请运行 server/start.bat 后打开 http://127.0.0.1:8787/ 重试，或直接把文字粘贴到「技术材料」');
  if (p0PrepBlockedLocal()) {
    const origin = (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : '本地文件';
    throw new Error('当前页面（' + origin + '）是公网网页，浏览器安全策略禁止它访问本机 127.0.0.1:8787，因此 PDF 无法解析（扫描件还需要本机 OCR）。请在本机双击 server/start.bat，用自动打开的 http://127.0.0.1:8787/ 页面重新导入；Word / Excel / 文本 / 图片无需代理即可解析。');
  }
  const b64 = await p0FileToBase64(file);
  let ctl = null, timer = null;
  try {
    if (typeof AbortController !== 'undefined') { ctl = new AbortController(); timer = setTimeout(() => ctl.abort(), 200000); }
    const res = await fetch(base + '/api/extract', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: file.name, dataBase64: b64 }),
      signal: ctl ? ctl.signal : undefined
    });
    if (!res.ok) throw new Error('本机代理返回 HTTP ' + res.status + '（请确认代理已更新到 v3.22 并重启）');
    const j = await res.json().catch(() => null);
    if (!j) throw new Error('本机代理返回内容无法解析（可能为旧版代理，请更新 server 目录并重启）');
    if (!j.ok) throw new Error(j.error || '文件解析失败');
    return j;
  } catch (e) {
    if (e && (e.name === 'AbortError' || /aborted|timeout/i.test(String(e.message || '')))) throw new Error('解析超时（200 秒）：文件过大、页数过多或为长扫描件，请拆分后重试或粘贴文字');
    if (e && /Failed to fetch|NetworkError|Load failed|fetch failed|ECONNREFUSED/i.test(String(e.message || ''))) {
      const host = base.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      throw new Error('无法连接本机代理（' + host + '）：请确认代理已启动（运行 server/start.bat）且端口 8787 未被占用；若当前页面不是通过 http://127.0.0.1:8787/ 打开的，请改用该地址重试；也可把文字直接粘贴到「技术材料」');
    }
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function p0ValidatePrepFile(file, totalBytes) {
  const name = String((file && file.name) || '未命名文件');
  const ext = p0PrepExt(name);
  const size = Number((file && file.size) || 0);
  const spec = P0_PREP_TYPES[ext];
  if (!spec) {
    const hint = P0_PREP_EXT_HINT[ext];
    return { ok: false, ext, error: hint || ('不支持的文件格式' + (ext ? ' .' + ext : '（无扩展名）') + '；支持：txt / md / csv / tsv / json / xml / yaml / html / docx / pdf / xlsx / png / jpg / webp / bmp / svg') };
  }
  if (!size) return { ok: false, ext, role: spec.role, label: spec.label, error: '文件为空（0 字节）' };
  if (size > P0_PREP_MAX_FILE) return { ok: false, ext, role: spec.role, label: spec.label, error: '文件大小 ' + p0FmtSize(size) + ' 超过单文件 8 MB 上限' };
  if (Number(totalBytes || 0) + size > P0_PREP_MAX_TOTAL) return { ok: false, ext, role: spec.role, label: spec.label, error: '本次导入合计将超过 30 MB 上限，请分批导入' };
  return { ok: true, ext, role: spec.role, label: spec.label };
}
/* ---------- 浏览器端解析 Word(.docx) / Excel(.xlsx)：无需本机代理 ---------- */
function p0XmlUnesc(s) {
  return String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(Number(d)); }).replace(/&amp;/g, '&');
}
async function p0InflateRaw(u8) {
  if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器版本过旧，无法在浏览器内解析 Word/Excel（需新版 Edge/Chrome）；请改用 http://127.0.0.1:8787/ 页面');
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([u8]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function p0ZipOpen(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  if (u8.length < 22) throw new Error('文件过小，不是有效的 Office 文档');
  let eocd = -1;
  const min = Math.max(0, u8.length - 66000);
  for (let i = u8.length - 22; i >= min; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 Office 文档（缺少 ZIP 目录；文件可能已加密、改名或损坏）');
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const entries = {};
  const dec = new TextDecoder('utf-8');
  for (let i = 0; i < count; i++) {
    if (off + 46 > u8.length || dv.getUint32(off, true) !== 0x02014b50) break;
    const method = dv.getUint16(off + 10, true);
    const csize = dv.getUint32(off + 20, true);
    const nlen = dv.getUint16(off + 28, true);
    const elen = dv.getUint16(off + 30, true);
    const clen = dv.getUint16(off + 32, true);
    const lho = dv.getUint32(off + 42, true);
    const name = dec.decode(u8.subarray(off + 46, off + 46 + nlen));
    entries[name] = { method: method, csize: csize, lho: lho };
    off += 46 + nlen + elen + clen;
  }
  return { u8: u8, dv: dv, entries: entries };
}
async function p0ZipRead(z, name) {
  const e = z.entries[name];
  if (!e) return null;
  const dv = z.dv, u8 = z.u8;
  if (e.lho + 30 > u8.length || dv.getUint32(e.lho, true) !== 0x04034b50) throw new Error('Office 文档内部结构损坏（ZIP 头不完整）');
  const nlen = dv.getUint16(e.lho + 26, true);
  const elen = dv.getUint16(e.lho + 28, true);
  const start = e.lho + 30 + nlen + elen;
  const data = u8.subarray(start, start + e.csize);
  if (e.method === 0) return data;
  if (e.method === 8) return await p0InflateRaw(data);
  throw new Error('Office 文档使用了不支持的压缩方式（method=' + e.method + '）');
}
async function p0ClientDocx(file) {
  const buf = await p0FileArrayBuffer(file);
  const z = p0ZipOpen(buf);
  const raw = await p0ZipRead(z, 'word/document.xml');
  if (!raw) throw new Error('DOCX 内缺少正文（word/document.xml）；可能是旧版 .doc 改名或文件已损坏，请用 Word 另存为 .docx 后重试');
  let s = new TextDecoder('utf-8').decode(raw);
  s = s.replace(/<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g, '');
  s = s.replace(/<w:delText[^>]*>[\s\S]*?<\/w:delText>/g, '');
  s = s.replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<w:br\b[^>]*\/>/g, '\n').replace(/<w:cr\b[^>]*\/>/g, '\n');
  s = s.replace(/<\/w:p>/g, '\n').replace(/<\/w:tr>/g, '\n').replace(/<\/w:tc>/g, '\t');
  s = s.replace(/<[^>]+>/g, '');
  s = p0XmlUnesc(s).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (s.replace(/\s/g, '').length < 5) throw new Error('Word 文档中未提取到文字（可能只含图片或文本框）；可把文字复制粘贴到「技术材料」');
  return { text: s, method: 'docx 浏览器端解析（无需代理）', meta: { format: 'docx' } };
}
function p0ColIndex(letters) {
  let n = 0;
  const s = String(letters || '').toUpperCase();
  for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
  return Math.max(0, n - 1);
}
async function p0ClientXlsx(file) {
  const buf = await p0FileArrayBuffer(file);
  const z = p0ZipOpen(buf);
  const dec = new TextDecoder('utf-8');
  const ssRaw = await p0ZipRead(z, 'xl/sharedStrings.xml');
  const shared = [];
  if (ssRaw) {
    const xml = dec.decode(ssRaw);
    const re = /<si[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = re.exec(xml))) {
      const t = (m[1].match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(function (x) { return p0XmlUnesc(x.replace(/<[^>]+>/g, '')); }).join('');
      shared.push(t);
    }
  }
  const sheetNames = Object.keys(z.entries).filter(function (n) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(n); })
    .sort(function (a, b) { return Number(a.replace(/\D+/g, '')) - Number(b.replace(/\D+/g, '')); });
  if (!sheetNames.length) throw new Error('Excel 文件中未找到工作表（可能已加密或不是 .xlsx）');
  const out = [];
  let totalRows = 0, maxCols = 0;
  for (let i = 0; i < sheetNames.length; i++) {
    const raw = await p0ZipRead(z, sheetNames[i]);
    if (!raw) continue;
    const xml = dec.decode(raw);
    const rows = [];
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rm;
    while ((rm = rowRe.exec(xml))) {
      const cells = [];
      const cRe = /<c\b[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm;
      while ((cm = cRe.exec(rm[0]))) {
        const tag = cm[0].slice(0, cm[0].indexOf('>') + 1);
        const refM = /\br="([A-Z]+)\d+"/.exec(tag);
        const tM = /\bt="([^"]+)"/.exec(tag);
        const col = refM ? p0ColIndex(refM[1]) : cells.length;
        const inner = cm[1] || '';
        const vm = /<v[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        let val = '';
        if (tM && tM[1] === 's' && vm) val = shared[Number(vm[1])] || '';
        else if (tM && tM[1] === 'inlineStr') val = (inner.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(function (x) { return p0XmlUnesc(x.replace(/<[^>]+>/g, '')); }).join('');
        else if (tM && tM[1] === 'b' && vm) val = vm[1] === '1' ? 'TRUE' : 'FALSE';
        else if (vm) val = p0XmlUnesc(vm[1]);
        val = String(val).replace(/[\t\r\n]+/g, ' ');
        while (cells.length < col) cells.push('');
        cells[col] = val;
      }
      if (cells.some(function (x) { return String(x).trim(); })) {
        rows.push(cells.join('\t'));
        totalRows++;
        if (cells.length > maxCols) maxCols = cells.length;
      }
      if (rows.length >= 2000) break;
    }
    out.push('【工作表 ' + (i + 1) + '】\n' + (rows.join('\n') || '（空工作表）'));
  }
  const text = out.join('\n\n').trim();
  if (!text.replace(/\s/g, '')) throw new Error('Excel 文件中未提取到单元格内容');
  return { text: text, method: 'xlsx 浏览器端解析（无需代理）', meta: { rows: totalRows, cols: maxCols, sheets: sheetNames.length } };
}
async function p0ProcessPrepFile(entry, file) {
  const ext = entry.ext, role = entry.role;
  entry.status = 'ok';
  if (role === 'image') {
    const info = await p0ImageInfo(file, ext);
    entry.dataUrl = info.dataUrl || '';
    entry.imageInfo = { width: info.width || 0, height: info.height || 0 };
    entry.chars = 0;
    entry.status = 'ok';
    entry.statusText = '已收录为附图素材' + (entry.imageInfo.width ? '（' + entry.imageInfo.width + '×' + entry.imageInfo.height + '）' : '');
    entry.note = '图片不做 OCR 文字识别，仅作为附图素材；「带入初稿生成」时会一并带入为参考附图。';
    entry.analysis = { title: entry.name, keywords: [], sections: [], fieldHits: [], steps: [], problems: [], parameters: [], indicators: [], materials: [], figures: [], patents: [], numbers: 0 };
    return entry;
  }
  let text = '', encoding = '', method = '', meta = null;
  const notes = [];
  if (role === 'doc' || role === 'pdf' || (role === 'table' && ext === 'xlsx')) {
    let r = null;
    let usedClient = false;
    const canClient = (ext === 'docx' || ext === 'xlsx');
    const blocked = p0PrepBlockedLocal();
    if (blocked) {
      if (canClient) {
        r = await (ext === 'docx' ? p0ClientDocx(file) : p0ClientXlsx(file));
        usedClient = true;
      } else {
        const origin = (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : '本地文件';
        throw new Error('当前页面（' + origin + '）无法访问本机代理 127.0.0.1:8787，PDF 无法解析（扫描件需要本机 OCR）。请在本机双击 server/start.bat，用 http://127.0.0.1:8787/ 页面重新导入；或把 PDF 文字复制粘贴到「技术材料」；Word / Excel / 文本 / 图片无需代理即可解析。');
      }
    } else {
      try {
        r = await p0ServerExtract(file);
      } catch (e) {
        const em = String((e && e.message) || '');
        if (canClient && /无法连接本机代理|Failed to fetch|NetworkError|Load failed|fetch failed|ECONNREFUSED|解析超时|HTTP 404|返回内容无法解析/i.test(em)) {
          r = await (ext === 'docx' ? p0ClientDocx(file) : p0ClientXlsx(file));
          usedClient = true;
        } else throw e;
      }
    }
    text = String(r.text || '');
    method = r.method || (ext === 'pdf' ? 'pdf 文本提取' : ext === 'docx' ? 'docx 自动提取' : 'xlsx 表格提取');
    meta = r.meta || null;
    encoding = usedClient ? '浏览器内解析' : '服务端提取';
  } else {
    const buf = await p0FileArrayBuffer(file);
    const dec = p0DecodeTextBuffer(buf);
    text = dec.text;
    encoding = dec.encoding;
    if (role === 'markup') { text = p0HtmlToText(text); method = '浏览器解析 HTML 正文'; }
    else if (ext === 'json') {
      try { JSON.parse(text); method = 'JSON 语法校验通过'; }
      catch (e) {
        entry.status = 'warn';
        notes.push('JSON 语法校验未通过（' + String(e.message || '').slice(0, 40) + '），已按纯文本读取');
        method = 'JSON 按纯文本读取';
      }
    } else if (role === 'table') {
      const ls = text.split('\n').filter(l => l.trim());
      const useTab = ext === 'tsv' || (ls[0] && ls[0].indexOf('\t') >= 0 && ls[0].indexOf(',') < 0);
      const sep = useTab ? '\t' : ',';
      const cols = ls.slice(0, 200).reduce((m, l) => Math.max(m, l.split(sep).length), 0);
      meta = { rows: ls.length, cols };
      method = '表格文本解析（约 ' + ls.length + ' 行 × ' + cols + ' 列）';
    } else method = '浏览器文本读取';
  }
  text = String(text || '').replace(/\u0000/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) throw new Error('未提取到文本内容（文件可能为空、已加密或为纯图片扫描件）');
  const sc = scrubSecrets(text);
  if (sc.count) {
    text = sc.text;
    entry.scrub = { count: sc.count, hits: sc.hits };
    notes.push('已自动脱敏 ' + sc.count + ' 处疑似敏感串（' + sc.hits.join('；') + '）');
  }
  entry.text = text;
  if (/OCR/i.test(method)) notes.push('该文件为扫描件/图片版 PDF，已由本机 OCR 识别，数字、符号与英文可能存在误识别，关键参数请对照原文核对');
  entry.chars = text.length;
  entry.encoding = encoding;
  entry.method = method;
  entry.meta = meta;
  entry.analysis = p0AnalyzeText(entry.name, text, { role, ext });
  const info = meta && meta.pages ? (meta.pages + ' 页 · ') : (meta && meta.rows ? (meta.rows + ' 行 · ') : '');
  entry.statusText = (entry.status === 'warn' ? '已解析（有提示）' : '已解析') + ' · ' + info + text.length.toLocaleString('en-US') + ' 字' + ((meta && meta.ocr) ? ' · OCR 识别' : '');
  if (text.length < 40) notes.push('提取文本较短（' + text.length + ' 字），可能解析不完整');
  entry.note = notes.join('；');
  return entry;
}
async function importPrepFiles(fileList) {
  p0UpdatePrepEnvNote();
  const input = p0El('prepFiles');
  let files = [];
  if (fileList && typeof fileList !== 'string' && fileList.length != null) files = Array.from(fileList);
  else if (input && input.files) files = Array.from(input.files);
  if (input) { try { input.value = ''; } catch (e) { /* ignore */ } }
  if (!files.length) return { ok: 0, fail: 0, skipped: 0 };
  if (files.length > P0_PREP_MAX_FILES) {
    files.slice(P0_PREP_MAX_FILES).forEach(f => {
      p0PrepFiles.push({
        id: 'pf-' + (++p0PrepIdSeq), name: String((f && f.name) || '未命名文件'), ext: p0PrepExt(f && f.name), size: Number((f && f.size) || 0),
        role: 'unknown', typeLabel: '—', status: 'fail', statusText: '校验失败', addedAt: p0NowIso(),
        error: '超出单次 ' + P0_PREP_MAX_FILES + ' 个文件上限，请分批导入'
      });
    });
    files = files.slice(0, P0_PREP_MAX_FILES);
  }
  let totalBytes = p0PrepFiles.reduce((n, f) => n + ((f.status !== 'fail' && f.status !== 'skip') ? (f.size || 0) : 0), 0);
  const queue = [];
  let okN = 0, failN = 0, skipN = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const name = String((f && f.name) || '未命名文件');
    const v = p0ValidatePrepFile(f, totalBytes);
    const entry = {
      id: 'pf-' + (++p0PrepIdSeq), name, ext: v.ext || p0PrepExt(name), size: Number((f && f.size) || 0),
      role: v.role || 'unknown', typeLabel: v.label || (v.ext ? v.ext.toUpperCase() : '—'),
      status: 'pending', statusText: '待解析', addedAt: p0NowIso()
    };
    if (!v.ok) { entry.status = 'fail'; entry.statusText = '校验失败'; entry.error = v.error; p0PrepFiles.push(entry); failN++; continue; }
    const dup = p0PrepFiles.find(x => x.name === name && x.size === entry.size && (x.status === 'ok' || x.status === 'warn' || x.status === 'parsing' || x.status === 'pending' || x.status === 'queued'));
    if (dup) { entry.status = 'skip'; entry.statusText = '已跳过'; entry.error = '重复文件：同名同大小已在列表中（如需重新解析请先移除原文件）'; p0PrepFiles.push(entry); skipN++; continue; }
    totalBytes += entry.size;
    entry._file = f; // 保留原始文件引用，便于“重新分析全部素材”时重试代理类失败
    entry.status = 'queued'; entry.statusText = '排队中';
    p0PrepFiles.push(entry);
    queue.push([entry, f]);
  }
  p0RenderPrepFiles();
  p0RenderPrepAnalysis();
  for (let q = 0; q < queue.length; q++) {
    const entry = queue[q][0], f = queue[q][1];
    entry.status = 'parsing'; entry.statusText = '解析中…';
    p0RenderPrepFiles();
    try {
      await p0ProcessPrepFile(entry, f);
      okN++;
    } catch (e) {
      entry.status = 'fail';
      entry.statusText = '解析失败';
      entry.error = (e && e.message) || '解析失败';
      failN++;
    }
    p0RenderPrepFiles();
    p0RefreshPrepAnalysis();
  }
  p0RenderPrepFiles();
  p0RefreshPrepAnalysis();
  updatePrepScrubNote();
  const sum = '本次处理 ' + files.length + ' 个文件：成功 ' + okN + '，失败 ' + failN + (skipN ? '，跳过重复 ' + skipN : '');
  p0SetNote('prepFileNote', sum + '。' + (failN ? '失败原因见下方「已导入文件与解析状态」；' : '') + '已自动解析并生成素材分析结果。');
  toast(sum + (failN ? '（详情见导入列表）' : ''));
  return { ok: okN, fail: failN, skipped: skipN };
}
function removePrepFile(id) {
  const i = p0PrepFiles.findIndex(f => f.id === id);
  if (i < 0) return;
  const nm = p0PrepFiles[i].name;
  p0PrepFiles.splice(i, 1);
  p0RenderPrepFiles();
  p0RefreshPrepAnalysis();
  updatePrepScrubNote();
  toast('已移除：' + nm);
}
function clearPrepFiles() {
  if (!p0PrepFiles.length) { toast('没有已导入文件'); return; }
  p0PrepFiles = [];
  p0RenderPrepFiles();
  p0RefreshPrepAnalysis();
  updatePrepScrubNote();
  p0SetNote('prepFileNote', '已清空导入文件。可重新选择文件（支持批量、多类型）。');
  toast('已清空已导入文件');
}
async function p0RetryFailedFiles() {
  const list = (p0PrepFiles || []).filter(f => f.status === 'fail' && f._file && /代理|HTTP|超时|无法解析|返回内容/.test(f.error || ''));
  let okN = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    e.status = 'parsing'; e.statusText = '解析中…'; e.error = '';
    p0RenderPrepFiles();
    try { await p0ProcessPrepFile(e, e._file); okN++; }
    catch (err) { e.status = 'fail'; e.statusText = '解析失败'; e.error = (err && err.message) || '解析失败'; }
    p0RenderPrepFiles();
    p0RefreshPrepAnalysis();
  }
  return okN;
}
async function refreshPrepAnalysis() {
  p0UpdatePrepEnvNote();
  let retried = 0;
  try { retried = await p0RetryFailedFiles(); } catch (e) { /* ignore */ }
  const agg = p0RefreshPrepAnalysis();
  updatePrepScrubNote();
  if (retried) p0SetNote('prepFileNote', '已重新解析 ' + retried + ' 个此前失败的文件（仍失败的文件保留原因，见下方列表）。');
  const baseMsg = agg && agg.totalChars ? ('已重新分析：' + agg.totalChars + ' 字素材，' + agg.gaps.length + ' 条缺口提示') : '暂无可分析的素材（请填写技术材料或导入文件）';
  toast((retried ? '已重试解析 ' + retried + ' 个失败文件；' : '') + baseMsg);
}
function p0RefreshPrepAnalysis() {
  const agg = p0AggregatePrepAnalysis();
  p0RenderPrepAnalysis();
  return agg;
}
function p0RenderPrepFiles() {
  const box = p0El('prepFilesList');
  const badge = p0El('prepFilesBadge');
  if (!box) return;
  const files = p0PrepFiles || [];
  if (badge) badge.textContent = files.length + ' 个文件';
  if (!files.length) {
    box.innerHTML = '<div class="empty-state" style="padding:18px">尚无导入文件。可在上方选择文件（支持批量、多类型），导入后会逐文件显示校验与解析结果。</div>';
    return;
  }
  const cnt = { ok: 0, warn: 0, fail: 0, other: 0 };
  files.forEach(f => {
    if (f.status === 'ok') cnt.ok++;
    else if (f.status === 'warn') cnt.warn++;
    else if (f.status === 'fail' || f.status === 'skip') cnt.fail++;
    else cnt.other++;
  });
  let h = '<div class="pfile-summary">共 <b>' + files.length + '</b> 个文件：解析成功 <b>' + cnt.ok + '</b> · 有提示 <b>' + cnt.warn + '</b> · 失败/跳过 <b>' + cnt.fail + '</b>' + (cnt.other ? ' · 处理中 <b>' + cnt.other + '</b>' : '') + '</div>';
  files.forEach(f => {
    const stCls = f.status === 'ok' ? 'ok' : (f.status === 'warn' ? 'warn' : (f.status === 'fail' ? 'fail' : (f.status === 'skip' ? 'skip' : 'busy')));
    const stTxt = f.statusText || f.status;
    h += '<div class="pfile ' + stCls + '">';
    h += '<div class="pfile-head"><span class="pfile-type">' + esc(f.typeLabel || String(f.ext || '').toUpperCase()) + '</span>' +
      '<span class="pfile-name" title="' + esc(f.name) + '">' + esc(f.name) + '</span>' +
      '<span class="pfile-size">' + p0FmtSize(f.size) + '</span>' +
      '<span class="pfile-status ' + stCls + '">' + esc(stTxt) + '</span>' +
      '<button class="btn sm ghost" type="button" onclick="removePrepFile(\'' + esc(String(f.id || '')) + '\')">移除</button></div>';
    if (f.error) h += '<div class="pfile-err">✕ ' + esc(f.error) + '</div>';
    if (f.note) h += '<div class="pfile-note-txt">' + esc(f.note) + '</div>';
    const a = f.analysis;
    if (a && (f.text || f.role === 'image')) {
      const chips = [];
      if (f.method) chips.push(f.method);
      if (f.encoding && f.encoding !== '服务端提取') chips.push(f.encoding);
      if (a.keywords && a.keywords.length) chips.push('关键词 ' + a.keywords.length);
      if (a.parameters && a.parameters.length) chips.push('参数 ' + a.parameters.length);
      if (a.indicators && a.indicators.length) chips.push('指标 ' + a.indicators.length);
      if (a.steps && a.steps.length) chips.push('步骤 ' + a.steps.length);
      if (a.patents && a.patents.length) chips.push('专利号 ' + a.patents.length);
      if (chips.length) h += '<div class="pfile-chips">' + chips.map(x => '<span class="pchip">' + esc(x) + '</span>').join('') + '</div>';
    }
    if (f.dataUrl) h += '<div class="pfile-img"><img src="' + esc(f.dataUrl) + '" alt="附图素材预览"></div>';
    if (f.text) {
      h += '<details class="pfile-detail"><summary>查看解析原文（共 ' + f.chars + ' 字，显示前 ' + Math.min(1500, f.chars) + ' 字）</summary>' +
        '<pre class="pfile-pre">' + esc(f.text.slice(0, 1500)) + (f.chars > 1500 ? '\n…（其余省略）' : '') + '</pre></details>';
    }
    h += '</div>';
  });
  box.innerHTML = h;
}

/* ---------- 自动分析（确定性规则，不调用模型） ---------- */
function p0DedupeBy(arr, keyFn) {
  const seen = new Set();
  const out = [];
  (arr || []).forEach(x => {
    const k = keyFn(x);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(x);
  });
  return out;
}
function p0AnalyzeText(name, text, ctx) {
  const src = String(text || '').slice(0, 60000);
  const lines = src.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  let title = '';
  const invM = /发明名称\s*[:：]?\s*([^\n]{4,52})/.exec(src);
  if (invM && invM[1].trim()) title = invM[1].trim();
  if (!title) {
    for (let i = 0; i < Math.min(lines.length, 14); i++) {
      const l = lines[i].replace(/^#+\s*/, '').trim();
      if (/^【第\s*\d+\s*页】$/.test(l)) continue;
      if (l.length >= 4 && l.length <= 52 && !/^(摘要|abstract|目录|权利要求书|说明书|技术交底书)$/i.test(l)) { title = l; break; }
    }
  }
  if (!title) title = String(name || '').replace(/\.[^.]+$/, '');
  const secDefs = [
    ['技术领域', /技术领域|所属技术领域/],
    ['背景技术', /背景技术|现有技术|研究背景|背景/],
    ['发明内容', /发明内容|技术方案|发明目的|发明所要解决|发明目的/],
    ['有益效果', /有益效果|技术效果|实验效果/],
    ['具体实施方式', /具体实施方式|实施例|实施方式|实验方法|材料与方法|检测方法|方法与步骤/],
    ['附图说明', /附图说明|附图/],
    ['权利要求', /权利要求/],
    ['摘要', /摘要|Abstract/i],
    ['实验结果', /实验结果|结果与分析|数据与结果|检测结果|评价结果|结论|Results/i],
    ['参考文献', /参考文献|References/i]
  ];
  const sections = [];
  secDefs.forEach(([label, re]) => { if (re.test(src)) sections.push(label); });
  const fieldHits = [];
  try {
    const d = (CFG.domains || {})[currentDomain];
    String((d && d.keywordsZh) || '').split(/[,，、;；]/).map(x => x.trim()).filter(x => x.length >= 2).forEach(k => {
      if (src.indexOf(k) >= 0 && fieldHits.indexOf(k) < 0) fieldHits.push(k);
    });
  } catch (e) { /* ignore */ }
  // 公文 / 审查意见套话过滤：避免行政用语进入关键词、步骤与指标（技术内容以原文为准）
  const kwBoilerRe = /专利|申请|文件|规定|权利|知识|产权|通知书|审查|代理|期限|撤回|缴费|费用|盖章|签章|附件|页数|份数|编号|审查员|对比文件|公开号|公告号/;
  const lineBoilerRe = /申请号|申请日|申请人|审查员|审查意见|审查针对|结论性意见|申请文件|通知书|知识产权局|国家知识|代理机构|代理师|专利代理|发文日|发文序号|签章|盖章|纸件申请|电子申请|邮政编码|邮编|联系电话|电子邮箱|主分类|分类号|视为撤回|缴费|费用|专利法实施细则|发明名称|发明创造名称|补正/;
  const kwStripRe = /中华人民共和国|国家知识产权局|知识产权局|专利法实施细则|专利法|审查意见通知书|审查意见|实质审查|初步审查|恢复权利|视为撤回|专利代理机构|代理机构|代理师|审查员|申请人|申请号|申请日|申请文件|发明创造名称|发明名称|发文日|发文序号|权利要求书|权利要求|说明书|摘要|附图|签章|盖章|缴费|费用|期限|补正|受理|不符合|形式提交|电子申请|纸件申请|请求|退还|可以|对比文件|本申请|本领域技术人员|领域技术人员|技术人员|技术方案|电子专利申请|通过电子|专利局|公开了|公开|条第|条款|当通过/g;
  const kwGeneric = new Set(['技术', '数据', '测试', '结果', '方法', '系统', '装置', '报告', '文件', '完整', '英文', '通过', '进行', '用于', '包括', '所述', '其中', '以及', '同时', '分别', '优选', '进一步', '本发明', '本申请', '一种', '涉及', '提供', '实现', '基于', '相关', '不同', '多个', '至少', '问题', '内容', '情况', '方式', '过程', '步骤', '可以', '需要', '具有', '采用', '使用', '得到', '获得', '确定', '判断', '中文', '版本', '说明']);
  // 关键词：中文 n-gram 词频 + 英文词频
  const stopChars = '的了和与及或是在为对中上下把被将以该其此所由从到至但而且并则即也都还就又很更最可会要应需须未已经之本该些个一';
  const freq = new Map();
  const kwSrc = src.split('\n').filter(l => !/(?:地\s*址|邮编|邮政编码|联系电话|电话\s*[:：]|电子邮箱|@|https?:\/\/|北京市|海淀区|路\s*\d+\s*号)/.test(l)).join('\n').replace(kwStripRe, ' ');
  const runs = kwSrc.match(/[\u4e00-\u9fff]{2,}/g) || [];
  runs.forEach(run => {
    const maxN = Math.min(5, run.length);
    for (let n = 2; n <= maxN; n++) {
      for (let i = 0; i + n <= run.length; i++) {
        const g = run.slice(i, i + n);
        let bad = false;
        for (let k = 0; k < g.length; k++) { if (stopChars.indexOf(g[k]) >= 0) { bad = true; break; } }
        if (bad) continue;
        if (kwBoilerRe.test(g)) continue;
        freq.set(g, (freq.get(g) || 0) + 1);
      }
    }
  });
  const enStop = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'the', 'not', 'but', 'has', 'have', 'its', 'can', 'may', 'into', 'using', 'used', 'use', 'such', 'than', 'then', 'also', 'which']);
  const enFreq = new Map();
  (src.match(/[A-Za-z][A-Za-z0-9\-]{2,}/g) || []).forEach(w => {
    const lw = w.toLowerCase();
    if (enStop.has(lw)) return;
    enFreq.set(w, (enFreq.get(w) || 0) + 1);
  });
  const cands = Array.from(freq.entries()).filter(([g, c]) => c >= 2).map(([g, c]) => ({ g, c, score: c * g.length * (g.length >= 3 ? 1.1 : 1) })).sort((a, b) => b.score - a.score);
  const chosen = [];
  for (let i = 0; i < cands.length && chosen.length < 12; i++) {
    const it = cands[i];
    if (kwGeneric.has(it.g)) continue;
    if (chosen.some(x => x.g.indexOf(it.g) >= 0 || it.g.indexOf(x.g) >= 0)) continue;
    chosen.push(it);
  }
  const keywords = [];
  fieldHits.slice(0, 6).forEach(k => { if (keywords.indexOf(k) < 0) keywords.push(k); });
  chosen.forEach(x => { if (keywords.indexOf(x.g) < 0 && keywords.length < 14) keywords.push(x.g); });
  Array.from(enFreq.entries()).filter(([w, c]) => c >= 2 && w.length >= 4).sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([w]) => { if (keywords.length < 16) keywords.push(w); });
  // 步骤 / 技术特征
  const stepRe = /^(?:步骤|Step|S)?\s*[（(]?[0-9一二三四五六七八九十]+[））.、:：\s]/i;
  const verbRe = /取|称取|吸取|加入|混合|混匀|涡旋|离心|孵育|加热|冷却|过滤|稀释|配制|制备|提取|纯化|标记|偶联|固定|修饰|检测|测定|采集|分离|洗脱|干燥|震荡|振荡|进样|上机|扫描|扩增|杂交|显色|读数|计算|拟合|分装|包被|封闭|裂解|沉淀|显影|读出|分析|合成|构建|表达|转化|培养|酶解|衍生化|前处理/;
  const leadRe = /^(?:首先|然后|接着|随后|最后|再|将|取|称取|吸取|加入)/;
  const steps = [];
  lines.forEach(l => {
    if (l.length < 6 || l.length > 170) return;
    if (/^[\d.\s\|\-—–]+$/.test(l)) return;
    if (lineBoilerRe.test(l)) return;
    if (/^【第\s*\d+\s*页】$/.test(l)) return;
    if (/^(?:[（(]\s*\d{1,2}\s*[)）])?\s*(?:中华人民共和国|发明专利申请|申请公布|申请号|申请日|申请人|发明人|专利代理机构|代理人|摘要|权利要求书\d|说明书\d|附图\d|地址)/.test(l)) return;
    const isStep = stepRe.test(l) || leadRe.test(l) || (verbRe.test(l) && l.length <= 110);
    if (!isStep) return;
    if (steps.some(x => x.indexOf(l.slice(0, 24)) >= 0 || l.indexOf(x.slice(0, 24)) >= 0)) return;
    steps.push(l.replace(/^[•·\-\*]\s*/, '').slice(0, 200));
  });
  if (steps.length < 2) {
    src.split(/[。；;\n]/).forEach(s => {
      const t = s.trim();
      if (t.length >= 10 && t.length <= 130 && verbRe.test(t)) {
        if (!steps.some(x => x.indexOf(t.slice(0, 20)) >= 0)) steps.push(t);
      }
    });
  }
  // 技术问题 / 背景缺陷
  const problems = [];
  const probRe = /问题|缺陷|不足|难以|无法|不便|局限|干扰|假阳性|假阴性|偏低|偏高|复杂|繁琐|耗时长|成本高|灵敏度低|不稳定|误差|漏检|误诊/;
  src.split(/[。\n！？；;]/).forEach(s => {
    const t = s.replace(/^[\s·•\-\d.、()（）]+/, '').trim();
    if (t.length < 8 || t.length > 140 || !probRe.test(t)) return;
    if (problems.some(x => x.indexOf(t.slice(0, 20)) >= 0)) return;
    problems.push(t);
  });
  // 参数与数值
  const parameterDefs = /((?:[\u4e00-\u9fffA-Za-z%/（）()\-]{0,16})?\s*(?:为|约|在|[:：]|达到|控制在|不低于|不超过|小于|大于)?\s*(\d+(?:\.\d+)?)(?:\s*[-~～—至到]\s*(\d+(?:\.\d+)?))?\s*(%|％|℃|°C|μL|µL|uL|μl|mL|ml|ng\/mL|μg\/mL|µg\/mL|ug\/mL|mg\/mL|mmol\/L|μmol\/L|µmol\/L|μM|mM|nM|mol\/L|rpm|min|分钟|小时|h|sec|秒|s|nm|bp|kDa|Da|mg|μg|µg|ng|g|V|mV|mA|IU|U\/L|倍|次))(?![A-Za-z0-9])/g;
  const parameters = [];
  let pm;
  while ((pm = parameterDefs.exec(src)) !== null) {
    if (parameters.length >= 60) break;
    const raw = (pm[2] + (pm[3] ? ('-' + pm[3]) : '') + ' ' + pm[4]).trim();
    const fullM = String(pm[1] || '');
    const numAt = fullM.indexOf(pm[2]);
    let nm = (numAt > 0 ? fullM.slice(0, numAt) : '').replace(/\s+/g, '').replace(/(?:为|约|在|达到|控制在|不低于|不超过|小于|大于|[:：])$/, '');
    nm = nm.replace(/^[的与和及关于]+/, '').replace(/^(?:包括|其中|所述|将|取|加入|并|且|按|以|使|向|对|用)+/, '');
    if (nm.length > 10) nm = nm.slice(-10);
    if (/^(?:%|％|℃|°C|μL|µL|uL|μl|mL|ml|mg|μg|µg|ng|g|mM|μM|nM|min|h|s|rpm|V|mV|mA|IU|U\/L|倍|次)$/.test(nm)) nm = '';
    if (/申请|专利|撤回|期限|缴费|费用|发文|地址|邮编|电话|审查员|代理/.test(nm)) continue;
    if (/可以|请求|退还|补加|含有|降至|随后|形式|提交|不符合/.test(nm)) nm = '';
    if (parameters.some(x => x.raw === raw && x.name === nm)) continue;
    parameters.push({ raw, name: nm, value: raw, unit: pm[4] });
  }
  // 数据指标
  const indicatorDefs = [
    ['线性范围', /线性范围|线性关系|标准曲线|线性回归|线性/],
    ['相关系数', /R²|R2|相关系数|r²|r2/i],
    ['回收率', /回收率|加标回收/],
    ['精密度', /精密度|批内|批间|重复性|中间精密度/],
    ['变异系数 CV', /CV|变异系数/i],
    ['检出限 LOD', /检出限|LOD|检测下限|最低检测限/],
    ['定量限 LOQ', /定量限|LOQ|定量下限/],
    ['灵敏度', /灵敏度/],
    ['特异性', /特异性|交叉反应/],
    ['准确度/偏倚', /准确度|偏倚|偏差/],
    ['稳定性', /稳定性/],
    ['符合率/一致性', /符合率|一致性|Kappa|总符合率/i],
    ['耐用性', /耐用性/],
    ['检测结果/突变', /突变|检出率|阳性率/]
  ];
  const indicators = [];
  const sents = src.split(/[。\n；;]/).map(x => x.trim()).filter(Boolean);
  sents.forEach(s0 => {
    const s = s0.replace(/^(?:\d+[.、)）]|[（(]\d+[)）]|[一二三四五六七八九十]+、)\s*/, '');
    if (s.length > 180) return;
    if (lineBoilerRe.test(s)) return;
    indicatorDefs.forEach(([label, re]) => {
      const rex = re.exec(s);
      if (!rex) return;
      const numRe = /(\d+(?:\.\d+)?(?:\s*[-~～—至到]\s*\d+(?:\.\d+)?)?\s*(?:[%％]|℃|°C|ng\/mL|μg\/mL|mg\/mL|mmol\/L|μmol\/L|rpm|min|分钟|小时|h|nm|bp|kDa|mg|μg|ng|g|倍|次)?)/;
      const tail = s.slice(rex.index);
      const numM = numRe.exec(tail) || numRe.exec(s);
      if (!numM) return;
      const value = numM[1].trim();
      if (indicators.some(x => x.name === label && x.value === value)) return;
      indicators.push({ name: label, value, sentence: s.slice(0, 120) });
    });
  });
  // 材料 / 试剂 / 术语
  const matRe = /([\u4e00-\u9fffA-Za-z0-9]{1,8}(?:试剂盒|试剂|缓冲液|抗体|抗原|引物|探针|酶|磁珠|微球|芯片|培养基|裂解液|沉淀剂|色谱柱|流动相|载体|膜|标记物|内标|外标|质控品|校准品|标准品|蛋白|多肽|细胞|菌株|病毒|培养基))/g;
  const materials = [];
  let mm;
  while ((mm = matRe.exec(src)) !== null) {
    const t = mm[1];
    if (t.length >= 2 && materials.indexOf(t) < 0 && materials.length < 20) materials.push(t);
  }
  // 附图 / 专利号
  const figures = [];
  const figRe = /(?:图|Fig(?:ure)?\.?)\s*\d+|表\s*\d+/gi;
  let fm;
  while ((fm = figRe.exec(src)) !== null) {
    const t = fm[0].replace(/\s+/g, '');
    if (figures.indexOf(t) < 0) figures.push(t);
  }
  const patents = [];
  const patRe = /(?:CN|US|EP|WO|JP|KR|DE|GB|FR)[\s\-]?\d{4,}[A-Z]?\d?/g;
  let pam;
  while ((pam = patRe.exec(src)) !== null) {
    const t = pam[0].replace(/\s+/g, '');
    if (t.length >= 7 && patents.indexOf(t) < 0 && patents.length < 20) patents.push(t);
  }
  const numbers = (src.match(/\d+(?:\.\d+)?/g) || []).length;
  return {
    title, keywords: keywords.slice(0, 16), sections, fieldHits,
    steps: steps.slice(0, 20), problems: problems.slice(0, 6),
    parameters: parameters.slice(0, 30), indicators: indicators.slice(0, 16),
    materials: materials.slice(0, 16), figures: figures.slice(0, 12), patents: patents.slice(0, 12), numbers
  };
}
function p0AggregatePrepAnalysis() {
  const files = p0PrepFiles || [];
  const sources = [];
  const manual = valOf('prepMaterial');
  if (manual && manual.trim().length >= 10) {
    const m = p0AnalyzeText('（手动输入/粘贴的技术材料）', manual, { role: 'text', ext: 'txt' });
    sources.push({ name: '（手动输入/粘贴的技术材料）', role: 'text', status: 'ok', analysis: m, chars: manual.trim().length });
  }
  files.forEach(f => {
    if ((f.status === 'ok' || f.status === 'warn') && f.analysis && f.text) {
      sources.push({ name: f.name, role: f.role, status: f.status, analysis: f.analysis, chars: f.chars || 0 });
    }
  });
  const images = files.filter(f => f.role === 'image' && (f.status === 'ok' || f.status === 'warn'))
    .map(f => ({ name: f.name, width: (f.imageInfo && f.imageInfo.width) || 0, height: (f.imageInfo && f.imageInfo.height) || 0 }));
  const agg = {
    generatedAt: p0NowIso(), sources: sources.length, totalChars: 0,
    keywords: [], sections: [], fieldHits: [], steps: [], problems: [],
    parameters: [], indicators: [], materials: [], figures: [], patents: [], images,
    files: files.map(f => ({
      id: f.id, name: f.name, ext: f.ext, role: f.role, label: f.typeLabel, status: f.status,
      statusText: f.statusText || '', error: f.error || '', note: f.note || '',
      chars: f.chars || 0, size: f.size || 0, method: f.method || '',
      analysis: f.analysis ? {
        keywords: (f.analysis.keywords || []).slice(0, 5),
        parameters: (f.analysis.parameters || []).length,
        indicators: (f.analysis.indicators || []).length,
        steps: (f.analysis.steps || []).length
      } : null
    })),
    gaps: [], notes: [], summaryText: ''
  };
  sources.forEach(src => {
    const a = src.analysis;
    agg.totalChars += src.chars || 0;
    (a.keywords || []).forEach(k => agg.keywords.push(k));
    (a.sections || []).forEach(k => agg.sections.push(k));
    (a.fieldHits || []).forEach(k => agg.fieldHits.push(k));
    (a.steps || []).forEach(x => agg.steps.push({ text: x, src: src.name }));
    (a.problems || []).forEach(x => agg.problems.push({ text: x, src: src.name }));
    (a.parameters || []).forEach(x => agg.parameters.push({ name: x.name, value: x.value, raw: x.raw, unit: x.unit, src: src.name }));
    (a.indicators || []).forEach(x => agg.indicators.push({ name: x.name, value: x.value, sentence: x.sentence, src: src.name }));
    (a.materials || []).forEach(x => agg.materials.push(x));
    (a.figures || []).forEach(x => agg.figures.push(x));
    (a.patents || []).forEach(x => agg.patents.push(x));
  });
  agg.keywords = Array.from(new Set(agg.keywords)).slice(0, 16);
  agg.sections = Array.from(new Set(agg.sections));
  agg.fieldHits = Array.from(new Set(agg.fieldHits)).slice(0, 12);
  agg.materials = Array.from(new Set(agg.materials)).slice(0, 16);
  agg.figures = Array.from(new Set(agg.figures)).slice(0, 12);
  agg.patents = Array.from(new Set(agg.patents)).slice(0, 16);
  agg.steps = p0DedupeBy(agg.steps, x => x.text.replace(/\s+/g, '').slice(0, 40)).slice(0, 18);
  agg.problems = p0DedupeBy(agg.problems, x => x.text.replace(/\s+/g, '').slice(0, 30)).slice(0, 6);
  agg.parameters = p0DedupeBy(agg.parameters, x => x.raw + '|' + String(x.name || '').slice(-8)).slice(0, 24);
  agg.indicators = p0DedupeBy(agg.indicators, x => x.name + '|' + x.value).slice(0, 16);
  const scrubbed = files.reduce((n, f) => n + ((f.scrub && f.scrub.count) || 0), 0);
  if (scrubbed) agg.notes.push('导入时已自动脱敏 ' + scrubbed + ' 处疑似敏感串（不会回填原值）');
  if (images.length) agg.notes.push('图片素材 ' + images.length + ' 张（未做 OCR，仅作为附图素材）');
  agg.gaps = p0PrepGapsFromAnalysis(agg, files, sources);
  agg.summaryText = p0PrepAnalysisText(agg);
  p0PrepAnalysis = agg;
  window._prepAnalysis = agg;
  window._prepFiles = files;
  return agg;
}
function p0PrepGapsFromAnalysis(agg, files, sources) {
  const gaps = [];
  if (!sources.length) {
    gaps.push('尚未导入可解析的文本文件，也未填写技术材料');
  } else {
    if (!agg.parameters.length) gaps.push('未检出关键参数或数值（浓度、体积、温度、时间、比例等），交底书与权利要求将缺少实施细节');
    if (!agg.indicators.length) gaps.push('未检出实验数据指标（线性、回收率、精密度 CV、检出限等），有益效果缺少数据支撑');
    if (agg.steps.length < 2) gaps.push('可识别的技术步骤/特征少于 2 条，建议按「步骤1…步骤2…」或分条列出技术特征');
    if (!agg.problems.length) gaps.push('未检出背景技术缺陷或要解决的技术问题，建议补充「现有技术存在…问题」');
    if (!agg.sections.some(s => /实施例|实施方式|实验|方法|结果/.test(s))) gaps.push('未检出实施例或实验过程描述');
    if (!agg.figures.length && !agg.images.length) gaps.push('未提及附图且未上传图片素材；如需流程图/结构图，可在初稿阶段生成参考附图或补充上传');
    let d = null;
    try { d = (CFG.domains || {})[currentDomain]; } catch (e) { d = null; }
    if (d && agg.fieldHits.length === 0) gaps.push('材料未命中当前领域「' + (d.label || currentDomain) + '」的关键词，请确认右上角技术领域是否选对');
  }
  const failed = files.filter(f => f.status === 'fail').length;
  if (failed) gaps.push('有 ' + failed + ' 个文件导入失败，失败原因见导入列表（失败文件内容未纳入分析）');
  return gaps;
}
function p0PrepAnalysisText(agg) {
  if (!agg) return '';
  const L = [];
  L.push('【素材文件清单】');
  if (agg.files.length) {
    agg.files.forEach((f, i) => {
      L.push((i + 1) + '. ' + f.name + '（' + (f.label || f.ext || '文件') + '，' + p0FmtSize(f.size) + '，' + (f.statusText || f.status) + (f.error ? '：' + f.error : '') + '）');
    });
  } else L.push('（无导入文件；仅使用手动输入/粘贴的技术材料）');
  if (agg.images.length) L.push('图片素材：' + agg.images.map(x => x.name + (x.width ? '（' + x.width + '×' + x.height + '）' : '')).join('、'));
  L.push('');
  L.push('【素材自动分析（确定性规则提取，供参考；具体以原文为准）】');
  if (agg.keywords.length) L.push('- 高频关键词：' + agg.keywords.join('、'));
  if (agg.fieldHits.length) L.push('- 当前领域关键词命中：' + agg.fieldHits.join('、'));
  if (agg.sections.length) L.push('- 识别到的结构章节：' + agg.sections.join('、'));
  if (agg.parameters.length) {
    L.push('- 关键参数（' + agg.parameters.length + ' 项）：');
    agg.parameters.slice(0, 12).forEach(p => L.push('  · ' + (p.name ? p.name + ' ' : '') + p.raw + '（来源：' + p.src.slice(0, 28) + '）'));
  }
  if (agg.indicators.length) {
    L.push('- 数据指标（' + agg.indicators.length + ' 项）：');
    agg.indicators.slice(0, 8).forEach(x => L.push('  · ' + x.name + ' ≈ ' + x.value + '｜' + x.sentence.slice(0, 70) + '（来源：' + x.src.slice(0, 28) + '）'));
  }
  if (agg.steps.length) {
    L.push('- 技术步骤/特征（' + agg.steps.length + ' 条）：');
    agg.steps.slice(0, 12).forEach((x, i) => L.push('  ' + (i + 1) + ') ' + x.text.slice(0, 120) + '（来源：' + x.src.slice(0, 28) + '）'));
  }
  if (agg.problems.length) {
    L.push('- 背景/技术问题句：');
    agg.problems.slice(0, 4).forEach(x => L.push('  · ' + x.text.slice(0, 110)));
  }
  if (agg.materials.length) L.push('- 材料/试剂/术语：' + agg.materials.join('、'));
  if (agg.figures.length) L.push('- 文中提及附图/表：' + agg.figures.join('、'));
  if (agg.patents.length) L.push('- 文中引用专利号：' + agg.patents.join('、'));
  if (agg.notes.length) L.push('- 提示：' + agg.notes.join('；'));
  if (agg.gaps.length) {
    L.push('- 缺口提示（供补充与题述使用）：');
    agg.gaps.forEach(g => L.push('  · ' + g));
  }
  return L.join('\n');
}
function p0BuildPrepMaterial() {
  const manual = valOf('prepMaterial').trim();
  const parts = [];
  let used = 0;
  const totalCap = 32000, perCap = 12000;
  const files = (p0PrepFiles || []).filter(f => f.text && (f.status === 'ok' || f.status === 'warn'));
  files.forEach(f => {
    if (used >= totalCap) {
      parts.push('【文件：' + f.name + '】（因总文本上限 32000 字未并入，该文件共 ' + f.chars + ' 字，可移除其它文件后重试）');
      return;
    }
    const cap = Math.min(perCap, totalCap - used);
    const t = f.text.slice(0, cap);
    const cut = f.text.length > t.length;
    parts.push('【文件：' + f.name + ' · ' + (P0_PREP_ROLE_LABEL[f.role] || f.role) + '】\n' + t + (cut ? '\n…（原文共 ' + f.chars + ' 字，此处截取前 ' + cap + ' 字）' : ''));
    used += t.length;
  });
  const fileBlock = parts.join('\n\n');
  if (manual && fileBlock) return manual + '\n\n' + fileBlock;
  return manual || fileBlock;
}
function p0PrepMaterialStats() {
  const files = (p0PrepFiles || []).filter(f => f.text && (f.status === 'ok' || f.status === 'warn'));
  return {
    files: (p0PrepFiles || []).length,
    textFiles: files.length,
    extractedChars: files.reduce((n, f) => n + (f.chars || 0), 0),
    mergedChars: p0BuildPrepMaterial().length
  };
}
function p0RenderPrepAnalysis() {
  const panel = p0El('prepAnalysisPanel');
  const box = p0El('prepAnalysisBox');
  const badge = p0El('prepAnalysisBadge');
  if (!box) return;
  const agg = p0PrepAnalysis || p0AggregatePrepAnalysis();
  const hasContent = agg && (agg.sources > 0 || (agg.files && agg.files.length > 0));
  if (panel) panel.style.display = hasContent ? '' : 'none';
  if (!hasContent) { box.innerHTML = ''; if (badge) badge.textContent = '—'; return; }
  if (badge) badge.textContent = agg.totalChars.toLocaleString('en-US') + ' 字 · ' + agg.gaps.length + ' 条缺口';
  let h = '<div class="notice" style="margin:0 0 12px"><span class="ni">i</span><div><b>素材画像：</b>已分析 ' + agg.sources + ' 个文本来源（共 ' + agg.totalChars.toLocaleString('en-US') + ' 字）' +
    (agg.images.length ? ('，另有 ' + agg.images.length + ' 张图片素材') : '') +
    '。以下为确定性规则提取的关键信息（不调用模型）；点击「生成技术交底书」或「生成权利要求树」时会自动附带本分析与原文供模型参考。</div></div>';
  if (agg.gaps.length) {
    h += '<div class="prep-gap-card"><b>缺口提示（' + agg.gaps.length + ' 条，供补充与题述使用）</b><ul>' + agg.gaps.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></div>';
  }
  const chips = arr => (arr && arr.length) ? arr.map(x => '<span class="pchip">' + esc(x) + '</span>').join('') : '<span class="file-note">未检出</span>';
  h += '<div class="prep-ana-grid">';
  h += '<div class="prep-ana-card"><h4>高频关键词</h4><div class="pchip-wrap">' + chips(agg.keywords) + '</div></div>';
  h += '<div class="prep-ana-card"><h4>领域关键词命中</h4><div class="pchip-wrap">' + chips(agg.fieldHits) + '</div>' +
    '<h4 style="margin-top:10px">识别章节</h4><div class="pchip-wrap">' + chips(agg.sections) + '</div></div>';
  h += '<div class="prep-ana-card"><h4>材料 / 试剂 / 术语</h4><div class="pchip-wrap">' + chips(agg.materials) + '</div>' +
    (agg.figures.length ? '<h4 style="margin-top:10px">提及附图/表</h4><div class="pchip-wrap">' + chips(agg.figures) + '</div>' : '') +
    (agg.patents.length ? '<h4 style="margin-top:10px">引用专利号</h4><div class="pchip-wrap">' + chips(agg.patents) + '</div>' : '') + '</div>';
  h += '</div>';
  if (agg.parameters.length) {
    h += '<h4 class="prep-ana-h">关键参数（' + agg.parameters.length + ' 项）</h4><table class="mini-table"><thead><tr><th>#</th><th>参数/上下文</th><th>数值</th><th>来源</th></tr></thead><tbody>' +
      agg.parameters.slice(0, 14).map((p, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(p.name || '—') + '</td><td><b>' + esc(p.raw) + '</b></td><td>' + esc(String(p.src).slice(0, 28)) + '</td></tr>').join('') +
      '</tbody></table>';
  }
  if (agg.indicators.length) {
    h += '<h4 class="prep-ana-h">数据指标（' + agg.indicators.length + ' 项）</h4><table class="mini-table"><thead><tr><th>指标</th><th>提取值</th><th>原文摘录</th><th>来源</th></tr></thead><tbody>' +
      agg.indicators.slice(0, 12).map(x => '<tr><td>' + esc(x.name) + '</td><td><b>' + esc(x.value) + '</b></td><td>' + esc(String(x.sentence || '').slice(0, 80)) + '</td><td>' + esc(String(x.src).slice(0, 24)) + '</td></tr>').join('') +
      '</tbody></table>';
  }
  if (agg.steps.length) {
    h += '<h4 class="prep-ana-h">技术步骤 / 特征（' + agg.steps.length + ' 条）</h4><ol class="prep-ana-list">' +
      agg.steps.slice(0, 12).map(x => '<li>' + esc(x.text.slice(0, 160)) + ' <span class="file-note">（' + esc(String(x.src).slice(0, 24)) + '）</span></li>').join('') +
      '</ol>';
  }
  if (agg.problems.length) {
    h += '<h4 class="prep-ana-h">背景 / 技术问题句</h4><ul class="prep-ana-list">' +
      agg.problems.slice(0, 4).map(x => '<li>' + esc(x.text.slice(0, 140)) + '</li>').join('') + '</ul>';
  }
  if (agg.images.length) {
    h += '<h4 class="prep-ana-h">图片素材</h4><div class="pchip-wrap">' + agg.images.map(x => '<span class="pchip">' + esc(x.name) + (x.width ? '（' + x.width + '×' + x.height + '）' : '') + '</span>').join('') + '</div>';
  }
  if (agg.notes.length) h += '<div class="file-note" style="margin-top:10px">提示：' + esc(agg.notes.join('；')) + '</div>';
  h += '<div class="file-note" style="margin-top:8px">说明：以上为规则提取的素材画像，不等于完整权利要求或技术方案；生成时仍以原文与您的手动补充为准。</div>';
  box.innerHTML = h;
}
function runPrep(kind) {
  const manual = valOf('prepMaterial');
  const filesWithText = (p0PrepFiles || []).filter(f => f.text && (f.status === 'ok' || f.status === 'warn'));
  let material = p0BuildPrepMaterial();
  if (!material) {
    if ((p0PrepFiles || []).some(f => f.status === 'fail')) toast('没有可用的已解析文本：请查看导入列表中的失败原因，或直接把技术材料粘贴到文本框');
    else if ((p0PrepFiles || []).some(f => f.role === 'image' && f.status === 'ok')) toast('目前只有图片素材（不含文字），请补充技术材料文字后重试');
    else toast('请先填写技术材料，或导入至少一个可解析的文件（PDF / Word / Excel / 文本）');
    return;
  }
  const sc = scrubSecrets(material);
  if (sc.count) {
    material = sc.text;
    const el = p0El('prepMaterial');
    if (el && manual) el.value = scrubSecrets(manual).text;
    p0SetNote('prepScrubNote', '发送前已再次脱敏 ' + sc.count + ' 处疑似敏感串（' + sc.hits.join('；') + '）。');
  } else updatePrepScrubNote();
  const agg = p0RefreshPrepAnalysis();
  const srcLabel = { idea: '技术方案', paper: '论文/文献', project: '项目文件' }[valOf('prepSourceType') || 'idea'] || '技术方案';
  const titleHint = p0PrepTitle() || (filesWithText[0] && filesWithText[0].name ? filesWithText[0].name.replace(/\.[^.]+$/, '') : material.replace(/\s+/g, ' ').slice(0, 40));
  const srcNote = filesWithText.length
    ? ('用户输入' + (manual ? ' + ' : '') + '导入文件 ' + filesWithText.length + ' 个（已自动解析并脱敏）')
    : '用户输入';
  const content = '素材类型：' + srcLabel + '\n检索主题：' + titleHint +
    '\n素材来源：' + srcNote +
    (agg && agg.summaryText ? '\n\n' + agg.summaryText : '') +
    '\n\n【技术材料】\n' + material;
  if (kind === 'claimtree') {
    callAI('claimtree', content, 'claimTreeBtn', 'prepTreeResult', 'prepTreeMeta', 'prepTreeBox');
  } else {
    callAI('disclosure', content, 'prepBtn', 'prepResult', 'prepMeta', 'prepDiscBox');
  }
}
function carryPrepToDraft() {
  const manual = valOf('prepMaterial');
  const disc = cache['prepResult'] || '';
  const filesWithText = (p0PrepFiles || []).filter(f => f.text && (f.status === 'ok' || f.status === 'warn'));
  const imgs = (p0PrepFiles || []).filter(f => f.role === 'image' && f.dataUrl && (f.status === 'ok' || f.status === 'warn'));
  if (!manual && !filesWithText.length && !disc) { toast('请先填写技术材料、导入文件或生成交底书'); return; }
  const agg = p0AggregatePrepAnalysis();
  const idea = p0El('draftIdea');
  if (idea) {
    const mat = p0BuildPrepMaterial().slice(0, 12000);
    const add = '【来自交底与挖掘】\n' + mat +
      (agg && agg.summaryText ? '\n\n【素材自动分析（供撰写参考，非正式文本）】\n' + agg.summaryText.slice(0, 5000) : '') +
      (disc ? '\n\n【技术交底书（规则/模型输出，供参考）】\n' + disc.slice(0, 12000) : '');
    idea.value = (idea.value ? idea.value + '\n\n' : '') + add;
  }
  const src = valOf('prepSourceType') || 'idea';
  const ds = p0El('draftSource');
  if (ds) ds.value = (src === 'paper' ? 'paper' : src === 'project' ? 'project' : 'idea');
  let figCarried = '';
  if (imgs.length) {
    window._draftRefFigure = { name: imgs[0].name, dataUrl: imgs[0].dataUrl };
    figCarried = '；已带入 ' + imgs[0].name + ' 作为参考附图' + (imgs.length > 1 ? '（其余 ' + (imgs.length - 1) + ' 张未带入）' : '');
  }
  updateDraftScrubNote();
  switchView('draft');
  toast('已带入初稿生成：材料与分析结果已填入' + figCarried + '；请补充实验数据后生成初稿');
}

function p0ParsePatentsFromContent(src) {
  const out = [];
  const idx = String(src || '').indexOf('【已检索专利');
  if (idx < 0) return out;
  let rest = String(src || '').slice(idx);
  const end = rest.indexOf('】');
  rest = end >= 0 ? rest.slice(end + 1) : rest;
  rest.split('\n').forEach(line => {
    const m = line.match(/^\s*\d+[.、]\s*(.+)$/);
    if (m) out.push(m[1].trim());
  });
  return out;
}
function p0RuleAssessment(src) {
  const topic = extractTopic(src);
  const plan = buildQueryPlan(topic, currentDomain);
  const patents = p0ParsePatentsFromContent(src);
  const featsRaw = (function () {
    const m = /【待评估技术方案[^】]*】\s*([\s\S]*?)(?=\n\n【|$)/.exec(String(src || ''));
    return m ? m[1].trim() : '';
  })();
  const feats = featsRaw && !/未单独提供/.test(featsRaw)
    ? featsRaw.split(/\n|[；;。]/).map(x => x.trim()).filter(x => x.length >= 3)
    : [];
  const stamp = new Date().toLocaleString('zh-CN', { hour12: false });
  let md = '> **离线规则引擎输出 · 三性评估框架** · ' + stamp + '\n' +
    '> 本结果由确定性规则生成：只整理检索结果与评估结构，**不对对比文件作实质特征比对**，涉及新颖性/创造性的判断一律标注为「待评估（需模型或人工）」；未编造任何对比文件或结论。\n\n';
  md += '## 一、检索概况\n\n- 检索主题：' + topic + '\n- 检索时间：' + stamp + '\n- 检索词方案：\n' + plan.text.split('\n').slice(1).map(x => '  - ' + x).join('\n') +
    '\n- 命中件数：' + patents.length + ' 件' + (patents.length ? '\n- 检索到的真实专利：\n' + patents.map((x, i) => '  ' + (i + 1) + '. ' + x).join('\n') : '\n- 未取得可引用对比文件：新颖性、创造性一律写【待补充检索】，不得编造对比文件。') + '\n\n';
  md += '## 二、技术特征界定\n\n';
  if (feats.length) {
    md += '| 序号 | 技术特征 | 是否已被公开 | 公开的对比文件 | 依据摘录/定位 |\n|---|---|---|---|---|\n' +
      feats.map((f, i) => '| ' + (i + 1) + ' | ' + f.replace(/\|/g, '/') + ' | 待评估（需模型/人工比对） | ' + (patents.length ? '见第一节清单' : '无（未检索到）') + ' | 待核对原文 |').join('\n') + '\n\n';
  } else {
    md += '（未单独提供待评估的技术方案/权利要求要点，无法列出特征清单；请在上方「待评估技术方案」框填写关键特征后重新生成，或接入模型由模型拆分。）\n\n';
  }
  md += '## 三、三性评估\n\n### 3.1 新颖性（专利法第22条第2款）\n\n' +
    (patents.length
      ? '待评估（需逐篇核对单篇对比文件是否公开全部技术特征；离线规则引擎不做实质比对，需人工或模型完成，并标注依据来源）。\n'
      : '【待补充检索】本次未取得可引用对比文件，无法评估新颖性。可按下列检索式补充检索：' + plan.zhQuery + '；' + plan.enQuery + '\n') +
    '\n### 3.2 创造性（专利法第22条第3款，三步法）\n\n' +
    (patents.length
      ? '待评估（三步法：最接近现有技术 → 区别技术特征与实际解决的技术问题 → 是否存在技术启示；需逐篇比对并标注依据来源）。\n'
      : '【待补充检索】未取得对比文件，无法进行三步法分析。\n') +
    '\n### 3.3 实用性（专利法第22条第4款）\n\n初判：待人工确认（需核对能否在产业上制造/使用并产生积极效果；如涉生物材料、检测方法，请关注可重复性与法规要求）。\n\n';
  md += '## 四、授权风险评估\n\n**待补充评估**（仅基于当前材料与离线规则，不构成法律结论）。\n\n' +
    '- 风险点：' + (patents.length ? '尚未逐篇核对对比文件，无法确定区别技术特征是否被公开。' : '未取得对比文件，新颖性/创造性无法评估。') + '\n' +
    '- 应对策略：先按第一节检索式补检；再对每篇对比文件逐项填写第二节特征对比表；必要时将区别技术特征并入独立权利要求。\n\n';
  md += '## 五、布局与撰写建议\n\n' +
    (feats.length ? feats.slice(0, 5).map((f, i) => (i + 1) + '. 核对特征「' + f + '」是否被对比文件公开；未公开的可考虑写入独立权利要求，已公开的可放入从属权利要求进一步限定。').join('\n') : '1. 先补齐待评估的技术特征清单，再决定独权/从权布局。') +
    '\n' + (patents.length ? '2. 建议为每件对比文件记录公开内容与出处，便于后续撰写《检索比对与避让说明》。' : '2. 建议扩大检索词与分类号后重新检索。') + '\n\n';
  md += '## 六、检索局限性说明\n\n' +
    '- 数据源：' + (CFG.domains[currentDomain].datasources || 'EPO OPS / 内置情报库') + '\n' +
    '- 离线模式仅使用已取回的结果，未覆盖的数据库可能仍有对比文件；未做法律状态核验。\n' +
    '- 检索式由领域词表与主题词自动展开，可能遗漏同义/下位表达，建议人工补充。\n';
  return md;
}

/* ============================================================
   八、初稿增强：脱敏、素材类型、自检联动
   ============================================================ */
function p0DraftEnrichContent(content) { return content; }
function p0DraftPreSend() {
  const ideaEl = p0El('draftIdea'), dataEl = p0El('draftData');
  let maskCount = 0;
  const hits = [];
  if (ideaEl) { const r = scrubSecrets(ideaEl.value); if (r.count) { ideaEl.value = r.text; maskCount += r.count; hits.push(...r.hits); } }
  if (dataEl) { const r = scrubSecrets(dataEl.value); if (r.count) { dataEl.value = r.text; maskCount += r.count; hits.push(...r.hits); } }
  if (maskCount) {
    p0SetNote('draftScrubNote', '已自动脱敏 ' + maskCount + ' 处疑似敏感串（' + Array.from(new Set(hits)).join('；') + '）。');
    toast('已自动脱敏 ' + maskCount + ' 处疑似敏感串');
  } else updateDraftScrubNote();
  return { count: maskCount };
}
function p0SourceFields() {
  const src = valOf('draftSource') || 'idea';
  const pub = valOf('draftPublished') || 'no';
  const map = { idea: '技术方案（自有描述）', paper: '论文/文献', project: '项目文件（文本材料）' };
  let txt = '素材类型：' + (map[src] || map.idea);
  if (src === 'paper') txt += '\n公开状态：' + (pub === 'yes' ? '用户确认该论文/文献已公开发表（需在初稿提示公开风险）' : '用户未确认已公开发表');
  if (src === 'project') txt += '\n说明：用户提交的项目文本已脱敏，不得回填或猜测任何密钥';
  return txt;
}

/* ============================================================
   九、初始化
   ============================================================ */
function initP0() {
  try { p0Secrecy = localStorage.getItem(P0_SECRECY_LS) === '1'; } catch (e) { p0Secrecy = false; }
  const cb = p0El('secrecyToggle'); if (cb) cb.checked = p0Secrecy;
  const safe = (fn) => { try { fn(); } catch (e) { console.warn('initP0', e); } };
  try { updateSecrecyUI(); } catch (e) { console.warn('initP0', e); }
  safe(refreshDataTarget);
  safe(renderPromptLedger);
  safe(renderSearchArchive);
  safe(function () { renderDraftQaAuto(''); });
  const dz = p0El('prepDrop');
  if (dz) {
    const stopEv = e => { if (e && e.preventDefault) e.preventDefault(); if (e && e.stopPropagation) e.stopPropagation(); };
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { stopEv(e); dz.classList.add('drag'); }));
    ['dragleave', 'dragend', 'drop'].forEach(ev => dz.addEventListener(ev, e => { stopEv(e); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', e => {
      stopEv(e);
      const fs = e.dataTransfer && e.dataTransfer.files;
      if (fs && fs.length) importPrepFiles(fs); else toast('未检测到拖入的文件');
    });
  }
  const pmat = p0El('prepMaterial');
  if (pmat) pmat.addEventListener('input', () => {
    updatePrepScrubNote();
    if (p0PrepManualTimer) clearTimeout(p0PrepManualTimer);
    p0PrepManualTimer = setTimeout(() => { try { p0RenderPrepFiles(); p0RefreshPrepAnalysis(); } catch (e) {} }, 350);
  });
  safe(p0UpdatePrepEnvNote);
  safe(p0RenderPrepFiles);
  safe(p0RefreshPrepAnalysis);
  const di = p0El('draftIdea'); if (di) di.addEventListener('input', () => updateDraftScrubNote());
  const ds = p0El('draftSource'); if (ds) ds.addEventListener('change', () => { updateDraftScrubNote(); const p = p0El('draftPublished'); if (p) p.disabled = ds.value !== 'paper'; });
  const p = p0El('draftPublished'); if (p && (!ds || ds.value !== 'paper')) p.disabled = true;
}
document.addEventListener('DOMContentLoaded', () => { try { initP0(); } catch (e) { console.warn('initP0', e); } });
