/* GUT PPCP — etapas paralelas no roteiro, caminho crítico e balanceamento — v4.45
   • Etapa: operações com o mesmo número de etapa acontecem ao mesmo tempo (ex.: bolso traseiro e bolso dianteiro, etapa 4)
     e se juntam na etapa seguinte. Sem etapa gravada, vale a ordem (cada operação é uma etapa, como antes).
   • Dentro de uma etapa, operações com a mesma "Referência" (frente, costas…) seguem uma depois da outra (um ramo);
     referências diferentes (ou vazias) correm em paralelo.
   • Caminho crítico = soma, etapa por etapa, do ramo mais demorado = tempo mínimo para uma peça ficar pronta.
   Banco: gut_036 (web_roteiro_etapas_ler / web_roteiro_etapas_salvar). */
(function () {
  const $ = id => document.getElementById(id);
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => { const x = Number(String(v ?? '').replace(',', '.')); return isFinite(x) ? x : 0; };
  const web = () => typeof GUT_SB !== 'undefined' && GUT_SB && typeof GUT_EMPRESA_SLUG !== 'undefined' && GUT_EMPRESA_SLUG;
  const VERSAO = '4.47.1 · mesma etapa = em paralelo';
  const R = { mapa: {}, carregado: false, carregando: null, qtd: 1000, prazo: 1, pessoas: '' };
  const fmtS = s => { s = Math.round(num(s) * 10) / 10; if (s < 60) return `${s.toLocaleString('pt-BR')} s`; const m = s / 60; return m < 60 ? `${m.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} min` : `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}`; };
  const fmtN = v => num(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

  async function ler(forcar) {
    if (!web()) { R.carregado = true; return R.mapa; }
    if (R.carregado && !forcar) return R.mapa;
    if (R.carregando && !forcar) return R.carregando;
    R.carregando = GUT_SB.rpc('web_roteiro_etapas_ler', { p_slug: GUT_EMPRESA_SLUG }).then(({ data, error }) => {
      R.carregando = null; R.carregado = true; if (!error && data) R.mapa = data; return R.mapa;
    }).catch(() => { R.carregando = null; R.carregado = true; return R.mapa; });
    return R.carregando;
  }
  async function salvar(idProduto, itens) {
    if (!web()) return;
    const { data, error } = await GUT_SB.rpc('web_roteiro_etapas_salvar', { p_slug: GUT_EMPRESA_SLUG, p_id_produto: String(idProduto), p_itens: JSON.stringify(itens) });
    if (error) throw new Error(error.message);
    if (data && data.etapas) R.mapa = data.etapas;
  }
  const etapaGravada = idRoteiro => { const v = idRoteiro && R.mapa[String(idRoteiro)]; return v ? String(v) : null; };
  /* "4" → {n:4, r:''}; "4a" → {n:4, r:'a'}; vazio → null */
  const parse = v => { const m = /^\s*(\d{1,3})\s*([a-zA-Z]?)\s*$/.exec(String(v ?? '')); return m && Number(m[1]) >= 1 ? { n: Number(m[1]), r: m[2].toLowerCase() } : null; };
  const ramoDe = v => (parse(v) || { r: '' }).r;

  /* etapa efetiva de cada linha, na ordem: a digitada/gravada ou "a anterior + 1" */
  function efetivas(linhas, pega) {
    let ant = 0;
    return linhas.map(l => { const p = parse(pega(l)); const ef = p ? p.n : ant + 1; ant = ef; return ef; });
  }
  /* grafo: etapas → ramos → operações. ops: {i, ordem, etapa, ref, seg, nome, maq} */
  function grafo(ops) {
    const porEt = new Map();
    ops.forEach(o => { if (!porEt.has(o.etapa)) porEt.set(o.etapa, []); porEt.get(o.etapa).push(o); });
    return [...porEt.keys()].sort((a, b) => a - b).map(et => {
      const ramos = new Map();
      porEt.get(et).sort((a, b) => a.ordem - b.ordem).forEach(o => {
        const k = o.ref ? 'R:' + String(o.ref).trim().toLowerCase() : 'O:' + o.i;
        if (!ramos.has(k)) ramos.set(k, { ref: o.ref || '', ops: [] }); ramos.get(k).ops.push(o);
      });
      const rs = [...ramos.values()].map(r => ({ ...r, seg: r.ops.reduce((t, o) => t + num(o.seg), 0) }));
      const seg = Math.max(0, ...rs.map(r => r.seg)), crit = rs.findIndex(r => r.seg === seg);
      rs.forEach((r, k) => { r.critico = k === crit; r.folga = seg - r.seg; });
      return { etapa: et, ramos: rs, seg, paralelo: rs.length > 1 };
    });
  }
  function critico(ops) {
    const g = grafo(ops), lead = g.reduce((t, e) => t + e.seg, 0), total = ops.reduce((t, o) => t + num(o.seg), 0);
    const gargalo = ops.reduce((m, o) => (!m || num(o.seg) > num(m.seg) ? o : m), null);
    const naCrit = new Set(); g.forEach(e => e.ramos.forEach(r => { if (r.critico) r.ops.forEach(o => naCrit.add(o.i)); }));
    const gargCrit = ops.filter(o => naCrit.has(o.i)).reduce((m, o) => (!m || num(o.seg) > num(m.seg) ? o : m), null);
    return { g, lead, total, economia: total - lead, gargalo, gargCrit, naCrit, paralelas: g.some(e => e.paralelo) };
  }
  /* pares de máquinas por onde a peça passa (para a matriz De-Para do Layout) */
  function pares(seq) {
    const ops = seq.map((s, i) => ({ ...s, i, ordem: s.ordem ?? i, etapa: s.etapa ?? i + 1 }));
    const g = grafo(ops), out = [];
    g.forEach(e => e.ramos.forEach(r => { for (let k = 1; k < r.ops.length; k++) out.push([r.ops[k - 1], r.ops[k]]); }));
    for (let k = 1; k < g.length; k++) g[k - 1].ramos.forEach(a => g[k].ramos.forEach(b => out.push([a.ops[a.ops.length - 1], b.ops[0]])));
    return out;
  }

  /* ---------- painel da ficha: diagrama + caminho crítico + balanceamento ---------- */
  function minutosDisp() {
    try { if (window.gutJornada) { const d = gutJornada.dados(), sem = (d.semana || []).filter(x => x.trabalha); if (sem.length) return Math.round(sem.reduce((t, x) => t + gutJornada.minutosDia(x), 0) / sem.length); } } catch (_) {}
    return 528;
  }
  function opsDaFicha(f) {
    const procs = new Map(((typeof STATE !== 'undefined' && STATE.cad && STATE.cad.processos) || []).map(p => [String(p.ID_PROCESSO), p]));
    const et = efetivas(f.rot, r => r.ETAPA);
    return f.rot.map((r, i) => ({ i, ordem: i + 1, etapa: et[i], ref: ramoDe(r.ETAPA), seg: r.SEM_TEMPO_PADRAO ? 0 : num(r.TEMPO_PADRAO_SEG_UN),
      nome: (procs.get(String(r.ID_PROCESSO)) || {}).PROCESSO || 'Operação ' + (i + 1), maq: r.ID_MAQUINA ? (typeof machineLabel === 'function' ? machineLabel(r.ID_MAQUINA) : r.ID_MAQUINA) : '' }));
  }

  /* todos os caminhos de ponta a ponta (combinação dos lados de cada etapa); o mais longo é o crítico */
  function caminhos(c) {
    let lista = [{ ramos: [], seg: 0 }];
    for (const e of c.g) { const novo = []; for (const p of lista) for (const r of e.ramos) { novo.push({ ramos: p.ramos.concat([{ e, r }]), seg: p.seg + r.seg }); if (novo.length > 400) break; } lista = novo; }
    return lista.sort((a, b) => b.seg - a.seg);
  }
  function caminhosHtml(c) {
    if (!c.paralelas) return '';
    const cs = caminhos(c), max = cs[0] ? cs[0].seg : 0;
    const nomeLado = x => x.r.ops.map(o => esc(o.nome)).join(' → ');
    const linhas = cs.slice(0, 8).map((p, k) => {
      const dif = p.ramos.filter(x => x.e.paralelo).map(x => nomeLado(x)).join(' + ');
      const folga = max - p.seg;
      return `<tr class="${k === 0 ? 'rp-cam-crit' : ''}"><td>${k === 0 ? '<b>Crítico</b>' : `Caminho ${k + 1}`}</td><td>${dif || '—'}</td><td>${fmtS(p.seg)}</td><td>${folga > 0.01 ? `<span class="rp-folga">folga ${fmtS(folga)}</span>` : (k === 0 ? 'sem folga' : 'empata com o crítico')}</td></tr>`;
    }).join('');
    return `<div class="rp-sub">Todos os caminhos (passando pelas etapas em paralelo)</div>
      <div class="table-wrap"><table class="rp-tab"><thead><tr><th></th><th>Passa por (lados paralelos)</th><th>Tempo total</th><th>Folga</th></tr></thead><tbody>${linhas}</tbody></table></div>
      ${cs.length > 8 ? `<p class="hint">Mostrando os 8 mais longos de ${cs.length} caminhos.</p>` : ''}`;
  }
  function painel(f) {
    const ops = opsDaFicha(f).filter(o => o.nome);
    if (ops.length < 2) return '<div class="rp-vazio">Cadastre pelo menos duas operações para ver o caminho crítico.</div>';
    const c = critico(ops), disp = minutosDisp(), gs = c.gargalo ? num(c.gargalo.seg) : 0;
    const diag = c.g.map((e, k) => `${k ? '<div class="rp-seta" aria-hidden="true">→</div>' : ''}<div class="rp-et${e.paralelo ? ' rp-par' : ''}"><div class="rp-et-h"><b>Etapa ${e.etapa}</b>${e.paralelo ? '<span>∥ em paralelo</span>' : ''}<em>${fmtS(e.seg)}</em></div>
      ${e.ramos.map(r => `<div class="rp-ramo${r.critico ? ' rp-crit' : ''}">${r.ref && e.paralelo ? `<small>${esc(r.ref)}</small>` : ''}${r.ops.map(o => `<div class="rp-op"><span>${esc(o.nome)}</span><b>${fmtS(o.seg)}</b></div>`).join('')}${!r.critico && r.folga > 0 ? `<i>folga ${fmtS(r.folga)}</i>` : ''}</div>`).join('')}</div>`).join('');
    return `<div class="rp-box">
      <div class="rp-kpis">
        <div><small>Caminho crítico (lead time da peça)</small><b>${fmtS(c.lead)}</b><span>tempo mínimo para uma peça ficar pronta</span></div>
        <div><small>Trabalho total</small><b>${fmtS(c.total)}</b><span>soma de todas as operações</span></div>
        <div class="${c.economia > 0 ? 'rp-bom' : ''}"><small>Ganho com o paralelo</small><b>${c.economia > 0 ? fmtS(c.economia) : '—'}</b><span>${c.economia > 0 ? `${Math.round(c.economia / c.total * 100)}% mais rápido que em fila` : 'marque etapas iguais para operações paralelas'}</span></div>
        <div class="rp-ruim"><small>Gargalo</small><b>${c.gargalo ? fmtS(c.gargalo.seg) : '—'}</b><span>${c.gargalo ? esc(c.gargalo.nome) + ' · limita a ' + fmtN(3600 / Math.max(1, gs)) + ' pç/h com 1 pessoa' : ''}</span></div>
      </div>
      <div class="rp-diag" role="img" aria-label="Diagrama das etapas com o caminho crítico em vermelho">${diag}</div>
      <div class="rp-legenda"><span class="rp-l-crit"></span> caminho crítico <span class="rp-l-ok"></span> fora do caminho crítico (tem folga) <em class="rp-ver">cálculo v${VERSAO}</em></div>
      ${caminhosHtml(c)}
      ${balanco(ops, c, disp)}</div>`;
  }

  /* ---------- balanceamento pela quantidade e prazo: postos (quem faz o quê) e a partir de quantas peças precisa remanejar ---------- */
  function postosDe(ops, takt) {
    const ordem = ops.slice().sort((a, b) => a.etapa - b.etapa || a.ordem - b.ordem), postos = []; let cur = null;
    ordem.forEach(o => {
      const s = num(o.seg);
      if (s > takt + 1e-9) { cur = null; postos.push({ ops: [o], tempo: s, pessoas: Math.ceil(s / takt - 1e-9), dividida: true }); return; }
      if (!cur || cur.tempo + s > takt + 1e-9) { cur = { ops: [], tempo: 0, pessoas: 1, dividida: false }; postos.push(cur); }
      cur.ops.push(o); cur.tempo += s;
    });
    // operação sem tempo (0 s) não ocupa um posto sozinha: vai junto com a vizinha
    for (let k = postos.length - 1; k >= 0; k--) if (postos[k].tempo < 0.5 && postos.length > 1) { const viz = postos[k + 1] || postos[k - 1]; viz.ops = k + 1 < postos.length ? postos[k].ops.concat(viz.ops) : viz.ops.concat(postos[k].ops); postos.splice(k, 1); }
    return postos;
  }
  function balanco(ops, c, disp) {
    const qtd = Math.max(1, Math.round(num(R.qtd)) || 1), prazo = Math.max(0.1, num(R.prazo) || 1), dispS = disp * 60;
    const meta = Math.ceil(qtd / prazo), takt = dispS / meta, postos = postosDe(ops, takt);
    const precisa = postos.reduce((t, p) => t + p.pessoas, 0), minimo = Math.ceil(c.total / takt - 1e-9), efic = c.total / (precisa * takt);
    const ciclo = Math.max(...postos.map(p => p.tempo / p.pessoas)), lt = c.lead + (qtd - 1) * ciclo, ltDias = lt / dispS;
    const pd = Math.round(num(R.pessoas)), temP = pd > 0;
    let cap = 0, prazoMin = 0;
    if (temP) { // maior produção/dia com as pessoas que tem: procura o maior takt que cabe nelas
      let lo = 1, hi = Math.max(1, Math.floor(dispS / Math.max(0.1, Math.min(...ops.map(o => num(o.seg) || 1e9)))) * 50);
      while (lo < hi) { const m = Math.ceil((lo + hi + 1) / 2) - 0; const n = postosDe(ops, dispS / m).reduce((t, p) => t + p.pessoas, 0); if (n <= pd) lo = m; else hi = m - 1; }
      cap = lo; prazoMin = qtd / cap;
    }
    // a partir de quantas peças por dia cada operação precisa de mais uma pessoa
    const limites = ops.filter(o => num(o.seg) >= 1).map(o => ({ o, l1: Math.floor(dispS / num(o.seg)) })).sort((a, b) => a.l1 - b.l1);
    const faixa = limites.slice(0, 6).map(x => { const k = Math.ceil(meta / x.l1); return `<tr class="${meta > x.l1 ? 'rp-pass' : ''}"><td>${esc(x.o.nome)}</td><td>${fmtS(x.o.seg)}</td><td>até <b>${fmtN(x.l1)}</b> pç/dia</td><td>${meta > x.l1 ? `<b>${k} pessoas</b> para ${fmtN(meta)} pç/dia` : '1 pessoa basta'}</td></tr>`; }).join('');
    const primeiro = limites[0];
    const linhas = postos.map((p, k) => `<tr class="${p.dividida ? 'rp-div' : ''}"><td><b>${k + 1}</b></td><td>${p.ops.map(o => esc(o.nome)).join(' + ')}${p.dividida ? ` <span class="rp-badge">dividir entre ${p.pessoas}</span>` : ''}</td><td>${fmtS(p.tempo)}</td><td>${p.pessoas}</td><td><div class="rp-ocup"><i style="width:${Math.min(100, Math.round(p.tempo / p.pessoas / takt * 100))}%"></i></div>${Math.round(p.tempo / p.pessoas / takt * 100)}%</td></tr>`).join('');
    const falta = temP && pd < precisa;
    return `<div class="rp-bal">
      <div class="rp-bal-h"><b>Balanceamento pelo volume</b>
        <label>Quantidade <input type="number" min="1" step="1" id="rpQtd" value="${qtd}" oninput="gutRoteiro.campo('qtd',this.value)"> pç</label>
        <label>em <input type="number" min="0.1" step="0.5" id="rpPrazo" value="${prazo}" oninput="gutRoteiro.campo('prazo',this.value)"> dia(s)</label>
        <label>Pessoas que tenho <input type="number" min="0" step="1" id="rpPessoas" value="${esc(R.pessoas)}" placeholder="opcional" oninput="gutRoteiro.campo('pessoas',this.value)"></label>
        <span class="hint">${disp} min por dia (jornada de trabalho)</span></div>
      <div class="rp-bal-kpis">
        <div><small>Meta por dia</small><b>${fmtN(meta)} pç</b><span>takt: 1 peça a cada ${fmtS(takt)}</span></div>
        <div class="${falta ? 'rp-ruim' : ''}"><small>Pessoas necessárias</small><b>${precisa}</b><span>mínimo teórico ${minimo}${temP ? ` · você tem ${pd}` : ''}</span></div>
        <div><small>Aproveitamento</small><b>${Math.round(efic * 100)}%</b><span>tempo útil ÷ tempo pago dos postos</span></div>
        <div><small>Lead time do lote</small><b>${ltDias >= 1 ? fmtN(ltDias) + ' dia(s)' : fmtS(lt)}</b><span>${fmtN(qtd)} pç, primeira peça em ${fmtS(c.lead)}</span></div>
      </div>
      ${temP ? `<div class="rp-alerta ${falta ? 'rp-alerta-ruim' : 'rp-alerta-ok'}">${falta ? `⚠ Com <b>${pd} pessoa(s)</b> você produz no máximo <b>${fmtN(cap)} pç/dia</b>: as ${fmtN(qtd)} pç levam <b>${fmtN(Math.ceil(prazoMin * 10) / 10)} dia(s)</b>. Para cumprir ${fmtN(prazo)} dia(s), faltam <b>${precisa - pd} pessoa(s)</b>.` : `✓ ${pd} pessoa(s) dão conta: sobram ${pd - precisa}. Capacidade máxima com elas: <b>${fmtN(cap)} pç/dia</b>.`}</div>` : ''}
      <div class="rp-sub">Remanejamento sugerido: quem faz o quê (postos)</div>
      <div class="table-wrap"><table class="rp-tab"><thead><tr><th>Posto</th><th>Operações</th><th>Tempo/pç</th><th>Pessoas</th><th>Ocupação</th></tr></thead><tbody>${linhas}</tbody></table></div>
      <div class="rp-sub">A partir de quantas peças por dia é preciso remanejar</div>
      <div class="table-wrap"><table class="rp-tab"><thead><tr><th>Operação</th><th>Tempo/pç</th><th>1 pessoa faz</th><th>Na sua meta</th></tr></thead><tbody>${faixa}</tbody></table></div>
      <ul class="rp-exp">
        ${primeiro ? `<li>Até <b>${fmtN(primeiro.l1)} pç/dia</b>, uma pessoa em cada operação dá conta. Acima disso, <b>${esc(primeiro.o.nome)}</b> é a primeira que precisa de reforço (2ª pessoa ou máquina).</li>` : ''}
        <li>Os postos juntam operações seguidas até completar o takt: quem fica com tempo sobrando assume a próxima. Operação maior que o takt é <b>dividida</b> entre pessoas.</li>
        ${c.gargCrit ? `<li><b>Onde atacar primeiro:</b> ${esc(c.gargCrit.nome)} (${fmtS(c.gargCrit.seg)}) é a operação mais longa do caminho crítico. Reduzir o tempo dela encurta a primeira peça e o lote.</li>` : ''}
        <li>Melhorar uma operação <b>fora</b> do caminho crítico não encurta o lead time: ela tem folga e pode ajudar quem está no caminho crítico.</li>
      </ul></div>`;
  }
  function atualizarFicha() {
    const f = typeof STATE !== 'undefined' && STATE.ficha; const el = $('fichaCritico'); if (!f || !el) return;
    el.innerHTML = painel(f);
    const et = efetivas(f.rot, r => r.ETAPA), cont = new Map(); et.forEach(e => cont.set(e, (cont.get(e) || 0) + 1));
    document.querySelectorAll('#ficha_rot tbody tr').forEach((tr, i) => {
      const inp = tr.querySelector('.rp-etapa'); if (!inp) return;
      if (document.activeElement !== inp && !f.rot[i].ETAPA) inp.placeholder = String(et[i]);
      tr.classList.toggle('rp-tr-par', (cont.get(et[i]) || 0) > 1);
      const tag = tr.querySelector('.rp-tag'); if (tag) tag.textContent = (cont.get(et[i]) || 0) > 1 ? '∥' : '';
    });
  }
  /* depois que a ficha foi gravada pelo motor: grava a etapa de cada operação (pela ordem, já com os IDs novos) */
  async function depoisDeSalvar(idProduto, rotEnviado) {
    const rot = ((STATE.cad && STATE.cad.roteiro) || []).filter(r => String(r.ID_PRODUTO) === String(idProduto) && !['FALSE', '0', 'INATIVO'].includes(String(r.ATIVO ?? '').toUpperCase()))
      .sort((a, b) => num(a.ORDEM_PROCESSO) - num(b.ORDEM_PROCESSO));
    const et = efetivas(rotEnviado, r => r.ETAPA);
    const temParalelo = et.some((e, i) => e !== i + 1) || rotEnviado.some(r => ramoDe(r.ETAPA));
    const itens = rot.map((r, i) => ({ id_roteiro: r.ID_ROTEIRO, etapa: String(et[i] || i + 1) + (rotEnviado[i] ? ramoDe(rotEnviado[i].ETAPA) : '') })).filter(x => x.id_roteiro);
    if (!temParalelo && !rot.some(r => etapaGravada(r.ID_ROTEIRO))) return;
    await salvar(idProduto, itens);
  }

  window.gutRoteiro = {
    carregado: () => R.carregado, ler, salvar, etapaGravada, efetivas, parse, ramoDe, caminhos, grafo, critico, pares, painel, atualizarFicha, depoisDeSalvar,
    campo(k, v) { R[k] = v; const pos = document.activeElement && document.activeElement.id; atualizarFicha(); if (pos) { const x = $(pos); if (x) x.focus(); } },
  };
})();
